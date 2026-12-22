"""Print schemas and short samples from local downloaded parquet assets."""
from pathlib import Path
import duckdb
from sources import args

def main():
    a=args('Inspect parquet data').parse_args(); db=duckdb.connect()
    paths=sorted((a.raw/'boundaries').glob('*.parquet')) + sorted((a.raw/'lgd').glob('*.parquet'))
    for p in paths:
        try:
            cur=db.execute('describe select * from read_parquet(?)',[str(p)]); cols=cur.fetchall()
            print('\n',p.name, p.stat().st_size, [(c[0],c[1]) for c in cols],flush=True)
            if p.name.startswith(('LGD_panchayats','LGD_Villages','egramswaraj')): continue
            names=[c[0] for c in cols if c[1] not in ('BLOB','GEOMETRY') and c[0].lower() not in ('geometry','geom','wkb_geometry')]
            q='select '+','.join('"'+n+'"' for n in names)+' from read_parquet(?) limit 2'
            print(db.execute(q,[str(p)]).fetchall(),flush=True)
        except Exception as e: print(repr(e),flush=True)

if __name__=='__main__': main()
