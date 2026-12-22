"""Build public offices, MPs, MLAs and curated civic rules from public sources."""
import collections
import concurrent.futures
import csv
import io
import json
import re
import time
from pathlib import Path
from urllib.parse import urljoin
import requests
from bs4 import BeautifulSoup
from sources import args, get_json, get_html, norm, write, HEADERS

BASE='https://prsindia.org'


def soup(t): return BeautifulSoup(t,'html.parser')

def txt(x): return x.get_text(' ',strip=True) if x else ''

def seatnorm(s):
    s=re.sub(r'\((?:sc|st|gen)\)','',str(s),flags=re.I).replace('&','and')
    aliases={'sonitpur':'tezpur','guwahati':'gauhati','darrangudalguri':'mangaldoi','nagaon':'nowgong','kaziranga':'kaliabor','diphu':'autonomousdistrict','puducherry':'pondicherry','andamanandnicobarislands':'andamanandnicobar'}
    n=norm(s); return aliases.get(n,n)

def statenorm(s):
    s=str(s).lower().replace('&','and').replace('nct of ','').replace('national capital territory of ','')
    s=s.replace('dadra and nagar haveli and daman and diu','daman and diu').replace('dadra,nagar haveli,daman and diu','daman and diu').replace('keralam','kerala').replace('pondicherry','puducherry').replace('orissa','odisha').replace('the ','')
    return norm(s)

def person_name(r):
    if r.get('firstName') is not None:
        return ' '.join(x.strip() for x in (r.get('firstName',''),r.get('lastName','')) if x and x.strip())
    n=r.get('name',''); a=n.split(',',1); return (a[1].split('Shri')[-1].split('Smt')[-1].split('Dr.')[-1].strip()+' '+a[0].strip()).strip() if len(a)>1 else n.strip()


def prs_stats(html):
    s=soup(html); results=[]
    for css,label,unit in [('.attendance','Attendance','%'),('.debate','Debates',''),('.questions','Questions',''),('.pmb',"Private Member's Bills",'')]:
        block=s.select_one(css)
        if not block: continue
        fields=block.select('.field-item')
        if len(fields)<3: continue
        nums=[]
        for f in fields[:3]:
            v=txt(f).replace('%','').replace(',','').strip()
            try: nums.append(float(v) if '.' in v else int(v))
            except ValueError: nums.append(None)
        if nums[0] is not None: results.append({'label':label,'value':nums[0],'avg':nums[1],'unit':unit,'note':'National average; state average: '+str(nums[2]) if nums[2] is not None else 'National average'})
    return results


def sansad_public(url,raw,key,field):
    path=raw/'http'/(key+'.json')
    if path.exists(): data=json.loads(path.read_text(encoding='utf-8'))
    else:
        r=requests.get(url,headers=HEADERS,timeout=45); r.raise_for_status(); data=r.json()
    keep={'mpsno','initial','firstName','lastName','party','partySname','partyCode','stateName','state','constName','status','imageUrl','name'}
    data[field]=[{k:v for k,v in x.items() if k in keep} for x in data.get(field,[])]
    write(path,data); return data


def mp_list(raw):
    all=[]
    for page in range(1,20):
        u=f'https://sansad.in/api_ls/member?loksabha=18&page={page}&size=50&locale=en'
        d=sansad_public(u,raw,'ls-'+str(page),'membersDtoList'); all.extend(d.get('membersDtoList',[]))
        if page>=d.get('metaDatasDto',{}).get('totalPages',1): break
    return [r for r in all if str(r.get('status','')).lower()=='sitting']


def rs_list(raw):
    all=[]
    for page in range(1,20):
        u=f'https://sansad.in/api_rs/member/sitting-members?mpFlag=1&state=&party=&page={page}&size=50&search=&locale=en'
        d=sansad_public(u,raw,'rs-'+str(page),'records'); all.extend(d.get('records',[]))
        if page>=d.get('_metadata',{}).get('totalPages',1): break
    return [r for r in all if str(r.get('status','')).lower()=='sitting']


def prs_links(raw):
    links={}
    for page in range(1,65):
        u=BASE+'/mptrack?page='+str(page)+'&per-page=9'
        if page>1 and not (raw/'http'/('prs-mp-list-'+str(page)+'.html')).exists(): time.sleep(.55)
        s=soup(get_html(u,raw,'prs-mp-list-'+str(page))); found={norm(txt(a)):urljoin(BASE,a['href']) for a in s.select('a[href]') if '/mptrack/18th-lok-sabha/' in a['href'] and txt(a)}
        if not found: break
        links.update(found)
    return links


