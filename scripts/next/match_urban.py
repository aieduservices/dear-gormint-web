"""Generate reviewed exact-name urban census-to-LGD candidates; no fuzzy guesses."""
import collections,json,re
from pathlib import Path
import duckdb
from sources import args,write

def key(s):
 s=str(s or '').lower(); s=re.sub(r'\b(municipal|municipality|corporation|council|nagar|nigam|palika|mahapalika|city|town|greater|of|the|mc|mcorp|np|tp|ct|cb|cantonment)\b',' ',s); return re.sub(r'[^a-z0-9]','',s)

def main():
 a=args('Match SBM names to LGD').parse_args(); d=duckdb.connect(); l=a.raw/'lgd'; b=a.raw/'boundaries'
 bodies=next(l.glob('urban_local_bodies.*')); cov=next(l.glob('statewise_ulbs_coverage.*')); wards=b/'SBM_Wards.parquet'
 ds=collections.defaultdict(set)
 for c,di in d.execute('select local_body_code,district_code from read_parquet(?)',[str(cov)]).fetchall(): ds[str(c)].add(str(di))
 dmap={str(r[0]):str(r[1]) for r in d.execute('select district_census_2011_code,district_code from read_parquet(?)',[str(next(l.glob('districts.*')))]).fetchall()}
 names=collections.defaultdict(list)
 for c,n,cen,s in d.execute('select local_body_code,local_body_name,local_body_census_2011_code,state_code from read_parquet(?)',[str(bodies)]).fetchall():
  if key(n): names[(str(s),key(n))].append((str(c),str(cen),n))
 found={}
 for cen,n,di,st in d.execute('select ulbcode,ulbname,districtcode,statecode from read_parquet(?) where ulbcode is not null group by all',[str(wards)]).fetchall():
  if not key(n): continue
  candidates=names.get((str(st),key(n)),[])
  if len(candidates)!=1: continue
  c,old,ln=candidates[0]
  if old not in ('0','None','') and old!=str(cen): continue
  if old==str(cen): continue
  if ds.get(c) and dmap.get(str(di)) not in ds[c]: continue
  if str(cen) not in found: found[str(cen)]={'lgd':c,'name':n,'lgdName':ln,'districtCensus':str(di),'method':'exact normalized name and state; district checked when available'}
 write(Path(__file__).parent/'curated'/'urban_name_matches.json',found); print(len(found))
if __name__=='__main__': main()
