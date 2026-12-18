import {modeName} from './modes.mjs';
import {modeHud} from './mode-view.mjs';
import {DT} from './engine.mjs';
import {seatColor} from './render.mjs';

const $=id=>document.getElementById(id);
const pad=n=>String(n).padStart(2,'0');
export function write(node,value){
 const text=String(value);
 if(node.textContent!==text)node.textContent=text;
}
function part(tag,cls){
 const node=document.createElement(tag);
 node.className=cls;
 return node;
}
function seat(index,health){
 const card=part('button','score-seat'),name=part('strong','seat-name'),points=part('b','points');
 const id=part('span','seat-id'),hp=part('span','hp'),stats=part('div','seat-detail');
 const bars=Array.from({length:health},()=>part('i',''));
 hp.append(...bars);
 card.style.color=seatColor(index);card.dataset.seat=String(index);
 write(id,pad(index+1));
 card.append(id,name,points,hp);
 return {card,name,id,points,hp,bars,stats};
}

// Keep the scoreboard independent of decision timing and worker message frequency.
export class MatchHud {
 rows=[];
 events=[];
 logDirty=false;
 reset(){
  this.events.length=0;
  this.logDirty=true;
 }
 log(round,message){
  this.events.unshift('第 '+round+' 局　'+message);
  if(this.events.length>20)this.events.pop();
  this.logDirty=true;
 }
 update(arena,seats,controllers,state,fast,watch=null,follow=-1){
  if(this.rows.length!==seats.length||this.rows[0].bars.length!==arena.rules.health){
   this.rows=seats.map((_,i)=>seat(i,arena.rules.health));
   const board=$('scoreboard'),stats=$('seatStats');
   board.replaceChildren();stats.replaceChildren();
   for(const row of this.rows){board.append(row.card);stats.append(row.stats);}
  }
  modeHud($('objectiveHud'),arena,seatColor,false);
  const seconds=Math.max(0,Math.ceil(arena.rules.roundTime+(arena.game?.extra||0)-arena.roundTick*DT));
  write($('timer'),fast?'--:--':pad(Math.floor(seconds/60))+':'+pad(seconds%60));
  write($('round'),fast?'':'第 '+arena.round+' 局');
  write($('state'),state);
  write($('mapLabel'),arena.map.name);
  write($('modeLabel'),modeName(arena.competition));
  this.rows.forEach((row,i)=>{
   const t=arena.tanks[i],failed=controllers[i]?.failed;
   const label=t.waiting?'候补':t.respawn?'复活 '+Math.ceil((t.respawn-arena.roundTick)/60)+' 秒':
    (seats[i].versioned?'v'+seats[i].revision+' · ':'')+seats[i].name;
   if(row.side!==(t.team??i)){row.side=t.team??i;row.card.style.color=seatColor(row.side);}
   if(row.watch!==watch){
    row.watch=watch;row.card.disabled=!watch;
    row.card.onclick=watch?()=>watch(i):null;
   }
   const active=follow===i;
   if(row.active!==active){row.active=active;row.card.setAttribute('aria-pressed',String(active));}
   if(row.name.title!==label)row.name.title=label;
   const title=watch?label+' · 点击切换跟随':'';
   if(row.card.title!==title)row.card.title=title;
   write(row.name,failed?'算法异常':label);
   write(row.points,fast?'–':t.cargo?'◆'+t.cargo:arena.score[i]);
   const dead=!fast&&t.hp<=0;
   if(dead!==row.dead){row.dead=dead;row.card.classList.toggle('dead',dead);}
   if(!!failed!==row.failed){row.failed=!!failed;row.card.classList.toggle('failed',row.failed);}
   if(row.hp.hidden!==fast)row.hp.hidden=fast;
   if(!fast&&row.health!==t.hp){
    row.health=t.hp;
    row.hp.setAttribute('aria-label','生命值 '+t.hp);
    row.bars.forEach((bar,j)=>bar.classList.toggle('empty',j>=t.hp));
   }
  });
 }
 details(arena,controllers){
  if(!$('metrics').open)return;
  write($('alive'),arena.tanks.filter(t=>t.hp>0).length+' / '+arena.playerCount);
  write($('bullets'),arena.bullets.length);
  write($('hits'),arena.tanks.reduce((sum,t)=>sum+t.hits,0));
  this.rows.forEach((row,i)=>{
   const t=arena.tanks[i],c=controllers[i];
   write(row.stats,pad(i+1)+'　'+t.shots+' 射击 · '+t.hits+' 命中 · '+t.kills+' 淘汰'+
    (c?.failed?' · 算法已停用':c?.decisions?' · 决策峰值 '+Math.ceil(c.maxElapsed)+' ms':''));
  });
  if(this.logDirty){
   $('log').replaceChildren(...this.events.map(message=>{
    const item=part('li','');write(item,message);return item;
   }));
   this.logDirty=false;
  }
 }
}
