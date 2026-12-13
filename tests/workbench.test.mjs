import test from 'node:test';
import assert from 'node:assert/strict';
import {Library} from '../src/storage.mjs';
import {filterHistory,historyCsv} from '../src/archive.mjs';
import {leaderboard} from '../src/leaderboard.mjs';
import {seatEvents} from '../src/timeline.mjs';
import {evaluate,validEvaluation,evaluationCsv} from '../src/evaluation.mjs';
import {Playback} from '../src/replay.mjs';
import {MapEdits,flipMap,scaledMap,wallAt,previewWalls} from '../src/map-tools.mjs';
import {extractSource,markdownSource,locateText} from '../src/algorithm-source.mjs';
import {PRESETS,blankMap,validateMap} from '../src/maps.mjs';
import {pickSeat} from '../src/render.mjs';
const disk=()=>({getItem(){return this.text;},setItem(k,s){this.text=s;}});
const seats=['pursuit','bank','guard'].map(key=>({name:key,key,kind:key}));
const plan={type:'duel',seconds:1,cycles:1,seed:42,seats,maps:[{name:'X',map:null,key:'classic'}]};
const round={round:1,seed:42,ticks:120,winner:0,hp:[3,0],shots:[3,3],hits:[3,0],kills:[1,0],
 distance:[30,40],impacts:[[15,0,1,0],[30,0,1,1],[120,0,1,2]]};
const game={id:'one',date:20,score:[1,0],winner:0,roundTime:30,roundsToWin:1,ticks:120,map:'交叉火线',mapKey:'classic',seed:42,
 spawnOffset:0,seats:[{name:'Ada',revision:3,key:'custom:alpha'},seats[1]],rounds:[round]};
const games=[game,{...game,id:'two',date:10,evaluationId:'suite',mapKey:'maze',map:'长廊',ticks:440,replay:{}},
 {...game,id:'three',date:1,partial:true,score:[0,0],winner:null,seats:[{key:'human',name:'玩家'},...seats],rounds:[]}];
