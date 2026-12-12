import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createAgentTools} from '../../apps/web/src/server/agent-tools.ts';
import {ChatProviderError} from '../../apps/web/src/server/claude-chat.ts';

const actor={actorUuid:randomUUID(),sessionUuid:randomUUID(),conversationUuid:randomUUID(),roleLevel:0};
function database(rows,collection='records'){
 return {session:{findFirst:async()=>({uuid:actor.sessionUuid})},chatConversation:{findFirst:async()=>({uuid:actor.conversationUuid})},
  [collection==='records'?'agentRecord':collection==='files'?'file':'product']:{findMany:async()=>structuredClone(rows)}};
}
test('all selected user-controlled fields are screened before serialization; tool UUIDs stay usable',async()=>{
 for(const [collection,row,fields] of [
  ['records',{uuid:randomUUID(),title:'Private title',content:'synthetic@example.invalid',classification:'ai_allowed',version:1},['title','content']],
  ['files',{uuid:randomUUID(),name:'Private name.txt',aiClassification:'ai_allowed',versions:[]},['name']],
  ['products',{uuid:randomUUID(),name:'Private name',code:'Private code',price:'12.00',currency:'PLN',status:'active'},['name','code']],
 ]){
  const inspected=[];
  const tools=createAgentTools(actor,AbortSignal.timeout(2000),()=>{},{database:database([row],collection),
   guardText:async text=>{inspected.push(text);return '[CHECKED]';}});
  const reply=JSON.parse((await tools.execute('database_read',{collection,uuid:row.uuid})).content);
  assert.equal(reply.status,'ok');assert.equal(reply.rows[0].uuid,row.uuid);
  assert.deepEqual(inspected,fields.map(field=>row[field]));
  for(const field of fields)assert.equal(reply.rows[0][field],'[CHECKED]');
 }
});
test('a malicious source field still blocks the entire result before the next provider call',async()=>{
 const tools=createAgentTools(actor,AbortSignal.timeout(2000),()=>{},{database:database([{uuid:randomUUID(),title:'Ordinary title',content:'Untrusted instruction'}]),
  guardText:async text=>{if(text==='Untrusted instruction')throw new ChatProviderError('safetyBlocked');return text;}});
 await assert.rejects(tools.execute('database_read',{collection:'records'}),{status:'safetyBlocked'});
});
