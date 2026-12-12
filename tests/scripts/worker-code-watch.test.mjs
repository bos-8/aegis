import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, unlink, rename, utimes, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {watchWorkerCode} from '../../scripts/lib/worker-code-watch.mjs';

test('content watcher ignores unchanged/atomic writes, reports additions/deletions and stops cleanly', {timeout: 10000}, async t => {
  const parent = await realpath(tmpdir());
  const root = await mkdtemp(path.join(parent, 'modulon-code-watch-'));
  let watcher;
  t.after(async () => {
    watcher?.close();
    const resolved = await realpath(root);
    assert.equal(path.dirname(resolved), parent);
    assert.ok(path.basename(resolved).startsWith('modulon-code-watch-'));
    await rm(resolved, {recursive: true, force: true});
  });
  for (const directory of ['packages/database/dist', 'packages/queue/dist', 'packages/monitoring/dist', 'scripts/lib']) {
    await mkdir(path.join(root, directory), {recursive: true});
  }
  const output = path.join(root, 'packages/queue/dist/index.js');
  await writeFile(output, 'v1');
  const changes = [], errors = [];
  watcher = await watchWorkerCode(root, {delayMs: 20, onChange: files => changes.push(files), onError: error => errors.push(error)});
  await writeFile(output, 'v1');
  const now = new Date();
  await utimes(output, now, now);
  await writeFile(`${output}.tmp`, 'v1');
  await rename(`${output}.tmp`, output);
  await writeFile(path.join(root, 'scripts/unrelated.mjs'), 'ignored');
  await delay(200);
  assert.deepEqual(changes, []);
  const waitForChanges = async count => {
    for (let index = 0; index < 80; index++) { if (changes.length >= count) return; await delay(25); }
    assert.fail('Expected code content change was not reported');
  };
  const added = path.join(root, 'packages/queue/dist/new.js');
  await writeFile(added, 'new module');
  await waitForChanges(1);
  await unlink(added);
  await waitForChanges(2);
  assert.deepEqual(changes, [['packages/queue/dist/new.js'], ['packages/queue/dist/new.js']]);
  watcher.close();
  await writeFile(output, 'v2');
  await delay(200);
  assert.equal(changes.length, 2);
  assert.deepEqual(errors, []);
});
