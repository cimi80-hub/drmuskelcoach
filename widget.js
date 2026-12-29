/* Widget auf dem iPhone-Homescreen (App-Repo, scripts/widget): Stand hinschicken und Antippen im Widget entgegennehmen.
   Ziele: training, coach, food (Suche), search, voice (sprechen), today (Tagebuch), scan (Barcode), challenge (challenge.js).
   Android (Web-App): Direktknöpfe beim langen Druck auf das App-Symbol öffnen index.html?go=voice|scan|training (manifest.webmanifest).
   Ohne passende App-Version und ohne ?go tut diese Datei nichts. Alle Texte kommen fertig übersetzt aus index.html mit. */
(function(){
  let P=null; try{ P=window.Capacitor&&Capacitor.Plugins&&Capacitor.Plugins.WatchBridge; }catch(e){}
  const on=!!(P&&P.widget&&P.widgetLink), KEY='dmc_widget', GO='mc_widget_go', FOOD=['food','search','voice','today','scan'];
  const full=()=>{ try{ return localStorage.getItem('mc_tier')==='full'; }catch(e){ return false; } };
  const W=window.MC_WIDGET={on, onLink:null, isFood:t=>FOOD.includes(t),
    get(){ try{ return JSON.parse(localStorage.getItem(KEY)||'{}')||{}; }catch(e){ return {}; } },
    /* Teile ergänzen: index.html kennt alles, ernaehrung.html nur das Essen */
    put(part){ if(!on) return; const o=Object.assign(W.get(),part); try{ localStorage.setItem(KEY,JSON.stringify(o)); }catch(e){}
      if(o.t) P.widget({json:JSON.stringify(o)}).catch(()=>{}); },
    /* Ziel merken, falls die Seite vorher noch einmal lädt (Start der Testwoche) */
    keep(t){ try{ sessionStorage.setItem(GO,t); }catch(e){} },
    /* Ziel, das eine andere Seite weitergegeben hat */
    taken(){ try{ const t=sessionStorage.getItem(GO); sessionStorage.removeItem(GO); return t; }catch(e){ return null; } },
    go(t){ W.keep(t); location.href=W.isFood(t)&&full()?'ernaehrung.html':'index.html?app=ios'; } };
  /* Auf der Startseite gleich weiter zum Essen, noch bevor sie fertig geladen ist: Beim Eintragen zählt jede Sekunde */
  const open=t=>{ if(W.isFood(t)&&full()&&W.start) W.go(t); else if(W.onLink) W.onLink(t); else if(document.readyState==='complete') W.go(t); else addEventListener('load',()=>(W.onLink||W.go)(t)); };
  W.start=/^\/(index\.html)?$/.test(location.pathname);
  /* Direktknopf: ?go sofort aus der Adresse nehmen, sonst startet „Zurück“ oder Neuladen ihn noch einmal */
  const go=W.start&&(/[?&]go=(voice|scan|training|challenge)\b/.exec(location.search)||[])[1];
  if(go){ (window.mcHist||history).replaceState(null,'','index.html'); open(go); }
  if(!on) return;
  const link=async()=>{ try{ const t=((await P.widgetLink())||{}).target; if(t) open(t); }catch(e){} };
  P.addListener('widgetLink',link); link();
})();
