"""Copy PMTiles and inspect actual headers, metadata, and decoded vector properties."""
import collections
import gzip
import json
import shutil
from pathlib import Path
import duckdb
import mapbox_vector_tile
import pmtiles.reader as pm
from sources import args, asset, lgd_asset, write

FILES={'states':('states','LGD_States.pmtiles','S','State_LGD','STNAME'),'districts':('districts','LGD_Districts.pmtiles','D','dist_lgd','dtname'),'subdistricts':('subdistricts','LGD_Subdistricts.pmtiles','T','subdt_lgd','sdtname'),'panchayats':('panchayats','LGD_Panchayats.pmtiles','G','gp_code','gp_name'),'villages':('villages','LGD_Villages.pmtiles','V','vil_lgd','vilname11'),'wards':('urban','SBM_Wards.pmtiles','W','wardcode','wardname'),'pc':('constituencies','LGD_Parliament_Constituencies.pmtiles','P','pc_id','pc_name'),'ac':('constituencies','LGD_Assembly_Constituencies.pmtiles','A','AC_ID','ac_name')}


def main():
    a=args('Build PMTiles and mapping manifest').parse_args(); raw=a.raw; out=a.out; (out/'tiles').mkdir(parents=True,exist_ok=True); manifest={}
    for k,(release,name,prefix,prop,nprop) in FILES.items():
        source=raw/'boundaries'/name
        if not source.exists(): source=asset(raw,release,name)
        dest=out/'tiles'/(k+'.pmtiles')
        if k=='wards' and dest.exists(): pass
        elif not dest.exists() or dest.stat().st_size!=source.stat().st_size: shutil.copyfile(source,dest)
        with source.open('rb') as h:
            reader=pm.Reader(pm.MmapSource(h)); meta=reader.metadata(); layer=meta['vector_layers'][0]; header=reader.header(); found={}; sample={}
            for j,(xyz,tile) in enumerate(pm.all_tiles(pm.MmapSource(h))):
                if j>150: break
                try:
                    decoded=mapbox_vector_tile.decode(gzip.decompress(tile) if header['tile_compression']==pm.Compression.GZIP else tile)
                    for lname,l in decoded.items():
                        for feat in l.get('features',[]):
                            for key in feat.get('properties',{}): found[key]=True
                            if prop in feat.get('properties',{}): sample=feat['properties']
                            if len(found)>4 and sample: break
                        if len(found)>4 and sample: break
                except Exception: pass
                if len(found)>4 and sample: break
            item={'file':'tiles/'+k+'.pmtiles','sourceLayer':layer['id'],'minzoom':header['min_zoom'],'maxzoom':header['max_zoom'],'nameProp':nprop,'properties':sorted(layer.get('fields',{})),'observedProperties':sorted(found)}
            if k=='wards':
                item.update({'idTemplate':'W{lgdBodyCode}-{wardcode}','bodyProp':'ulbcode','wardProp':'wardcode','lookup':'census-to-lgd.json','lookupKey':'ulbcode','lookupValue':'LGD local_body_code','idTemplateAfterLookup':'W{lookupValue}-{wardcode}','fallback':'omit if no census match or ward number','wardNumberRule':'Keep digits; strip leading Ward/Ward No/W and punctuation when followed by digits; omit nonnumeric values.','note':'SBM ulbcode is a Census town code; no LGD body code is present in the original tile. The lookup file maps census to LGD. Ward number is wardcode.'})
            else: item.update({'idProp':prop,'idTemplate':prefix+'{'+prop+'}'})
            if k in ('villages','panchayats'): item['districtProp']='dist_lgd' if k=='villages' else 'dt_lgd'
            manifest[k]=item
    db=duckdb.connect(); t=lgd_asset(raw,'urban_local_bodies'); rows=db.execute('select local_body_census_2011_code,local_body_code from read_parquet(?) where local_body_census_2011_code is not null and local_body_census_2011_code not in (\'\',\'0\')',[str(t)]).fetchall(); census=collections.defaultdict(list)
    for cen,c in rows: census[str(cen)].append(str(c))
    lookup={k:v[0] for k,v in census.items() if len(v)==1}
    from ward_data import body_aliases
    lookup.update(body_aliases())
    write(out/'census-to-lgd.json',lookup)
    from rewrite_wards import main as rewrite
    wp=out/'tiles'/'wards.pmtiles'; ready=False
    if wp.exists():
        with wp.open('rb') as h:
            try: ready='did' in pm.Reader(pm.MmapSource(h)).metadata()['vector_layers'][0].get('fields',{})
            except Exception: pass
    if not ready: rewrite(raw,out)
    manifest['wards'].update({'sourceLayer':'wards','idProp':'uid','nameProp':'name','districtProp':'did','properties':sorted(set(manifest['wards']['properties']+['uid','name','did','fallbackSource'])),'fallback':'For unmapped bodies uid is SBM:<census>; matched bodies use U id when ward number is unavailable.'})
    manifest['wards'].pop('idTemplate',None); manifest['wards'].pop('idTemplateAfterLookup',None)
    write(out/'tiles.json',manifest); print({k:(v['sourceLayer'],v['minzoom'],v['maxzoom']) for k,v in manifest.items()},len(lookup),flush=True)

if __name__=='__main__': main()
