import test from 'node:test';
import assert from 'node:assert/strict';
import {ChallengeArena,courses,challengeRules,densities,ranked,stars} from '../src/challenge.mjs';
import {ChallengeTape,challengeRecord,bestScores} from '../src/challenge-records.mjs';
import {Arena} from '../src/engine.mjs';
import {BotController,DecisionGate} from '../src/controller.mjs';
import {tacticalData,usesPro} from '../src/pro.mjs';
import {AI_PROMPT,PRO_PROMPT} from '../src/prompt.mjs';
import {LocalWorker} from '../scripts/eval-node.mjs';
import {Library,validateBackup} from '../src/storage.mjs';
import {validateMap} from '../src/maps.mjs';
import {analyzeConnectivity} from '../src/navigation.mjs';
const db=()=>new Library({getItem(){return this.data;},setItem(k,v){this.data=v;}});
function step(a,count){for(let i=0;i<count;i++)a.step();}
const seats=Array.from({length:16},(_,i)=>({key:['pursuit','bank','guard'][i%3],name:'A'+i}));

test('leaderboards separate rule sets and revisions, score sync as an ordered team',()=>{
 const c=challengeRules(),row=(ticks,revision)=>({key:'custom:a',revision,ticks,status:'clear'});
 const games=[{config:c,rows:[row(32,1)]},{config:c,rows:[row(40,1)]},{config:c,rows:[row(35,2)]},
  {config:{...c,turrets:12},rows:[row(100,1)]}];
 assert.deepEqual(bestScores(c,games).map(r=>r.ticks),[40,35]);
 const sync=challengeRules({course:'sync',players:2});
 const runs=[[100,1,2],[50,1,2],[60,2,1]].map(([t,a,b])=>({config:sync,rows:[row(t,a),row(t,b)]}));
 runs.push({config:sync,rows:[{...row(1,1),status:'timeout'},row(1,2)]});
 assert.deepEqual(bestScores(sync,runs).map(r=>r.ticks),[50,60]);
});

test('each skill course supports full rosters, seeded replay and independent settlement',()=>{
 for(const course in courses){
  const max=new ChallengeArena({course,level:2,players:16,seed:0});
  assert.equal(validateMap(max.map).spawns.length,16);
  assert.ok(analyzeConnectivity(max.map).connected,course);
  const a=new ChallengeArena({course,players:4,seconds:60});
  const controllers=seats.slice(0,4).map(s=>new BotController(s.key));
  const gate=new DecisionGate(controllers),tape=new ChallengeTape();
  while(a.status==='running'){
   const actions=gate.poll(a);tape.capture(a,actions);a.step(actions);
   assert.ok(a.tick<=3600);
  }
  assert.ok(a.results.every(r=>r.ticks>0&&r.status!=='running'));
  if(!courses[course].guns)assert.ok(a.results.some(r=>r.status==='clear'),course);
  const record=challengeRecord(a,seats,tape.changes),store=db();
  store.recordChallenge(record);
  const backup=validateBackup(JSON.parse(store.export()));
  assert.equal(backup.history.length,0);
  assert.equal(backup.challenges.length,1);
  const b=new ChallengeArena(backup.challenges[0].config),player=new ChallengeTape(backup.challenges[0].changes);
  for(let i=0;i<a.tick;i++)b.step(player.read(b.tick));
  assert.deepEqual(a.results,b.results);
  assert.deepEqual(a.tanks,b.tanks);
  assert.deepEqual(a.turrets,b.turrets);
  assert.deepEqual(a.bullets,b.bullets);
  controllers.forEach(c=>c.dispose());
 }
});
test('stationary turrets lock in advance, use neutral ricochets and independent survival clocks',()=>{
 for(const turrets of densities){
  const a=new ChallengeArena({turrets,players:2});
  assert.equal(a.turrets.length,turrets);
  const positions=a.turrets.map(g=>[g.x,g.y]);
  step(a,59);assert.equal(a.bullets.length,0);
  a.step([{fire:true},{fire:true}]);
  assert.equal(a.bullets.length,1);assert.equal(a.bullets[0].owner,-1);
  assert.equal(a.tanks[0].shots,0);
  step(a,2400);
  assert.equal(a.status,'matchOver');
  assert.ok(a.results.every(r=>r.status==='out'&&r.ticks<=a.tick));
  assert.equal(ranked(a.challenge,a.results)[0].ticks,a.tick);
  assert.deepEqual(a.turrets.map(g=>[g.x,g.y]),positions);
  assert.ok(a.impacts.every(hit=>hit[1]===-1));
 }
 assert.equal(stars({course:'dodge'},{ticks:1799}),2);
 assert.equal(stars({course:'dodge'},{ticks:1800}),3);
 const a=new ChallengeArena({seconds:30,overrides:{health:10,reloadTicks:360,bulletSpeed:120,maxBounces:0},turrets:2});
 assert.equal(a.timeLeft,30);
 assert.equal(new ChallengeArena({}).timeLeft,Infinity);
 assert.throws(()=>new Arena({playerCount:1}));
});
test('synchronized pads reset when a member leaves and route targets must be ordered',()=>{
 const a=new ChallengeArena({course:'sync',players:2});
 a.tanks.forEach(t=>Object.assign(t,a.target(t.id)));
 step(a,89);assert.equal(a.hold,89);
 a.tanks[1].x-=42;a.step();assert.equal(a.hold,0);
 Object.assign(a.tanks[1],a.target(1));step(a,90);
 assert.ok(a.results.every(r=>r.status==='clear'&&r.ticks===180));
 const b=new ChallengeArena({course:'route'});
 Object.assign(b.tanks[0],b.goals[3]);b.step();assert.equal(b.results[0].progress,0);
 for(const g of b.goals){Object.assign(b.tanks[0],g);b.step();}
 assert.equal(b.results[0].status,'clear');
});
test('fog, public snapshots and pro planning never grant hidden positions, full geometry or the seed',()=>{
 const a=new ChallengeArena({course:'fog',players:2});
 a.tanks[1].x=911;
 const s=a.snapshot(0);
 assert.equal(s.seed,null);assert.equal(s.map.spawns.length,0);
 assert.ok(s.map.walls.length<a.map.walls.length);
 assert.equal(s.tanks.length,1);assert.equal(s.opponent.id,-1);
 assert.equal(s.opponents.length,0);
 assert.deepEqual(tacticalData(s).rivals,[]);
 s.challenge.goal.x=0;assert.notEqual(a.target(0).x,0);
});
test('malformed rules, movement data and fabricated seats cannot enter a backup',()=>{
 for(const bad of [{players:0},{players:17},{course:'sync',players:1},{level:5},{turrets:15},{course:'constructor'},
  {seed:-1},{overrides:null},{overrides:{bulletSpeed:9999}},{overrides:{reloadTicks:0}},
  {overrides:{fire:'run()'}},{course:'route',overrides:{sight:120}}])assert.throws(()=>challengeRules(bad));
 const a=new ChallengeArena({course:'route',seconds:30});step(a,1800);
 assert.equal(a.results[0].status,'timeout');
 const d=db(),e=db(),record=challengeRecord(a,seats,[]);
 d.recordChallenge(record);const data=JSON.parse(d.export());
 e.import(data,{mode:'merge'});e.import(data,{mode:'merge'});
 assert.equal(e.data.challenges.length,1);
 for(const change of [[0,1,0,1],[0,0,4,0],[0,0,1,'x'],[1800,0,0,0]]){
  data.challenges[0].changes=[change];assert.throws(()=>validateBackup(data));
 }
 data.challenges[0].changes=[];data.challenges[0].rows[0].id=21;
 assert.throws(()=>validateBackup(data));
});

