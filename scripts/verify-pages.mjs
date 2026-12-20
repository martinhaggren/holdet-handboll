import { readFile } from 'node:fs/promises';
import { cups, cupDataPath } from '../public/cups.mjs';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const base=process.env.PAGES_URL;
if (!base) throw Error('Published Pages URL missing');
const files=['index.html','cups.mjs','competition.mjs','dashboard.mjs','styles.css','handboll.png'];
for (const cup of cups) {
  if(cup.status==='upcoming')continue;
  const file=cupDataPath(cup);
  try { await readFile(new URL('../public/'+file,import.meta.url));files.push(file); }
  catch(error) {if(error.code!=='ENOENT'||cup.status==='archived')throw error;}
}
const hash=data=>createHash('sha256').update(data).digest('hex');
const pending=new Map(await Promise.all(files.map(async file=>[file,hash(await readFile(new URL('../public/'+file,import.meta.url)))])));
const deadline=Date.now()+360000;
let attempt=0;
while(pending.size && Date.now()<deadline) {
  attempt++;
  await Promise.all([...pending.entries()].map(async ([file,expected])=>{
    try {
      const url=new URL(file,base.endsWith('/')?base:base+'/');
      url.searchParams.set('verify',process.env.GITHUB_RUN_ID+'-'+attempt);
      const response=await fetch(url,{headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(Math.max(1000,Math.min(15000,deadline-Date.now())))});
      if(response.ok && hash(Buffer.from(await response.arrayBuffer()))===expected){
        console.log('Verifierad:',file);pending.delete(file);
      }
    } catch {}
  }));
  if(pending.size && Date.now()<deadline)await sleep(Math.min(10000,deadline-Date.now()));
}
if(pending.size)console.log('::warning::Pages rapporterade lyckad deploy, men följande filer kunde ännu inte verifieras: '+[...pending.keys()].join(', '));
