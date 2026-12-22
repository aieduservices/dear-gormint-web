"""Build the place index and district unit trees from LGD and boundary data."""
import collections
import re
from pathlib import Path
import duckdb
from sources import args, asset, lgd_asset, write, source, sid, norm

LEVELS = [
('nation','', 'Nation','Nation',['India','Bharat','भारत'],{}),
('state','S','State','States',['state','UT','union territory','pradesh','राज्य'],{}),
('district','D','District','Districts',['district','zilla','jilla','जिला'],{}),
('subdistrict','T','Sub-district','Sub-districts',['subdistrict','tehsil','taluk','taluka','mandal','circle','tahsil','tehshil','तहसील','तालुका','मंडल'],{'S29':'Taluk','S9':'Tehsil','S28':'Mandal','S36':'Mandal','S18':'Circle','S27':'Taluka','S1':'Tehsil','S2':'Tehsil','S16':'Taluka','S32':'Taluk','S33':'Taluk','S10':'Sub-division'}),
('block','B','Block','Blocks',['block','development block','panchayat samiti','mandal parishad','janpad panchayat','block development office','ब्लॉक','पंचायत समिति'],{'S29':'Taluk Panchayat','S28':'Mandal Parishad','S36':'Mandal Praja Parishad','S18':'Anchalik Panchayat','S23':'Janpad Panchayat'}),
('panchayat','G','Gram Panchayat','Gram Panchayats',['panchayat','gram panchayat','gaon panchayat','village council','village panchayat','grampanchayat','ग्राम पंचायत','गांव पंचायत'],{'S15':'Village Council','S18':'Gaon Panchayat','S29':'Grama Panchayat','S32':'Grama Panchayat','S13':'Village Council','S12':'Village Council'}),
('village','V','Village','Villages',['village','gaon','gram','gramam','गांव','ग्राम'],{}),
('urban','U','Urban local body','Urban local bodies',['municipality','municipal corporation','nagar nigam','nagar palika','town panchayat','city','ULB','नगर पालिका','नगर निगम'],{}),
('ward','W','Ward','Wards',['ward','division','prabhag','vibhag','वार्ड','प्रभाग'],{'S29':'Ward','S27':'Prabhag','S32':'Division','S33':'Ward','S28':'Division','S36':'Division'}),
('pc','P','Parliament constituency','Parliament constituencies',['Lok Sabha','parliament','parliamentary constituency','MP','लोकसभा','संसद'],{}),
('ac','A','Assembly constituency','Assembly constituencies',['assembly','Vidhan Sabha','MLA','legislative assembly','विधानसभा'],{})]


def find(raw, table, directory='lgd'):
    if directory=='boundaries': return Path(raw)/'boundaries'/table
    return next((Path(raw)/'lgd').glob(table+'.*.parquet'))


def rows(db, path, columns, where='', group=None):
    fields=','.join(columns); src='read_parquet(?)'
    if 'bbox' in columns and Path(path).name in ('LGD_Subdistricts.parquet','LGD_Blocks.parquet','SBM_Wards.parquet','SBM_ULBs.parquet'):
        db.execute('LOAD spatial')
        src='(SELECT *, ST_Centroid(geometry) _centroid FROM read_parquet(?))'
        fields=fields.replace('bbox','struct_pack(xmin:=ST_X(_centroid),ymin:=ST_Y(_centroid),xmax:=ST_X(_centroid),ymax:=ST_Y(_centroid)) AS bbox')
    query=f'SELECT {fields} FROM {src} {where}'
    if group: query+=' GROUP BY '+group
    return db.execute(query,[str(path)]).fetchall()


def good(v):
    return '' if v is None else str(v).strip()


def code(v):
    s=good(v)
    if s in ('','0','None','nan'): return None
    return re.sub(r'\.0$','',s)


def bbox(r):
    if not r: return None
    return [round(r[k],4) for k in ('xmin','ymin','xmax','ymax')]


