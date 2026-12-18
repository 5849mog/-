import test from 'node:test';
import assert from 'node:assert/strict';
import {Director,highlightReel,validReel,viewport} from '../src/director.mjs';
import {cameraControls} from '../src/camera-controls.mjs';
import {Arena} from '../src/engine.mjs';
import {modes} from '../src/modes.mjs';
import {pickSeat,renderArena} from '../src/render.mjs';
import {validateBackup} from '../src/storage.mjs';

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
