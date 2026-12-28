/* Bonus-Monate für iPhone-Kunden ohne Konto: gleicher Aufruf wie im Entwickler-Modus (Doppelpunkt als %3A) */
import test from 'node:test'; import assert from 'node:assert/strict';
import { registerHooks } from 'node:module'; import { DatabaseSync } from 'node:sqlite';
registerHooks({ resolve:(s,c,n)=>s.startsWith('cloudflare:')?{url:'data:text/javascript,export const connect = null',shortCircuit:true}:n(s,c) });
const {default:worker}=await import('../worker/muskel-worker.js');
const sql=new DatabaseSync(':memory:');
const db={prepare(q){let a=[];const s={bind(...x){a=x;return s;},async run(){return{meta:{changes:Number(sql.prepare(q).run(...a).changes)}}},async first(){return sql.prepare(q).get(...a)??null},async all(){return{results:sql.prepare(q).all(...a)}}};return s;},async batch(l){const r=[];for(const s of l)r.push(await s.all());return r;}};
const env={DB:db,ADMIN_KEY:'nur-ein-Testschluessel-123',ALLOWED_ORIGINS:'http://localhost:8801'}, ctx={waitUntil(){}};
const f=async(own,b)=>(await worker.fetch(new Request('https://s.test/admin/accounts-anon'+(own?'/'+encodeURIComponent(own):''),{method:b?'POST':'GET',headers:{Authorization:'Bearer '+env.ADMIN_KEY,Origin:'http://localhost:8801','Content-Type':'application/json'},body:b&&JSON.stringify(b)}),env,ctx)).json();
test('Bonus gutschreiben, Notiz und Bonus entfernen', async()=>{
  const until=Date.now()+7*864e5; assert.equal((await f()).ok,true);
  for(const own of ['own:340000000000001','own:sb:2000000000001']){
    sql.prepare("INSERT INTO anon_subs (own,name,pid,until,trial,env,first,last) VALUES (?,'Test','com.drmuskelcoach.app.sub.year',?,1,'Production',1,1)").run(own,until);
    const get=async()=>(await f()).items.find(x=>x.own===own);
    const j=await f(own,{action:'bonus',months:12}); assert.equal(j.ok,true); assert.ok(j.bonus_until>until+360*864e5); assert.equal((await get()).bonus_until,j.bonus_until);
    assert.equal((await f(own,{action:'note',note:'Hallo'})).ok,true); assert.equal((await get()).note,'Hallo');
    assert.equal((await f(own,{action:'unbonus'})).ok,true); assert.equal((await get()).bonus_until,null); }
  assert.equal((await f('own:999',{action:'bonus',months:12})).ok,false);
});
