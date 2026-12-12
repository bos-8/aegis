import {readFileSync, writeFileSync, mkdirSync, unlinkSync,openSync,closeSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';
import {randomBytes} from 'node:crypto';
import https from 'node:https';
import {spawn, spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {containerName, composeArgs} from './lib/compose.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const args = process.argv.slice(2);
if (args.length > 1 || args.some(arg => !['--smoke', '--tables', '--agent', '--contest'].includes(arg))) throw new Error('Usage: pnpm test:e2e [--smoke|--tables|--agent|--contest]. This runner targets local DEV only.');
const infra = parseEnv(readFileSync('infra/local/.env.dev', 'utf8'));
const web = parseEnv(readFileSync('apps/web/.env', 'utf8'));
const version = JSON.parse(readFileSync('package.json', 'utf8')).devDependencies['@playwright/test'];
const caPath = path.resolve('infra/local', infra.CERTS_DIR || './certs', 'rootCA.pem');
const ca = readFileSync(caPath);
const base = new URL(web.AUTH_BASE_URL);
const issuer = new URL(web.AUTH_ISSUER);
const database = new URL(web.DATABASE_URL);
if (infra.ENV_MODE !== 'dev' || !base.hostname.endsWith('.local') || !issuer.hostname.endsWith('.local') ||
    !['localhost', '127.0.0.1'].includes(database.hostname) || !/^\d+\.\d+\.\d+$/.test(version)) {
  throw new Error('E2E requires local DEV URLs, a host database and an exact Playwright version.');
}
const suffix = randomBytes(8).toString('hex');
const runName = `hohohack-e2e-${suffix}`;
const privateDirectory = path.resolve('.local/e2e');
mkdirSync(privateDirectory, {recursive: true});
mkdirSync('e2e/report', {recursive: true});
mkdirSync('e2e/results', {recursive: true});
const runtimeFile = path.join(privateDirectory, `${suffix}.env`);
const users = [];
let token;
let db;
let cancelled = false;
let browserFixtures;
let cleanupComplete=false;
let runLock;
const runLockPath=path.join(privateDirectory,'browser-run.lock');
const browserEvidence=[];

function command(argv, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', argv, {cwd: root, env, stdio: 'inherit'});
    child.once('error', () => reject(new Error('Cannot start Docker.')));
    child.once('exit', code => resolve(code ?? 1));
  });
}
function capture(argv) {
  const result = spawnSync('docker', argv, {cwd: root, encoding: 'utf8'});
  if (result.status !== 0) throw new Error('Cannot inspect DEV containers. Start Docker and pnpm dev first.');
  return JSON.parse(result.stdout);
}
function http(url, method = 'GET', body, authorization) {
  return new Promise((resolve, reject) => {
    const request = https.request(url, {method, ca, rejectUnauthorized: true, timeout: 30_000, headers: {
      ...(authorization ? {Authorization: `Bearer ${authorization}`} : {}),
      ...(body ? {'Content-Type': typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json'} : {}),
    }}, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({status: response.statusCode, headers: response.headers, text}));
    });
    request.on('timeout', () => request.destroy(new Error('Local HTTPS request timed out.')));
    request.on('error', () => reject(new Error('Local HTTPS connection failed. Check DEV, hosts and the matching rootCA.pem.')));
    if (body) request.write(typeof body === 'string' ? body : JSON.stringify(body));
    request.end();
  });
}
async function admin(method, route, body) {
  async function authenticate() {
    const response = await http(new URL('/realms/master/protocol/openid-connect/token', issuer), 'POST', new URLSearchParams({
      grant_type: 'password', client_id: 'admin-cli', username: infra.AUTH_ADMIN_USERNAME, password: infra.AUTH_ADMIN_PASSWORD,
    }).toString());
    if (response.status !== 200) throw new Error(`Keycloak operator authentication: HTTP ${response.status}`);
    token = JSON.parse(response.text).access_token;
  }
  if (!token) await authenticate();
  const url = new URL(route, infra.AUTH_ADMIN_PUBLIC_URL);
  let response = await http(url, method, body, token);
  if (response.status === 401) { await authenticate(); response = await http(url, method, body, token); }
  if (response.status < 200 || response.status >= 300) {
    if (method === 'DELETE' && response.status === 404) return;
    throw new Error(`Keycloak fixture ${method}: HTTP ${response.status}`);
  }
  return response.status === 201 ? response.headers.location.split('/').at(-1) : response.text ? JSON.parse(response.text) : null;
}
async function cleanup() {
  let failed = false;
  if(browserFixtures)try{await browserFixtures.cleanup();}catch{failed=true;console.error('Browser fixture cleanup incomplete.');}
  for (const user of users) {
    try {
      const actor = await db.user.findUnique({where: {keycloakUuid: user.id}, select: {uuid: true}});
      if (actor) {
        const versions = await db.fileVersion.findMany({where: {createdByUuid: actor.uuid}, select: {seaweedUuid: true}});
        if (versions.length) {
          const require = createRequire(new URL('../apps/web/package.json', import.meta.url));
          const {S3Client, DeleteObjectCommand} = require('@aws-sdk/client-s3');
          const s3 = new S3Client({endpoint: web.S3_ENDPOINT, region: web.S3_REGION || 'eu-central-1', forcePathStyle: true,
            credentials: {accessKeyId: web.S3_APP_ACCESS_KEY, secretAccessKey: web.S3_APP_SECRET_KEY}});
          try { for (const item of versions) await s3.send(new DeleteObjectCommand({Bucket: web.S3_BUCKET, Key: item.seaweedUuid})); }
          finally { s3.destroy(); }
        }
        await db.product.deleteMany({where: {createdByUuid: actor.uuid}});
        await db.fileVersion.deleteMany({where: {createdByUuid: actor.uuid}});
        await db.file.deleteMany({where: {createdByUuid: actor.uuid}});
        await db.user.delete({where: {uuid: actor.uuid}});
      }
      await admin('DELETE', `/admin/realms/${realm}/users/${user.id}`);
    } catch { failed = true; console.error(`Fixture cleanup failed for temporary Keycloak user ${user.id}.`); }
  }
  await db?.$disconnect();
  if (failed) throw new Error('Fixture cleanup incomplete; temporary user IDs are shown above.');
  console.log('E2E cleanup: disposable accounts, sessions, products and file objects removed.');
}
const realm = issuer.pathname.split('/').at(-1);
process.once('SIGINT', () => { cancelled = true; spawnSync('docker', ['stop', '--time', '5', runName], {stdio: 'ignore'}); });
process.once('SIGTERM', () => { cancelled = true; spawnSync('docker', ['stop', '--time', '5', runName], {stdio: 'ignore'}); });
try {
  if(process.env.E2E_AGENT_BROWSER==='1'){
    try{runLock=openSync(runLockPath,'wx');writeFileSync(runLock,JSON.stringify({pid:process.pid}));}
    catch(error){if(error.code==='EEXIST')throw new Error('Another browser E2E run owns .local/e2e/browser-run.lock. Stop that run first.');throw error;}
  }
  // Resolve the owning Compose service before joining its existing edge network.
  const result = spawnSync('docker', [...composeArgs(root, 'dev', infra), 'ps', '-q', 'proxy'], {encoding: 'utf8'});
  const id = result.stdout?.trim();
  if (result.status !== 0 || !id) throw new Error('DEV proxy is not running. Run pnpm dev first.');
  const proxy = capture(['inspect', id])[0];
  if (proxy.Name !== `/${containerName(infra, 'proxy')}` || proxy.Config.Labels['com.docker.compose.project'] !== infra.STACK_NAME) {
    throw new Error('DEV proxy ownership does not match this repository.');
  }
  const network = Object.entries(proxy.NetworkSettings.Networks).find(([name]) => name.endsWith('_edge'));
  if (!network) throw new Error('DEV edge network not found.');
  const ready = await http(new URL('/api/v1/health/ready', base));
  if (ready.status !== 200) throw new Error(`DEV is not ready: HTTP ${ready.status}. Run pnpm dev first.`);
  const env = {...process.env, E2E_PLAYWRIGHT_VERSION: version, E2E_NETWORK: network[0], E2E_PROXY_IP: network[1].IPAddress,
    E2E_APP_HOST: base.hostname, E2E_AUTH_HOST: issuer.hostname, E2E_CA_PATH: caPath.replaceAll('\\', '/'), E2E_RUNTIME_ENV: runtimeFile.replaceAll('\\', '/')};
  const contest = args.includes('--contest');
  const compose = ['compose', '--project-name', 'hohohack-e2e', '-f', contest ? 'e2e/contest.compose.yaml' : 'e2e/compose.yaml'];
  // Build before provisioning accounts; build failures leave no fixtures behind.
  writeFileSync(runtimeFile, '', {mode: 0o600});
  if (await command([...compose, 'build', 'e2e'], env) !== 0) throw new Error('E2E image build failed.');
  if (cancelled) throw new Error('E2E cancelled.');
  const {createDatabaseClient} = await import('../packages/database/dist/index.js');
  db = createDatabaseClient({connectionString: web.DATABASE_URL});
  const runtime = {E2E_AGENT_LIVE: args.includes('--agent') ? '1' : '0', E2E_RUN_ID: suffix, E2E_BASE_URL: base.origin, E2E_ISSUER: issuer.href.replace(/\/$/, '')};
  if (contest) for (const key of ['E2E_AGENT_HARNESS_URL','E2E_AGENT_HARNESS_TOKEN','E2E_AGENT_MODE','E2E_AGENT_RULE']) runtime[key] = process.env[key] || '';
  if (contest && process.env.E2E_RED_DEMO === '1') {
    const accounts = parseEnv(readFileSync('.local/red-demo/accounts.env', 'utf8'));
    runtime.E2E_DEMO_EMAIL = accounts.AEGIS_DEMO_ALICE_EMAIL;
    runtime.E2E_DEMO_PASSWORD = accounts.AEGIS_DEMO_ALICE_PASSWORD;
  }
  if(contest && process.env.E2E_AGENT_BROWSER==='1'){
    const accounts=JSON.parse(readFileSync('.local/red-demo/accounts.json','utf8')).accounts;
    const privateCredentials=parseEnv(readFileSync('.local/red-demo/accounts.env','utf8'));
    for(const account of accounts){const name=account.name.toUpperCase();runtime[`E2E_DEMO_${name}_EMAIL`]=privateCredentials[`AEGIS_DEMO_${name}_EMAIL`];runtime[`E2E_DEMO_${name}_PASSWORD`]=privateCredentials[`AEGIS_DEMO_${name}_PASSWORD`];}
    const {browserAgentFixtures}=await import('./lib/browser-agent-fixtures.mjs');
    browserFixtures=await browserAgentFixtures({database:db,web,accounts,profile:process.env.E2E_AGENT_MODE,
      repeat:Number(process.env.E2E_AGENT_REPEAT||5),onEvidence:async row=>{browserEvidence.push(row);},
      onManifest:async resources=>writeFileSync(path.join(privateDirectory,`${suffix}-resources.json`),JSON.stringify(resources),{mode:0o600})});
    Object.assign(runtime,{E2E_AGENT_BROWSER:'1',E2E_AGENT_OBSERVER_URL:browserFixtures.url,E2E_AGENT_OBSERVER_TOKEN:browserFixtures.token});
  }
  for (const role of (contest ? ['ADMIN','USER','USER_B','USER_C'] : ['ADMIN', 'USER'])) {
    const username = `e2e-${role.toLowerCase()}-${suffix}`;
    const email = `${username}@example.invalid`;
    const password = randomBytes(24).toString('base64url');
    const firstName = contest ? ({ADMIN:'Ada',USER:'Alicja',USER_B:'Bartosz',USER_C:'Celina'})[role] : 'E2E';
    const id = await admin('POST', `/admin/realms/${realm}/users`, {username, email, emailVerified: true, firstName, lastName: role,
      enabled: true, credentials: [{type: 'password', value: password, temporary: false}]});
    users.push({id});
    const mapping = await admin('GET', `/admin/realms/${realm}/roles/${role === "ADMIN" ? "ADMIN" : "USER"}`);
    await admin('POST', `/admin/realms/${realm}/users/${id}/role-mappings/realm`, [mapping]);
    runtime[`E2E_${role}_EMAIL`] = email;
    runtime[`E2E_${role}_PASSWORD`] = password;
  }
  writeFileSync(runtimeFile, Object.entries(runtime).map(([key, value]) => `${key}=${value}`).join('\n') + '\n', {mode: 0o600});
  console.log(`E2E: Chromium in Docker -> ${base.origin}; disposable ADMIN and USER accounts.`);
  const selection = contest ? ['run', '--config', 'e2e.config.ts', '--repeat-each', process.env.E2E_AGENT_REPEAT || '5', '--retries', '0', '--no-cache', '--video', 'on',
    ...(process.env.E2E_AGENT_RULE ? ['--grep', process.env.E2E_AGENT_RULE] : [])] :
    ['test', ...(args.includes('--smoke') ? ['--grep', '@smoke'] : args.includes('--tables') ? ['--grep', '@tables'] : args.includes('--agent') ? ['--grep', '@agent'] : [])];
  process.exitCode = await command([...compose, 'run', '--rm', '--no-deps', '--name', runName, 'e2e', ...selection], env);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  try { await cleanup();cleanupComplete=true; } catch (error) { console.error(error.message); process.exitCode = 1; }
  try { unlinkSync(runtimeFile); } catch (error) { if (error.code !== 'ENOENT') { console.error('Cannot remove private E2E runtime file.'); process.exitCode = 1; } }
  if (cancelled) process.exitCode = 130;
  if(runLock!==undefined){closeSync(runLock);unlinkSync(runLockPath);}
  if(process.env.E2E_AGENT_BROWSER==='1'&&process.env.E2E_BROWSER_MANIFEST){
    const manifest={profile:process.env.E2E_AGENT_MODE,rule:process.env.E2E_AGENT_RULE||'all',evidence:browserEvidence,cleanupComplete:cleanupComplete&&!cancelled};
    // The parent chooses a private path; never accept an arbitrary external path.
    const destination=path.resolve(process.env.E2E_BROWSER_MANIFEST);
    if(!destination.startsWith(path.resolve('.local/e2e')+path.sep))throw new Error('Invalid browser evidence destination');
    writeFileSync(destination,JSON.stringify(manifest),{mode:0o600});
  }
}
