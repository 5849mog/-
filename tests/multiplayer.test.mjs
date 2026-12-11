import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,DT,circleRect,createMap} from '../src/engine.mjs';
import {PRESETS,validateMap,blankMap} from '../src/maps.mjs';
import {simulateMatch} from '../src/simulate.mjs';
import {Library} from '../src/storage.mjs';
test('all seeded variants and presets support 5 safe spawns',()=>{
 for(let i=0;i<100;i++){const a=new Arena({seed:i*123450,playerCount:5});validateMap(a.map);for(const t of a.tanks)assert.ok(!a.map.walls.some(w=>circleRect(t.x,t.y,17,w)));}
 for(const m of PRESETS){validateMap(m);const a=new Arena({playerCount:5,map:m});assert.equal(a.map.width,m.width);assert.equal(a.tanks.length,5);}
});
test('multiplayer snapshots provide opponents and rotate each seat',()=>{
 for(let n=2;n<=5;n++){const a=new Arena({playerCount:n});const s=a.snapshot(0);assert.equal(s.playerCount,n);assert.equal(s.opponents.length,n-1);assert.equal(s.tanks.length,n);const coords=a.tanks.map(t=>[t.x,t.y]);a.status='roundOver';a.nextRound();assert.deepEqual([a.tanks[0].x,a.tanks[0].y],coords[1]);}
});
test('eliminating one player does not end free-for-all; last survivor wins',()=>{
 const a=new Arena({playerCount:5,rules:{roundsToWin:1}});a.tanks[0].hp=0;a.step();assert.equal(a.status,'running');assert.equal(a.snapshot(1).opponents.filter(t=>t.alive).length,3);a.tanks[1].hp=a.tanks[3].hp=a.tanks[4].hp=0;a.step();assert.equal(a.status,'matchOver');assert.equal(a.winner,2);assert.deepEqual(a.score,[0,0,1,0,0]);
});
test('multiplayer timeout tie is a draw; sole HP leader wins',()=>{
 const a=new Arena({playerCount:4,rules:{roundTime:DT}});a.step();assert.equal(a.roundWinner,null);const b=new Arena({playerCount:4,rules:{roundTime:DT}});for(let i=0;i<4;i++)b.tanks[i].hp=i===3?3:2;b.step();assert.equal(b.roundWinner,3);
});
test('custom map checks bounds, wall dimensions and spawns',()=>{
 const m=blankMap();m.walls=[{x:0,y:0,w:100,h:100}];assert.throws(()=>validateMap(m));m.walls=[{x:400,y:400,w:10,h:12}];assert.throws(()=>validateMap(m));m.walls=[];m.spawns[1]={...m.spawns[0]};assert.throws(()=>validateMap(m));
});
test('5-way deterministic evaluation terminates',()=>{
 const bots=Array.from({length:5},()=>()=>({})),options={seed:10,rules:{roundTime:DT,maxRounds:2},map:PRESETS[2]};
 assert.deepEqual(simulateMatch(bots,options),simulateMatch(bots,options));assert.equal(simulateMatch(bots,options).score.length,5);
});
test('library saves, persists, favorites and records results; imports backup',()=>{
 const backing=new Map(),adapter={getItem:k=>backing.get(k),setItem:(k,v)=>backing.set(k,v)};
 let l=new Library(adapter);const a=l.saveAlgorithm({name:'Alpha',source:'function decide(){return {}}'});l.favorite('algorithms',a.id);const m=l.saveMap({map:blankMap()});l.recordMatch({map:m.name,winner:0,seats:[{key:'custom:'+a.id,name:a.name},{key:'bank',name:'Bank'}],score:[3,0]});
 l=new Library(adapter);assert.equal(l.data.algorithms[0].favorite,true);assert.equal(l.data.algorithms[0].wins,1);assert.equal(l.data.algorithms[0].games,1);assert.equal(l.data.maps.length,1);assert.equal(l.data.history.length,1);
 const other=new Library({getItem:()=>null,setItem:()=>{}});other.import(JSON.parse(l.export()));assert.equal(other.data.algorithms[0].source,a.source);
});
