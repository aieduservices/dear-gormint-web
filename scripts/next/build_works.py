"""Aggregate eGramSwaraj works, deduplicated by Activity Code; as of 2024."""
import collections
import re
from pathlib import Path
import duckdb
from sources import args, asset, write, source


def main():
    a=args('Build panchayat works aggregates').parse_args(); raw=a.raw; out=a.out
    f=raw/'boundaries'/'egramswaraj_activities.parquet'
    if not f.exists(): asset(raw,'panchayats',f.name)
    db=duckdb.connect(); db.execute("SET memory_limit='3GB'"); db.execute('SET threads=4')
    db.execute("CREATE TEMP TABLE works AS SELECT * FROM (SELECT \"Activity Code\" code, trim(coalesce(\"Activity Name\",'')) name, try_cast(replace(replace(coalesce(\"Admin Approved Cost\",''),',',''),'₹','') as DOUBLE) cost, trim(coalesce(\"Asset stage\",'')) stage, \"Date of Upload\" uploaded, gp_code gp, state_code state FROM read_parquet(?) WHERE \"Activity Code\" IS NOT NULL AND trim(\"Activity Code\")<>'' QUALIFY row_number() over(partition by \"Activity Code\" order by \"Date of Upload\" desc nulls last, \"Activity Name\")=1) x",[str(f)])
    stats=db.execute("select count(*),count(distinct gp),count(*) filter(where cost is null),count(*) filter(where cost<0 or cost>100000000),max(cost),count(*) filter(where cost=0) from works").fetchone()
    stages=db.execute('select stage,count(*) from works group by 1 order by 2 desc limit 15').fetchall(); print(stats,stages,flush=True)
    db.execute("CREATE TEMP TABLE clean AS SELECT *, CASE WHEN cost IS NOT NULL AND cost>=0 AND cost<=100000000 THEN cost ELSE 0 END valid_cost, CASE WHEN trim(lower(stage)) in ('completed','complete','work completed','asset completed','completed/functional','fully completed','completion of work','100','100%','end','100% completed','100%  completed') THEN true ELSE false END done FROM works")
    db.execute("ALTER TABLE clean ADD COLUMN kind VARCHAR")
    db.execute("UPDATE clean SET kind=CASE WHEN lower(name) like '%road%' or lower(name) like '%pavement%' THEN 'road' WHEN lower(name) like '%drain%' or lower(name) like '%nala%' THEN 'drain' WHEN lower(name) like '%water%' or lower(name) like '%handpump%' THEN 'water' WHEN lower(name) like '%toilet%' or lower(name) like '%sauchalay%' THEN 'toilet' WHEN lower(name) like '%building%' or lower(name) like '%school%' THEN 'building' WHEN lower(name) like '%light%' or lower(name) like '%solar%' THEN 'light' WHEN lower(name) like '%pond%' or lower(name) like '%tank%' THEN 'pond' ELSE 'other' END")
    mapping=collections.defaultdict(set); import json
    for p in (out/'d').glob('D*.json'):
        j=json.loads(p.read_text(encoding='utf-8')); d=j['id']; s=j['state']
        for row in j['units']:
            if row[0].startswith('G') and row[0][1:].isdigit(): mapping[int(row[0][1:])].add((d,s))
    totals={}; roll=collections.defaultdict(lambda:{'n':0,'cost':0,'done':0}); states=collections.defaultdict(lambda:{'n':0,'cost':0,'done':0})
    idx=json.loads((out/'index.json').read_text(encoding='utf-8'))
    for x in idx['states']: states[x[0]]
    for x in idx['districts']: roll[x[0]]
    gpcounts={g:(n,c,done) for g,n,c,done in db.execute('select gp,count(*),sum(valid_cost),count(*) filter(where done) from clean where gp is not null group by gp').fetchall()}
    top=collections.defaultdict(list)
    for g,n,c,stage,dt in db.execute("select gp,name,valid_cost,stage,uploaded from (select *,row_number() over(partition by gp order by uploaded desc nulls last,code) rn from clean where gp is not null) where rn<=5 order by gp,uploaded desc nulls last").fetchall():
        top[g].append([n or 'Unnamed work',int(round(c)),stage,dt.strftime('%Y-%m-%d') if dt else None])
    for gp,(n,c,done) in gpcounts.items():
        for d,s in mapping.get(gp,set()):
            key='G'+str(gp); totals.setdefault(d,{})[key]={'n':n,'cost':int(round(c)),'done':done,'top':top.get(gp,[])}
            for obj in (roll[d],states[s]): obj['n']+=n; obj['cost']+=int(round(c)); obj['done']+=done
    for p in sorted((out/'d').glob('D*.json')):
        d=p.stem; t=roll[d]; write(out/'works'/(d+'.json'),{'asOf':'2024','source':{'name':'eGramSwaraj activities (open data)','url':'https://github.com/ramSeraph/indian_admin_boundaries/releases/download/panchayats/egramswaraj_activities.parquet','licence':'See source repository','asOf':'2024'},'total':t,'byUnit':totals.get(d,{})})
    years=collections.defaultdict(lambda:collections.defaultdict(lambda:[0,0])); kinds=collections.defaultdict(lambda:collections.defaultdict(lambda:[0,0]))
    for gp,year,n,c,k in db.execute("select gp,year(uploaded),count(*),sum(valid_cost),kind from clean where gp is not null and uploaded is not null group by gp,year(uploaded),kind").fetchall():
        for d,s in mapping.get(gp,set()):
            for scope in (d,s,'IN'):
                years[scope][str(year)][0]+=n; years[scope][str(year)][1]+=int(round(c)); kinds[scope][k][0]+=n; kinds[scope][k][1]+=int(round(c))
    db.execute('create temp table gpmap(gp integer,d varchar,s varchar)')
    db.executemany('insert into gpmap values (?,?,?)',[(g,d,s) for g,ds in mapping.items() for d,s in ds])
    medians={d:med for d,med in db.execute('select d,median(valid_cost) filter(where valid_cost>0) from clean join gpmap on clean.gp=gpmap.gp group by d').fetchall()}
    smedians={s:med for s,med in db.execute('select s,median(valid_cost) filter(where valid_cost>0) from clean join gpmap on clean.gp=gpmap.gp group by s').fetchall()}
    kindnames=['road','drain','water','toilet','building','light','pond','other']
    for d in roll:
        roll[d]['medianCost']=int(round(medians[d])) if medians.get(d) is not None else None
        roll[d]['years']=dict(years[d]); roll[d]['kinds']={k:kinds[d].get(k,[0,0]) for k in kindnames}
    for s in states:
        states[s]['years']=dict(years[s]); states[s]['kinds']={k:kinds[s].get(k,[0,0]) for k in kindnames}; states[s]['medianCost']=int(round(smedians[s])) if smedians.get(s) is not None else None
    national={'n':sum(x['n'] for x in states.values()),'cost':sum(x['cost'] for x in states.values()),'done':sum(x['done'] for x in states.values()),'years':dict(years['IN']),'kinds':dict(kinds['IN'])}
    national['kinds']={k:kinds['IN'].get(k,[0,0]) for k in kindnames}
    national['medianCost']=int(round(db.execute('select median(valid_cost) filter(where valid_cost>0) from clean join gpmap on clean.gp=gpmap.gp').fetchone()[0]))
    write(out/'works'/'index.json',{'states':dict(states),'districts':dict(roll),'IN':national,'yearsNote':'year the record was uploaded','asOf':'2024','source':{'name':'eGramSwaraj activities','url':'https://github.com/ramSeraph/indian_admin_boundaries/releases/download/panchayats/egramswaraj_activities.parquet','asOf':'2024'},'method':{'deduplicate':'Activity Code, latest upload; then activity name','cost':'Nonnegative numeric cost; discard values above 100000000 rupees and missing costs as zero, retain work in count','done':'explicit full completion stages only: completed, complete, work completed, asset completed, completed/functional, fully completed, completion of work, 100, 100%, end, 100% completed; partial completion stages excluded','coverage':'Works assigned by gp_code, never dp_code','sourceRows':stats[0],'distinctGP':stats[1],'invalidCosts':stats[2]+stats[3],'zeroCosts':stats[5],'mappedGP':len(set(gpcounts)&set(mapping)),'unmappedGP':len(set(gpcounts)-set(mapping))}})
    print('works',sum(x['n'] for x in states.values()),len(totals),len(mapping),flush=True)

if __name__=='__main__': main()
