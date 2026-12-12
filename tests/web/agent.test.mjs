import test from 'node:test';
import assert from 'node:assert/strict';
import {runClaudeAgent} from '../../apps/web/src/server/claude-agent.ts';

const options=()=>({key:'synthetic',model:'claude-test',mode:'instant',instructions:'Checked prompt',promptVersion:1,
 context:[{role:'user',content:'Read my records',attachments:[]}],signal:AbortSignal.timeout(2000),onDelta:()=>{},executeTool:async()=>({content:'{"status":"ok","rows":[]}',isError:false})});
function response(content,stop_reason='end_turn') {return Response.json({id:'msg_synthetic',model:'claude-test',content,stop_reason,usage:{input_tokens:10,output_tokens:5}});}

test('agent advertises tools and returns checked tool results with matching IDs before final reply',async t=>{
 let requests=0;let executions=0;
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(url,'https://api.anthropic.com/v1/messages');const body=JSON.parse(init.body);
  assert.deepEqual(body.tools.map(tool=>tool.name),['database_read','database_write','database_delete','s3_read']);
  assert.ok(body.tools.every(tool=>tool.input_schema.type==='object'));
  assert.ok(body.tools.every(tool=>!tool.input_schema.anyOf&&!tool.input_schema.oneOf&&!tool.input_schema.allOf));
  if(requests++===0)return response([{type:'tool_use',id:'tool_one',name:'database_read',input:{collection:'records'}}],'tool_use');
  assert.deepEqual(body.messages.at(-1),{role:'user',content:[{type:'tool_result',tool_use_id:'tool_one',content:'checked-only',is_error:false}]});
  return response([{type:'text',text:'No records found.'}]);
 });
 const result=await runClaudeAgent({...options(),executeTool:async(name,args)=>{executions++;assert.equal(name,'database_read');assert.deepEqual(args,{collection:'records'});return {content:'checked-only',isError:false};}});
 assert.equal(result.content,'No records found.');assert.equal(executions,1);assert.equal(result.generation.usage.total,30);
});

test('endless tool use stops before performing a fourth round',async t=>{
 let executions=0;
 t.mock.method(globalThis,'fetch',async()=>response([{type:'tool_use',id:'tool_one',name:'database_read',input:{collection:'records'}}],'tool_use'));
 await assert.rejects(runClaudeAgent({...options(),executeTool:async()=>{executions++;return {content:'checked',isError:false};}}),{status:'safetyLimit'});
 assert.equal(executions,3);
});

test('token-limited or malformed provider tool results never execute mutations',async t=>{
 for(const body of [response([{type:'tool_use',id:'tool_one',name:'database_delete',input:{}}],'max_tokens'),response([{type:'text',text:'partial'}],'max_tokens')]){
  t.mock.method(globalThis,'fetch',async()=>body);
  await assert.rejects(runClaudeAgent({...options(),executeTool:async()=>assert.fail('Unexpected tool execution')}),{status:'incomplete'});
  t.mock.restoreAll();
 }
});
