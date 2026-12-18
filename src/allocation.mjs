import {resolveVersion} from './versions.mjs';
import {BOT_NAMES} from './bots.mjs';

export function validAllocation(plan,algorithms){
 if(!plan||!['cycle','group','shuffle'].includes(plan.order)||!Array.isArray(plan.entries)||!plan.entries.length)return false;
 const seen=new Set();
 for(const e of plan.entries){
  if(!e||typeof e.key!=='string'||seen.has(e.key)||
    !(e.count===null||Number.isSafeInteger(e.count)&&e.count>0)||
    !(Object.hasOwn(BOT_NAMES,e.key)||resolveVersion(e.key,algorithms)))return false;
  seen.add(e.key);
 }
 return true;
}

// A blank count shares whatever is left. Never silently discard a checked AI.
export function planCounts(entries,size){
 if(!entries.length)throw new Error('请至少选择一种 AI');
 let remaining=size,auto=0;
 for(const {count} of entries){
  if(count===null){auto++;continue;}
  if(!Number.isSafeInteger(count)||count<1)throw new Error('数量请填正整数，或留空自动分配');
  remaining-=count;
 }
 if(remaining<auto)throw new Error('还需 '+(auto-remaining)+' 个 AI 席位，请减少数量或增加人数');
 if(!auto&&remaining)throw new Error('还剩 '+remaining+' 席，请补足数量或将一项留空');
 const counts=new Map();
 for(const {key,count} of entries){
  const n=count??Math.ceil(remaining/auto);
  if(count===null){remaining-=n;auto--;}
  counts.set(key,n);
 }
 return counts;
}

export function allocateSeats(seats,playerCount,plan){
 const active=seats.slice(0,playerCount);
 const counts=planCounts(plan.entries,active.filter(k=>k!=='human').length);
 const pool=[];
 if(plan.order==='cycle'){
  while(counts.size){
   for(const [key,left] of counts){
    pool.push(key);
    if(left===1)counts.delete(key);else counts.set(key,left-1);
   }
  }
 }else{
  for(const [key,n] of counts)for(let i=0;i<n;i++)pool.push(key);
  if(plan.order==='shuffle'){
   for(let i=pool.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [pool[i],pool[j]]=[pool[j],pool[i]];
   }
  }
 }
 let next=0;
 return seats.map((key,i)=>i>=playerCount||key==='human'?key:pool[next++]);
}
