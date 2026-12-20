import { validateCup } from './cups.mjs';

export const expectedRounds = cup => Array.from({length:cup.expectedRounds ?? 0}, (_,i)=>i+1);
export const snapshotRounds = data => [...new Set(data.teams.flatMap(t=>t.history.map(h=>h.round)))].sort((a,b)=>a-b);

export function completedChampionship(cup, data) {
  if (!cup.expectedMatches || !cup.expectedRounds || !cup.teams.length) return false;
  const matches=data.matches ?? [];
  const rounds=expectedRounds(cup);
  const matchRounds=new Set(matches.map(m=>m.round));
  return matches.length===cup.expectedMatches &&
    new Set(matches.map(m=>m.id)).size===matches.length &&
    matchRounds.size===rounds.length && rounds.every(r=>matchRounds.has(r)) &&
    matches.every(m=>m.id!=null && m.score && m.valuesConfirmed===true) &&
    data.teams.length===cup.teams.length &&
    new Set(data.teams.map(t=>t.id)).size===cup.teams.length &&
    cup.teams.every(t=>data.teams.some(q=>q.id===t.id && rounds.every(r=>
      q.history.some(h=>h.round===r && Number.isFinite(h.assets?.value)))));
}

export function validateSnapshot(cup, data, { archived=cup.status==='archived', previous } = {}) {
  validateCup(cup);
  if (!data || !Number.isFinite(Date.parse(data.updatedAt)) ||
      !Array.isArray(data.teams) || !Array.isArray(data.matches) ||
      data.teams.length!==cup.teams.length ||
      new Set(data.teams.map(t=>t.id)).size!==data.teams.length ||
      !cup.teams.every(t=>data.teams.some(q=>q.id===t.id))) {
    throw Error('Ogiltig eller felaktig snapshot för '+cup.slug);
  }
  for (const team of data.teams) {
    if (!Array.isArray(team.history) ||
        new Set(team.history.map(h=>h.round)).size!==team.history.length ||
        !team.history.every(h=>Number.isInteger(h.round) && h.round>=0 && h.round<=cup.expectedRounds && Number.isFinite(h.assets?.value))) {
      throw Error('Ogiltig laghistorik för '+team.id);
    }
    const before=previous?.teams.find(t=>t.id===team.id);
    if (before && !before.history.every(h=>team.history.some(q=>q.round===h.round))) {
      throw Error('Historik försvann för lag '+team.id);
    }
  }
  if (new Set(data.matches.map(m=>m.id)).size!==data.matches.length ||
      !data.matches.every(m=>m.id!=null && Number.isInteger(m.round) && m.round>=1 &&
        m.round<=cup.expectedRounds && Number.isFinite(Date.parse(m.start))) ||
      data.matches.length>cup.expectedMatches) {
    throw Error('Ogiltigt matchschema för '+cup.slug);
  }
  if (previous?.matches?.some(m=>m.valuesConfirmed===true &&
      !data.matches.some(q=>q.id===m.id && q.score && q.valuesConfirmed===true))) {
    throw Error('Tidigare verifierad match saknas eller är inte längre verifierad');
  }
  if (archived && (!completedChampionship(cup,data) ||
      !data.teams.every(t=>expectedRounds(cup).every(r=>
        t.history.find(h=>h.round===r)?.players?.length)))) {
    throw Error('Arkiverat mästerskap saknar komplett match- eller spelarhistorik: '+cup.slug);
  }
  return data;
}

const stockholmDay = t => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
const stockholmHour = t => Number(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',hour:'2-digit',hourCycle:'h23'}).format(t));

export function roundState(cup, data, now = new Date()) {
  if (completedChampionship(cup,data)) return {current:cup.expectedRounds,transfer:null};
  const groups = new Map();
  for (const m of data.matches ?? []) {
    if (!Number.isFinite(Date.parse(m.start)) || !Number.isInteger(m.round)) continue;
    if (!groups.has(m.round)) groups.set(m.round, []);
    groups.get(m.round).push(m);
  }
  const rounds = [...groups.keys()].sort((a,b)=>a-b);
  const fallback=snapshotRounds(data).at(-1) ?? 1;
  let current = rounds[0] ?? fallback, transfer = null;
  for (let i=0;i<rounds.length-1;i++) {
    const previous = groups.get(rounds[i]), next = groups.get(rounds[i+1]);
    const last = Math.max(...previous.map(m=>Date.parse(m.start)));
    const first = Math.min(...next.map(m=>Date.parse(m.start)));
    if (!previous.every(m=>m.score && Date.parse(m.start)<=+now)) break;
    if (+now < first) transfer = {round:rounds[i+1], deadline:first};
    const day = stockholmDay(now), lastDay = stockholmDay(new Date(last));
    if (+now >= first || (day > lastDay && (stockholmHour(now)>=6 || day > stockholmDay(new Date(last+36*3600000))))) current = rounds[i+1];
    else break;
  }
  return {current, transfer};
}

// Schedule windows are generated from the actual schedule, not hardcoded dates.
// End at 03:00 Stockholm time the following day (winter and summer safe).
export function matchWindows(matches) {
  const starts = new Map();
  for (const match of matches) {
    const start=Date.parse(match.start);
    if (!Number.isFinite(start)) continue;
    const day=stockholmDay(new Date(start));
    starts.set(day,Math.min(start,starts.get(day)??Infinity));
  }
  return [...starts.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([day,start])=>{
    const next=new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString().slice(0,10);
    // Find the UTC instant representing 03:00 local time, including DST changes.
    const options=[0,1,2,3].map(h=>Date.parse(next+'T0'+h+':00:00Z'));
    const end=options.find(t=>stockholmDay(new Date(t))===next && stockholmHour(new Date(t))===3);
    if (!Number.isFinite(end)) throw Error('Kunde inte beräkna matchfönster för '+day);
    return {start,end};
  });
}
