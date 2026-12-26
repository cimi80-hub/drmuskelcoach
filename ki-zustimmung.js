/* Zustimmung vor jeder Übertragung an die KI (Google Gemini) – gemeinsam für index.html und ernaehrung.html.
   Gespeichert in localStorage „mc_ai_consent“: '1' = erlaubt, '0' = abgelehnt, sonst noch nicht gefragt.
   KI nur ab 18: Es zählt das Alter im Profil. Fehlt es, fragt der Dialog danach („mc_ai_age“).
   Ändern sich Empfänger oder Daten, hier einen neuen Schlüssel vergeben, damit neu gefragt wird. */
(function(){
  const KEY='mc_ai_consent', AGE='mc_ai_age', MIN=18; let open=null, mem=null, memAge=0;
  const get=()=>{ try{ const v=localStorage.getItem(KEY); if(v==='1'||v==='0') return v; }catch(e){} return mem; };
  const set=on=>{ mem=on?'1':'0'; try{ localStorage.setItem(KEY,mem); }catch(e){} };
  const num=v=>{ const n=parseInt(v,10); return n>0?n:0; };
  /* Alter: Profil geht vor, sonst Angabe aus dem Dialog; 0 = unbekannt */
  const age=()=>{ let a=0; try{ a=num((JSON.parse(localStorage.getItem('mc_prof')||'null')||{}).age); }catch(e){} if(!a){ try{ a=num(localStorage.getItem(AGE)); }catch(e){} } return a||memAge; };
  const setAge=n=>{ memAge=n; try{ localStorage.setItem(AGE,String(n)); }catch(e){} };
  const minor=()=>{ const a=age(); return a>0&&a<MIN; };
  const allowed=()=>get()==='1'&&age()>=MIN;
  /* again: nach einer Ablehnung erneut fragen, wenn jemand die KI-Funktion selbst startet */
  function ask(lang,again){
    if(allowed()) return Promise.resolve(true);
    if(!again&&(minor()||get()==='0')) return Promise.resolve(false);
    if(open) return open;
    const L=(de,en)=>lang==='de'?de:window.MC_X?MC_X(en,true):en, young=minor(), needAge=!age();
    open=new Promise(done=>{
      const d=document.createElement('div'); d.id='aiConsent'; d.setAttribute('role','dialog'); d.setAttribute('aria-modal','true'); d.setAttribute('aria-labelledby','aiCoT'); d.setAttribute('translate','no');
      d.style.cssText='position:fixed;inset:0;z-index:9600;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:18px;overflow:auto';
      const btn='display:block;width:100%;min-height:50px;border-radius:14px;font:700 16px/1.2 inherit;font-family:inherit;margin-top:10px;';
      const no18=`<h2 id="aiCoT" style="margin:0 0 8px;font-size:21px;line-height:1.25">${L('KI-Funktionen gibt es ab 18','AI features are for ages 18 and over')}</h2>
        <p style="margin:0">${L('Essens-Scan und KI-Antworten sind erst ab 18 Jahren verfügbar. Alles andere kannst du weiter nutzen.','The meal scan and AI answers are only available from age 18. You can keep using everything else.')}</p>
        <button type="button" data-c="x" style="${btn}background:#c6ff3d;color:#111;border:1px solid #c6ff3d">OK</button>`;
      d.innerHTML=`<div id="aiCoBox" style="background:#171b20;color:#eef2f6;border:1px solid #2c333b;border-radius:20px;padding:20px 18px;max-width:420px;width:100%;margin:auto;font-size:15px;line-height:1.5">${young?no18:`
        <h2 id="aiCoT" style="margin:0 0 8px;font-size:21px;line-height:1.25">${L('KI-Coach einschalten?','Turn on the AI coach?')}</h2>
        <p style="margin:0 0 6px">${L('Dafür gehen deine Fragen, Essensfotos und passende Profil- und Ernährungswerte an einen <b>externen KI-Anbieter</b>.','For this, your questions, meal photos and relevant profile and nutrition values go to an <b>external AI provider</b>.')} <a href="datenschutz.html#ki" target="_blank" rel="noopener" style="color:#c6ff3d;font-weight:700;display:inline-block;padding:4px 0">${L('Wer ist das?','Who is that? (German)')}</a></p>
        <p style="margin:0;font-size:13px;color:#aab4be">${L('Freiwillig und jederzeit änderbar unter Profil › Einstellungen.','Optional. Change it anytime under Profile › Settings.')}</p>
        ${needAge?`<label style="display:block;margin-top:12px;font-weight:700">${L('Wie alt bist du?','How old are you?')}<input id="aiCoAge" type="text" inputmode="numeric" maxlength="3" autocomplete="off" style="display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:12px;border-radius:12px;border:1px solid #4a545f;background:#0f1215;color:#eef2f6;font-size:18px"></label><div id="aiCoErr" role="alert" style="color:#ff8a7a;font-size:14px;min-height:20px"></div>`:''}
        <button type="button" data-c="1" style="${btn}background:#c6ff3d;color:#111;border:1px solid #c6ff3d">${L('Zustimmen','Allow')}</button>
        <button type="button" data-c="0" style="${btn}background:#262c33;color:#eef2f6;border:1px solid #4a545f">${L('Ablehnen','Don’t allow')}</button>`}</div>`;
      d.onclick=e=>{ const b=e.target.closest('[data-c]'); if(!b) return; const c=b.dataset.c; let on=c==='1';
        if(on&&needAge&&!age()){ const n=num(d.querySelector('#aiCoAge').value); if(n<5||n>110){ d.querySelector('#aiCoErr').textContent=L('Bitte gib dein Alter ein.','Please enter your age.'); return; }
          setAge(n); if(n<MIN){ d.querySelector('#aiCoBox').innerHTML=no18; return; } }
        if(c!=='x') set(on); d.remove(); open=null; done(on); };
      document.body.appendChild(d); try{ d.querySelector('[data-c="0"],[data-c="x"]').focus({preventScroll:true}); }catch(e){}
    });
    return open;
  }
  window.AIConsent={get,set,ask,allowed,minor};
})();