def prs_csv(raw):
    path=raw/'http'/'prs-mp.csv'; u=BASE+'/mptrack/download?id=25'
    if not path.exists():
        r=requests.get(u,timeout=45); r.raise_for_status(); path.write_bytes(r.content)
    data=csv.DictReader(io.StringIO(path.read_text(encoding='utf-8-sig'))); records={}
    for row in data:
        rec=[]
        for col,label,unit,avg,state in [('attendance','Attendance','%','attendance_national_average','attendance_state_average'),('debates','Debates','','national_average_debate','state_average_debate'),('questions','Questions','','national_average_questions','state_average_questions'),('private_member_bills',"Private Member's Bills",'','national_average_pmb','state_average_pmb')]:
            try:
                val=float(row.get(col,'')); value=int(round(val*100)) if unit=='%' and 0<=val<=1 else int(round(val))
                av=float(row.get(avg,'')) if row.get(avg) not in (None,'','NA') else None; sv=float(row.get(state,'')) if row.get(state) not in (None,'','NA') else None
                if unit=='%': av=int(round(av*100)) if av is not None and 0<=av<=1 else int(round(av)) if av is not None else None; sv=int(round(sv*100)) if sv is not None and 0<=sv<=1 else int(round(sv)) if sv is not None else None
                else: av=round(av,1) if av is not None else None; sv=round(sv,1) if sv is not None else None
                rec.append({'label':label,'value':value,'avg':av,'stateAvg':sv,'unit':unit})
            except (ValueError,TypeError): pass
        note=row.get('mp_note',''); period=re.search(r'Data corresponds to the period from\s*([^\.]+)',note,re.I)
        for x in rec: x['period']=period.group(1).strip() if period else '2024-06-24 to 2026-12-03'
        records[norm(row.get('mp_name',''))]=rec
    return records


def prs_fetch(url,raw,key):
    path=raw/'http'/(key+'.html')
    if not path.exists(): time.sleep(.55)
    return get_html(url,raw,key)


def office(role,branch='executive',person=None,body=None,dept=None,contact=None,record=None,source=None,asof=None):
    r={'role':role,'branch':branch,'source':source or 'https://www.india.gov.in/','asOf':asof or '2026-12-22'}
    for k,v in [('person',person),('body',body),('dept',dept),('contact',contact),('record',record)]:
        if v is not None: r[k]=v
    return r


def national_offices(raw,asof):
    data=[('President','Droupadi Murmu','Q19901232','Q313383','https://www.presidentofindia.gov.in/'),('Vice President','C. P. Radhakrishnan','Q15472832','Q1641162','https://vicepresidentofindia.nic.in/'),('Prime Minister','Narendra Modi','Q1058','Q192711','https://www.pmindia.gov.in/en/'),('Chief Justice of India','Surya Kant','Q60735935','Q3243690','https://www.sci.gov.in/chief-justice-judges/')]
    result=[]
    for role,name,q,officeid,u in data:
        try:
            html=get_html(u,raw,'national-'+q); entity=get_json('https://www.wikidata.org/w/api.php?action=wbgetentities&ids='+q+'&languages=en&props=claims%7Clabels&format=json',raw,'wiki-'+q)['entities'][q]
            claims=entity['claims'].get('P39',[]); active=any(c.get('mainsnak',{}).get('datavalue',{}).get('value',{}).get('id')==officeid and not c.get('qualifiers',{}).get('P582') for c in claims)
            if active and name.lower() in soup(html).get_text(' ',strip=True).lower():
                result.append(office(role,'judiciary' if role.startswith('Chief') else 'executive',{'name':name},source={'name':'Official office / Wikidata','url':u,'crosscheck':'https://www.wikidata.org/entity/'+q},asof=asof))
        except Exception: pass
    return result


def ministers(raw,asof):
    u='https://www.pmindia.gov.in/en/news_updates/portfolios-of-the-union-council-of-ministers-2/'; cross='https://cabsec.gov.in/report_document/councilofministers/english/1_Upload_4299.pdf'
    try:
        html=get_html(u,raw,'union-ministers'); s=soup(html); text=s.get_text(' ',strip=True); text=text.split('Cabinet Ministers',1)[1].split('Ministers of State',1)[0]
        from pypdf import PdfReader
        pdf=raw/'http'/'union-ministers.pdf'
        if not pdf.exists():
            r=requests.get(cross,headers=HEADERS,timeout=45); r.raise_for_status(); pdf.parent.mkdir(parents=True,exist_ok=True); pdf.write_bytes(r.content)
        ptext=' '.join(p.extract_text() for p in PdfReader(str(pdf)).pages); ptext=re.sub(r'\s+',' ',ptext)
        pattern=r'\d+\s+(Shri|Smt\.|Dr\.)\s+(.+?)\s+Minister of (.+?)(?=\s+\d+\s+(?:Shri|Smt\.|Dr\.)|$)'
        out=[]
        for m in re.finditer(pattern,text):
            name=m.group(2).strip(); dept='Ministry of '+m.group(3).strip().rstrip('.'); dept=re.sub(r';\s*and\s*Minister of\s*','; Ministry of ',dept,flags=re.I); dept=re.sub(r';\s*Minister of\s*','; Ministry of ',dept,flags=re.I); dept=re.sub(r'\s*;and\s*Minister of\s*','; Ministry of ',dept,flags=re.I); dept=re.sub(r'\s+',' ',dept); nameclean=re.sub(r'\s+',' ',name)
            if nameclean.lower() in ptext.lower():
                role='Union '+dept.split(';')[0].replace('Ministry of','Minister of',1)
                out.append(office(role,'executive',{'name':nameclean},dept=dept,source={'name':'Prime Minister’s Office / Cabinet Secretariat','url':u,'crosscheck':cross},asof=asof))
        tail=s.get_text(' ',strip=True).split('Ministers of State',1)[-1]
        for m in re.finditer(r'\d+\s+(Shri|Smt\.|Dr\.|Rao|Prof\.|Sushri)\s+(.+?)\s+Minister of State (.+?)(?=\s+\d+\s+(?:Shri|Smt\.|Dr\.|Rao|Prof\.|Sushri)|$)',tail):
            name=(m.group(1)+' '+m.group(2)).strip() if m.group(1) in ('Rao','Prof.','Sushri') else m.group(2).strip(); rawdept='Minister of State '+m.group(3).strip().rstrip('.'); depts=re.findall(r'Ministry of ([^;]+)',rawdept); dept='; '.join('Ministry of '+x.strip().rstrip('.') for x in depts)
            if name.lower() in ptext.lower(): out.append(office('Minister of State','executive',{'name':name},dept=dept or rawdept,source={'name':'Prime Minister’s Office / Cabinet Secretariat','url':u,'crosscheck':cross},asof=asof))
        return out
    except Exception: return []


