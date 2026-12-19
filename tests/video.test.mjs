import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena} from '../src/engine.mjs';
import {blankMap} from '../src/maps.mjs';
import {Recorder} from '../src/replay.mjs';
import {MatchSeries} from '../src/series.mjs';
import {videoScopes,recordVideo} from '../src/clip-video.mjs';

test('whole export uses actual settled ticks and the current source of a cross-match reel',()=>{
 const match={seed:7,roundTime:0,rounds:[{round:1,ticks:12345},{round:2,ticks:681}]};
 const other={seed:8,rounds:[{round:1,ticks:12}]};
 const clips=[{match:other,clip:{start:2,end:12}},{match,clip:{start:13000,end:13026}}];
 const [one,all,full,first,second]=videoScopes(match,clips,1);
 assert.deepEqual(one.items,[clips[1]]);assert.equal(all.items,clips);
 assert.deepEqual(full.items.map(e=>[e.round,e.start,e.end]),[[1,0,12345],[2,12345,13026]]);
 assert.equal(first.items[0].match,match);assert.equal(second.items[0].start,12345);
 assert.equal(second.name,'ricochet-7-round-2');
 assert.equal(videoScopes(match,clips,-1)[0].id,'match');
 const partial=videoScopes({...other,partial:true});
 assert.equal(partial.length,1);assert.match(partial[0].label,/已结算/);
});

// Use real replay simulation and composition. Only the canvas and the browser
// codec are stand-ins, so the text, sample order and frame count are observable.
test('uncut MP4 starts every round at zero, holds each result and verifies the last score',async t=>{
 const a=new Arena({seed:123,rules:{roundTime:0,roundsToWin:3},
  map:{...blankMap(),spawns:[{x:380,y:300},{x:580,y:300}]}});
 const s=new MatchSeries({seats:[{key:'bank',name:'A'},{key:'guard',name:'B'}]});
 const recorder=new Recorder(a);
 for(let round=1;round<=3;round++){
  a.nextRound();
  while(a.status==='running'&&a.roundTick<180){
   const actions=[{aim:round%2?0:Math.PI,fire:a.roundTick>=round},{}];
   recorder.capture(a,actions);a.step(actions);
  }
  assert.equal(a.roundWinner,0);s.captureRound(a);
 }
 const match={...s.finishMatch(a),replay:recorder.data},before=structuredClone(match);
 const frames=[],tags=[],progress=[];
 const context=new Proxy({measureText:()=>({width:10})},{get:(o,k)=>o[k]??(()=>{})});
 const canvas={getContext:()=>Object.assign(Object.create(context),{fillText:v=>tags.push(v)})};
 const globals={
  window:{},document:{getElementById:()=>({value:'auto'}),createElement:()=>({style:{setProperty(){}},getContext:()=>context})},
  requestAnimationFrame:fn=>queueMicrotask(()=>fn(500)),
  VideoFrame:class{constructor(canvas,{timestamp}){this.timestamp=timestamp;}close(){}},
  VideoEncoder:class{
   static async isConfigSupported(){return {supported:true};}
   constructor({output}){this.output=output;}
   configure(){} close(){} flush(){}
   encode({timestamp},{keyFrame}){
    frames.push(tags.splice(0));
    this.output({timestamp,type:keyFrame?'key':'delta',byteLength:4,copyTo(){}},{decoderConfig:{description:Uint8Array.of(1)}});
   }
  }
 };
 for(const [key,value] of Object.entries(globals)){
  const old=Object.getOwnPropertyDescriptor(globalThis,key);
  t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];});
  globalThis[key]=value;
 }
 const encode=async items=>recordVideo(canvas,items,'wide',{name:'MP4'},new AbortController().signal,p=>progress.push(p));
 const [whole,,second]=videoScopes(match);
 const blob=await encode(whole.items);
 assert.equal(blob.type,'video/mp4');
 let offset=0;
 for(const r of match.rounds){
  assert.ok(frames[offset].includes('第 '+r.round+' 局'));
  assert.ok(frames[offset].includes('0:00')&&frames[offset].includes('不限时'));
  assert.ok(!frames[offset].includes('整场结果'));
  offset+=Math.ceil(r.ticks/2)+45;
  assert.ok(frames[offset-1].includes(r.round===3?'整场结果':'本局结果'));
 }
 assert.equal(frames.length,offset);assert.ok(frames.at(-1).includes('3 胜'));
 assert.equal(progress[0],0);assert.equal(progress.at(-1),1);
 assert.ok(progress.every((v,i)=>i===0||v>=progress[i-1]));
 frames.length=0;await encode(second.items);
 assert.ok(frames.every(row=>row.includes('第 2 局')&&row.includes('单局回放')));
 assert.deepEqual(before,match);
 match.score[0]=2;
 await assert.rejects(encode(whole.items),/最终比分/);
});
