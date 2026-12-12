import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena} from '../src/engine.mjs';
import {bots} from '../src/bots.mjs';
import {blankMap} from '../src/maps.mjs';

function scene(x=200,y=200,tx=370,ty=200,n=2){
 const arena=new Arena({map:blankMap(960,600),playerCount:n});
 Object.assign(arena.tanks[0],{x,y});
 Object.assign(arena.tanks[1],{x:tx,y:ty,cooldown:.25});
 return arena;
}

test('motion shown to every AI reflects the last completed tick, including blocked axes',()=>{
 const arena=scene(17,200);
 const before=arena.snapshot(1);
 arena.step([{moveX:-1,moveY:1}]);
 const state=arena.snapshot(1);
 assert.equal(state.opponent.vx,0);
 assert.ok(state.opponent.vy>0);
 assert.equal(state.opponent.vy,arena.snapshot(0).self.vy);
 assert.equal(before.opponent.vy,0);
 arena.step();
 assert.equal(arena.snapshot(1).opponents[0].vy,0);
 arena.startRound();
 assert.ok(arena.tanks.every(t=>t.vx===0&&t.vy===0));
});

test('all three bots anticipate visible movement without mutating snapshots',()=>{
 const arena=scene();
 arena.step([{}, {moveY:1}]);
 const state=arena.snapshot(0),copy=structuredClone(state);
 for(const decide of Object.values(bots)){
  const action=decide(state);
  assert.ok(action.fire&&action.aim>.2);
  assert.deepEqual(decide(state),action);
 }
 assert.deepEqual(state,copy);
});

test('all three bots react to a returning ricochet but ignore one about to expire',()=>{
 const arena=scene(60,250,600,250);
 arena.bullets=[{id:1,x:30,y:250,vx:-345,vy:0,bounces:0,owner:0,life:1}];
 const state=arena.snapshot(0),expired=arena.snapshot(0);
 expired.bullets[0].life=.01;
 for(const decide of Object.values(bots)){
  assert.ok(Math.abs(decide(state).moveY)>.4);
  assert.ok(Math.abs(decide(expired).moveY)<.01);
 }
});

test('a visible low-HP rival takes priority over a closer rival behind a wall',()=>{
 const arena=scene(200,200,320,200,3);
 arena.map.walls=[{x:250,y:160,w:20,h:80}];
 Object.assign(arena.tanks[2],{x:200,y:350,hp:1});
 const state=arena.snapshot(0);
 assert.equal(state.opponent.id,1);
 for(const decide of Object.values(bots)){
  const action=decide(state);
  assert.ok(action.fire&&Math.abs(action.aim-Math.PI/2)<.01);
 }
});

test('distinct styles include closing, spacing and a legal one-bounce route',()=>{
 const state=scene().snapshot(0);
 assert.ok(bots.pursuit(state).moveX>bots.guard(state).moveX+.3);
 const arena=scene(130,210,420,210);
 arena.map.walls=[{x:260,y:110,w:30,h:200}];
 assert.equal(bots.pursuit(arena.snapshot(0)).fire,false);
 const action=bots.bank(arena.snapshot(0));
 assert.equal(action.fire,true);
 arena.step([action]);
 for(let i=0;i<120&&!arena.impacts.length;i++)arena.step();
 assert.deepEqual(arena.impacts[0]?.slice(1),[0,1,1]);
 const noBounce=arena.snapshot(0);noBounce.rules.maxBounces=0;
 assert.equal(bots.bank(noBounce).fire,false);
});
