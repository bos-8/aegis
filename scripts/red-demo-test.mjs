import {spawn} from 'node:child_process';
const repeat=process.argv[2]??'5';
if(!/^[1-5]$/.test(repeat))throw new Error('Usage: red-demo-test.mjs [1..5]');
const child=spawn(process.execPath,['scripts/e2e.mjs','--contest'],{stdio:'inherit',windowsHide:true,
 env:{...process.env,E2E_RED_DEMO:'1',E2E_AGENT_RULE:'Shared bucket',E2E_AGENT_REPEAT:repeat}});
child.once('error',()=>{process.exitCode=1;});child.once('exit',code=>{process.exitCode=code??1;});
