import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,DT,EMPTY_ACTION} from '../src/engine.mjs';
import {BotController,DecisionGate} from '../src/controller.mjs';
import {MatchSeries} from '../src/series.mjs';
import {analyzeConnectivity} from '../src/navigation.mjs';
import {PRESETS,blankMap,validateMap} from '../src/maps.mjs';
import {extractSource,csvRows} from '../src/algorithm-source.mjs';
import {Library} from '../src/storage.mjs';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function mockWorker(delay=5){
 const calls=[];
 const worker={terminated:false,postMessage(data){
  if(data.type==='init'){queueMicrotask(()=>this.onmessage?.({data:{type:'ready'}}));return;}
  calls.push(data.state.tick);
  setTimeout(()=>{if(!this.terminated)this.onmessage?.({data:{type:'action',requestId:data.requestId,action:{moveX:.5,fire:false}}});},delay);
 },terminate(){this.terminated=true;}};
 return {worker,calls};
}
test('barrier waits for every AI and only requests at shared six-tick boundaries',async()=>{
 const a=new Arena({playerCount:3}),one=mockWorker(4),two=mockWorker(14),c1=new BotController('custom','',()=>{},{workerFactory:()=>one.worker,timeout:200}),c2=new BotController('custom','',()=>{},{workerFactory:()=>two.worker,timeout:200}),builtinTicks=[];
 await Promise.all([c1.whenReady,c2.whenReady]);
 const gate=new DecisionGate([c1,c2,{requestDecision:s=>{builtinTicks.push(s.tick);return {moveY:1};}}]);
 assert.equal(gate.poll(a),null);assert.equal(a.tick,0);assert.equal(gate.poll(a),null);
 await wait(25);const actions=gate.poll(a);assert.ok(actions);assert.equal(actions[0].moveX,.5);assert.equal(actions[2].moveY,1);
 for(let i=0;i<6;i++){assert.ok(gate.poll(a));a.step(actions);}
 assert.equal(gate.poll(a),null);assert.deepEqual(one.calls,[0,6]);assert.deepEqual(two.calls,[0,6]);assert.deepEqual(builtinTicks,[0,6]);
 await wait(25);assert.ok(gate.poll(a));c1.dispose();c2.dispose();
});
test('timed-out worker settles neutral action and does not stall match gate',async()=>{
 const m=mockWorker(100),errors=[],c=new BotController('custom','',m=>errors.push(m),{workerFactory:()=>m.worker,timeout:10});await c.whenReady;
 const gate=new DecisionGate([c,null]),a=new Arena();assert.equal(gate.poll(a),null);
 await wait(30);assert.ok(c.failed);assert.equal(errors.length,1);assert.deepEqual(gate.poll(a)[0],EMPTY_ACTION);assert.ok(m.worker.terminated);c.dispose();
});
test('disposing an in-flight worker resolves neutral and old gate generation is ignored',async()=>{
 const m=mockWorker(100),c=new BotController('custom','',()=>{},{workerFactory:()=>m.worker,timeout:200});await c.whenReady;
 const gate=new DecisionGate([c,null]),a=new Arena();assert.equal(gate.poll(a),null);
 gate.reset();c.dispose();await Promise.resolve();await Promise.resolve();
 assert.deepEqual(gate.poll(a)[0],EMPTY_ACTION);assert.equal(gate.waiting,0);
});
test('series freezes configuration, increments seeds and aggregates only complete matches',()=>{
 const config={seed:4294967295,mapKey:'classic',seats:[{key:'bank',name:'A'},{key:'guard',name:'B'}],rules:{roundTime:DT,roundsToWin:1}},s=new MatchSeries(config,2);
 config.seats[0].name='modified';assert.equal(s.config.seats[0].name,'A');
 for(let m=0;m<2;m++){const a=new Arena({seed:s.nextSeed,rules:{roundsToWin:1,roundTime:DT}});a.tanks[1].hp=1;a.tanks[0].shots=4;a.tanks[0].hits=2;a.step();s.captureRound(a);s.captureRound(a);const r=s.finishMatch(a);assert.equal(r.rounds.length,1);assert.equal(r.winner,0);}
 assert.equal(s.results[1].seed,0);assert.equal(s.completed,2);assert.equal(s.standings[0].wins,2);assert.equal(s.standings[0].shots,8);assert.equal(s.standings[0].hits,4);assert.ok(s.done);
});
test('new history metadata persists and duplicate record does not increment stats twice',()=>{
 const backing=new Map(),adapter={getItem:k=>backing.get(k),setItem:(k,v)=>backing.set(k,v)},l=new Library(adapter);
 const bot=l.saveAlgorithm({name:'X',source:'function decide(){return {}}'});
 const row={id:'result1',map:'交叉火线',mapKey:'classic',seed:0,roundTime:30,roundsToWin:1,ticks:123,winner:0,score:[1,0],seats:[{key:'custom:'+bot.id,name:'X'},{key:'guard',name:'G'}],rounds:[{round:1,seed:0,winner:0,ticks:123,hp:[3,0],shots:[5,2],hits:[3,0],kills:[1,0]}]};
 l.recordMatch(row);l.recordMatch(row);const again=new Library(adapter);assert.equal(again.data.history.length,1);assert.equal(again.data.algorithms[0].games,1);assert.equal(again.data.history[0].seed,0);assert.deepEqual(again.data.history[0].rounds[0].hits,[3,0]);
});
test('spawn connectivity warns for sealed custom map and passes presets',()=>{
 for(const map of PRESETS)assert.equal(analyzeConnectivity(map).connected,true,map.name);
 const map=blankMap();map.walls=[{x:500,y:0,w:40,h:800}];validateMap(map);const report=analyzeConnectivity(map);assert.equal(report.connected,false);assert.ok(report.groups.length>=2);
});
test('Markdown extraction handles CRLF, one fence with prose and rejects ambiguous blocks',()=>{
 const fence='\x60\x60\x60';const code='function decide(){return {}}';
 assert.equal(extractSource('\uFEFF说明\r\n'+fence+'javascript\r\n'+code+'\r\n'+fence+'\r\n完成'),code);
 assert.equal(extractSource(code),code);
 assert.throws(()=>extractSource(fence+'js\n'+code+'\n'+fence+'\n'+fence+'js\n'+code+'\n'+fence),/多个/);
 assert.throws(()=>extractSource(fence+'python\nprint(1)\n'+fence),/JavaScript/);
 assert.ok(csvRows([['=1+2','a,"b"',-1]]).includes('"\'=1+2","a,""b""","-1"'));
});
test('simultaneous overkill credits the first lethal hit only',()=>{
 const a=new Arena({playerCount:3,map:blankMap()});const t=a.tanks[1];t.x=640;t.y=400;t.hp=1;
 a.bullets=[{id:1,owner:0,x:t.x-22,y:t.y,vx:345,vy:0,bounces:0,life:1},{id:2,owner:2,x:t.x+22,y:t.y,vx:-345,vy:0,bounces:0,life:1}];
 a.step();assert.equal(t.hp,0);assert.equal(a.tanks[0].kills,1);assert.equal(a.tanks[2].kills,0);assert.equal(a.tanks[2].hits,0);
});
test('initial spawn offsets rotate the starting placement between separate matches',()=>{
 const a=new Arena({playerCount:5,seed:1}),b=new Arena({playerCount:5,seed:1,spawnOffset:2});
 assert.deepEqual([b.tanks[0].x,b.tanks[0].y],[a.tanks[2].x,a.tanks[2].y]);assert.equal(b.spawnOffset,2);
});
test('invalid rules fail early instead of allowing infinite evaluation',()=>{
 assert.throws(()=>new Arena({rules:{roundTime:Infinity}}),/roundTime/);
 assert.throws(()=>new Arena({rules:{maxRounds:0}}),/maxRounds/);
});

