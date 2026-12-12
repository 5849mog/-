import {validAllocation} from './allocation.mjs';
import {RULES} from './engine.mjs';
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
// Older archives have neither field. Never turn unavailable stats into zeroes.
function roundDetails(r,n){
 const {distance,impacts}=r;
 if(!Array.isArray(distance)||distance.length!==n||!distance.every(d=>Number.isFinite(d)&&d>=0))return {};
 if(!Array.isArray(impacts)||impacts.length>n*RULES.health)return {};
 const hits=Array(n).fill(0),damage=Array(n).fill(0);
 let last=0;
 for(const entry of impacts){
  if(!Array.isArray(entry)||entry.length!==4||!entry.every(Number.isInteger))return {};
  const [tick,from,to,bounces]=entry;
  if(tick<1||tick<last||tick>r.ticks||from<0||from>=n||to<0||to>=n||bounces<0||bounces>RULES.maxBounces)return {};
  if(++damage[to]>RULES.health)return {};
  if(from!==to)hits[from]++;
  last=tick;
 }
 if(!hits.every((v,i)=>v===r.hits?.[i]&&damage[i]+r.hp?.[i]===RULES.health))return {};
 const details={distance:[...distance],impacts:impacts.map(entry=>[...entry])};
 const failed=r.failedSeats;
 if(Array.isArray(failed)&&failed.length<=n&&failed.every(i=>Number.isInteger(i)&&i>=0&&i<n))
  details.failedSeats=[...new Set(failed)];
 return details;
}
function validHistory(input){
 if(!input||!Array.isArray(input.seats)||input.seats.length<2||!Array.isArray(input.score)||input.score.length!==input.seats.length)return null;
 const n=input.seats.length,validWinner=v=>Number.isInteger(v)&&v>=0&&v<n?v:null;
 const vec=v=>Array.isArray(v)&&v.length===n?v.map(count):Array(n).fill(0);
 const rounds=Array.isArray(input.rounds)?input.rounds.slice(0,15).filter(r=>r&&typeof r==='object').map(r=>({round:count(r.round),seed:Number(r.seed)>>>0,winner:validWinner(r.winner),ticks:count(r.ticks),hp:vec(r.hp),shots:vec(r.shots),hits:vec(r.hits),kills:vec(r.kills),...roundDetails(r,n)})):[];
 return {id:clean(input.id,100)||uuid(),date:timestamp(input.date),map:clean(input.map,60),mapKey:clean(input.mapKey,120),seed:input.seed===undefined||input.seed===null?null:Number(input.seed)>>>0,spawnOffset:count(input.spawnOffset)%n,roundTime:count(input.roundTime),roundsToWin:count(input.roundsToWin),ticks:count(input.ticks),rounds,winner:validWinner(input.winner),score:vec(input.score),seats:input.seats.map(s=>({key:clean(s?.key,120),name:clean(s?.name,60)}))};
}
function sanitize(raw){
 const extract=(list,fn,cap)=>{const map=new Map();if(Array.isArray(list))for(const v of list.slice(0,cap)){try{const row=fn(v);if(row)map.set(row.id,row);}catch{}}return [...map.values()];};
 return {version:2,algorithms:extract(raw?.algorithms,algorithm,CAP.algorithms),maps:extract(raw?.maps,mapRecord,CAP.maps),history:extract(raw?.history,validHistory,CAP.history),settings:raw?.settings&&typeof raw.settings==='object'?raw.settings:{}};
}
// Startup can salvage individual rows. Restoring a backup must never silently drop,
// truncate or repair data before replacing the user's current library.
function sameData(a,b){
 if(a===b)return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const keys=Object.keys(a);
 return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameData(a[k],b[k]));
}
// Legacy settings sometimes omitted seats. Larger counts must be backed by
// actual entries so importing a tiny JSON file cannot allocate a huge roster.
export function validSavedCount({playerCount,seats}){
 return Number.isSafeInteger(playerCount)&&playerCount>=2&&
  (playerCount<=5||(Array.isArray(seats)&&seats.length>=playerCount));
}
export function validateBackup(raw){
 if(raw?.version!==2||!raw.settings||typeof raw.settings!=='object'||Array.isArray(raw.settings))
  throw new Error('请使用 Ricochet Lab 导出的完整 JSON 备份');
 const settings=raw.settings;
 if(('playerCount' in settings&&!validSavedCount(settings))||
    ('seats' in settings&&(!Array.isArray(settings.seats)||settings.seats.some(v=>typeof v!=='string')))||
    ('spawnOffset' in settings&&(!Number.isSafeInteger(settings.spawnOffset)||settings.spawnOffset<0||!validSavedCount(settings)||settings.spawnOffset>=settings.playerCount))||
    ('mapKey' in settings&&typeof settings.mapKey!=='string')||
    ['seed','speed','roundTime','wins','batch'].some(k=>k in settings&&!['number','string'].includes(typeof settings[k])))
  throw new Error('备份中的对局设置无效');
 for(const [key,limit] of Object.entries(CAP)){
  if(!Array.isArray(raw[key]))throw new Error('备份缺少必要数据，请重新导出完整备份');
  if(raw[key].length>limit)throw new Error('备份超出本版本容量，已取消恢复');
 }
 const next=sanitize(raw);
 if('allocation' in settings&&!validAllocation(settings.allocation,next.algorithms))
  throw new Error('备份中的 AI 分配方案无效或缺少对应算法');
 const missing=(key,list)=>key?.startsWith('custom:')&&!list.some(item=>'custom:'+item.id===key);
 if(missing(settings.mapKey,next.maps)||settings.seats?.some(key=>missing(key,next.algorithms)))
  throw new Error('备份缺少对局设置中使用的自定义地图或算法');
 // v0.2 archives predate round details. Only those fields may be absent.
 const legacyDefaults={mapKey:'',seed:null,spawnOffset:0,roundTime:0,roundsToWin:0,ticks:0,rounds:[]};
 const history=raw.history.map(h=>h&&typeof h==='object'&&!Object.keys(legacyDefaults).some(k=>k in h)?
  {...legacyDefaults,...h}:h);
 if(!sameData({...raw,history},next))throw new Error('备份包含缺失、重复或无效的记录，未写入数据');
 next.settings=structuredClone(settings);
 return next;
}
export class Library {
 constructor(storage){
   this.storage=storage;this.warning='';this.lastRead=null;
   let raw=null;
   try{
     this.lastRead=storage.getItem(STORAGE_KEY)??null;
     raw=JSON.parse(this.lastRead);
   }catch{this.warning='无法读取浏览器存储，请先从完整备份恢复。';}
   this.data=sanitize(raw);
 }
 assertCurrent(){
   if((this.storage.getItem(STORAGE_KEY)??null)!==this.lastRead)
     throw new Error('其他页面已更新本机数据。为避免覆盖，已暂停写入，请保留未保存内容后刷新。');
 }
 commit(next,restore=false){
   if(this.warning&&!restore)throw new Error(this.warning);
   const text=JSON.stringify(next);
   this.assertCurrent();
   if(text!==this.lastRead){
     try{this.storage.setItem(STORAGE_KEY,text);}
     catch(e){throw new Error('浏览器存储失败（可能空间不足或被禁用）：'+e.message);}
   }
   this.lastRead=text;this.data=next;this.warning='';
 }
 saveAlgorithm(input){const old=this.data.algorithms.find(a=>a.id===input.id);const row=algorithm({...old,...input,updated:Date.now()});if(!old&&this.data.algorithms.length>=CAP.algorithms)throw new Error('算法库最多 100 条');this.commit({...this.data,algorithms:[row,...this.data.algorithms.filter(a=>a.id!==row.id)]});return row;}
 saveMap(input){const old=this.data.maps.find(a=>a.id===input.id);const row=mapRecord({...old,...input,updated:Date.now()});if(!old&&this.data.maps.length>=CAP.maps)throw new Error('地图库最多 80 张');this.commit({...this.data,maps:[row,...this.data.maps.filter(a=>a.id!==row.id)]});return row;}
 remove(kind,id){
   if(!['algorithms','maps'].includes(kind))throw new Error('Invalid library kind');
   const settings=structuredClone(this.data.settings),key='custom:'+id;
   if(kind==='maps'&&settings.mapKey===key){settings.mapKey='classic';delete settings.spawnOffset;}
   if(kind==='algorithms'){
     if(Array.isArray(settings.seats))settings.seats=settings.seats.map(s=>s===key?'bank':s);
     if(settings.allocation?.entries?.some(e=>e.key===key))delete settings.allocation;
   }
   this.commit({...this.data,settings,[kind]:this.data[kind].filter(a=>a.id!==id)});
 }
 favorite(kind,id){const row=this.data[kind].find(a=>a.id===id);if(!row)return;this.commit({...this.data,[kind]:this.data[kind].map(a=>a.id===id?{...a,favorite:!a.favorite}:a)});}
 settings(settings){this.commit({...this.data,settings:structuredClone(settings)});}
 recordMatch(input){
  const row=validHistory({...input,date:Date.now()});if(!row)throw new Error('无效对局记录');if(this.data.history.some(h=>h.id===row.id))return;
  const algorithms=this.data.algorithms.map(a=>{
   const count=row.seats.filter(s=>s.key==='custom:'+a.id).length,win=row.winner!==null&&row.seats[row.winner].key==='custom:'+a.id?1:0;
   return {...a,games:a.games+count,wins:a.wins+win};
  });
  this.commit({...this.data,algorithms,history:[row,...this.data.history].slice(0,CAP.history)});
 }
 export(){return JSON.stringify(this.data);}
 import(raw,{mode='restore'}={}){
  const next=validateBackup(raw);
  if(mode==='merge'){
   for(const [key,limit] of Object.entries(CAP)){
    const current=this.data[key],ids=new Set(current.map(row=>row.id));
    next[key]=current.concat(next[key].filter(row=>!ids.has(row.id)));
    if(key==='history')next.history.sort((a,b)=>b.date-a.date);
    if(next[key].length>limit)throw new Error('合并后超过容量限制，已取消合并，原数据保留');
   }
   next.settings=this.data.settings;
  }else if(mode!=='restore')throw new Error('未知的备份导入方式');
  // One localStorage write. A quota error leaves both the old key and this.data intact.
  this.commit(next,mode==='restore');
  return {algorithms:next.algorithms.length,maps:next.maps.length,history:next.history.length};
 }
}
