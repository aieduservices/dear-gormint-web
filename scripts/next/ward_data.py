"""Reviewed major-city ward mappings and Living Atlas fallback data."""
import json
import re
from pathlib import Path
from sources import asset


def config():
    return json.loads((Path(__file__).parent/'curated'/'urban_aliases.json').read_text(encoding='utf-8'))


def wardnum(v):
    if v is None: return None
    s=str(v).strip()
    if s.isdigit(): return s
    m=re.search(r'(?:ward\s*(?:no\.?\s*:?\s*)?|w)(\d+)$',s,re.I)
    return m.group(1) if m else None


def fallback_rows(raw,db):
    p=raw/'boundaries'/'LivingAtlas_Wards.parquet'
    if not p.exists(): p=asset(raw,'urban',p.name)
    db.execute('LOAD spatial')
    cfg=config(); layers={x['layer']:x for x in cfg['fallback']}; layers['Delhi_Ward_Boundary_2022']={'body':'276400','district':'D78','source':'Living Atlas'}
    sql="""select layer,town_lgd_code_1,sourcewardcode_1,wardcode,ward_code,ward_name,ward_lgd_name_1,sourcewardname_1,ST_X(ST_Centroid(geometry)),ST_Y(ST_Centroid(geometry)) from read_parquet(?)"""
    for layer,town,sc,wc,wc2,wn,ln,sn,x,y in db.execute(sql,[str(p)]).fetchall():
        if layer not in layers: continue
        c=layers[layer]; n=wardnum(sc) or wardnum(wc) or wardnum(wc2)
        if not n: continue
        if layer.startswith('Delhi') and int(n)>250: continue
        name=sn if sn and sn not in ('<Null>','null') else wn or ln or ('Ward '+n)
        yield c['body'],n,name,c['district'],x,y,layer


def body_aliases():
    p=Path(__file__).parent/'curated'/'urban_name_matches.json'
    matched=json.loads(p.read_text(encoding='utf-8')) if p.exists() else {}
    return {**{k:v['lgd'] for k,v in matched.items()},**{x['sbm']:x['lgd'] for x in config()['aliases']}}
