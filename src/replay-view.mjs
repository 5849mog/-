import {$,option,download,seatName} from './ui.mjs';
import {Playback,moments,clock} from './replay.mjs';
import {modeHud} from './mode-view.mjs';
import {renderArena,pickSeat,seatColor} from './render.mjs';
import {automatic} from './director.mjs';
import {clipsFor} from './highlights.mjs';
import {cameraControls,directorOptions,openDirectorPrefs} from './camera-controls.mjs';
import {openVideoExport} from './clip-video.mjs';
import {replayFile,playlistFile} from './storage.mjs';

export function showReplay(match,{tick=0,seat=-1,reel=false,playlist=null,library=null,onClose}={}){
 const view=$('replayDialog'),canvas=$('replayCanvas'),track=$('timeline'),follow=$('followSeat');
 // Native dialogs dispatch close asynchronously. Finish any previous
 // session before reusing the controls, even on immediate file imports.
 if(!view.open)view.onclose?.();
 const jump=$('jumpEvent'),play=$('playReplay'),star=$('starClip'),prefs=$('replayDirector');
 let player,events,localClips;
 let target=Math.max(0,Math.min(tick,match.ticks)),playing=false,last=0,scheduled=false,closed=false,failed=false,camera;
 const lens=cameraControls(canvas,$('replayZoom'),queue,directorOptions);
 const entries=playlist??clipsFor(match).map(clip=>({match,clip}));
 const clips=entries.map(e=>e.clip),picker=$('clipSelect'),toggle=$('playReel');
 const matches=new Map(entries.map(e=>[e.match,0]));
 let index=-1,number=0;
 for(const m of matches.keys())matches.set(m,++number);
 function setCamera(){
  prefs.hidden=!automatic(follow.value);
  lens.change(follow.value);
 }
 function loadMatch(next,angle){
  match=next;player=new Playback(match);camera=null;
  localClips=playlist?clipsFor(match):clips;events=moments(match);
  track.max=match.ticks;track.value=0;
  follow.replaceChildren(option('-1','全景'),option('director','智能导演'),option('split','智能分屏'),option('free','自由镜头'));
  match.seats.forEach((_,i)=>follow.append(option(String(i),seatName(match.seats,i))));
  follow.value=Number(angle)>=match.seats.length?'director':String(angle);
  setCamera();
  jump.replaceChildren(option('','关键时刻'));
  for(const e of events)jump.append(option(String(e.tick),clock(e.tick)+' · '+e.label));
 }
 loadMatch(match,seat);
 picker.replaceChildren(...entries.map(({clip:c,match:m},i)=>option(String(i),
  (i+1)+'/'+clips.length+'　'+(matches.size>1?'第'+matches.get(m)+'场 · ':'')+clock(c.tick)+' · '+c.label)));
 function clipError(message=''){
  $('clipError').hidden=!message;$('clipError').textContent=message;
 }
 function refreshStar(){
  const saved=library?.data.history.find(h=>h.id===match.id&&h.ticks===match.ticks);
  star.hidden=!saved?.replay||index<0;
  if(star.hidden)return;
  const starred=!!saved.replay.favorites?.includes(clips[index].tick);
  star.setAttribute('aria-pressed',String(starred));
  star.title=starred?'取消收藏':'收藏片段 · 随本机回放保留';
  star.setAttribute('aria-label',starred?'取消收藏':'收藏片段');
 }
 star.onclick=()=>{
  if(star.hidden)return;
  try{library.toggleClip(match,clips[index].tick);refreshStar();clipError();}
  catch(e){clipError(e.message);}
 };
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
  clipError();
  if(i>=0&&entries[i].match!==match){
   try{loadMatch(entries[i].match,follow.value);}
   catch(e){pause();failed=true;clipError(e.message);return;}
  }
  $('replayTitle').textContent=i>=0&&matches.size>1?'跨场集锦 · 第 '+matches.get(match)+' 场':'比赛回放';
  refreshStar();
  if(i<0)return;
  picker.value=String(i);target=clips[i].start;lens.reset();
 }
 function resume(){
  playing=true;play.textContent='暂停';last=performance.now();queue();
 }
 function startReel(){
  if(failed)return;
  from=to=null;segment();follow.value='director';setCamera();
  chooseClip(0);resume();
 }
 chooseClip(-1);
 toggle.onclick=()=>{if(index<0)startReel();else{pause();chooseClip(-1);queue();}};
 picker.onchange=()=>{chooseClip(Number(picker.value));resume();};
 $('exportVideo').onclick=()=>{
  if(failed)return;
  pause();queue();openVideoExport(match,{entries,index,angle:follow.value});
 };
 $('exportReel').onclick=()=>{
  try{
   const data=playlist?playlistFile(entries):replayFile(match,true);
   if(new Blob([data]).size>64*1024*1024)throw Error('集锦超过 64 MB，请缩小筛选范围后再导出。');
   download(playlist?'ricochet.playlist.json':'ricochet-'+match.seed+'.highlights.json',data);
   clipError();
  }catch(e){clipError(e.message);}
 };
 prefs.onclick=()=>{
  const resumeAfter=playing;pause();
  openDirectorPrefs(()=>{if(!closed){lens.reset();if(resumeAfter)resume();else queue();}});
 };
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
  const beat=index>=0?clips[index]:localClips.find(c=>c.start<=here&&here<=c.end);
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
  if(failed)return;
  try{
   const a=player.seek(target,performance.now()+10);
   if(a.tick!==Math.round(target)){
    $('replayTime').textContent='正在定位 · '+clock(a.tick)+' / '+clock(target);queue();return;
   }
   modeHud($('replayHud'),a,seatColor);
   const focus=Number(follow.value);
   const cue=index>=0?clips[index]:localClips.find(c=>c.start<=a.tick&&a.tick<=c.end);
   const live=a.tanks[cue?.seat]?.hp;
   const views=lens.views(a,now,live?cue.seat:cue?.partner,live?cue.partner:null);
   camera=renderArena(canvas,a,[],Number.isInteger(focus)?focus:-1,true,views,playing&&lens.slow);
   const t=a.tanks[focus];
   $('replayTime').textContent=clock(a.tick)+' / '+clock(match.ticks)+' · 第 '+a.round+' 局 · '+a.tick+' 帧'+
    (index>=0&&matches.size>1?' · '+match.map:'')+
    (t?' · '+t.hp+' HP · '+t.hits+' 命中':'')+(a.tick===match.ticks?(match.partial?' · 已结算局校验通过':' · 完赛校验通过'):'');
   track.value=String(Math.round(target));
   if(index<0?a.tick===match.ticks&&to===null:index===clips.length-1&&a.tick===clips[index].end)pause();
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
 follow.onchange=()=>{setCamera();queue();};
 canvas.onclick=e=>{
  if(!camera||lens.dragged)return;
  const id=pickSeat(canvas,camera,player.arena.tanks,e);
  follow.value=String(id);follow.onchange();
 };
 $('exportReplay').onclick=()=>download('ricochet-'+match.seed+'.replay.json',replayFile(match));
 $('exitReplay').onclick=()=>view.close();
 view.onclose=()=>{
  if(view.open||closed)return;
  for(const id of ['loopIn','loopOut','loopClear','prevMoment','nextMoment','backFive','aheadFive'])$(id).onclick=null;
  lens.dispose();toggle.onclick=picker.onchange=$('exportReel').onclick=star.onclick=prefs.onclick=$('exportVideo').onclick=null;
  picker.replaceChildren();view.onkeydown=null;jump.replaceChildren();follow.replaceChildren();
  closed=true;play.onclick=track.oninput=jump.onchange=follow.onchange=canvas.onclick=null;
  $('exportReplay').onclick=$('prevFrame').onclick=$('nextFrame').onclick=view.onclose=null;
  onClose?.();
 };
 $('replaySpeed').value='1';pause();view.showModal();view.scrollTop=0;view.focus?.();if(reel)startReel();else frame(performance.now());
}