test('opt-in tactical observations predict ricochets and respect launch ownership',()=>{
 const a=new ChallengeArena({});const s=a.snapshot(0);
 s.bullets=[{id:7,owner:-1,x:380,y:300,vx:200,vy:0,life:3,bounces:0},
  {id:8,owner:0,x:930,y:300,vx:200,vy:0,life:2,bounces:0}];
 const p=tacticalData(s);
 assert.equal(p.exits.length,16);assert.equal(p.ready,false);
 assert.equal(p.projectiles[0].closest.at,.5);assert.ok(p.projectiles[0].closest.clearance<0);
 assert.equal(p.projectiles[1].path.length,2);
 assert.ok(p.projectiles[1].closest.at>=p.projectiles[1].path[1].start);
 assert.equal(usesPro('// @ricochet-pro\nfunction decide(){}'),true);
 assert.equal(usesPro('function decide(){} // @ricochet-pro'),false);
 assert.match(PRO_PROMPT,/@ricochet-pro/);assert.ok(PRO_PROMPT.includes(AI_PROMPT));
});
test('real worker scripts can opt in on all decision paths without changing old API v2 data',async t=>{
 const factory=()=>new LocalWorker(new URL('../src/bot-worker.js',import.meta.url));
 for(const pro of [false,true]){
  const source=(pro?'// @ricochet-pro\n':'')+
   'function decide(s){return {moveX:s.apiVersion===2&&Boolean(s.pro)==='+pro+'?1:-1,fire:s.pro?.ready,moveY:0}}';
  const c=new BotController('custom',source,assert.fail,{workerFactory:factory,timeout:1500});
  t.after(()=>c.dispose());
  assert.ok(await c.whenReady);
  for(const a of [new Arena(),new Arena({competition:{mode:'resource'}}),new ChallengeArena({course:'maze'})]){
   const s=a.snapshot(0),before=structuredClone(s);
   const act=await c.requestDecision(s);
   assert.equal(act.moveX,1);assert.equal(act.fire,pro&&!a.challenge);
   assert.deepEqual(s,before);
  }
 }
});
