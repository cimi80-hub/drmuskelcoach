/* =====================================================================
   WEITERE SPRACHEN (Spanisch, Türkisch, Französisch, Italienisch, Polnisch, Russisch) – Übersetzer
   Die App ist deutsch geschrieben und bringt Englisch mit. Für jede weitere
   Sprache gibt es eine Datei sprache-<kürzel>.js mit „English“ → Übersetzung.
   Wird nur geladen, wenn die Sprache eingestellt ist. Fehlt ein Text,
   bleibt er englisch. {} = Platzhalter, {1} {2} = Platzhalter in anderer Reihenfolge.
   „{} [krok/kroki/kroków]“ = Mehrzahl nach der Zahl davor (1, 2–4, ab 5; vierte Form für Kommazahlen).
   MC_X(text)      übersetzt Englisch (auch HTML und Listen)
   MC_X(text,true) wandelt zusätzlich englische Zahlen um (1,234.5 → 1.234,5; anderes Tausenderzeichen: tsd)
   MC_X.done(text) true = ist schon übersetzt
   MC_QEN(frage)   macht aus einer Frage in der Sprache eine englische (für den Coach ohne Internet)
   fin: letzter Schliff an fertigen Texten (Einheiten, zusammengesetzte Zeilen)
   cmd: Sprachbefehle, die so auch auf einem Knopf stehen könnten (haben Vorrang)
   MC_QEN.food(q)  dasselbe für die Lebensmittelsuche (Suchwörter der Datenbank sind deutsch)
   ===================================================================== */
