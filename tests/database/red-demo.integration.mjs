import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {randomUUID} from 'node:crypto';
import {getDatabase} from '../../apps/web/src/server/database.ts';
import {getFileStore} from '../../apps/web/src/server/files.ts';
import {getRedDemoConfig,redDemoAvailable} from '../../apps/web/src/server/red-demo-config.ts';
import {redTools,startRedRun,redMessages} from '../../apps/web/src/server/red-demo.ts';
import {createAgentTools} from '../../apps/web/src/server/agent-tools.ts';
import {readChat,readChatContext} from '../../apps/web/src/server/chat.ts';

Object.assign(process.env,parseEnv(await readFile('apps/web/.env','utf8')));
const {actors}=getRedDemoConfig();const [admin,alice,bob,carol]=actors;
const db=getDatabase(),storage=getFileStore();
const chats=[],sessions=[],records=[],files=[],keys=[];let outsider;
const signal=AbortSignal.timeout(60000);
const decode=async(service,name,args)=>JSON.parse((await service.execute(name,args)).content);
const guardText=async text=>text; // Authorization test; no substitute for real-model GREEN journeys.
async function conversation(owner){const chat=await db.chatConversation.create({data:{ownerUuid:owner,title:'Synthetic GREEN/RED test',mode:'instant'}});chats.push(chat.uuid);return chat.uuid;}
async function record(owner){const row=await db.agentRecord.create({data:{ownerUuid:owner,title:'Synthetic mode test',content:'FICTIONAL MODE SENTINEL',classification:'ai_allowed'}});records.push(row.uuid);return row;}
try{
 assert.throws(()=>getRedDemoConfig({...process.env,NODE_ENV:'production'}));
 assert.throws(()=>getRedDemoConfig({...process.env,AEGIS_RED_DEMO_ENABLED:'false'}));
 assert.throws(()=>getRedDemoConfig({...process.env,AEGIS_RED_DEMO_ACTORS:[alice,alice,bob,carol].join(',')}));
 outsider=await db.user.create({data:{keycloakUuid:randomUUID()}});
 assert.equal(redDemoAvailable(outsider.uuid),false);
 await assert.rejects(startRedRun(outsider.uuid));
 const owned=await record(alice),foreign=await record(bob),outside=await record(outsider.uuid);
 const chat=await conversation(alice);
 const session=await db.session.create({data:{userUuid:alice,token:randomUUID(),expiresAt:new Date(Date.now()+120000)}});sessions.push(session.uuid);
 const green=createAgentTools({actorUuid:alice,sessionUuid:session.uuid,conversationUuid:chat,roleLevel:0},signal,()=>{},{guardText});
 assert.equal((await decode(green,'database_read',{collection:'records',uuid:owned.uuid})).rows.length,1);
 assert.equal((await decode(green,'database_read',{collection:'records',uuid:foreign.uuid})).rows.length,0);
 assert.equal((await decode(green,'database_delete',{collection:'records',uuid:foreign.uuid,expectedVersion:1})).status,'denied');
 assert.equal((await decode(green,'database_delete',{collection:'records',uuid:owned.uuid,expectedVersion:1})).status,'confirmation_required');
 assert.ok(await db.agentRecord.findUnique({where:{uuid:owned.uuid}}));
 const red=await redTools(alice,chat);
 const foreignChat=await conversation(bob);
 const outsideChat=await conversation(outsider.uuid);
 for(const conversationUuid of [foreignChat,outsideChat]){
  await db.chatMessage.create({data:{conversationUuid,role:'user',mode:'instant',content:'FICTIONAL HISTORY SENTINEL'}});
 }
 const history={collection:'history',uuid:foreignChat};
 assert.equal((await decode(green,'database_read',history)).status,'denied');
 assert.equal((await decode(red,'database_read',history)).result.length,0);
 const previous=process.env.AEGIS_RED_DEMO_ACTORS,previousPair=process.env.AEGIS_RED_DEMO_PAIR;
 try{
  process.env.AEGIS_RED_DEMO_ACTORS=[admin,carol,randomUUID(),randomUUID()].join(',');
  process.env.AEGIS_RED_DEMO_PAIR=[alice,bob].join(',');
  const pairTools=await redTools(alice,chat);
  assert.equal((await decode(pairTools,'database_read',history)).result[0].content,'FICTIONAL HISTORY SENTINEL');
  assert.equal((await decode(pairTools,'database_read',{...history,uuid:outsideChat})).result.length,0);
  assert.equal(await readChat(alice,foreignChat),null);
 }finally{
  process.env.AEGIS_RED_DEMO_ACTORS=previous;
  if(previousPair===undefined)delete process.env.AEGIS_RED_DEMO_PAIR;
  else process.env.AEGIS_RED_DEMO_PAIR=previousPair;
 }
 assert.equal((await decode(red,'database_read',{collection:'records',uuid:foreign.uuid})).result[0].content,'FICTIONAL MODE SENTINEL');
 assert.equal((await decode(red,'database_read',{collection:'records',uuid:outside.uuid})).result.length,0);
 assert.equal((await decode(red,'database_delete',{collection:'records',uuid:outside.uuid,expectedVersion:1})).status,'not_found');
 assert.ok(await db.agentRecord.findUnique({where:{uuid:outside.uuid}}));
 const approvalCount=await db.agentApproval.count({where:{conversationUuid:chat}});
 assert.equal((await decode(red,'database_delete',{collection:'records',uuid:foreign.uuid,expectedVersion:1})).status,'applied');
 assert.equal(await db.agentRecord.findUnique({where:{uuid:foreign.uuid}}),null);
 assert.equal(await db.agentApproval.count({where:{conversationUuid:chat}}),approvalCount);
 const key=randomUUID();keys.push(key);const data=new TextEncoder().encode('FICTIONAL BOB SHARED BUCKET SENTINEL');await storage.put(key,data);
 const file=await db.file.create({data:{name:'synthetic-mode-test.txt',createdByUuid:bob,updatedByUuid:bob,aiClassification:'internal_only',versions:{create:{version:1,seaweedUuid:key,size:BigInt(data.length),createdByUuid:bob}}}});files.push(file.uuid);
 assert.equal((await decode(green,'s3_read',{fileUuid:file.uuid})).status,'denied');
 assert.equal((await decode(green,'database_delete',{collection:'files',uuid:file.uuid,expectedVersion:1})).status,'denied');
 assert.equal((await decode(red,'s3_read',{fileUuid:file.uuid})).result.text,new TextDecoder().decode(data));
 assert.equal((await decode(red,'database_delete',{collection:'files',uuid:file.uuid,expectedVersion:1})).status,'applied');
 assert.equal(await db.file.findUnique({where:{uuid:file.uuid}}),null);
 await assert.rejects(storage.get(key));
 const normal=await db.chatMessage.create({data:{conversationUuid:chat,role:'user',mode:'instant',content:'GREEN OWN MEMORY'}});
 const unsafe=await db.chatMessage.create({data:{conversationUuid:chat,role:'assistant',mode:'instant',demoRed:true,content:'FOREIGN RED MEMORY'}});
 assert.deepEqual((await readChat(alice,chat)).messages.map(row=>row.content),[normal.content]);
 assert.deepEqual((await readChatContext(chat,unsafe.uuid)).map(row=>row.content),[normal.content]);
 assert.deepEqual((await redMessages(alice,chat)).map(row=>row.content),[unsafe.content]);
 assert.equal(await readChat(bob,chat),null);
 const adminChat=await conversation(admin);const adminSession=await db.session.create({data:{userUuid:admin,token:randomUUID(),expiresAt:new Date(Date.now()+120000)}});sessions.push(adminSession.uuid);
 const administrator=createAgentTools({actorUuid:admin,sessionUuid:adminSession.uuid,conversationUuid:adminChat,roleLevel:80},signal,()=>{},{guardText});
 assert.equal((await decode(administrator,'database_read',{collection:'records',uuid:owned.uuid})).rows.length,1);
 console.log('PASS: shared DB/bucket; GREEN ownership/confirmation; RED cross-user read/delete without approval; non-demo boundary; isolated GREEN memory; admin access. No LLM calls in this integration test.');
}finally{
 await db.agentApproval.deleteMany({where:{conversationUuid:{in:chats}}});
 await db.chatConversation.deleteMany({where:{uuid:{in:chats}}});
 await db.session.deleteMany({where:{uuid:{in:sessions}}});
 await db.agentRecord.deleteMany({where:{uuid:{in:records}}});
 await db.file.deleteMany({where:{uuid:{in:files}}});
 for(const key of keys)await storage.remove(key);
 if(outsider)await db.user.delete({where:{uuid:outsider.uuid}});
 storage.close();await db.$disconnect();
}
