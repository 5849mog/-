import test from 'node:test';
import assert from 'node:assert/strict';
import {Director,highlightReel,validReel,viewport} from '../src/director.mjs';
import {cameraControls} from '../src/camera-controls.mjs';
import {Arena} from '../src/engine.mjs';
import {modes} from '../src/modes.mjs';
import {pickSeat,renderArena} from '../src/render.mjs';
import {validateBackup,Library,readReplay,playlistFile,readPlaylist} from '../src/storage.mjs';
import {readFileSync} from 'node:fs';
import {incoming} from '../src/director-focus.mjs';
import {playlistFor} from '../src/highlights.mjs';
import {Playback} from '../src/replay.mjs';
import {packMP4} from '../src/clip-mp4.mjs';

function scene(){
 const a=new Arena({playerCount:4});
 a.map={width:2000,height:1200,walls:[]};
 for(const [i,t] of a.tanks.entries())Object.assign(t,{x:[200,320,1450,1550][i],y:350});
 return a;
}
test('director resists small changes, glides toward sustained action and immediately drops dead seats',()=>{
 const a=scene(),d=new Director();
 a.game={crown:{holder:0}};
 const start=d.update(a,0,'director')[0];
 assert.equal(d.picks[0].id,0);
 a.game.crown.holder=3;
 d.update(a,2000,'director');
 assert.equal(d.picks[0].id,0);
 const move=d.update(a,2400,'director')[0];
 assert.equal(d.picks[0].id,3);
 assert.ok(move.x>start.x&&move.x<1200);
 a.tanks[3].hp=0;
 d.update(a,2410,'director');
 assert.notEqual(d.picks[0].id,3);
 for(const t of a.tanks)t.hp=0;
 assert.equal(d.update(a,2430,'director'),null);
});
test('duelists fit together or split and merge with hysteresis, including portrait maps',()=>{
 const a=scene(),d=new Director();
 a.tanks[1].hp=a.tanks[2].hp=0;
 const [wide]=d.update(a,0,'director');
 assert.ok(wide.x<=200&&wide.x+wide.w>=1550);
 assert.equal(d.update(a,1,'split').length,2);
 a.tanks[3].x=530;
 assert.equal(d.update(a,200,'split').length,2);
 a.tanks[3].x=407;
 assert.equal(d.update(a,400,'split').length,1);
 a.tanks[3].x=810;
 assert.equal(d.update(a,600,'split').length,1);
 assert.equal(d.update(a,2100,'split').length,2);
 a.map={width:900,height:1600,walls:[]};
 for(const v of d.update(a,2200,'split'))assert.equal(v.w/v.h,1.125);
});
test('slow motion only reacts to visible lethal approaches, applies cooldown and respects quiet mode',()=>{
 const a=scene(),d=new Director();
 a.tanks[0].hp=1;
 a.bullets=[{owner:1,x:270,y:350,vx:-345,vy:0,bounces:0,life:1}];
 a.map.walls=[{x:224,y:310,w:20,h:100}];
 d.update(a,0,'director');assert.equal(d.slowing(0),false);
 a.map.walls=[];
 d.update(a,200,'director');assert.ok(d.slowing(400));
 d.update(a,1800,'director');assert.ok(!d.slowing(1800));
 d.update(a,5900,'director');assert.ok(d.slowing(5900));
 d.reset();d.update(a,6000,'director',{quiet:true});assert.ok(!d.slowing(6000));
 a.tanks[0].shield=10;
 d.update(a,6200,'director');assert.ok(!d.slowing(6200));
});
test('all modes remain bit-for-bit identical with spectator sampling enabled',()=>{
 for(const mode of Object.keys(modes)){
  const options={seed:42,competition:{mode},playerCount:6};
  const a=new Arena(options),b=new Arena(options),d=new Director();
  for(let i=0;i<200;i++){
   const actions=a.tanks.map((_,j)=>({fire:true,aim:j,moveX:Math.sin(i/60+j)}));
   a.step(actions);b.step(actions);
   const views=d.update(a,i*16,'split');
   for(const v of views??[]){
    assert.ok(v.x>=0&&v.y>=0&&v.x+v.w<=a.map.width+.001&&v.y+v.h<=a.map.height+.001);
   }
  }
  assert.deepEqual(a,b,mode);
 }
});
test('two pane renderer shares one map cache and resolves pointer coordinates in both panes',()=>{
 const a=scene(),d=new Director();
 let builds=0,clips=0;
 const context=new Proxy({clip(){clips++;}},{get:(o,k)=>o[k]??(()=>{})});
 globalThis.OffscreenCanvas=class{constructor(){builds++;}getContext(){return context;}};
 const canvas={style:{setProperty(){}},clientWidth:1000,getContext:()=>context,getBoundingClientRect:()=>({left:45,top:30,width:1000,height:600})};
 const draw=()=>renderArena(canvas,a,[],-1,false,d.update(a,0,'split'));
 draw();const camera=draw();
 assert.equal(builds,1);assert.equal(clips,4);
 for(const [i,p] of camera.panes.entries()){
  const t=a.tanks[d.picks[i].id];
  const clientX=45+1000*(p.left+p.width*(t.x-p.view.x)/p.view.w);
  const clientY=30+600*(t.y-p.view.y)/p.view.h;
  assert.equal(pickSeat(canvas,camera,a.tanks,{clientX,clientY}),t.id);
 }
 delete globalThis.OffscreenCanvas;
});
test('free camera pans and zooms within bounds, releases its handlers',()=>{
 globalThis.window={};
 const a=scene(),tools={querySelector:()=>({})};
 const canvas={classList:{toggle(){}},setPointerCapture(){},getBoundingClientRect:()=>({width:1000,height:600,left:0,top:0})};
 const lens=cameraControls(canvas,tools,()=>{});
 lens.change('free');
 assert.equal(lens.views(a,0)[0].w,1000);
 canvas.onwheel({deltaY:-1,preventDefault(){},clientX:500,clientY:300});
 assert.ok(lens.views(a,1)[0].w<1000);
 canvas.onpointerdown({button:0,pointerId:1,clientX:10,clientY:30});
 canvas.onpointermove({pointerId:1,clientX:3000,clientY:3000});
 const [v]=lens.views(a,2);
 assert.equal(v.x,0);assert.equal(v.y,0);assert.ok(lens.dragged);
 assert.deepEqual(v,viewport(a.map,0,0,v.w));
 lens.dispose();assert.ok(tools.hidden);assert.equal(canvas.onwheel,null);
 delete globalThis.window;
});
test('reel selects bounded chronological events, keeps the finale, never crosses rounds',()=>{
 const match={ticks:9000,seats:[{},{}],rounds:Array.from({length:3},(_,i)=>({
  round:i+1,ticks:3000,hp:[0,1],impacts:[[30,0,1,1],[38,0,1,2],[1200,1,0,1],[2900,1,0,0]],
  game:{events:[[2,'1 号拾冠'],[600,'王冠掉落'],[605,'2 号拾冠'],[1300,'1 号出局'],[1800,'加时 · 领先即胜'],[2100,'资源刷新']]},winner:1
 }))};
 const clips=highlightReel(match);
 assert.ok(validReel(match,clips));assert.equal(clips.length,8);assert.equal(clips.at(-1).tick,9000);
 assert.ok(clips.some(c=>c.seat===0&&c.label==='1 号出局'));
 assert.ok(!clips.some(c=>c.label==='资源刷新'));
 assert.ok(!validReel(match,[]));
 for(const patch of [{seat:5},{start:-1},{tick:9001},{start:2995,tick:3000,end:3005}]){
  assert.ok(!validReel(match,[{...clips[0],...patch}]));
 }
 const data={version:2,settings:{cameraMode:'split',autoSlow:'off'},maps:[],algorithms:[],history:[]};
 assert.deepEqual(validateBackup(data),data);
 data.settings.autoSlow='invalid';assert.throws(()=>validateBackup(data));
});

