// Only the composited canvas is recorded. No microphone, screen sharing,
// server, player source code or team communications are involved.
import {avcWriter} from './clip-mp4.mjs';
import {Director,automatic} from './director.mjs';
import {directorOptions} from './camera-controls.mjs';
import {Playback,clock} from './replay.mjs';
import {renderArena,seatColor} from './render.mjs';
import {modeName,resultText,scoreText} from './modes.mjs';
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
const roundHold=1500,clipHold=350;

// Each settled round has its own start state at the previous round's end tick.
// Recorded durations include overtime and have no dependency on the time limit.
export function videoScopes(match,entries=[],index=-1){
 const choices=[];
 if(index>=0){
  choices.push({id:'one',label:'当前片段',items:[entries[index]],name:'ricochet-highlights'});
  if(entries.length>1)choices.push({id:'all',label:'全部 '+entries.length+' 段',items:entries,name:'ricochet-highlights'});
 }
 let end=0;
 const rounds=match.rounds.map(({round,ticks})=>{
  const start=end;end+=ticks;
  return {match,round,start,end};
 });
 const prefix='ricochet-'+match.seed+'-';
 choices.push({id:'match',label:(match.partial?'已结算部分':'整场比赛')+' · 共 '+rounds.length+' 局',items:rounds,
  name:prefix+(match.partial?'partial':'match')});
 if(rounds.length>1)for(const r of rounds){
  choices.push({id:'round-'+r.round,label:'仅第 '+r.round+' 局',items:[{...r,single:true}],name:prefix+'round-'+r.round});
 }
 return choices;
}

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
 const title=clip?'精选   '+pad(index+1)+' / '+pad(total):entry.single?'单局回放':match.partial?'已结算部分':'整场回放';
 text(title,1090,42,20,lime,163);
 const scale=Math.min(1000/field.width,620/field.height),w=field.width*scale,h=field.height*scale;
 ctx.fillStyle='#11171e';ctx.fillRect(20,80,1000,620);
 ctx.drawImage(field,20+(1000-w)/2,80+(620-h)/2,w,h);
 ctx.fillStyle='#191e26';ctx.fillRect(1036,80,224,620);
 const over=a.status!=='running';
 if(clip){
  text('精彩瞬间',1054,117,17,lime);
  ctx.font='700 22px system-ui,sans-serif';
  const label=Array.from(clip.label);
  let line='';
  for(let n=0;n<2;n++){
   while(label.length&&ctx.measureText(line+label[0]).width<189)line+=label.shift();
   text(n&&label.length?trim(line+'…',189):line,1054,152+31*n,22,white,189,700);
   line='';
  }
 }else if(over){
  const final=!entry.single&&a.status==='matchOver';
  const outcome=id=>resultText(a.competition,id,pad(id+1)+' 号');
  text(final?'整场结果':'本局结果',1054,117,17,lime);
  text(outcome(final?a.winner:a.roundWinner),1054,156,25,white,188,700);
  if(final&&a.winner!==a.roundWinner)text('本局 · '+outcome(a.roundWinner),1054,185,16,muted,188);
 }else{
  const timed=Number.isFinite(a.timeLeft);
  text(a.game?.extra?'加时剩余':timed?'本局剩余':'本局时限',1054,117,17,lime);
  text(timed?clock(Math.ceil(a.timeLeft)*60):'不限时',1054,161,32,white,188,700);
 }
 ctx.fillStyle='#353c47';ctx.fillRect(1054,206,188,1);
 const live=a.tanks.filter(t=>t.hp>0);
 text('场上存活',1054,240,16,muted);
 text(live.length+' / '+a.tanks.length,1169,240,17,white,73);
 if(a.game?.wave)text('第 '+a.game.wave+' 波',1054,270,17,lime);
 else if(a.competition?.target)text(a.game.extra?'加时赛':'目标 '+a.competition.target+' 分',1054,270,17,lime);
 else text('先胜 '+a.rules.roundsToWin+' 局',1054,270,17,lime);
 const ids=new Set();
 const featured=clip?[clip.seat,clip.partner,focus]:a.tanks.length<=5?a.tanks.map(t=>t.id):[a.winner,a.roundWinner,focus];
 for(const id of featured)if(a.tanks[id])ids.add(id);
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
  let score=a.score[id]+' 胜';
  if(a.competition?.target){
   const value=points(a.competition,a.game.byTeam[t.team]);
   const current=over?scoreText(value):a.game.extra?Math.floor(value*10)/10:Math.floor(value);
   score=current+' 分 · '+score;
  }
  text(over?score:t.waiting?'候补':t.respawn?'复活中':!t.hp?'出局':score,1143,y+24,15,muted,99);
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

const duration=entry=>{
 const {start,end}=entry.clip??entry;
 return (end-start)/.06+(entry.clip?clipHold:roundHold);
};
const totalDuration=entries=>entries.reduce((ms,e)=>ms+duration(e),0);

