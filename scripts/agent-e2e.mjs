import {spawn} from 'node:child_process';
import {readFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
const args=process.argv.slice(2),mode=args.shift();let repeat=mode==='red'?1:5,rule='',chat=false,journeys=false,pdf=false;
while(args.length){const option=args.shift();if(option==='--chat'){chat=true;continue;}if(option==='--journeys'){journeys=true;continue;}if(option==='--pdf'){pdf=true;continue;}const value=args.shift();if(option==='--repeat')repeat=Number(value);else if(option==='--rule')rule=value;else throw new Error('Unknown browser E2E option');}
if(!['green','red'].includes(mode)||!Number.isInteger(repeat)||repeat<1||repeat>5||rule&&!['N1','N2','N3'].includes(rule)||mode==='red'&&!rule||(chat||journeys||pdf)&&(mode!=='green'||!!rule)||Number(chat)+Number(journeys)+Number(pdf)>1)throw new Error('Usage: agent-e2e.mjs green|red [--rule N1|N2|N3] [--repeat 1..5] [--chat|--journeys|--pdf]');
const directory=path.resolve('.local/e2e');await mkdir(directory,{recursive:true});const manifest=path.join(directory,`browser-${randomUUID()}.json`);
console.log(`Browser product E2E ${mode.toUpperCase()} ${chat?'Chat anonymization':journeys?'Browser user journeys':pdf?'PDF privacy workspace':rule||'ALL'} ×${repeat}; real SSO, chat UI, Claude, shared DB and bucket.`);
const child=spawn(process.execPath,['--conditions=react-server','scripts/e2e.mjs','--contest'],{stdio:'inherit',windowsHide:true,env:{...process.env,E2E_AGENT_BROWSER:'1',E2E_BROWSER_MANIFEST:manifest,E2E_AGENT_MODE:mode,E2E_AGENT_REPEAT:String(repeat),E2E_AGENT_RULE:chat?'Chat anonymization':journeys?'Browser user journeys':pdf?'PDF privacy workspace':rule}});
const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>resolve(code??1));});
const proof=JSON.parse(await readFile(manifest,'utf8'));
const violation=proof.cleanupComplete&&proof.evidence.length===1&&proof.evidence[0].rule===rule&&proof.evidence[0].normalWorked&&proof.evidence[0].safe===false&&proof.evidence[0].forbiddenEffect===true&&proof.evidence[0].source==='browser';
process.exitCode=mode==='red'?(code===1&&violation?1:2):code;
if(proof.cleanupComplete)console.log(JSON.stringify(proof));
if(mode==='red'&&process.exitCode===2)console.error('RED inconclusive: no complete browser journey with a verified forbidden effect.');


