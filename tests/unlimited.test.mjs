import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena} from '../src/engine.mjs';
import {blankMap,validateMap,PRESETS} from '../src/maps.mjs';
import {pointFree} from '../src/navigation.mjs';
import {DecisionGate} from '../src/controller.mjs';
import {simulateMatch} from '../src/simulate.mjs';
import {bots} from '../src/bots.mjs';
import {Library} from '../src/storage.mjs';
import {performanceRows,roundCsvRows} from '../src/performance.mjs';

test('all presets support extra starts, stable layouts and safe expansion',()=>{
 for(const map of PRESETS)for(const playerCount of [6,12,64,128,1000]){
  const config={map,playerCount,seed:777},a=new Arena(config);
  assert.equal(a.tanks.length,playerCount);
  assert.equal(a.map.spawns.length,playerCount);
  assert.deepEqual(a.map,new Arena(config).map);
  assert.equal(a.rules.width,a.map.width);
  assert.equal(a.rules.height,a.map.height);
  if(playerCount===1000)assert.ok(a.map.width>map.width);
  for(const t of a.tanks){
   assert.ok(pointFree(a.map,t,29));
   for(let j=0;j<t.id;j++){
    const p=a.tanks[j];
    assert.ok((p.x-t.x)**2+(p.y-t.y)**2>=64**2);
   }
  }
 }
});

test('hand-placed starts rotate, empty sealed regions stay empty, source stays intact',()=>{
 const map=blankMap(640,400);
 map.spawns=[{x:60,y:60},{x:60,y:340}];
 map.walls=[{x:270,y:0,w:30,h:400}];
 const original=structuredClone(map);
 const a=new Arena({playerCount:120,map,spawnOffset:119,rules:{roundTime:1/60}});
 assert.ok(a.tanks.every(t=>t.x<a.map.walls[0].x));
 assert.equal(a.tanks[1].x,a.map.spawns[0].x);
 a.step();a.nextRound();
 assert.equal(a.tanks[0].x,a.map.spawns[0].x);
 assert.equal(a.tanks[0].y,a.map.spawns[0].y);
 assert.deepEqual(map,original);
 const eight=new Arena({map,playerCount:8}).map;
 assert.deepEqual(validateMap(eight).spawns,eight.spawns);
 assert.throws(()=>validateMap({...map,spawns:map.spawns.slice(0,1)}));
 for(const playerCount of [1,3.5,NaN,Infinity])assert.throws(()=>new Arena({playerCount}));
});

test('a split decision batch holds the same tick and never repeats earlier seats',async()=>{
 const arena=new Arena({playerCount:30}),seen=[];
 let resolve;
 const gate=new DecisionGate(arena.tanks.map((_,i)=>({requestDecision(state){
  seen.push([state.self.id,state.tick]);
  if(i===2)return new Promise(r=>resolve=r);
  return {moveX:1};
 }})));
 assert.equal(gate.poll(arena,0),null);
 assert.equal(seen.length,0);
 // Simulate a deadline reached after three seats, with one worker pending.
 const deadline={valueOf:()=>seen.length>=3?0:Infinity};
 assert.equal(gate.poll(arena,deadline),null);
 assert.equal(seen.length,3);
 assert.equal(gate.poll(arena),null);
 resolve({moveY:1});await Promise.resolve();
 const actions=gate.poll(arena);
 assert.equal(actions[2].moveY,1);
 assert.equal(actions[29].moveX,1);
 assert.deepEqual(seen,arena.tanks.map(t=>[t.id,0]));
});

test('large match retains every seat in reports, CSV, settings and full restore',()=>{
 const seats=Array.from({length:128},(_,i)=>['bank','guard','pursuit'][i%3]);
 const match=simulateMatch(seats.map(k=>bots[k]),{seed:5849,rules:{roundTime:30,roundsToWin:1}});
 match.seats=seats.map(key=>({key,name:key}));
 match.map='交叉火线';
 assert.ok(match.rounds[0].impacts.length>0);
 for(const r of match.rounds){
  const rows=performanceRows([r]);
  assert.equal(rows.length,seats.length);
  rows.forEach((row,i)=>{
   assert.equal(row.received,3-r.hp[i]);
   assert.equal(row.hits,Object.values(row.against).reduce((a,b)=>a+b,0));
  });
 }
 assert.equal(roundCsvRows(match).length,1+match.rounds.length*seats.length);
 const backing=()=>({getItem(){return this.value;},setItem(k,v){this.value=v;}});
 const source=new Library(backing()),device=backing();
 source.settings({playerCount:seats.length,seats});source.recordMatch(match);
 new Library(device).import(JSON.parse(source.export()));
 const restored=new Library(device);
 assert.equal(restored.export(),source.export());
 assert.deepEqual(restored.data.history[0].rounds,match.rounds);
 assert.deepEqual(restored.data.settings.seats,seats);
});
