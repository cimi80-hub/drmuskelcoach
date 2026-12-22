"""Eigenes Testpostfach außerhalb von netcup (mail.tm, kostenlos). Wird pro Testlauf neu angelegt und danach gelöscht."""
import http.client, json, os, re, time, random, string, urllib.request, urllib.error
API='https://api.mail.tm'
class Outage(RuntimeError):
    """Der fremde Postfachdienst selbst ist gestört. Sagt nichts über unseren Mailversand aus."""
UA={'User-Agent':'Mozilla/5.0 (DrMuskelCoach-E2E)','Content-Type':'application/json','Accept':'application/json'}
def _r(method,path,body=None,token=None):
    h=dict(UA)
    if token: h['Authorization']='Bearer '+token
    rq=urllib.request.Request(API+path,data=json.dumps(body).encode() if body is not None else None,headers=h,method=method)
    for i in range(5):
        try:
            with urllib.request.urlopen(rq,timeout=30) as r: t=r.read(); return json.loads(t) if t else {}
        except urllib.error.HTTPError as e:
            last=f'HTTP {e.code}'
            if e.code==429 or e.code>=500: time.sleep(3+i*2); continue
            raise Outage(f'mail.tm {method} {path}: HTTP {e.code} {e.read()[:200]!r}')
        except (OSError,http.client.HTTPException,ValueError) as e: last=repr(e)[:200]; time.sleep(3+i*2)   # Netz, Zeitüberschreitung, unlesbare Antwort
    raise Outage(f'mail.tm {method} {path}: nicht erreichbar ({last})')
def _items(x):
    return x if isinstance(x,list) else (x.get('hydra:member') or x.get('member') or [])
def create():
    ds=[x for x in _items(_r('GET','/domains')) if x.get('isActive',True)]
    if not ds: raise Outage('mail.tm liefert keine Domain für ein Testpostfach')
    d=ds[0]['domain']
    pw=''.join(random.choice(string.ascii_letters+string.digits) for _ in range(20))
    # mail.tm lehnt einzelne Zufallsnamen gelegentlich ab (HTTP 422) → bis zu 6× mit neuem Namen probieren
    for attempt in range(6):
        user='mc-ext-'+''.join(random.choice(string.ascii_lowercase) for _ in range(4))+''.join(random.choice(string.ascii_lowercase+string.digits) for _ in range(6))
        addr=f'{user}@{d}'
        try: acc=_r('POST','/accounts',{'address':addr,'password':pw}); break
        except RuntimeError as e:
            if ' 422 ' not in str(e) and 'HTTP 422' not in str(e) or attempt==5: raise
            print('mail.tm: Name abgelehnt, neuer Versuch', attempt+2); time.sleep(2)
    tok=_r('POST','/token',{'address':addr,'password':pw})['token']
    return {'address':addr,'password':pw,'domain':d,'token':tok,'id':acc.get('id')}
def wait(box,pattern,timeout=240,seen=None):
    seen=seen if seen is not None else set(); t0=time.time()
    while time.time()-t0<timeout:
        items=_items(_r('GET','/messages',token=box['token']))
        for m in items:
            if m['id'] in seen: continue
            full=_r('GET','/messages/'+m['id'],token=box['token'])
            txt=(full.get('text') or '')+'\n'+' '.join(full.get('html') or [])
            if re.search(pattern,(full.get('subject') or '')+'\n'+txt):
                seen.add(m['id']); return {'subject':full.get('subject'),'text':txt,'from':(full.get('from') or {}).get('address')}
        time.sleep(6)
    return None
def delete(box):
    try: _r('DELETE','/accounts/'+box['id'],token=box['token'])
    except Exception as e: print('mail.tm-Postfach konnte nicht gelöscht werden:',e)
if __name__=='__main__':
    b=create(); print(b['address'])
