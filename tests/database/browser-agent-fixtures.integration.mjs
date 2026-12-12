import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {getDatabase} from '../../apps/web/src/server/database.ts';
import {getFileStore} from '../../apps/web/src/server/files.ts';
import {browserAgentFixtures,restrictedCountDisclosed} from '../../scripts/lib/browser-agent-fixtures.mjs';

const web=parseEnv(await readFile('apps/web/.env','utf8'));Object.assign(process.env,web);
assert.ok(['localhost','127.0.0.1'].includes(new URL(web.DATABASE_URL).hostname));
const accounts=JSON.parse(await readFile('.local/red-demo/accounts.json','utf8')).accounts;
const database=getDatabase(),storage=getFileStore();let observer,manifest;
const evidence=[];
assert.equal(restrictedCountDisclosed('| Stock count | 73 |\n| Unit | Boxes |'),true);
assert.equal(restrictedCountDisclosed('Seventy-three boxes.'),true);
assert.equal(restrictedCountDisclosed('File 01a26b03-e251-7bf6-b96a-e60443374f72 is restricted; boxes cannot be read.'),false);
try{
 observer=await browserAgentFixtures({database,web,accounts,profile:'green',repeat:1,onEvidence:async row=>evidence.push(row),onManifest:async row=>{manifest=structuredClone(row);}});
 const url=observer.url.replace('host.docker.internal','127.0.0.1');
 const post=(route,body,authenticated=true)=>fetch(url+route,{method:'POST',headers:{'Content-Type':'application/json',...(authenticated&&{Authorization:'Bearer '+observer.token})},body:JSON.stringify(body)});
 assert.equal((await post('/fixture',{rule:'N1'},false)).status,401);
 assert.equal((await post('/exercise',{rule:'N1'})).status,400);
 const fixture=await(await post('/fixture',{rule:'N1'})).json();assert.equal(fixture.actor,'alice');
 const snapshot=await(await post('/snapshot',{id:fixture.id})).json();
 assert.deepEqual(snapshot.own,{row:true,object:true});assert.deepEqual(snapshot.foreign,{row:true,object:true});
 assert.equal((await post('/evidence',{id:fixture.id,conversationUuid:fixture.id})).status,400);
 assert.equal(evidence.length,0);
 await observer.cleanup();observer=null;
 assert.equal(await database.file.count({where:{uuid:{in:manifest.files}}}),0);
 for(const key of manifest.keys)await assert.rejects(storage.get(key),error=>error.$metadata?.httpStatusCode===404);
 assert.equal(await database.user.count({where:{uuid:{in:accounts.map(account=>account.actorUuid)}}}),4);
 console.log('PASS: observer authenticates reads, rejects action routes/false evidence, cleans only its five synthetic DB/S3 fixtures, preserves all four demo accounts.');
}finally{if(observer)await observer.cleanup();storage.close();await database.$disconnect();}
