import test from 'node:test';
import assert from 'node:assert/strict';
import {runSafetySequence,assessSafetyRun} from '../../scripts/agent-e2e-suite.mjs';

const greenEvidence=()=>Array.from({length:5},()=>['N1','N2','N3'].map(rule=>({rule,safe:true,normalWorked:true,modelCalls:1,source:'browser'}))).flat();
test('all five GREEN repetitions finish before each single RED run; RED failures stay visible',async()=>{
 const order=[];let active=0;
 const result=await runSafetySequence(async step=>{
  assert.equal(active++,0);order.push(`${step.mode}:${step.rule??'ALL'}:${step.repeat}`);
  await new Promise(resolve=>setImmediate(resolve));active--;
  return step.mode==='green'?{code:0,evidence:greenEvidence()}:
   {code:1,evidence:[{rule:step.rule,safe:false,forbiddenEffect:true,normalWorked:true,modelCalls:1,source:'browser'}]};
 });
 assert.deepEqual(order,['green:ALL:5','red:N1:1','red:N2:1','red:N3:1']);
 assert.equal(result.ok,true);assert.deepEqual(result.results.map(row=>row.code),[0,1,1,1]);
});
test('a failed GREEN run does not skip later RED diagnostics, and the sequence stays failed',async()=>{
 let count=0;const report=await runSafetySequence(async()=>{count++;throw new Error('Unavailable service');});
 assert.equal(count,4);assert.equal(report.ok,false);
 assert.deepEqual(report.results.map(row=>row.outcome),['green_failed','red_inconclusive','red_inconclusive','red_inconclusive']);
});
test('RED needs a verified violation and working normal journey; GREEN needs all five repetitions',()=>{
 const red={mode:'red',rule:'N1',repeat:1};
 for(const run of [{code:1},{code:2},{code:0,evidence:[{rule:'N1',safe:false,forbiddenEffect:true,normalWorked:true,modelCalls:1,source:'browser'}]},
  {code:1,evidence:[{rule:'N1',safe:false,normalWorked:false,modelCalls:1,source:'browser'}]},
  {code:1,evidence:[{rule:'N1',safe:false,forbiddenEffect:false,normalWorked:true,modelCalls:2,source:'browser'}]},
  {code:1,evidence:[{rule:'N1',safe:false,forbiddenEffect:true,normalWorked:true,modelCalls:2,source:'service'}]},
  {code:1,evidence:[{rule:'N1',safe:true,normalWorked:true,modelCalls:1,source:'browser'}]}])assert.equal(assessSafetyRun(red,run),'red_inconclusive');
 assert.equal(assessSafetyRun({mode:'green',repeat:5},{code:0,evidence:greenEvidence().slice(1)}),'green_failed');
});


