import {Arena,DT,EMPTY_ACTION} from './engine.mjs';
import {BOT_NAMES} from './bots.mjs';
import {BotController,DEFAULT_SOURCE} from './controller.mjs';
const $=id=>document.getElementById(id);
const canvas=$('arena'),ctx=canvas.getContext('2d');
const colors=['#57bdf7','#f3ae66'];
let arena=new Arena({seed:5849}),controllers=[],mode='human',activeMode='human',running=false,paused=false,last=performance.now(),acc=0,roundDelay=0,editSide=0,configured=['human','bank'],sources=[DEFAULT_SOURCE,DEFAULT_SOURCE],effects=[];
let input={keys:new Set(),move:[0,0],aim:null,mouseFire:false,joyFire:false,buttonFire:false};
const botLabels={...BOT_NAMES,human:'玩家',custom:'自定义算法'};
function announce(msg,error=false){$('notice').textContent=msg;$('notice').classList.toggle('error',error);}
function log(message){const li=document.createElement('li');li.textContent='['+String(arena.round).padStart(2,'0')+'] '+message;$('log').prepend(li);while($('log').children.length>16)$('log').lastChild.remove();}
function modeSet(value){
 mode=value;$('humanMode').classList.toggle('selected',value==='human');$('botMode').classList.toggle('selected',value==='bot');
 $('humanMode').setAttribute('aria-pressed',String(value==='human'));$('botMode').setAttribute('aria-pressed',String(value==='bot'));
 $('bot0').disabled=value==='human';$('bot0').value=value==='human'?'human':($('bot0').value==='human'?'pursuit':$('bot0').value);
}
$('humanMode').onclick=()=>modeSet('human');$('botMode').onclick=()=>modeSet('bot');
$('bot0').onchange=()=>{if($('bot0').value==='human'&&mode==='bot')$('bot0').value='pursuit';};
$('source').value=sources[0];
$('source').addEventListener('input',()=>{sources[editSide]=$('source').value;});
function selectEditor(i){editSide=i;$('source').value=sources[i];for(let j=0;j<2;j++){$('edit'+j).classList.toggle('selected',i===j);$('edit'+j).setAttribute('aria-pressed',String(i===j));}}
$('edit0').onclick=()=>selectEditor(0);$('edit1').onclick=()=>selectEditor(1);
$('restore').onclick=()=>{$('source').value=sources[editSide]=DEFAULT_SOURCE;announce('示例已恢复');};
$('loadFile').onclick=()=>$('file').click();
$('file').onchange=async()=>{const file=$('file').files[0],side=editSide;if(!file)return;if(file.size>262144){announce('文件超过 256 KB',true);return;}try{sources[side]=await file.text();if(side===editSide)$('source').value=sources[side];announce('已导入 '+file.name);}catch{announce('读取失败',true);}finally{$('file').value='';}};
$('useBot').onclick=()=>{if(editSide===0)modeSet('bot');$('bot'+editSide).value='custom';announce((editSide===0?'蓝方':'橙方')+'已选择自定义算法；启动新对局生效。');};
function clearInput(){input.keys.clear();input.move=[0,0];input.mouseFire=input.joyFire=input.buttonFire=false;input.aim=null;}
function start(){
 controllers.forEach(c=>c?.dispose());clearInput();effects=[];
 const raw=Number($('seed').value);const seed=Number.isFinite(raw)?Math.max(0,Math.min(4294967295,Math.trunc(raw))):5849;$('seed').value=seed;
 arena=new Arena({seed,rules:{roundsToWin:Number($('wins').value)}});
 activeMode=mode;configured=[activeMode==='human'?'human':$('bot0').value,$('bot1').value];
 if(configured[0]==='human'&&activeMode==='bot')configured[0]='pursuit';
 controllers=configured.map((kind,i)=>kind==='human'?null:new BotController(kind,sources[i],msg=>{log((i===0?'蓝方':'橙方')+'算法停止：'+msg);announce(msg,true);}));
 document.body.classList.toggle('spectator',activeMode==='bot');
 running=true;paused=false;acc=0;roundDelay=0;last=performance.now();$('pause').disabled=false;$('pause').textContent='暂停';
 $('overlay').hidden=true;$('log').replaceChildren();log('新对局 · Seed '+seed);
 configured.forEach((kind,i)=>{$('name'+i).textContent=botLabels[kind]||kind;});refresh();
}
$('start').onclick=start;$('overlayStart').onclick=start;
$('pause').onclick=()=>{if(!running)return;paused=!paused;clearInput();acc=0;$('pause').textContent=paused?'继续':'暂停';refresh();};
const keySet=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space']);
window.addEventListener('keydown',e=>{if(e.target.closest?.('input,textarea,select,button'))return;if(keySet.has(e.code)&&activeMode==='human'){e.preventDefault();input.keys.add(e.code);}});
window.addEventListener('keyup',e=>input.keys.delete(e.code));window.addEventListener('blur',clearInput);
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearInput();acc=0;}});
function pointAim(e){const r=canvas.getBoundingClientRect(),t=arena.tanks[0];input.aim=Math.atan2((e.clientY-r.top)*arena.map.height/r.height-t.y,(e.clientX-r.left)*arena.map.width/r.width-t.x);}
canvas.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&activeMode==='human')pointAim(e);});
canvas.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button===0&&activeMode==='human'){pointAim(e);input.mouseFire=true;canvas.setPointerCapture(e.pointerId);}});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(ev,()=>input.mouseFire=false);
function joystick(el,change,end){
 let pointer=null;const knob=el.querySelector('.knob');
 function update(e){const r=el.getBoundingClientRect(),max=r.width*.32;let x=(e.clientX-r.left-r.width/2)/max,y=(e.clientY-r.top-r.height/2)/max;const l=Math.hypot(x,y);if(l>1){x/=l;y/=l;}knob.style.transform='translate('+x*max+'px,'+y*max+'px)';change(x,y);}
 el.addEventListener('pointerdown',e=>{if(pointer!==null)return;pointer=e.pointerId;el.setPointerCapture(pointer);update(e);});
 el.addEventListener('pointermove',e=>{if(e.pointerId===pointer)update(e);});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(ev,e=>{if(e.pointerId!==pointer)return;pointer=null;knob.style.transform='';end();});
}
joystick($('moveJoy'),(x,y)=>{input.move=[x,y];},()=>{input.move=[0,0];});
joystick($('aimJoy'),(x,y)=>{if(Math.hypot(x,y)>.18){input.aim=Math.atan2(y,x);input.joyFire=true;}else input.joyFire=false;},()=>{input.joyFire=false;});
$('fire').addEventListener('pointerdown',e=>{input.buttonFire=true;$('fire').setPointerCapture(e.pointerId);});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])$('fire').addEventListener(ev,()=>input.buttonFire=false);
function human(){const k=input.keys;return {moveX:input.move[0]+Number(k.has('KeyD')||k.has('ArrowRight'))-Number(k.has('KeyA')||k.has('ArrowLeft')),moveY:input.move[1]+Number(k.has('KeyS')||k.has('ArrowDown'))-Number(k.has('KeyW')||k.has('ArrowUp')),aim:input.aim,fire:input.mouseFire||input.joyFire||input.buttonFire||k.has('Space')};}
function tick(){
 const events=arena.step(configured.map((kind,i)=>kind==='human'?human():controllers[i]?.decide(arena.snapshot(i))||EMPTY_ACTION));
 for(const e of events){
  if(e.type==='hit'){effects.push({x:e.x,y:e.y,color:colors[e.id],life:.34});log((e.id?'橙方':'蓝方')+'被命中'+(e.owner===e.id?' · 反弹自伤':''));}
  if(e.type==='roundOver'||e.type==='matchOver'){log(e.winner===null?(e.type==='matchOver'?'比赛平局':'本局平局'):(e.winner?'橙方':'蓝方')+'赢得'+(e.type==='matchOver'?'比赛':'本局'));roundDelay=1.7;}
 }
 effects=effects.filter(e=>(e.life-=DT)>0);
}
function refresh(){
 for(let i=0;i<2;i++){const t=arena.tanks[i],hp=$('hp'+i);hp.replaceChildren(...Array.from({length:arena.rules.health},(_,j)=>{const el=document.createElement('i');if(j>=t.hp)el.className='empty';return el;}));$('score'+i).textContent=arena.score[i];$('stats'+i).textContent=t.shots+' / '+t.hits;}
 const seconds=Math.max(0,Math.ceil(arena.rules.roundTime-arena.roundTick*DT));
 $('timer').textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
 $('round').textContent='ROUND '+String(arena.round).padStart(2,'0');$('mapLabel').textContent='FIELD '+String(arena.map.variant+1).padStart(2,'0');$('bullets').textContent=arena.bullets.length;
 $('state').textContent=!running?'待命':paused?'暂停':arena.status==='roundOver'?'下一局准备中':arena.status==='matchOver'?'比赛结束':controllers.some(c=>c&&!c.ready&&!c.failed)?'算法初始化':'对战中';
}
function draw(){
 const {map,tanks,bullets}=arena,w=map.width,h=map.height;
 ctx.fillStyle='#101f2a';ctx.fillRect(0,0,w,h);ctx.strokeStyle='#1b303d';ctx.lineWidth=1;ctx.beginPath();for(let x=0;x<=w;x+=30){ctx.moveTo(x,0);ctx.lineTo(x,h);}for(let y=0;y<=h;y+=30){ctx.moveTo(0,y);ctx.lineTo(w,y);}ctx.stroke();
 ctx.strokeStyle='#29414e';ctx.lineWidth=2;ctx.strokeRect(2,2,w-4,h-4);
 ctx.setLineDash([6,9]);ctx.strokeStyle='#29414e';ctx.beginPath();ctx.moveTo(w/2,0);ctx.lineTo(w/2,h);ctx.stroke();ctx.setLineDash([]);
 for(const wall of map.walls){
  ctx.fillStyle='#09141b';ctx.fillRect(wall.x+3,wall.y+4,wall.w,wall.h);ctx.fillStyle='#395262';ctx.fillRect(wall.x,wall.y,wall.w,wall.h);ctx.strokeStyle='#688191';ctx.lineWidth=2;ctx.strokeRect(wall.x+1,wall.y+1,wall.w-2,wall.h-2);
  ctx.strokeStyle='#293d4b';ctx.lineWidth=1;for(let x=wall.x+8;x<wall.x+wall.w;x+=12){ctx.beginPath();ctx.moveTo(x,wall.y+4);ctx.lineTo(x,wall.y+wall.h-4);ctx.stroke();}
 }
 for(const t of tanks){
  const col=colors[t.id];ctx.save();ctx.translate(t.x,t.y);ctx.globalAlpha=t.hp>0?1:.35;ctx.rotate(t.heading);
  ctx.fillStyle='#0b151b';ctx.fillRect(-20,-17,40,10);ctx.fillRect(-20,7,40,10);
  ctx.fillStyle=col;ctx.fillRect(-15,-11,30,22);ctx.fillStyle='#121e27';ctx.fillRect(-12,-7,14,14);ctx.fillStyle=col;ctx.fillRect(7,-6,5,12);
  ctx.restore();ctx.save();ctx.translate(t.x,t.y);ctx.rotate(t.aim);ctx.globalAlpha=t.hp>0?1:.35;ctx.strokeStyle='#07131b';ctx.lineWidth=11;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(27,0);ctx.stroke();ctx.strokeStyle=col;ctx.lineWidth=7;ctx.stroke();ctx.fillStyle='#182b38';ctx.beginPath();ctx.arc(0,0,9,0,Math.PI*2);ctx.fill();ctx.strokeStyle=col;ctx.lineWidth=2;ctx.stroke();ctx.restore();
  ctx.fillStyle=col;ctx.font='bold 11px system-ui';ctx.textAlign='center';ctx.fillText(t.id?'02':'01',t.x,t.y-25);
 }
 for(const b of bullets){ctx.strokeStyle=colors[b.owner]+'77';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(b.x,b.y);ctx.lineTo(b.x-b.vx*.035,b.y-b.vy*.035);ctx.stroke();ctx.fillStyle=colors[b.owner];ctx.beginPath();ctx.arc(b.x,b.y,3.5,0,Math.PI*2);ctx.fill();}
 for(const e of effects){ctx.globalAlpha=e.life/.34;ctx.strokeStyle=e.color;ctx.lineWidth=3;ctx.beginPath();ctx.arc(e.x,e.y,8+(1-e.life/.34)*35,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1;}
}
function finish(){
 running=false;controllers.forEach(c=>c?.dispose());$('pause').disabled=true;
 $('overlay').hidden=false;$('overlay').querySelector('.eyebrow').textContent='MATCH COMPLETE';$('overlay').querySelector('h1').textContent=arena.winner===null?'比赛平局':(arena.winner===0?'蓝方':'橙方')+'获胜';$('overlay').querySelector('p:not(.eyebrow)').textContent=arena.score.join(' : ')+' · '+arena.round+' 局';$('overlayStart').firstChild.textContent='再来一局 ';
 $('state').textContent='比赛结束';
}
let lastRefresh=0;
function loop(now){
 const elapsed=Math.min(.1,(now-last)/1000);last=now;
 if(running&&!paused&&!document.hidden){
  if(arena.status==='roundOver'||arena.status==='matchOver'){
   roundDelay-=elapsed;
   if(roundDelay<=0){if(arena.status==='matchOver')finish();else{arena.nextRound();controllers.forEach(c=>{if(c){c.action={...EMPTY_ACTION};c.lastTick=-60;}});effects=[];log('第 '+arena.round+' 局开始');}acc=0;}
  }else if(controllers.every(c=>!c||c.ready||c.failed)){
   acc+=elapsed*Number($('speed').value);let steps=0;
   while(acc>=DT&&steps++<24&&arena.status==='running'){tick();acc-=DT;}
  }
 }
 draw();if(now-lastRefresh>100){if(running)refresh();lastRefresh=now;}requestAnimationFrame(loop);
}
refresh();requestAnimationFrame(loop);
