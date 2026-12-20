// One entry per fantasy competition. Archived competitions are never fetched.
export const cups = [
  {
    slug: 'em2026-dam',
    title: 'EM Damer 2026',
    status: 'archived',
    gameId: 634,
    scheduleId: 634,
    holdetBase: 'https://www.holdet.dk/da/fantasy/womens-euro-handball-2026/handball',
    expectedRounds: 8,
    expectedMatches: 64,
    teams: [
      { id: 7340645, name: 'Snowdropperz', teamName: 'Snowdropperz' },
      { id: 7340648, name: 'HagusBagus', teamName: 'Rutinerede Stenhuggere' },
      { id: 7341080, name: 'PeZa', teamName: 'Team PeZ' },
      { id: 7341534, name: 'Tova', teamName: 'Triumfsikre Bladsmørere' }
    ],
  },
  {
    slug: 'vm2027-herr',
    title: 'VM Herrar 2027',
    status: 'upcoming',
    gameId: null,
    scheduleId: null,
    holdetBase: null,
    expectedRounds: null,
    expectedMatches: null,
    teams: [],
  },
];

export const getCup = slug => cups.find(c => c.slug === slug);
export const defaultCup = () =>
  cups.find(c => c.status === 'active') ??
  [...cups].reverse().find(c => c.status === 'archived') ??
  cups[0];
export const cupDataPath = cup => 'cups/' + cup.slug + '/history.json';

export function validateCup(cup) {
  if (!cup || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cup.slug) ||
      !cup.title || !['active','archived','upcoming'].includes(cup.status) ||
      !Array.isArray(cup.teams)) throw Error('Ogiltig mästerskapskonfiguration');
  if (cup.status === 'upcoming') return;
  if (![cup.gameId,cup.scheduleId].every(id => Number.isSafeInteger(id) && id > 0) ||
      !Number.isSafeInteger(cup.expectedRounds) || cup.expectedRounds < 1 ||
      !Number.isSafeInteger(cup.expectedMatches) || cup.expectedMatches < 1 ||
      !/^https:\/\/www\.holdet\.dk\/da\/fantasy\/[a-z0-9-]+\/handball$/.test(cup.holdetBase) ||
      !cup.teams.length || new Set(cup.teams.map(t=>t.id)).size !== cup.teams.length ||
      new Set(cup.teams.map(t=>t.name)).size !== cup.teams.length ||
      !cup.teams.every(t=>Number.isSafeInteger(t.id) && t.id>0 && t.name && t.teamName)) {
    throw Error('Ofullständig konfiguration för ' + cup.slug);
  }
}
