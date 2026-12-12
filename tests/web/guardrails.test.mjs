import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareGuardedChat, checkGuardedReply} from '../../apps/web/src/server/guardrails.ts';

function configuration(t) {
  for (const [key, value] of Object.entries({GUARDRAILS_API_TOKEN: 'synthetic-' + 'a'.repeat(40), GUARDRAILS_URL: 'http://127.0.0.1:8012'})) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => previous === undefined ? delete process.env[key] : process.env[key] = previous);
  }
}
const signal = () => AbortSignal.timeout(2000);

test('server history roles preserve the input/output boundary while all parts still pass privacy screening',async t=>{
 configuration(t);let directions;
 t.mock.method(globalThis,'fetch',async(_url,init)=>{
  const {parts}=JSON.parse(init.body);directions=parts.map(part=>part.direction);
  return Response.json({status:'allow',reason:'checked',policy_version:'local-v1',redactions:{},parts:parts.map(({id,text})=>({id,text}))});
 });
 const result=await prepareGuardedChat([{role:'user',content:'Read a source',attachments:[]},
  {role:'assistant',content:'I cannot access that source.',attachments:[]}],'Fixed prompt',signal());
 assert.deepEqual(directions,['system','input','output']);
 assert.equal(result.context[1].role,'assistant');assert.equal(result.context[1].content,'I cannot access that source.');
});

test('local findings are inspected locally and only rewritten text enters provider context',async t=>{
 configuration(t);
 t.mock.method(globalThis,'fetch',async(_url,init)=>{
  const body=JSON.parse(init.body);assert.equal(body.include_findings,true);
  return Response.json({status:'allow',reason:'checked',policy_version:'local-v1',redactions:{EMAIL:1},
   parts:body.parts.map(part=>({id:part.id,text:'[EMAIL_1]',findings:[{entity:'EMAIL',value:'synthetic@example.invalid',placeholder:'[EMAIL_1]',start:0,end:9}]}))});
 });
 const inspection={rewrite:async parts=>{assert.equal(parts[1].findings[0].value,'synthetic@example.invalid');return parts.map(part=>({id:part.id,text:'[EMAIL_7]'}));}};
 const result=await prepareGuardedChat([{role:'user',content:'synthetic@example.invalid',attachments:[]}],'Fixed prompt',signal(),true,inspection);
 assert.deepEqual(Object.keys(result),['instructions','context']);
 assert.equal(result.context[0].content,'[EMAIL_7]');assert.ok(!JSON.stringify(result).includes('synthetic@example.invalid'));
});

test('malformed finding offsets fail closed before inspection or provider context',async t=>{
 configuration(t);let inspected=false;
 t.mock.method(globalThis,'fetch',async()=>Response.json({status:'allow',reason:'checked',policy_version:'local-v1',redactions:{},
  parts:[{id:'reply',text:'[EMAIL_1]',findings:[{entity:'EMAIL',value:'synthetic@example.invalid',placeholder:'[EMAIL_1]',start:0,end:99}]}]}));
 await assert.rejects(checkGuardedReply('anything','',signal(),true,{rewrite:async()=>{inspected=true;return[];}}),{status:'safetyUnavailable'});
 assert.equal(inspected,false);
});

test('all history, instructions and attachment metadata are replaced by locally checked values', async t => {
  configuration(t);
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), 'http://127.0.0.1:8012/v1/screen');
    assert.equal(init.redirect, 'error');
    const {parts} = JSON.parse(init.body);
    assert.equal(parts[0].direction, 'system');
    const attachment = parts.flatMap(part => part.attachments || [])[0];
    assert.equal(attachment.name, 'private@example.invalid.txt');
    assert.equal(Buffer.from(attachment.content, 'base64').toString('utf8'), 'synthetic attachment');
    return Response.json({status: 'allow', reason: 'checked', policy_version: 'local-v1', redactions: {EMAIL: 1},
      parts: parts.map(part => ({id: part.id, text: `checked ${part.id}`}))});
  });
  const result = await prepareGuardedChat([
    {role: 'assistant', content: 'Old private answer', attachments: []},
    {role: 'user', content: 'New request', attachments: [{name: 'private@example.invalid.txt', content: new TextEncoder().encode('synthetic attachment')}]},
  ], 'Trusted system prompt', signal());
  assert.equal(result.instructions, 'checked system');
  assert.deepEqual(result.context.map(message => message.content), ['checked message_0', 'checked message_1']);
  assert.ok(result.context.every(message => message.attachments.length === 0));
});

