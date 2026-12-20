import { readFile } from 'node:fs/promises';
import { cups, validateCup, cupDataPath } from '../public/cups.mjs';
import { validateSnapshot } from '../public/competition.mjs';

const slugs=new Set();
for (const cup of cups) {
  validateCup(cup);
  if(slugs.has(cup.slug))throw Error('Duplicerat mästerskap: '+cup.slug);
  slugs.add(cup.slug);
  if(cup.status==='upcoming')continue;
  const path=new URL('../public/'+cupDataPath(cup),import.meta.url);
  try {
    const data=JSON.parse(await readFile(path,'utf8'));
    validateSnapshot(cup,data);
    console.log(cup.slug, data.updatedAt, data.teams.length+' lag', data.matches.length+' matcher');
  } catch(error) {
    if(cup.status==='active' && error.code==='ENOENT') {
      console.log(cup.slug+': inväntar första lyckade hämtning');
      continue;
    }
    throw error;
  }
}
