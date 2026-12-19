import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,EMPTY_ACTION} from '../src/engine.mjs';
import {Recorder,Playback,moments} from '../src/replay.mjs';
import {MatchSeries} from '../src/series.mjs';
import {Library,readReplay,replayFile,validateBackup} from '../src/storage.mjs';
import {modes,competition,statsByMode,validCompetition} from '../src/modes.mjs';
import {historyRatings,roundPoints} from '../src/rating.mjs';
import {modeRanking,filterHistory} from '../src/archive.mjs';
import {roundCsvRows,performanceRows} from '../src/performance.mjs';
import {bots} from '../src/bots.mjs';
import {PRESETS,blankMap} from '../src/maps.mjs';
import {pointFree} from '../src/navigation.mjs';

const library=()=>new Library({getItem(){return this.data},setItem(k,v){this.data=v}});
const make=(mode,n=2,opts={},rules={})=>new Arena({competition:{mode,...opts},map:blankMap(),playerCount:n,rules:{roundsToWin:1,roundTime:30,...rules}});
function step(a,count){for(let i=0;i<count;i++)a.step();}
function out(a,id,owner){
 const t=a.tanks[id];t.hp=1;
 a.bullets.push({id:99,x:t.x,y:t.y,vx:1,vy:0,bounces:1,owner,life:1});
 a.step();
}
function game(mode,n=4,roundsToWin=1){
 const seats=Array.from({length:n},(_,i)=>({key:Object.keys(bots)[i%3],name:'A'+i}));
 const a=new Arena({playerCount:n,competition:{mode},seed:144,rules:{roundTime:30,roundsToWin}});
 const rec=new Recorder(a),series=new MatchSeries({seats,mapKey:'classic',seed:a.seed});
 let actions;
 function next(){
  a.nextRound();
  while(a.status==='running'){
   if(a.roundTick%6===0)actions=seats.map((s,i)=>a.tanks[i].hp?bots[s.key](a.snapshot(i)):EMPTY_ACTION);
   rec.capture(a,actions);a.step(actions);
  }
  const h=series.captureRound(a)??series.finishMatch(a);
  h.replay=structuredClone(rec.data);
  return h;
 }
 return {a,series,next};
}
for(const mode of Object.keys(modes).slice(1))test(mode+' · full game, scoring, playback rewind and backup',()=>{
 const {next,a}=game(mode,mode==='survival'?1:4),db=library();
 let h=next();
 while(h.partial){assert.ok(h.rounds.length<15);assert.equal(h.rounds.at(-1).winner,null);h=next();}
 assert.equal(a.status,'matchOver');assert.ok(h.rounds.every(r=>r.ticks<=2400));
 const saved=db.recordMatch(h);
 assert.ok(saved?.replay);
 assert.deepEqual(saved.rounds,h.rounds);
 const rated=historyRatings([saved]);
 assert.ok(rated.size>0);
 const parts=roundPoints(saved.rounds[0]).filter(Boolean);
 assert.ok(parts.length>0&&parts.every(p=>p.length===5));
 if(mode!=='survival')assert.ok(Math.abs(parts.flat().reduce((a,b)=>a+b,0)/parts.length-50)<1e-8);
 assert.equal(filterHistory([saved],{game:'classic'}).length,0);
 const rows=performanceRows(saved.rounds);
 assert.ok(rows.every(p=>statsByMode[mode].every(k=>Number.isFinite(p[k==='points'?'objectivePoints':k]))));
 rows.forEach((p,i)=>{
  if(p.entries===0){assert.equal(p.index,null);assert.equal(p.rated,0);return;}
  assert.ok(Number.isFinite(p.index)&&p.index>=0&&p.index<=100);
  const played=saved.rounds.map(r=>roundPoints(r)[i]).filter(Boolean);
  assert.equal(p.rated,played.length);
  assert.ok(p.points.every((v,j)=>Math.abs(v-played.reduce((n,x)=>n+x[j],0)/played.length)<1e-8));
 });
 assert.ok(modeRanking([saved],mode).length);
 assert.equal(rows.reduce((n,p)=>n+p.received,0),h.rounds.reduce((n,r)=>n+r.impacts.length,0));
 assert.ok(rows.every((p,i)=>p.alive===h.rounds.reduce((n,r)=>n+r.game.stats[i].alive,0)&&p.net===p.hits-p.received));
 const csv=roundCsvRows(saved);assert.ok(csv.every(row=>row.length===csv[0].length));
 assert.equal(db.recordMatch(h),undefined);
 const fresh=library();fresh.import(JSON.parse(db.export()));
 assert.deepEqual(historyRatings(fresh.data.history),rated);
 assert.deepEqual(fresh.data,db.data);
 const player=new Playback(readReplay(JSON.parse(replayFile(fresh.data.history[0]))));
 assert.ok(moments(saved).length>=2);
 for(const tick of [h.ticks,Math.floor(h.ticks*.7),5,h.ticks])assert.equal(player.seek(tick).tick,tick);
 assert.deepEqual(player.arena.game,a.game);
 const broken=JSON.parse(db.export());broken.history[0].rounds[0].game.stats[0].alive=-1;
 assert.throws(()=>validateBackup(broken));
});
test('zone ownership, contention, handoff and full score',()=>{
 const a=make('control',2,{target:3}),p=a.game.zones[0];
 a.tanks[0].x=p.x-18;a.tanks[0].y=p.y;step(a,120);
 assert.equal(p.owner,0);
 a.tanks[1].x=p.x+18;a.tanks[1].y=p.y;step(a,40);
 assert.ok(p.contested);assert.equal(a.game.groups[0].score,1);
 a.tanks[0].x=100;step(a,120);assert.equal(p.owner,1);step(a,180);
 assert.equal(a.winner,1);
});
test('multiple sites are independent and award team credit once',()=>{
 const a=make('domination',4,{points:3,teams:[0,0,1,1]});
 const [p,q]=a.game.zones;
 for(const [i,z] of [p,p,q].entries())Object.assign(a.tanks[i],{x:z.x+i*36,y:z.y});
 a.tanks[2].x=q.x;step(a,179);
 assert.equal(p.owner,0);assert.equal(q.owner,1);
 assert.deepEqual(a.game.groups.map(g=>g.score),[60,60]);
 assert.equal(a.game.stats[0].points,30);
});
test('tie has a bounded overtime and a new leader can win in it',()=>{
 const a=make('crown');step(a,1800);assert.equal(a.game.extra,10);
 a.game.crown.x=a.tanks[1].x;a.game.crown.y=a.tanks[1].y;step(a,59);
 assert.equal(a.status,'running');assert.equal(a.game.groups[1].score,59);
 a.step();assert.equal(a.winner,1);
 const b=make('respawn');step(b,2400);assert.equal(b.status,'roundOver');assert.equal(b.roundWinner,null);
});
test('tied pickups use seeded choice, holder drops, respawns with grace',()=>{
 const a=make('crown',2,{delay:1}),p=a.game.crown;
 for(const t of a.tanks)Object.assign(t,{x:p.x+(t.id?18:-18),y:p.y});
 a.step();const id=p.holder;assert.notEqual(id,null);
 a.tanks[1-id].x=100;out(a,id,1-id);assert.equal(p.holder,null);
 step(a,59);assert.equal(a.tanks[id].hp,0);a.step();
 assert.equal(a.tanks[id].hp,3);assert.ok(a.tanks[id].shield);
});
test('resource density controls initial sites, supply timing and saturation in untimed games',()=>{
 for(const [density,initial,interval,limit] of [[.25,2,480,12],[.5,4,240,24],[1,8,120,48],[2,16,60,48],[4,32,30,48]]){
  const a=make('resource',4,{density},{roundTime:0}),o=a.game;
  assert.equal(a.snapshot(0).objective.config.density,density);
  assert.equal(o.resources.length,initial);
  step(a,interval-1);assert.equal(o.resources.length,initial);
  a.step();assert.equal(o.resources.length,initial+1);
  assert.deepEqual(o.log,[[interval,'资源刷新']]);
  step(a,(limit-initial+1)*interval);assert.equal(o.resources.length,limit);
  for(const [i,p] of o.resources.entries()){
   assert.ok(o.bases.every(b=>Math.hypot(p.x-b.x,p.y-b.y)>85));
   assert.ok(o.resources.slice(0,i).every(q=>Math.hypot(p.x-q.x,p.y-q.y)>50));
   assert.ok([1,2,3].includes(p.value));
  }
  o.resources.pop();step(a,interval);assert.equal(o.resources.length,limit);
  a.tanks[0].cargo=2;out(a,0,1);
  assert.equal(o.resources.length,limit+1,'drops still appear when supply is paused');
  assert.equal(o.resources.at(-1).value,2);
 }
});

