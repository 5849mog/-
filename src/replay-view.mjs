import {$,option,download,seatName} from './ui.mjs';
import {Playback,moments,clock} from './replay.mjs';
import {renderArena} from './render.mjs';
import {replayFile} from './storage.mjs';

export function showReplay(match){
 const view=$('replayDialog'),canvas=$('replayCanvas'),track=$('timeline'),follow=$('followSeat');
 const player=new Playback(match),jump=$('jumpEvent'),play=$('playReplay');
 let target=0,playing=false,last=0,scheduled=false,closed=false,failed=false,camera;
 track.max=match.ticks;track.value=0;
 follow.replaceChildren(option('-1','全景'));
 match.seats.forEach((_,i)=>follow.append(option(String(i),seatName(match.seats,i))));
 follow.value='-1';
 jump.replaceChildren(option('','关键时刻'));
 for(const e of moments(match))jump.append(option(String(e.tick),clock(e.tick)+' · '+e.label));
 function queue(){
  if(!scheduled&&!closed&&!failed){scheduled=true;requestAnimationFrame(frame);}
 }
 function pause(){playing=false;play.textContent='播放';}
 function seek(t){pause();target=Math.max(0,Math.min(match.ticks,t));queue();}
 function frame(now){
  scheduled=false;
  if(closed||failed)return;
  if(playing){
   target=Math.min(match.ticks,target+Math.min(150,now-last)*.06*Number($('replaySpeed').value));last=now;
  }
  try{
   const a=player.seek(target,performance.now()+10);
   camera=renderArena(canvas,a,[],Number(follow.value),true);
   const t=a.tanks[Number(follow.value)];
   $('replayTime').textContent=clock(a.tick)+' / '+clock(match.ticks)+' · 第 '+a.round+' 局 · '+a.tick+' 帧'+
    (t?' · '+t.hp+' HP · '+t.hits+' 命中':'')+(a.tick===match.ticks?' · 完赛校验通过':'');
   track.value=String(Math.round(target));
   if(a.tick===match.ticks)pause();
   if(playing||a.tick!==Math.round(target))queue();
  }catch(e){pause();failed=true;$('replayTime').textContent=e.message;}
 }
 play.onclick=()=>{
  if(failed)return;
  if(playing)return pause();
  if(player.arena.tick>=match.ticks)target=0;
  playing=true;play.textContent='暂停';last=performance.now();queue();
 };
 track.oninput=()=>seek(Number(track.value));
 $('prevFrame').onclick=()=>seek(Math.round(target)-1);
 $('nextFrame').onclick=()=>seek(Math.round(target)+1);
 jump.onchange=()=>{if(jump.value!=='')seek(Number(jump.value));jump.value='';};
 follow.onchange=queue;
 canvas.onclick=e=>{
  if(!camera)return;
  const rect=canvas.getBoundingClientRect();
  const x=camera.x+(e.clientX-rect.left)/rect.width*camera.w,y=camera.y+(e.clientY-rect.top)/rect.height*camera.h;
  let best=Math.max(26,18*camera.w/rect.width),id=-1;
  for(const t of player.arena.tanks){
   const d=Math.hypot(t.x-x,t.y-y);
   if(d<best){best=d;id=t.id;}
  }
  follow.value=String(id);queue();
 };
 $('exportReplay').onclick=()=>download('ricochet-'+match.seed+'.replay.json',replayFile(match));
 $('exitReplay').onclick=()=>view.close();
 view.onclose=()=>{
  closed=true;play.onclick=track.oninput=jump.onchange=follow.onchange=canvas.onclick=null;
  $('exportReplay').onclick=$('prevFrame').onclick=$('nextFrame').onclick=view.onclose=null;
 };
 $('replaySpeed').value='1';pause();view.showModal();frame(performance.now());
}
