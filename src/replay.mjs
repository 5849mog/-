import {gameSummary} from './objectives.mjs';
import {resultText,maxRoundTicks,SETTLEMENT_VERSION} from './modes.mjs';
import {Arena,DT,RULES} from './engine.mjs';
import {validateMap} from './maps.mjs';

// Input changes are captured before the engine normalizes them, so timestamps
// and floating-point values survive a JSON round trip even for human input.
export class Recorder{
 constructor(arena){
  this.previous=[];
  this.data={format:1,map:arena.fixedMap,changes:[]};
 }
 capture(arena,actions){
  if(!this.data)return;
  for(let i=0;i<actions.length;i++){
   if(arena.tanks[i].hp<=0)continue;
   const {moveX=0,moveY=0,aim=null,fire=false,message}=actions[i]??{};
   const a={moveX,moveY,aim,fire,message:arena.competition?.radio&&typeof message==='string'?message.slice(0,32):undefined},b=this.previous[i];
   if(b&&b.moveX===a.moveX&&b.moveY===a.moveY&&b.aim===a.aim&&b.fire===a.fire&&b.message===a.message)continue;
   this.data.changes.push([arena.tick,i,a.moveX,a.moveY,a.aim,+a.fire,...(a.message?[a.message]:[])]);
   this.previous[i]={...a};
   if(this.data.changes.length>500000){this.data=null;break;}
  }
 }
}
export function validReplay(m){
 const r=m.replay,n=m.seats.length;
 if(m.settlementVersion!==undefined&&m.settlementVersion!==SETTLEMENT_VERSION)return false;
 if(!r||r.format!==1||!Array.isArray(r.changes)||r.changes.length>500000||
   !m.rounds.length||!m.ticks||m.seed===null||m.ticks!==m.rounds.reduce((v,x)=>v+x.ticks,0)||
   !Number.isFinite(m.roundTime)||m.roundTime<0||m.roundTime>150||!m.roundsToWin||m.roundsToWin>5||
   !m.rounds.every(x=>x.ticks>0&&x.ticks<=maxRoundTicks(m.roundTime,m.competition)&&x.impacts))return false;
 if(r.map!==null){try{validateMap(r.map);}catch{return false;}}
 let time=-1,seat=-1;
 for(const c of r.changes){
  if(!Array.isArray(c)||c.length!==6&&!(m.competition?.radio&&c.length===7&&typeof c[6]==='string'&&c[6].length<=32))return false;
  const [t,i,x,y,aim,fire]=c;
  if(!Number.isInteger(t)||t<0||t>=m.ticks||t<time||!Number.isInteger(i)||i<0||i>=n||t===time&&i<=seat||
     !Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>2||Math.abs(y)>2||
     aim!==null&&!Number.isFinite(aim)||![0,1].includes(fire))return false;
  time=t;seat=i;
 }
 return true;
}
export function moments(match){
 const events=[];let offset=0;
 for(const r of match.rounds){
  const push=(tick,label)=>events.push({tick:offset+tick,label:'第 '+r.round+' 局 · '+label});
  push(offset?1:0,'开局');
  if(r.game){
   for(const [tick,label] of r.game.events)push(tick,label);
   push(r.ticks,resultText(match.competition,r.winner,(r.winner+1)+' 号'));offset+=r.ticks;continue;
  }
  const hp=r.hp.map(()=>RULES.health);
  let first=true,behind=false;
  for(let i=0;i<r.impacts.length;){
   const tick=r.impacts[i][0];
   while(i<r.impacts.length&&r.impacts[i][0]===tick){
    const [,a,b]=r.impacts[i++];
    if(first&&a!==b){push(tick,(a+1)+' 号首次命中');first=false;}
    if(--hp[b]===0)push(tick,(b+1)+' 号出局');
   }
   if(!behind&&r.winner!==null&&hp.some(x=>x>hp[r.winner]))behind=true;
  }
  push(r.ticks,r.winner===null?'平局':(r.winner+1)+' 号'+(behind?'逆转获胜':'获胜'));
  offset+=r.ticks;
 }
 return events;
}
export class Playback{
 constructor(match){
  if(!validReplay(match))throw new Error('回放无效或版本不兼容');
  this.match=match;this.checkpoints=[];
  this.reset();
 }
 reset(){
  const m=this.match;
  this.arena=new Arena({settlementVersion:m.competition?(m.settlementVersion??1):SETTLEMENT_VERSION,competition:m.competition,seed:m.seed,map:m.replay.map,playerCount:m.seats.length,spawnOffset:m.spawnOffset,
   rules:{roundTime:m.roundTime,roundsToWin:m.roundsToWin,...(m.evaluationId?{maxRounds:1}:{})}});
  this.actions=Array(m.seats.length);this.cursor=0;
 }
 // Seek in bounded chunks to keep the dialog responsive on large maps.
 seek(target,deadline=Infinity){
  const m=this.match;
  target=Number.isFinite(target)?Math.max(0,Math.min(m.ticks,Math.round(target))):0;
  if(target<this.arena.tick){
   const saved=this.checkpoints.filter(x=>x.arena.tick<=target).sort((a,b)=>b.arena.tick-a.arena.tick)[0];
   if(saved){
    const {arena,actions,cursor}=structuredClone(saved);
    this.arena=Object.assign(Object.create(Arena.prototype),arena);this.actions=actions;this.cursor=cursor;
   }else this.reset();
  }
  const a=this.arena,changes=m.replay.changes;
  while(a.tick<target){
   if(a.status==='roundOver')a.nextRound();
   if(a.status!=='running')throw new Error('回放与比赛结束时间不匹配');
   while(changes[this.cursor]?.[0]===a.tick){
    const [,id,moveX,moveY,aim,fire,message]=changes[this.cursor++];
    this.actions[id]={moveX,moveY,aim,fire:!!fire,message};
   }
   a.step(this.actions);
   if(a.status!=='running'){
    const r=m.rounds[a.round-1];
    if(!r||a.game&&JSON.stringify(gameSummary(a))!==JSON.stringify(r.game)||r.ticks!==a.roundTick||r.winner!==a.roundWinner||
       a.tanks.some((t,i)=>t.hp!==r.hp[i]||t.shots!==r.shots[i]||t.hits!==r.hits[i]||t.kills!==r.kills[i])||
       JSON.stringify(r.impacts)!==JSON.stringify(a.impacts))throw new Error('回放校验失败，请检查文件和引擎版本');
   }
   if(a.tick%300===0&&!this.checkpoints.some(x=>x.arena.tick===a.tick)){
    this.checkpoints.push(structuredClone({arena:a,actions:this.actions,cursor:this.cursor}));
    if(this.checkpoints.length>8)this.checkpoints.shift();
   }
   if(performance.now()>=deadline)break;
  }
  if(a.tick===m.ticks&&((m.partial?a.status!=='roundOver':a.status!=='matchOver')||a.winner!==m.winner||a.score.some((v,i)=>v!==m.score[i])))
   throw new Error('回放与最终比分不匹配');
  return a;
 }
}
export function clock(tick){
 const seconds=Math.floor(tick*DT);
 return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
