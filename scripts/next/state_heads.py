"""Cross-check maintained state head lists against official pages and Wikidata P39."""
import concurrent.futures,json,re
from pathlib import Path
from urllib.parse import urljoin
import requests
from bs4 import BeautifulSoup
from sources import get_html,get_json,write,norm

WIKI={'Chief Minister':'https://en.wikipedia.org/wiki/List_of_current_Indian_chief_ministers','Governor':'https://en.wikipedia.org/wiki/List_of_current_Indian_governors','Chief Justice':'https://en.wikipedia.org/wiki/List_of_current_Indian_chief_justices'}
STATE={'Andhra Pradesh':'S28','Arunachal Pradesh':'S12','Assam':'S18','Bihar':'S10','Chhattisgarh':'S22','Goa':'S30','Gujarat':'S24','Haryana':'S6','Himachal Pradesh':'S2','Jharkhand':'S20','Karnataka':'S29','Kerala':'S32','Madhya Pradesh':'S23','Maharashtra':'S27','Manipur':'S14','Meghalaya':'S17','Mizoram':'S15','Nagaland':'S13','Odisha':'S21','Punjab':'S3','Rajasthan':'S8','Sikkim':'S11','Tamil Nadu':'S33','Telangana':'S36','Tripura':'S16','Uttar Pradesh':'S9','Uttarakhand':'S5','West Bengal':'S19','Delhi':'S7','National Capital Territory of Delhi':'S7','Jammu and Kashmir':'S1','Puducherry':'S34','Pondicherry':'S34','Ladakh':'S37','Andaman and Nicobar Islands':'S35','Chandigarh':'S4','Dadra and Nagar Haveli and Daman and Diu':'S38','Lakshadweep':'S31'}
COURTS={'Allahabad':['S9'],'Andhra Pradesh':['S28'],'Bombay':['S27','S30','S38'],'Calcutta':['S19','S35'],'Chhattisgarh':['S22'],'Delhi':['S7'],'Gauhati':['S18','S12','S13','S14','S15'],'Gujarat':['S24'],'Himachal Pradesh':['S2'],'Jammu and Kashmir and Ladakh':['S1','S37'],'Jharkhand':['S20'],'Karnataka':['S29'],'Kerala':['S32','S31'],'Madhya Pradesh':['S23'],'Madras':['S33','S34'],'Manipur':['S14'],'Meghalaya':['S17'],'Orissa':['S21'],'Patna':['S10'],'Punjab and Haryana':['S3','S6','S4'],'Rajasthan':['S8'],'Sikkim':['S11'],'Telangana':['S36'],'Tripura':['S16'],'Uttarakhand':['S5']}


def clean(s): return re.sub(r'\s+',' ',re.sub(r'\[.*?\]|\(.*?\)','',s)).strip()

def wiki_rows(raw):
 out={}
 for role,url in WIKI.items():
  s=BeautifulSoup(get_html(url,raw,'wiki-'+role.replace(' ','-')),'html.parser')
  for table in s.select('table.wikitable'):
   headers=[clean(x.get_text(' ',strip=True)).lower() for x in table.select('tr:first-child th')]
   if role=='Chief Minister' and any('chief minister' in h for h in headers): continue
   if role=='Chief Justice': idx=next((i for i,x in enumerate(headers) if 'high court' in x),None); ni=next((i for i,x in enumerate(headers) if 'chief justice' in x),None); di=next((i for i,x in enumerate(headers) if 'date of appointment' in x),None)
   else: idx=next((i for i,x in enumerate(headers) if 'state' in x or 'union territories' in x),None); ni=next((i for i,x in enumerate(headers) if 'officeholder' in x),None); di=next((i for i,x in enumerate(headers) if 'took office' in x or 'assumed office' in x),None)
   if idx is None or ni is None: continue
   for tr in table.select('tr'):
    cells=tr.find_all(['td','th'],recursive=False)
    if len(cells)<=ni: continue
    place=clean(cells[idx].get_text(' ',strip=True)); name=clean(cells[ni].get_text(' ',strip=True)); date=clean(cells[di].get_text(' ',strip=True)) if di is not None and len(cells)>di else ''
    if not name or name.lower() in ('officeholder','chief justice','portrait'): continue
    if role=='Chief Justice': states=next((v for k,v in COURTS.items() if k.lower() in place.lower()),[])
    else: states=[STATE.get(place)] if STATE.get(place) else []
    for sid in states:
     if not sid: continue
     a=cells[ni].find('a',href=True); link=urljoin('https://en.wikipedia.org',a['href']) if a else url
     refs=[]
     for ref in tr.select('a[href^="#cite_note"]'):
      node=s.select_one(ref['href'])
      if node:
       refs.extend(x['href'] for x in node.select('a.external[href]') if x['href'].startswith('http'))
     party=''
     if role=='Chief Minister':
      pi=next((i for i,x in enumerate(headers) if 'party' in x),None)
      if pi is not None and len(cells)>pi: party=clean(cells[pi].get_text(' ',strip=True))
     if party not in ('BJP','INC','TDP','JSP','JD(U)','JD (U)','AAP','DMK','AIADMK','BJD','TRS','BRS','NCP','Shiv Sena','SP','RJD','CPI(M)','CPI','AGP','NPP','NDPP','MNF','ZPM','SKM','Yuvajana Sramika Rythu Congress Party'): party=''
     out[(sid,role)]={'name':name,'since':date,'party':party,'wiki':url,'link':link,'place':place,'refs':refs,'state':sid}
 return out