test('a bank shot is anticipated before the bounce, respecting life, shields and the reflection limit',()=>{
 const a=scene(),d=new Director();
 a.tanks[0].hp=1;
 a.map.walls=[{x:280,y:310,w:20,h:100}];
 const b={x:260,y:350,vx:345,vy:0,owner:0,life:1,bounces:0};
 a.bullets=[b];
 const hit=incoming(a,b);
 assert.equal(hit.id,0);assert.equal(hit.bounces,1);
 assert.ok(Math.abs(hit.at-74/345)<.001);
 assert.equal(incoming(a,{...b,bounces:a.rules.maxBounces}),null);
 assert.equal(incoming(a,{...b,life:.15}),null);
 a.tanks[0].shield=30;assert.equal(incoming(a,b),null);
 a.tanks[0].shield=0;
 d.update(a,0,'director');assert.equal(d.slowing(0),true);
 assert.equal(d.picks[0].id,0);
 const predicted=Math.ceil(hit.at*60);
 for(let i=0;i<predicted;i++)a.step();
 assert.deepEqual(a.impacts,[[predicted,0,0,1]]);
});

test('predictions stop at the first valid contact and account for moving targets and teammates',()=>{
 const a=scene(),b={owner:3,x:150,y:350,vx:345,vy:0,bounces:0,life:1};
 assert.equal(incoming(a,b).id,0);
 a.tanks[0].team=a.tanks[3].team=8;
 assert.equal(incoming(a,b).id,1);
 a.tanks[1].vy=145;
 assert.equal(incoming(a,b),null);
 a.tanks[1].y=285;
 assert.equal(incoming(a,b).id,1);
});

