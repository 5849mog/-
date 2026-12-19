import {RULES} from './engine.mjs';

// All clip coordinates are absolute simulation ticks. No clip spans two rounds.
// Keep just the strongest beat per second before ranking long, untimed games.
export function highlightReel(match){
 const candidates=[];
 let offset=0;
 for(const r of match.rounds){
  const start=offset?offset+1:0,end=offset+r.ticks,beats=new Map();
  function add(at,score,label,seat=null,partner=null){
   const tick=offset+at,key=Math.floor(at/60);
   if(beats.get(key)?.score>=score)return;
   beats.set(key,{score,tick,start:Math.max(start,tick-180),end:Math.min(end,tick+60),
    label,seat,...(partner!=null&&partner!==seat?{partner}:{})});
  }
  const hp=r.hp.map(()=>RULES.health),exits=new Map(),streaks=new Map();
  const events=r.game?.events??[];
  for(const [at,label] of events){
   const id=Number(label.match(/^(\d+) 号出局$/)?.[1])-1;
   if(Number.isInteger(id))exits.set(at+':'+id,-1);
  }
  // Multiple tank hits can be interleaved in a single step. Only the last
  // credited impact on an eliminated tank can have dealt the final damage.
  if(exits.size)r.impacts.forEach(([at,,to],i)=>{
   const key=at+':'+to;
   if(exits.has(key))exits.set(key,i);
  });
  let comeback=false;
  for(let i=0;i<r.impacts.length;i++){
   const [at,from,to,bounces]=r.impacts[i];
   // A zone or wave can finish a tank injured by a shot on the same tick.
   const out=!r.game?--hp[to]===0:
    !['zone','survival'].includes(r.game.mode)&&exits.get(at+':'+to)===i;
   if(!r.game&&r.winner!=null&&r.impacts[i+1]?.[0]!==at&&hp.some(n=>n>hp[r.winner]))comeback=true;
   const hit=from===to?'反弹自伤':bounces?'反弹命中':'命中';
   let label=from===to?to+1+' 号'+hit:from+1+' 号'+hit+' '+(to+1)+' 号';
   let score=20+Math.min(20,bounces*5);
   if(out){
    score=bounces?100:84;
    if(from===to)label=to+1+' 号反弹自毁';
    else{
     label=from+1+' 号'+(bounces?'反弹':'')+'淘汰 '+(to+1)+' 号';
     const streak=(streaks.get(from)??[]).filter(k=>at-k<=180);
     streak.push(at);streaks.set(from,streak);
     if(streak.length>1){label=from+1+' 号连续淘汰 '+streak.length+' 人';score=112;}
    }
   }
   add(at,score,label,to,from);
  }
  for(const [at,label] of events){
   if(!/出局|易主|拾冠|掉落|交付|接棒|加时|波|圈/.test(label))continue;
   const id=Number(label.match(/(\d+) 号/)?.[1])-1;
   add(at,/出局|加时/.test(label)?84:/波|圈/.test(label)?32:62,label,
    Number.isInteger(id)&&id>=0&&id<r.hp.length?id:null);
  }
  const final=end===match.ticks;
  const decisive=beats.get(Math.floor(r.ticks/60));
  const last=decisive?.tick===end&&decisive.score>=60?decisive:null;
  const label=comeback?'逆转获胜':last?.label??(final?'终局':'第 '+r.round+' 局结算');
  add(r.ticks,(final?128:55)+(comeback?30:0),label,last?.seat??(match.competition?.teams?null:r.winner),last?.partner);
  for(const beat of beats.values())candidates.push(beat);
  offset=end;
 }
 const result=[];
 for(const {score,...clip} of candidates.sort((a,b)=>b.score-a.score||a.tick-b.tick)){
  if(!result.some(c=>c.start<=clip.end&&clip.start<=c.end))result.push(clip);
  if(result.length===8)break;
 }
 return result.sort((a,b)=>a.tick-b.tick);
}

// Keep previously saved indexes playable when the ranking changes.
export function validReel(match,clips){
 if(!Array.isArray(clips)||!clips.length||clips.length>8)return false;
 const validSeat=id=>Number.isInteger(id)&&id>=0&&id<match.seats.length;
 let prev=-1,offset=0,i=0;
 for(const c of clips){
  if(!c||![c.start,c.tick,c.end].every(Number.isInteger)||c.start<=prev||
    c.start>c.tick||c.tick>c.end||c.end>match.ticks||c.end-c.start>240||
    typeof c.label!=='string'||c.label.length>100||
    c.seat!==null&&!validSeat(c.seat)||c.partner!==undefined&&!validSeat(c.partner))return false;
  while(offset+match.rounds[i].ticks<c.start)offset+=match.rounds[i++].ticks;
  if(c.end>offset+match.rounds[i].ticks)return false;
  prev=c.end;
 }
 return true;
}

export const clipsFor=match=>match.replay.highlights??highlightReel(match);
function priority({label}){
 if(/逆转|连续淘汰|反弹淘汰/.test(label))return 5;
 if(/加时|淘汰|出局|反弹/.test(label))return 4;
 if(/易主|拾冠|交付|接棒/.test(label))return 3;
 if(/终局/.test(label))return 2;
 return 1;
}
// Give distinct matches a turn before taking their second-best clip. Playback
// follows the user's archive sort and then the original order within a match.
export function playlistFor(matches,favorites=false){
 const groups=matches.filter(m=>m.replay&&(!favorites||m.replay.favorites?.length));
 const entries=[];
 for(const [order,match] of groups.entries()){
  const clips=clipsFor(match).filter(c=>!favorites||match.replay.favorites.includes(c.tick));
  if(!favorites)clips.sort((a,b)=>priority(b)-priority(a)||b.tick-a.tick);
  clips.forEach((clip,rank)=>entries.push({match,clip,rank,order}));
 }
 if(!favorites){
  entries.sort((a,b)=>a.rank-b.rank||priority(b.clip)-priority(a.clip)||a.order-b.order);
  if(entries.length>12)entries.length=12;
 }
 return entries.sort((a,b)=>a.order-b.order||a.clip.tick-b.clip.tick).map(({match,clip})=>({match,clip}));
}
