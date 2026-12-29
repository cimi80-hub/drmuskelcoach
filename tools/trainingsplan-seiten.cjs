/* Baut /trainingsplan/ (Übersicht + ein Ordner je Plan) aus den Plänen und Übungen in index.html, dazu die Einträge in sitemap.xml.
   Aufruf im Hauptordner: node tools/trainingsplan-seiten.cjs   (braucht Playwright). Nach Änderungen an PRESETS oder EX neu laufen lassen. */
const {chromium}=require('playwright'), http=require('http'), fs=require('fs'), path=require('path');
const ROOT=path.join(__dirname,'..'), URL0='https://drmuskelcoach.com/trainingsplan/', STORE='https://apps.apple.com/de/app/dr-muskel-coach/id6848145267';
const SEITEN=[
 {k:'ganz',s:'ganzkoerper',kurz:'Ganzkörper',t:'Ganzkörper-Trainingsplan für Anfänger: 3 Tage',d:'Ganzkörper-Trainingsplan fürs Fitnessstudio mit 3 Tagen: alle Übungen mit Sätzen, Wiederholungen, Video und Anleitung. Kostenlos ansehen und ausdrucken.',
  fuer:'Einsteiger und alle mit wenig Zeit',i:['Bei diesem Plan trainierst du an drei Tagen pro Woche jedes Mal den ganzen Körper. Du übst die wichtigsten Bewegungen dadurch oft, und wenn ein Training ausfällt, bleibt keine Muskelgruppe eine ganze Woche liegen.','Die drei Tage nutzen unterschiedliche Übungen. So belastest du Brust, Rücken und Beine jedes Mal etwas anders. Lass zwischen zwei Trainingstagen mindestens einen Tag frei.'],
  f:[['Wie lange dauert ein Training?','Rechne mit etwa 60 bis 75 Minuten, je nachdem, wie lang deine Pausen sind. Bist du neu im Studio, reichen anfangs zwei Sätze pro Übung.'],['Wann sollte ich auf einen Split wechseln?','Es gibt keinen festen Zeitpunkt. Ein Split lohnt sich, wenn dir die Einheiten zu lang werden oder du mehr Sätze pro Muskelgruppe machen möchtest.']]},
 {k:'split',s:'3er-split',kurz:'3er-Split',t:'3er-Split Trainingsplan für Muskelaufbau',d:'3er-Split Trainingsplan für Muskelaufbau: Rücken und Bizeps, Brust und Trizeps, Beine und Bauch. Mit Sätzen, Wiederholungen, Video und Anleitung.',
  fuer:'alle, die dreimal pro Woche ins Studio gehen',i:['Beim 3er-Split verteilst du den Körper auf drei Tage: erst Rücken, Schultern und Bizeps, dann Brust, Trizeps, Nacken und Bauch, zuletzt Beine und Bauch. Jede Muskelgruppe bekommt viele Sätze am Stück und danach Zeit zur Erholung.','Bei drei Trainings pro Woche ist jede große Muskelgruppe einmal dran. Deshalb zählt hier jeder Satz: Wähle das Gewicht so, dass du am Ende eines Satzes höchstens noch ein bis drei saubere Wiederholungen schaffen würdest.'],
  f:[['An welchen Tagen trainiere ich?','Bewährt haben sich Montag, Mittwoch und Freitag. Andere Tage gehen genauso, solange du dich zwischen den Einheiten erholst.'],['Ist der 3er-Split für Anfänger geeignet?','Ja, wenn du die Übungen sauber ausführst. Ganz am Anfang ist ein Ganzkörperplan oft einfacher, weil du jede Bewegung öfter übst.']]},
 {k:'ppl',s:'push-pull-beine',kurz:'Push Pull Beine',t:'Push Pull Beine Trainingsplan (PPL)',d:'Push Pull Legs Trainingsplan auf Deutsch: Drücken, Ziehen, Beine. An 3 oder 6 Tagen pro Woche, mit Sätzen, Wiederholungen, Video und Anleitung.',
  fuer:'alle, die an 3 oder 6 Tagen trainieren',i:['Push Pull Beine teilt die Übungen nach der Bewegung auf. Am Push-Tag drückst du mit Brust, Schultern und Trizeps. Am Pull-Tag ziehst du mit Rücken und Bizeps. Der dritte Tag gehört Beinen und Bauch.','Der Vorteil: Muskeln, die zusammenarbeiten, trainierst du am selben Tag, und danach haben sie Pause. Mit drei Tagen läufst du den Plan einmal pro Woche durch, mit sechs Tagen zweimal.'],
  f:[['3 oder 6 Tage, was ist besser?','Mit sechs Tagen kommt jede Muskelgruppe zweimal pro Woche dran, dafür brauchst du viel Zeit und gute Erholung. Fang mit drei Tagen an und steigere dich nur, wenn du dich gut erholst.'],['Was heißt PPL?','PPL steht für Push, Pull, Legs, also Drücken, Ziehen, Beine.']]},
 {k:'ok_uk',s:'oberkoerper-unterkoerper',kurz:'Oberkörper / Unterkörper',t:'2er-Split Trainingsplan: Oberkörper und Unterkörper',d:'2er-Split für 4 Tage pro Woche: Oberkörper und Unterkörper im Wechsel. Alle Übungen mit Sätzen, Wiederholungen, Video und Anleitung.',
  fuer:'alle, die viermal pro Woche trainieren',i:['Beim 2er-Split wechseln sich Oberkörper und Unterkörper ab. Du trainierst viermal pro Woche, und jede Muskelgruppe ist zweimal dran.','Zu jedem Bereich gibt es zwei Varianten, A und B. Du bekommst dadurch Abwechslung und kannst trotzdem jede Woche vergleichen, ob du stärker geworden bist.'],
  f:[['Welche Tage passen gut?','Zum Beispiel Montag, Dienstag, Donnerstag und Freitag. Mittwoch und Wochenende sind dann frei.'],['Was mache ich, wenn ich nur dreimal Zeit habe?','Mach in der nächsten Woche einfach dort weiter, wo du aufgehört hast. Die Reihenfolge ist wichtiger als der Wochentag.']]},
 {k:'home',s:'zu-hause-ohne-geraete',kurz:'Zu Hause ohne Geräte',t:'Trainingsplan für zu Hause ohne Geräte',d:'Trainingsplan für zu Hause ohne Geräte: 3 Ganzkörper-Einheiten nur mit Matte und Stuhl. Mit Sätzen, Wiederholungen, Video und Anleitung.',
  fuer:'Einsteiger, zu Hause und auf Reisen',i:['Für diesen Plan brauchst du kein Studio und keine Hanteln, nur eine Matte und einen stabilen Stuhl. An drei Tagen pro Woche trainierst du jedes Mal den ganzen Körper.','Ohne Gewichte steigerst du dich über mehr Wiederholungen, langsamere Bewegungen oder kürzere Pausen. Erreichst du bei allen Sätzen die obere Zahl, mach die Übung etwas schwerer.'],
  f:[['Kann man ohne Geräte Muskeln aufbauen?','Ja, vor allem am Anfang. Wichtig ist, dass die Sätze anstrengend sind und du dich nach und nach steigerst.'],['Ich schaffe noch keinen Liegestütz. Was nun?','Stütz die Hände auf eine Tischkante oder den Stuhl an der Wand. Je höher die Hände, desto leichter wird es.']]},
 {k:'cali',s:'calisthenics',kurz:'Calisthenics',t:'Calisthenics-Trainingsplan mit dem eigenen Körpergewicht',d:'Calisthenics-Trainingsplan mit 3 Tagen: Drücken, Ziehen, Beine und erste Skills wie L-Sit. Mit Sätzen, Wiederholungen, Video und Anleitung.',
  fuer:'alle, die schon einige Liegestütze und Klimmzüge schaffen',i:['Calisthenics ist Krafttraining mit dem eigenen Körpergewicht. Der Plan verteilt Drücken, Ziehen, Beine und Rumpf auf drei Tage und führt dich an erste Skills wie L-Sit und Frog Stand heran.','Du brauchst eine Klimmzugstange, einen Dipbarren oder zwei stabile Stühle und eine Matte. Übe die Skills ausgeruht und hör auf, bevor die Haltung unsauber wird.'],
  f:[['Ich schaffe noch keinen Klimmzug. Geht der Plan trotzdem?','Ja. Mach statt Klimmzügen mehr Sätze Australian Pull-ups und lass dich oben an der Stange langsam herunter. So baust du die Kraft dafür auf.'],['Wie oft trainiere ich Skills?','Kurz und regelmäßig ist besser als selten und lang. Im Plan sind es wenige Sekunden pro Satz, dafür fünf Sätze.']]}];
