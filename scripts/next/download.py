"""Download boundary and LGD assets concurrently; resumable, no cloud writes."""
import concurrent.futures
import sys
from pathlib import Path
from sources import args, asset, lgd_asset

BOUNDARIES = {'states':['LGD_States.parquet','LGD_States.pmtiles'], 'districts':['LGD_Districts.parquet','LGD_Districts.pmtiles'], 'subdistricts':['LGD_Subdistricts.parquet','LGD_Subdistricts.pmtiles'], 'blocks':['LGD_Blocks.parquet'], 'panchayats':['LGD_panchayats.parquet','LGD_Panchayats.pmtiles','egramswaraj_activities.parquet'], 'villages':['LGD_Villages.parquet','LGD_Villages.pmtiles'], 'constituencies':['LGD_Parliament_Constituencies.parquet','LGD_Parliament_Constituencies.pmtiles','LGD_Assembly_Constituencies.parquet','LGD_Assembly_Constituencies.pmtiles'], 'urban':['SBM_Wards.parquet','SBM_Wards.pmtiles','SBM_ULBs.parquet']}
TABLES = ['states','districts','subdistricts','blocks','villages','gp_mapping','pri_local_bodies','urban_local_bodies','urban_local_body_wards','statewise_ulbs_coverage','traditional_local_bodies','tlb_villages','parliament_constituencies','assembly_constituencies']


def main():
    a=args('Download data assets').parse_args()
    tasks=[(r,f) for r,fs in BOUNDARIES.items() for f in fs]
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        jobs={ex.submit(asset,a.raw,r,f):f for r,f in tasks}
        jobs.update({ex.submit(lgd_asset,a.raw,t):t for t in TABLES})
        for future in concurrent.futures.as_completed(jobs):
            try: print(jobs[future], future.result().stat().st_size, flush=True)
            except Exception as e: print(jobs[future],repr(e),flush=True)

if __name__=='__main__': main()