def center(r):
    if not r or any(r.get(k) is None for k in ('xmin','ymin','xmax','ymax')): return (None,None)
    return round((r['ymin']+r['ymax'])/2,4),round((r['xmin']+r['xmax'])/2,4)


def title(s):
    s=good(s)
    if not s: return ''
    s=re.sub(r'\s*\(Gba\)\s*','',s,flags=re.I); s=re.sub(r'^The\s+','',s,flags=re.I); s=re.sub(r'\s+',' ',s).strip()
    words=s.split(' '); small={'and','of','the','in','for','to','at','by','with','or'}
    return ' '.join(w.lower() if i and w.lower() in small else (w.capitalize() if w.isupper() or w.islower() else w) for i,w in enumerate(words))


def main():
    a=args('Build index and district unit trees').parse_args(); raw=a.raw; out=a.out; db=duckdb.connect(); db.execute("SET memory_limit='3GB'"); db.execute('SET threads=4'); db.execute('INSTALL spatial'); db.execute('LOAD spatial')
    for f in ['LGD_States.parquet','LGD_Districts.parquet','LGD_Subdistricts.parquet','LGD_Blocks.parquet','LGD_panchayats.parquet','LGD_Villages.parquet','LGD_Parliament_Constituencies.parquet','LGD_Assembly_Constituencies.parquet','SBM_Wards.parquet','SBM_ULBs.parquet']:
        if not (raw/'boundaries'/f).exists(): asset(raw, {'LGD_States.parquet':'states','LGD_Districts.parquet':'districts','LGD_Subdistricts.parquet':'subdistricts','LGD_Blocks.parquet':'blocks','LGD_panchayats.parquet':'panchayats','LGD_Villages.parquet':'villages','LGD_Parliament_Constituencies.parquet':'constituencies','LGD_Assembly_Constituencies.parquet':'constituencies','SBM_Wards.parquet':'urban','SBM_ULBs.parquet':'urban'}[f],f)
    for t in ['states','districts','subdistricts','blocks','villages','gp_mapping','pri_local_bodies','urban_local_bodies','urban_local_body_wards','statewise_ulbs_coverage','traditional_local_bodies','tlb_villages']:
        if not next((raw/'lgd').glob(t+'.*.parquet'),None): lgd_asset(raw,t)
    def b(f): return find(raw,f,'boundaries')
    def l(t): return find(raw,t)
    states={}; districts={}; pcs=[]; search=[]; acs=collections.defaultdict(list); units=collections.defaultdict(dict); levels=[dict(key=k,prefix=p,name=n,plural=pl,synonyms=s,stateNames=sn) for k,p,n,pl,s,sn in LEVELS]
    stdata={str(r[0]):r for r in rows(db,l('states'),['state_code','state_name','state_name_local','state_or_ut'])}
    for i,n,bb in rows(db,b('LGD_States.parquet'),['State_LGD','STNAME','bbox']):
        if not code(i): continue
        local=stdata.get(str(i),()); name=title(local[1] if local else n); states[sid(i,'S')]=[sid(i,'S'),name,*center(bb), {'ut':True,'bbox':bbox(bb)} if len(local)>3 and local[3]=='U' else {'bbox':bbox(bb)}]
        search.append([sid(i,'S'),name,'India'])
    for i,n,s,bb in rows(db,b('LGD_Districts.parquet'),['dist_lgd','dtname','state_lgd','bbox']):
        if not code(i) or sid(s,'S') not in states: continue
        key=sid(i,'D'); districts[key]=[key,title(n),sid(s,'S'),*center(bb),bbox(bb)]; search.append([key,title(n),states[sid(s,'S')][1]])
    for i,n,s in rows(db,b('LGD_Parliament_Constituencies.parquet'),['pc_id','pc_name','State_LGD']):
        if not code(i): continue
        key=sid(i,'P'); pcs.append([key,title(n),sid(s,'S')]); search.append([key,title(n),states.get(sid(s,'S'),['',''])[1]])
    for i,n,p,d in rows(db,b('LGD_Assembly_Constituencies.parquet'),['AC_ID','ac_name','pc_id','Dist_LGD']):
        if not code(i): continue
        key=sid(i,'A'); dk=sid(d,'D')
        if not title(n): continue
        if not any(x[0]==key for x in acs[dk]): acs[dk].append([key,title(n),sid(p,'P') if code(p) else None])
        if not any(x[0]==key for x in search): search.append([key,title(n),districts.get(dk,['',''])[1],dk])
    def add(d,key,name,parent,bb=None,extra=None,searchable=False):
        if not d or not key or not parent or not name: return
        if d not in districts: return
        if key in units[d]: return
        e={k:v for k,v in (extra or {}).items() if v not in (None,'',[],{})}
        units[d][key]=[key,title(name),parent,*center(bb),e] if e else [key,title(name),parent,*center(bb)]
        if searchable and key[0] in 'TBU': search.append([key,title(name),districts[d][1],d])
    tdirectory={code(r[0]):sid(r[1],'D') for r in rows(db,l('subdistricts'),['subdistrict_code','district_code']) if code(r[0])}
    bdirectory={code(r[0]):sid(r[1],'D') for r in rows(db,l('blocks'),['block_code','district_code']) if code(r[0])}
    seen_t={}; seen_b={}
    for i,n,d,bb in rows(db,b('LGD_Subdistricts.parquet'),['subdt_lgd','sdtname','dist_lgd','bbox']):
        if not code(i): continue
        dk=sid(d,'D'); key=sid(i,'T'); canonical=tdirectory.get(code(i))
        if canonical and canonical in districts: dk=canonical
        if key in seen_t: continue
        if dk not in districts: continue
        seen_t[key]=dk; add(dk,key,n,dk,bb,searchable=True)
    for i,n,d,bb in rows(db,b('LGD_Blocks.parquet'),['block_lgd','block_name','dist_lgd','bbox']):
        if not code(i): continue
        dk=sid(d,'D'); key=sid(i,'B'); canonical=bdirectory.get(code(i))
        if canonical and canonical in districts: dk=canonical
        if key in seen_b: continue
        if dk not in districts: continue
        seen_b[key]=dk; add(dk,key,n,dk,bb,searchable=True)
    localblocks={str(r[0]):r[1] for r in rows(db,l('blocks'),['block_code','block_name_local'])}
    for d,items in units.items():
        for k,v in items.items():
            if k.startswith('B') and localblocks.get(k[1:]): v.append({'local':localblocks[k[1:]]})
    # LGD maps villages to their bodies. These are the authoritative body and parent joins.
    gpmap=collections.defaultdict(list)
    for v,g,d,t in rows(db,l('gp_mapping'),['village_code','local_body_code','district_code','subdistrict_code']):
        if code(g) and code(d): gpmap[code(g)].append((code(v),sid(d,'D'),sid(t,'T')))
    pri={code(r[0]):r for r in rows(db,l('pri_local_bodies'),['local_body_code','local_body_name','local_body_name_local','local_body_type_code']) if code(r[0])}
    gp={}
    db.execute('LOAD spatial')
    q="""SELECT gp_code,first(gp_name),first(dt_lgd),first(sdt_lgd),first(blk_lgdcod),struct_pack(xmin:=ST_X(ST_Centroid(ST_Union_Agg(ST_MakeValid(geometry)))),ymin:=ST_Y(ST_Centroid(ST_Union_Agg(ST_MakeValid(geometry)))),xmax:=ST_X(ST_Centroid(ST_Union_Agg(ST_MakeValid(geometry)))),ymax:=ST_Y(ST_Centroid(ST_Union_Agg(ST_MakeValid(geometry))))),first(pan_local) FROM read_parquet(?) WHERE gp_code IS NOT NULL AND gp_code<>'' GROUP BY gp_code"""
    for i,n,d,t,block,bb,local in db.execute(q,[str(b('LGD_panchayats.parquet'))]).fetchall():
        if not code(i): continue
        key=sid(i,'G'); dk=sid(d,'D'); tk=sid(t,'T'); bk=sid(block,'B') if code(block) else None
        if key not in gp: gp[key]=(dk,tk,bk,title(n),bb,local)
        elif gp[key][4] is None and bb: gp[key]=(dk,tk,bk,title(n),bb,local)
    for g,items in gpmap.items():
        if not any(x[0] for x in items): continue
        d=collections.Counter(x[1] for x in items).most_common(1)[0][0]; t=collections.Counter(x[2] for x in items if x[2]).most_common(1); t=t[0][0] if t else None
        key='G'+g
        if key not in gp:
            rec=pri.get(g); gp[key]=(d,t,None,rec[1] if rec else '',None,rec[2] if rec else None)
        elif gp[key][0] not in districts or gp[key][0]!=d:
            old=gp[key]; gp[key]=(d,t,old[2] if old[0]==d else None,old[3],old[4],old[5])
    bts=collections.defaultdict(collections.Counter)
    for d,t,block,n,bb,local in gp.values():
        if block and t and block in units[d] and t in units[d]: bts[(d,block)][t]+=1
    for (d,block),choices in bts.items():
        if len(choices)==1: units[d][block][2]=next(iter(choices))
    seen_g=set()
    for g,(d,t,block,n,bb,local) in gp.items():
        if not n: n=pri.get(g[1:],('','',''))[1]
        if not n: continue
        if g in seen_g: continue
        if d not in districts: continue
        seen_g.add(g)
        if block and block not in units[d]: block=None
        parent=block if block else t if t in units[d] else d
        add(d,g,n,parent,bb,{'b':block,'local':local})
    # Traditional village bodies are not necessarily in the boundary GP table.
    traditional={code(r[0]):r for r in rows(db,l('traditional_local_bodies'),['local_body_code','local_body_name','local_body_name_local','local_body_level']) if code(r[0])}
    for g,v,d,t in rows(db,l('tlb_villages'),['local_body_code','village_code','district_code','subdistrict_code']):
        if not code(g) or not code(v): continue
        key=sid(g,'G'); dk=sid(d,'D'); tk=sid(t,'T'); rec=traditional.get(code(g)); n=rec[1] if rec else ''
        if n and key not in seen_g:
            add(dk,key,n,tk if tk in units[dk] else dk,None,{'local':rec[2] if rec else None}); seen_g.add(key)
    # The village directory gives all official village names and local-script names.
    village_seen=set()
    for i,n,d,t,local in rows(db,l('villages'),['village_code','village_name','district_code','subdistrict_code','village_name_local']):
        if not code(i): continue
        key=sid(i,'V'); dk=sid(d,'D'); tk=sid(t,'T')
        if key in village_seen: continue
        village_seen.add(key); add(dk,key,n,tk if tk in units[dk] else dk,None,{'local':local})
    for v,g,d,t in rows(db,l('gp_mapping'),['village_code','local_body_code','district_code','subdistrict_code']):
        key=sid(v,'V'); dk=sid(d,'D'); gk=sid(g,'G')
        if key in units[dk] and gk in units[dk]: units[dk][key][2]=gk
    for g,v,d,t in rows(db,l('tlb_villages'),['local_body_code','village_code','district_code','subdistrict_code']):
        key=sid(v,'V'); dk=sid(d,'D'); gk=sid(g,'G')
        if key in units[dk] and gk in units[dk]: units[dk][key][2]=gk
    # Urban census-to-LGD mapping is many-to-one in a handful of directory rows.
    urban={}
    for c,n,local,cen in rows(db,l('urban_local_bodies'),['local_body_code','local_body_name','local_body_name_local','local_body_census_2011_code']):
        if not code(c): continue
        urban[code(c)]=(n,local,code(cen))
    census=collections.defaultdict(list)
    for c,(n,local,cen) in urban.items():
        if cen: census[cen].append(c)
    uareas=collections.defaultdict(set)
    for c,d in rows(db,l('statewise_ulbs_coverage'),['local_body_code','district_code']):
        if code(c) and code(d): uareas[code(c)].add(sid(d,'D'))
    census_d={code(r[0]):sid(r[1],'D') for r in rows(db,l('districts'),['district_census_2011_code','district_code']) if code(r[0])}
    from ward_data import body_aliases,fallback_rows,config
    lookup=body_aliases(); matched=collections.Counter(); unmapped=[]; ubbox={}
    for cen,n,d,bb in rows(db,b('SBM_ULBs.parquet'),['ulbcode','ulbnm','distcode','bbox']):
        if not code(cen): continue
        if cen not in ubbox or ubbox[cen][0] is None: ubbox[cen]=(bb,n)
    for cen,n,d,bb in rows(db,b('SBM_Wards.parquet'),['ulbcode','ulbname','districtcode','bbox'],"where ulbcode is not null and ulbcode<>''"):
        cen=code(cen)
        if not cen or cen in lookup: continue
        candidates=census.get(cen,[])
        if len(candidates)!=1: continue
        lookup[cen]=candidates[0]
    for cen,c in lookup.items():
        n,local,_=urban[c]; bb,ngeo=ubbox.get(cen,(None,'')); ds=uareas.get(c,set())
        if not ds:
            d=next((census_d.get(code(r[0])) for r in rows(db,b('SBM_Wards.parquet'),['districtcode'],f"where ulbcode='{cen}' limit 1")),None)
            if d: ds.add(d)
        if not ds: continue
        for d in ds:
            if d not in districts: continue
            add(d,'U'+c,n or ngeo,d,bb,{'local':local,'note':'Spans multiple districts' if len(ds)>1 else None},True)
    wards=collections.defaultdict(dict)
    for cen,wn,wc,d,bb in rows(db,b('SBM_Wards.parquet'),['ulbcode','wardname','wardcode','districtcode','bbox'],"where ulbcode is not null and ulbcode<>''"):
        cen=code(cen); wc=code(wc); c=lookup.get(cen)
        if not c or not wc: continue
        if c not in urban: continue
        if not re.fullmatch(r'[0-9]+',wc):
            wc=re.sub(r'^(?:ward\s*(?:no\.?\s*:?\s*)?|w)(\d+)$',r'\1',wc,flags=re.I)
        if not re.fullmatch(r'[0-9]+',wc): continue
        key='W'+c+'-'+wc; dk=census_d.get(code(d)); ds=uareas.get(c,set()); dks=ds if dk not in ds else {dk}
        if not dks: dks={dk} if dk else set()
        for dk in dks:
            if dk not in districts or 'U'+c not in units[dk]: continue
            if key in units[dk]: continue
            add(dk,key,wn or ('Ward '+wc),'U'+c,bb)
            wards[dk][key]=True
    # Populate directory wards that have no SBM geometry; never invent centroids.
    for wc,wn,c in rows(db,l('urban_local_body_wards'),['ward_number','ward_name','local_body_code']):
        c=code(c); wc=code(wc)
        if not c or not wc or c not in urban: continue
        if not re.fullmatch(r'[0-9]+',wc):
            wc=re.sub(r'^(?:ward\s*(?:no\.?\s*:?\s*)?|w)(\d+)$',r'\1',wc,flags=re.I)
        if not re.fullmatch(r'[0-9]+',wc): continue
        key='W'+c+'-'+wc
        for dk in uareas.get(c,set()):
            if dk not in districts: continue
            if 'U'+c not in units[dk]:
                n,local,_=urban[c]; add(dk,'U'+c,n,dk,None,{'local':local},True)
            if key not in units[dk]: add(dk,key,wn or ('Ward '+wc),'U'+c)
    for body,wn,name,dk,x,y,layer in fallback_rows(raw,db):
        if body not in urban: continue
        ds=uareas.get(body,{dk}); primary=next((x['district'] for x in config()['fallback'] if x['body']==body),dk)
        if not ds: ds={dk}
        for d in ds:
            if d not in districts: continue
            if 'U'+body not in units[d]:
                n,local,_=urban[body]; add(d,'U'+body,n,d,None,{'local':local,'note':'Living Atlas fallback: '+layer},True)
            key='W'+body+'-'+wn
            if key in units[d] and units[d][key][3] is not None: continue
            if key in units[d]: units[d].pop(key)
            bb={'xmin':x,'xmax':x,'ymin':y,'ymax':y} if x is not None and y is not None else None
            add(d,key,name,'U'+body,bb)
    for d in uareas.get('276400',set()):
        if 'U276400' in units[d]:
            x=units[d]['U276400']
            if len(x)==5: x.append({})
            x[5]['note']='Legacy LGD East Delhi body; 2022 unified MCD ward polygons retained under this body because no unified LGD code is present.'
    for city in config()['bengaluru']:
        d='D525'; body=city['body']; n=city['name']; add(d,'U'+body,n,d,None,{'wardsNotMapped':True,'note':'2025 GBA corporation; 369-ward source unavailable; no ward geometry assigned'},True)
        if 'U'+body in units[d]:
            x=units[d]['U'+body]
            if len(x)==5: x.append({})
            x[1]=title(n); x[5]['wardsNotMapped']=True; x[5]['note']='2025 GBA corporation; 369-ward source unavailable; no ward geometry assigned'
    # Track ward coverage and mapping explicitly; no guessed mapping is emitted.
    all_census={code(r[0]) for r in rows(db,b('SBM_Wards.parquet'),['ulbcode'],"where ulbcode is not null and ulbcode<>''")}
    unmatched=sorted(all_census-set(lookup)); ambiguous={k:v for k,v in census.items() if k in all_census and len(v)!=1}
    ward_source=collections.Counter()
    for cen,wc in rows(db,b('SBM_Wards.parquet'),['ulbcode','wardcode']):
        ward_source['rows']+=1
        if not code(cen): ward_source['missingCensus']+=1
        elif code(cen) not in lookup: ward_source['unmatchedCensus']+=1
        elif not code(wc): ward_source['missingWard']+=1
        else: ward_source['matched']+=1
    counts=collections.Counter(); data_counts={}
    primary_map={x['lgd']:x['district'] for x in config()['aliases']}
    bybody=collections.defaultdict(list)
    for d,v in units.items():
        for k,x in v.items():
            if k.startswith('U'): bybody[k[1:]].append(d)
    for body,ds in bybody.items():
        if len(ds)<2: continue
        primary=primary_map.get(body)
        if primary not in ds: primary=sorted(ds)[0]
        for d in ds:
            x=units[d]['U'+body]
            if len(x)==5: x.append({})
            x[5]['primary']=d==primary
    for d in districts:
        v=units[d]
        # B is a sibling of T in the emitted tree so old clients can still walk the T branch.
        for key in list(v):
            if key.startswith('G') and v[key][2] in v and v[key][2].startswith('B'):
                bkey=v[key][2]
                # Contract tree asks B? > G, B has D parent in source; use B as parent when mapped.
        ordered=sorted(v.values(),key=lambda x:({'T':0,'B':1,'G':2,'U':1,'W':2,'V':3}.get(x[0][0],4),x[0]))
        for x in ordered: counts[x[0][0]]+=1
        write(out/'d'/(d+'.json'),{'id':d,'name':districts[d][1],'state':districts[d][2],'units':ordered,'acs':sorted(acs[d],key=lambda x:x[0])})
    sources=[source('boundaries','Indian administrative boundaries (LGD / SBM)','https://github.com/ramSeraph/indian_admin_boundaries','CC0',a.as_of),source('lgd','Local Government Directory (open data)','https://github.com/ramSeraph/opendata/releases/tag/lgd-parquet-latest','See source repository',a.as_of)]
    write(out/'index.json',{'asOf':a.as_of,'levels':levels,'states':sorted(states.values()),'districts':sorted(districts.values()),'pcs':sorted(set(tuple(x) for x in pcs)), 'sources':sources})
    unique_search={}
    for x in search:
        if x[0] not in unique_search or (not unique_search[x[0]][2] and x[2]): unique_search[x[0]]=x
    for x in unique_search.values():
        if x[0][0] in 'TBUA':
            primary=next((d for d,v in units.items() if x[0] in v and len(v[x[0]])>5 and v[x[0]][5].get('primary') is True),None)
            if primary: x[3:]=[primary]
            elif x[0][0]=='A': x[3:]=[sorted(d for d,v in acs.items() if any(y[0]==x[0] for y in v))[0]]
            elif len(x)<4: x.append(next((d for d,v in units.items() if x[0] in v),None))
    write(out/'search.json',sorted(unique_search.values()))
    report={'asOf':a.as_of,'counts':{'S':len(states),'D':len(districts),'P':len(set(x[0] for x in pcs)),'A':len(set(x[0] for x in search if x[0].startswith('A'))),**counts},'urbanCensus':{'sourceBodies':len(all_census),'matched':len(lookup),'unmatched':len(unmatched),'unmatchedCodes':unmatched,'ambiguous':ambiguous,'wardRows':dict(ward_source)},'sourceRows':{'states':len(states),'districts':len(districts),'subdistricts':db.execute('select count(*) from read_parquet(?)',[str(b('LGD_Subdistricts.parquet'))]).fetchone()[0],'blocks':db.execute('select count(*) from read_parquet(?)',[str(b('LGD_Blocks.parquet'))]).fetchone()[0],'gps':db.execute('select count(distinct gp_code) filter(where gp_code is not null and gp_code<>\'\') from read_parquet(?)',[str(b('LGD_panchayats.parquet'))]).fetchone()[0],'villages':db.execute('select count(distinct village_code) from read_parquet(?)',[str(l('villages'))]).fetchone()[0],'wards':db.execute('select count(*) from read_parquet(?)',[str(b('SBM_Wards.parquet'))]).fetchone()[0]}}
    import json
    cities=json.loads((Path(__file__).parent/'curated'/'cities.json').read_text(encoding='utf-8')); coverage=[]
    for city in cities:
        cn=norm(city); aliases={'Prayagraj':'Allahabad','Gurugram':'Gurgaon','Mysuru':'Mysore','Pimpri Chinchwad':'Pimpri','Kalyan Dombivli':'Kalyan','Hubballi Dharwad':'Hubli','Aurangabad':'Chhatrapati Sambhajinagar'}; pattern=aliases.get(city,city); matches=[]
        for d,v in units.items():
            for k,x in v.items():
                if k.startswith('U') and re.search(r'(?<![a-z])'+re.escape(pattern.lower())+r'(?![a-z])',x[1].lower()):
                    if not any(y[0]==k for y in matches): matches.append((k,x[1],d))
        if not matches: coverage.append({'city':city,'body':None,'name':None,'district':None,'wards':None,'geometry':None,'note':'No unambiguous LGD body match'})
        for body,name,d in matches:
            ws={k for v in units.values() for k,x in v.items() if k.startswith('W'+body[1:]+'-')}
            geo={k for v in units.values() for k,x in v.items() if k.startswith('W'+body[1:]+'-') and x[3] is not None}
            coverage.append({'city':city,'body':body,'name':name,'district':d,'wards':len(ws),'geometry':len(geo),'wardsNotMapped':bool(len(units[d][body])>5 and units[d][body][5].get('wardsNotMapped'))})
    write(out/'city-coverage.json',coverage)
    write(out/'units-report.json',report); print(report,flush=True)

if __name__=='__main__': main()
