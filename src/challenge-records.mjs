import {challengeRules} from './challenge.mjs';

// Compare the same course, difficulty, seed, roster size and rule overrides.
export function bestScores(config,history){
 const matches=JSON.stringify(config),best=new Map(),survival=config.course==='dodge';
 for(const entry of history){
  if(JSON.stringify(entry.config)!==matches)continue;
  const teams=config.course==='sync'?[entry.rows]:entry.rows.map(row=>[row]);
  for(const team of teams){
   if(!survival&&!team.every(row=>row.status==='clear'))continue;
   const key=JSON.stringify(team.map(r=>[r.key,r.revision]));
   const ticks=team[0].ticks,prev=best.get(key);
   if(!prev||(survival?ticks>prev.ticks:ticks<prev.ticks))best.set(key,{team,ticks});
  }
 }
 return [...best.values()].sort((a,b)=>survival?b.ticks-a.ticks:a.ticks-b.ticks);
}
const count=60;
const integer=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const text=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n;

// Only movement is used. Never store a controller's source or worker output.
export class ChallengeTape{
 constructor(changes=[]){
  this.changes=changes;this.cursor=0;this.actions=[];
 }
 capture(a,actions){
  if(!this.changes)return;
  for(const {id,hp} of a.tanks){
   if(!hp)continue;
   const {moveX=0,moveY=0}=actions[id]??{},prev=this.actions[id];
   if(moveX===(prev?.moveX??0)&&moveY===(prev?.moveY??0))continue;
   if(this.changes.length>=100000){this.changes=null;return;}
   this.changes.push([a.tick,id,moveX,moveY]);this.actions[id]={moveX,moveY};
  }
 }
 read(tick){
  while(this.changes[this.cursor]?.[0]===tick){
   const [,id,moveX,moveY]=this.changes[this.cursor++];
   this.actions[id]={moveX,moveY};
  }
  return this.actions;
 }
}
export function challengeRecord(arena,seats,changes){
 return {id:globalThis.crypto?.randomUUID?.()??Date.now()+'-'+Math.random(),date:Date.now(),
  config:arena.challenge,rows:arena.results.map((r,i)=>{
   const s=seats[i];
   return {...r,key:s.key,name:s.name,...(s.revision?{revision:s.revision}:{})};
  }),...(changes?{changes}:{})};
}
export function validChallengeRecord(row){
 try{
  const {id,date,rows,config,changes}=row;
  if(!text(id,120)||!integer(date,8640000000000000)||!Array.isArray(rows)||
   rows.length!==config.players||JSON.stringify(challengeRules(config))!==JSON.stringify(config)||
   Object.keys(row).some(k=>!['id','date','rows','config','changes'].includes(k)))return false;
  if(!rows.every((r,i)=>r.id===i&&text(r.key,120)&&text(r.name,120)&&
   (r.revision===undefined||integer(r.revision,Number.MAX_SAFE_INTEGER))&&
   integer(r.ticks,config.seconds?config.seconds*60:Number.MAX_SAFE_INTEGER)&&r.ticks>0&&
   integer(r.progress,5)&&integer(r.hp,10)&&['out','clear','timeout'].includes(r.status)&&
   Object.keys(r).every(k=>['id','key','name','revision','progress','ticks','status','hp'].includes(k))))return false;
  if(changes===undefined)return true;
  if(!Array.isArray(changes)||changes.length>100000)return false;
  let time=-1,seat=-1;
  for(const step of changes){
   if(!Array.isArray(step)||step.length!==4)return false;
   const [tick,i,x,y]=step;
   if(!integer(i,rows.length-1)||!integer(tick,rows[i].ticks-1)||tick<time||tick===time&&i<=seat||
    !Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>2||Math.abs(y)>2)return false;
   time=tick;seat=i;
  }
  return true;
 }catch{return false;}
}
export function challengeHistory(rows,merge=false){
 const seen=new Set(),history=[];
 let budget=240000;
 for(const row of rows){
  if(!validChallengeRecord(row)||seen.has(row.id))continue;
  if(history.length===count){
   if(merge)throw Error('合并将超出 60 场挑战记录，未更改本机数据。');
   break;
  }
  seen.add(row.id);
  const size=row.changes?JSON.stringify(row.changes).length:0;
  if(size<=budget){budget-=size;history.push(row);}
  else{
   if(merge)throw Error('合并将超出挑战回放容量，未更改本机数据。');
   const {changes,...summary}=row;history.push(summary);
  }
 }
 return history;
}
