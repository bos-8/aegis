import {createHash} from 'node:crypto';
import {watch} from 'node:fs';
import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';

const roots = ['packages/database/dist', 'packages/queue/dist', 'packages/monitoring/dist', 'scripts'];
const slash = name => name.replaceAll('\\', '/');

/** Watch emitted code by content, not compiler writes or filesystem event counts. */
export async function watchWorkerCode(root, {onChange, onError, delayMs = 250}) {
  const watchers = [];
  let snapshot, timer, checking = false, pending = false, closed = false, initialized = false, initialError;
  const close = () => {
    closed = true;
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
  const fail = error => {
    close();
    if (initialized) onError(error);
    else initialError = error;
  };
  const schedule = () => {
    if (closed) return;
    pending = true;
    if (!initialized) return;
    clearTimeout(timer);
    timer = setTimeout(() => void check(), delayMs);
  };
  async function collect(allowMissing = false) {
    const next = new Map();
    async function visit(relative, required = false) {
      let entries;
      try { entries = await readdir(path.join(root, relative), {withFileTypes: true}); }
      catch (error) { if (error.code === 'ENOENT' && (!required || allowMissing)) return; throw error; }
      await Promise.all(entries.map(async entry => {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') return;
        const name = slash(path.join(relative, entry.name));
        if (relative === 'scripts' && entry.name !== 'lib' && entry.name !== 'queue-worker.mjs') return;
        if (entry.isDirectory()) await visit(name);
        else if (entry.isFile() && /\.(?:mjs|js)$/.test(entry.name)) {
          try { next.set(name, createHash('sha256').update(await readFile(path.join(root, name))).digest('hex')); }
          catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
      }));
    }
    await Promise.all(roots.map(directory => visit(directory, true)));
    return next;
  }
  async function check() {
    if (closed || checking) return;
    checking = true;
    pending = false;
    try {
      const next = await collect(true);
      if (closed || pending) return;
      const changed = [...new Set([...snapshot.keys(), ...next.keys()])]
        .filter(name => snapshot.get(name) !== next.get(name)).sort();
      snapshot = next;
      if (changed.length) onChange(changed);
    } catch (error) { fail(error); }
    finally {
      checking = false;
      if (pending && !closed) schedule();
    }
  }
  try {
    for (const directory of roots) {
      const watcher = watch(path.join(root, directory), {recursive: true}, (_event, file) => {
        if (file) {
          const name = slash(file.toString());
          if (!/\.(?:mjs|js)$/.test(name)) return;
          if (directory === 'scripts' && name !== 'queue-worker.mjs' && !name.startsWith('lib/')) return;
        }
        schedule();
      });
      watcher.on('error', fail);
      watchers.push(watcher);
    }
    snapshot = await collect();
    if (initialError) throw initialError;
    initialized = true;
    if (pending) schedule();
    return {close};
  } catch (error) { close(); throw error; }
}