test('new and legacy resource rules survive backup, lineup, replay, rewind and validation',()=>{
 for(const density of [0,-1,.75,8,'2',NaN,Infinity,null])assert.throws(()=>competition({mode:'resource',density},2));
 const legacy={mode:'resource',target:15,delay:3,capacity:5};
 assert.ok(validCompetition(legacy,2));
 assert.equal(validCompetition({...legacy,density:2,extra:true},2),false);
 assert.equal(validCompetition({...competition({mode:'crown'},2),density:2},2),false);
 for(const density of [1,4]){
  const a=make('resource',2,{density}),rec=new Recorder(a);
  const seats=[{name:'A',key:'bank'},{name:'B',key:'guard'}],series=new MatchSeries({seats,mapKey:'classic'});
  while(a.status==='running'){rec.capture(a,[{},{}]);a.step();}
  const h=series.captureRound(a);h.replay=rec.data;
  if(density===1)delete h.competition.density;
  const db=library(),config=h.competition;
  db.settings({modeBook:{active:'resource',pages:{resource:{config,wins:1,roundTime:30}}}});
  db.saveLineups([{competition:config,name:'test',mapKey:'classic',seats:['bank','guard'],spawnOffset:0,seed:1,wins:1,roundTime:30,batch:1}]);
  db.recordMatch(h);
  const archive=JSON.parse(db.export());assert.deepEqual(validateBackup(archive),archive);
  const file=JSON.parse(replayFile(archive.history[0]));
  const match=readReplay(file),player=new Playback(match);
  assert.deepEqual(match.competition,config);
  assert.equal(player.arena.competition.density,density);
  assert.deepEqual(player.seek(h.ticks).game,a.game);
  assert.equal(player.seek(0).game.resources.length,4*density);
  assert.equal(player.seek(h.ticks).status,'roundOver');
  file.match.competition.density=0;
  assert.throws(()=>readReplay(file));
  archive.settings.modeBook.pages.resource.config.density=3;
  assert.throws(()=>validateBackup(archive));
 }
});

