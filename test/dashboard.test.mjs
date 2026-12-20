import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { cups } from '../public/cups.mjs';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
const archive=JSON.parse(await readFile(new URL('../public/cups/em2026-dam/history.json',import.meta.url),'utf8'));
const normalize = s => s.replace(/\s+/gu,' ').trim();
const text=(d,selector)=>normalize(d.querySelector(selector).textContent);
let serial=0;

async function start(slug,data=archive) {
  const dom=new JSDOM(html,{url:'https://martinhaggren.github.io/holdet-handboll/?cup='+encodeURIComponent(slug),pretendToBeVisual:true});
  const originals=new Map(), calls=[], intervals=[];
  const globals={document:dom.window.document,location:dom.window.location,Option:dom.window.Option,Event:dom.window.Event,fetch:async url=>{
    calls.push(url);
    return {ok:true,json:async()=>structuredClone(data)};
  },setInterval:(fn,delay)=>{intervals.push(delay);return 1;}};
  for(const [key,value] of Object.entries(globals)){
    originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
    Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  }
  try {
    await import(new URL('../public/dashboard.mjs?test='+serial++,import.meta.url));
    for(let i=0;i<100 && calls.length && dom.window.document.getElementById('data-view').hidden && dom.window.document.getElementById('freshness').hidden;i++)
      await new Promise(resolve=>setTimeout(resolve,5));
    return {dom,doc:dom.window.document,calls,intervals,close(){
      dom.window.close();
      for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
    }};
  } catch(error) {
    dom.window.close();
    for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
    throw error;
  }
}
test('archive renders podium, all 4 awards, ranking, 8 rounds, 32 player lineups and 64 fixtures',async()=>{
  const {doc,calls,intervals,dom,close}=await start('em2026-dam');
  try {
    const error=text(doc,'#freshness');
    assert.equal(error,'');
    assert.equal(doc.querySelector('#data-view').hidden,false);
    assert.equal(doc.querySelector('#closing').hidden,false);
    assert.deepEqual(calls,['./cups/em2026-dam/history.json']);
    assert.deepEqual(intervals,[]);
    assert.deepEqual([...doc.querySelectorAll('.podium-name')].map(e=>e.textContent),['Tova','HagusBagus','PeZa']);
    assert.match(text(doc,'#final-intro'),/Tova.*2 129 034/);
    assert.match(text(doc,'#other-places'),/Snowdropperz.*59 286 000/);
    const awards=text(doc,'#final-awards');
    for (const expected of [/Tova7 av 8.*PeZa/,/3 515 000/,/Katrin Klujber.*475 000/,/336 868/])assert.match(awards,expected);
    assert.equal(doc.querySelectorAll('#ranking .team').length,4);
    assert.equal(doc.querySelectorAll('#chart circle').length,36);
    assert.equal(doc.querySelector('#round').value,'8');
    assert.deepEqual([...doc.querySelector('#round').options].map(o=>Number(o.value)),[8,7,6,5,4,3,2,1]);
    let fixtures=0;
    for(let round=1;round<=8;round++){
      const select=doc.querySelector('#round');select.value=String(round);select.dispatchEvent(new dom.window.Event('change'));
      const matches=archive.matches.filter(m=>m.round===round);
      const li=[...doc.querySelectorAll('#fixtures li')];
      fixtures+=li.length;assert.equal(li.length,matches.length);
      for(const m of matches)assert.ok(li.some(row=>row.textContent.includes(m.label)&&row.textContent.includes(m.score)&&row.textContent.includes('✓')));
      const table=doc.querySelectorAll('#roundstats tbody tr');assert.equal(table.length,4);
      for(const team of archive.teams){
        const selector=doc.querySelector('#player-team');selector.value=String(team.id);selector.dispatchEvent(new dom.window.Event('change'));
        const history=team.history.find(h=>h.round===round);
        assert.equal(doc.querySelectorAll('#player-stats tbody tr').length,history.players.length);
        for(const p of history.players)assert.ok(text(doc,'#player-stats').includes(p.name),p.name);
      }
    }
    assert.equal(fixtures,64);
    assert.equal(doc.querySelector('#closing').hidden,false);
    for(const a of doc.querySelectorAll('#ranking a,#podium a,#fixtures a'))assert.equal(a.target,'_blank');
  } finally {close()}
});
test('upcoming cup is a useful placeholder and makes no data/API request',async()=>{
  const {doc,calls,intervals,close}=await start('vm2027-herr');
  try {
    assert.equal(text(doc,'#cup-title'),'VM Herrar 2027');
    assert.equal(doc.querySelector('#upcoming').hidden,false);
    assert.equal(doc.querySelector('#data-view').hidden,true);
    assert.deepEqual(calls,[]);
    assert.deepEqual(intervals,[]);
    assert.equal(doc.querySelectorAll('#cup-picker a').length,2);
    assert.equal(doc.querySelector('[aria-current=page]').getAttribute('href'),'?cup=vm2027-herr');
  }finally{close()}
});
test('active cup with no history handles missing points and shows schedule',async()=>{
  const fixture={
    slug:'test-live',title:'Test live',status:'active',
    gameId:1,scheduleId:2,holdetBase:'https://www.holdet.dk/da/fantasy/test-live/handball',
    expectedRounds:2,expectedMatches:2,teams:[{id:42,name:'A',teamName:'Team A'},{id:43,name:'B',teamName:'Team B'}]
  };
  cups.push(fixture);
  const d={updatedAt:'2026-12-20T20:33:40.884Z',teams:[{id:42,history:[]},{id:43,history:[]}],matches:[{id:1,round:1,start:'2027-01-20T18:00:00Z',label:'SWE mot NOR',score:null},{id:2,round:2,start:'2027-01-21T18:00:00Z',label:'GER mot FRA',score:null}]};
  let view;
  try {
    view=await start('test-live',d);
    const {doc,calls,intervals}=view;
    assert.equal(text(doc,'#freshness'),'');
    assert.equal(doc.querySelector('#data-view').hidden,false);
    assert.equal(doc.querySelector('#closing').hidden,true);
    assert.equal(doc.querySelector('#chart-section').hidden,true);
    assert.equal(doc.querySelectorAll('#ranking .team').length,2);
    assert.equal(doc.querySelectorAll('#fixtures li').length,1);
    assert.deepEqual(calls,['./cups/test-live/history.json']);
    assert.deepEqual(intervals,[300000,60000]);
  } finally {view?.close();cups.pop();}
});
