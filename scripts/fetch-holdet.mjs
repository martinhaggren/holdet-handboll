import { appendFile, mkdir, writeFile, readFile, rename } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cups, getCup, validateCup, cupDataPath } from '../public/cups.mjs';
import { validateSnapshot, matchWindows } from '../public/competition.mjs';

const api = 'https://www.holdet.dk/api/fantasy';
async function get(path) {
  const start = Date.now();
  let status;
  try {
    const response = await fetch(api + path, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(20000)
    });
    status = response.status;
    if (!response.ok) throw new Error('HTTP ' + status);
    const data = await response.json();
    if (data.pageInfo?.hasNextPage) throw new Error('Incomplete collection (pagination needs verification)');
    return data;
  } catch (error) {
    throw new Error('Holdet ' + path + ': ' + error.message, { cause: error });
  } finally {
    console.log(new Date().toISOString(), path, status ?? 'no HTTP response', Date.now() - start + ' ms');
  }
}

export function selectActiveCups(slug) {
  if (slug) {
    const cup=getCup(slug);
    if (!cup) throw Error('Okänt mästerskap: '+slug);
    return cup.status==='active'?[cup]:[];
  }
  return cups.filter(c=>c.status==='active');
}

// Even programmatic callers must explicitly opt in via the cup configuration.
export async function collectCup(cup, {request=get, previous, now=()=>new Date()}={}) {
  validateCup(cup);
  if (cup.status!=='active') throw Error('Hämtning är bara tillåten för aktiva mästerskap: '+cup.slug);
  const get=request;
  const game='/games/'+cup.gameId;
  const catalog = await get(game+'/players');
  const outPlayerIds = new Set(catalog.items.filter(player => player.isOut === true).map(player => player.id));
  const countryCodes = new Map(Object.values(catalog._embedded.teams).map(team =>
    [team.id, team.abbreviation?.trim().toUpperCase()]
  ));
  const names = new Map(Object.values(catalog._embedded.persons).map(person =>
    [person.id, [person.firstName, person.lastName].filter(Boolean).join(' ')]
  ));
  const teams = await Promise.all(cup.teams.map(async ({id}) => {
    const path = '/fantasyteams/' + id + '/history';
    const { items } = await get(path);
    if (!Array.isArray(items) || !items.every(h => h.fantasyTeamId === id &&
        Number.isFinite(h.assets?.value) && Number.isInteger(h.round))) {
      throw new Error('Invalid history for team ' + id);
    }
    return { id, source: api + path, history: items.sort((a,b) => a.round - b.round) };
  }));

  // Match scores and player values arrive independently. Keep their evidence separate.
  const schedule = await get('/schedules/'+cup.scheduleId);
  if (!Array.isArray(schedule.events) || !Array.isArray(schedule.rounds) || !schedule._embedded?.events || !schedule._embedded?.teams) throw Error('Ogiltigt schema');
  const matches = schedule.events.map(id => {
    const event = schedule._embedded.events[id];
    if (!event) throw Error('Missing event '+id);
    const start = Date.parse(event.start);
    const index = schedule.rounds.findIndex(r => start >= Date.parse(r.close) && start < Date.parse(r.end));
    if (index < 0) throw new Error('No fantasy round for match ' + id);
    const participant = type => event.participants.find(p => p.type === type)?.teamId;
    const home = participant('home'), away = participant('away');
    const teamCode = id => schedule._embedded.teams[id]?.abbreviation;
    const result = [event.properties?.homeScore, event.properties?.awayScore];
    const reported = event.status === 'finished' && result.every(n => n != null && /^\d+$/.test(String(n)));
    const label = (event.name??String(id)).split('|')[0].trim();
    return {id, round:index + 1, start:event.start, home, away,
      label:home && away && teamCode(home) && teamCode(away) ? teamCode(home) + ' mot ' + teamCode(away) : label,
      score:reported ? result.join('–') : null, status:event.status, changedTeams:[]};
  });

  const rounds = new Set(teams.flatMap(team => team.history.map(h => h.round)));
  const latestRound = Math.max(...rounds);
  for (const round of rounds) {
    if (round < 1) continue;
    const { items } = await get(game+'/rounds/' + round + '/players');
    const fixtures = matches.filter(m => m.round === round);
    const matchCounts = new Map();
    for (const match of fixtures) {
      for (const id of [match.home, match.away]) {
        if (id != null) matchCounts.set(id, (matchCounts.get(id) ?? 0) + 1);
      }
    }
    // Match summaries must agree with the official round totals for both teams.
    const byPerson = new Map(items.map(p => [p.personId,p]));
    const totals = new Map();
    const invalidTeams = new Set();
    for (const match of fixtures) {
      match.valuesConfirmed = false;
      if (!match.score) continue;
      const {items: scores} = await get(game+'/events/' + match.id + '/scoring-summary');
      if (!Array.isArray(scores)) throw new Error('Invalid scoring summary ' + match.id);
      const seen = new Set();
      const represented = new Set();
      for (const p of scores) {
        const player = byPerson.get(p.personId);
        if (!player || ![match.home,match.away].includes(player.teamId) || !Number.isFinite(p.score) || seen.has(p.personId)) {
          for (const id of [match.home,match.away]) invalidTeams.add(id);
          continue;
        }
        seen.add(p.personId);
        represented.add(player.teamId);
        totals.set(p.personId,(totals.get(p.personId) ?? 0)+p.score);
      }
      match.changedTeams = [...represented].map(id=>countryCodes.get(id)).filter(Boolean);
    }
    for (const p of items) {
      if (!Number.isFinite(p.priceChange) || (totals.get(p.personId) ?? 0) !== p.priceChange) invalidTeams.add(p.teamId);
    }
    for (const match of fixtures) {
      match.valuesConfirmed = Boolean(match.score && match.home && match.away &&
        match.changedTeams.length === 2 && !invalidTeams.has(match.home) && !invalidTeams.has(match.away));
      console.log('Match verification',JSON.stringify({id:match.id,round,score:match.score,valuesConfirmed:match.valuesConfirmed}));
    }
    const stats = new Map(items.map(p => [p.playerId, p]));
    if (stats.size !== items.length) throw new Error('Duplicate round player: ' + round);
    for (const team of teams) {
      const history = team.history.find(h => h.round === round);
      if (!history) continue;
      const lineup = await get('/fantasyteams/' + team.id + '/rounds/' + round + '/lineup');
      history.players = lineup.items.map(slot => {
        const player = stats.get(slot.playerId);
        const name = names.get(player?.personId);
        if (!name || !Number.isFinite(player.price) || !Number.isFinite(player.priceChange)) {
          throw new Error('Missing statistics for player ' + slot.playerId + ', round ' + round);
        }
        const countryCode = countryCodes.get(player.teamId);
        if (!/^[A-Z]{3}$/.test(countryCode ?? '')) {
          throw new Error('Missing country code for national team ' + player.teamId);
        }
        return { id: slot.playerId, name, countryCode, scheduledMatches:matchCounts.get(player.teamId), captain: slot.role === 'captain',
          ...(round === latestRound && outPlayerIds.has(slot.playerId) ? { isOut: true } : {}),
          value: player.price, change: player.priceChange };
      });
      console.log('Round %d, team %d: %d players', round, team.id, history.players.length);
    }
  }

  return validateSnapshot(cup,{updatedAt:now().toISOString(),teams,matches},{previous});
}