test('resource capacity, base delivery and lost cargo',()=>{
 const a=make('resource',2,{capacity:2}),o=a.game,t=a.tanks[0];
 Object.assign(t,{x:500,y:200});o.resources=[{x:500,y:200,value:3}];a.step();
 assert.equal(t.cargo,2);assert.equal(o.resources[0].value,1);
 Object.assign(t,{x:o.bases[0].x,y:o.bases[0].y});a.step();assert.equal(o.groups[0].score,2);
 Object.assign(t,{x:500,y:200});a.step();out(a,0,1);assert.equal(o.stats[0].lost,1);
 assert.equal(o.resources.at(-1).value,1);
});
test('team protection, frozen snapshots and private next-frame radio',()=>{
 const a=make('team',4,{radio:true});
 a.step([{message:'a'.repeat(50)}]);step(a,5);
 const s=a.snapshot(2);assert.equal(s.allies[0].id,0);assert.deepEqual(s.opponents.map(t=>t.id),[1,3]);
 assert.equal(s.objective.messages[0].text.length,32);assert.equal(a.snapshot(1).objective.messages.length,0);
 s.objective.scores[0].score=900;assert.notEqual(a.game.groups[0].score,900);
 out(a,2,0);assert.equal(a.tanks[2].hp,1);out(a,1,2);out(a,3,2);
 assert.deepEqual(a.score,[1,0,1,0]);
});
test('relay does not deploy reserves early or reset the survivor',()=>{
 const a=make('relay',6);
 assert.equal(a.snapshot(0).tanks.length,2);a.tanks[0].hp=2;
 for(const id of [1,3,5]){
  assert.equal(a.tanks[id].hp,3);a.tanks[id].shield=0;out(a,id,0);
  assert.equal(a.tanks[0].hp,2);
 }
 assert.equal(a.winner,0);assert.equal(a.game.stats[0].streak,3);
});
test('zone contracts, penalizes time outside and has a reachable final center',()=>{
 const a=make('zone'),o=a.game,size=o.ring.radius;
 step(a,1200);assert.ok(o.ring.radius<size);assert.ok(o.stats[0].outside>0);
 assert.ok(pointFree(a.map,o.rings.at(-1),17));
});
test('survival ramps up, caps entities and reproduces a solo loss',()=>{
 const a=make('survival',1),b=make('survival',1);step(a,600);step(b,600);
 assert.deepEqual(a.game,b.game);assert.equal(a.winner,null);assert.equal(a.status,'matchOver');
 const c=make('survival',30,{}, {health:30});step(c,620);assert.equal(c.game.wave,2);assert.ok(c.game.dangers.length<=24);
});
test('new match checkpoints grow monotonically and remain playable after stop',()=>{
 const {next,series}=game('team',4,3),db=library(),first=next();
 db.recordMatch(first);const second=next();db.recordMatch(second);series.stop();
 assert.equal(db.recordMatch(first),undefined);assert.equal(db.data.history.length,1);
 const h=db.data.history[0];assert.ok(h.partial);assert.equal(h.rounds.length,2);
 assert.equal(new Playback(h).seek(h.ticks).status,'roundOver');
});
test('map and settings validation, many seats, roster and settings round trip',()=>{
 const map=blankMap();map.walls.push({x:550,y:0,w:45,h:map.height});
 assert.throws(()=>new Arena({map,competition:{mode:'control'}}),/通行/);
 assert.throws(()=>competition({mode:'team',teams:[0,0]},2));
 assert.throws(()=>competition({mode:'domination',points:999},2));
 for(const map of PRESETS){
  const a=new Arena({map,competition:{mode:'domination',points:5},playerCount:40});
  assert.ok(a.game.zones.every(z=>pointFree(a.map,z,17)));
  step(a,80);
 }
 const db=library(),config=competition({mode:'relay',radio:true},6);
 db.settings({modeBook:{active:'relay',pages:{relay:{config,wins:1,roundTime:95}}}});
 db.saveLineups([{competition:config,name:'relay',mapKey:'classic',seats:Array(6).fill('bank'),spawnOffset:0,seed:1,wins:1,roundTime:95,batch:1}]);
 assert.deepEqual(validateBackup(JSON.parse(db.export())),db.data);
});

