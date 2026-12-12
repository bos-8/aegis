import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePdfRun} from '../../apps/web/src/lib/pdf-text.ts';

test('PDF normalization maps ligatures, emoji and combining marks to original DOM ranges',()=>{
 const input='A\ufb01😀e\u0301\u200b';const run=normalizePdfRun(input,10);
 assert.equal(run.text,'Afi😀é');assert.equal(run.start,10);assert.equal(run.end,15);
 assert.deepEqual(run.starts,[0,1,1,2,4]);assert.deepEqual(run.ends,[1,2,2,4,6]);
 for(let index=0;index<run.starts.length;index++)assert.ok(input.slice(run.starts[index],run.ends[index]).length>0);
});
