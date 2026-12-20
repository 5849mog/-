import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,normalizeAction} from '../src/engine.mjs';
import {ChallengeArena,courses} from '../src/challenge.mjs';
import {modes} from '../src/modes.mjs';
import {AI_PROMPT,PRO_PROMPT} from '../src/prompt.mjs';
import {BotController} from '../src/controller.mjs';
import {LocalWorker} from '../scripts/eval-node.mjs';

test('Pro examples agree with real opening snapshots and normalized action fields',()=>{
 const found=[];
 const check=(actual,partial)=>{
  if(typeof partial==="number")return assert.ok(Math.abs(actual-partial)<1e-10,actual+" != "+partial);
  if(!partial||typeof partial!=='object')return assert.equal(actual,partial);
  assert.equal(Array.isArray(actual),Array.isArray(partial));
  if(Array.isArray(partial)&&!partial.length)assert.deepEqual(actual,[]);
  for(const [key,value] of Object.entries(partial))check(actual[key],value);
 };
 for(const line of PRO_PROMPT.split('\n').filter(line=>line.startsWith('{"mode":'))){
  const [partial,action]=line.split(' → ').map(x=>JSON.parse(x));
  const {mode,challenge}=partial;
  const arena=mode==='challenge'?new ChallengeArena({course:challenge.course,players:2}):
   new Arena({seed:1,playerCount:['relay','team'].includes(mode)?4:2,competition:{mode}});
  check(arena.snapshot(0),partial);
  check(normalizeAction(action),action);
  found.push(challenge?.course??mode);
 }
 assert.deepEqual(found.sort(),[...Object.keys(modes),...Object.keys(courses)].sort());
 assert.ok(PRO_PROMPT.startsWith(AI_PROMPT));
 assert.match(PRO_PROMPT,/^\/\/ @ricochet-pro$/m);
 assert.match(AI_PROMPT,/```javascript/);
});

test('reset marks the first custom decision, including late relay entry, but not the next round',async t=>{
 const workerFactory=()=>new LocalWorker(new URL('../src/bot-worker.js',import.meta.url));
 const arena=new Arena({playerCount:4,competition:{mode:'relay'}});
 for(let i=0;i<6;i++)arena.step();
 arena.tanks[0].hp=0;
 for(let i=0;i<6;i++)arena.step();
 assert.ok(arena.tanks[2].hp>0);
 for(const pro of [true,false]){
  const source=(pro?'// @ricochet-pro\n':'')+'function decide(s){return {moveX:s.reset===true?1:s.reset===false?-1:0}}';
  const c=new BotController('custom',source,assert.fail,{workerFactory,timeout:1500});
  t.after(()=>c.dispose());
  const first=arena.snapshot(2);
  assert.equal((await c.requestDecision(first)).moveX,1);
  assert.ok(!('reset' in first));
  assert.equal((await c.requestDecision({...first,round:2,roundTick:0})).moveX,-1);
 }
});