test('enabled radio survives JSON, seek and rewind, private to teammates',()=>{
 const a=make('team',4,{radio:true}),rec=new Recorder(a);
 const series=new MatchSeries({seats:a.tanks.map(t=>({name:'A'+t.id,key:'bank'})),mapKey:'classic',seed:1});
 while(a.status==='running'){
  const actions=a.tanks.map(t=>({message:t.id+':'+Math.floor(a.tick/6)}));
  rec.capture(a,actions);a.step(actions);
 }
 const h=series.captureRound(a);assert.ok(h.partial);h.replay=rec.data;
 const p=new Playback(readReplay(JSON.parse(replayFile(h))));
 for(const k of [1800,600,1200]){
  const v=p.seek(k);
  assert.deepEqual(v.snapshot(0).objective.messages,[{from:2,text:'2:'+(k/6-1)}]);
 }
});
test('independent long scoring games bound world state, preserve draws and never credit reserves',()=>{
 for(const mode of ['crown','resource','control','respawn']){
  const a=make(mode,6,{target:999},{roundTime:150});
  step(a,9600);
  assert.equal(a.status,'roundOver');assert.equal(a.roundWinner,null);
  assert.ok(a.game.log.length<=512&&a.game.pool.length<=640&&(a.game.resources?.length??0)<=64);
 }
 const a=make('relay',6);step(a,1800);
 const s=new MatchSeries({seats:a.tanks.map(t=>({key:'s'+t.id,name:'s'+t.id}))});
 assert.equal(modeRanking([s.captureRound(a)],'relay').length,2);
});
test('simultaneous eliminations tie without awarding a seat-order win',()=>{
 const a=make('respawn',2,{target:1});
 for(const t of a.tanks){
  t.hp=1;
  a.bullets.push({id:20+t.id,x:t.x,y:t.y,vx:2,vy:0,bounces:0,owner:1-t.id,life:1});
 }
 a.step();assert.equal(a.status,'running');assert.deepEqual(a.game.groups.map(g=>g.score),[1,1]);
 step(a,2400);assert.equal(a.winner,null);
});
test('on a giant map all three styles perform objective work and keep moving',async()=>{
 const {simulateMatch}=await import('../src/simulate.mjs');
 for(const mode of ['resource','domination','crown','control']){
  const sim=simulateMatch([...Object.values(bots),bots.bank],{map:PRESETS[3],competition:{mode},rules:{roundTime:30,roundsToWin:1}});
  const r=sim.rounds[0];assert.ok(r.distance.every(d=>d>150),mode);
  assert.ok(r.game.scores.some(v=>v>0),mode);
  if(mode==='domination')assert.ok(r.game.scores.filter(v=>v>0).length>=2);
 }
});