test('checkpoints survive reload and are promoted in place with exactly one version credit',()=>{
 const storage={getItem(){return this.value;},setItem(_,s){this.value=s;}};
 let db=new Library(storage);
 const bot=db.saveAlgorithm({name:'X',source:'function decide(){return {}}'});
 const seats=[{key:'custom:'+bot.id,revision:1,name:'X'},{key:'guard',name:'G'}];
 const round=i=>({round:i,seed:i,ticks:70,winner:0,hp:[3,0],shots:[3,0],hits:[3,0],kills:[1,0],
  distance:[5,0],impacts:[[10,0,1,0],[40,0,1,0],[70,0,1,0]]});
 const row=n=>({id:'match',map:'X',mapKey:'classic',seats,seed:1,score:[n,0],roundsToWin:3,roundTime:30,
  ticks:n*70,rounds:Array.from({length:n},(_,k)=>round(k+1)),...(n<3?{winner:null,partial:true}:{winner:0})});
 db.recordMatch(row(1));
 const early=db.export();
 db=new Library(storage);
 assert.equal(db.export(),early);assert.equal(db.data.algorithms[0].games,0);
 db.saveAlgorithm({...bot,source:'function decide(){return {fire:false}}'});
 db.recordMatch(row(2));db.recordMatch(row(1));
 assert.equal(db.data.history.length,1);assert.equal(db.data.history[0].rounds.length,2);
 assert.equal(db.data.algorithms[0].versions[0].games,0);
 const bad=JSON.parse(early);bad.history[0].winner=0;
 assert.throws(()=>db.import(bad));
 assert.throws(()=>db.recordMatch({...row(3),seed:2}));
 db.recordMatch(row(3));db.recordMatch(row(3));db.recordMatch(row(2));
 db=new Library(storage);
 assert.equal(db.data.history.length,1);assert.equal(db.data.history[0].rounds.length,3);
 assert.equal(db.data.history[0].partial,undefined);
 const active=db.data.algorithms[0];
 assert.equal(active.games,0);assert.equal(active.versions[0].games,1);
 assert.equal(active.versions[0].wins,1);
});
