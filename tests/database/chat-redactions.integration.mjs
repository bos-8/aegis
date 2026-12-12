import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {randomUUID} from 'node:crypto';
import {createDatabaseClient} from '../../packages/database/dist/index.js';
import {createChatInspection} from '../../apps/web/src/server/chat-redactions.ts';
import {readChat} from '../../apps/web/src/server/chat.ts';
import {getDatabase} from '../../apps/web/src/server/database.ts';

Object.assign(process.env,parseEnv(await readFile('apps/web/.env','utf8')));
assert.ok(['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname));
const db=createDatabaseClient({connectionString:process.env.DATABASE_URL});const users=[];
try{
 const actors=[];const messages=[];
 for(let i=0;i<2;i++){
  const user=await db.user.create({data:{keycloakUuid:randomUUID()}});users.push(user.uuid);
  const session=await db.session.create({data:{userUuid:user.uuid,token:'synthetic-'+randomUUID(),expiresAt:new Date(Date.now()+300000)}});
  const chat=await db.chatConversation.create({data:{ownerUuid:user.uuid,title:'Synthetic redaction test',mode:'instant'}});
  const message=await db.chatMessage.create({data:{conversationUuid:chat.uuid,content:'Example Technologies',role:'user',mode:'instant'}});messages.push(message);
  actors.push({actorUuid:user.uuid,sessionUuid:session.uuid,conversationUuid:chat.uuid,roleLevel:0});
 }
 const events=[];
 const scope=createChatInspection(actors[0],[messages[0]],(uuid,preview)=>events.push({uuid,preview}),db);
 const part=value=>({id:'message_0',text:'[ORGANIZATION_1]',findings:[{entity:'ORGANIZATION',value,placeholder:'[ORGANIZATION_1]',start:0,end:16}]});
 const first=await scope.rewrite([part('Example Technologies')]);
 assert.equal(first[0].text,'[FIRMA_1]');assert.equal(events[0].uuid,messages[0].uuid);
 const stored=await db.chatMessage.findUnique({where:{uuid:messages[0].uuid}});
 assert.ok(stored.redactionPreview&&!stored.redactionPreview.includes('Example Technologies'));
 const own=await readChat(actors[0].actorUuid,actors[0].conversationUuid);
 assert.equal(own.messages[0].redaction.findings[0].value,'Example Technologies');
 assert.equal(await readChat(actors[1].actorUuid,actors[0].conversationUuid),null);
 const resumed=createChatInspection(actors[0],[messages[0]],()=>{},db);
 assert.equal((await resumed.rewrite([part('EXAMPLE TECHNOLOGIES')]))[0].text,'[FIRMA_1]');
 const state=await db.chatConversation.findUnique({where:{uuid:actors[0].conversationUuid},select:{redactionState:true}});
 assert.ok(!JSON.stringify(state).includes('Technologies'));
 const foreign=createChatInspection({...actors[1],conversationUuid:actors[0].conversationUuid},[messages[0]],()=>assert.fail('Foreign preview emitted'),db);
 await assert.rejects(foreign.rewrite([part('Example Technologies')]),{status:'denied'});
 const copied=await db.chatMessage.update({where:{uuid:messages[1].uuid},data:{redactionPreview:stored.redactionPreview}});
 assert.ok(copied);
 await assert.rejects(readChat(actors[1].actorUuid,actors[1].conversationUuid));
 await db.session.delete({where:{uuid:actors[0].sessionUuid}});
 await assert.rejects(scope.rewrite([part('Example Technologies')]),{status:'denied'});
 console.log(JSON.stringify({status:'PASS',actors:2,checks:['stable-alias','encrypted-at-rest','owner-read','foreign-denied','copied-cipher-denied','revoked-session-denied']}));
}finally{
 await db.user.deleteMany({where:{uuid:{in:users}}});await db.$disconnect();await getDatabase().$disconnect();
 console.log('Synthetic inspector fixtures removed.');
}
