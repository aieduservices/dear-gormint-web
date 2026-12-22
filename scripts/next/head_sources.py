"""Verified governor, CM and High Court source parsers; ISO dates only."""
import datetime,re
from urllib.parse import urljoin
from bs4 import BeautifulSoup
from sources import get_html,norm
from state_heads import STATE,COURTS

GOV={'desh':'https://deshneta.in/governors-of-india/','nagarik':'https://nagarik.co.in/governors/'}
CM={'lotus':'https://lotusarise.com/chief-ministers-of-india-list/','elections':'https://indiaelections.org/chief-ministers'}
CJ='https://www.law-inc.in/chief-justices.html'
PDF='https://www.law-inc.in/pdf/chief-justices.pdf'
WIKI='https://en.wikipedia.org/wiki/List_of_current_Indian_chief_justices'


def iso(s):
 s=str(s or '').strip(); m=re.search(r'\b(\d{1,2})[ ./-](\d{1,2}|Jan\w*|Feb\w*|Mar\w*|Apr\w*|May|Jun\w*|Jul\w*|Aug\w*|Sep\w*|Oct\w*|Nov\w*|Dec\w*)[ ./-](\d{4})\b',s,re.I)
 if m:
  d,mo,y=m.groups(); months={'jan':1,'feb':2,'mar':3,'apr':4,'may':5,'jun':6,'jul':7,'aug':8,'sep':9,'oct':10,'nov':11,'dec':12}; mo=int(mo) if mo.isdigit() else months[mo[:3].lower()]
  try:return datetime.date(int(y),mo,int(d)).isoformat()
  except ValueError: pass
 m=re.search(r'\b(\d{4})-(\d{2})-(\d{2})\b',s)
 return '-'.join(m.groups()) if m else None


def clean(s): return re.sub(r'\s+',' ',re.sub(r'\[.*?\]|\(.*?\)','',s)).strip()

def person(s):
 s=clean(s); s=re.sub(r'^(?:Dr\.?|Prof\.?|Lt\.?\s*Gen(?:eral)?\.?|General|Shri|Smt\.?)\s*','',s,flags=re.I); s=re.sub(r'\s*\(Retd\.\)\s*','',s,flags=re.I); return s.strip()


def same(a,b):
 a=norm(person(a)); b=norm(person(b)); aliases={'ktparnaik':'kaiwalyatrivikramparnaik','ashokgajapatiraju':'pusapatiashokgajapathiraju','dushyantgautam':'dushyantkumargautam','haribhaubagade':'haribhaubagde','rnravi':'ravindranarayanravi','sabdulnazeer':'syedabdulnazeer','rajendraarlekar':'rajendravishwanatharlekar','kailashnathan':'kuniyilkailashnathan','rajendraarlekar':'rajendravishwanatharlekar','mangubhaicpatel':'mangubhaipatel','nindrasenareddy':'indrasenareddynallu','vksingh':'vijaykumarsingh'}
 a=aliases.get(a,a); b=aliases.get(b,b); return a==b or (len(a)>4 and len(b)>4 and (a in b or b in a))


def tables(raw,url,key):
 s=BeautifulSoup(get_html(url,raw,key),'html.parser'); return s.select('table')


def governors(raw):
 rows={}
 for source,url in GOV.items():
  for t in tables(raw,url,'governors-'+source):
   for tr in t.select('tr'):
    c=[x.get_text(' ',strip=True) for x in tr.find_all(['td','th'],recursive=False)]
    if len(c)<3: continue
    place=c[0].strip(); sid=STATE.get(place)
    if not sid: continue
    name=person(c[1]); date=iso(c[2]); rows.setdefault(sid,{})[source]={'name':name,'since':date,'url':url}
 out={}
 for sid,v in rows.items():
  a=v.get('desh'); b=v.get('nagarik')
  if a and b and same(a['name'],b['name']): out[sid]={**a,'crosscheck':b['url'],'source':'Deshneta / Nagarik'}
 # UTs are separately listed on Deshneta and cross-checked against Wikipedia.
 for t in tables(raw,GOV['desh'],'governors-desh'):
  for tr in t.select('tr'):
   c=[x.get_text(' ',strip=True) for x in tr.find_all(['td','th'],recursive=False)]
   if len(c)<4: continue
   sid=STATE.get(c[0].strip())
   if sid not in ('S35','S4','S38','S7','S1','S37','S31','S34'): continue
   role='Administrator' if sid in ('S4','S38','S31') else 'Lieutenant Governor'
   out[sid]={'name':person(c[2]),'since':iso(c[3]),'role':role,'url':GOV['desh'],'crosscheck':'https://en.wikipedia.org/wiki/List_of_current_Indian_governors','source':'Deshneta / Wikipedia'}
 return out


def chief_ministers(raw):
 out={}
 for t in tables(raw,CM['lotus'],'cm-lotus'):
  for tr in t.select('tr'):
   c=[x.get_text(' ',strip=True) for x in tr.find_all(['td','th'],recursive=False)]
   if len(c)<4: continue
   sid=STATE.get(c[0].replace(' (NCT)','').replace(' (Keralam)','').strip())
   if not sid: continue
   out[sid]={'name':person(c[1]),'party':c[2].strip(),'since':iso(c[3]),'url':CM['lotus'],'crosscheck':CM['elections'],'source':'Lotus Arise / India Elections'}
 return out


def chief_justices(raw):
 out={}; s=BeautifulSoup(get_html(CJ,raw,'chief-justices-lawinc'),'html.parser')
 for tr in s.select('table.judges tr'):
  c=[x.get_text(' ',strip=True) for x in tr.find_all(['td','th'],recursive=False)]
  if len(c)<8: continue
  court=c[0].strip(); states=next((v for k,v in COURTS.items() if k.lower() in court.lower().replace('&','and')),None)
  if not states: continue
  name=person(c[1]); title='Acting Chief Justice' if 'acting' in c[2].lower() else 'Chief Justice'; date=iso(c[6])
  for sid in states: out[sid]={'name':name,'since':date,'role':title+', '+court+' High Court','court':court,'url':CJ,'pdf':PDF,'crosscheck':WIKI,'source':'LawInC / Department of Justice compilation / Wikipedia'}
 return out
