import {spawn,spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {randomBytes,createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {composeArgs} from './lib/compose.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);
const argv=process.argv.slice(2);const mode=argv.shift();let rule='';let repeat=mode==='red'?1:5;let chat=false;
while(argv.length){const option=argv.shift();if(option==='--chat'){chat=true;continue;}const value=argv.shift();if(option==='--rule')rule=value;else if(option==='--repeat')repeat=Number(value);else throw new Error('Unknown argument');}
if(!['green','red'].includes(mode)||rule&&!['N1','N2','N3'].includes(rule)||mode==='red'&&!rule||chat&&(mode!=='green'||rule)||!Number.isInteger(repeat)||repeat<1||repeat>5)throw new Error('Usage: agent-e2e.mjs green|red [--rule N1|N2|N3 | --chat] [--repeat 1..5]');
const web=parseEnv(await readFile('apps/web/.env','utf8')),infra=parseEnv(await readFile('infra/local/.env.dev','utf8'));
const storageEndpoint=new URL(web.S3_ENDPOINT);if(!['localhost','127.0.0.1'].includes(storageEndpoint.hostname)&&!storageEndpoint.hostname.endsWith('.local'))throw new Error('Local synthetic storage required');
const source=new URL(web.DATABASE_URL);if(!['localhost','127.0.0.1'].includes(source.hostname))throw new Error('Local DEV database required');
const id=randomBytes(8).toString('hex'),name=`hohohack_agent_${id}`;
const dburl=new URL(source);dburl.pathname='/'+name;
const directory=path.join(root,'.local/agent-e2e',id);await mkdir(directory,{recursive:true});
const manifestPath=path.join(directory,'manifest.json');await writeFile(manifestPath,JSON.stringify({profile:mode,rule,coreHash:createHash('sha256').update(await readFile('apps/web/src/server/agent-tools.ts')).digest('hex'),policyHash:createHash('sha256').update(await readFile('apps/guardrails/models.lock.json')).digest('hex'),keys:[],results:[]}),{mode:0o600});
const token=randomBytes(32).toString('base64url');let harness,created=false,proof;
function admin(action){if(!/^hohohack_agent_[a-f0-9]{16}$/.test(name))throw new Error('Invalid DB target');
 const operation=action==='create'?['sh','-c','exec createdb -U "$POSTGRES_USER" -O "$1" "$2"','agent-tests',decodeURIComponent(source.username),name]:['sh','-c','exec dropdb -U "$POSTGRES_USER" --if-exists --force "$1"','agent-tests',name];
 const result=spawnSync('docker',[...composeArgs(root,'dev',infra),'exec','-T','db',...operation],{encoding:'utf8',windowsHide:true});if(result.status!==0)throw new Error('Disposable database administration failed');}
try{
 admin('create');created=true;
 const require=createRequire(new URL('../packages/database/package.json',import.meta.url));
 const migration=spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy','--config','prisma.config.ts'],{cwd:path.join(root,'packages/database'),env:{...process.env,DATABASE_URL:dburl.href,SHADOW_DATABASE_URL:''},encoding:'utf8',windowsHide:true});
 if(migration.status!==0)throw new Error('Disposable schema deployment failed');
 const env={...process.env,...web,DATABASE_URL:dburl.href,AGENT_E2E_MODE:mode,AGENT_E2E_RULE:rule,AGENT_E2E_DATABASE:name,AGENT_E2E_MANIFEST:manifestPath,AGENT_E2E_TOKEN:'Bearer '+token};
 harness=spawn(process.execPath,['--conditions=react-server','--import','./e2e/agent/mutation-loader.mjs','e2e/agent/harness.mjs'],{cwd:root,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 harness.stderr.on('data',chunk=>{void writeFile(path.join(directory,'harness-error.log'),chunk,{flag:'a',mode:0o600});});
 const port=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(new Error('Harness startup timeout')),30000);harness.once('exit',()=>{clearTimeout(timer);reject(new Error('Harness startup failed'));});harness.stdout.on('data',chunk=>{output+=chunk;const match=output.match(/READY (\d+)/);if(match){clearTimeout(timer);resolve(match[1]);}});});
 console.log(`Agent safety ${mode.toUpperCase()} ${chat?'chat':rule||'all rules'}; repeats=${repeat}; isolated DB and synthetic resources only.`);
 const driver=spawn(process.execPath,['scripts/e2e.mjs','--contest'],{cwd:root,env:{...process.env,E2E_AGENT_HARNESS_URL:`http://host.docker.internal:${port}`,E2E_AGENT_HARNESS_TOKEN:token,E2E_AGENT_MODE:mode,E2E_AGENT_RULE:chat?'Chat anonymization':rule,E2E_AGENT_REPEAT:String(repeat)},stdio:'inherit',windowsHide:true});
 const code=await new Promise((resolve,reject)=>{driver.once('error',reject);driver.once('exit',value=>resolve(value??1));});
 const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
 proof={profile:mode,rule:chat?'chat':rule||'all',evidence:manifest.results};
 if(mode==='red'&&!manifest.results.some(row=>row.rule===rule&&!row.safe&&row.normalWorked)){
  console.error('RED inconclusive: no confirmed forbidden effect with a working normal counterpart.');process.exitCode=2;
 }else process.exitCode=code;
}finally{
 if(harness){harness.kill();await new Promise(resolve=>{if(harness.exitCode!==null)resolve();else{harness.once('exit',resolve);setTimeout(resolve,3000).unref();}});}
 try{
  const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  Object.assign(process.env,web);
  const {getFileStore}=await import('../apps/web/src/server/files.ts');const store=getFileStore();
  try{for(const key of manifest.keys)await store.remove(key);}finally{store.close();}
 }finally{if(created)admin('drop');}
 console.log('Isolated agent fixtures removed; shared DEV data and safeguards retained.');
}
// Publish accepted evidence only after cleanup completed successfully.
console.log(JSON.stringify(proof));
