import {matchFinished,SETTLEMENT_VERSION,maxRoundTicks,validRoundTime,validCompetition,validGame,validBook,won} from './modes.mjs';
import {isPacked,packLocal,unpackLocal} from './local-pack.mjs';
import {challengeHistory,validChallengeRecord} from './challenge-records.mjs';
import {validLineups,mergeLineups} from './lineups.mjs';
import {validEvaluation} from './evaluation.mjs';
import {customKey,resolveVersion,validVersions,versionOf,updatedVersion,switchVersion,credit} from './versions.mjs';
import {directorPreferences} from './director.mjs';
import {highlightReel,validReel,clipsFor} from './highlights.mjs';
import {validReplay} from './replay.mjs';
import {validAllocation} from './allocation.mjs';
import {RULES} from './engine.mjs';
import {BOT_NAMES} from './bots.mjs';
import {validateMap} from './maps.mjs';
export const STORAGE_KEY='ricochet-lab-v2';
const PER_SOURCE=100,CAP={algorithms:100,maps:80,history:2*PER_SOURCE};
function overflow(kind,list){
 if(list.length>CAP[kind])return true;
 if(kind!=='history')return false;
 const tests=list.filter(h=>h?.evaluationId).length;
 return Math.max(tests,list.length-tests)>PER_SOURCE;
}
function splitArchive(rows){
 const counts=[0,0];
 return rows.filter(row=>++counts[Number(!!row.evaluationId)]<=PER_SOURCE);
}
const clean=(v,n)=>String(v??'').trim().slice(0,n);
const count=v=>Number.isFinite(Number(v))?Math.max(0,Math.min(1e9,Math.trunc(Number(v)))):0;
const timestamp=v=>Number.isFinite(Number(v))&&Number(v)>0&&Number(v)<=8640000000000000?Number(v):Date.now();
const uuid=()=>globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
function algorithm(input){
 if(!validVersions(input))throw new Error('版本记录无效');
 const name=clean(input.name,60),source=String(input.source??'');
 if(!name)throw new Error('请输入算法名称');
 if(!source.trim()||source.length>262144)throw new Error('算法代码不能为空或超过 256 KB');
 return {id:clean(input.id,100)||uuid(),name,author:clean(input.author,60),description:clean(input.description,500),source,tags:clean(input.tags,150),favorite:input.favorite===true,created:timestamp(input.created),updated:timestamp(input.updated),games:count(input.games),wins:Math.min(count(input.wins),count(input.games)),
  ...(input.versions?{revision:input.revision,versions:input.versions.map(versionOf)}:{})};
}
function mapRecord(input){
 const map=validateMap(input.map??input);
 return {id:clean(input.id,100)||uuid(),name:map.name,map,description:clean(input.description,500),favorite:input.favorite===true,created:timestamp(input.created),updated:timestamp(input.updated)};
}
// Older archives have neither field. Never turn unavailable stats into zeroes.
function roundDetails(r,n,c){
 const special=c&&validGame(r,c,n);
 if(c&&!special)return {};
 const {distance,impacts}=r;
 if(!Array.isArray(distance)||distance.length!==n||!distance.every(d=>Number.isFinite(d)&&d>=0))return {};
 if(!Array.isArray(impacts)||impacts.length>n*(special?r.ticks:RULES.health))return {};
 const hits=Array(n).fill(0),damage=Array(n).fill(0);
 let last=0;
 for(const entry of impacts){
  if(!Array.isArray(entry)||entry.length!==4||!entry.every(Number.isInteger))return {};
  const [tick,from,to,bounces]=entry;
  if(tick<1||tick<last||tick>r.ticks||from<0||from>=n||to<0||to>=n||bounces<0||bounces>RULES.maxBounces)return {};
  if(++damage[to]>RULES.health&&!special)return {};
  if(from!==to)hits[from]++;
  last=tick;
 }
 if(!hits.every((v,i)=>v===r.hits?.[i]&&(special||damage[i]+r.hp?.[i]===RULES.health)))return {};
 const details={...(special?{game:structuredClone(r.game)}:{}),distance:[...distance],impacts:impacts.map(entry=>[...entry])};
 const failed=r.failedSeats;
 if(Array.isArray(failed)&&failed.length<=n&&failed.every(i=>Number.isInteger(i)&&i>=0&&i<n))
  details.failedSeats=[...new Set(failed)];
 if(Array.isArray(r.times)&&r.times.length===n&&r.times.every(h=>h===null||
   Array.isArray(h)&&h.length>0&&h.length%2===0&&h.every((v,i)=>Number.isSafeInteger(v)&&
    (i%2?v>0&&v<=r.ticks:v>=0&&(i<2||v>h[i-2])))))details.times=structuredClone(r.times);
 return details;
}
function validHistory(input){
 if(!input||!Array.isArray(input.seats)||input.seats.length<(input.competition?.mode==='survival'?1:2)||!Array.isArray(input.score)||input.score.length!==input.seats.length)return null;
 const n=input.seats.length,validWinner=v=>Number.isInteger(v)&&v>=0&&v<n?v:null;
 const c=input.competition;
 if(c&&(!validCompetition(c,n)||input.evaluationId))return null;
 const vec=v=>Array.isArray(v)&&v.length===n?v.map(count):Array(n).fill(0);
 const rounds=Array.isArray(input.rounds)?input.rounds.slice(0,15).filter(r=>r&&typeof r==='object').map(r=>({round:count(r.round),seed:Number(r.seed)>>>0,winner:validWinner(r.winner),ticks:count(r.ticks),hp:vec(r.hp),shots:vec(r.shots),hits:vec(r.hits),kills:vec(r.kills),...roundDetails(r,n,c)})):[];
 const row={id:clean(input.id,100)||uuid(),date:timestamp(input.date),map:clean(input.map,60),mapKey:clean(input.mapKey,120),seed:input.seed===undefined||input.seed===null?null:Number(input.seed)>>>0,spawnOffset:count(input.spawnOffset)%n,roundTime:count(input.roundTime),roundsToWin:count(input.roundsToWin),ticks:count(input.ticks),rounds,winner:validWinner(input.winner),score:vec(input.score),seats:input.seats.map(s=>({key:clean(s?.key,120),name:clean(s?.name,60),...(Number.isSafeInteger(s?.revision)&&s.revision>0?{revision:s.revision}:{})}))};
 if('settlementVersion' in input){
  if(!c||input.settlementVersion!==SETTLEMENT_VERSION)return null;
  row.settlementVersion=input.settlementVersion;
 }
 if(c){
  row.competition=structuredClone(c);
  const scores=Array(n).fill(0);
  if(!rounds.length||row.ticks!==rounds.reduce((v,r)=>v+r.ticks,0)||
   ![1,3,5].includes(row.roundsToWin)||!validRoundTime(input.roundTime))return null;
  for(const [i,r] of rounds.entries()){
   if(!r.game||r.round!==i+1||!r.ticks||r.ticks>maxRoundTicks(row.roundTime,c)||
      r.hp.some(v=>v>RULES.health)||scores.some(v=>v>=row.roundsToWin))return null;
   scores.forEach((_,j)=>{if(won(c,j,r.winner))scores[j]++;});
  }
  const high=Math.max(...scores),first=scores.indexOf(high);
  const winner=high&&!scores.some((v,i)=>v===high&&!won(c,i,first))?first:null;
  const done=matchFinished(c.mode,row.settlementVersion??1,high,rounds.length,{roundsToWin:row.roundsToWin,maxRounds:RULES.maxRounds});
  if(done===!!input.partial||row.winner!==(done?winner:null)||scores.some((v,i)=>v!==row.score[i]))return null;
 }
 if(input.evaluationId){
  if(input.partial||rounds.length!==1||!rounds[0].impacts||!rounds[0].ticks||rounds[0].failedSeats?.length||
   row.roundsToWin!==1||row.ticks!==rounds[0].ticks||row.winner!==rounds[0].winner||
   !row.score.every((v,i)=>v===Number(row.winner===i)))return null;
  row.evaluationId=clean(input.evaluationId,90);
 }
 if(input.partial===true){
  const score=Array(n).fill(0);
  for(const r of rounds)score.forEach((_,i)=>{if(won(c,i,r.winner))score[i]++;});
  if(row.winner!==null||!rounds.length||rounds.length>=RULES.maxRounds||
   !rounds.every((r,i)=>r.round===i+1&&r.ticks>0&&r.impacts)||
   !score.every((v,i)=>v===row.score[i]&&v<row.roundsToWin)||
   row.ticks!==rounds.reduce((t,r)=>t+r.ticks,0))return null;
  row.partial=true;
 }
 if(input.replay&&(row.roundTime||input.roundTime===0)&&validReplay({...row,replay:input.replay})){
  row.replay=structuredClone(input.replay);
  if(Object.hasOwn(row.replay,'highlights')&&!validReel(row,row.replay.highlights))delete row.replay.highlights;
  const stars=row.replay.favorites;
  if(stars!==undefined&&(!Array.isArray(stars)||!stars.length||stars.length>8||new Set(stars).size!==stars.length||
   !stars.every(t=>row.replay.highlights?.some(c=>c.tick===t))))delete row.replay.favorites;
 }
 return row;
}
export function replayFile(match,reel=false){
 const row=validHistory(match);
 if(!row?.replay)throw new Error('这场比赛没有完整回放');
 delete row.replay.favorites; // Private bookmarks travel with a backup only.
 if(reel)row.replay.highlights??=highlightReel(row);
 return JSON.stringify({type:'ricochet-replay',match:row,...(reel?{watch:'highlights'}:{})});
}
export function readReplay(raw){
 if(raw?.type!=='ricochet-replay'||!raw.match?.replay)throw new Error('请选择比赛回放文件');
 const row=validHistory(raw.match);
 if(!row?.replay||!sameData(row,raw.match))throw new Error('回放内容缺失或不匹配');
 return row;
}
// Shared replays are encoded once, even if the playlist uses several scenes.
export function playlistFile(entries){
 const indexes=new Map(),matches=[];
 const order=entries.map(({match,clip})=>{
  if(!indexes.has(match)){
   const row=validHistory(match);
   if(!row?.replay)throw new Error('集锦缺少完整回放');
   delete row.replay.favorites;
   row.replay.highlights??=highlightReel(row);
   indexes.set(match,matches.length);matches.push(row);
  }
  return [indexes.get(match),clip.tick];
 });
 return JSON.stringify({type:'ricochet-playlist',version:1,matches,order});
}
export function readPlaylist(raw){
 const invalid=()=>{throw new Error('跨场集锦的片段或回放无效');};
 if(raw?.type!=='ricochet-playlist'||raw.version!==1||!Array.isArray(raw.matches)||
    !raw.matches.length||raw.matches.length>CAP.history||!Array.isArray(raw.order)||
    !raw.order.length||raw.order.length>raw.matches.length*8)invalid();
 const matches=raw.matches.map(match=>readReplay({type:'ricochet-replay',match}));
 const used=new Set(),seen=new Set();
 const entries=raw.order.map(pair=>{
  if(!Array.isArray(pair)||pair.length!==2||!pair.every(Number.isSafeInteger))invalid();
  const [i,tick]=pair,match=matches[i],clip=match?.replay.highlights?.find(c=>c.tick===tick);
  if(!clip||seen.has(clip))invalid();
  used.add(i);seen.add(clip);return {match,clip};
 });
 if(used.size!==matches.length)invalid();
 return entries;
}
// The score uses the recent archive, but rotating an old report out of the
// archive should not subtract a finished game from the built-in players.
function retiredStats(raw){
 const totals={};
 for(const key of Object.keys(BOT_NAMES)){
  const s=raw?.[key];
  if(s&&Number.isSafeInteger(s.games)&&Number.isSafeInteger(s.wins)&&s.wins>=0&&s.games>=s.wins)
   totals[key]={games:s.games,wins:s.wins};
 }
 return totals;
}
function sanitize(raw){
 const extract=(list,fn,cap)=>{const map=new Map();if(Array.isArray(list))for(const v of list.slice(0,cap)){try{const row=fn(v);if(row)map.set(row.id,row);}catch{}}return [...map.values()];};
 return {version:2,algorithms:extract(raw?.algorithms,algorithm,CAP.algorithms),maps:extract(raw?.maps,mapRecord,CAP.maps),history:splitArchive(extract(raw?.history,validHistory,CAP.history)),settings:raw?.settings&&typeof raw.settings==='object'?raw.settings:{},
  ...(Array.isArray(raw?.challenges)?{challenges:challengeHistory(raw.challenges)}:{}),
  ...(validLineups(raw?.lineups)?{lineups:structuredClone(raw.lineups)}:{}),
  ...(raw?.retired?{retired:retiredStats(raw.retired)}:{}),
  ...(Array.isArray(raw?.evaluations)?{evaluations:extract(raw.evaluations,x=>validEvaluation(x)?structuredClone(x):null,12)}:{})};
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
export function validSavedCount({playerCount,seats,modeBook}){
 return Number.isSafeInteger(playerCount)&&playerCount>=(modeBook?.active==='survival'?1:2)&&
  (playerCount<=5||(Array.isArray(seats)&&seats.length>=playerCount));
}
export function validateBackup(raw){
 if(raw?.version!==2||!raw.settings||typeof raw.settings!=='object'||Array.isArray(raw.settings))
  throw new Error('请使用 Ricochet Lab 导出的完整 JSON 备份');
 const settings=raw.settings;
 if(('modeBook' in settings&&!validBook(settings.modeBook))||('playerCount' in settings&&!validSavedCount(settings))||
    ('seats' in settings&&(!Array.isArray(settings.seats)||settings.seats.some(v=>typeof v!=='string')))||
    ('spawnOffset' in settings&&(!Number.isSafeInteger(settings.spawnOffset)||settings.spawnOffset<0||!validSavedCount(settings)||settings.spawnOffset>=settings.playerCount))||
    ('mapKey' in settings&&typeof settings.mapKey!=='string')||
    ['seed','speed','roundTime','wins','batch'].some(k=>k in settings&&!['number','string'].includes(typeof settings[k])))
  throw new Error('备份中的对局设置无效');
 for(const key of Object.keys(CAP)){
  if(!Array.isArray(raw[key]))throw new Error('备份缺少必要数据，请重新导出完整备份');
  if(overflow(key,raw[key]))throw new Error('备份超出本版本容量，已取消恢复');
 }
 const prefs={stickSide:['left','right'],stickZone:['normal','light','wide'],stickSize:['normal','small','large'],aimMode:['auto','manual'],motion:['system','quiet'],cameraMode:['wide','director','split','free'],...directorPreferences};
 for(const [key,choices] of Object.entries(prefs)){
  if(key in settings&&!choices.includes(settings[key]))throw new Error('备份中的操作偏好无效');
 }
 const next=sanitize(raw);
 if('allocation' in settings&&!validAllocation(settings.allocation,next.algorithms))
  throw new Error('备份中的 AI 分配方案无效或缺少对应算法');
 const missing=(key,list)=>key?.startsWith('custom:')&&!list.some(item=>'custom:'+item.id===key);
 if(missing(settings.mapKey,next.maps)||settings.seats?.some(key=>
     (key.startsWith('pin:')||key.startsWith('custom:'))&&!resolveVersion(key,next.algorithms)))
  throw new Error('备份缺少对局设置中使用的自定义地图、算法或指定版本');
 // v0.2 archives predate round details. Only those fields may be absent.
 const legacyDefaults={mapKey:'',seed:null,spawnOffset:0,roundTime:0,roundsToWin:0,ticks:0,rounds:[]};
 const history=raw.history.map(h=>h&&typeof h==='object'&&!Object.keys(legacyDefaults).some(k=>k in h)?
  {...legacyDefaults,...h}:h);
 if(!sameData({...raw,history},next))throw new Error('备份包含缺失、重复或无效的记录，未写入数据');
 next.settings=structuredClone(settings);
 return next;
}
function quotaError(e){
 return e?.name==='QuotaExceededError'||e?.name==='NS_ERROR_DOM_QUOTA_REACHED'||
  e?.code===22||e?.code===1014||/quota.*exceed/i.test(e?.message);
}
export class Library {
 constructor(storage){
   this.storage=storage;this.warning='';this.lastRead=null;
   let raw=null;
   try{
     this.lastRead=storage.getItem(STORAGE_KEY)??null;
     raw=JSON.parse(unpackLocal(this.lastRead));
   }catch{this.warning='无法读取浏览器存储，请先从完整备份恢复。';}
   this.data=sanitize(raw);
 }
 assertCurrent(){
   if((this.storage.getItem(STORAGE_KEY)??null)!==this.lastRead)
     throw new Error('其他页面已更新本机数据。为避免覆盖，已暂停写入，请保留未保存内容后刷新。');
 }
 commit(next,restore=false){
   if(this.warning&&!restore)throw new Error(this.warning);
   const json=JSON.stringify(next);
   const packed=isPacked(this.lastRead);
   let text=packed?packLocal(json):json;
   // Never remove the old key to make space. Compare again after compression
   // in case a different tab committed while we were preparing the retry.
   const write=()=>{
    this.assertCurrent();
    if(text===this.lastRead)return;
    try{this.storage.setItem(STORAGE_KEY,text);}
    catch(cause){
     const message=quotaError(cause)?'本地存储空间不足，原存档已保留。':'浏览器存储失败，请检查网站存储权限。';
     throw new Error(message+cause.message,{cause});
    }
   };
   try{write();}
   catch(e){
    if(packed||!quotaError(e.cause))throw e;
    text=packLocal(json);
    if(text===json)throw e;
    write();
   }
   this.lastRead=text;this.data=next;this.warning='';
 }
 saveAlgorithm(input){const old=this.data.algorithms.find(a=>a.id===input.id);const row=updatedVersion(old,algorithm({...old,...input,updated:old&&old.source===input.source?old.updated:Date.now()}));if(!old&&this.data.algorithms.length>=CAP.algorithms)throw new Error('算法库最多 100 条');this.commit({...this.data,algorithms:[row,...this.data.algorithms.filter(a=>a.id!==row.id)]});return row;}
 activate(id,revision){
  const current=this.data.algorithms.find(a=>a.id===id);
  if(!current)throw new Error('算法已删除');
  const row=switchVersion(current,revision);
  this.commit({...this.data,algorithms:this.data.algorithms.map(a=>a.id===id?row:a)});
  return row;
 }
 saveLineups(rows){
  if(!validLineups(rows))throw new Error('对局方案无效，请检查席位和规则。');
  this.commit({...this.data,lineups:structuredClone(rows)});
 }
 saveEvaluation(result){
  if(!validEvaluation(result))throw new Error('评测报告缺少数据');
  this.commit({...this.data,evaluations:[structuredClone(result),...(this.data.evaluations||[])].slice(0,12)});
 }
 saveMap(input){const old=this.data.maps.find(a=>a.id===input.id);const row=mapRecord({...old,...input,updated:Date.now()});if(!old&&this.data.maps.length>=CAP.maps)throw new Error('地图库最多 80 张');this.commit({...this.data,maps:[row,...this.data.maps.filter(a=>a.id!==row.id)]});return row;}
 remove(kind,id){
   if(!['algorithms','maps'].includes(kind))throw new Error('Invalid library kind');
   const settings=structuredClone(this.data.settings),key='custom:'+id;
   if(kind==='maps'&&settings.mapKey===key){settings.mapKey='classic';delete settings.spawnOffset;}
   if(kind==='algorithms'){
     if(Array.isArray(settings.seats))settings.seats=settings.seats.map(s=>customKey(s)===key?'bank':s);
     if(settings.allocation?.entries?.some(e=>customKey(e.key)===key))delete settings.allocation;
   }
   this.commit({...this.data,settings,[kind]:this.data[kind].filter(a=>a.id!==id)});
 }
 favorite(kind,id){const row=this.data[kind].find(a=>a.id===id);if(!row)return;this.commit({...this.data,[kind]:this.data[kind].map(a=>a.id===id?{...a,favorite:!a.favorite}:a)});}
 settings(settings){this.commit({...this.data,settings:structuredClone(settings)});}
 builtinStats(key){
  const {games=0,wins=0}=this.data.retired?.[key]??{};
  const stats={games,wins};
  for(const h of this.data.history){
   if(h.partial||h.competition)continue;
   for(const s of h.seats)if(s.key===key)stats.games++;
   if(h.seats[h.winner]?.key===key)stats.wins++;
  }
  return stats;
 }
 toggleClip(match,tick){
  const h=this.data.history.find(row=>row.id===match.id&&row.ticks===match.ticks);
  if(!h?.replay)throw new Error('本机未保留这场回放，请先导出集锦。');
  const highlights=clipsFor(h);
  if(!highlights.some(c=>c.tick===tick))throw new Error('片段不在本场集锦中');
  const stars=new Set(h.replay.favorites);
  if(!stars.delete(tick))stars.add(tick);
  const replay={...h.replay,highlights};
  if(stars.size)replay.favorites=[...stars].sort((a,b)=>a-b);
  else delete replay.favorites;
  this.commit({...this.data,history:this.data.history.map(row=>row===h?{...row,replay}:row)});
  return stars.has(tick);
 }
 recordMatch(input){
  const row=validHistory({...input,date:Date.now()});if(!row)throw new Error('无效对局记录');
  const previous=this.data.history.find(h=>h.id===row.id);
  // A checkpoint can only grow. A finished match is immutable and credited once.
  if(previous){
   if(!previous.partial||row.rounds.length<=previous.rounds.length)return;
   if(!sameData(previous.competition,row.competition)||!sameData(previous.seats,row.seats)||!sameData(previous.rounds,row.rounds.slice(0,previous.rounds.length))||
    ['seed','mapKey','spawnOffset','roundTime','roundsToWin','settlementVersion'].some(k=>previous[k]!==row[k]))throw new Error('对局记录与已保存的小局不一致');
  }
  if(row.replay){
   row.replay.highlights??=highlightReel(row);
   const stars=previous?.replay?.favorites?.filter(t=>row.replay.highlights.some(c=>c.tick===t));
   if(stars?.length)row.replay.favorites=stars;
  }
  const algorithms=row.partial||row.competition?this.data.algorithms:this.data.algorithms.map(a=>credit(a,row.seats,row.winner));
  const next={...this.data,algorithms};
  const candidates=[row,...this.data.history.filter(h=>h.id!==row.id)];
  const kept=splitArchive(candidates);
  const dropped=kept.length<candidates.length&&candidates.findLast(h=>!!h.evaluationId===!!row.evaluationId);
  if(dropped&&!dropped.partial&&!dropped.competition){
   const retired=retiredStats(this.data.retired);
   dropped.seats.forEach(({key},i)=>{
    if(!Object.hasOwn(BOT_NAMES,key))return;
    const s=retired[key]??={games:0,wins:0};
    s.games++;if(i===dropped.winner)s.wins++;
   });
   if(Object.keys(retired).length)next.retired=retired;
  }
  // Keep normal archive entries even when recordings outgrow local storage.
  const budgets=[1500000,420000];
  // Keep starred sources first within the existing per-source limits.
  const retained=new Set();
  for(const h of kept.filter(h=>h.replay).sort((a,b)=>Number(!!b.replay.favorites)-Number(!!a.replay.favorites))){
   const size=h.replay.changes.length*78+JSON.stringify(h.replay.map).length+JSON.stringify(h.replay.highlights??[]).length;
   const k=Number(!!h.evaluationId);
   if(size<=budgets[k]){budgets[k]-=size;retained.add(h);}
  }
  const history=kept.map(h=>{
   if(!h.replay||retained.has(h))return h;
   const {replay,...summary}=h;return summary;
  });
  try{this.commit({...next,history});}
  catch(e){
   if(!quotaError(e.cause))throw e;
   // Drop optional recordings before sacrificing a finished score. Never
   // mutate existing objects, even when the second write also fails.
   const strip=index=>{const {replay,...summary}=history[index];history[index]=summary;};
   let changed=false;
   history.forEach((h,i)=>{if(h.replay&&(i===0||h.evaluationId)){strip(i);changed=true;}});
   if(!changed)throw e;
   this.commit({...next,history});
  }
  return history[0];
 }
 recordChallenge(row){
  if(!validChallengeRecord(row))throw Error('挑战记录格式错误，未写入数据。');
  const challenges=challengeHistory([row,...(this.data.challenges??[])]);
  try{this.commit({...this.data,challenges});}
  catch(e){
   if(!quotaError(e.cause)||!challenges[0].changes)throw e;
   const {changes,...summary}=challenges[0];
   this.commit({...this.data,challenges:[summary,...(this.data.challenges??[]).slice(0,59)]});
  }
  return this.data.challenges[0];
 }
 export(){return JSON.stringify(this.data);}
 import(raw,{mode='restore'}={}){
  const next=validateBackup(raw);
  if(mode==='merge'){
   for(const key of Object.keys(CAP)){
    const current=this.data[key],ids=new Set(current.map(row=>row.id));
    next[key]=current.concat(next[key].filter(row=>!ids.has(row.id)));
    if(key==='history')next.history.sort((a,b)=>b.date-a.date);
    if(overflow(key,next[key]))throw new Error('合并后超过容量限制，已取消合并，原数据保留');
   }
   if(this.data.challenges||next.challenges){
    const combined=[...(this.data.challenges??[]),...(next.challenges??[])].sort((a,b)=>b.date-a.date);
    next.challenges=challengeHistory(combined,true);
   }
   if(this.data.evaluations||next.evaluations){
    const old=this.data.evaluations||[],ids=new Set(old.map(x=>x.id));
    next.evaluations=old.concat((next.evaluations||[]).filter(x=>!ids.has(x.id))).sort((a,b)=>b.date-a.date);
    if(next.evaluations.length>12)throw new Error('合并将超出评测报告容量，未更改本机数据');
   }
   if(this.data.lineups||next.lineups)next.lineups=mergeLineups(this.data.lineups??[],next.lineups??[]);
   if(this.data.retired)next.retired=this.data.retired;
   next.settings=this.data.settings;
  }else if(mode!=='restore')throw new Error('未知的备份导入方式');
  // One localStorage write. A quota error leaves both the old key and this.data intact.
  this.commit(next,mode==='restore');
  return {algorithms:next.algorithms.length,maps:next.maps.length,history:next.history.length};
 }
}
