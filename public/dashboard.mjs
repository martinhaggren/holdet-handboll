import { cups, getCup, defaultCup, cupDataPath } from './cups.mjs';
import { completedChampionship, expectedRounds, roundState, validateSnapshot } from './competition.mjs';

const cup = getCup(new URLSearchParams(location.search).get('cup')) ?? defaultCup();
const names=Object.fromEntries(cup.teams.map(t=>[t.id,t.name]));
const teamNames=Object.fromEntries(cup.teams.map(t=>[t.id,t.teamName]));
const colors=['#80e1ad','#f9b76b','#81b7ff','#e3a1ff'];
const colorFor = i => colors[i] ?? 'hsl('+(i*137.5%360)+' 75% 70%)';
const teamUrl = id => cup.holdetBase+'/fantasyteams/'+encodeURIComponent(id);
const matchUrl = id => cup.holdetBase+'/events/'+encodeURIComponent(id);
const escapeHtml = value => String(value).replace(/[&<>"']/g, ch=>({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[ch]));
const statusText={archived:'Avslutat',active:'Pågår',upcoming:'Kommande'};
document.title = cup.title + ' | Holdet';
document.getElementById('cup-title').textContent=cup.title;
for (const item of cups) {
  const link=document.createElement('a');
  link.href='?cup='+encodeURIComponent(item.slug);
  link.className='cup-option';
  link.dataset.status=item.status;
  link.textContent=item.title;
  if (item.slug===cup.slug) link.setAttribute('aria-current','page');
  const status=document.createElement('small');
  status.textContent=statusText[item.status];
  link.append(status);
  document.getElementById('cup-picker').append(link);
}
document.getElementById('upcoming').hidden=cup.status!=='upcoming';
const countryLabel = player => player.countryCode ? ' (' + player.countryCode + ')' : '';
const playerLabel = player => player.name + countryLabel(player);
function playerName(player, showAvailability = false) {
  const name = document.createDocumentFragment();
  if (showAvailability && player.isOut === true) {
    const out = document.createElement('s');
    out.textContent = player.name;
    out.title = 'Markerad som ute av Holdet';
    name.append(out);
  } else {
    name.append(player.name);
  }
  if (player.countryCode) {
    const code = document.createElement('span');
    code.className = 'country-code';
    code.textContent = countryLabel(player);
    name.append(code);
  }
  if (player.scheduledMatches > 1) {
    const badge = document.createElement('small');
    badge.className = 'match-count';
    badge.textContent = ' ' + player.scheduledMatches + ' matcher';
    badge.title = 'Antal schemalagda landskamper i omgången. Värdeförändringen gäller hela omgången.';
    name.append(badge);
  }
  return name;
}
const fmt=n=>Number.isFinite(n)?n.toLocaleString('sv-SE'):'–';
const signed=n=>Number.isFinite(n)?(n>0?'+':'')+fmt(n):'–';
const el=id=>document.getElementById(id);

let latestData = null, manualRound = false, autoRound = null;
function updateRoundClock() {
 if (!latestData) return;
 const state = roundState(cup, latestData);
 const banner = el('transfer-window');
 banner.hidden = completedChampionship(cup, latestData) || !state.transfer;
 banner.textContent = state.transfer ? 'Transferfönstret är öppet inför omgång '+state.transfer.round+' fram till '+restartDate.format(state.transfer.deadline)+' kl. '+restartTime.format(state.transfer.deadline)+' (svensk tid).' : '';
 const input = el('round');
 if (!manualRound && input.value !== String(state.current) && [...input.options].some(o=>o.value===String(state.current))) {
   input.value = String(state.current);
   input.dispatchEvent(new Event('change'));
 }
 autoRound = state.current;
}

let main = document.querySelector('main');
const template = main.cloneNode(true);
function renderChampionship(root, teams, d) {
 if (!completedChampionship(cup,d)) return;
 const el = id => root.querySelector('#' + id);
 const add = (parent, tag, value, cls) => {
   const node = document.createElement(tag);
   node.textContent = value;
   if (cls) node.className = cls;
   parent.append(node);
   return node;
 };
 const linkTeam = (parent, team, cls) => {
   const link = add(parent, 'a', team.name, cls);
   link.href = teamUrl(team.id);
   link.target = '_blank';
   link.rel = 'noopener noreferrer';
   return link;
 };
 const finalValue = t => t.history.find(h=>h.round===cup.expectedRounds).assets.value;
 const ranked = [...teams].sort((a,b)=>finalValue(b)-finalValue(a));
 const rankOf = t => 1 + ranked.filter(other=>finalValue(other)>finalValue(t)).length;
 const leaders = ranked.filter(t=>rankOf(t)===1);
 const joinNames = ts => ts.map(t=>t.name).join(' & ');
 const margin = ranked.length>1 ? finalValue(ranked[0])-finalValue(ranked[1]) : null;
 el('final-intro').textContent = leaders.length === 1
   ? 'Grattis ' + leaders[0].name + '!' + (margin===null?'':' Vann med ' + fmt(margin) + ' före tvåan.')
   : 'Grattis ' + joinNames(leaders) + ' till en delad seger!';

 const podium = el('podium');
 const medals = ['🥇','🥈','🥉'];
 podium.dataset.count=String(Math.min(3,ranked.length));
 for (const team of ranked.slice(0,3)) {
   const place = rankOf(team);
   const item = add(podium,'li','','podium-place');
   item.dataset.rank=String(place);
   const medal = add(item,'span',medals[place-1],'podium-medal');
   medal.setAttribute('aria-hidden','true');
   linkTeam(item,team,'podium-name');
   add(item,'span',fmt(finalValue(team)),'podium-value');
   const first = team.history.find(h=>h.round===1);
   if (Number.isFinite(first.assets.change)) {
     const initial = first.assets.value-first.assets.change;
     const growth = finalValue(team)-initial;
     const node = add(item,'span',signed(growth),'podium-growth '+(growth>=0?'up':'down'));
     node.title = 'Total värdeförändring under mästerskapet';
   }
   const base = add(item,'span',String(place),'podium-base');
   base.setAttribute('aria-label','Placering '+place);
 }
 for (const team of ranked.slice(3)) {
   const row=add(el('other-places'),'p','','fourth-place');
   row.append(document.createTextNode(rankOf(team)+': '));
   linkTeam(row,team);
   add(row,'strong',fmt(finalValue(team)));
 }

 const panel = el('final-awards');
 const card = (title, headline, metric, detail, color='') => {
   const box = add(panel,'div','','insight');
   add(box,'small',title);
   add(box,'strong',headline);
   add(box,'div',metric,'metric '+color);
   add(box,'p',detail);
 };
 const rounds = expectedRounds(cup);
 const history = (team,r) => team.history.find(h=>h.round===r);
 const roundRows = rounds.map(round=>teams.map(team=>({team,h:history(team,round),round})));
 const allRows = roundRows.flat();
 if (allRows.every(({h})=>Number.isFinite(h.assets.change))) {
   const roundWins = new Map(teams.map(t=>[t.id,0]));
   const winners = roundRows.map(rows=>{
     const best=Math.max(...rows.map(({h})=>h.assets.change));
     return rows.filter(({h})=>h.assets.change===best);
   });
   for (const rows of winners) for (const {team} of rows) roundWins.set(team.id,roundWins.get(team.id)+1);
   const most = Math.max(...roundWins.values());
   const topTeams = teams.filter(t=>roundWins.get(t.id)===most);
   const otherWins = winners.flat().filter(({team})=>!topTeams.some(t=>t.id===team.id));
   const other = otherWins.length && otherWins.length<=3
     ? ' Övriga omgångsvinnare: '+otherWins.map(({team,round})=>team.name+' (omgång '+round+')').join(', ')+'.' : '';
   card('🏆 Flest omgångssegrar',joinNames(topTeams),most+' av '+rounds.length,
     'Störst total värdeökning i flest omgångar (inklusive delade segrar).'+other);
 }
 if (allRows.every(({h})=>Number.isFinite(h.assets.captainBonus))) {
   const bonus = teams.map(team=>({team,total:rounds.reduce((sum,r)=>sum+history(team,r).assets.captainBonus,0)}));
   const best=Math.max(...bonus.map(x=>x.total));
   const top=bonus.filter(x=>x.total===best);
   let detail='Högst sammanlagd kaptensbonus över alla '+rounds.length+' omgångar.';
   if (top.length===1) {
     const picks=rounds.map(r=>history(top[0].team,r).players?.filter(p=>p.captain));
     if (picks.every(ps=>ps?.length===1 && ps[0].id===picks[0][0].id))
       detail=playerLabel(picks[0][0])+' var kapten i samtliga '+rounds.length+' omgångar.';
   }
   card('🎯 Kaptensexperten',joinNames(top.map(x=>x.team)),signed(best),detail,best>0?'up':best<0?'down':'');
 }
 // A unique pick is exclusive to one tracked team in the same round.
 if (allRows.every(({h})=>h.players?.length && h.players.every(p=>p.id!=null && Number.isFinite(p.change)))) {
   const unique=[];
   for (const rows of roundRows) {
     const ownership=new Map();
     for (const row of rows) for (const player of row.h.players) {
       if (!ownership.has(player.id)) ownership.set(player.id,[]);
       ownership.get(player.id).push({player,team:row.team,round:row.round});
     }
     for (const owners of ownership.values()) if (owners.length===1 && owners[0].player.change>0) unique.push(owners[0]);
   }
   if (unique.length) {
     const best=Math.max(...unique.map(x=>x.player.change));
     const top=unique.filter(x=>x.player.change===best);
     card('💎 Mästerskapets genidrag',top.map(x=>playerLabel(x.player)+' · '+x.team.name).join(' / '),
       signed(best),top.map(x=>'Omgång '+x.round).join(', ')+'. Störst ökning för en spelare som bara ett lag ägde i omgången, exklusive kaptensbonus.','up');
   }
 }
 const duels=ranked.slice(1).map((team,i)=>({ahead:ranked[i],team,gap:finalValue(ranked[i])-finalValue(team)}));
 if (duels.length) {
   const closest=Math.min(...duels.map(x=>x.gap));
   const tight=duels.filter(x=>x.gap===closest);
   card('⚡ Tätaste slutduellen',tight.map(x=>x.ahead.name+' & '+x.team.name).join(' / '),fmt(closest),
     'Minsta avstånd mellan två lag i slutställningen.');
 }
 el('closing').hidden=false;
}

function render(root, d) {
 const el = id => root.querySelector('#' + id);
 const activeRound = roundState(cup,d).current;
 const teams=d.teams.map(t=>({...t,history:t.history.filter(h=>h.round<=activeRound).sort((a,b)=>a.round-b.round)}))
   .map(t=>({...t,last:t.history.at(-1),name:names[t.id]||String(t.id)}))
   .sort((a,b)=>(b.last?.assets.value??-Infinity)-(a.last?.assets.value??-Infinity));
 el('data-view').hidden=false;
 renderChampionship(root,teams,d);
 const leader=teams[0]?.last?.assets.value;
 for (const t of teams) {
   const row=document.createElement('div');row.className='team';
   const position=document.createElement('strong');
   position.textContent=t.last?String(1+teams.filter(q=>q.last?.assets.value>t.last.assets.value).length):'–';
   const title=document.createElement('div');
   const link=document.createElement('a');
   link.href=teamUrl(t.id);link.target='_blank';link.rel='noopener noreferrer';link.textContent=t.name;
   const teamName=document.createElement('span');teamName.className='sub';teamName.textContent=teamNames[t.id]??'';
   const note=document.createElement('span');note.className='sub';
   note.textContent=t.last?'Omgång '+t.last.round+', '+(leader===t.last.assets.value?'Ledare':fmt(leader-t.last.assets.value)+' efter'):'Inväntar statistik';
   title.append(link,teamName,note);
   const value=document.createElement('div');value.className='value';value.textContent=fmt(t.last?.assets.value);
   const change=document.createElement('span');change.className='sub '+(t.last?.assets.change>=0?'up':'down');change.textContent=signed(t.last?.assets.change);
   if(t.last)value.append(change);
   row.append(position,title,value);el('ranking').append(row);
 }
 const rounds=[...new Set(teams.flatMap(t=>t.history.map(h=>h.round)))].sort((a,b)=>a-b);
 const chartHistory=t=>{const first=t.history[0];return first?.round===1&&Number.isFinite(first.assets.change)?[{round:0,assets:{value:first.assets.value-first.assets.change}},...t.history]:t.history;};const chartRounds=[...new Set(teams.flatMap(t=>chartHistory(t).map(h=>h.round)))].sort((a,b)=>a-b);
 el('chart-section').hidden=chartRounds.length===0;
 if(chartRounds.length){
 const vals=teams.flatMap(t=>chartHistory(t).map(h=>h.assets.value));const min=Math.min(...vals),max=Math.max(...vals);const x=r=>58+ ((r-chartRounds[0])/Math.max(1,chartRounds.at(-1)-chartRounds[0]))*510;const y=v=>205-(v-min)/Math.max(1,max-min)*170;
 let svg='<svg viewBox="0 0 600 245" role="img" aria-label="Lagvärde per omgång">';
 for(let i=0;i<=4;i++){const v=min+(max-min)*i/4;svg+='<path d="M58 '+y(v)+' H568" stroke="#35465a"/><text x="0" y="'+(y(v)+4)+'" fill="#aabbd0" font-size="12">'+(v/1e6).toFixed(2)+'m</text>';}
 for(const r of chartRounds)svg+='<text x="'+x(r)+'" y="230" text-anchor="middle" fill="#aabbd0" font-size="12">'+r+'</text>';
 teams.forEach((t,i)=>{svg+='<polyline fill="none" stroke="'+colorFor(i)+'" stroke-width="3" points="'+chartHistory(t).map(h=>x(h.round)+','+y(h.assets.value)).join(' ')+'"/>';for(const h of chartHistory(t))svg+='<circle cx="'+x(h.round)+'" cy="'+y(h.assets.value)+'" r="4" fill="'+colorFor(i)+'"/>';const l=document.createElement('span');l.style.color=colorFor(i);l.textContent=t.name;el('legend').append(l);});el('chart').innerHTML=svg+'</svg>';
 }
 const select=el('round');
 const current = activeRound;
 for(const r of [...new Set([...expectedRounds(cup),...rounds.filter(r=>r>0),current,...(d.matches ?? []).map(m=>m.round).filter(Number.isInteger)])].sort((a,b)=>b-a)){const o=document.createElement('option');o.value=r;o.textContent='Omgång '+r;select.append(o);}
 function connectButtons(input, group) {
   for (const option of input.options) {
     const button = document.createElement('button');
     button.type = 'button';
     button.value = option.value;
     button.textContent = option.textContent;
     button.addEventListener('click', () => {
       input.value = button.value;
       const event = new Event('change'); event.manualRound = input.id === 'round'; input.dispatchEvent(event);
     });
     group.append(button);
   }
   function sync() {
     for (const button of group.children) button.setAttribute('aria-pressed', String(button.value === input.value));
   }
   input.addEventListener('change', sync);
   sync();
 }
 select.value = String(current);
 connectButtons(select, el('round-buttons'));
 select.addEventListener('change', e => { if (e.isTrusted || e.manualRound) manualRound = true; });
 const matchTime = new Intl.DateTimeFormat('sv-SE', {day:'numeric', month:'short',hour:'2-digit', minute:'2-digit',timeZone:'Europe/Stockholm'});
 function showFixtures() {
   const list = el('fixtures');
   list.replaceChildren();
   const matches = (d.matches ?? []).filter(m => m.round === Number(select.value)).sort((a,b)=>a.start.localeCompare(b.start));
   el('match-count').textContent = matches.length ? '(' + matches.filter(m=>m.score).length + ' av ' + matches.length + ' slutresultat)' : '';
   if (!matches.length) list.textContent = 'Matchuppgifter saknas för omgången.';
   for (const match of matches) {
     const row = document.createElement('li');
     const time = document.createElement('time');
     time.dateTime = match.start;
     time.textContent = matchTime.format(new Date(match.start));
     const name = document.createElement('strong');
     name.textContent = match.label;
     if (match.id != null) {
       const link = document.createElement('a');
       link.href = matchUrl(match.id);
       link.target = '_blank';
       link.rel = 'noopener noreferrer';
       link.className = 'match-link';
       link.title = 'Öppna matchen på Holdet i ny flik';
       link.setAttribute('aria-label', match.label + ' på Holdet (ny flik)');
       link.innerHTML = '<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 5h6v6M19 5l-9 9"/><path d="M19 13v6H5V5h6"/></svg>';
       name.append(link);
     }
     const status = document.createElement('span');
     status.textContent = match.score ?? (Date.now() < Date.parse(match.start) ? 'Kommande' : 'Inväntar slutresultat');
     if (match.score && match.valuesConfirmed === true) {
       const check = document.createElement('span');
       check.textContent = '✓ ';
       check.style.color = '#80e1ad';
       check.setAttribute('aria-label','Värdeförändringar verifierade');
       status.prepend(check);
     }
     row.append(time, name, status);
     if (match.score && match.valuesConfirmed !== true) {
       const note = document.createElement('small');
       note.textContent = 'Inväntar värdeförändringar från Holdet.';
       row.append(note);
     }
     list.append(row);
   }
 }
 function labelRound() {
   showFixtures();
   const selected = Number(select.value);
   const future = selected > roundState(cup,d).current;
   for (const id of ['analysis','roundstats','player-stats','highlights']) {
     const section = el(id).closest('section');
     section.hidden = future;
     section.style.display = future ? 'none' : '';
   }
   if (future) el('fixtures').closest('details').open = true;
   for (const label of root.querySelectorAll('.selected-round')) label.textContent = 'Omgång ' + select.value;
 }
 select.addEventListener('change', labelRound);
 labelRound();
 const entries=r=>teams.map(t=>({id:t.id,name:t.name,h:t.history.find(h=>h.round===r),previous:t.history.filter(h=>h.round<r).at(-1)})).filter(t=>t.h);
 const table=(headers,rows)=>'<table><thead><tr>'+headers.map(h=>'<th>'+escapeHtml(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((v,i)=>'<td data-label="'+escapeHtml(headers[i])+'">'+escapeHtml(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 function showRound(){const rows=entries(Number(select.value)).sort((a,b)=>(b.h.assets.change??-Infinity)-(a.h.assets.change??-Infinity));el('roundstats').innerHTML=table(['Lag','Förändring','Spelarvärde Δ','Kaptenbonus','Ränta','Byteseffekt','Lagvärde','Byten totalt'],rows.map(({name,h})=>[name,signed(h.assets.change),signed(h.assets.playerChange),signed(h.assets.captainBonus),signed(h.assets.interest),signed(h.assets.transfer),fmt(h.assets.value),fmt(h.totalSubstitutionsUsed)]));}
 select.addEventListener('change',showRound);showRound();
 el('allrounds').innerHTML=table(['Omgång',...teams.map(t=>t.name),'Omgångsvinnare'],rounds.map(r=>{const es=entries(r);const ranked=[...es].sort((a,b)=>b.h.assets.value-a.h.assets.value);const best=es.length===teams.length&&es.every(t=>Number.isFinite(t.h.assets.change))?es.filter(t=>t.h.assets.change===Math.max(...es.map(t=>t.h.assets.change))).map(t=>t.name).join(', '):'–';return [r,...teams.map(t=>{const e=ranked.find(x=>x.id===t.id);return e?signed(e.h.assets.change)+' (#'+(1+ranked.filter(x=>x.h.assets.value>e.h.assets.value).length)+')':'–';}),best];}));
 function showAnalysis() {
   const round = Number(select.value);
   const rows = entries(round);
   const panel = el('analysis');
   panel.replaceChildren();
   if (!rows.length || rows.length !== teams.length || !rows.every(({h}) =>
       Number.isFinite(h.assets.change) && Number.isFinite(h.assets.value))) {
     panel.textContent = 'Lagen har ännu inte jämförbar statistik för vald omgång.';
     return;
   }

   function card(title, headline, metric, detail, color = '') {
     const box = document.createElement('div');
     box.className = 'insight';
     for (const [tag, value, cls] of [
       ['small', title], ['strong', headline], ['div', metric, 'metric ' + color], ['p', detail]
     ]) {
       if (!value) continue;
       const node = document.createElement(tag);
       node.append(value);
       if (cls) node.className = cls;
       box.append(node);
     }
     panel.append(box);
   }
   function winnersBy(score) {
     const best = Math.max(...rows.map(score));
     return rows.filter(row => score(row) === best);
   }
   const namesOf = list => list.map(row => row.name).join(', ');
   const winners = winnersBy(({h}) => h.assets.change);
   const best = winners[0].h.assets.change;
   const roundMatches = (d.matches ?? []).filter(m => m.round === round);
   const roundComplete = roundMatches.length > 0 && roundMatches.every(m => m.score && m.valuesConfirmed === true);
   card(roundComplete ? '🏆 Omgångens vinnare' : '🏆 Omgångens vinnare hittills', namesOf(winners),
     signed(best), 'Total förändring under omgången', best >= 0 ? 'up' : 'down');
   const leaders = winnersBy(({h}) => h.assets.value);
   const top = leaders[0].h.assets.value;
   const second = [...rows].sort((a,b) => b.h.assets.value - a.h.assets.value)[1];


   const chase = 'Jakten på ledaren';
   if (rows.length<2) {
     card(chase, 'Jämförelse saknas', '', 'Minst två lag krävs för en jämförelse.');
   } else if (round === 1) {
     card(chase, 'Första omgången', '', 'Från omgång 2 visas vilket lag som minskat avståndet till ledningen mest.');
   } else if (rows.every(({previous}) => previous?.round === round - 1 && Number.isFinite(previous.assets.value))) {
     const previousTop = Math.max(...rows.map(({previous}) => previous.assets.value));
     const gain = ({h,previous}) => (previousTop - previous.assets.value) - (top - h.assets.value);
     const chasers = winnersBy(gain);
     const improvement = gain(chasers[0]);
     if (improvement > 0) {
       const gaps = chasers.map(({name,h,previous}) => name + ': ' +
         fmt(previousTop - previous.assets.value) + ' → ' + fmt(top - h.assets.value));
       card(chase, namesOf(chasers), signed(improvement), 'Mest inhämtat sedan förra omgången. Avstånd till ledningen: ' + gaps.join(', ') + '.', 'up');
     } else {
       const previousValues = rows.map(({previous}) => previous.assets.value).sort((a,b) => b-a);
       const oldLead = previousTop - previousValues[1];
       const newLead = top - second.h.assets.value;
       const increase = newLead - oldLead;
       const headline = increase > 0 ? namesOf(leaders) + ' drog ifrån'
         : newLead === 0 ? 'Fortsatt delad ledning' : 'Oförändrat försprång';
       card(chase, headline, signed(increase),
         'Försprång till tvåan: ' + fmt(oldLead) + ' → ' + fmt(newLead) + '. Ingen tog in på ledaren.',
         increase > 0 ? 'up' : '');
     }
   } else card(chase, 'Jämförelse saknas', '', 'Alla lag behöver ett lagvärde från föregående omgång.');
   const captainTitle = '🎯 Omgångens kaptensval';
   if (rows.every(({h}) => Number.isFinite(h.assets.captainBonus) && h.players?.filter(p => p.captain).length === 1)) {
     const captainWinners = winnersBy(({h}) => h.assets.captainBonus);
     const bonus = captainWinners[0].h.assets.captainBonus;
     const rankedBonuses = rows.map(({h}) => h.assets.captainBonus).sort((a,b) => b-a);
     const captainNames = [...new Set(captainWinners.map(({h}) => h.players.find(p => p.captain).name))].filter(Boolean);
     const detail = (captainNames.length ? 'Kaptensbonus från ' + captainNames.join(', ') + '. ' : '') +
       (captainWinners.length > 1 ? 'Delat bästa kaptensval.' : rankedBonuses.length > 1 ? fmt(bonus - rankedBonuses[1]) + ' mer än näst bästa kaptensval.' : '');
     card(captainTitle, namesOf(captainWinners), signed(bonus), detail, bonus > 0 ? 'up' : bonus < 0 ? 'down' : '');
   } else {
     card(captainTitle, 'Inväntar kaptensdata för alla lag', '', '');
   }
   const luckyTitle = 'Omgångens genidrag';
   if (!rows.every(({h}) => h.players?.length && h.players.every(p => Number.isFinite(p.change)))) {
     card(luckyTitle, 'Inväntar spelardata för alla lag', '', '');
     return;
   }
   const ownership = new Map();
   for (const {name,h} of rows) {
     for (const player of h.players) {
       if (!ownership.has(player.id)) ownership.set(player.id, {player, owners: new Set()});
       ownership.get(player.id).owners.add(name);
     }
   }
   const unique = [...ownership.values()].filter(x => x.owners.size === 1 && x.player.change > 0);
   if (!unique.length) {
     card(luckyTitle, 'Ingen unik spelare ökade i värde', '', '');
     return;
   }
   const gain = Math.max(...unique.map(x => x.player.change));
   const picks = unique.filter(x => x.player.change === gain);
   const title = document.createDocumentFragment();
   for (const [index, {player,owners}] of picks.entries()) {
     if (index) title.append(document.createElement('br'));
     title.append(playerName(player), ', ' + [...owners][0]);
   }
   card(luckyTitle, title, signed(gain), picks.length === 1
     ? 'Störst värdeökning bland spelare som bara ett av lagen ägde.'
     : 'Delad förstaplats bland unika spelare. Värdeökningen gäller per spelare.', 'up');
 }
 select.addEventListener('change',showAnalysis);showAnalysis();
 const teamSelect = el('player-team');
 for (const team of teams) teamSelect.add(new Option(team.name, String(team.id)));
 connectButtons(teamSelect, el('team-buttons'));
 function showPlayers() {
   const team = teams.find(t => String(t.id) === teamSelect.value);
   const round = Number(select.value);
   const players = team?.history.find(h => h.round === round)?.players;
   const panel = el('player-stats');

   panel.replaceChildren();
   if (!players?.length) {
     panel.textContent = 'Holdet har ännu ingen spelarstatistik för laget i den här omgången.';
     return;
   }
   const grid = document.createElement('table');
   const headers = ['Spelare', 'Värdeförändring', 'Spelarvärde'];
   const heading = grid.createTHead().insertRow();
   for (const label of headers) {
     const cell = document.createElement('th');
     cell.scope = 'col';
     cell.textContent = label;
     heading.append(cell);
   }
   const body = grid.createTBody();
   for (const player of [...players].sort((a,b) => b.change - a.change)) {
     const row = body.insertRow();
     const values = [playerName(player, round === rounds.at(-1)), signed(player.change), fmt(player.value)];
     values.forEach((value,i) => {
       const cell = row.insertCell();
       cell.dataset.label = headers[i];
       cell.append(value);
       if (i === 0 && player.captain) cell.append(' (kapten)');
     });
   }
   panel.append(grid);
 }
 select.addEventListener('change', showPlayers);
 teamSelect.addEventListener('change', showPlayers);
 showPlayers();

 function showHighlights(){
   const round=Number(select.value), panel=el('highlights');panel.replaceChildren();
   const lists=teams.map(t=>({team:t,players:t.history.find(h=>h.round===round)?.players}));
   const complete=lists.every(x=>x.players?.length);
   const ownership = new Map();
   if (complete) {
     for (const {team, players} of lists) {
       for (const player of players) {
         if (!ownership.has(player.id)) ownership.set(player.id, {player, teams:new Set()});
         ownership.get(player.id).teams.add(team.name);
       }
     }
   }
   const add=(parent,tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value;if(cls)n.className=cls;parent.append(n);return n;};
   for(const {team,players} of lists){
     const card=add(panel,'div','','insight');add(card,'h3',team.name);add(card,'small',teamNames[team.id]);
     if(!players?.length){add(card,'p','Spelardata saknas');continue;}
     const sorted=[...players].sort((a,b)=>b.change-a.change);
     add(card,'h4','Topp tre (inklusive delade placeringar)');
     const changed = sorted.filter(player => player.change !== 0);
     function playerResult(player, prefix = '') {
       const row = add(card, 'p', '', 'player-result');
       add(row, 'span', prefix).append(playerName(player), player.captain ? ' (C)' : '');
       add(row, 'b', signed(player.change), player.change > 0 ? 'up' : 'down');
     }
     for (const player of changed) {
       const rank = changed.findIndex(p => p.change === player.change) + 1;
       if (rank > 3) break;
       playerResult(player, rank + '. ');
     }
     if (!changed.length) add(card, 'p', 'Ingen spelare har ändrat värde i omgången.', 'round-note');
     else if (changed.length < 3 && changed.length < players.length) {
       add(card, 'p', 'Övriga spelare har ännu ingen registrerad värdeförändring.', 'round-note');
     }
     const previous=team.history.find(h=>h.round===round-1)?.players;
     add(card,'h4','Förändringar i laguppställningen');
     if(previous?.length){
       const incoming=players.filter(p=>!previous.some(q=>q.id===p.id));
       const outgoing=previous.filter(p=>!players.some(q=>q.id===p.id));
       add(card,'p','In: '+(incoming.map(playerLabel).join(', ')||'Inga'));
       add(card,'p','Ut: '+(outgoing.map(playerLabel).join(', ')||'Inga'));
     }else add(card,'p',round===1?'Första omgången':'Föregående laguppställning saknas');
     add(card,'h4','Största tapp');
     const worst=sorted.at(-1).change;
     if(worst<0)for(const p of sorted.filter(p=>p.change===worst))playerResult(p);
     else add(card,'p','Inget negativt värdetapp');
     if(complete){
       add(card,'h4','Unika spelare');
       add(card,'p',players.filter(p=>ownership.get(p.id).teams.size===1).map(playerLabel).join(', ')||'Inga');
     }
   }
   const shared=el('shared-players');shared.replaceChildren();
   if(!complete){shared.textContent='Gemensamma och unika spelare kräver statistik för alla lag.';return;}
   const common = [...ownership.values()].filter(player => player.teams.size > 1)
     .sort((a,b) => b.teams.size - a.teams.size);
   add(shared,'h3','Gemensamma spelare');
   const teamList = new Intl.ListFormat('sv', {type:'conjunction'});
   for (const {player, teams: owners} of common) {
     const row = add(shared,'p','');
     add(row,'strong',player.name);
     row.append(countryLabel(player), ', ' + teamList.format(owners));
   }
   if (!common.length) add(shared,'p','Inga gemensamma spelare');
 }
 select.addEventListener('change',showHighlights);showHighlights();
}
let shownAt = 0;
let loading = false;
let failed = false;
const restartDate = new Intl.DateTimeFormat('sv-SE', {
 weekday:'long', day:'numeric', month:'long', timeZone:'Europe/Stockholm'
});
const restartTime = new Intl.DateTimeFormat('sv-SE', {
 hour:'2-digit', minute:'2-digit', timeZone:'Europe/Stockholm'
});
function updateStatus() {
 const warning = el('freshness');
 warning.textContent = failed
   ? (shownAt ? 'Kunde inte kontrollera om ny statistik finns. Visar senast hämtade uppgifter.' : (cup.status==='archived'?'Statistiken kunde inte hämtas. Ladda om sidan för ett nytt försök.':'Statistiken kunde inte hämtas. Ett nytt försök görs automatiskt.'))
   : '';
 warning.hidden = !warning.textContent;
 el('status').textContent = shownAt ? (cup.status==='archived'?'Arkiverad slutdata, senaste hämtning: ':'Senaste hämtning: ') +
   new Date(shownAt).toLocaleString('sv-SE', {timeZone:'Europe/Stockholm'}) : 'Inväntar statistik.';
}
async function refresh() {
 if (loading || (cup.status==='active' && document.hidden)) return;
 loading = true;
 try {
   const response = await fetch('./'+cupDataPath(cup), {cache:'no-store', signal:AbortSignal.timeout(20000)});
   if (!response.ok) throw Error('HTTP ' + response.status);
   const data = validateSnapshot(cup,await response.json());
   const timestamp = Date.parse(data.updatedAt);
   if (!Number.isFinite(timestamp) || timestamp < shownAt) throw Error('Ogiltig tidsstämpel');
   if (timestamp > shownAt) {
     const next = template.cloneNode(true);
     render(next, data);
     for (const id of ['round','player-team']) {
       const value = el(id).value;
       const input = next.querySelector('#' + id);
       if ((id !== 'round' || manualRound) && value && Array.from(input.options).some(option => option.value === value)) {
         input.value = value;
         input.dispatchEvent(new Event('change'));
       }
     }
     const details = next.querySelectorAll('details');
     main.querySelectorAll('details').forEach((item, index) => { details[index].open = item.open; });
     main.replaceWith(next);
     main = next;
     shownAt = timestamp;
     latestData = data;
   }
   failed = false;
 } catch {
   failed = true;
 } finally {
   loading = false;
   updateStatus();
   updateRoundClock();
 }
}
if (cup.status==='active') {
 document.addEventListener('visibilitychange', refresh);
 setInterval(refresh, 5 * 60 * 1000);
 setInterval(() => { updateStatus(); updateRoundClock(); }, 60 * 1000);
 refresh();
} else if (cup.status==='archived') {
 refresh();
}
