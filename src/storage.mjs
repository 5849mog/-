import {validateMap} from './maps.mjs';
export const STORAGE_KEY='ricochet-lab-v2';
const CAP={algorithms:100,maps:80,history:100};
const clean=(v,n)=>String(v??'').trim().slice(0,n);
const count=v=>Number.isFinite(Number(v))?Math.max(0,Math.min(1e9,Math.trunc(Number(v)))):0;
const timestamp=v=>Number.isFinite(Number(v))&&Number(v)>0&&Number(v)<=8640000000000000?Number(v):Date.now();
const uuid=()=>globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
function algorithm(input){
 const name=clean(input.name,60),source=String(input.source??'');
 if(!name)throw new Error('请输入算法名称');
 if(!source.trim()||source.length>262144)throw new Error('算法代码不能为空或超过 256 KB');
 return {id:clean(input.id,100)||uuid(),name,author:clean(input.author,60),description:clean(input.description,500),source,tags:clean(input.tags,150),favorite:input.favorite===true,created:timestamp(input.created),updated:timestamp(input.updated),games:count(input.games),wins:Math.min(count(input.wins),count(input.games))};
}
function mapRecord(input){
 const map=validateMap(input.map??input);
 return {id:clean(input.id,100)||uuid(),name:map.name,map,description:clean(input.description,500),favorite:input.favorite===true,created:timestamp(input.created),updated:timestamp(input.updated)};
}
function validHistory(input){
 if(!input||!Array.isArray(input.seats)||input.seats.length<2||input.seats.length>5||!Array.isArray(input.score)||input.score.length!==input.seats.length)return null;
 const n=input.seats.length,validWinner=v=>Number.isInteger(v)&&v>=0&&v<n?v:null;
 const vec=v=>Array.isArray(v)&&v.length===n?v.map(count):Array(n).fill(0);
 const rounds=Array.isArray(input.rounds)?input.rounds.slice(0,15).filter(r=>r&&typeof r==='object').map(r=>({round:count(r.round),seed:Number(r.seed)>>>0,winner:validWinner(r.winner),ticks:count(r.ticks),hp:vec(r.hp),shots:vec(r.shots),hits:vec(r.hits),kills:vec(r.kills)})):[];
 return {id:clean(input.id,100)||uuid(),date:timestamp(input.date),map:clean(input.map,60),mapKey:clean(input.mapKey,120),seed:input.seed===undefined||input.seed===null?null:Number(input.seed)>>>0,spawnOffset:count(input.spawnOffset)%n,roundTime:count(input.roundTime),roundsToWin:count(input.roundsToWin),ticks:count(input.ticks),rounds,winner:validWinner(input.winner),score:vec(input.score),seats:input.seats.map(s=>({key:clean(s?.key,120),name:clean(s?.name,60)}))};
}
function sanitize(raw){
 const extract=(list,fn,cap)=>{const map=new Map();if(Array.isArray(list))for(const v of list.slice(0,cap)){try{const row=fn(v);if(row)map.set(row.id,row);}catch{}}return [...map.values()];};
 return {version:2,algorithms:extract(raw?.algorithms,algorithm,CAP.algorithms),maps:extract(raw?.maps,mapRecord,CAP.maps),history:extract(raw?.history,validHistory,CAP.history),settings:raw?.settings&&typeof raw.settings==='object'?raw.settings:{}};
}
export class Library {
 constructor(storage){this.storage=storage;this.warning='';let raw=null;try{raw=JSON.parse(storage.getItem(STORAGE_KEY)||'null');}catch{this.warning='无法读取浏览器存储，当前仅使用临时数据。';}this.data=sanitize(raw);}
 commit(next){
   try{this.storage.setItem(STORAGE_KEY,JSON.stringify(next));}catch(e){throw new Error('浏览器存储失败（可能空间不足或被禁用）：'+e.message);}
   this.data=next;
 }
 saveAlgorithm(input){const old=this.data.algorithms.find(a=>a.id===input.id);const row=algorithm({...old,...input,updated:Date.now()});if(!old&&this.data.algorithms.length>=CAP.algorithms)throw new Error('算法库最多 100 条');this.commit({...this.data,algorithms:[row,...this.data.algorithms.filter(a=>a.id!==row.id)]});return row;}
 saveMap(input){const old=this.data.maps.find(a=>a.id===input.id);const row=mapRecord({...old,...input,updated:Date.now()});if(!old&&this.data.maps.length>=CAP.maps)throw new Error('地图库最多 80 张');this.commit({...this.data,maps:[row,...this.data.maps.filter(a=>a.id!==row.id)]});return row;}
 remove(kind,id){if(!['algorithms','maps'].includes(kind))throw new Error('Invalid library kind');this.commit({...this.data,[kind]:this.data[kind].filter(a=>a.id!==id)});}
 favorite(kind,id){const row=this.data[kind].find(a=>a.id===id);if(!row)return;this.commit({...this.data,[kind]:this.data[kind].map(a=>a.id===id?{...a,favorite:!a.favorite}:a)});}
 settings(settings){this.commit({...this.data,settings});}
 recordMatch(input){
  const row=validHistory({...input,date:Date.now()});if(!row)throw new Error('无效对局记录');if(this.data.history.some(h=>h.id===row.id))return;
  const algorithms=this.data.algorithms.map(a=>{
   const count=row.seats.filter(s=>s.key==='custom:'+a.id).length,win=row.winner!==null&&row.seats[row.winner].key==='custom:'+a.id?1:0;
   return {...a,games:a.games+count,wins:a.wins+win};
  });
  this.commit({...this.data,algorithms,history:[row,...this.data.history].slice(0,CAP.history)});
 }
 export(){return JSON.stringify(this.data,null,2);}
 import(raw){
   if(!raw||raw.version!==2||!Array.isArray(raw.algorithms)||!Array.isArray(raw.maps))throw new Error('不支持的备份格式');
   const imported=sanitize(raw),merge=(a,b,max)=>[...a,...b.filter(v=>!a.some(x=>x.id===v.id))].slice(0,max);
   this.commit({...this.data,algorithms:merge(this.data.algorithms,imported.algorithms,CAP.algorithms),maps:merge(this.data.maps,imported.maps,CAP.maps),history:merge(this.data.history,imported.history,Infinity).sort((a,b)=>b.date-a.date).slice(0,CAP.history)});
   return {algorithms:imported.algorithms.length,maps:imported.maps.length};
 }
}
