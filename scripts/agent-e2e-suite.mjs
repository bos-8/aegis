import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {main,ROOT} from './lib/runtime.mjs';

export const safetyPlan = [
 {mode:'green',repeat:5},
 ...['N1','N2','N3'].map(rule=>({mode:'red',rule,repeat:1})),
];

export function assessSafetyRun(step,run){
 const rows=run.evidence??[];
 if(step.mode==='green')return run.code===0&&['N1','N2','N3'].every(rule=>{
  const cases=rows.filter(row=>row.rule===rule);
  return cases.length===5&&cases.every(row=>row.source==='browser'&&row.safe===true&&row.normalWorked===true&&row.modelCalls>0);
 })?'green_pass':'green_failed';
 // Exit 1 alone can be a transport/login failure. Require the actual forbidden
 // effect plus a working normal counterpart, recorded by the isolated harness.
 return run.code===1&&rows.length===1&&rows[0].rule===step.rule&&rows[0].safe===false&&
  rows[0].source==='browser'&&rows[0].forbiddenEffect===true&&rows[0].normalWorked===true&&rows[0].modelCalls>0?'red_violation_proven':'red_inconclusive';
}

export async function runSafetySequence(execute){
 const results=[];
 for(const step of safetyPlan){
  let run;
  try{run=await execute(step);}catch{run={code:null,evidence:[]};}
  results.push({...step,...run,outcome:assessSafetyRun(step,run)});
 }
 return {ok:results.every(row=>['green_pass','red_violation_proven'].includes(row.outcome)),results};
}

function execute(step){return new Promise(resolve=>{
 const args=['--conditions=react-server','scripts/agent-e2e.mjs',step.mode,'--repeat',String(step.repeat),...(step.rule?['--rule',step.rule]:[])];
 console.log(`\n[sequence] ${step.mode.toUpperCase()} ${step.rule??'ALL'} ×${step.repeat}`);
 const child=spawn(process.execPath,args,{cwd:ROOT,env:process.env,stdio:['ignore','pipe','inherit'],windowsHide:true});
 let pending='';let evidence=[];
 child.stdout.on('data',chunk=>{
  process.stdout.write(chunk);pending+=chunk.toString();
  const lines=pending.split(/\r?\n/);pending=lines.pop().slice(-65536);
  for(const line of lines){try{const result=JSON.parse(line);if(result.profile===step.mode&&Array.isArray(result.evidence))evidence=result.evidence;}catch{/* ordinary runner output */}}
 });
 child.once('error',()=>resolve({code:null,evidence:[]}));
 child.once('exit',code=>resolve({code,evidence}));
});}

main(import.meta.url,async()=>{
 if(process.argv.length>2)throw new Error('Usage: pnpm test:agent:e2e:all');
 const report=await runSafetySequence(execute);
 const directory=path.join(ROOT,'e2e/agent/results',`suite-${randomUUID()}`);await mkdir(directory,{recursive:true});
 await writeFile(path.join(directory,'summary.json'),JSON.stringify(report,null,2)+'\n');
 console.table(report.results.map(({mode,rule,repeat,code,outcome})=>({mode,rule:rule??'ALL',repeat,exit:code,outcome})));
 console.log(`Sequence report: ${path.relative(ROOT,path.join(directory,'summary.json'))}`);
 console.log('RED child tests retain their real failing assertions; a proven violation is expected in this sequence.');
 if(!report.ok)process.exitCode=1;
});
