import {$,element,button,seatName} from './ui.mjs';
import {RULES} from './engine.mjs';
import {clock} from './replay.mjs';
import {showReplay} from './replay-view.mjs';

// Impact ticks restart each round. Playback is indexed from the match start.
export function* seatEvents(matches,seat,onlyRound=null){
 for(const [game,m] of matches.entries()){
  let offset=0;
  for(const r of m.rounds){
   if(!onlyRound||r===onlyRound){
    const hp=r.hp.map(()=>RULES.health);
    for(const [t,from,to,bounces] of r.impacts??[]){
     hp[to]--;
     if(from!==seat&&to!==seat)continue;
     const self=from===to,dealt=from===seat&&!self,other=dealt?to:from;
     const label=self?'自伤':(dealt?'命中 ':'被 ')+seatName(m.seats,other)+(dealt?'':' 命中');
     const result=r.game?'有效命中':hp[to]===0?(dealt?'对方出局':'出局'):(dealt?'对方':'自身')+'剩 '+hp[to]+' HP';
     yield {match:m,seat,tick:offset+t,seek:offset+Math.max(offset?1:0,t-90),dealt,
      time:(matches.length>1?'场 '+(game+1)+' · ':'')+'局 '+r.round+' · '+clock(t),
      text:label+(bounces?' · 反弹 '+bounces+' 次':'')+' · '+result};
    }
   }
   offset+=r.ticks;
  }
 }
}

export function timeline(){
 const panel=$('impactPanel'),list=$('impactList'),more=$('moreImpacts');
 let iterator;
 function page(){
  for(let i=0;i<25;i++){
   const {value:e,done}=iterator.next();
   if(done){more.hidden=true;break;}
   const row=element('div','impact-row');
   row.append(element('span','',e.time),element('span',e.dealt?'positive':'',e.text));
   if(e.match.replay)row.append(button('回看',()=>showReplay(e.match,{tick:e.seek,seat:e.seat}),'link'));
   list.append(row);
  }
 }
 function refresh(){
  list.replaceChildren();more.hidden=true;list.scrollTop=0;
  if(!panel.open||panel.hidden)return;
  more.hidden=false;page();
  if(!list.children.length)list.append(element('p','tip','所选范围没有该席位的命中或承伤事件。'));
 }
 return {
  select(matches,seat,round,enabled){
   panel.hidden=!enabled;
   panel.ontoggle=()=>{
    iterator=seatEvents(matches,seat,round);refresh();
   };
   more.onclick=page;panel.ontoggle();
  },
  clear(){panel.ontoggle=more.onclick=iterator=null;panel.open=false;list.replaceChildren();}
 };
}
