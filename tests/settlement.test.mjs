import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Arena} from '../src/engine.mjs';
import {blankMap} from '../src/maps.mjs';
import {Recorder,Playback} from '../src/replay.mjs';
import {MatchSeries} from '../src/series.mjs';
import {Library,readReplay,replayFile,validateBackup} from '../src/storage.mjs';
import {modeHud} from '../src/mode-view.mjs';
import {scoreText} from '../src/modes.mjs';

const duel={...blankMap(),spawns:[{x:380,y:300},{x:580,y:300}]};
const create=(mode,opts={},rules={},playerCount=2)=>new Arena({
 competition:{mode,...opts},playerCount,map:playerCount>2?blankMap():duel,
 rules:{roundTime:30,roundsToWin:1,...rules}
});
function advance(a,n){
 for(let i=0;i<n;i++)a.step();
}
const crossfire=[{aim:0,fire:true},{aim:Math.PI,fire:true}];
const empty=[{},{}];
const db=()=>new Library({getItem(){return this.data;},setItem(k,v){this.data=v;}});
const series=()=>new MatchSeries({seats:[{name:'A',key:'bank'},{name:'B',key:'guard'}],mapKey:'classic'});

test('simultaneous target kills start exactly 600 ticks of overtime, even before regulation expires',()=>{
 const a=create('respawn',{target:1});
 for(let k=0;k<85;k++)a.step(k<60?crossfire:empty);
 assert.deepEqual(a.game.groups.map(g=>g.score),[1,1]);
 assert.equal(a.roundTick,85);
 assert.equal(a.snapshot(0).objective.overtime,10);
 assert.equal(a.snapshot(0).timeLeft,10);
 advance(a,599);
 assert.equal(a.status,'running');assert.equal(a.timeLeft,1/60);
 a.step();
 assert.equal(a.roundTick,685);
 assert.equal(a.timeLeft,0);assert.equal(a.status,'roundOver');assert.equal(a.roundWinner,null);
 assert.equal(a.game.log.filter(([,s])=>s.startsWith('加时')).length,1);
 a.nextRound();
 assert.equal(a.timeLeft,30);assert.equal(a.game.extra,0);assert.equal(a.roundTick,0);
 assert.deepEqual(a.score,[0,0]);
});

test('the same v0.19.1 recording still runs to tick 2400 and settles its single-round draw',()=>{
 const raw=JSON.parse(readFileSync(new URL('./fixtures/respawn-v0.19.1.json',import.meta.url)));
 const h=readReplay(raw),p=new Playback(h);
 assert.equal(p.seek(2400).status,'matchOver');
 assert.equal(p.seek(85).game.extra,10);
 assert.equal(p.seek(685).status,'running');
 assert.equal(p.seek(2400).winner,null);
 const library=db();library.recordMatch(h);
 assert.deepEqual(validateBackup(JSON.parse(library.export())),library.data);
});

test('one win means one actual win in every competitive mode, regardless of a first draw',()=>{
 for(const mode of ['classic','zone','team','relay','crown','control','domination','resource','respawn']){
  const a=create(mode);
  // Set up a tied last regulation frame, avoiding incidental pickups or zone damage.
  a.roundTick=1799;
  if(a.game?.crown)a.game.crown.x=50;
  a.step();
  if(a.competition?.target){
   assert.equal(a.timeLeft,10,mode);assert.equal(a.status,'running',mode);
   if(a.game.crown)a.game.crown.idle=0;
   advance(a,600);
  }
  assert.equal(a.status,'roundOver',mode);
  assert.equal(a.roundWinner,null,mode);assert.deepEqual(a.score,[0,0]);
  a.nextRound();assert.equal(a.round,2);assert.equal(a.timeLeft,30);
  if(a.competition?.target){
   a.game.groups[0].score=1;
   a.roundTick=1799;
  }else a.tanks[1].hp=0;
  a.step();
  assert.equal(a.status,'matchOver',mode);
  assert.equal(a.winner,0);assert.deepEqual(a.score,[1,0]);
 }
});

test('overtime compares the two highest distinct sides and keeps the original clock across lead changes',()=>{
 const a=create('domination',{teams:[0,0,1,2]}, {roundsToWin:3},4);
 a.roundTick=1799;
 const [first,second,third]=a.game.groups;
 first.score=second.score=300;third.score=299;
 a.step();assert.equal(a.timeLeft,10);
 first.score=359;a.step();assert.equal(a.status,'running');
 third.score=380;a.step();assert.equal(a.status,'running');
 first.score=380;a.step();assert.equal(a.status,'running');
 assert.equal(a.game.overtimeEnd,2400);
 first.score=440;a.step();
 assert.equal(a.status,'roundOver');assert.equal(a.roundWinner,0);assert.equal(a.winner,null);
 assert.deepEqual(a.score,[1,1,0,0]);
});

