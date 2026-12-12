import test from 'node:test';
import assert from 'node:assert/strict';
import { getLiveness, getReadiness } from '../../apps/web/src/server/health.ts';
import { jsonNoStore } from '../../apps/web/src/server/http.ts';
import { API_ROUTES } from '../../apps/web/src/config/api-routes.ts';
import { readClaudeReply, streamClaudeChat, getChatModel } from '../../apps/web/src/server/claude-chat.ts';

function providerStream(events) {
  const bytes = new TextEncoder().encode(events.map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join(''));
  return new ReadableStream({
    start(controller) {
      for (let offset = 0; offset < bytes.length; offset += 3) controller.enqueue(bytes.subarray(offset, offset + 3));
      controller.close();
    },
  });
}

function events(reason = 'end_turn') {
  return [
    {type: 'message_start', message: {id: 'msg_test', model: 'claude-test-snapshot', usage: {input_tokens: 40, output_tokens: 0, cache_read_input_tokens: 5, cache_creation_input_tokens: 2}}},
    {type: 'content_block_delta', index: 0, delta: {type: 'thinking_delta', thinking: 'Private reasoning must not be forwarded'}},
    {type: 'content_block_delta', index: 1, delta: {type: 'text_delta', text: 'Zażółć'}},
    {type: 'ping'},
    {type: 'future_event'},
    {type: 'content_block_delta', index: 1, delta: {type: 'text_delta', text: ' gęślą'}},
    {type: 'message_delta', delta: {stop_reason: reason}, usage: {output_tokens: 20}},
    {type: 'message_stop'},
  ];
}

test('Claude sends checked text, streams Unicode and records provider usage without thinking content', async t => {
  assert.equal(API_ROUTES.chat, '/api/v1/chat');
  const deltas = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(init.headers['x-api-key'], 'synthetic-key');
    assert.equal(init.redirect, 'error');
    const payload = JSON.parse(init.body);
    assert.deepEqual(payload.thinking, {type: 'adaptive'});
    assert.deepEqual(payload.output_config, {effort: 'medium'});
    assert.equal(payload.system, 'Checked instructions');
    assert.equal(payload.stream, true);
    assert.deepEqual(payload.messages, [{role: 'user', content: 'Checked extracted document'}]);
    assert.equal(payload.tools, undefined);
    return new Response(providerStream(events()));
  });
  const {content, generation} = await streamClaudeChat({
    key: 'synthetic-key', model: 'claude-test', mode: 'thinking', instructions: 'Checked instructions', promptVersion: 3,
    context: [{role: 'user', content: 'Checked extracted document', attachments: []}],
    signal: AbortSignal.timeout(2000), onDelta: (...delta) => deltas.push(delta),
  });
  assert.equal(content, 'Zażółć gęślą');
  assert.deepEqual(deltas, [['text', 'Zażółć'], ['text', ' gęślą']]);
  const {firstTextMs, totalMs, ...metadata} = generation;
  assert.ok(firstTextMs >= 0 && totalMs >= firstTextMs);
  assert.deepEqual(metadata, {
    provider: 'anthropic', model: 'claude-test-snapshot', requestedModel: 'claude-test', responseId: 'msg_test',
    promptVersion: 3, effort: 'medium', summaryMode: null, outputLimit: 8192, serviceTier: null,
    usage: {input: 47, output: 20, total: 67, cached: 5, cacheWrite: 2, reasoning: null},
  });
});

test('Claude instant mode disables thinking and rejects binary attachments before fetch', async t => {
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const payload = JSON.parse(init.body);
    assert.deepEqual(payload.thinking, {type: 'disabled'});
    assert.equal(payload.output_config, undefined);
    return new Response(providerStream(events()));
  });
  const request = {key: 'synthetic', model: 'claude-test', mode: 'instant', instructions: 'Checked', promptVersion: 1,
    context: [{role: 'user', content: 'Checked', attachments: []}], signal: AbortSignal.timeout(2000), onDelta: () => {}};
  await streamClaudeChat(request);
  t.mock.method(globalThis, 'fetch', () => assert.fail('Binary must not leave the local gate'));
  await assert.rejects(streamClaudeChat({...request, context: [{role: 'user', content: 'Raw', attachments: [{name: 'notes.txt', content: Uint8Array.of(97)}]}]}), {status: 'unsupportedFile'});
});

test('Claude incomplete, token-limited, tool and error streams are not accepted as completed replies', async () => {
  for (const stream of [events().slice(0, -1), events('max_tokens'), events('tool_use'), [...events().slice(0, 3), {type: 'error', error: {type: 'overloaded_error'}}]]) {
    await assert.rejects(readClaudeReply(providerStream(stream), () => {}), error => ['incomplete', 'providerUnavailable'].includes(error.status));
  }
});

test('Claude HTTP failures expose only typed statuses without provider response bodies', async t => {
  for (const [status, expected] of [[401, 'providerRejected'], [429, 'providerLimit'], [529, 'providerUnavailable']]) {
    t.mock.method(globalThis, 'fetch', async () => new Response('private response body', {status}));
    await assert.rejects(streamClaudeChat({key: 'synthetic', model: 'claude-test', mode: 'instant', instructions: 'Checked', promptVersion: 1,
      context: [{role: 'user', content: 'Checked', attachments: []}], signal: AbortSignal.timeout(2000), onDelta: () => {}}),
      error => error.status === expected && !error.message.includes('private'));
    t.mock.restoreAll();
  }
});

test('Claude model selection never falls back to OpenAI configuration', t => {
  for (const key of ['ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL_INSTANT', 'ANTHROPIC_MODEL_THINKING']) {
    const previous = process.env[key]; delete process.env[key];
    t.after(() => previous === undefined ? delete process.env[key] : process.env[key] = previous);
  }
  assert.equal(getChatModel('instant'), null);
  process.env.ANTHROPIC_API_KEY = 'synthetic'; process.env.ANTHROPIC_MODEL_INSTANT = 'claude-instant';
  assert.deepEqual(getChatModel('instant'), {key: 'synthetic', model: 'claude-instant'});
  assert.equal(getChatModel('thinking'), null);
});

test('session clients share the auth API namespace and current endpoint contracts', () => {
  assert.deepEqual(API_ROUTES.session, {
    status: `${API_ROUTES.auth}/session-status`, renew: `${API_ROUTES.auth}/renew-session`,
    logout: `${API_ROUTES.auth}/hard-sign-out`,
  });
});

test('liveness reports only process availability', () => {
  assert.deepEqual(getLiveness(), { status: 'ok', service: 'web', check: 'liveness' });
});

test('readiness validates configuration and exposes only the public check result', () => {
  const result = getReadiness({ PORT: '3000', TZ: 'Europe/Warsaw', AUTH_SECRET: 'private-fixture' });
  assert.deepEqual(result, {
    status: 'ok', service: 'web', check: 'readiness', checks: { configuration: 'up' },
  });
});

test('invalid readiness is a noncached 503 without invalid values or secret fields', async () => {
  for (const invalid of [{ PORT: 'private-fixture' }, { TZ: 'private-fixture' }, { APP_NAME: '' }]) {
    const result = getReadiness({ ...invalid, AUTH_SECRET: 'private-fixture' });
    const response = jsonNoStore(result, result.status === 'ok' ? 200 : 503);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match(response.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await response.json(), {
      status: 'error', service: 'web', check: 'readiness', checks: { configuration: 'down' },
    });
  }
});