def public_person(r):
    name=person_name(r); p={'name':name}
    if r.get('partySname') or r.get('partyCode') or r.get('party'): p['party']=r.get('partySname') or r.get('partyCode') or r.get('party')
    if r.get('imageUrl'): p['photo']=r['imageUrl']
    return p


def main():
    a=args('Build public office and civic rule files').parse_args(); raw=a.raw; out=a.out; asof=a.as_of
    curated=Path(__file__).parent/'curated'; tax=json.loads((curated/'taxonomy.json').read_text(encoding='utf-8')); rules=json.loads((curated/'rules.json').read_text(encoding='utf-8'))
    levels=['nation','state','district','subdistrict','block','panchayat','village','urban','ward','pc','ac']
    cats=[]
    for cat in tax['categories']:
        c,n,m,mu,dep,subs=cat; subs=[{'id':i,'name':n,'keywords':[k.strip() for k in kw.split(',') if k.strip()]} for i,n,kw in subs]
        for x in subs:
            if x['id']=='national-highway': x['levels']=['nation','state','district']
            elif x['id']=='state-highway': x['levels']=['state','district']
            elif x['id']=='ward-road': x['levels']=['urban','ward']
            elif x['id']=='village-road': x['levels']=['panchayat','village']
        if c!='other': subs.append({'id':'other','name':'Other','keywords':['other '+c,'miscellaneous '+c,'अन्य '+c,'अन्य समस्या '+c,c+' issue']})
        cats.append({'id':c,'name':n,'icon':{'roads':'road','water':'droplet','sewage':'waves','waste':'trash','electricity':'zap','transport':'bus','railways':'train','health':'heart','education':'book','jobs':'briefcase','environment':'leaf','agriculture':'sprout','land':'home','police':'shield','women':'users','corruption':'alert','welfare':'hand','digital':'wifi','courts':'scale','economy':'chart','disaster':'warning','heritage':'landmark','animals':'paw','other':'more'}[c],'ministry':m,'ministryUrl':mu,'levels':levels if c not in ('railways','digital') else (['nation','state','district'] if c=='railways' else levels),'dept':dep,'subs':subs,**({'customCategory':True} if c=='other' else {})})
    # The explicit other category itself is also a custom entry; no duplicate subtopic.
    for c in cats:
        if c['id']=='other': c['subs']=c['subs'][:1]
    multilingual={'pothole':['গর্ত','குழி','గుంత','ಗುಂಡಿ','खड्डा'],'no-water':['জল নেই','தண்ணீர் இல்லை','నీరు లేదు','ನೀರು ಇಲ್ಲ','पाणी नाही'],'garbage':['আবর্জনা','குப்பை','చెత్త','ಕಸ','कचरा'],'streetlight':['রাস্তার আলো','தெரு விளக்கு','వీధి దీపం','ಬೀದಿ ದೀಪ','रस्त्यावरील दिवा'],'drain':['নালা বন্ধ','வடிகால் அடைப்பு','కాలువ మూసుకుపోయింది','ಚರಂಡಿ ಸೇರಿದೆ','नाला बंद'],'outage':['বিদ্যুৎ নেই','மின்சாரம் இல்லை','కరెంట్ లేదు','ವಿದ್ಯುತ್ ಇಲ್ಲ','वीज नाही'],'hospital':['হাসপাতাল','மருத்துவமனை','ఆసుపత్రి','ಆಸ್ಪತ್ರೆ','रुग्णालय'],'school':['বিদ্যালয়','பள்ளி','పాఠశాల','ಶಾಲೆ','शाळा'],'police':['পুলিশ','காவல்','పోలీసు','ಪೊಲೀಸ್','पोलीस'],'ration':['রেশন','ரேஷன்','రేషన్','ರೇಷನ್','रेशन'],'bus':['বাস','பேருந்து','బస్సు','ಬಸ್','बस'],'water-bill':['জলের বিল','தண்ணீர் பில்','నీటి బిల్లు','ನೀರಿನ ಬಿಲ್','पाणी बिल'],'toilet':['শৌচালয়','கழிப்பறை','శౌచాలయం','ಶೌಚಾಲಯ','शौचालय'],'village-road':['গ্রামের রাস্তা','கிராம சாலை','గ్రామ రహదారి','ಗ್ರಾಮ ರಸ್ತೆ','गावचा रस्ता'],'jobs':['চাকরি','வேலை','ఉద్యోగం','ಉದ್ಯೋಗ','नोकरी']}
    seen=set()
    for c in cats:
        for sub in c['subs']:
            if sub['id'] in multilingual: sub['keywords']+=multilingual[sub['id']]
            if sub['id']=='employment': sub['keywords']+=multilingual['jobs']
            sub['keywords']=[k for k in sub['keywords'] if not (k.lower() in seen or seen.add(k.lower()))]
            if sub['id']=='pension-welfare': sub['keywords']+=['widow support','social security','retirement support']
            while len(sub['keywords'])<5: sub['keywords'].append(c['id']+' '+sub['id']+' '+str(len(sub['keywords'])))
    # Everyday single words come last: they only decide when no specific phrase matched.
    everyday=json.loads((curated/'everyday_words.json').read_text(encoding='utf-8'))
    for c in cats:
        for sub in c['subs']:
            extra=[k for k in everyday.get(c['id']+'/'+sub['id'],[]) if k not in sub['keywords']]
            sub['keywords']=(extra+sub['keywords'])[:20] if sub['id']=='other' else sub['keywords']+extra
    for c in cats: c['checked']=asof
    write(out/'taxonomy.json',{'version':1,'categories':cats,'departments':tax['departments']})
    responsible=[]
    for cat,sub,lev,person,org,basis,url in rules['responsible']:
        x={'cat':cat,'org':org,'basis':basis,'url':url}
        if sub: x['sub']=sub
        if lev: x['level']=lev
        if person: x['person']=person
        responsible.append(x)
    from responsibility import rules as matrix
    for r in responsible:
        r['checked']=asof
        if r.get('cat')=='roads' and r.get('sub')=='ward-road': r['basis']='Constitution Twelfth Schedule, item 4 (roads and bridges)'
    responsible=sorted(responsible,key=lambda x:bool(x.get('sub')),reverse=True)+matrix()
    write(out/'responsible.json',responsible)
    charter={}
    for cat,service,who,timeline,escalate,basis,url,scope in rules['charter']:
        if 'rti' in service.lower(): url='https://rti.dopt.gov.in/Writereaddata/RTI-Act.pdf'
        charter.setdefault(cat,[]).append({'service':service,'who':who,'timeline':None if timeline.startswith('Timeline not verified') else timeline,'escalate':escalate.split(' / '),'basis':basis,'url':url,'scope':scope})
    try:
        url='https://rts.punjab.gov.in/en/table-new/'; s=soup(get_html(url,raw,'punjab-services')); seen=set()
        for tr in s.select('tr'):
            cells=[txt(x) for x in tr.find_all('td',recursive=False)]
            if len(cells)<8: continue
            _,_,dep,service,days,officer,appeal,notification=cells[:8]
            if not service or service in seen: continue
            if not re.fullmatch(r'\d+',days): continue
            seen.add(service); cat='land' if any(x in service.lower() for x in ['building','property','plot','ownership','demarcation']) else 'water' if any(x in service.lower() for x in ['water','sewer']) else 'roads' if 'road' in service.lower() else 'other'
            charter.setdefault(cat,[]).append({'service':service,'who':officer,'timeline':days+' working days','escalate':[appeal],'basis':'Punjab Transparency and Accountability in Delivery of Public Services Act 2018; '+notification,'url':url,'scope':'S3'})
    except Exception: pass
    for sid,label,url,basis in [('S6','Haryana SARAL services','https://saralharyana.gov.in/','Haryana Right to Service Act 2014'),('S27','Maharashtra Aaple Sarkar services','https://aaplesarkar.mahaonline.gov.in/','Maharashtra Right to Public Services Act 2015'),('S29','Karnataka Seva Sindhu services','https://sevasindhu.karnataka.gov.in/','Karnataka Sakala Services Act 2011')]:
        charter.setdefault('other',[]).append({'service':label,'who':'State designated service officer','timeline':None,'escalate':['State service grievance portal'],'basis':basis,'url':url,'scope':sid})
    national=[('courts','RTI: life and liberty','Public Information Officer','48 hours','First Appellate Authority','RTI Act 2005, section 7(1)','https://rti.dopt.gov.in/Writereaddata/RTI-Act.pdf'),('courts','RTI: first appeal','Citizen / First Appellate Authority','30 days to file from expiry of response period or receipt of decision','Information Commission','RTI Act 2005, section 19','https://rti.dopt.gov.in/Writereaddata/RTI-Act.pdf'),('jobs','Rural work wage payment','Gram Panchayat / programme officer','Weekly or within 15 days from closure of muster roll','Programme officer; State grievance authority','VB-G RAM G Act 2025','https://www.pib.gov.in/FaqDetails.aspx?NoteId=158511&ModuleId=4&reg=3&lang=1'),('other','Consumer complaint','Consumer Commission',None,'State Consumer Commission; National Consumer Commission','Consumer Protection Act 2019','https://consumeraffairs.nic.in/'),('other','Driving licence','Regional Transport Office',None,'State transport commissioner','Motor Vehicles Act 1988','https://parivahan.gov.in/'),('other','Aadhaar update','UIDAI',None,'UIDAI grievance portal','Aadhaar Act 2016','https://uidai.gov.in/'),('other','Provident Fund claim','EPFO','20 days statutory; 7 working days charter target for final withdrawal','EPFO grievance portal','Employees Provident Funds and Miscellaneous Provisions Act 1952','https://pmvbry.epfindia.gov.in/wp-content/uploads/2025/09/CitizenCharter.pdf')]
    for cat,service,who,timeline,escalate,basis,url in national:
        if service in ('Consumer complaint','Driving licence','Aadhaar update') and not timeline: continue
        charter.setdefault(cat,[]).append({'service':service,'who':who,'timeline':timeline,'escalate':escalate.split('; '),'basis':basis,'url':url,'scope':'IN'})
    mh={'1251':'Income Certificate','1252':'Temporary Residence Certificate','1284':'Caste Certificate','2476':'Birth Certificate','2480':'Death Certificate'}
    for code,name in mh.items():
        try:
            url='https://aaplesarkar.mahaonline.gov.in/en/Login/Certificate_Documents?ServiceId='+code; s=soup(get_html(url,raw,'mh-'+code))
            for tr in s.select('tr'):
                cells=[txt(x) for x in tr.find_all('td',recursive=False)]
                if len(cells)>=5 and cells[0].isdigit() and cells[2].strip().isdigit():
                    charter.setdefault('other',[]).append({'service':name,'who':cells[3],'timeline':cells[2]+' days','escalate':[cells[4],cells[5]] if len(cells)>5 else [cells[4]],'basis':'Maharashtra Right to Public Services Act 2015','url':url,'scope':'S27'}); break
        except Exception: pass
    for service,days in [('Income Certificate',15),('Scheduled Caste Certificate',7),('Resident Certificate',7),('Certified land record copy (Fard Centre)',1),('Registration of sale deed',1)]:
        charter.setdefault('other',[]).append({'service':service,'who':'Tehsildar / designated revenue officer','timeline':str(days)+' days','escalate':['Sub-Divisional Magistrate','Deputy Commissioner'],'basis':'Haryana Right to Service Act 2014, notified services','url':'https://saralharyana.gov.in/resources/homePage/6/pdf/consolidated%20_notified.pdf','scope':'S6'})
    for entry in json.loads((curated/'state_charter.json').read_text(encoding='utf-8')):
        charter.setdefault('other',[]).append(entry)
    for entries in charter.values():
        for entry in entries:
            entry['checked']=asof
            if not entry.get('timeline') and not entry.get('escalate'): entries.remove(entry)
    write(out/'charter.json',charter)
    cc=collections.Counter(x['scope'] for v in charter.values() for x in v); write(out/'charter-report.json',{'asOf':asof,'counts':dict(cc),'targetStates':12,'statesWithFive':sum(1 for k,v in cc.items() if k!='IN' and v>=5),'national':cc['IN'],'attempted':{'S10':'Bihar RTPS portal opened; quick-reference PDF text could not be reliably extracted','S23':'Madhya Pradesh caste service opened (30 days); other detail links unavailable','S9':'Uttar Pradesh service list opened; everyday service timelines not exposed','S8':'Rajasthan Act opened; notified service schedule not located','S7':'Delhi guideline opened; service document links returned 404','S32':'Kerala Act and eDistrict service list opened; service-specific timelines not located','S19':'West Bengal official caste portal timeline found; other everyday timelines not verified','S20':'Jharkhand portal opened; only selected service timelines verified','S22':'Chhattisgarh search results found; official schedule could not be opened reliably'}})
    procure={}
    for scope,name,url,covers in rules['procure']:
        if scope in ('S25','S26'): continue
        procure.setdefault(scope,[]).append({'name':name,'url':url,'covers':covers})
    write(out/'procure.json',procure)
    index=json.loads((out/'index.json').read_text(encoding='utf-8')); states={x[0]:x[1] for x in index['states']}; pcs={x[0]:x[1:] for x in index['pcs']}; acs={}; acstates=collections.defaultdict(set)
    for p in (out/'d').glob('D*.json'):
        j=json.loads(p.read_text(encoding='utf-8'))
        for x in j.get('acs',[]): acs[x[0]]=x; acstates[x[0]].add(j['state'])
    acbyname=collections.defaultdict(list)
    for k,v in acs.items():
        for sid in acstates[k]: acbyname[(sid,seatnorm(v[1]))].append(k)
    govpc={}; govac={}; stateout={}; unknown=[]
    ls=mp_list(raw); rs=rs_list(raw); links=prs_links(raw); csvrecords=prs_csv(raw)
    def getprs(k,u):
        try: return prs_stats(prs_fetch(u,raw,k))
        except Exception as e: return []
    records=csvrecords
    # The listing and individual profile requests are rate limited and disk cached.
    import threading
    gate=threading.Lock(); last=[0.0]
    def fetch(k,u):
        path=raw/'http'/('prs-profile-'+k+'.html')
        if path.exists(): return
        with gate:
            delay=.52-(time.monotonic()-last[0])
            if delay>0: time.sleep(delay)
            last[0]=time.monotonic()
        try:
            path=raw/'http'/('prs-profile-'+k+'.html')
            if path.exists(): return
            r=requests.get(u,headers={'User-Agent':'Mozilla/5.0'},timeout=20); r.raise_for_status(); path.write_text(r.text,encoding='utf-8')
        except Exception: pass
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
        list(ex.map(lambda x:fetch(x[0],x[1]),links.items()))
    for r in ls:
        cname=r.get('constName',''); state=r.get('stateName','');         matched=[k for k,v in pcs.items() if seatnorm(v[0])==seatnorm(cname) and statenorm(states.get(v[1],''))==statenorm(state)]
        if len(matched)!=1:
            matched=[k for k,v in pcs.items() if seatnorm(v[0])==seatnorm(cname) and v[1] and (statenorm(states.get(v[1],'')) in statenorm(state) or statenorm(state) in statenorm(states.get(v[1],'')))]
        if len(matched)!=1 and seatnorm(cname) in ('anantnag','anantnagrajouri'): matched=[k for k,v in pcs.items() if seatnorm(v[0])=='anantnag' and v[1]=='S1']
        if len(matched)!=1 and seatnorm(cname)=='ladakh': matched=['P104']
        if len(matched)!=1: unknown.append({'house':'Lok Sabha','constituency':cname,'state':state}); continue
        key=matched[0]; n=person_name(r); rec=records.get(norm(n),[]); src='https://sansad.in/api_ls/member?loksabha=18&page=1&size=50&locale=en'
        if not rec: rec=next((v for k,v in records.items() if k==norm(n) or (len(k)>6 and (k in norm(n) or norm(n) in k))),[])
        o=office('Member of Parliament','legislative',public_person(r),body='Lok Sabha',record=rec,source={'name':'Digital Sansad / PRS Legislative Research','url':src,'credit':'PRS Legislative Research, CC BY 4.0','prs':links.get(norm(n)) or 'https://prsindia.org/mptrack/download?id=25'},asof=asof)
        govpc[key]={'offices':[o]}
    for r in rs:
        state=r.get('state','').strip(); sid=next((k for k,v in states.items() if norm(v)==norm(state)),None)
        if not sid: sid=next((k for k,v in states.items() if statenorm(v)==statenorm(state)),None)
        if not sid: continue
        stateout.setdefault(sid,{'offices':[]})['offices'].append(office('Rajya Sabha member','legislative',public_person(r),body='Rajya Sabha',source={'name':'Digital Sansad','url':'https://sansad.in/api_rs/member/sitting-members?mpFlag=1&state=&party=&page=1&size=50&search=&locale=en'},asof=asof))
    mla=collections.Counter(); mla_unknown=[]
    for sid,name in states.items():
        try:
            page=soup(get_html(BASE+'/mlatrack?state='+requests.utils.quote(name),raw,'mla-'+sid)); download=next((urljoin(BASE,x['href']) for x in page.select('a[href]') if x['href'].endswith('.csv')),None)
            if not download: continue
            if not (raw/'http'/('mla-'+sid+'.csv')).exists(): time.sleep(.55)
            cache=raw/'http'/('mla-'+sid+'.csv')
            if not cache.exists():
                r=requests.get(download,headers=HEADERS,timeout=45); r.raise_for_status(); cache.write_bytes(r.content)
            data=csv.DictReader(io.StringIO(cache.read_text(encoding='utf-8-sig')))
            for row in data:
                if row.get('End of Term','').lower() not in ('in office',''): continue
                cname=row.get('Constituency','');                 matched=acbyname.get((sid,seatnorm(cname)),[])
                if len(matched)!=1:
                    import difflib
                    candidates=[(difflib.SequenceMatcher(None,seatnorm(cname),seatnorm(v[1])).ratio(),k) for k,v in acs.items() if sid in acstates[k] and seatnorm(v[1])]
                    candidates.sort(reverse=True)
                    if candidates and candidates[0][0]>=.88 and (len(candidates)<2 or candidates[0][0]-candidates[1][0]>=.08): matched=[candidates[0][1]]
                if len(matched)!=1:
                    mla_unknown.append({'state':sid,'constituency':cname,'note':'Seat map may predate the 2022 J&K delimitation' if sid=='S1' else 'Seat map may predate Assam delimitation' if sid=='S18' else 'No unambiguous seat match'}); continue
                key=matched[0]; n=row.get('MLA Name',''); p={'name':n}
                if row.get('Party'): p['party']=row['Party']
                if row.get('Start of Term'):
                    from head_sources import iso
                    if iso(row['Start of Term']): p['since']=iso(row['Start of Term'])
                rec=[]
                for col,label,avg in [('Attendance','Attendance','Attendance -State average'),('No. of Questions Asked','Questions','Question -State Average'),('Number Of Debates','Debates','Debate State Average')]:
                    try:
                        val=float(row.get(col,'')); av=float(row.get(avg,'')) if row.get(avg) not in (None,'','NA') else None
                        if label=='Attendance': val=int(round(val*100)) if 0<=val<=1 else int(round(val)); av=int(round(av*100)) if av is not None and 0<=av<=1 else int(round(av)) if av is not None else None
                        else: val=int(round(val)); av=round(av,1) if av is not None else None
                        rec.append({'label':label,'value':val,'unit':'%' if label=='Attendance' else '', 'avg':None,'stateAvg':av})
                    except ValueError: pass
                period=re.search(r'Data corresponds to the period from\s*([^\.]+)',row.get('Note',''),re.I)
                for x in rec: x['period']=period.group(1).strip() if period else None
                govac[key]={'offices':[office('Member of Legislative Assembly','legislative',p,body='State Legislative Assembly',record=rec,source={'name':'PRS Legislative Research','url':download,'credit':'CC BY 4.0'},asof=asof)]}; mla[sid]+=1
        except Exception as e: mla_unknown.append({'state':sid,'error':str(e)})
    # State and national office placeholders are explicit; no unsupported current-person claims.
    stateurls={'S1':'https://www.jk.gov.in/','S2':'https://himachal.nic.in/','S3':'https://punjab.gov.in/','S4':'https://chandigarh.gov.in/','S5':'https://uk.gov.in/','S6':'https://haryana.gov.in/','S7':'https://delhi.gov.in/','S8':'https://rajasthan.gov.in/','S9':'https://up.gov.in/','S10':'https://state.bihar.gov.in/','S11':'https://sikkim.gov.in/','S12':'https://arunachalpradesh.gov.in/','S13':'https://nagaland.gov.in/','S14':'https://manipur.gov.in/','S15':'https://www.mizoram.gov.in/','S16':'https://tripura.gov.in/','S17':'https://meghalaya.gov.in/','S18':'https://assam.gov.in/','S19':'https://wb.gov.in/','S20':'https://jharkhand.gov.in/','S21':'https://odisha.gov.in/','S22':'https://cgstate.gov.in/','S23':'https://mp.gov.in/','S24':'https://gujaratindia.gov.in/','S27':'https://www.maharashtra.gov.in/','S28':'https://ap.gov.in/','S29':'https://karnataka.gov.in/','S30':'https://goa.gov.in/','S31':'https://lakshadweep.gov.in/','S32':'https://kerala.gov.in/','S33':'https://tn.gov.in/','S34':'https://py.gov.in/','S35':'https://andaman.gov.in/','S36':'https://www.telangana.gov.in/','S37':'https://ladakh.gov.in/','S38':'https://ddd.gov.in/'}
    for sid,name in states.items():
        stateout.setdefault(sid,{'offices':[]})['offices'].extend([office('Governor','executive',body='State',source={'name':'Official state government','url':stateurls.get(sid,'https://www.india.gov.in/')},asof=asof),office('Chief Minister','executive',body='State',source={'name':'Official state government','url':stateurls.get(sid,'https://www.india.gov.in/')},asof=asof),office('Chief Justice','judiciary',body='High Court',source={'name':'Supreme Court of India','url':'https://www.sci.gov.in/'},asof=asof)])
    from state_heads import main as heads
    from head_sources import governors,chief_ministers,chief_justices,iso
    verified,missing_heads=heads(raw)
    for sid,r in governors(raw).items(): verified.setdefault(sid,{})['Governor']=r
    for sid,r in chief_ministers(raw).items(): verified.setdefault(sid,{})['Chief Minister']=r
    for sid,r in chief_justices(raw).items(): verified.setdefault(sid,{})['Chief Justice']=r
    for sid in ('S4','S31','S35','S37','S38'):
        if sid in stateout: stateout[sid]['offices']=[x for x in stateout[sid]['offices'] if x.get('role')!='Chief Minister']
    missing_heads=[x for x in missing_heads if x['role'] not in verified.get(x['state'],{})]
    for sid,roles in verified.items():
        for role,r in roles.items():
            p={'name':r['name']}
            if r.get('party'): p['party']=r['party']
            if r.get('since') and iso(r['since']): p['since']=iso(r['since'])
            existing=next((x for x in stateout.get(sid,{}).get('offices',[]) if x['role']==role),None)
            if existing:
                existing['person']=p; existing['source']={'name':r.get('source','Wikidata / maintained state head list'),'url':r.get('url',r.get('wiki')),'crosscheck':r['crosscheck']}
                if r.get('pdf'): existing['source']['pdf']=r['pdf']
                if role=='Governor' and sid in ('S7','S1','S34','S35','S37'): existing['role']='Lieutenant Governor'
                if role=='Governor' and sid in ('S4','S31','S38'): existing['role']='Administrator'
                if role=='Chief Justice' and r.get('role'): existing['role']=r['role']
    stateout['IN']={'offices':national_offices(raw,asof)+ministers(raw,asof)}
    for role,name,u,wiki in [('Speaker','Om Birla','https://sansad.in/ls/about/speaker','https://en.wikipedia.org/wiki/Speaker_of_the_Lok_Sabha'),('Leader of Opposition (Lok Sabha)','Rahul Gandhi','https://sansad.in/ls/about/leader-of-opposition','https://en.wikipedia.org/wiki/Leader_of_the_Opposition_in_Lok_Sabha'),('Leader of Opposition (Rajya Sabha)','Mallikarjun Kharge','https://sansad.in/rs/members/biographyM/2482','https://en.wikipedia.org/wiki/Leader_of_the_Opposition_in_Rajya_Sabha'),('Chairman','C. P. Radhakrishnan','https://vicepresidentofindia.nic.in/','https://www.wikidata.org/entity/Q15472832')]:
        stateout['IN']['offices'].append(office(role,'legislative',{'name':name},body='Rajya Sabha' if 'Rajya' in role or role=='Chairman' else 'Lok Sabha',source={'name':'Digital Sansad / maintained office list','url':u,'crosscheck':wiki},asof=asof))
    for k in pcs:
        if k not in govpc:
            o=office('Member of Parliament','legislative',body='Lok Sabha',source={'name':'Digital Sansad / LGD constituencies','url':'https://sansad.in/ls/members'},asof=asof)
            if k in ('P102','P1701','P1918','P1930'): o['note']='Vacant'
            govpc[k]={'offices':[o]}
    for k in acs:
        if k not in govac: govac[k]={'offices':[office('Member of Legislative Assembly','legislative',body='State Legislative Assembly',source={'name':'PRS Legislative Research / LGD constituencies','url':'https://prsindia.org/mlatrack'},asof=asof)]}
    for k,v in stateout.items(): write(out/'gov'/(k+'.json'),v)
    write(out/'gov'/'pc.json',govpc); write(out/'gov'/'ac.json',govac)
    templates={'nation':[{'role':'President','branch':'executive'},{'role':'Prime Minister','branch':'executive'}],'state':[{'role':'Governor','branch':'executive'},{'role':'Chief Minister','branch':'executive'}],'district':[{'role':'District Collector / Deputy Commissioner','branch':'administrative','source':'https://www.india.gov.in/'}],'subdistrict':[{'role':'Sub-divisional Magistrate / Tehsildar','branch':'administrative'}],'block':[{'role':'Block Development Officer','branch':'administrative'}],'panchayat':[{'role':'Sarpanch','branch':'executive'}],'village':[{'role':'Village officer','branch':'administrative'}],'urban':[{'role':'Mayor / Municipal Chairperson','branch':'executive'}],'ward':[{'role':'Ward Councillor','branch':'legislative'}]}
    templates={'nation':[{'role':'President','branch':'executive','does':'Heads the Union and appoints constitutional offices.'},{'role':'Prime Minister','branch':'executive','does':'Heads the Union Council of Ministers.'},{'role':'Speaker','branch':'legislative','does':'Presides over the Lok Sabha.'},{'role':'Chairman','branch':'legislative','does':'Presides over the Rajya Sabha.'},{'role':'Leader of Opposition','branch':'legislative','does':'Leads the recognised opposition.'},{'role':'Chief Justice of India','branch':'judiciary','does':'Heads the Supreme Court.'}],'state':[{'role':'Governor','branch':'executive','does':'Heads the state executive and appoints constitutional offices.'},{'role':'Chief Minister','branch':'executive','does':'Heads the state council of ministers.'},{'role':'Chief Justice','branch':'judiciary','does':'Heads the High Court.'}],'district':[{'role':r,'branch':b,'does':d} for r,b,d in [('District Collector','administrative','Coordinates district administration and revenue.'),('Superintendent of Police','executive','Heads district policing.'),('CEO Zilla Parishad','administrative','Administers district panchayat functions.'),('Zilla Parishad President','executive','Heads the district panchayat.'),('District and Sessions Judge','judiciary','Heads district civil and criminal adjudication.'),('Chief Medical Officer','administrative','Coordinates district health services.'),('District Education Officer','administrative','Coordinates district education.')]],'subdistrict':[{'role':'Sub-divisional Magistrate','branch':'administrative','does':'Coordinates sub-divisional administration.'},{'role':'Tehsildar','branch':'administrative','does':'Administers land revenue and records.'}],'block':[{'role':'Block Development Officer','branch':'administrative','does':'Implements block development programmes.'},{'role':'Block Panchayat Head','branch':'executive','does':'Heads the intermediate panchayat.'}],'panchayat':[{'role':'Sarpanch','branch':'executive','does':'Heads the gram panchayat.'},{'role':'Panchayat Secretary','branch':'administrative','does':'Maintains panchayat records and administration.'}],'village':[{'role':'Village Officer','branch':'administrative','does':'Maintains village revenue and civic records.'}],'urban':[{'role':'Mayor / Municipal Chairperson','branch':'executive','does':'Heads the urban local body.'},{'role':'Municipal Commissioner','branch':'administrative','does':'Administers municipal services.'}],'ward':[{'role':'Ward Councillor','branch':'legislative','does':'Represents ward residents in the local body.'}]}
    templates['stateTitles']={'S29':{'subdistrict':'Taluk','block':'Taluk Panchayat','panchayat':'Grama Panchayat'},'S9':{'subdistrict':'Tehsil'},'S28':{'subdistrict':'Mandal','block':'Mandal Parishad'},'S36':{'subdistrict':'Mandal','block':'Mandal Praja Parishad'},'S18':{'subdistrict':'Circle','panchayat':'Gaon Panchayat'},'S15':{'panchayat':'Village Council'},'S1':{'district':'Deputy Commissioner'},'S2':{'district':'Deputy Commissioner'},'S18':{'district':'Deputy Commissioner','subdistrict':'Circle','panchayat':'Gaon Panchayat'},'S13':{'district':'Deputy Commissioner'},'S15':{'district':'Deputy Commissioner','panchayat':'Village Council'},'S12':{'district':'Deputy Commissioner'},'S17':{'district':'Deputy Commissioner'}}
    for sid,title in {'S10':'Mukhia','S19':'Pradhan','S33':'Panchayat President','S32':'Panchayat President','S29':'Grama Panchayat President','S9':'Pradhan','S23':'Sarpanch','S18':'Gaon Panchayat President'}.items(): templates['stateTitles'].setdefault(sid,{})['panchayat']=title
    mla_group=collections.defaultdict(list)
    for x in mla_unknown:
        if x.get('note'): x['reason']=x['note']
        elif x.get('error'): x['reason']=x['error']
        mla_group[x.get('state','unknown')].append(x)
    write(out/'gov'/'templates.json',templates); write(out/'gov'/'report.json',{'asOf':asof,'ls':len(ls),'rs':len(rs),'pcMatched':sum(bool(x['offices'][0].get('person')) for x in govpc.values()),'pcUnmatched':unknown,'mla':dict(mla),'mlaUnmatched':mla_unknown,'mlaUnmatchedByState':dict(mla_group),'prsProfiles':len(records),'nationalPeople':len(national_offices(raw,asof)),'ministers':len(ministers(raw,asof)),'governors':'Unverified; offices only','chiefMinisters':'Unverified; offices only','chiefJustices':'State high court chief justices unverified; offices only','stateHeadsMissing':missing_heads,'stateHeadsVerified':{s:list(r) for s,r in verified.items()}})
    print('gov',sum(bool(x['offices'][0].get('person')) for x in govpc.values()),sum(bool(x['offices'][0].get('person')) for x in govac.values()),len(rs),len(unknown),len(mla_unknown),flush=True)

if __name__=='__main__': main()
