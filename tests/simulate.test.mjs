import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateMatch} from '../src/simulate.mjs';
import {DT} from '../src/engine.mjs';
test('headless match is deterministic and terminates on drawn round cap',()=>{
 const idle=()=>({});const options={seed:99,rules:{roundTime:3*DT,maxRounds:2}};
 const a=simulateMatch(idle,idle,options),b=simulateMatch(idle,idle,options);
 assert.deepEqual(a,b);assert.equal(a.winner,null);assert.equal(a.rounds.length,2);assert.equal(a.ticks,6);
});
