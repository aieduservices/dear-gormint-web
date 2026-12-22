"""Shared download and source inspection helpers for the static data build."""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import time
from pathlib import Path
from urllib.parse import urlparse
import requests

ASOF = dt.date.today().isoformat()
BOUND = 'https://github.com/ramSeraph/indian_admin_boundaries/releases/download/'
LGD = 'https://github.com/ramSeraph/opendata/releases/download/lgd-parquet-latest/'
HEADERS = {'User-Agent': 'DearGormintData/1.0 (public civic data; https://deargormint.com)', 'Accept': '*/*'}


def args(description):
    p = argparse.ArgumentParser(description=description)
    p.add_argument('--raw', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--as-of', default=ASOF)
    return p


def download(url, path, retries=3):
    path = Path(path); path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.stat().st_size > 0:
        return path
    tmp = path.with_name(path.name + '.part')
    for attempt in range(retries):
        try:
            headers = dict(HEADERS); pos = tmp.stat().st_size if tmp.exists() else 0
            if pos: headers['Range'] = f'bytes={pos}-'
            with requests.get(url, headers=headers, stream=True, timeout=(30, 180), allow_redirects=True) as r:
                if r.status_code == 416 and tmp.exists(): tmp.unlink(); continue
                r.raise_for_status()
                if pos and r.status_code != 206: pos = 0
                with tmp.open('ab' if pos else 'wb') as f:
                    for chunk in r.iter_content(1024*1024):
                        if chunk: f.write(chunk)
            if tmp.stat().st_size < 100: raise ValueError(f'empty asset: {url}')
            tmp.replace(path); return path
        except Exception:
            if attempt + 1 >= retries: raise
            time.sleep(2 ** attempt)
    return path


def gh(repo, path):
    result = subprocess.run(['gh','api',f'repos/{repo}/{path}'], capture_output=True, encoding='utf-8', check=True)
    return json.loads(result.stdout)


def cache_release(raw, repo, tag):
    path = Path(raw) / 'metadata' / (tag + '.json')
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        data = gh(repo, f'releases/tags/{tag}')
        path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
    return json.loads(path.read_text(encoding='utf-8'))


def asset(raw, release, filename, repo='ramSeraph/indian_admin_boundaries'):
    data = cache_release(raw, repo, release)
    match = next((a for a in data['assets'] if a['name'].lower() == filename.lower()), None)
    if not match: raise ValueError(f'no asset {filename} in {release}')
    return download(match['browser_download_url'], Path(raw) / 'boundaries' / match['name'])


def lgd_asset(raw, table):
    data = cache_release(raw, 'ramSeraph/opendata', 'lgd-parquet-latest')
    options = [a for a in data['assets'] if a['name'].startswith(table + '.') and a['name'].endswith('.parquet')]
    if not options: raise ValueError(f'no parquet asset {table}')
    match = sorted(options, key=lambda a:a['name'], reverse=True)[0]
    return download(match['browser_download_url'], Path(raw) / 'lgd' / match['name'])


def write(path, data):
    path = Path(path); path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.part')
    with tmp.open('w', encoding='utf-8', newline='\n') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
        f.write('\n')
    tmp.replace(path)


def source(id, name, url, licence='CC0', asof=None):
    return {'id':id,'name':name,'url':url,'licence':licence,'asOf':asof or ASOF}


def norm(s):
    return re.sub(r'[^a-z0-9]+','',str(s or '').lower())


def sid(value, prefix):
    if value is None or value == '': return None
    s = str(value).strip()
    if re.fullmatch(r'\d+\.0',s): s = s[:-2]
    return prefix + s


def number(value):
    try:
        n=float(value)
        return round(n,4) if -180 <= n <= 180 else None
    except (ValueError, TypeError): return None


def get_json(url, raw, key, ttl=86400):
    path = Path(raw) / 'http' / (key + '.json')
    if path.exists() and time.time()-path.stat().st_mtime < ttl:
        return json.loads(path.read_text(encoding='utf-8'))
    headers=HEADERS if 'wikidata' in url else {'User-Agent':'Mozilla/5.0'}
    r=requests.get(url,headers=headers,timeout=45); r.raise_for_status(); data=r.json()
    write(path,data); return data


def get_html(url, raw, key, ttl=86400):
    path = Path(raw) / 'http' / (key + '.html')
    if path.exists() and time.time()-path.stat().st_mtime < ttl:
        return path.read_text(encoding='utf-8')
    headers=HEADERS if 'wikidata' in url else {'User-Agent':'Mozilla/5.0'}
    r=requests.get(url,headers=headers,timeout=45); r.raise_for_status(); data=r.text
    path.parent.mkdir(parents=True,exist_ok=True); path.write_text(data,encoding='utf-8'); return data
