import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,DT,RULES,normalizeAction,traceShot,createMap,circleRect,lineClear} from '../src/engine.mjs';
import {getAction,BOT_NAMES} from '../src/bots.mjs';
const idle={};
const flat=(options={})=>{const a=new Arena(options);a.map={...a.map,walls:[]};return a;};
test('input normalizer rejects invalid values and clamps vector',()=>{
 assert.deepEqual(normalizeAction({moveX:Infinity,moveY:'2',aim:NaN,fire:1}),{moveX:0,moveY:0,aim:null,fire:false});
 const a=normalizeAction({moveX:4,moveY:3,aim:10,fire:true});assert.ok(Math.abs(Math.hypot(a.moveX,a.moveY)-1)<1e-9);assert.equal(a.fire,true);
});
test('same seed and actions yield identical snapshots',()=>{
 const a=new Arena({seed:42}),b=new Arena({seed:42});
 for(let i=0;i<180;i++){const action=[{moveX:1,moveY:.2,aim:0,fire:true},{moveY:-1,aim:Math.PI,fire:true}];a.step(action);b.step(action);}
 assert.deepEqual(a.snapshot(0),b.snapshot(0));const s=a.snapshot(0);s.self.x=-5;s.map.walls.length=0;assert.notEqual(a.tanks[0].x,-5);assert.ok(a.map.walls.length);
});
test('tank stops at arena boundary and cannot pass through a wall',()=>{
 const a=flat();a.tanks[0].x=100;a.tanks[0].y=100;
 for(let i=0;i<100;i++)a.step([{moveX:-1},idle]);assert.ok(a.tanks[0].x>=RULES.tankRadius);
 a.map.walls.push({x:170,y:60,w:20,h:100});for(let i=0;i<200;i++)a.step([{moveX:1},idle]);
 assert.ok(a.tanks[0].x<=170-RULES.tankRadius+1e-6);
});
test('tank bodies do not overlap',()=>{
 const a=flat();a.tanks[0].x=300;a.tanks[0].y=300;a.tanks[1].x=400;a.tanks[1].y=300;
 for(let i=0;i<100;i++)a.step([{moveX:1},{moveX:-1}]);assert.ok(Math.hypot(a.tanks[0].x-a.tanks[1].x,a.tanks[0].y-a.tanks[1].y)>=34-1e-6);
});
test('direct projectile damages opponent; cooldown prevents instant firing',()=>{
 const a=flat();a.tanks[0].x=100;a.tanks[0].y=100;a.tanks[1].x=220;a.tanks[1].y=100;
 a.step([{aim:0,fire:true},idle]);a.step([{aim:0,fire:true},idle]);assert.equal(a.tanks[0].shots,1);
 for(let i=0;i<40;i++)a.step();assert.equal(a.tanks[1].hp,2);assert.equal(a.tanks[0].hits,1);
});
test('continuous wall collision reflects projectile and permits self-hit',()=>{
 const a=flat();a.tanks[0].x=100;a.tanks[0].y=100;
 a.step([{aim:Math.PI,fire:true},idle]);let reflected=false;
 for(let i=0;i<60;i++){const e=a.step();if(e.some(x=>x.type==='bounce'))reflected=true;}
 assert.ok(reflected);assert.equal(a.tanks[0].hp,2);
});
test('blocked muzzle never spawns through wall',()=>{
 const a=flat();a.tanks[0].x=100;a.tanks[0].y=100;a.map.walls=[{x:118,y:70,w:20,h:60}];a.step([{aim:0,fire:true},idle]);assert.equal(a.bullets.length,0);
});
test('bullet can hit after bouncing from interior wall',()=>{
 const a=flat();a.tanks[0].x=300;a.tanks[0].y=300;a.tanks[1].x=600;a.tanks[1].y=300;
 a.map.walls=[{x:450,y:250,w:10,h:100}];a.step([{aim:0,fire:true},idle]);for(let i=0;i<50;i++)a.step();
 assert.equal(a.tanks[1].hp,3);assert.equal(a.tanks[0].hp,2);
});
test('ray tracing and line of sight use matching wall geometry',()=>{
 const map={width:100,height:100,walls:[{x:60,y:30,w:10,h:40}]};
 assert.equal(lineClear(map,20,50,90,50),false);
 const segs=traceShot(map,20,50,0,{distance:100,bounces:1,radius:0});
 assert.equal(segs[0].x2,60);assert.ok(segs[1].x2<60);
});
test('round ends with score and sides swap; match ends at win target',()=>{
 const a=flat({rules:{roundsToWin:2,roundTime:DT}});a.tanks[1].hp=2;a.step();assert.equal(a.status,'roundOver');assert.deepEqual(a.score,[1,0]);const x=a.tanks[0].x;
 a.nextRound();assert.notEqual(a.tanks[0].x,x);a.tanks[1].hp=2;a.step();assert.equal(a.status,'matchOver');assert.equal(a.winner,0);assert.deepEqual(a.score,[2,0]);
});
test('simultaneous hits produce a draw',()=>{
 const a=flat({rules:{health:1}});a.tanks[0].x=300;a.tanks[0].y=300;a.tanks[1].x=380;a.tanks[1].y=300;
 a.step([{aim:0,fire:true},{aim:Math.PI,fire:true}]);for(let i=0;i<18;i++)a.step();assert.equal(a.status,'roundOver');assert.equal(a.roundWinner,null);assert.deepEqual(a.score,[0,0]);
});
test('valid maps have safe spawns and deterministic variants',()=>{
 for(let seed=0;seed<10000;seed+=97){const a=new Arena({seed});assert.deepEqual(a.map,createMap(seed));for(const t of a.tanks)assert.ok(!a.map.walls.some(w=>circleRect(t.x,t.y,RULES.tankRadius,w)));}
});
test('all built-in bots produce valid controls; simulation runs without NaN',()=>{
 const a=new Arena({seed:5849});let actions=[];
 Object.keys(BOT_NAMES).forEach(id=>{const v=getAction(id,a.snapshot(0));assert.ok(Math.hypot(v.moveX,v.moveY)<=1+1e-9);assert.ok(Number.isFinite(v.aim));});
 for(let i=0;i<1800&&a.status==='running';i++){if(i%6===0)actions=[getAction('pursuit',a.snapshot(0)),getAction('bank',a.snapshot(1))];a.step(actions);for(const t of a.tanks)assert.ok(Number.isFinite(t.x)&&Number.isFinite(t.y));}
 assert.ok(a.tanks.some(t=>t.shots>0),'bots should engage');
});
test('round limit prevents endless draws and ends match with accumulated score',()=>{
 const a=flat({rules:{roundsToWin:5,maxRounds:2,roundTime:DT}});a.tanks[1].hp=2;a.step();a.nextRound();a.step();assert.equal(a.status,'matchOver');assert.equal(a.winner,0);
 const b=flat({rules:{roundsToWin:5,maxRounds:1,roundTime:DT}});b.step();assert.equal(b.status,'matchOver');assert.equal(b.winner,null);
});