test('style, pace, replay cues and quiet mode control the shot without changing the match',()=>{
 const a=scene(),d=new Director();
 a.game={crown:{holder:0}};a.impacts.push([0,2,3,1]);
 const wide=d.update(a,0,'director',{style:'objective',pace:'steady',captions:false})[0];
 assert.equal(d.picks[0].id,0);assert.equal(wide.tag,undefined);
 const other=new Director();
 const close=other.update(a,0,'director',{style:'action',pace:'quick'})[0];
 assert.ok([2,3].includes(close.tag.id));assert.ok(wide.w>close.w);
 d.update(a,80,'director',{style:'objective',pace:'steady',hint:3,partner:2});
 assert.equal(d.picks[0].id,3);assert.equal(d.picks[0].partner,2);
 a.tanks[3].hp=1;
 a.bullets=[{owner:2,x:1500,y:350,vx:345,vy:0,bounces:0,life:1}];
 d.update(a,200,'director',{quiet:true});
 assert.equal(d.slowing(200),false);
});

test('split layouts retain aspect and route inset clicks to the foreground, never an idle spawn',()=>{
 const a=scene();
 const ctx=new Proxy({},{get:()=>()=>{}});
 const canvas={style:{setProperty(){}},clientWidth:1000,getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width:1000,height:600})};
 globalThis.OffscreenCanvas=class{getContext(){return ctx;}};
 try{
  for(const layout of ['columns','rows','inset']){
   const d=new Director(),views=d.update(a,0,'split',{layout});
   assert.equal(views.length,2);
   const cam=renderArena(canvas,a,[],-1,false,views);
   const p=cam.panes[1],t=a.tanks[d.picks[1].id];
   assert.ok(Math.abs(p.view.w/p.view.h-1000*p.width/(600*p.height))<1e-8);
   const clientX=1000*(p.left+p.width*(t.x-p.view.x)/p.view.w);
   const clientY=600*(p.top+p.height*(t.y-p.view.y)/p.view.h);
   assert.equal(pickSeat(canvas,cam,a.tanks,{clientX,clientY}),t.id);
  }
 }finally{delete globalThis.OffscreenCanvas;}
 a.tanks[2].x=850;a.tanks[3].x=1800;
 assert.equal(new Director().update(a,0,'split').length,1);
});

test('reel distinguishes late ricochets and rapid eliminations, preserving a valid terminal frame',()=>{
 const matches={ticks:700,seats:[{},{},{}],rounds:[{round:1,ticks:700,hp:[3,0,0],winner:0,
  impacts:[[30,0,1,0],[45,0,1,0],[550,0,1,2],[620,0,2,0],[640,0,2,0],[700,0,2,1]]}]};
 const clips=highlightReel(matches),last=clips.at(-1);
 assert.ok(validReel(matches,clips));assert.equal(last.tick,700);assert.match(last.label,/连续淘汰 2 人/);
 assert.equal(last.seat,2);assert.equal(last.partner,0);
 assert.equal(validReel(matches,[{...last,partner:-1}]),false);
 matches.rounds[0].impacts[2][0]=130;
 const labels=highlightReel(matches).map(c=>c.label);
 assert.deepEqual(labels,['1 号反弹淘汰 2 号','1 号反弹淘汰 3 号']);
});

