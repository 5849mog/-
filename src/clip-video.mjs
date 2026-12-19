// Only the composited canvas is recorded. No microphone, screen sharing,
// server, player source code or team communications are involved.
import {avcWriter} from './clip-mp4.mjs';
import {Director} from './director.mjs';
import {directorOptions} from './camera-controls.mjs';
import {Playback,clock} from './replay.mjs';
import {renderArena,seatColor} from './render.mjs';
import {modeName} from './modes.mjs';
import {points} from './objectives.mjs';
import {$,download,option} from './ui.mjs';

const formats=[
 ['MP4','video/mp4;codecs=avc1.42001f','video/mp4;codecs=avc1.4D401F','video/mp4'],
 ['WebM','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm']
];
export function videoFormats(canvas){
 if(!canvas.captureStream||!globalThis.MediaRecorder?.isTypeSupported)return [];
 return formats.map(([name,...choices])=>({name,type:choices.find(t=>MediaRecorder.isTypeSupported(t))})).filter(x=>x.type);
}
const white='#f3f5f8',lime='#c1f671',muted='#a3acbb';
const pad=n=>String(n).padStart(2,'0');

// Fixed output dimensions allow a single recording to mix maps of any aspect.
function compose(ctx,field,a,entry,index,total,progress,focus){
 const {clip,match}=entry;
 function text(value,x,y,size,color=white,width=1200,weight=600){
  ctx.font=weight+' '+size+'px system-ui,sans-serif';
  ctx.fillStyle=color;ctx.fillText(value,x,y,width);
 }
 function trim(value,width){
  if(ctx.measureText(value).width<=width)return value;
  while(value&&ctx.measureText(value+'…').width>width)value=value.slice(0,-1);
  return value+'…';
 }
 ctx.fillStyle='#0e1014';ctx.fillRect(0,0,1280,720);
 ctx.fillStyle='#171c24';ctx.fillRect(0,0,1280,66);
 ctx.fillStyle=lime;ctx.fillRect(24,21,5,25);
 text('Ricochet Lab',44,43,26,white,185,800);
 text(modeName(a.competition)+'   /   '+match.map,244,42,21,muted,525);
 text('第 '+a.round+' 局',850,42,21,white,120);
 text(clock(a.roundTick),962,42,21,white,98);
 text('精选   '+pad(index+1)+' / '+pad(total),1090,42,20,lime,163);
 const scale=Math.min(1000/field.width,620/field.height),w=field.width*scale,h=field.height*scale;
 ctx.fillStyle='#11171e';ctx.fillRect(20,80,1000,620);
 ctx.drawImage(field,20+(1000-w)/2,80+(620-h)/2,w,h);
 ctx.fillStyle='#191e26';ctx.fillRect(1036,80,224,620);
 text('精彩瞬间',1054,117,17,lime);
 ctx.font='700 22px system-ui,sans-serif';
 const label=Array.from(clip.label);
 let line='';
 for(let n=0;n<2;n++){
  while(label.length&&ctx.measureText(line+label[0]).width<189)line+=label.shift();
  text(n&&label.length?trim(line+'…',189):line,1054,152+31*n,22,white,189,700);
  line='';
 }
 ctx.fillStyle='#353c47';ctx.fillRect(1054,206,188,1);
 const live=a.tanks.filter(t=>t.hp>0);
 text('场上存活',1054,240,16,muted);
 text(live.length+' / '+a.tanks.length,1169,240,17,white,73);
 if(a.game?.wave)text('第 '+a.game.wave+' 波',1054,270,17,lime);
 else if(a.competition?.target)text(a.game.extra?'加时赛':'目标 '+a.competition.target+' 分',1054,270,17,lime);
 else text('先胜 '+a.rules.roundsToWin+' 局',1054,270,17,lime);
 const ids=new Set();
 for(const id of [clip.seat,clip.partner,focus])if(a.tanks[id])ids.add(id);
 for(const t of live){if(ids.size>=5)break;ids.add(t.id);}
 for(const t of a.tanks){if(ids.size>=5)break;if(!t.waiting)ids.add(t.id);}
 let y=317;
 for(const id of ids){
  const t=a.tanks[id],color=seatColor(t.team??id);
  text(pad(id+1),1054,y,18,color);
  ctx.font='600 17px system-ui,sans-serif';
  text(trim(match.seats[id].name,150),1088,y,17,white,150);
  for(let j=0;j<a.rules.health;j++){
   ctx.fillStyle=t.hp>j?color:'#414751';ctx.fillRect(1054+j*27,y+15,24,6);
  }
  const score=a.competition?.target?Math.floor(points(a.competition,a.game.byTeam[t.team]))+' 分':a.score[id]+' 胜';
  text(t.waiting?'候补':t.respawn?'复活中':!t.hp?'出局':score,1153,y+24,15,muted,86);
  y+=76;
 }
 ctx.fillStyle=lime;ctx.fillRect(0,715,1280*progress,5);
}