def cross(raw,row,role):
 name=row['name']; key='head-'+norm(name)
 court_urls={'Allahabad':'https://www.allahabadhighcourt.in/','Andhra Pradesh':'https://aphc.gov.in/','Bombay':'https://bombayhighcourt.nic.in/','Calcutta':'https://www.calcuttahighcourt.gov.in/','Chhattisgarh':'https://highcourt.cg.gov.in/','Delhi':'https://delhihighcourt.nic.in/','Gauhati':'https://ghconline.gov.in/','Gujarat':'https://gujarathighcourt.nic.in/','Himachal Pradesh':'https://hphighcourt.nic.in/','Jammu and Kashmir':'https://jkhighcourt.nic.in/','Jharkhand':'https://jharkhandhighcourt.nic.in/','Karnataka':'https://karnatakajudiciary.kar.nic.in/','Kerala':'https://highcourt.kerala.gov.in/','Madhya Pradesh':'https://mphc.gov.in/','Madras':'https://www.hcmadras.tn.nic.in/','Manipur':'https://hcmimphal.nic.in/','Meghalaya':'https://meghalayahighcourt.nic.in/','Orissa':'https://orissahighcourt.nic.in/','Patna':'https://patnahighcourt.gov.in/','Punjab and Haryana':'https://highcourtchd.gov.in/','Rajasthan':'https://hcraj.nic.in/','Sikkim':'https://hcs.gov.in/','Telangana':'https://tshc.gov.in/','Tripura':'https://thc.nic.in/','Uttarakhand':'https://highcourtofuttarakhand.gov.in/'}
 if role=='Chief Justice':
  for court,u in court_urls.items():
   if court.lower() in row['place'].lower():
    try:
     text=get_html(u,raw,key+'-court'); normalized=norm(BeautifulSoup(text,'html.parser').get_text(' ',strip=True))
     if norm(name) in normalized: return u
    except Exception: pass
    break
 official={'S29':'https://lokbhavan.karnataka.gov.in/','S10':'https://governor.bih.nic.in/','S6':'https://lokbhavan.haryana.gov.in','S24':'https://lokbhavan.gujarat.gov.in/Index','S2':'https://himachalrajbhavan.nic.in/','S32':'https://lokbhavan.kerala.gov.in/','S11':'https://rajbhavansikkim.gov.in/','S5':'https://governoruk.gov.in/'}
 if role=='Governor' and row.get('state') in official:
  try:
   u=official[row['state']]; text=get_html(u,raw,key+'-official'); normalized=norm(BeautifulSoup(text,'html.parser').get_text(' ',strip=True))
   if norm(name) in normalized: return u
  except Exception: pass
 for ref in row.get('refs',[]):
  try:
   if 'wikipedia' in ref: continue
   text=get_html(ref,raw,key+'-ref-'+str(abs(hash(ref))))
   if name.lower() in BeautifulSoup(text,'html.parser').get_text(' ',strip=True).lower(): return ref
  except Exception: pass
 try:
  s=get_json('https://www.wikidata.org/w/api.php?action=wbsearchentities&search='+requests.utils.quote(name)+'&language=en&format=json',raw,key)
  matches=s.get('search',[])
  if not matches: return None
  q=matches[0]['id']; e=get_json('https://www.wikidata.org/w/api.php?action=wbgetentities&ids='+q+'&languages=en&props=claims%7Clabels&format=json',raw,key+'-entity')['entities'][q]
  ids=[]
  for c in e.get('claims',{}).get('P39',[]):
   if c.get('qualifiers',{}).get('P582'): continue
   v=c.get('mainsnak',{}).get('datavalue',{}).get('value',{}).get('id')
   if v: ids.append(v)
  if not ids: return None
  labs=get_json('https://www.wikidata.org/w/api.php?action=wbgetentities&ids='+'|'.join(ids)+'&languages=en&props=labels&format=json',raw,key+'-offices')['entities']
  for x in labs.values():
   label=x.get('labels',{}).get('en',{}).get('value','').lower(); place=row['place'].lower(); target=role.lower()
   if target in label and (place in label or (place=='national capital territory of delhi' and 'delhi' in label) or (role=='Chief Justice' and any(k.lower() in label for k in COURTS if row['place'].startswith(k)))):
    return 'https://www.wikidata.org/entity/'+q
 except Exception: pass
 return None


def main(raw):
 rows=wiki_rows(raw); result={}; missing=[]
 with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
  jobs={ex.submit(cross,raw,r,role):(sid,role,r) for (sid,role),r in rows.items()}
  for f in concurrent.futures.as_completed(jobs):
   sid,role,r=jobs[f]; link=f.result()
   if link: r['crosscheck']=link; result.setdefault(sid,{})[role]=r
   else: missing.append({'state':sid,'role':role,'name':r['name'],'wiki':r['wiki']})
 return result,missing
