import test from 'node:test';
import assert from 'node:assert/strict';
import {workerFactory} from '../scripts/eval-node.mjs';
import {parallelism} from '../src/evaluation-pool.mjs';
import {evaluate,validEvaluation} from '../src/evaluation.mjs';
import {PRESETS} from '../src/maps.mjs';
import {Playback} from '../src/replay.mjs';

const seats=['bank','pursuit','guard'].map(kind=>({key:kind,kind,name:kind}));
const plan={type:'duel',seconds:2,cycles:1,seed:5849,parallel:3,seats,recordReplay:true,
 maps:[{name:'classic',key:'classic',map:null},{name:PRESETS[2].name,key:'maze',map:PRESETS[2]}]};
const num=m=>Number(m.id.split('-').at(-1));
const clean=games=>games.sort((a,b)=>num(a)-num(b)).map(({id,evaluationId,rounds,...m})=>({...m,rounds:rounds.map(({times,...r})=>r)}));

test('automatic parallelism leaves CPU capacity for custom workers and respects short schedules',()=>{
 assert.equal(parallelism(plan,2,16),2);
 assert.equal(parallelism({...plan,parallel:0},120,16),4);
 assert.equal(parallelism({...plan,parallel:0},120,1),1);
 const custom=seats.map(s=>({...s,kind:'custom'}));
 assert.equal(parallelism({...plan,seats:custom,parallel:0},36,8),2);
 assert.equal(parallelism({...plan,parallel:200},90,16),8);
 assert.equal(parallelism({...plan,parallel:8,type:'melee',seats:Array(32).fill(custom[0])},100,32),1);
});
for(const type of ['duel','melee'])test(type+' runs the real module workers and retains every action, round and spawn',async()=>{
 const a=[],b=[],counts=[];
 const serial=await evaluate({...plan,type,parallel:1},{onGame:g=>a.push(g)});
 const parallel=await evaluate({...plan,type},{workerFactory,onGame:g=>b.push(g),onParallelism:n=>assert.equal(n,3),progress:n=>counts.push(n)});
 assert.ok(validEvaluation(parallel));
 assert.equal(parallel.excluded,0);
 assert.deepEqual(parallel.pairs,serial.pairs);
 assert.deepEqual(counts,Array.from({length:serial.total},(_,i)=>i+1));
 assert.equal(new Set(b.map(g=>g.id)).size,serial.total);
 assert.deepEqual(clean(a),clean(b));
 for(const g of b)assert.equal(new Playback(g).seek(g.ticks).status,'matchOver');
 parallel.players.forEach((p,i)=>{
  assert.equal(p.games,serial.players[i].games);
  assert.ok(Math.abs(p.index-serial.players[i].index)<1e-9);
 });
});
test('each parallel game starts fresh custom workers and maps failures to the correct original seat',async()=>{
 const source='let n=0; function decide(s){if(s.tick!==6*n++)throw Error("state leaked");return {}}';
 const bots=seats.map((s,i)=>({...s,kind:'custom',source:i===1?'function decide(){throw Error("failed")}':source}));
 const games=[];
 const r=await evaluate({...plan,seconds:1,maps:plan.maps.slice(0,1),seats:bots,parallel:2},
  {workerFactory,onParallelism:n=>assert.equal(n,2),onGame:g=>games.push(g)});
 assert.ok(validEvaluation(r));
 assert.equal(r.total,6);assert.equal(r.excluded,4);
 assert.deepEqual(r.players.map(p=>p.errors),[0,4,0]);
 assert.deepEqual(r.players.map(p=>p.games),[2,0,2]);
 assert.ok(games.every(g=>g.seats[1].key===seats[2].key));
});

// A controlled completion order makes race and cancellation tests independent of CPU speed.
function manual(){
 const jobs=[],workers=[];
 function create(){
  const w={postMessage:m=>jobs.push([w,m]),terminate(){w.closed=true;}};
  workers.push(w);queueMicrotask(()=>w.onmessage({data:{ready:true,nested:true}}));
  return w;
 }
 function finish(i){
  const [w,{block}]=jobs[i];
  const round={ticks:10,round:1,seed:block.seed,winner:null,hp:[3,3],shots:[0,0],hits:[0,0],kills:[0,0],impacts:[],distance:[0,0]};
  w.onmessage({data:{result:{round,winner:null}}});
 }
 return {jobs,workers,create,finish};
}
const turn=()=>new Promise(resolve=>setImmediate(resolve));
test('out-of-order completion writes immediately, bounds in-flight work and stops without late credits',async()=>{
 const m=manual(),games=[],abort=new AbortController();
 const running=evaluate(plan,{workerFactory:m.create,signal:abort.signal,keepCompleted:true,onGame:g=>games.push(g)});
 await turn();assert.equal(m.jobs.length,3);
 m.finish(2);await turn();
 assert.equal(m.jobs.length,4);assert.deepEqual(games.map(num),[3]);
 abort.abort();const r=await running;
 assert.equal(r.total,1);assert.equal(r.planned,12);assert.ok(validEvaluation(r));
 assert.ok(m.workers.every(w=>w.closed));
 m.finish(0);await turn();assert.equal(games.length,1);
});
test('pause drains active games, resume releases the next job, cycle callbacks see exact boundaries',async()=>{
 const m=manual(),cycles=[],games=[];
 let pause=false,release;
 const running=evaluate({...plan,maps:[plan.maps[0]],cycles:2},{
  workerFactory:m.create,isPaused:()=>pause,onGame:g=>games.push(g),onCycle:r=>cycles.push(r),
  beforeGame:()=>pause?new Promise(r=>release=r):undefined
 });
 await turn();pause=true;m.finish(1);await turn();
 assert.equal(m.jobs.length,3);assert.equal(release,undefined);
 m.finish(0);m.finish(2);await turn();assert.equal(games.length,3);assert.equal(m.jobs.length,3);
 pause=false;release();await turn();
 for(let n=3;n<12;n++){m.finish(n);await turn();}
 const result=await running;
 assert.equal(result.total,12);assert.equal(cycles.length,1);assert.equal(cycles[0].total,6);
 assert.deepEqual(games.map(num).sort((a,b)=>a-b),Array.from({length:12},(_,i)=>i+1));
});
test('a failed pool startup rolls back to serial execution without discarding or duplicating games',async()=>{
 const m=manual(),games=[];let n=0;
 const r=await evaluate({...plan,seconds:1,maps:[plan.maps[0]]},{
  workerFactory:()=>{if(n++)throw Error('module workers unavailable');return m.create();},
  onParallelism:n=>assert.equal(n,1),onGame:g=>games.push(g)
 });
 assert.equal(games.length,r.total);assert.equal(r.total,6);assert.ok(m.workers.every(w=>w.closed));
});
test('a storage error terminates the entire pool and is never retried as a simulation',async()=>{
 const m=manual();let attempts=0;
 const running=evaluate(plan,{workerFactory:m.create,onGame:()=>{attempts++;throw Error('quota');}});
 await turn();m.finish(0);
 await assert.rejects(running,/quota/);
 assert.equal(attempts,1);assert.ok(m.workers.every(w=>w.closed));
});
