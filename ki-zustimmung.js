/* Zustimmung vor jeder Übertragung an die KI (Google Gemini) – gemeinsam für index.html und ernaehrung.html.
   Gespeichert in localStorage „mc_ai_consent“: '1' = erlaubt, '0' = abgelehnt, sonst noch nicht gefragt.
   Ändern sich Empfänger oder Daten, hier einen neuen Schlüssel vergeben, damit neu gefragt wird. */
(function(){
  const KEY='mc_ai_consent'; let open=null, mem=null;
  const get=()=>{ try{ const v=localStorage.getItem(KEY); if(v==='1'||v==='0') return v; }catch(e){} return mem; };
  const set=on=>{ mem=on?'1':'0'; try{ localStorage.setItem(KEY,mem); }catch(e){} };
  /* again: nach einer Ablehnung erneut fragen, wenn jemand die KI-Funktion selbst startet */
  function ask(lang,again){
    const v=get(); if(v==='1') return Promise.resolve(true);
    if(v==='0'&&!again) return Promise.resolve(false);
    if(open) return open;
    const L=(de,en)=>lang==='en'?en:de;
    open=new Promise(done=>{
      const d=document.createElement('div'); d.id='aiConsent'; d.setAttribute('role','dialog'); d.setAttribute('aria-modal','true'); d.setAttribute('aria-labelledby','aiCoT'); d.setAttribute('translate','no');
      d.style.cssText='position:fixed;inset:0;z-index:9600;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:18px;overflow:auto';
      const btn='display:block;width:100%;min-height:50px;border-radius:14px;font:700 16px/1.2 inherit;font-family:inherit;margin-top:10px;';
      d.innerHTML=`<div style="background:#171b20;color:#eef2f6;border:1px solid #2c333b;border-radius:20px;padding:20px 18px;max-width:420px;width:100%;margin:auto;font-size:15px;line-height:1.5">
        <h2 id="aiCoT" style="margin:0 0 8px;font-size:21px;line-height:1.25">${L('Darf die KI von Google helfen?','May Google’s AI help?')}</h2>
        <p style="margin:0 0 8px">${L('Für KI-Antworten und den Essens-Scan schickt die App Daten über unseren Server an <b>Google Gemini</b> (Google):','For AI answers and the meal scan, the app sends data via our server to <b>Google Gemini</b> (Google):')}</p>
        <ul style="margin:0 0 10px;padding-left:20px">
          <li>${L('Essensfotos und Beschreibungen deiner Mahlzeit','Meal photos and descriptions of your meal')}</li>
          <li>${L('Fragen an den Coach und die letzten Nachrichten','Questions to the coach and the most recent messages')}</li>
          <li>${L('Geschlecht, Alter, Größe, Gewicht, Zielgewicht und Ziel','Sex, age, height, weight, target weight and goal')}</li>
          <li>${L('Kalorien und Nährwerte von heute und dein Tagesziel (mit Live-Daten aus Apple Health berechnet, falls eingeschaltet)','Today’s calories and nutrients and your daily target (calculated with live Apple Health data, if turned on)')}</li>
        </ul>
        <p style="margin:0 0 4px">${L('Das ist freiwillig. Ohne Zustimmung funktioniert der Rest der App weiter. Ändern kannst du das jederzeit unter Profil › Einstellungen.','This is optional. Without permission the rest of the app keeps working. You can change this anytime under Profile › Settings.')}</p>
        <p style="margin:0"><a href="datenschutz.html#ki" target="_blank" rel="noopener" style="color:#c6ff3d">${L('Datenschutzerklärung','Privacy policy (German)')}</a></p>
        <button type="button" data-c="1" style="${btn}background:#c6ff3d;color:#111;border:1px solid #c6ff3d">${L('Zustimmen','Allow')}</button>
        <button type="button" data-c="0" style="${btn}background:#262c33;color:#eef2f6;border:1px solid #4a545f">${L('Ablehnen','Don’t allow')}</button></div>`;
      d.onclick=e=>{ const b=e.target.closest('[data-c]'); if(!b) return; const on=b.dataset.c==='1'; set(on); d.remove(); open=null; done(on); };
      document.body.appendChild(d); try{ d.querySelector('[data-c="0"]').focus({preventScroll:true}); }catch(e){}
    });
    return open;
  }
  window.AIConsent={get,set,ask};
})();