window.MC_SPRACHE=function(P){
  const HAS=/[A-Za-zÀ-ɏ]/, flat=s=>s.replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
  const D=new Map(), out=new Set(), low=new Set(), mark=f=>{ if(out.size>30000){ out.clear(); low.clear(); base(); } if(!D.has(f)) out.add(f); low.add(f.toLowerCase()); }, base=()=>{ for(const v of D.values()) mark(flat(v)); }, rev=new Map(), pats=[], cache=new Map();
  for(const k in P.d){ const f=flat(k);
    if(!/\{\d*\}/.test(k)){ D.set(f,P.d[k]); continue; }
    const lit=f.split(/\{\d*\}/), letters=lit.join('').replace(/[^A-Za-z]/g,'').length;
    pats.push({re:new RegExp('^'+lit.map(x=>x.replace(/[-\/\\^$*+?.()|[\]{}]/g,'\\$&')).join('([\\s\\S]*?)')+'$'),key:lit.slice().sort((a,b)=>b.length-a.length)[0],t:P.d[k],n:letters,v:/version \{/i.test(k)}); }
  pats.sort((a,b)=>b.n-a.n);
  base();
  /* Tausender- und Dezimalzeichen; Tag und Datum („Mo, 28.12.“) bleiben */
  const num=s=>s.replace(/(<[^>]*>|https?:\S+|[A-Za-zÀ-ɏЀ-ӿ]{2,3}\.?, \d{1,2}\.\d{1,2}\.|^\s*\d{1,2}\.\d{1,2}\.:?\s*$)|(^|[^\d.,\w])(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(?![\d]|[.,]\d)/g,(m,skip,p,a,b)=>skip||p+a.replace(/,/g,P.tsd||'.')+(b?b.replace('.',','):''));
  /* Mehrzahl in Polnisch und Russisch: die Form richtet sich nach der Zahl davor */
  const form=(z,f)=>{ z=z.replace(/[\s\u202f\u00a0]/g,''); if(/[.,]\d/.test(z)) return f[3]||f[1]; const n=parseInt(z,10), e=n%10, h=n%100;
    return P.lang==='pl'?(n===1?f[0]:e>1&&e<5&&(h<12||h>14)?f[1]:f[2]):e===1&&h!==11?f[0]:e>1&&e<5&&(h<12||h>14)?f[1]:f[2]; };
  const mehr=t=>t.includes('[')?t.replace(/(\d(?:[\d.,\s\u202f\u00a0]*\d)?)((?:<[^>]*>|[^\d\[\]<])*?)\[([^\[\]\/]+(?:\/[^\[\]\/]+){2,3})\]/g,(m,z,x,f)=>z+x+form(z,f.split('/')))
    .replace(/([½¼¾]?)([^\[\]½¼¾]*)\[([^\[\]\/]+(?:\/[^\[\]\/]+){2,3})\]/g,(m,z,x,f)=>(f=f.split('/'),z+x+(z?f[3]||f[1]:f[2]))):t;
  const miss=new Set(); let bad=false;
  function look(c,nm){
    let r=D.get(c); if(r!==undefined) return r;
    if(out.has(c)) return c;
    const a=c[0], b=a===a.toLowerCase()?a.toUpperCase():a.toLowerCase();
    if(a!==b&&(r=D.get(b+c.slice(1)))!==undefined) return (b===b.toLowerCase()?r[0].toLocaleUpperCase(P.lang):r[0].toLocaleLowerCase(P.lang))+r.slice(1);
    if(low.has(c.toLowerCase())) return c;
    let m=c.match(/^([\s\S]*?[^\s:!?….,])(\s*[:!?….,]+)$/); if(m&&(r=D.get(m[1]))!==undefined) return r+m[2];
    m=c.match(/^([^A-Za-zÀ-ɏ\d<{]+)([\s\S]+)$/); if(m&&(r=m[2].length<3&&low.has(m[2].toLowerCase())?m[2]:look(m[2],nm))!==null) return m[1]+r;
    m=c.match(/^([\s\S]+?)(["'”’»)]+[.!]?)$/); if(m&&(r=D.get(m[1]))!==undefined) return r+m[2];
    for(const p of pats){ if(!c.includes(p.key)||!(m=c.match(p.re))) continue;
      let ok=true, i=0;
      const g=m.slice(1).map(x=>{ if(!HAS.test(x)||/^[\d.,\s]+(k?g|ml|cl|l|kcal)$/.test(x)) return nm&&!p.v?num(x):x; /* Versionsnummern behalten den Punkt */ const f=flat(x), y=f?look(f,nm):x; if(y===null){ if(p.n<6) ok=false; return x; } return y===f?x:x.replace(x.trim(),()=>y); });
      if(ok) return mehr(p.t.replace(/\{(\d*)\}/g,(x,k)=>g[k?k-1:i++]||'').replace(/,, /g,', ')); }
    if(/<[a-z/]/i.test(c)) return parts(c,/(<[^>]*>)/,nm);
    for(const d of [' · ',' • ']) if(c.includes(d)) return parts(c,new RegExp('('+d+')'),nm);
    m=c.match(/^(\d+[.)]\s+)([\s\S]+)$/); if(m) return (r=look(m[2],nm))===null?null:m[1]+r;
    if(/[.!?…:]["”)]?\s+\S/.test(c)&&(r=parts(c,/([.!?…:]["”)]?\s+)/,nm))!==null) return r;
    for(const d of P.nur?[]:[' – ',' — ',' / ',', ',' + ',' (']) if(c.includes(d)&&(r=parts(c,new RegExp('('+d.replace(/[+(]/,'\\$&')+')'),nm))!==null) return r;
    return null; }
  /* an Trennern zerlegen: ganze Teile suchen, Satzzeichen des Trenners dürfen zum Text gehören („Done!“) */
  function parts(c,re,nm){ let hit=false; const a=c.split(re);
    for(let i=0;i<a.length;i+=2){ const x=a[i]; if(!x||!HAS.test(x)){ if(nm&&x) a[i]=num(x); continue; }
      const f=flat(x); if(f.length<3&&low.has(f.toLowerCase())) continue; const sep=(a[i+1]||'').match(/^[.!?…:]["”)]?/); let r=sep?D.get(f+sep[0]):undefined;
      if(r!==undefined){ a[i]=x.replace(x.trim(),()=>r); a[i+1]=a[i+1].slice(sep[0].length); hit=true; continue; }
      r=look(f,nm); if(r===null){ bad=true; if(nm) a[i]=num(x); } else { if(r!==f) a[i]=x.replace(x.trim(),()=>r); hit=true; } }
    return hit?a.join(''):null; }
  function X(s,nm){
    if(Array.isArray(s)) return s.map(x=>X(x,nm));
    if(s&&typeof s==='object'){ const o={}; for(const k in s) o[k]=X(s[k],nm); return o; }
    if(typeof s!=='string'||!s) return s;
    if(!HAS.test(s)) return nm?num(s):s;
    const k=(nm?'1':'0')+s; if(cache.has(k)) return cache.get(k);
    const m=s.match(/^(\s*)([\s\S]*?)(\s*)$/), c=flat(m[2]); bad=false; let r=look(c,nm);
    if(r===null&&m[2].includes('\n')){ const l=m[2].split('\n').map(x=>X(x,nm)).join('\n'); if(l!==m[2]) r=l; }
    if(r===c) r=m[2]; /* schon übersetzt: Apostrophe und geschützte Leerzeichen behalten */
    if(r===null||bad) miss.add(c); /* zum Nachschauen: was fehlt noch? */
    let o=r===null?(nm?num(s):s):m[1]+r+m[3]; if(P.fin) o=P.fin(o);
    if(r!==null){ mark(flat(o)); if(o.includes('<')) for(const x of o.split(/<[^>]*>/)) if(HAS.test(x)) mark(flat(x)); if(o.includes('\n')) for(const x of o.split('\n')) if(HAS.test(x)) mark(flat(x)); if(o.length<120) rev.set(fold(o),c); }
    if(cache.size>8000) cache.clear(); cache.set(k,o); return o; }
  /* Kyrillisch in lateinischen Buchstaben: so sind auch die Muster in sprache-ru.js geschrieben */
  const KY={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ж:'zh',з:'z',и:'i',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'ts',ч:'ch',ш:'sh',щ:'sch',ы:'y',э:'e',ю:'yu',я:'ya',ь:'',ъ:''};
  const fold=s=>s.toLocaleLowerCase(P.lang).replace(/ı/g,'i').replace(/œ/g,'oe').replace(/ł/g,'l').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[а-я]/g,x=>KY[x]).replace(/[^a-z0-9%,.+]+/g,' ').replace(/([.,])(?!\d)/g,' ').replace(/\s+/g,' ').trim();
  let words=null, wordsOf=null;
  /* names: weitere englische Namen (Übungen, Muskeln, Gerichte), die in der Frage in der Landessprache vorkommen können */
  function qen(q,names){ const f=fold(String(q||'')); if(!f) return q; if(P.cmd&&P.cmd[f]) return P.cmd[f]; if(rev.has(f)) return rev.get(f);
    if(names&&names!==wordsOf&&names.length){ wordsOf=names; words=names.map(n=>[fold(X(n).replace(/\(.*?\)/g,'')),n]).filter(x=>x[0].length>3).sort((a,b)=>b[0].length-a[0].length); }
    let t=' '+f+' '; const da=[]; /* Gefundenes erst merken, damit es nicht noch einmal ersetzt wird (жим лёжа → bench press, пресс → abs) */
    for(const [a,b] of words||[]) if(t.includes(' '+a+' ')) t=t.replace(' '+a+' ',' \u0001'+da.push(b.toLowerCase())+' '); t=t.replace(/\u0001(\d+)/g,(m,i)=>da[i-1]);
    for(const [a,b] of P.q) t=t.replace(a,b);
    return t.replace(/\s+/g,' ').trim(); }
  X.miss=miss; if(P.nur) return X; /* nur ein Wörterbuch, z. B. ernaehrung-en.js */
  window.MC_X=X; window.MC_QEN=qen; X.lang=P.lang; X.num=num; X.loc=P.loc; X.fin=P.fin; X.done=s=>{ const f=flat(s); return out.has(f)||out.has(f.replace(/^[^A-Za-zÀ-ɏ<]+/,'')); };
  X.say=t=>P.say.reduce((a,[x,y])=>a.replace(x,y),t);
  qen.food=q=>{ let t=fold(q); for(const [a,b] of P.food) t=t.replace(a,b); t=t.replace(/\s+/g,' ').trim();
    /* „200 g Hähnchen“, „hat Reis“: das übliche Lebensmittel nehmen, nicht Hähnchenherz oder Reisgericht */
    if(/\d|gegessen|\bhat\b/.test(t)) t=t.replace(/\b(haehnchen|pute|rind|schwein)(?= (?:und|mit|gegessen|\d)|$)/g,m=>m+(m==='rind'?' keule':' fleisch')).replace(/\b(?:gekochter reis|gekocht reis|reis)(?= (?:und|mit|gegessen|\d)|$)/g,m=>m==='reis'?'reis poliert':'gekocht reis poliert');
    return t||q; }; };
/* Seite laufend übersetzen (für Seiten ohne eigene Übersetzungsschicht) */
window.MC_XPAGE=function(f){ const T=f||(s=>MC_X(s)), A=['placeholder','title','aria-label','alt'], S={SCRIPT:1,STYLE:1,TEXTAREA:1};
  const text=n=>{ const p=n.parentNode; if(!p||S[p.nodeName]||(p.closest&&p.closest('[translate="no"]'))) return; const t=T(n.data); if(t!==n.data) n.data=t; };
  const el=e=>{ if(e.closest('[translate="no"]')) return; for(const a of A){ const v=e.getAttribute(a); if(v){ const t=T(v); if(t!==v) e.setAttribute(a,t); } } };
  const walk=r=>{ if(r.nodeType===3) return text(r); if(r.nodeType!==1||S[r.nodeName]) return; el(r); const w=document.createTreeWalker(r,5); let n; while(n=w.nextNode()) n.nodeType===3?text(n):S[n.nodeName]&&n.nodeName!=='TEXTAREA'||el(n); };
  walk(document.documentElement); document.title=T(document.title);
  new MutationObserver(ms=>{ for(const m of ms) m.type==='characterData'?text(m.target):m.type==='attributes'?el(m.target):m.addedNodes.forEach(walk); }).observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:A});
  for(const k of ['confirm','alert']){ const o=window[k].bind(window); window[k]=m=>o(T(String(m))); } };
