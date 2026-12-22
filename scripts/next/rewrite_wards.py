"""Merge selected Living Atlas wards and publish ready uid/name tile properties."""
import gzip,io,json,re
import duckdb
from pathlib import Path
import mapbox_vector_tile as mvt
import pmtiles.reader as pr
import pmtiles.writer as pw
from pmtiles.tile import zxy_to_tileid
from sources import asset,write
from ward_data import config,body_aliases,fallback_rows,wardnum


def prop(p,k):
 return next((v for x,v in p.items() if x.lower()==k.lower()),None)

def clean_name(n):
 s=' '.join(str(n or '').split()); small={'and','of','the','in','for','to','at','by','with','or'}
 return ' '.join(w.lower() if i and w.lower() in small else (w.capitalize() if w.isupper() or w.islower() else w) for i,w in enumerate(s.split(' ')))


def ward_points(raw,out,cfg):
 """Centre points in the district files must come from the same map as the tiles."""
 db=duckdb.connect(); db.execute('INSTALL spatial'); points={}
 for body,n,_,district,x,y,_ in fallback_rows(raw,db): points.setdefault(district,{})[f'W{body}-{n}']=(round(y,4),round(x,4))
 for district,wards in points.items():
  path=out/'d'/(district+'.json'); data=json.loads(path.read_text(encoding='utf-8')); hit=0
  for u in data['units']:
   if u[0] in wards: u[1]='Ward '+u[0].split('-')[1]; u[3],u[4]=wards[u[0]]; hit+=1
  write(path,data); print(district,'wards placed',hit)
 for body in cfg.get('bodyOnly',{}):
  for path in (out/'d').glob('D*.json'):
   data=json.loads(path.read_text(encoding='utf-8')); hit=[u for u in data['units'] if u[0]=='U'+body]
   for u in hit: u[5]=(u[5] if len(u)>5 else {})|{'wardsNotMapped':True}
   if hit: write(path,data)

def main(raw,out):
 src=raw/'boundaries'/'SBM_Wards.pmtiles'; fb=raw/'boundaries'/'LivingAtlas_Wards.pmtiles'
 if not fb.exists(): fb=asset(raw,'urban',fb.name)
 aliases=body_aliases(); lookup=json.loads((out/'census-to-lgd.json').read_text(encoding='utf-8')); lookup.update(aliases)
 cfg=config(); fallback={x['layer']:x['body'] for x in cfg['fallback']}; fallback['Delhi_Ward_Boundary_2022']='276400'
 primary={x['lgd']:x['district'] for x in cfg['aliases']}; fallbackdistrict={x['layer']:x['district'] for x in cfg['fallback']}; fallbackdistrict['Delhi_Ward_Boundary_2022']='D78'
 db=duckdb.connect(); dp=next((raw/'lgd').glob('districts.*.parquet')); districtmap={str(r[0]):'D'+str(r[1]) for r in db.execute('select district_census_2011_code,district_code from read_parquet(?)',[str(dp)]).fetchall()}
 cp=next((raw/'lgd').glob('statewise_ulbs_coverage.*.parquet')); bodydistrict={}
 for body,d in db.execute('select local_body_code,min(district_code) from read_parquet(?) group by 1',[str(cp)]).fetchall(): bodydistrict[str(body)]='D'+str(d)
 selected={}; source_layers={}
 for path in (src,fb):
  with path.open('rb') as h:
   rd=pr.Reader(pr.MmapSource(h)); header=rd.header(); meta=rd.metadata(); source_layers[path.name]=meta['vector_layers'][0]['id']
   for xyz,tile in pr.all_tiles(pr.MmapSource(h)):
    data=mvt.decode(gzip.decompress(tile) if header['tile_compression']==pr.Compression.GZIP else tile)
    for lname,layer in data.items():
     feats=[]
     for feature in layer.get('features',[]):
      p=feature.get('properties',{}); uid=None; name=None
      if path==src:
       cen=str(prop(p,'ulbcode') or ''); n=wardnum(prop(p,'wardcode')); body=lookup.get(cen); name=prop(p,'wardname') or prop(p,'ulbname') or 'Ward'
       # Bodies with a better fallback map take it alone: in Mumbai this map has 24 administrative wards, not the 227 electoral ones.
       if body in fallback.values(): continue
       if body: uid=('W'+body+'-'+n) if n and body not in cfg.get('bodyOnly',{}) else 'U'+body
       else: uid=None
       if uid:
        p['uid']=uid; p['name']=clean_name(name); p['did']=primary.get(body) or districtmap.get(str(prop(p,'districtcode') or '')) or bodydistrict.get(body,'') or ''; feats.append(feature)
      else:
       lay=prop(p,'layer'); body=fallback.get(lay)
       if not body: continue
       n=wardnum(prop(p,'sourcewardcode')) or wardnum(prop(p,'wardcode')) or wardnum(prop(p,'ward_code'))
       if not n or (lay.startswith('Delhi') and int(n)>250): continue
       name=prop(p,'sourcewardname') or prop(p,'wardname') or prop(p,'ward_lgd_name') or ('Ward '+n)
       if name in ('<Null>','null'): name='Ward '+n
       uid='W'+body+'-'+n; p['uid']=uid; p['name']=clean_name(name); p['did']=fallbackdistrict.get(lay,''); p['fallbackSource']='Living Atlas'; feats.append(feature)
     if feats:
      key=xyz; arr=selected.setdefault(key,[]); arr.extend(feats)
 with src.open('rb') as h:
  rd=pr.Reader(pr.MmapSource(h)); header=rd.header(); meta=rd.metadata(); layer=meta['vector_layers'][0]
 layer['id']='wards'; layer['fields']={'uid':'String','name':'String','did':'String','ulbcode':'String','wardcode':'String','fallbackSource':'String'}
 meta['vector_layers']=[layer]; meta['name']='wards'; meta['description']='SBM wards with reviewed LGD mapping and selected Living Atlas fallback'
 dest=out/'tiles'/'wards.pmtiles'; tmp=dest.with_suffix('.part'); pw.tempfile.TemporaryFile=lambda:io.BytesIO()
 with pw.write(str(tmp)) as w:
  for xyz,feats in sorted(selected.items(),key=lambda x:zxy_to_tileid(*x[0])):
   # decode() returned y pointing up, so encode() must be told the same or every shape ends up mirrored in its tile.
   data=mvt.encode({'name':'wards','features':feats},default_options={'extents':4096,'y_coord_down':False})
   w.write_tile(zxy_to_tileid(*xyz),gzip.compress(data,mtime=0))
  w.finalize(header,meta)
 tmp.replace(dest)
 ward_points(raw,out,cfg)
 write(out/'ward-coverage.json',{'asOf':'2026-12-22','sources':[{'name':'SBM Wards','url':'https://github.com/ramSeraph/indian_admin_boundaries/releases/tag/urban','licence':'See source'},{'name':'Living Atlas Wards','url':'https://github.com/ramSeraph/indian_admin_boundaries/releases/tag/urban','licence':'See source'}],'fallback':fallback,'mappedBodies':len(lookup),'tiles':len(selected)})

if __name__=='__main__':
 from sources import args
 a=args('Rewrite ward tile ready identifiers').parse_args(); main(a.raw,a.out)
