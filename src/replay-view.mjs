import {$,option,download,seatName} from './ui.mjs';
import {Playback,moments,clock} from './replay.mjs';
import {modeHud} from './mode-view.mjs';
import {renderArena,pickSeat,seatColor} from './render.mjs';
import {replayFile} from './storage.mjs';

export function showReplay(match,{tick=0,seat=-1}={}){
 const view=$('replayDialog'),canvas=$('replayCanvas'),track=$('timeline'),follow=$('followSeat');
 const player=new Playback(match),jump=$('jumpEvent'),play=$('playReplay');
 let target=Math.max(0,Math.min(tick,match.ticks)),playing=false,last=0,scheduled=false,closed=false,failed=false,camera;
 track.max=match.ticks;track.value=0;
 follow.replaceChildren(option('-1','全景'));
 match.seats.forEach((_,i)=>follow.append(option(String(i),seatName(match.seats,i))));
 follow.value=String(seat);
 jump.replaceChildren(option('','关键时刻'));
 const events=moments(match);
 for(const e of events)jump.append(option(String(e.tick),clock(e.tick)+' · '+e.label));
 function queue(){
  if(!scheduled&&!closed&&!failed){scheduled=true;requestAnimationFrame(frame);}
 }
 function pause(){playing=false;play.textContent='播放';}
 let from=null,to=null;
 function segment(){
  $('loopClear').disabled=from===null;
  $('loopOut').disabled=from===null;
  $('loopNote').textContent=from===null?'暂停到想看的位置，依次设置 A 和 B。':
   'A '+clock(from)+'（'+from+' 帧）'+(to===null?' · 请设定更晚的终点':' → B '+clock(to)+'（'+to+' 帧） · 循环已开启');
 }
 function seek(t){pause();target=Math.max(0,Math.min(match.ticks,t));queue();}
 function stepEvent(direction){
  const found=direction>0?events.find(e=>e.tick>Math.round(target)):events.findLast(e=>e.tick<Math.round(target));
  seek(found?.tick??(direction>0?match.ticks:0));
 }
 $('loopIn').onclick=()=>{
  pause();
  if(player.arena.tick===match.ticks){$('loopNote').textContent='起点需要早于最后一帧。';return;}
  from=player.arena.tick;to=null;segment();
 };
 $('loopOut').onclick=()=>{
  pause();
  if(from===null||player.arena.tick<=from){$('loopNote').textContent='终点必须晚于起点。';return;}
  to=player.arena.tick;segment();seek(from);
 };
 $('loopClear').onclick=()=>{from=to=null;segment();};
 $('replaySegment').open=false;segment();
 $('prevMoment').onclick=()=>stepEvent(-1);$('nextMoment').onclick=()=>stepEvent(1);
 $('backFive').onclick=()=>seek(target-300);$('aheadFive').onclick=()=>seek(target+300);
 function frame(now){
  scheduled=false;
  if(closed||failed)return;
  if(playing){
   const end=to??match.ticks;
   if(to!==null&&player.arena.tick>=end)target=from;
   else target=Math.min(end,target+Math.min(150,Math.max(0,now-last))*.06*Number($('replaySpeed').value));
   last=now;
  }
  try{
   const a=player.seek(target,performance.now()+10);
   modeHud($('replayHud'),a,seatColor);
   camera=renderArena(canvas,a,[],Number(follow.value),true);
   const t=a.tanks[Number(follow.value)];
   $('replayTime').textContent=clock(a.tick)+' / '+clock(match.ticks)+' · 第 '+a.round+' 局 · '+a.tick+' 帧'+
    (t?' · '+t.hp+' HP · '+t.hits+' 命中':'')+(a.tick===match.ticks?(match.partial?' · 已结算局校验通过':' · 完赛校验通过'):'');
   track.value=String(Math.round(target));
   if(a.tick===match.ticks&&to===null)pause();
   if(playing||a.tick!==Math.round(target))queue();
  }catch(e){pause();failed=true;$('replayTime').textContent=e.message;}
 }
 play.onclick=()=>{
  if(failed)return;
  if(playing)return pause();
  if(to!==null&&(target<from||target>=to))target=from;
  else if(target>=match.ticks)target=0;
  playing=true;play.textContent='暂停';last=performance.now();queue();
 };
 view.onkeydown=e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.target.closest?.('input,select,textarea'))return;
  const step=e.shiftKey?1:300;
  if(e.code==='Space'){
   if(e.target.closest?.('button,summary'))return;
   if(!e.repeat)play.click();
  }else if(e.code==='ArrowRight')seek(target+step);
  else if(e.code==='ArrowLeft')seek(target-step);
  else if(e.code==='Home')seek(0);
  else if(e.code==='End')seek(match.ticks);
  else return;
  e.preventDefault();
 };
 track.oninput=()=>seek(Number(track.value));
 $('prevFrame').onclick=()=>seek(Math.round(target)-1);
 $('nextFrame').onclick=()=>seek(Math.round(target)+1);
 jump.onchange=()=>{if(jump.value!=='')seek(Number(jump.value));jump.value='';};
 follow.onchange=queue;
 canvas.onclick=e=>{
  if(!camera)return;
  const id=pickSeat(canvas,camera,player.arena.tanks,e);
  follow.value=String(id);queue();
 };
 $('exportReplay').onclick=()=>download('ricochet-'+match.seed+'.replay.json',replayFile(match));
 $('exitReplay').onclick=()=>view.close();
 view.onclose=()=>{
  for(const id of ['loopIn','loopOut','loopClear','prevMoment','nextMoment','backFive','aheadFive'])$(id).onclick=null;
  view.onkeydown=null;jump.replaceChildren();follow.replaceChildren();
  closed=true;play.onclick=track.oninput=jump.onchange=follow.onchange=canvas.onclick=null;
  $('exportReplay').onclick=$('prevFrame').onclick=$('nextFrame').onclick=view.onclose=null;
 };
 $('replaySpeed').value='1';pause();view.showModal();view.scrollTop=0;view.focus?.();frame(performance.now());
}