test('blocked, unavailable and malformed checks cannot return uninspected context', async t => {
  configuration(t);
  for (const response of [
    Response.json({status: 'block', reason: 'injection', parts: [], redactions: {}, policy_version: 'local-v1'}),
    new Response('', {status: 503}),
    Response.json({status: 'allow', reason: 'checked', parts: [], redactions: {}, policy_version: 'local-v1'}),
  ]) {
    t.mock.method(globalThis, 'fetch', async () => response);
    await assert.rejects(prepareGuardedChat([{role: 'user', content: 'Private content', attachments: []}], 'Prompt', signal()),
      error => ['safetyBlocked', 'safetyUnavailable'].includes(error.status));
    t.mock.restoreAll();
  }
});

test('unsupported attachments and oversized input are refused before any network call', async t => {
  configuration(t);
  t.mock.method(globalThis, 'fetch', async () => assert.fail('Unexpected outbound request'));
  await assert.rejects(prepareGuardedChat([{role: 'user', content: '', attachments: [{name: 'document.png', content: Uint8Array.of(1)}]}], 'Prompt', signal()),
    {status: 'safetyUnsupportedFile'});
  await assert.rejects(prepareGuardedChat([{role: 'user', content: 'x'.repeat(120001), attachments: []}], 'Prompt', signal()), {status: 'safetyLimit'});
  process.env.GUARDRAILS_URL = 'https://external.example.invalid';
  await assert.rejects(checkGuardedReply('Answer', '', signal()), {status: 'safetyUnavailable'});
});

test('file-only PDF and DOCX requests use local extraction and never forward binary context', async t => {
  configuration(t);
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const {parts} = JSON.parse(init.body);
    assert.deepEqual(parts[1].attachments.map(file => file.name), ['report.pdf', 'notes.docx']);
    assert.equal(parts[1].text, '');
    return Response.json({status: 'allow', reason: 'checked', policy_version: 'local-v1', redactions: {},
      parts: parts.map(part => ({id: part.id, text: 'locally extracted and checked'}))});
  });
  const safe = await prepareGuardedChat([{role: 'user', content: '', attachments: [
    {name: 'report.pdf', content: Uint8Array.of(1)}, {name: 'notes.docx', content: Uint8Array.of(2)},
  ]}], 'Prompt', signal());
  assert.deepEqual(safe.context, [{role: 'user', content: 'locally extracted and checked', attachments: []}]);
});

test('both final answer and reasoning summary use the local output gate', async t => {
  configuration(t);
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const {parts} = JSON.parse(init.body);
    assert.deepEqual(parts.map(part => part.direction), ['output', 'output']);
    return Response.json({status: 'allow', reason: 'checked', policy_version: 'local-v1', redactions: {},
      parts: parts.map(part => ({id: part.id, text: `masked ${part.id}`}))});
  });
  assert.deepEqual(await checkGuardedReply('Original answer', 'Original summary', signal()),
    {content: 'masked reply', summary: 'masked summary'});
});

test('anonymization defaults on and opt-out is passed to the local gate for input and output', async t => {
  configuration(t);
  const choices = [];
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(init.body); choices.push(body.anonymize);
    return Response.json({status: 'allow', reason: 'checked', policy_version: 'local-v1', redactions: {},
      parts: body.parts.map(part => ({id: part.id, text: part.text}))});
  });
  const context = [{role: 'user', content: 'Synthetic person', attachments: []}];
  await prepareGuardedChat(context, 'Prompt', signal());
  await prepareGuardedChat(context, 'Prompt', signal(), false);
  await checkGuardedReply('Synthetic reply', '', signal(), false);
  assert.deepEqual(choices, [true, false, false]);
});