test('a fractional lead is settled only at the deadline, with a distinguishable final HUD score',()=>{
 for(const mode of ['control','domination','crown']){
  const a=create(mode);
  a.roundTick=1799;a.step();assert.equal(a.game.overtimeEnd,2400);
  a.game.groups[0].score=1;a.roundTick=2398;a.step();
  assert.equal(a.status,'running');
  a.step();assert.equal(a.status,'matchOver');assert.equal(a.winner,0);
  const node={children:Array.from({length:3+(a.game.zones?.length??1)},()=>({dataset:{},style:{}}))};
  modeHud(node,a,()=>'',true);
  assert.match(node.children.at(-2).textContent,/0\.02$/);
  assert.equal(scoreText(1/60),'0.02');
 }
});

test('draw checkpoint survives stop, restore and rewind, then one decisive round replaces it once',()=>{
 const a=create('respawn',{target:1}),rec=new Recorder(a),s=series(),lib=db();
 for(let k=0;k<685;k++){
  const commands=k<60?crossfire:empty;
  rec.capture(a,commands);a.step(commands);
 }
 const partial=s.captureRound(a);
 partial.replay=structuredClone(rec.data);
 lib.recordMatch(partial);
 const saved=db();saved.import(JSON.parse(lib.export()));
 const h=saved.data.history[0];
 assert.ok(h.partial);assert.equal(h.rounds.length,1);assert.equal(h.settlementVersion,2);
 const p=new Playback(h);
 assert.equal(p.seek(685).status,'roundOver');assert.equal(p.seek(600).game.overtimeEnd,685);
 assert.equal(p.seek(685).timeLeft,0);
 a.nextRound();
 const fire=[{aim:Math.PI,fire:true},{}];
 while(a.status==='running'){rec.capture(a,fire);a.step(fire);}
 const final=s.finishMatch(a);final.replay=rec.data;
 assert.equal(final.id,partial.id);
 saved.recordMatch(final);assert.equal(saved.recordMatch(final),undefined);
 assert.equal(saved.data.history.length,1);
 assert.deepEqual(saved.data.history[0].rounds.map(r=>r.winner),[null,0]);
 const full=new Playback(readReplay(JSON.parse(replayFile(saved.data.history[0]))));
 assert.equal(full.seek(final.ticks).winner,0);
 assert.equal(full.seek(685).status,'roundOver');assert.equal(full.seek(686).game.extra,0);
 assert.equal(full.seek(final.ticks).status,'matchOver');
 const bad=JSON.parse(saved.export());bad.history[0].settlementVersion=99;
 assert.throws(()=>validateBackup(bad));
});

test('a tied fifteenth round ends a match and uses the win tally, not the last round',()=>{
 for(const mode of ['classic','team','respawn']){
  for(const initial of [0,1]){
   const a=create(mode,{},{roundsToWin:3});
   for(let i=1;i<=15;i++){
    a.roundTick=1799;
    if(i===1&&initial){
     if(mode==='respawn')a.game.groups[0].score=1;
     else a.tanks[1].hp=1;
    }
    a.step();
    if(a.status==='running')advance(a,600);
    assert.equal(a.status,i===15?'matchOver':'roundOver');
    a.nextRound();
   }
   assert.equal(a.round,15);assert.equal(a.roundWinner,null);
   assert.equal(a.winner,initial?0:null);
  }
 }
});

test('untimed rounds pass the longest preset in every mode, keeping ring and wave progression',()=>{
 for(const mode of ['classic','team','relay','zone','survival','control','domination','crown','resource','respawn']){
  const a=create(mode,{},{roundTime:0});
  if(mode==='zone')assert.equal(a.game.ring.phase,1);
  a.roundTick=9599;
  a.step();
  assert.equal(a.status,'running',mode);
  assert.equal(a.snapshot(0).timeLeft,Infinity,mode);
  if(mode==='zone')assert.equal(a.game.ring.phase,4);
  if(mode==='survival'){
   assert.equal(a.game.wave,2);
   assert.equal(a.game.stats[0].waves,1);
  }
  if(!a.competition?.target){
   a.tanks[1].hp=0;
   if(mode==='survival')a.tanks[0].hp=0;
   a.step();
   assert.equal(a.status,'matchOver',mode);
   assert.equal(a.winner,mode==='survival'?null:0,mode);
  }
 }
});

test('a late target win in an untimed round survives backup and replay',()=>{
 const a=create('respawn',{target:1},{roundTime:0}),rec=new Recorder(a),lib=db();
 advance(a,9700);
 const fire=[{aim:0,fire:true},{}];
 for(let k=0;k<120&&a.status==='running';k++){rec.capture(a,fire);a.step(fire);}
 assert.equal(a.winner,0);
 lib.recordMatch({...series().finishMatch(a),replay:rec.data});
 const [h]=validateBackup(JSON.parse(lib.export())).history;
 assert.equal(h.roundTime,0);
 const playback=new Playback(readReplay(JSON.parse(replayFile(h))));
 assert.equal(playback.seek(9700).status,'running');
 assert.equal(playback.seek(h.ticks).winner,0);
});
