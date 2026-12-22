import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source=readFileSync(new URL('../Start/website-likes.js',import.meta.url),'utf8');

test('like UI uses the shared count, persists only after a click, reloads status, and recovers after failure', async()=>{
  const storage=new Map(), votes=new Set();
  let breakNext=false;
  async function mount(){
    let action;
    const elements={};
    for(const k of ['button','label','count','status']) elements[k]={textContent:'',disabled:true,attrs:{},
      setAttribute(n,v){this.attrs[n]=v},addEventListener(_,fn){action=fn}};
    const root={dataset:{action:'Like',liked:'Thanks',removed:'Removed',retry:'Retry',error:'Error',rate:'Rate',storage:'Storage'},
      querySelector(s){return elements[s.match(/data-like-(\w+)/)[1]]},setAttribute(){}};
    const context={document:{querySelector:()=>root,documentElement:{lang:'en'}},window:{addEventListener(){}},
      localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
      crypto,Intl,AbortController,setTimeout,clearTimeout,fetch:async(url,options)=>{
        if(breakNext){breakNext=false;throw new Error('network');}
        const b=options.body?JSON.parse(options.body):null;
        if(b?.action==='like') votes.add(b.token);
        if(b?.action==='unlike') votes.delete(b.token);
        const data=b?{ok:true,count:votes.size,liked:votes.has(b.token)}:{ok:true,count:votes.size};
        return {ok:true,status:200,json:async()=>data};
      }};
    vm.runInNewContext(source,context);
    await new Promise(resolve=>setImmediate(resolve));
    return {elements,click:action};
  }
  let ui=await mount();
  assert.equal(storage.size,0);
  assert.equal(ui.elements.count.textContent,'0');
  await ui.click();
  assert.equal(storage.size,1);
  assert.equal(votes.size,1);
  assert.equal(ui.elements.count.textContent,'1');
  assert.equal(ui.elements.button.attrs['aria-pressed'],'true');
  ui=await mount();
  assert.equal(ui.elements.button.attrs['aria-pressed'],'true');
  breakNext=true;
  await ui.click();
  assert.equal(ui.elements.label.textContent,'Retry');
  assert.equal(ui.elements.count.textContent,'1');
  await ui.click();
  assert.equal(ui.elements.label.textContent,'Like');
  await ui.click();
  assert.equal(storage.size,0);
  assert.equal(votes.size,0);
  assert.equal(ui.elements.count.textContent,'0');
  assert.equal(ui.elements.button.attrs['aria-pressed'],'false');
});