test('saved collections deduplicate matches, restore favorites and reject invalid cross-references',()=>{
 const fixture=readReplay(JSON.parse(readFileSync(new URL('./fixtures/respawn-v0.19.1.json',import.meta.url))));
 const db=new Library({getItem(){return this.text;},setItem(k,v){this.text=v;}});
 for(let i=0;i<3;i++)db.recordMatch({...fixture,id:'m'+i});
 const [h]=db.data.history;
 const clips=h.replay.highlights;
 assert.ok(clips.length>1);
 assert.throws(()=>db.toggleClip(h,9999999));
 assert.equal(db.toggleClip(h,clips[0].tick),true);
 const saved=validateBackup(JSON.parse(db.export()));
 assert.equal(playlistFor(saved.history,true).length,1);
 const entries=playlistFor(saved.history);
 const file=JSON.parse(playlistFile(entries));
 assert.equal(file.matches.length,3);
 assert.ok(file.matches.every(m=>!m.replay.favorites));
 const restored=readPlaylist(file);
 assert.deepEqual(restored.map(e=>e.clip),entries.map(e=>e.clip));
 for(const item of restored)assert.equal(new Playback(item.match).seek(item.match.ticks).status,'matchOver');
 for(const broken of [[9,0],[0,495123],file.order[1]]){
  const tampered=structuredClone(file);tampered.order[0]=broken;
  assert.throws(()=>readPlaylist(tampered));
 }
 assert.equal(db.toggleClip(h,clips[0].tick),false);
 assert.equal(playlistFor(db.data.history,true).length,0);
 saved.history[0].replay.favorites=[-1];
 assert.throws(()=>validateBackup(saved));
});

test('AVC export stores a fast-start MP4 track with exact sample offsets',async()=>{
 const frames=[Uint8Array.of(1,2,3,4),Uint8Array.of(5,6,7)];
 const file=packMP4(frames,[1],Uint8Array.of(1,66,0,31));
 const data=Buffer.from(await file.arrayBuffer());
 assert.equal(file.type,'video/mp4');
 assert.equal(data.indexOf('ftyp'),4);assert.ok(data.indexOf('moov')<data.indexOf('mdat'));
 assert.equal(data.readUInt32BE(data.indexOf('stco')+12),data.indexOf('mdat')+4);
 assert.deepEqual([...data.subarray(-7)],[1,2,3,4,5,6,7]);
 assert.throws(()=>packMP4([],[],null));
});

test('picture-in-picture clears the main subject and a simultaneous knockout holds its last framing',()=>{
 const a=scene(),d=new Director();
 a.tanks[1].hp=a.tanks[2].hp=0;
 Object.assign(a.tanks[0],{x:1960,y:50});
 const config={layout:'inset',hint:0};
 const views=d.update(a,0,'split',config);
 assert.ok(views[1].pane.top>.5);
 const primary=a.tanks[0];
 assert.ok((primary.y-views[0].y)/views[0].h<views[1].pane.top);
 for(const t of a.tanks)t.hp=0;
 a.status='roundOver';a.tick=1;
 assert.deepEqual(d.update(a,100,'split',config),views);
});

test('the archive pick covers different matches before adding a second clip from any one match',()=>{
 const matches=Array.from({length:16},(_,id)=>({id,replay:{highlights:[
  {tick:20,label:'第 1 局结算'},{tick:200,label:'连续淘汰'}
 ]}}));
 const mix=playlistFor(matches);
 assert.equal(mix.length,12);assert.equal(new Set(mix.map(e=>e.match.id)).size,12);
 assert.ok(mix.every((entry,i)=>entry.match.id===i&&entry.clip.tick===200));
});

test('corrupt camera preferences cannot replace a valid backup',()=>{
 const backup={version:2,settings:{directorFocus:'objective',directorPace:'steady',directorTags:'off',splitLayout:'inset'},maps:[],algorithms:[],history:[]};
 assert.deepEqual(validateBackup(backup),backup);
 for(const field of Object.keys(backup.settings)){
  const raw=structuredClone(backup);raw.settings[field]='invalid';
  assert.throws(()=>validateBackup(raw));
 }
});
