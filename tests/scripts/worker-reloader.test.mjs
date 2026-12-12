import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {createWorkerReloader} from '../../scripts/lib/worker-reloader.mjs';

function latch() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
}

test('reload batches compiled changes and drains before launching one replacement', {timeout: 5000}, async () => {
  const draining = latch(), release = latch(), replacement = latch();
  const errors = [], events = [], reloads = [];
  let launches = 0;
  const controller = createWorkerReloader({delayMs: 1,
    start() { const child = {id: ++launches}; events.push(`start-${child.id}`); if (launches === 2) replacement.resolve(); return child; },
    async stop(child) { events.push(`drain-${child.id}`); if (child.id === 1) { draining.resolve(); await release.promise; } events.push(`stopped-${child.id}`); },
    onError: error => errors.push(error),
    onReload: files => reloads.push(files),
  });
  try {
    for (let index = 0; index < 20; index++) controller.requestReload(['queue.js', 'database.js']);
    await draining.promise;
    for (let index = 0; index < 20; index++) controller.requestReload(['queue.js', 'monitoring.js']);
    await delay(20);
    assert.equal(launches, 1, 'Active work must finish before restart');
    release.resolve();
    await replacement.promise;
    await delay(20);
    assert.equal(launches, 2, 'Changes received during draining are loaded together');
    assert.deepEqual(events.slice(0, 4), ['start-1', 'drain-1', 'stopped-1', 'start-2']);
    assert.deepEqual(errors, []);
    assert.deepEqual(reloads, [['database.js', 'monitoring.js', 'queue.js']]);
  } finally { release.resolve(); await controller.close(); }
});

test('shutdown during reload prevents a replacement and cancels pending reloads', {timeout: 5000}, async () => {
  const draining = latch(), release = latch();
  let launches = 0;
  const controller = createWorkerReloader({delayMs: 1,
    start: () => ({id: ++launches}),
    async stop() { draining.resolve(); await release.promise; },
    onError: assert.fail,
  });
  controller.requestReload();
  await draining.promise;
  const closed = controller.close();
  controller.requestReload();
  release.resolve();
  await closed;
  await delay(20);
  assert.equal(launches, 1);
  assert.equal(controller.close(), closed);
});

test('a failed drain reports failure and never starts another consumer', {timeout: 5000}, async () => {
  const failure = latch();
  let launches = 0;
  const controller = createWorkerReloader({delayMs: 1,
    start: () => ({id: ++launches}),
    async stop() { throw new Error('drain failed'); },
    onError: error => failure.resolve(error),
  });
  controller.requestReload();
  assert.match((await failure.promise).message, /drain failed/);
  assert.equal(launches, 1);
  await assert.rejects(controller.close(), /drain failed/);
});

test('real queue launcher ignores identical compiler output, reloads changed code and drains on shutdown', {timeout: 20000}, async t => {
  const {mkdtemp, mkdir, cp, writeFile, readFile, realpath, rm} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  const path = await import('node:path');
  const {spawn} = await import('node:child_process');
  const {once} = await import('node:events');
  const {stopChild} = await import('../../scripts/lib/child-process.mjs');
  const parent = await realpath(tmpdir());
  const root = await mkdtemp(path.join(parent, 'modulon-queue-watch-'));
  let child;
  t.after(async () => {
    await stopChild(child, {graceMs: 3000});
    const resolved = await realpath(root);
    assert.equal(path.dirname(resolved), parent);
    assert.ok(path.basename(resolved).startsWith('modulon-queue-watch-'));
    await rm(resolved, {recursive: true, force: true});
  });
  await cp(path.resolve('scripts'), path.join(root, 'scripts'), {recursive: true});
  for (const name of ['database', 'queue', 'monitoring']) await mkdir(path.join(root, 'packages', name, 'dist'), {recursive: true});
  const output = path.join(root, 'packages/queue/dist/index.js');
  await writeFile(output, 'v1');
  await writeFile(path.join(root, 'scripts/queue-worker.mjs'), `
    import {appendFileSync,readFileSync} from 'node:fs';
    const version=readFileSync('packages/queue/dist/index.js','utf8');
    appendFileSync('events.log','start:'+version+'\\n');
    process.on('message',message=>{
      if(message.type!=='shutdown')return;
      appendFileSync('events.log','drain:'+version+'\\n');
      setTimeout(()=>{appendFileSync('events.log','done:'+version+'\\n');process.disconnect();},100);
    });
  `);
  child = spawn(process.execPath, ['scripts/worker.mjs', '--watch'], {cwd: root, windowsHide: true,
    env: {...process.env, AUTH_BASE_URL: 'http://localhost'}, stdio: ['ignore', 'pipe', 'pipe', 'ipc']});
  let outputLog = '';
  child.stdout.on('data', chunk => { outputLog += chunk.toString(); });
  child.stderr.on('data', chunk => { outputLog += chunk.toString(); });
  const exited = once(child, 'exit');
  const events = async () => (await readFile(path.join(root, 'events.log'), 'utf8').catch(() => '')).trim().split('\n');
  const waitFor = async expected => {
    for (let attempt = 0; attempt < 160; attempt++) { if ((await events()).includes(expected)) return; await delay(25); }
    assert.fail(`Worker did not report ${expected}`);
  };
  await waitFor('start:v1');
  await delay(100);
  for (let index = 0; index < 3; index++) {
    await writeFile(output, 'v1');
    await delay(40);
  }
  await delay(1200);
  assert.deepEqual(await events(), ['start:v1'], 'Re-emitting identical compiled JS must not reload the worker');
  await writeFile(output, 'v2');
  await waitFor('start:v2');
  await writeFile(path.join(root, 'packages/queue/dist/ignored.txt'), 'no reload');
  await delay(700);
  assert.deepEqual(await events(), ['start:v1', 'drain:v1', 'done:v1', 'start:v2']);
  assert.equal([...outputLog.matchAll(/\[queue\] Reloading worker after code changes:/g)].length, 1);
  assert.ok(outputLog.includes('packages/queue/dist/index.js'));
  assert.ok(!outputLog.includes('Code changed; scheduling drain and reload.'));
  await stopChild(child, {graceMs: 3000});
  assert.deepEqual(await exited, [0, null]);
  assert.deepEqual(await events(), ['start:v1', 'drain:v1', 'done:v1', 'start:v2', 'drain:v2', 'done:v2']);
});