const e=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const ld=o=>`<script type="application/ld+json">${JSON.stringify(o).replace(/</g,'\\u003c')}</script>`;
const kopf=(t,d,url,bild,extra='')=>`<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${e(t)} – Dr. Muskel Coach</title>
<meta name="description" content="${e(d)}">
<meta name="theme-color" content="#111312">
<meta name="apple-itunes-app" content="app-id=6848145267">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article"><meta property="og:locale" content="de_DE"><meta property="og:site_name" content="Dr. Muskel Coach">
<meta property="og:title" content="${e(t)}"><meta property="og:description" content="${e(d)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${bild}">
<link rel="icon" type="image/png" href="/Start/website-favicon.png">
<link rel="stylesheet" href="/trainingsplan/stil.css">
${extra}</head>
<body>
<header><a class="marke" href="/"><img src="/Start/website-icon-192.png" alt="" width="42" height="42">Dr. Muskel Coach</a><a href="/trainingsplan/">Alle Pläne</a></header>
<main>
`;
const app=`<section class="app"><h2>Nimm den Plan mit ins Training</h2>
<p>In der App Dr. Muskel Coach hakst du Sätze ab, trägst Gewichte ein und siehst, ob du stärker wirst. Dazu kommen Pausen-Timer, Übungsvideos, Kalorien und Training mit der Apple Watch.</p>
<div class="knoepfe"><a class="knopf" href="${STORE}">Für iPhone im App Store laden</a><a class="knopf zwei" href="/?start=de">Auf Android im Browser starten</a></div>
<p class="klein">Der Download ist kostenlos. Alle Pläne und Übungen zusammen gibt es in der Vollversion: 7 Tage gratis testen, auf dem iPhone als Abo mit Gratiswoche, die sich ohne Kündigung verlängert.</p></section>
`;
const fuss=`<p class="klein">Die Videos sind teilweise mit KI erzeugt. Die Anleitungen ersetzen keine ärztliche oder trainerische Beratung. Bei Schmerzen oder Vorerkrankungen sprich vorher mit deinem Arzt oder deiner Ärztin.</p>
</main>
<footer><a href="/">Startseite</a><a href="/impressum.html">Impressum</a><a href="/datenschutz.html">Datenschutz</a><a href="/agb.html">AGB</a></footer>
`;
const liste=(ausser)=>`<ul class="plaene">${SEITEN.filter(s=>s!==ausser).map(s=>`<li><a href="/trainingsplan/${s.s}/"><img src="/videos/${s.bild}.jpg" alt="" width="540" height="960" loading="lazy"><b>${e(s.kurz)}</b><span>${s.tage} Tage, für ${e(s.fuer)}</span></a></li>`).join('')}</ul>
`;
const CSS=`@font-face{font-family:Inter;src:url('/fonts/inter.woff') format('woff');font-weight:400 700;font-display:swap}
@font-face{font-family:Oswald;src:url('/fonts/oswald.woff') format('woff');font-weight:500 700;font-display:swap}
:root{color-scheme:dark;--lime:#c0ff38;--text:#f6f7f3;--muted:#c0c8c0;--line:#3b453a}
*{box-sizing:border-box}
body{margin:0;background:#111312;color:var(--text);font:400 1rem/1.6 Inter,system-ui,sans-serif}
header,main,footer{width:min(820px,calc(100% - 36px));margin:0 auto}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 0}
a{color:var(--lime)}a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid var(--lime);outline-offset:3px}
.marke{display:flex;align-items:center;gap:10px;font-weight:700;color:var(--text);text-decoration:none}.marke img{border-radius:10px}
h1,h2{font-family:Oswald,Inter,sans-serif;line-height:1.15;overflow-wrap:break-word;hyphens:auto}
h1{font-size:clamp(2rem,7vw,3.1rem);margin:18px 0 14px}h2{font-size:1.6rem;margin:42px 0 12px}h3{margin:26px 0 8px;font-size:1.1rem}
table{width:100%;border-collapse:collapse;margin-bottom:18px}th,td{text-align:left;padding:9px 8px 9px 0;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--muted);font-weight:600;font-size:.86rem}td+td,th+th{white-space:nowrap}
.uebung{display:grid;grid-template-columns:132px 1fr;gap:16px;padding:18px 0;border-bottom:1px solid var(--line);scroll-margin-top:12px}.uebung h3{margin:0 0 4px}.uebung p{margin:0 0 8px;color:var(--muted);font-size:.95rem}
.film{position:relative;display:block;width:132px;padding:0;border:0;background:none;cursor:pointer}.film img,.uebung video{display:block;width:132px;height:auto;aspect-ratio:9/16;object-fit:cover;border-radius:12px;background:#000}
.film::after{content:"▶ Video";position:absolute;left:8px;bottom:8px;padding:4px 9px;border-radius:8px;background:#111312dd;color:var(--text);font:600 .8rem Inter,sans-serif}
summary{cursor:pointer;padding:8px 0;font-weight:600;color:var(--lime)}ol,.punkte{margin:4px 0 10px;padding-left:20px}
.app{margin:42px 0;padding:22px;border:1px solid var(--line);border-radius:16px;background:#161b17}.app h2{margin-top:0}
.knoepfe{display:flex;flex-wrap:wrap;gap:12px}.knopf{flex:1 1 240px;display:flex;align-items:center;justify-content:center;text-align:center;min-height:52px;padding:12px 16px;border-radius:10px;background:var(--lime);color:#15200b;font-weight:700;text-decoration:none}.zwei{background:none;border:1px solid var(--lime);color:var(--lime)}
.klein{color:var(--muted);font-size:.86rem}
.plaene{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:16px}.plaene a{display:block;text-decoration:none;color:var(--text)}.plaene img{display:block;width:100%;height:auto;aspect-ratio:4/5;object-fit:cover;border-radius:12px}.plaene b{display:block;margin-top:8px}.plaene span{color:var(--muted);font-size:.88rem;line-height:1.4;display:block}
footer{display:flex;flex-wrap:wrap;justify-content:center;gap:16px;padding:24px 0;font-size:.86rem}footer a{color:var(--muted)}
@media print{:root{color-scheme:light;--text:#000;--muted:#333;--line:#999}body{background:#fff}header a:last-child,.nurbild,.app,footer{display:none}h2{break-after:avoid}table{break-inside:avoid}a{color:#000;text-decoration:none}}
`;
(async()=>{
 const srv=http.createServer((q,r)=>fs.readFile(path.join(ROOT,q.url.split('?')[0]),(x,d)=>{ r.writeHead(x?404:200,{'content-type':/\.js$/.test(q.url)?'text/javascript':'text/html'}); r.end(d||''); }));
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const b=await chromium.launch(), p=await b.newPage(); await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?start=de`);
 const {plaene,ex}=await p.evaluate(ks=>({plaene:Object.fromEntries(ks.map(k=>[k,PRESETS[k].make().days])),ex:Object.fromEntries(EX.map(x=>[x.id,x]))}),SEITEN.map(s=>s.k));
 await b.close(); srv.close();
 for(const s of SEITEN){ s.tag=plaene[s.k]; s.tage=s.tag.length; s.ids=[...new Set(s.tag.flatMap(t=>t.items.map(i=>i.id)))];
  s.bild={ganz:'latzug',split:'klimmzuege',ppl:'bankdruecken',ok_uk:'beinpresse',home:'liegestuetze',cali:'l-sit'}[s.k];
  for(const i of [...s.ids,s.bild]) if(!ex[i]||!fs.existsSync(`${ROOT}/videos/${i}.mp4`)||!fs.existsSync(`${ROOT}/videos/${i}.jpg`)) throw Error('Übung oder Video fehlt: '+i); }
 const out=path.join(ROOT,'trainingsplan'); fs.mkdirSync(out,{recursive:true}); fs.writeFileSync(out+'/stil.css',CSS);
 for(const s of SEITEN){ const url=URL0+s.s+'/', bild=`https://drmuskelcoach.com/videos/${s.bild}.jpg`;
  const h=kopf(s.t,s.d,url,bild,ld({'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'Trainingspläne',item:URL0},{'@type':'ListItem',position:2,name:s.kurz,item:url}]})+'\n')
  +`<h1>${e(s.t)}</h1>\n${s.i.map(x=>`<p>${e(x)}</p>`).join('\n')}\n<p><b>Geeignet für:</b> ${e(s.fuer)}<br><b>Umfang:</b> ${s.tage} Trainingstage, ${s.ids.length} verschiedene Übungen</p>\n<h2>Der Plan im Überblick</h2>\n`
  +s.tag.map(t=>`<h3>${e(t.name)}</h3>\n<table><thead><tr><th>Übung</th><th>Sätze</th><th>Wiederholungen</th></tr></thead><tbody>${t.items.map(i=>`<tr><td><a href="#${i.id}">${e(ex[i.id].name)}</a></td><td>${e(i.sets)}</td><td>${e(i.reps)}</td></tr>`).join('')}</tbody></table>\n`).join('')
  +`<p>Pausen: bei großen Übungen etwa 2 bis 3 Minuten, bei kleinen 1 bis 2 Minuten. Zum Ausdrucken genügt die Druckfunktion deines Browsers.</p>\n${app}<div class="nurbild"><h2>So führst du die Übungen aus</h2>\n`
  +s.ids.map(i=>{const x=ex[i]; return `<article class="uebung" id="${i}"><button class="film" type="button" data-v="${i}" aria-label="Video abspielen: ${e(x.name)}"><img src="/videos/${i}.jpg" alt="${e(x.name)}" width="540" height="960" loading="lazy"></button><div><h3>${e(x.name)}</h3><p>${e(x.prim)}<br>Du brauchst: ${e(x.equip)}</p><details><summary>Anleitung</summary><ol>${x.steps.map(z=>`<li>${e(z)}</li>`).join('')}</ol><b>Häufige Fehler</b><ul class="punkte">${x.err.map(z=>`<li>${e(z)}</li>`).join('')}</ul></details></div></article>`;}).join('\n')
  +`</div>\n<h2>Häufige Fragen</h2>\n${s.f.map(([q,a])=>`<h3>${e(q)}</h3><p>${e(a)}</p>`).join('\n')}\n<h3>Wann erhöhe ich das Gewicht?</h3><p>Schaffst du in allen Sätzen die obere Zahl der Wiederholungen sauber, nimm beim nächsten Mal die nächste Stufe. Bei Übungen ohne Gewicht machst du ein paar Wiederholungen oder Sekunden mehr.</p>\n<div class="nurbild"><h2>Weitere Trainingspläne</h2>\n${liste(s)}</div>${fuss}`
  +`<script>document.addEventListener('click',function(e){var b=e.target.closest('.film');if(!b)return;var v=document.createElement('video');v.src='/videos/'+b.dataset.v+'.mp4';v.poster='/videos/'+b.dataset.v+'.jpg';v.loop=v.muted=v.controls=true;v.playsInline=true;b.replaceWith(v);v.play().catch(function(){});});</script>\n</body>\n</html>\n`;
  fs.mkdirSync(`${out}/${s.s}`,{recursive:true}); fs.writeFileSync(`${out}/${s.s}/index.html`,h); }
 const ut='Trainingspläne kostenlos: Muskelaufbau, zu Hause, Calisthenics', ud='Kostenlose Trainingspläne für Fitnessstudio und zu Hause: Ganzkörper, 3er-Split, Push Pull Beine, 2er-Split und Calisthenics. Mit Sätzen, Wiederholungen und Videos.';
 fs.writeFileSync(out+'/index.html',kopf(ut,ud,URL0,'https://drmuskelcoach.com/videos/klimmzuege.jpg')
  +`<h1>Kostenlose Trainingspläne mit Video</h1>\n<p>Such dir den Plan aus, der zu deiner Woche passt. Jeder Plan nennt Sätze und Wiederholungen und zeigt jede Übung im Video. Du kannst alles ohne Anmeldung ansehen und ausdrucken.</p>\n${liste()}
<h2>Welcher Trainingsplan passt zu mir?</h2>
<p>Entscheidend ist, wie oft du wirklich trainierst. Ein einfacher Plan, den du durchhältst, bringt mehr als ein großer, den du nach zwei Wochen abbrichst.</p>
<ul class="punkte"><li><b>Neu im Studio:</b> <a href="/trainingsplan/ganzkoerper/">Ganzkörper</a> an drei Tagen</li><li><b>Dreimal pro Woche:</b> <a href="/trainingsplan/3er-split/">3er-Split</a> oder <a href="/trainingsplan/push-pull-beine/">Push Pull Beine</a></li><li><b>Viermal pro Woche:</b> <a href="/trainingsplan/oberkoerper-unterkoerper/">Oberkörper und Unterkörper</a> im Wechsel</li><li><b>Ohne Studio:</b> <a href="/trainingsplan/zu-hause-ohne-geraete/">zu Hause ohne Geräte</a></li><li><b>Mit Klimmzugstange:</b> <a href="/trainingsplan/calisthenics/">Calisthenics</a></li></ul>
${app}${fuss}</body>\n</html>\n`);
 let m=fs.readFileSync(ROOT+'/sitemap.xml','utf8').replace(/ *<url><loc>https:\/\/drmuskelcoach\.com\/(trainingsplan\/[^<]*)?<\/loc><\/url>\n/g,'');
 m=m.replace('</urlset>',['https://drmuskelcoach.com/',URL0,...SEITEN.map(s=>URL0+s.s+'/')].map(u=>`  <url><loc>${u}</loc></url>\n`).join('')+'</urlset>'); fs.writeFileSync(ROOT+'/sitemap.xml',m);
 console.log('fertig:',SEITEN.map(s=>s.s+' '+s.ids.length).join(', '));
})();