function nextFrame(signal){
 return new Promise((resolve,reject)=>{
  signal.throwIfAborted();
  const id=requestAnimationFrame(now=>{signal.removeEventListener('abort',abort);resolve(now);});
  function abort(){cancelAnimationFrame(id);reject(signal.reason);}
  signal.addEventListener('abort',abort,{once:true});
 });
}

function realtimeWriter(canvas,format){
 const stream=canvas.captureStream(30),chunks=[];
 let recorder,error;
 try{recorder=new MediaRecorder(stream,{mimeType:format.type,videoBitsPerSecond:5000000});}
 catch(e){stream.getTracks().forEach(t=>t.stop());throw e;}
 const stopped=new Promise(resolve=>{recorder.onstop=resolve;});
 recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
 recorder.onerror=e=>{error=e.error??Error('浏览器无法编码，请换一种格式。');};
 return {
  write(){
   if(error)throw error;
   if(recorder.state==='inactive')recorder.start(1000);
   else if(recorder.state==='paused')recorder.resume();
  },
  pause(){recorder.pause();},
  async finish(){
   recorder.stop();await stopped;
   if(error)throw error;
   if(!chunks.length)throw new Error('视频没有生成，请换一种格式重试。');
   return new Blob(chunks,{type:format.type.split(';')[0]});
  },
  close(){
   if(recorder.state!=='inactive')recorder.stop();
   stream.getTracks().forEach(track=>track.stop());
  }
 };
}

export async function recordClips(canvas,entries,mode,format,signal,notify){
 const field=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
 const director=new Director(),quiet=!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const settings={...directorOptions(),quiet},slow=!quiet&&$('autoSlow').value==='auto';
 const fixed=format.name==='MP4'&&await avcWriter(canvas);
 const writer=fixed||realtimeWriter(canvas,format);
 let player;
 try{
  for(const [i,entry] of entries.entries()){
   const {match,clip}=entry;
   notify(i/entries.length,'正在定位第 '+(i+1)+' 段');
   if(player?.match!==match)player=new Playback(match);
   while(player.seek(clip.start,performance.now()+10).tick!==clip.start)await nextFrame(signal);
   director.reset();
   let target=clip.start,last=await nextFrame(signal),now=last,finishedAt;
   let yielded=performance.now(),first=true;
   for(;;){
    signal.throwIfAborted();
    const a=player.seek(target);
    const live=a.tanks[clip.seat]?.hp;
    const views=director.update(a,now,mode,{...settings,hint:live?clip.seat:clip.partner,partner:live?clip.partner:null});
    const peak=slow&&a.tick>=clip.tick-24&&a.tick<=clip.tick+8&&a.tick<clip.end;
    renderArena(field,a,[],-1,false,views,peak);
    const progress=(i+(target-clip.start)/Math.max(1,clip.end-clip.start))/entries.length;
    compose(ctx,field,a,entry,i,entries.length,progress,director.picks[0]?.id);
    writer.write(first);first=false;
    notify(progress,'正在生成第 '+(i+1)+' / '+entries.length+' 段');
    if(a.tick===clip.end){
     finishedAt??=now;
     if(now-finishedAt>=350)break;
    }
    if(writer.step){
     if(performance.now()-yielded>12||writer.busy){
      do{await nextFrame(signal);}while(writer.busy);
      yielded=performance.now();
     }
     now=last+writer.step;
    }else now=await nextFrame(signal);
    target=Math.min(clip.end,target+Math.min(90,now-last)*.06*(peak ? .4 : 1));
    last=now;
   }
   if(i+1<entries.length)writer.pause?.();
  }
  const result=await writer.finish();
  signal.throwIfAborted();
  return result;
 }finally{writer.close();}
}