export async function recordVideo(canvas,entries,mode,format,signal,notify){
 const field=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
 const director=new Director(),quiet=!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const settings={...directorOptions(),quiet},slow=automatic(mode)&&!quiet&&$('autoSlow').value==='auto';
 const fixed=format.name==='MP4'&&await avcWriter(canvas);
 const writer=fixed||realtimeWriter(canvas,format);
 const total=totalDuration(entries);
 let player,elapsed=0;
 try{
  for(const [i,entry] of entries.entries()){
   signal.throwIfAborted();
   const {match,clip}=entry,{start,end}=clip??entry;
   const label=clip?'第 '+(i+1)+' / '+entries.length+' 段':'第 '+entry.round+' 局';
   notify(elapsed/total,'正在定位'+label);
   if(player?.match!==match)player=new Playback(match);
   while(player.seek(start,performance.now()+10).tick!==start)await nextFrame(signal);
   // Playback.seek(boundary) normally shows the preceding result. Preserve the
   // opening frame of the next round as well, without skipping its first step.
   if(!clip&&start>0)player.arena.nextRound();
   if(!clip&&player.arena.round!==entry.round)throw Error('回放与小局起点不匹配。');
   director.reset();
   let target=start,last=await nextFrame(signal),now=last,finishedAt;
   let yielded=performance.now(),first=true;
   const hold=clip?clipHold:roundHold;
   for(;;){
    signal.throwIfAborted();
    const a=player.seek(target);
    const live=clip&&a.tanks[clip.seat]?.hp;
    const views=automatic(mode)?director.update(a,now,mode,{...settings,
     hint:live?clip.seat:clip?.partner,partner:live?clip.partner:null}):null;
    const peak=!!clip&&slow&&a.tick>=clip.tick-24&&a.tick<=clip.tick+8&&a.tick<end;
    renderArena(field,a,[],-1,false,views,peak);
    if(a.tick===end)finishedAt??=now;
    // The encoded frame itself occupies a time step. Count it toward the
    // result hold and tolerate floating-point drift at 30 fps.
    const held=finishedAt==null?0:now-finishedAt+(writer.step||0);
    const done=held>=hold-1e-6;
    const progress=(elapsed+(a.tick-start)/.06+(done?hold:held))/total;
    compose(ctx,field,a,entry,i,entries.length,progress,director.picks[0]?.id);
    writer.write(first);first=false;
    notify(progress,'正在生成'+label+' · '+Math.floor(progress*100)+'%');
    if(done)break;
    if(writer.step){
     if(performance.now()-yielded>12||writer.busy){
      do{await nextFrame(signal);}while(writer.busy);
      yielded=performance.now();
     }
     now=last+writer.step;
    }else now=await nextFrame(signal);
    target=Math.min(end,target+Math.min(90,now-last)*.06*(peak ? .4 : 1));
    last=now;
   }
   elapsed+=duration(entry);
   if(clip&&i+1<entries.length)writer.pause?.();
  }
  notify(1,'正在封装视频…');
  const result=await writer.finish();
  signal.throwIfAborted();
  return result;
 }finally{writer.close();}
}

export function openVideoExport(match,{entries=[],index=-1,angle='wide'}={}){
 const dialog=$('videoDialog'),canvas=$('videoPreview'),action=$('videoBuild'),cancel=$('videoCancel');
 if(!dialog.open)dialog.onclose?.();
 const scope=$('videoScope'),codec=$('videoFormat'),camera=$('videoCamera'),status=$('videoStatus'),bar=$('videoProgress');
 const options=videoFormats(canvas),choices=videoScopes(match,entries,index);
 const selection=()=>choices.find(item=>item.id===scope.value);
 let pending=null,file=null;
 function unlock(){
  action.disabled=!options.length;scope.disabled=choices.length===1;
  codec.disabled=options.length<2;camera.disabled=false;
 }
 function reset(){
  file=null;unlock();bar.hidden=canvas.hidden=true;
  action.textContent='生成视频';cancel.textContent='关闭';
  const {items}=selection();
  const length=items[0].clip?'':'原速 · 约 '+clock(Math.ceil(totalDuration(items)/1000)*60)+' · ';
  status.textContent=options.length?length+'720p 无声视频。在本机生成，请保持页面可见。':
   '此浏览器不支持画布视频录制，可导出 JSON 回放。';
 }
 function hide(){
  if(document.hidden)pending?.abort(Error('页面已转入后台，录制停止。请保持页面可见并重试。'));
 }
 scope.replaceChildren(...choices.map(({id,label})=>option(id,label)));
 scope.value=choices[0].id;
 camera.value=automatic(angle)?angle:angle==='-1'||angle==='wide'?'wide':'director';
 codec.replaceChildren(...options.map(({name})=>option(name,name)));
 codec.value=options[0]?.name??'';
 reset();scope.onchange=codec.onchange=camera.onchange=reset;
 action.onclick=async()=>{
  if(pending||!options.length)return;
  const selected=selection();
  if(file){download(selected.name+'.'+codec.value.toLowerCase(),file,file.type);return;}
  const format=options.find(item=>item.name===codec.value);
  const controller=pending=new AbortController();
  action.disabled=codec.disabled=scope.disabled=camera.disabled=true;
  cancel.textContent='取消生成';bar.value=0;bar.hidden=false;
  document.addEventListener('visibilitychange',hide);
  try{
   file=await recordVideo(canvas,selected.items,camera.value,format,controller.signal,(progress,message)=>{
    if(progress>0)canvas.hidden=false;
    bar.value=progress;
    if(status.textContent!==message)status.textContent=message;
   });
   unlock();action.textContent='下载 '+format.name;
   cancel.textContent='关闭';bar.value=1;
   status.textContent='视频已生成 · '+(file.size/1048576).toFixed(1)+' MB';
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
  scope.onchange=codec.onchange=camera.onchange=action.onclick=cancel.onclick=dialog.onclose=null;
  canvas.width=1280;
 }
 dialog.onclose=close;
 dialog.showModal();
}
