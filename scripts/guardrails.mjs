import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdir, readFile, writeFile, access} from 'node:fs/promises';
import path from 'node:path';
import {parseEnv} from 'node:util';
import {ROOT, main, safePath} from './lib/runtime.mjs';

const directory = path.join(ROOT, 'apps/guardrails');
const runtime = path.join(ROOT, '.local/guardrails');
const compose = ['compose', '--project-name', 'hohohack-guardrails', '-f', path.join(directory, 'compose.yaml')];

function run(argv) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', argv, {cwd: ROOT, stdio: 'inherit', windowsHide: true});
    child.once('error', () => reject(new Error('Cannot start Docker for local guards.')));
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`Guard command failed (${code}).`)));
  });
}

async function prepareRuntime() {
  await safePath(ROOT, '.local');
  await safePath(ROOT, runtime);
  await mkdir(runtime, {recursive: true});
  const file = path.join(runtime, 'runtime.env');
  await safePath(ROOT, file);
  try { await access(file); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await writeFile(file, `GUARDRAILS_API_TOKEN=${randomBytes(32).toString('base64url')}\n`, {mode: 0o600, flag: 'wx'});
  }
}

async function linkWeb() {
  const file = path.join(ROOT, 'apps/web/.env');
  await safePath(ROOT, file);
  const runtimeValues = parseEnv(await readFile(path.join(runtime, 'runtime.env'), 'utf8'));
  let content = await readFile(file, 'utf8');
  const local = parseEnv(content);
  const additions = {GUARDRAILS_URL: 'http://127.0.0.1:8012', GUARDRAILS_API_TOKEN: runtimeValues.GUARDRAILS_API_TOKEN};
  for (const [key, value] of Object.entries(additions)) {
    if (local[key] && !local[key].includes('CHANGE_ME') && local[key] !== value) {
      throw new Error('Existing Web guard configuration differs; reconcile the private configuration before startup.');
    }
    const pattern = new RegExp(`^${key}=.*$`, 'm');
    const line = `${key}=${value}`;
    if (local[key] !== value) content = pattern.test(content) ? content.replace(pattern, () => line) : content.trimEnd() + '\n' + line + '\n';
  }
  await writeFile(file, content, {mode: 0o600});
}

main(import.meta.url, async () => {
  const [action, ...extra] = process.argv.slice(2);
  if (extra.length || !['setup', 'up', 'down', 'status', 'test', 'offline', 'lint'].includes(action)) {
    throw new Error('Usage: node scripts/guardrails.mjs setup|up|down|status|test|offline|lint');
  }
  await prepareRuntime();
  if (action === 'setup') {
    await run([...compose, 'build']);
    // Explicit online provisioning container; inference disables outbound sockets.
    await safePath(ROOT, path.join(runtime, 'models'));
    await mkdir(path.join(runtime, 'models'), {recursive: true});
    await run(['run', '--rm', '--user', '0:0', '--mount', `type=bind,source=${path.join(runtime, 'models')},target=/models`,
      '-e', 'HF_HUB_OFFLINE=0', '-e', 'TRANSFORMERS_OFFLINE=0', 'hohohack-local-guardrails:0.1.0',
      'python', 'scripts/provision.py', '--directory', '/models', '--manifest', 'models.lock.json']);
    return;
  }
  if (action === 'up') {
    await run([...compose, 'up', '-d', '--no-build', '--wait', '--wait-timeout', '420']);
    await linkWeb();
    console.log('Local guards ready; private Web connection configured. Restart Web if it has not reloaded its env.');
    return;
  }
  if (action === 'down') return run([...compose, 'down']);
  if (action === 'status') return run([...compose, 'ps']);
  if (action === 'test' || action === 'lint') {
    return run(['run', '--rm', '--network', 'none', 'hohohack-local-guardrails:0.1.0', 'python',
      ...(action === 'test' ? ['-m', 'unittest', 'discover', '-s', 'tests', '-v'] : ['-m', 'ruff', 'check', '--no-cache', 'src', 'scripts', 'tests'])]);
  }
  // Read only the dedicated internal token; never print it or forward app/provider env.
  const env = await readFile(path.join(runtime, 'runtime.env'), 'utf8');
  if (!/^GUARDRAILS_API_TOKEN=[A-Za-z0-9_-]{32,}\s*$/.test(env)) throw new Error('Invalid local guard runtime configuration');
  return run(['run', '--rm', '--network', 'none', '--mount', `type=bind,source=${path.join(runtime, 'models')},target=/models,readonly`,
    'hohohack-local-guardrails:0.1.0', 'python', 'scripts/offline_check.py']);
});
