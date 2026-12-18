import {$,option,download,seatName} from './ui.mjs';
import {Playback,moments,clock} from './replay.mjs';
import {modeHud} from './mode-view.mjs';
import {renderArena,pickSeat,seatColor} from './render.mjs';
import {highlightReel} from './director.mjs';
import {cameraControls} from './camera-controls.mjs';
import {replayFile} from './storage.mjs';

export function showReplay(match,{tick=0,seat=-1,reel=false}={}){
 const view=$('replayDialog'),canvas=$('replayCanvas'),track=$('timeline'),follow=$('followSeat');
 const player=new Playback(match),jump=$('jumpEvent'),play=$('playReplay');
 let target=Math.max(0,Math.min(tick,match.ticks)),playing=false,last=0,scheduled=false,closed=false,failed=false,camera;
 track.max=match.ticks;track.value=0;
 const lens=cameraControls(canvas,$('replayZoom'),queue);
 const clips=match.replay.highlights??highlightReel(match),picker=$('clipSelect'),toggle=$('playReel');
 let index=-1;
 follow.replaceChildren(option('-1','全景'),option('director','智能导演'),option('split','智能分屏'),option('free','自由镜头'));
 match.seats.forEach((_,i)=>follow.append(option(String(i),seatName(match.seats,i))));
 follow.value=String(seat);
 lens.change(follow.value);
 picker.replaceChildren(...clips.map((c,i)=>option(String(i),(i+1)+' / '+clips.length+'　'+clock(c.tick)+' · '+c.label)));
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
 function chooseClip(i){
  index=i;
  $('reelRow').hidden=i<0;
  toggle.setAttribute('aria-pressed',String(i>=0));
  toggle.textContent=i<0?'精彩集锦':'退出集锦';
  if(i<0)return;
  picker.value=String(i);target=clips[i].start;lens.reset();
 }
 function resume(){
  playing=true;play.textContent='暂停';last=performance.now();queue();
 }
 function startReel(){
  if(failed)return;
  from=to=null;segment();follow.value='director';lens.change(follow.value);
  chooseClip(0);resume();
 }
 chooseClip(-1);
 toggle.onclick=()=>{if(index<0)startReel();else{pause();chooseClip(-1);queue();}};
 picker.onchange=()=>{chooseClip(Number(picker.value));resume();};
 $('exportReel').onclick=()=>download('ricochet-'+match.seed+'.highlights.json',replayFile(match,true));
 function seek(t){
  pause();if(index>=0)chooseClip(-1);
  const next=Math.max(0,Math.min(match.ticks,t));
  if(Math.abs(next-target)>1)lens.reset();
  target=next;queue();
 }
 function stepEvent(direction){
  const found=direction>0?events.find(e=>e.tick>Math.round(target)):events.findLast(e=>e.tick<Math.round(target));
  seek(found?.tick??(direction>0?match.ticks:0));
 }
 $('loopIn').onclick=()=>{
  pause();if(index>=0)chooseClip(-1);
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
  const speed=Number($('replaySpeed').value);
  const here=player.arena.tick;
  const beat=index>=0?clips[index]:clips.find(c=>c.start<=here&&here<=c.end);
  const peak=beat&&here>=beat.tick-24&&here<=beat.tick+8;
  const rate=lens.speed(now,playing&&speed===1&&$('autoSlow').value==='auto',peak);
  // A long jump may take several RAF budgets. Freeze the transport until the
  // requested frame has actually arrived, including the first frame of a clip.
  if(playing&&here===Math.round(target)){
   const end=clips[index]?.end??to??match.ticks;
   if(index>=0&&here>=end){
    if(index+1<clips.length)chooseClip(index+1);
    else pause();
   }else if(to!==null&&here>=end){target=from;lens.reset();}
   else target=Math.min(end,target+Math.min(150,Math.max(0,now-last))*.06*speed*rate);
  }
  last=now;
  try{
   const a=player.seek(target,performance.now()+10);
   if(a.tick!==Math.round(target)){queue();return;}
   modeHud($('replayHud'),a,seatColor);
   const focus=Number(follow.value);
   const cue=index>=0?clips[index]:clips.find(c=>c.start<=a.tick&&a.tick<=c.end);
   const views=lens.views(a,now,cue?.seat);
   camera=renderArena(canvas,a,[],Number.isInteger(focus)?focus:-1,true,views,playing&&lens.slow);
   const t=a.tanks[focus];
   $('replayTime').textContent=clock(a.tick)+' / '+clock(match.ticks)+' · 第 '+a.round+' 局 · '+a.tick+' 帧'+
    (t?' · '+t.hp+' HP · '+t.hits+' 命中':'')+(a.tick===match.ticks?(match.partial?' · 已结算局校验通过':' · 完赛校验通过'):'');
   track.value=String(Math.round(target));
   if((a.tick===match.ticks&&to===null)||(index===clips.length-1&&a.tick===clips[index].end))pause();
   if(playing)queue();
  }catch(e){pause();failed=true;$('replayTime').textContent=e.message;}
 }
 play.onclick=()=>{
  if(failed)return;
  if(playing){pause();queue();return;}
  if(index>=0&&target>=clips[index].end)chooseClip(index===clips.length-1?0:index+1);
  else if(to!==null&&(target<from||target>=to))target=from;
  else if(target>=match.ticks)target=0;
  resume();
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
 follow.onchange=()=>{lens.change(follow.value);queue();};
 canvas.onclick=e=>{
  if(!camera||lens.dragged)return;
  const id=pickSeat(canvas,camera,player.arena.tanks,e);
  follow.value=String(id);follow.onchange();
 };
 $('exportReplay').onclick=()=>download('ricochet-'+match.seed+'.replay.json',replayFile(match));
 $('exitReplay').onclick=()=>view.close();
 view.onclose=()=>{
  for(const id of ['loopIn','loopOut','loopClear','prevMoment','nextMoment','backFive','aheadFive'])$(id).onclick=null;
  lens.dispose();toggle.onclick=picker.onchange=$('exportReel').onclick=null;
  picker.replaceChildren();view.onkeydown=null;jump.replaceChildren();follow.replaceChildren();
  closed=true;play.onclick=track.oninput=jump.onchange=follow.onchange=canvas.onclick=null;
  $('exportReplay').onclick=$('prevFrame').onclick=$('nextFrame').onclick=view.onclose=null;
 };
 $('replaySpeed').value='1';pause();view.showModal();view.scrollTop=0;view.focus?.();if(reel)startReel();else frame(performance.now());
}
