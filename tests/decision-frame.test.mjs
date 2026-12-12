import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena} from '../src/engine.mjs';
import {bots} from '../src/bots.mjs';
import {BotController,DecisionGate} from '../src/controller.mjs';
import {decisionFrame} from '../src/decision-frame.mjs';
import {simulateMatch} from '../src/simulate.mjs';
import {PRESETS} from '../src/maps.mjs';

test('shared built-in decisions are identical to independent snapshots across maps',()=>{
 for(const [i,n] of [2,6,24,65].entries()){
  const list=Array.from({length:n},(_,i)=>Object.values(bots)[i%3]);
  const options={seed:5849,map:PRESETS[i],spawnOffset:1,rules:{roundTime:1.5,maxRounds:1}};
  assert.deepEqual(simulateMatch(list,options),simulateMatch(list.map(fn=>s=>fn(s)),options));
 }
});

test('a large roster takes one snapshot per decision boundary for built-ins only',()=>{
 const arena=new Arena({playerCount:48}),snapshot=arena.snapshot.bind(arena);
 let reads=0;
 arena.snapshot=i=>{reads++;return snapshot(i);};
 const gate=new DecisionGate(arena.tanks.map(()=>new BotController('pursuit')));
 for(let j=0;j<6;j++)arena.step(gate.poll(arena));
 assert.equal(reads,1);
 gate.poll(arena);
 assert.equal(reads,2);
 const frame=decisionFrame(arena),built=frame(0,bots.bank);
 const custom=frame(1,()=>{});assert.deepEqual(custom,snapshot(1));
 custom.tanks[0].hp=0;custom.map.walls.length=0;custom.opponents.length=0;
 assert.ok(built.map.walls.length&&built.self.hp);
 assert.deepEqual(frame(1,()=>{}),snapshot(1));
});

test('remote opponents remain visible when no one is nearby',()=>{
 const arena=new Arena({playerCount:3,map:PRESETS[3]});
 const frame=decisionFrame(arena);
 for(const decide of Object.values(bots)){
  const state=frame(0,decide);
  assert.equal(state.opponent.id,arena.snapshot(0).opponent.id);
  assert.deepEqual(decide(state),decide(arena.snapshot(0)));
 }
});