test('combined archive filters search map, version and per-round seed without changing the source',()=>{
 assert.deepEqual(filterHistory(games,{query:'ada  V3  42',source:'evaluation',flag:'replay',mode:'duel'}),[games[1]]);
 assert.deepEqual(filterHistory(games,{sort:'duration'}).map(m=>m.id),['two','one','three']);
 assert.equal(filterHistory(games,{sort:'oldest'})[0].id,'three');
 assert.deepEqual(filterHistory(games,{flag:'partial',mode:'melee',source:'daily'}),[games[2]]);
 assert.deepEqual(filterHistory(games,{flag:'human'}),[games[2]]);
 assert.equal(filterHistory(games,{flag:'draw'}).length,0);
 assert.equal(filterHistory(games,{batch:'suite',query:'长廊'}).length,1);
 assert.equal(games[0].id,'one');
});
test('archive CSV respects filtered scope and includes version and batch',()=>{
 const csv=historyCsv(filterHistory(games,{source:'evaluation'}));
 assert.ok(csv.startsWith('\uFEFF'));assert.match(csv,/标准评测/);
 assert.match(csv,/"3","suite"/);assert.doesNotMatch(csv,/交叉火线/);
 assert.equal(csv.split('\r\n').length,3);
});
test('leaderboard isolates maps, versions and source and counts repeated configurations once',()=>{
 const rows=leaderboard([...games,game]);
 assert.equal(rows.length,2);assert.equal(rows[0].samples,2);
 assert.equal(rows[0].name,'Ada v3');assert.equal(rows[0].index,100);
 assert.equal(leaderboard(games,{mode:'melee'}).length,0);
 assert.equal(leaderboard(games,{mode:'duel',min:2}).length,2);
 assert.equal(leaderboard(games,{map:'maze',min:2}).length,0);
 assert.equal(leaderboard(games,{source:'daily'})[0].samples,1);
 assert.equal(filterHistory(games,{player:rows[0].key,map:'maze'}).length,1);
});
test('archive lanes protect daily games, retire credits once and round-trip together',()=>{
 const db=new Library(disk());
 for(let i=0;i<104;i++){
  db.recordMatch({...game,id:'daily-'+i});
  db.recordMatch({...game,id:'eval-'+i,evaluationId:'suite'});
 }
 assert.equal(db.data.history.length,200);assert.equal(db.data.history.at(-1).id,'daily-4');
 assert.equal(db.builtinStats('bank').games,208);
 const copy=new Library(disk());copy.import(JSON.parse(db.export()));
 assert.deepEqual(copy.data,db.data);
 assert.equal(copy.builtinStats('bank').games,208);
 const bad=JSON.parse(db.export());delete bad.history[0].evaluationId;
 assert.throws(()=>copy.import(bad),/容量/);
});
test('timeline reports only the chosen seat, separates self damage and seeks inside the correct round',()=>{
 const next={...round,round:2,impacts:[[3,1,1,1],[90,0,1,0],[115,0,1,2]]};
 const m={...game,rounds:[round,next]};
 const rows=[...seatEvents([m],1,next)];
 assert.equal(rows.length,3);assert.match(rows[0].text,/自伤/);assert.match(rows[2].text,/出局/);
 assert.equal(rows[0].tick,123);assert.equal(rows[0].seek,121);
 assert.equal(rows[2].seek,145);assert.match(rows[2].text,/反弹 2 次/);
 const chosen=[...seatEvents([m],0,next)];assert.equal(chosen.length,2);assert.ok(chosen.every(e=>e.dealt));
});
test('single-round benchmark draws can be recorded, restored and replayed to the final frame',async()=>{
 const db=new Library(disk());
 const result=await evaluate({...plan,recordReplay:true},{onGame:g=>db.recordMatch(g)});
 assert.equal(result.total,6);assert.ok(validEvaluation(result));
 const other=new Library(disk());other.import(JSON.parse(db.export()));
 let draws=0;
 for(const h of other.data.history){
  assert.ok(h.replay);
  const p=new Playback(h);
  assert.equal(p.seek(h.ticks).status,'matchOver');
  p.seek(0);assert.equal(p.seek(h.ticks).winner,h.winner);
  if(h.winner===null)draws++;
 }
 assert.ok(draws>0);
 const csv=evaluationCsv(result);
 assert.equal(csv.length,4);assert.ok(csv.every(row=>row.length===csv[0].length));
 assert.equal(csv[1][4],4);
});
test('optional recording leaves decisions and results unchanged',async()=>{
 async function run(recordReplay){
  const out=[];
  await evaluate({...plan,seconds:10,type:'melee',recordReplay},{onGame:g=>{
   assert.equal(!!g.replay,recordReplay);
   const {times,...r}=g.rounds[0];out.push(r);
  }});
  return out;
 }
 assert.deepEqual(await run(true),await run(false));
});
test('the pause boundary cannot repeat or skip a spawn rotation',async()=>{
 const list=[];
 let signalPause,release;
 const wait=new Promise(r=>signalPause=r),gate=new Promise(r=>release=r);
 const promise=evaluate(plan,{beforeGame:()=>{if(list.length===1){signalPause();return gate;}},onGame:g=>list.push(g)});
 await wait;assert.equal(list.length,1);release();await promise;
 assert.equal(list.length,6);assert.deepEqual(list.map(g=>g.spawnOffset),[0,1,0,1,0,1]);
});
test('map symmetry deduplicates shared axes and refuses an invalid group atomically',()=>{
 const map=blankMap(),edits=new MapEdits();
 const one={x:640,y:400};
 const center=previewWalls(map,{start:one,end:one},'four');
 assert.equal(center.added.length,1);assert.equal(center.added[0].w,40);
 const proposal=previewWalls(map,{start:{x:240,y:120},end:{x:280,y:180}},'four');
 assert.equal(proposal.added.length,4);assert.equal(map.walls.length,0);
 const applied=edits.change(map,proposal.map);
 assert.equal(previewWalls(applied,{start:{x:240,y:120},end:{x:280,y:180}},'four').added.length,0);
 const p=map.spawns[0];
 assert.throws(()=>edits.change(applied,previewWalls(applied,{start:p,end:p},'x').map),/出生点/);
 assert.equal(edits.past.length,1);assert.equal(edits.step(applied),map);
 assert.equal(edits.step(map,true),applied);
});
test('moving walls clamps bounds, branch edits clear redo, each transform is reversible',()=>{
 const m=validateMap(PRESETS[1]),edits=new MapEdits(),start={x:252,y:161};
 assert.equal(wallAt(m,start),0);
 const changed=previewWalls(m,{start,end:{x:0,y:300},index:0},'four').map;
 assert.equal(changed.walls[0].x,0);assert.equal(changed.walls.length,m.walls.length);
 for(const ax of ['x','y','xy'])assert.deepEqual(flipMap(flipMap(m,ax),ax),m);
 const after=edits.change(m,changed);edits.step(after);
 edits.change(m,flipMap(m,'x'));assert.equal(edits.future.length,0);
 assert.ok(validateMap(scaledMap(m,1920,1200)));
});
test('source search wraps in both directions and Markdown copy round trips embedded backticks',()=>{
 const code='function decide(){\n const note="\x60\x60\x60";\n return {note};\n}';
 assert.equal(extractSource(markdownSource(code)),code);
 const first=locateText(code,'note',0),last=locateText(code,'note',0,true);
 assert.equal(first.line,2);assert.equal(last.line,3);
 assert.deepEqual(locateText(code,'note',last.end),first);
 assert.equal(locateText(code,'absent',0),null);
});
test('live camera selection respects canvas origin and zoomed view coordinates',()=>{
 const canvas={getBoundingClientRect:()=>({left:20,top:30,width:600,height:300})};
 const camera={x:250,y:400,w:300,h:150},tanks=[{id:3,x:400,y:475}];
 assert.equal(pickSeat(canvas,camera,tanks,{clientX:320,clientY:180}),3);
 assert.equal(pickSeat(canvas,camera,tanks,{clientX:40,clientY:45}),-1);
});

test('lineups restore intact, merge by name and reject corrupt offsets without writing',()=>{
 const a=new Library(disk()),b=new Library(disk());
 const row={name:'Lab',mapKey:'classic',seats:['pursuit','guard'],seed:0,spawnOffset:1,wins:1,roundTime:60,batch:10};
 a.saveLineups([row,{...row,name:'Lab 2'}]);
 b.saveLineups([{...row,seed:17}]);b.import(JSON.parse(a.export()),{mode:'merge'});
 assert.equal(b.data.lineups[0].seed,17);
 assert.equal(b.data.lineups.length,2);
 b.import(JSON.parse(a.export()));assert.deepEqual(b.data,a.data);
 const bad=JSON.parse(a.export());bad.lineups[0].spawnOffset=2;
 assert.throws(()=>b.import(bad));assert.deepEqual(b.data,a.data);
 assert.throws(()=>b.saveLineups([{...row,seats:['human','human']}]));
});
