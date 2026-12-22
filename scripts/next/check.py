"""Validate static output against sources and explicit contract invariants; nonzero on failure."""
import collections
import json
import re
import sys
from pathlib import Path
import duckdb
from sources import args


def main():
    a=args('Validate static data').parse_args(); out=a.out; raw=a.raw; errors=[]; warnings=[]; sizes=collections.Counter(); counts=collections.Counter(); allids={}; paths={}
    def load(path):
        if not path.exists(): errors.append('missing '+path.name); return {}
        try:
            b=path.read_bytes(); sizes[path.parent.name]+=len(b); return json.loads(b)
        except Exception as e: errors.append(path.name+': '+str(e)); return {}
    index=load(out/'index.json'); states={x[0] for x in index.get('states',[])}; ds={x[0] for x in index.get('districts',[])}; pcs={x[0] for x in index.get('pcs',[])}
    if len(states)!=36: errors.append('states expected 36 got '+str(len(states)))
    if not ds: errors.append('no districts')
    for x in index.get('states',[])+index.get('districts',[])+index.get('pcs',[]):
        key=x[0]
        if key in allids: errors.append('duplicate '+key)
        allids[key]=True
    for d in sorted(ds):
        j=load(out/'d'/(d+'.json')); seen={d}; order=[]
        if j.get('id')!=d or j.get('state') not in states: errors.append(d+' state/id')
        for x in j.get('units',[]):
            if len(x)<5 or not x[0] or not x[1] or not x[2]: errors.append(d+' invalid unit '+str(x)); continue
            k,n,p=x[:3]; order.append(k)
            if k in seen: errors.append('duplicate '+k+' in '+d)
            if p!=d and p not in seen: errors.append('orphan '+k+' parent '+str(p)+' in '+d)
            seen.add(k); counts[k[0]]+=1
            if k in allids and k[0] not in 'UW': errors.append('duplicate global '+k)
            allids[k]=True
            if k[0] in 'TBGUW' and (x[3] is None or x[4] is None): warnings.append(k+' has no centroid')
            if k[0]=='W' and not re.fullmatch(r'W\d+-\d+',k): errors.append('ward id '+k)
            if k[0]=='G' and len(x)>5 and x[5].get('b') and x[5]['b'] not in seen: errors.append('missing block '+k+' '+x[5]['b'])
    search=load(out/'search.json'); tax=load(out/'taxonomy.json'); rules=load(out/'responsible.json'); charter=load(out/'charter.json'); procure=load(out/'procure.json'); tiles=load(out/'tiles.json'); lookup=load(out/'census-to-lgd.json')
    if len(search)!=len({x[0] for x in search}): errors.append('duplicate search IDs')
    if not 18<=len(tax.get('categories',[]))<=24: errors.append('taxonomy categories')
    if not all(c.get('dept') for c in tax.get('categories',[])): errors.append('taxonomy department missing')
    if any(len(x)<4 for x in search if x[0][0] in 'TBUA'): errors.append('search district id missing')
    for c in tax.get('categories',[]):
        if not 6<=len(c.get('subs',[]))<=13 and c['id']!='other': errors.append('subtopics '+c['id'])
        if c.get('subs',[])[-1]['id']!='other': errors.append('other missing '+c['id'])
        for sub in c.get('subs',[]):
            if not 5<=len(sub.get('keywords',[]))<=25: errors.append('keywords '+sub['id'])
    if not rules: errors.append('no responsible rules')
    if not all(x.get('checked')=='2026-12-22' for x in rules): errors.append('responsible checked dates')
    if any('MGNREGA Act 2005' in json.dumps(x) or 'Twelfth Schedule, item 13 (roads' in json.dumps(x) for x in rules): errors.append('repealed or incorrect law')
    kw=collections.Counter(k.lower() for c in tax.get('categories',[]) for s in c.get('subs',[]) for k in s.get('keywords',[]))
    if any(v>1 for v in kw.values()): errors.append('duplicate taxonomy keywords')
    if not all(any(r.get('cat')==c['id'] and r.get('level')==lev for r in rules) for c in tax.get('categories',[]) for lev in ('nation','state','district','panchayat','urban','ward')): errors.append('responsibility matrix incomplete')
    charter_rows=[x for v in charter.values() for x in v]
    if len(charter_rows)<40: errors.append('charter has fewer than 40 services')
    if not all(x.get('checked')=='2026-12-22' and (x.get('timeline') or x.get('escalate')) for x in charter_rows): errors.append('charter checked/timeline/escalation')
    if any('MGNREGA Act 2005' in json.dumps(x) for x in charter_rows): errors.append('repealed charter law')
    cc=collections.Counter(x['scope'] for x in charter_rows)
    if cc['IN']<8: warnings.append('national charter target 8')
    if sum(1 for k,v in cc.items() if k!='IN' and v>=5)<12: warnings.append('state charter target 12 states with 5 services')
    if len(procure)<36: warnings.append('procure has fewer than 36 states')
    for d in ds:
        if not (out/'works'/(d+'.json')).exists(): errors.append('missing works '+d)
    for s in states|{'IN'}:
        if not (out/'gov'/(s+'.json')).exists(): errors.append('missing government '+s)
    for s in ('S4','S31','S35','S37','S38'):
        j=load(out/'gov'/(s+'.json'))
        if any(x.get('role')=='Chief Minister' for x in j.get('offices',[])): errors.append('no-legislature CM '+s)
    if set(tiles)!=set(['states','districts','subdistricts','panchayats','villages','wards','pc','ac']): errors.append('tile manifest')
    for k,v in tiles.items():
        if not (out/v.get('file','')).exists(): errors.append('missing tile '+k)
        if not v.get('sourceLayer') or not v.get('nameProp') or not (v.get('idProp') or v.get('idTemplate')): errors.append('tile mapping '+k)
    if not lookup: errors.append('census lookup empty')
    cov=load(out/'city-coverage.json')
    if not cov: warnings.append('city coverage report missing')
    for city in ('Kolkata','Mumbai','Hyderabad','Jaipur'):
        if cov and not any(x['city']==city and x['geometry']>=100 for x in cov): warnings.append('ward coverage below 100 '+city)
    if cov and not any(x['city']=='Bengaluru' and x.get('wardsNotMapped') for x in cov): warnings.append('Bengaluru ward gap not marked')
    for body,expected in {'U251488':227,'U250299':144,'U251664':150,'U251719':98,'U303088':150}.items():
        if cov and not any(x.get('body')==body and x.get('wards')==expected for x in cov): errors.append('ward count '+body+' expected '+str(expected))
    import pmtiles.reader as pr,gzip,mapbox_vector_tile as mvt
    wp=out/'tiles'/'wards.pmtiles'
    if wp.exists():
        with wp.open('rb') as h:
            rd=pr.Reader(pr.MmapSource(h)); found=False
            for z,t in pr.all_tiles(pr.MmapSource(h)):
                try:
                    data=mvt.decode(gzip.decompress(t)); feats=data.get('wards',{}).get('features',[])
                    if feats and all('uid' in f.get('properties',{}) and 'name' in f.get('properties',{}) and 'did' in f.get('properties',{}) for f in feats): found=True; break
                except Exception: pass
            if not found: errors.append('ward tile uid/name missing')
    if tiles.get('wards',{}).get('idProp')!='uid' or tiles.get('wards',{}).get('nameProp')!='name' or tiles.get('wards',{}).get('districtProp')!='did': errors.append('ward tile ready uid/name/did')
    if tiles.get('villages',{}).get('districtProp')!='dist_lgd' or tiles.get('panchayats',{}).get('districtProp')!='dt_lgd': errors.append('village/panchayat district property')
    if not (out/'gov'/'pc.json').exists() or not (out/'gov'/'ac.json').exists(): errors.append('missing seat government files')
    pcgov=load(out/'gov'/'pc.json')
    for k in ('P102','P1701','P1918','P1930'):
        if pcgov.get(k,{}).get('offices',[{}])[0].get('note')!='Vacant': errors.append('vacant note '+k)
    gr=load(out/'gov'/'report.json')
    if gr.get('stateHeadsMissing'): warnings.append(str(len(gr['stateHeadsMissing']))+' state heads unverified')
    headcounts=collections.Counter(role for roles in gr.get('stateHeadsVerified',{}).values() for role in roles)
    if headcounts['Governor']!=36 or headcounts['Chief Minister']!=31 or headcounts['Chief Justice']!=36: errors.append('state head coverage '+str(dict(headcounts)))
    if not isinstance(gr.get('mlaUnmatchedByState'),dict): errors.append('MLA unmatched grouped report missing')
    for p in (out/'gov').glob('*.json'):
        j=load(p)
        if p.name in ('report.json','templates.json'): continue
        units=j.values() if p.name in ('pc.json','ac.json') else [j]
        for unit in units:
            for office in unit.get('offices',[]):
                if not office.get('source') or not office.get('asOf'): errors.append('office source '+p.name)
                if office.get('person') and not office['person'].get('name'): errors.append('person missing name '+p.name)
                if p.stem in states and office.get('branch')=='judiciary' and not re.match(r'^(Acting )?Chief Justice, .+ High Court$',office.get('role','')): errors.append('court role '+p.name)
                if office.get('person',{}).get('since') and not re.fullmatch(r'\d{4}-\d{2}-\d{2}',str(office['person']['since'])): errors.append('invalid since '+p.name+' '+str(office['person']['since']))
                for rec in office.get('record',[]):
                    if rec.get('unit')=='%' and not 0<=rec.get('value',0)<=100: errors.append('attendance range '+p.name)
                    if rec.get('unit')=='%' and not isinstance(rec.get('value'),int): errors.append('attendance integer '+p.name)
                    if rec.get('label') in ('Debates','Questions',"Private Member's Bills") and not isinstance(rec.get('value'),int): errors.append('record integer '+p.name)
                for key in ('phone','address','dob','personalPhone','delhiPhone','presentFaddr','permanentFaddr'):
                    if key in office.get('person',{}): errors.append('personal data '+p.name+' '+key)
    for p in (out/'works').glob('*.json'):
        j=load(p)
        if p.name=='index.json':
            if not j.get('IN') or not j['IN'].get('years') or not j['IN'].get('kinds'): errors.append('works national charts missing')
            if j.get('yearsNote')!='year the record was uploaded': errors.append('works years note')
            if not all('years' in v and 'kinds' in v and 'medianCost' in v for v in j.get('states',{}).values()): errors.append('works state chart fields')
            if not all('years' in v and 'kinds' in v and 'medianCost' in v for v in j.get('districts',{}).values()): errors.append('works district chart fields')
            continue
        if j.get('asOf')!='2024': errors.append('works date '+p.name)
        if j.get('total',{}).get('n',0)!=sum(x.get('n',0) for x in j.get('byUnit',{}).values()): errors.append('works aggregate '+p.name)
    for path in out.rglob('*.json'):
        if path.name in ('census-to-lgd.json','report.json','units-report.json'): continue
        text=path.read_text(encoding='utf-8')
        def dates(x):
            if isinstance(x,dict):
                for k,v in x.items():
                    if k=='since' and v is not None and not re.fullmatch(r'\d{4}-\d{2}-\d{2}',str(v)): errors.append('invalid ISO since '+path.name+' '+str(v))
                    dates(v)
            elif isinstance(x,list):
                for v in x: dates(v)
        dates(json.loads(text))
        if re.search(r'"(?:personalPhone|delhiPhone|presentFaddr|permanentFaddr|localAdd|permanentAdd|localTele|permanentTele|dob)"',text): errors.append('personal field '+path.name)
    if raw.exists():
        db=duckdb.connect(); b=raw/'boundaries'; l=raw/'lgd'
        for fname,expected in [('LGD_States.parquet',len(states)),('LGD_Districts.parquet',len(ds))]:
            if (b/fname).exists():
                key='State_LGD' if fname.startswith('LGD_States') else 'dist_lgd'
                n=db.execute('select count(*) from read_parquet(?) where '+key+' is not null and '+key+'<>0',[str(b/fname)]).fetchone()[0]
                if n!=expected: errors.append(fname+' source '+str(n)+' output '+str(expected))
        for fname,key,level in [('LGD_Subdistricts.parquet','subdt_lgd','T'),('LGD_Blocks.parquet','block_lgd','B'),('LGD_panchayats.parquet','gp_code','G'),('SBM_Wards.parquet','wardcode','W')]:
            if (b/fname).exists():
                expr='ulbcode || chr(45) || wardcode' if level=='W' else key
                n=db.execute('select count(distinct '+expr+') from read_parquet(?) where '+key+' is not null and cast('+key+' as varchar) not in (\'\',\'0\')',[str(b/fname)]).fetchone()[0]
                if n!=counts[level]: warnings.append(fname+' source distinct '+str(n)+' output '+str(counts[level]))
        vf=next(l.glob('villages.*.parquet'),None)
        if vf:
            n=db.execute('select count(distinct village_code) from read_parquet(?)',[str(vf)]).fetchone()[0]
            if n!=counts['V']: warnings.append('LGD villages source '+str(n)+' output '+str(counts['V']))
    nulls=collections.Counter(w[0] for w in warnings if 'has no centroid' in w)
    print('counts',dict(counts),'states',len(states),'districts',len(ds),'PC',len(pcs),'JSON bytes',dict(sizes),'total',sum(sizes.values()),'warnings',len(warnings),'missingCentroids',dict(nulls),flush=True)
    for w in warnings[:35]: print('WARN',w,flush=True)
    for e in errors[:100]: print('ERROR',e,flush=True)
    return bool(errors)

if __name__=='__main__': sys.exit(main())
