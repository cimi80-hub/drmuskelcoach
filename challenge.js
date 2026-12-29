/* Monats-Challenge: Karte auf der Startseite, Stand, Pokal und Bild zum Teilen.
   Im App Store als In-App-Event angelegt, der Link dorthin heißt drmuskelcoach://widget/challenge (ab App 1.5.5), im Browser index.html?go=challenge.
   Neue Runde: Werte in C ändern und die Texte mit „Februar“ hier und in sprache-*.js. Gezählt werden Tage mit gespeichertem Training (LOG aus index.html). */
(function(){
  const C={id:'2027-02',from:'2027-02-01',to:'2027-02-28',goal:12,ahead:14,after:7}, KEY='mc_chal';
  const get=()=>{ try{ const o=JSON.parse(localStorage.getItem(KEY)||'{}'); return o&&o.id===C.id?o:{id:C.id}; }catch(e){ return {id:C.id}; } };
  const put=x=>{ try{ localStorage.setItem(KEY,JSON.stringify(Object.assign(get(),x))); }catch(e){} };
  const at=s=>new Date(s+'T12:00:00'), date=s=>at(s).toLocaleDateString(LOC,{day:'numeric',month:'long'}).replace(/^1 /,XL==='fr'?'1er ':'1 ');
  const state=()=>{ const t=ymd(new Date()), n=new Set(LOG.filter(l=>l.date>=C.from&&l.date<=C.to&&l.date<=t).map(l=>l.date)).size;
    return {n:Math.min(n,C.goal),won:n>=C.goal,early:t<C.from,over:t>C.to,left:Math.round((at(C.to)-at(t))/864e5)+1,shown:t>=ymd(addD(at(C.from),-C.ahead))&&t<=ymd(addD(at(C.to),C.after))}; };
  const T={name:()=>LX('Februar-Challenge','February challenge'),goal:()=>LX('12 Trainings in 4 Wochen','12 workouts in 4 weeks'),of:n=>LX(`${n} von ${C.goal} Trainings`,`${n} of ${C.goal} workouts`),done:()=>LX('Challenge geschafft!','Challenge completed!')};
  const when=s=>s.over?LX('Challenge beendet','Challenge over'):s.early?LX(`Start am ${date(C.from)}`,`Starts on ${date(C.from)}`):s.left===1?LX('Letzter Tag','Last day'):LX(`Noch ${s.left} Tage`,`${s.left} days left`);
  const bar=s=>`<div class="tbar"><em style="width:${100*s.n/C.goal}%"></em></div>`;

  function card(){ const el=$('chalCard'); if(!el) return; const s=state(), me=get();
    el.hidden=!s.shown||(!me.on&&(s.over||!!me.hide)); if(el.hidden) return;
    el.innerHTML=`<i>${me.on&&s.won?'🏆':'🎯'}</i><div><b>${T.name()}</b><br><small>${me.on?(s.won?T.done():(s.early?'':T.of(s.n)+' · ')+when(s)):T.goal()+' · '+(s.early?when(s):LX('Mitmachen','Join in'))}</small>${me.on&&!s.early?bar(s):''}</div><span>›</span>`;
    el.onclick=open;
    if(me.on&&s.won&&!me.won&&view==='home'){ put({won:1}); open(); } }

  function close(){ MC_WIDGET.taken(); const o=$('chalSheet'); if(o) o.remove(); document.body.style.overflow=''; card(); }
  function open(){ const s=state(), me=get(); let o=$('chalSheet');
    if(!o){ o=document.createElement('div'); o.id='chalSheet'; o.setAttribute('role','dialog'); o.setAttribute('aria-modal','true'); o.setAttribute('translate','no'); o.tabIndex=-1; document.body.appendChild(o); o.focus(); document.body.style.overflow='hidden'; }
    o.setAttribute('aria-label',T.name());
    const won=me.on&&s.won;
    o.innerHTML=`<div class="chbox"><button type="button" class="chx" aria-label="${LX('Schließen','Close')}">✕</button>
      <div class="chic">${won?'🏆':'🎯'}</div><small>${T.name()}</small><h2>${won?T.done():T.goal()}</h2>
      ${me.on||s.over?`<p class="chn"><b>${s.n}</b> / ${C.goal}</p>${bar(s)}<p>${won?LX('Stark! Du hast in 4 Wochen 12 Trainings geschafft.','Great work! You completed 12 workouts in 4 weeks.'):when(s)}</p>`:`<p><b>${when(s)}</b></p>`}
      ${won||s.over?'':`<ul><li>${LX(`Trainiere vom ${date(C.from)} bis ${date(C.to)} an 12 Tagen.`,`Work out on 12 days from ${date(C.from)} to ${date(C.to)}.`)}</li><li>${LX('Jedes gespeicherte Training zählt automatisch, höchstens eins pro Tag.','Every saved workout counts automatically, one per day at most.')}</li>${IS_IOS_APP?`<li>${LX('Trainings mit der Apple Watch zählen auch.','Workouts with Apple Watch count too.')}</li>`:''}<li>${LX('Kostenlos, auch mit der Lite-Version.','Free, also with the Lite version.')}</li></ul>`}
      ${me.on?`${won||s.over?'':`<button type="button" class="chgo" data-c="plan">${LX('Zum Trainingsplan','Open training plan')}</button>`}<button type="button" class="${won?'chgo':'chsub'}" data-c="share">${LX('Bild teilen','Share picture')}</button>`
        :s.over?'':`<button type="button" class="chgo" data-c="join">${LX('Mitmachen','Join in')}</button><button type="button" class="chsub" data-c="hide">${LX('Nicht mitmachen','No thanks')}</button>`}</div>`;
    o.onclick=e=>{ const b=e.target.closest('[data-c]'), c=b&&b.dataset.c;
      if(e.target===o||e.target.closest('.chx')) close();
      else if(c==='join'){ MC_WIDGET.taken(); put({on:1,hide:0}); if(state().won) put({won:1}); open(); toast2(LX('✅ Du bist dabei!','✅ You’re in!')); }
      else if(c==='hide'){ put({hide:1}); close(); }
      else if(c==='plan'){ close(); setView('plan'); window.scrollTo({top:0}); }
      else if(c==='share') share(); };
  }

  /* Bild 1080 × 1350, passt für Instagram und WhatsApp */
  async function share(){ const s=state(), W=1080, H=1350, c=document.createElement('canvas'); c.width=W; c.height=H; const g=c.getContext('2d');
    const img=new Image(); img.src='icon-512.png'; try{ await img.decode(); await document.fonts.load('700 90px Oswald'); }catch(e){}
    g.fillStyle='#0a100b'; g.fillRect(0,0,W,H); const r=g.createRadialGradient(W/2,380,40,W/2,380,800); r.addColorStop(0,'rgba(192,255,56,.28)'); r.addColorStop(1,'rgba(192,255,56,0)'); g.fillStyle=r; g.fillRect(0,0,W,H);
    if(img.naturalWidth){ g.save(); g.beginPath(); if(g.roundRect) g.roundRect(330,90,420,420,92); else g.rect(330,90,420,420); g.clip(); g.drawImage(img,330,90,420,420); g.restore(); }
    g.textAlign='center'; const text=(t,y,px,f,col)=>{ g.fillStyle=col; do g.font=`${f} ${px}px ${f==='700'?'Oswald':'Inter'}, sans-serif`; while(g.measureText(t).width>W-120&&(px-=2)>24); g.fillText(t,W/2,y); };
    text(T.name(),610,46,'600','#c0c8c0'); text(s.won?T.done():T.goal(),715,92,'700','#f6f7f3'); text(`${s.n} / ${C.goal}`,930,190,'700','#c0ff38');
    const w=66, x0=(W-(C.goal*w+(C.goal-1)*12))/2; for(let i=0;i<C.goal;i++){ g.fillStyle=i<s.n?'#c0ff38':'#2b352b'; g.beginPath(); if(g.roundRect) g.roundRect(x0+i*(w+12),1000,w,34,17); else g.rect(x0+i*(w+12),1000,w,34); g.fill(); }
    text('Dr. Muskel Coach',1190,60,'700','#f6f7f3'); text('drmuskelcoach.com',1255,38,'600','#c0c8c0');
    const blob=await new Promise(z=>c.toBlob(z,'image/png')); if(blob) deliverFile(blob,'challenge.png',T.name()); }

  const css=document.createElement('style'); css.textContent=`#chalCard{width:100%;text-align:left;font-family:inherit;cursor:pointer}
#chalSheet{outline:0;position:fixed;inset:0;z-index:104;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:calc(16px + env(safe-area-inset-top)) 16px calc(16px + env(safe-area-inset-bottom));overflow-y:auto}
.chbox{position:relative;width:100%;max-width:420px;margin:auto;padding:26px 20px 18px;border-radius:22px;background:var(--card);border:1px solid var(--line);color:var(--txt);text-align:center}
.chbox small{color:var(--acc);font-weight:600;font-size:14px}.chbox h2{margin:4px 0 12px;font-size:27px;line-height:1.15}.chbox p{margin:10px 0}.chbox ul{margin:14px 0;padding-left:20px;text-align:left;font-size:15px;line-height:1.45}.chbox li{margin:7px 0}
.chic{font-size:56px;line-height:1.1}.chn{font-size:22px}.chn b{font-size:46px;color:var(--acc)}.chbox .tbar{height:12px;border-radius:12px;background:var(--line);overflow:hidden}.chbox .tbar em{display:block;height:100%;background:var(--acc)}
.chx{position:absolute;right:8px;top:8px;width:44px;height:44px;border:0;background:none;color:var(--mut);font-size:19px}.chgo,.chsub{display:block;width:100%;min-height:50px;margin-top:10px;border-radius:13px;font:700 16px Inter,sans-serif}.chgo{border:0;background:var(--acc);color:#111}.chsub{border:1px solid var(--line);background:none;color:var(--txt)}`;
  document.head.appendChild(css);
  window.MC_CHAL={open,card}; card();
})();