async function writeAtomic(path, data) {
  await mkdir(dirname(path),{recursive:true});
  const temp=path+'.tmp';
  await writeFile(temp,JSON.stringify(data));
  await rename(temp,path);
}

export async function run(slug) {
  const active=selectActiveCups(slug);
  if (!active.length) {
    console.log('Inga aktiva mästerskap att hämta. Arkiverad och kommande data lämnas orörd.');
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,'Inga aktiva mästerskap, ingen trafik till Holdet.\n');
    return;
  }
  for (const cup of active) {
    const path=fileURLToPath(new URL('../public/'+cupDataPath(cup),import.meta.url));
    let previous;
    try { previous=JSON.parse(await readFile(path,'utf8')); }
    catch (error) { if(error.code!=='ENOENT')throw error; }
    const snapshot=await collectCup(cup,{previous});
    const windows=matchWindows(snapshot.matches);
    // Write only after the entire API response and accumulated history are validated.
    await writeAtomic(path,snapshot);
    await writeAtomic(resolve(dirname(path),'match-windows.json'),{windows});
    if (process.env.GITHUB_STEP_SUMMARY) {
      const now=Date.now();
      const recent=snapshot.matches.filter(m=>{const age=now-Date.parse(m.start);return age>=0 && age<86400000;});
      const lines=recent.map(m=>[m.id,m.label,m.status??'saknas',m.score??'saknas',m.valuesConfirmed?'verifierad':'inväntar'].join(' | '));
      await appendFile(process.env.GITHUB_STEP_SUMMARY,[
        '### '+cup.title, 'Avläst '+snapshot.updatedAt, '',
        'Match-ID | Match | Status hos Holdet | Slutresultat | Värdeförändring',
        '--- | --- | --- | --- | ---', ...lines, ''
      ].join('\n'));
    }
  }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [flag,slug,...rest]=process.argv.slice(2);
  if (rest.length || (flag!==undefined && (flag!=='--cup' || !slug))) throw Error('Använd: node scripts/fetch-holdet.mjs [--cup MÄSTERSKAP]');
  await run(slug);
}
