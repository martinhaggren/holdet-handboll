import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { cups, getCup, defaultCup, validateCup } from '../public/cups.mjs';
import { completedChampionship, matchWindows, roundState, validateSnapshot } from '../public/competition.mjs';
import { collectCup, selectActiveCups } from '../scripts/fetch-holdet.mjs';

const archive=getCup('em2026-dam');
const upcoming=getCup('vm2027-herr');
const raw=await readFile(new URL('../public/cups/em2026-dam/history.json',import.meta.url));
const data=JSON.parse(raw);
const frozenHash='436486899e2bf40e2ffdbeac1b8cd84139c4e6cab13e44d96a20efad968c7cae';
test('exact original archived snapshot, all 64 matches and 8 rounds',()=>{
  assert.equal(createHash('sha256').update(raw).digest('hex'),frozenHash);
  assert.equal(data.teams.length,4);
  assert.equal(data.matches.length,64);
  assert.ok(completedChampionship(archive,validateSnapshot(archive,data)));
  assert.equal(roundState(archive,data,new Date('2026-12-01T10:00:00Z')).current,8);
  assert.equal(roundState(archive,data).transfer,null);
  assert.deepEqual(data.teams.map(t=>[t.id,t.history.at(-1).assets.value]),[[7340645,59286000],[7340648,60810408],[7341080,59622868],[7341534,62939442]]);
  assert.ok(data.teams.every(t=>t.history.every(h=>h.players.length===7)));
});
test('never declares final with a missing match, unconfirmed values, or missing team round',()=>{
  for (const change of [
    d=>d.matches.pop(),
    d=>{d.matches.at(-1).valuesConfirmed=false;},
    d=>{d.matches.at(-1).id=d.matches[0].id;},
    d=>d.teams[0].history.pop(),
    d=>d.teams.pop(),
  ]) {
    const d=structuredClone(data);change(d);
    assert.equal(completedChampionship(archive,d),false);
    assert.throws(()=>validateSnapshot(archive,d));
  }
});
test('upcoming and archived cup never trigger requests',async()=>{
  assert.equal(defaultCup(),archive);
  assert.deepEqual(selectActiveCups(),[]);
  assert.deepEqual(selectActiveCups(archive.slug),[]);
  assert.deepEqual(selectActiveCups(upcoming.slug),[]);
  assert.throws(()=>selectActiveCups('does-not-exist'));
  for(const cup of cups){
    let requests=0;
    await assert.rejects(collectCup(cup,{request:async()=>{requests++;throw Error('Network forbidden');}}),/aktiva mästerskap/);
    assert.equal(requests,0);
  }
  assert.throws(()=>validateCup({...upcoming,status:'active'}),/Ofullständig/);
});
test('schedule windows derived in Stockholm, winter and DST',()=>{
  const windows=matchWindows(data.matches);
  assert.equal(windows.length,16);
  assert.equal(windows[0].start,Date.parse('2026-12-03T15:30:00Z'));
  assert.equal(windows[0].end,Date.parse('2026-12-04T02:00:00Z'));
  assert.equal(windows.at(-1).start,Date.parse('2026-12-20T14:15:00Z'));
  assert.equal(windows.at(-1).end,Date.parse('2026-12-21T02:00:00Z'));
  assert.deepEqual(matchWindows([{start:'2027-07-20T15:00:00Z'}]),[{start:Date.parse('2027-07-20T15:00:00Z'),end:Date.parse('2027-07-21T01:00:00Z')}]);
});
const synthetic={
  slug:'synthetic',
  title:'Test',
  status:'active',
  gameId:43210,
  scheduleId:98765,
  holdetBase:'https://www.holdet.dk/da/fantasy/synthetic/handball',
  expectedRounds:1,
  expectedMatches:2,
  teams:[
    {id:71,name:'A',teamName:'Alpha'},
    {id:72,name:'B',teamName:'Beta'},
    {id:73,name:'C',teamName:'Gamma'},
  ]
};
function testResponses() {
  const members=[{id:1,abbreviation:'SWE'},{id:2,abbreviation:'NOR'}];
  const persons=[{id:11,firstName:'First',lastName:'Player'},{id:22,firstName:'Second',lastName:'Player'}];
  const event=(id,start)=>({id,start,status:'finished',name:'SWE mot NOR',participants:[{type:'home',teamId:1},{type:'away',teamId:2}],properties:{homeScore:31,awayScore:30}});
  const ev1=event(501,'2027-01-15T17:00:00Z'),ev2=event(502,'2027-01-16T17:00:00Z');
  const embedded={teams:Object.fromEntries(members.map(t=>[t.id,t])),persons:Object.fromEntries(persons.map(p=>[p.id,p]))};
  const data={
    '/games/43210/players':{items:[{id:111,teamId:1,isOut:false},{id:222,teamId:2,isOut:true}],_embedded:embedded},
    '/schedules/98765':{events:[501,502],rounds:[{close:'2027-01-15T16:00:00Z',end:'2027-01-17T00:00:00Z'}],_embedded:{teams:embedded.teams,events:{501:ev1,502:ev2}}},
    '/games/43210/rounds/1/players':{items:[{playerId:111,personId:11,teamId:1,price:100500,priceChange:500},{playerId:222,personId:22,teamId:2,price:99600,priceChange:-400}]},
    '/games/43210/events/501/scoring-summary':{items:[{personId:11,score:200},{personId:22,score:-100}]},
    '/games/43210/events/502/scoring-summary':{items:[{personId:11,score:300},{personId:22,score:-300}]},
  };
  for (const [i,t] of synthetic.teams.entries()) {
    data['/fantasyteams/'+t.id+'/history']={items:[{fantasyTeamId:t.id,round:1,assets:{value:500000+(i+1)*100,change:(i+1)*100,captainBonus:100}}]};
    data['/fantasyteams/'+t.id+'/rounds/1/lineup']={items:[{playerId:111,role:'captain'},{playerId:222,role:'player'}]};
  }
  return data;
}
test('generic fetch uses separate game and schedule IDs, three teams, multiple matches in one round',async()=>{
  const responses=testResponses(), requested=[];
  const request=async path=>{requested.push(path);assert.ok(path in responses,path);return structuredClone(responses[path]);};
  const snapshot=await collectCup(synthetic,{request,now:()=>new Date('2027-01-17T10:00:00Z')});
  assert.equal(snapshot.teams.length,3);
  assert.equal(snapshot.matches.length,2);
  assert.ok(snapshot.matches.every(m=>m.valuesConfirmed));
  assert.equal(snapshot.teams[0].history[0].players[0].scheduledMatches,2);
  assert.equal(snapshot.teams[0].history[0].players[1].isOut,true);
  assert.ok(completedChampionship(synthetic,snapshot));
  assert.ok(requested.includes('/games/43210/players'));
  assert.ok(requested.includes('/schedules/98765'));
  assert.ok(!requested.some(p=>p.includes('/634')||p.includes('7340645')));

  responses['/games/43210/events/502/scoring-summary'].items[0].score=301;
  const pending=await collectCup(synthetic,{request});
  assert.equal(completedChampionship(synthetic,pending),false);
  assert.ok(pending.matches.every(m=>!m.valuesConfirmed));
  await assert.rejects(collectCup(synthetic,{request,previous:snapshot}),/Tidigare verifierad match/);
});
test('active cup can publish a pre-round schedule without fabricated values',async()=>{
  const responses=testResponses();
  for(const team of synthetic.teams)responses['/fantasyteams/'+team.id+'/history']={items:[]};
  const d=await collectCup(synthetic,{request:async p=>{assert.ok(p in responses,p);return structuredClone(responses[p]);}});
  assert.equal(d.teams.every(t=>t.history.length===0),true);
  assert.equal(completedChampionship(synthetic,d),false);
  assert.equal(roundState(synthetic,d).current,1);
});
