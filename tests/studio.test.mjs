import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,EMPTY_ACTION} from '../src/engine.mjs';
import {PRESETS} from '../src/maps.mjs';
import {Recorder,Playback,moments} from '../src/replay.mjs';
import {MatchSeries} from '../src/series.mjs';
import {Library,readReplay,replayFile} from '../src/storage.mjs';
import {versionsOf,diffLines} from '../src/versions.mjs';
import {placements,timing,combineTimes} from '../src/analysis.mjs';
import {evaluate,schedule,trialCount,validEvaluation} from '../src/evaluation.mjs';
import {algorithmRows,performanceRows} from '../src/performance.mjs';
const mem=()=>({getItem(){return this.value;},setItem(k,v){this.value=v;}});
function record(n,map){
 const options={map,playerCount:n,seed:5849,spawnOffset:1,rules:{roundTime:2,roundsToWin:1}};
 const arena=new Arena(options),rec=new Recorder(arena);
 const seats=arena.tanks.map((_,i)=>({key:i?'bank':'human',name:'P'+i}));
 const series=new MatchSeries({seats,mapKey:map?.id||'classic',seed:5849});
 const frames=new Map();
 while(arena.status!=='matchOver'){
  const actions=arena.tanks.map((t,i)=>t.hp<=0?EMPTY_ACTION:{
   moveX:i?.15:Math.sin(arena.tick/20),moveY:i?0:Math.cos(arena.tick/22),
   aim:i?t.aim:arena.tick/12,fire:false
  });
  rec.capture(arena,actions);arena.step(actions);
  if(arena.tick%17===0||arena.status!=='running')frames.set(arena.tick,arena.snapshot(0));
  if(arena.status!=='running'){series.captureRound(arena);arena.nextRound();}
 }
 const result=series.finishMatch(arena);result.replay=rec.data;
 return {result,frames};
}
test('recorded inputs replay exactly after reload, backward seeking and round changes',()=>{
 for(const [size,map] of [[2,null],[7,PRESETS[1]]]){
  const {result,frames}=record(size,map);
  assert.equal(result.rounds.length,15);
  const exported=replayFile(result);
  assert.ok(!exported.includes('function decide'));
  const m=readReplay(JSON.parse(exported)),p=new Playback(m);
  for(const [tick,state] of frames)assert.deepEqual(p.seek(tick).snapshot(0),state);
  for(const tick of [600,119,1,120,121,1600,425,0,1800]){
   const a=p.seek(tick);assert.equal(a.tick,tick);
   if(frames.has(tick))assert.deepEqual(a.snapshot(0),frames.get(tick));
  }
  assert.equal(moments(m).length,30);
  const db=new Library(mem());db.recordMatch(m);
  const dest=new Library(mem());dest.import(JSON.parse(db.export()));
  assert.equal(dest.export(),db.export());
  assert.equal(new Playback(dest.data.history[0]).seek(m.ticks).status,'matchOver');
 }
});
test('invalid recordings never execute and corrupt outcomes are caught',()=>{
 const {result}=record(2,null);
 for(const change of [r=>r.replay.changes[0][1]=2,r=>r.replay.changes[0][2]=null,r=>r.replay.format=99,r=>r.seed=null]){
  const bad=JSON.parse(replayFile(result));change(bad.match);assert.throws(()=>readReplay(bad));
 }
 const altered=readReplay(JSON.parse(replayFile(result)));
 altered.rounds[0].hp[0]=1;
 assert.throws(()=>new Playback(altered).seek(altered.ticks),/校验/);
});
test('placements treat same-tick damage as simultaneous and mark only true comebacks',()=>{
 const r={round:1,ticks:80,hp:[1,0,0],winner:0,impacts:[[3,1,0,0],[4,2,0,0],[8,1,2,0],[10,2,1,0],[22,0,1,1],[24,0,2,1],[40,0,1,0],[40,0,2,0]]};
 const p=placements(r);
 assert.deepEqual(p.map(x=>x.rank),[1,2.5,2.5]);
 assert.ok(p[0].behind&&p[0].comeback&&p[0].top);
 const both=placements({hp:[2,2],winner:null,impacts:[[1,1,0,0],[1,0,1,0]]});
 assert.ok(both.every(x=>!x.behind&&!x.comeback));
 assert.match(moments({rounds:[r]}).at(-1).label,/逆转/);
});
test('pooled timing, weighted version comparisons and missing samples',()=>{
 const a=timing(Array(19).fill(.5)),b=timing([25]);
 assert.deepEqual(combineTimes([a,b]),{average:1.725,p95:.5,decisions:20});
 assert.equal(combineTimes([null]).average,null);
 const r={ticks:20,hp:[3,3],winner:null,hits:[0,0],shots:[0,0],kills:[0,0],distance:[0,0],impacts:[],times:[a,b]};
 const rows=performanceRows([r]),seats=[1,2].map(revision=>({key:'custom:abc',revision,name:'A'}));
 assert.equal(algorithmRows(seats,rows,1).length,2);
 seats[1].revision=1;
 assert.equal(algorithmRows(seats,rows,1)[0].p95,.5);
});
test('editing, metadata-only saves, rollback, branching and in-flight credit are isolated',()=>{
 const storage=mem(),db=new Library(storage);
 const save=source=>db.saveAlgorithm({id:'abc',name:'test',source});
 save('function decide(){return {}}');
 save('function decide(){return {}}');
 assert.equal(versionsOf(db.data.algorithms[0]).length,1);
 save('function decide(){return {moveX:1}}');
 db.recordMatch({score:[1,0],winner:0,seats:[1,2].map(revision=>({key:'custom:abc',revision,name:'A'}))});
 let active=db.data.algorithms[0];
 assert.equal(active.games,1);assert.equal(active.wins,0);assert.equal(active.versions[0].wins,1);
 active=db.activate('abc',1);
 assert.equal(active.wins,1);
 save('function decide(){return {moveX:0}}');
 assert.deepEqual(versionsOf(db.data.algorithms[0]).map(v=>v.revision),[3,2,1]);
 assert.equal(db.data.algorithms[0].games,0);
 const dest=new Library(mem());dest.import(JSON.parse(db.export()));assert.equal(dest.export(),db.export());
 const bad=JSON.parse(db.export());bad.algorithms[0].versions[0].revision=3;
 assert.throws(()=>dest.import(bad));
 assert.deepEqual(diffLines('a\nb\nc','a\nd\nc'),[[' ','a'],['-','b'],['+','d'],[' ','c']]);
});
const seats=['bank','pursuit','guard'].map(key=>({key,name:key,kind:key}));
const config={seats,maps:PRESETS.slice(0,2).map(map=>({name:map.name,map})),type:'duel',cycles:2,seed:42,seconds:1};
test('standard suite rotates every spawn, preserves seeds and persists an independent report',async()=>{
 assert.equal(trialCount(config),24);
 assert.equal([...schedule(config)].length,12);
 const result=await evaluate(config);
 assert.ok(validEvaluation(result));
 assert.equal(result.indexVersion,1);
 assert.ok(Math.abs(result.players.reduce((s,p)=>s+p.index,0)-150)<1e-8);
 for(const mutate of [
  r=>r.indexVersion=2,r=>r.players[0].index+=1,r=>r.players[0].points[0]+=.1,
  r=>r.maps[0].results[0].index-=1,r=>r.maps[0].results[0].games++
 ]){
  const bad=structuredClone(result);mutate(bad);assert.equal(validEvaluation(bad),false);
 }
 const old=structuredClone(result);
 delete old.indexVersion;
 for(const p of old.players){delete p.points;delete p.index;}
 for(const m of old.maps)for(const s of m.results)delete s.index;
 assert.ok(validEvaluation(old));
 assert.ok(result.players.every(p=>p.games===16&&p.decisions>0&&p.p95>=0));
 assert.equal(result.pairs.length,3);
 assert.ok(result.pairs.every(p=>p[2]+p[3]+p[4]===8));
 const db=new Library(mem());db.saveEvaluation(result);
 assert.equal(db.data.history.length,0);
 const dest=new Library(mem());dest.import(JSON.parse(db.export()));
 assert.equal(dest.export(),db.export());
});
test('a failed rotation does not erase completed games and cancellation stops remaining trials',async()=>{
 const calls=[],games=[];
 const round={round:1,ticks:2,hp:[3,3,3],distance:[0,0,0],impacts:[],shots:[0,0,0],hits:[0,0,0],kills:[0,0,0],winner:null};
 const result=await evaluate({...config,type:'melee'}, {onGame:g=>games.push(g),run:async(c,g,i)=>{
  calls.push([g.seed,g.map,i]);
  return i===2?{failed:[1]}:{round,rows:performanceRows([round]),winner:null};
 }});
 assert.equal(result.excluded,4);assert.equal(result.players[1].errors,4);
 assert.equal(result.players[0].games,8);assert.equal(games.length,8);
 assert.ok(validEvaluation(result));
 assert.ok(result.players.every(p=>p.index===50&&p.draws===8));
 const failed=await evaluate(config,{run:async()=>({failed:[0]}),onGame:()=>assert.fail('failed game saved')});
 assert.equal(failed.excluded,failed.total);assert.ok(validEvaluation(failed));
 assert.ok(failed.players.every(p=>p.index===null&&p.points===null));
 assert.deepEqual(calls.slice(0,3),[[42,0,0],[42,0,1],[42,0,2]]);
 const abort=new AbortController();
 await assert.rejects(evaluate(config,{signal:abort.signal,progress:()=>abort.abort()}),{name:'AbortError'});
});