export function openVideoExport(entries,index,angle){
 const dialog=$('videoDialog'),canvas=$('videoPreview'),action=$('videoBuild'),cancel=$('videoCancel');
 if(!dialog.open)dialog.onclose?.();
 const scope=$('videoScope'),codec=$('videoFormat'),status=$('videoStatus'),bar=$('videoProgress');
 const options=videoFormats(canvas),mode=angle==='split'?'split':'director';
 let pending=null,file=null;
 function reset(){
  file=null;action.disabled=!options.length;scope.disabled=entries.length===1;
  codec.disabled=options.length<2;bar.hidden=canvas.hidden=true;
  action.textContent='生成视频';cancel.textContent='关闭';
  status.textContent=options.length?(mode==='split'?'智能分屏':'智能导演')+' · 720p 无声视频。在本机生成，请保持页面可见。':
   '此浏览器不支持画布视频录制，可使用 JSON 集锦。';
 }
 function hide(){
  if(document.hidden)pending?.abort(Error('页面已转入后台，录制停止。请保持页面可见并重试。'));
 }
 scope.replaceChildren(option('one','当前片段'),option('all','全部 '+entries.length+' 段'));
 scope.value='one';
 codec.replaceChildren(...options.map(({name})=>option(name,name)));
 codec.value=options[0]?.name??'';
 reset();scope.onchange=codec.onchange=reset;
 action.onclick=async()=>{
  if(pending||!options.length)return;
  if(file){download('ricochet-highlights.'+codec.value.toLowerCase(),file,file.type);return;}
  const selected=scope.value==='all'?entries:[entries[index]];
  const format=options.find(item=>item.name===codec.value);
  const controller=pending=new AbortController();
  action.disabled=codec.disabled=scope.disabled=true;
  cancel.textContent='取消生成';bar.value=0;bar.hidden=false;
  document.addEventListener('visibilitychange',hide);
  try{
   file=await recordClips(canvas,selected,mode,format,controller.signal,(progress,message)=>{
    if(progress>0)canvas.hidden=false;
    bar.value=progress;
    if(status.textContent!==message)status.textContent=message;
   });
   action.disabled=false;action.textContent='下载 '+format.name;
   cancel.textContent='关闭';bar.value=1;
   status.textContent='视频已生成 · '+(file.size/1048576).toFixed(1)+' MB';
   scope.disabled=entries.length===1;codec.disabled=options.length<2;
  }catch(e){
   if(dialog.open&&dialog.onclose===close){reset();status.textContent=e.message||'生成失败，请换一种格式重试。';}
  }finally{
   document.removeEventListener('visibilitychange',hide);pending=null;
  }
 };
 cancel.onclick=()=>dialog.close();
 function close(){
  if(dialog.open)return;
  pending?.abort();file=null;
  scope.onchange=codec.onchange=action.onclick=cancel.onclick=dialog.onclose=null;
  canvas.width=1280;
 }
 dialog.onclose=close;
 dialog.showModal();
}
