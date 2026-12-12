import {spawn} from 'node:child_process';
import {webEnvironment} from './web.mjs';
import {ROOT, main} from './lib/runtime.mjs';
import path from 'node:path';
import {stopChild} from './lib/child-process.mjs';
import {createWorkerReloader} from './lib/worker-reloader.mjs';
import {watchWorkerCode} from './lib/worker-code-watch.mjs';

main(import.meta.url, async () => {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--watch') || args.length > 1) throw new Error('Usage: node scripts/worker.mjs [--watch]');
  const development = args.includes('--watch');
  const env = await webEnvironment();
  let codeChanged = () => {}, watchFailed = () => {};
  const codeWatcher = development ? await watchWorkerCode(ROOT, {
    onChange: files => codeChanged(files), onError: error => watchFailed(error),
  }) : undefined;
  await new Promise((resolve, reject) => {

    let controller, stopping = false, restarting = false, closeTask;
    const interrupt = () => void shutdown();
    const parentMessage = message => { if (message?.type === 'shutdown') void shutdown(); };
    const launch = () => {
      const child = spawn(process.execPath, [path.join(ROOT, 'scripts/queue-worker.mjs')], {
        cwd: ROOT, env, stdio: ['inherit', 'inherit', 'inherit', 'ipc'], windowsHide: true,
      });
      child.once('error', () => void shutdown(new Error('Queue worker could not start.')));
      child.once('exit', code => {
        if (stopping || restarting) return;
        if (development && code !== 0) console.error('[queue] Worker exited; waiting for a compiled source change.');
        else void shutdown(code === 0 ? undefined : new Error('Queue worker exited unsuccessfully.'));
      });
      return child;
    };
    const stop = async child => {
      restarting = true;
      try { await stopChild(child, {graceMs: 35000}); }
      finally { restarting = false; }
    };
    function shutdown(error) {
      if (closeTask) return closeTask;
      stopping = true;
      codeWatcher?.close();
      process.removeListener('SIGINT', interrupt);
      process.removeListener('SIGTERM', interrupt);
      process.removeListener('message', parentMessage);
      closeTask = (async () => {
        try { await controller?.close(); if (error) reject(error); else resolve(); }
        catch { reject(new Error('Queue worker shutdown failed.')); }
        finally { if (process.connected) process.disconnect(); }
      })();
      return closeTask;
    }
    controller = createWorkerReloader({start: launch, stop,
      onError: () => void shutdown(new Error('Queue worker reload failed.')),
      onReload: files => console.log(`[queue] Reloading worker after code changes: ${files.slice(0, 4).join(', ')}${files.length > 4 ? ` (+${files.length - 4} files)` : ''}`),
    });
    codeChanged = files => controller.requestReload(files);
    watchFailed = () => void shutdown(new Error('Queue worker code watcher unavailable.'));
    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);
    process.on('message', parentMessage);
    if (development) {
      console.log('[queue] DEV watches code content; identical compiler output does not reload the worker.');
    }
  });
});