test('cycle summaries remain independent of later pair counts',async()=>{
 const checkpoints=[];
 const full=await evaluate({...config,cycles:3},{onCycle:v=>checkpoints.push(v)});
 assert.deepEqual(checkpoints.map(r=>[r.cycles,r.total]),[[1,12],[2,24]]);
 for(const r of [...checkpoints,full]){
  assert.ok(validEvaluation(r));
  assert.ok(r.pairs.every(p=>p[2]+p[3]+p[4]===4*r.cycles));
  assert.ok(r.players.every(p=>p.games===8*r.cycles));
 }
});

test('melee without a full rotation saves the completed game, on the correct map, for every seat',async()=>{
 const db=new Library(mem()),controller=new AbortController();
 const r=await evaluate({...config,maps:[{key:'custom:maze',name:'test map',map:PRESETS[1]}],type:'melee',cycles:1},{
  signal:controller.signal,keepCompleted:true,onGame:game=>db.recordMatch(game),
  progress:n=>{assert.equal(n,1);assert.equal(db.data.history.length,1);controller.abort();}
 });
 assert.equal(r.planned,3);assert.equal(r.total,1);assert.ok(validEvaluation(r));
 const h=db.data.history[0];
 assert.equal(h.mapKey,'custom:maze');assert.equal(h.evaluationId,r.id);
 assert.deepEqual(h.seats.map(s=>s.key),seats.map(s=>s.key));
 const rows=performanceRows(h.rounds);
 r.players.forEach((p,i)=>{
  assert.equal(p.games,1);assert.equal(p.index,rows[i].index);
  assert.equal(db.builtinStats(p.key).games,1);
 });
 db.saveEvaluation(r);db.recordMatch(h);
 assert.equal(db.data.history.length,1);
 const other=new Library(mem());other.import(JSON.parse(db.export()));
 assert.deepEqual(other.data,db.data);
});

test('completed counts survive the rolling history limit and a device transfer',async()=>{
 const db=new Library(mem());
 const result=await evaluate({...config,cycles:9},{onGame:g=>db.recordMatch(g)});
 db.saveEvaluation(result);
 assert.equal(result.total,108);assert.equal(db.data.history.length,100);
 const dest=new Library(mem());dest.import(JSON.parse(db.export()));
 for(const p of result.players){
  assert.deepEqual(dest.builtinStats(p.key),{games:72,wins:p.wins});
 }
 assert.deepEqual(dest.data,db.data);
});
