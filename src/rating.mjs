// Ricochet Lab 综合指数 v1. Each complete round is centered at 50. A pair
// contributes exactly one unit between them, even with ties or a capped margin.
import {identity,placements} from './analysis.mjs';
import {RULES} from './engine.mjs';

export const INDEX_VERSION=1;
export const criteria=[
 ['相对名次',45,'每领先一个对手得一份，并列各得半份。'],
 ['胜局奖励',15,'胜者得 15 分，其他人各得 7.5 × (人数 − 2) ÷ (人数 − 1) 分。平局均得 7.5 分。'],
 ['净伤害',25,'命中减承伤，自伤也计入承伤。与对手相差 6 点时达到分差上限。'],
 ['淘汰贡献',10,'淘汰计 1，助攻计 0.5。与对手相差 1 时达到分差上限。'],
 ['命中表现',5,'不足 3 次射击时，用全场命中率补足到 3 次，再比较命中率差。']
];
const clamp=x=>Math.max(0,Math.min(1,x));
const sum=xs=>xs.reduce((a,b)=>a+b,0);
export const indexText=n=>n==null?'—':n.toFixed(1);
export const emptyPoints=()=>criteria.map(()=>0);
export function addPoints(to,from){
 for(let j=0;j<criteria.length;j++)to[j]+=from[j];
}
export function scoreFrom(points,count=1){
 if(!count)return {index:null,points:null};
 const parts=points.map((x,i)=>criteria[i][1]*clamp(x/count/criteria[i][1]));
 return {index:Math.min(100,sum(parts)),points:parts};
}

// Mean of clamp((x_i-x_j)/span, -1, 1) over every other seat. Two
// moving endpoints and prefix sums avoid quadratic work in large arenas.
function margins(values,span){
 const n=values.length,order=values.map((_,i)=>i).sort((a,b)=>values[a]-values[b]);
 const prefix=[0],out=Array(n);
 for(const i of order)prefix.push(prefix.at(-1)+values[i]);
 let lo=0,hi=0;
 for(const i of order){
  const x=values[i];
  while(lo<n&&values[order[lo]]<x-span)lo++;
  while(hi<n&&values[order[hi]]<=x+span)hi++;
  const middle=((hi-lo)*x-(prefix[hi]-prefix[lo]))/span;
  out[i]=clamp(.5+.5*(lo+middle-(n-hi))/(n-1));
 }
 return out;
}
export function roundPoints(r,places){
 if(r.game||!r.impacts||!r.distance||r.failedSeats?.length||!r.ticks||r.hp.length<2)return null;
 const n=r.hp.length;
 places??=placements(r);
 const shots=sum(r.shots),pooled=shots?sum(r.hits)/shots:0;
 const net=margins(r.hits.map((h,i)=>h+r.hp[i]-RULES.health),2*RULES.health);
 const credit=margins(r.kills.map((k,i)=>k+places[i].assists*.5),1);
 const accuracy=margins(r.shots.map((s,i)=>(r.hits[i]+Math.max(0,3-s)*pooled)/Math.max(3,s)),1);
 return places.map(({rank},i)=>{
  const win=r.winner===null ? .5 : r.winner===i ? 1 : (n-2)/(2*(n-1));
  return [(n-rank)/(n-1),win,net[i],credit[i],accuracy[i]].map((v,j)=>v*criteria[j][1]);
 });
}

export function scoreRounds(rounds,places){
 if(!rounds.length)return [];
 const totals=rounds[0].hp.map(emptyPoints);
 let valid=0;
 rounds.forEach((r,k)=>{
  const points=roundPoints(r,places?.[k]);
  if(!points)return;
  valid++;
  points.forEach((p,i)=>addPoints(totals[i],p));
 });
 return totals.map(p=>({...scoreFrom(p,valid),rated:valid}));
}

// Each distinct round setup is one sample. A higher match target must not
// grant extra weight to an identical first round.
export const RATING_MIN_ROUNDS=6;
export function sampleLabel(score){
 return score.samples<RATING_MIN_ROUNDS?'暂定 · '+score.samples+'/'+RATING_MIN_ROUNDS+' 局':
  score.samples+' 局 · '+score.maps+' 图';
}
const cache=new WeakMap();
export function historyRatings(history){
 if(cache.has(history))return cache.get(history);
 const byKey=new Map();
 for(const h of history){
  if(h.competition)continue;
  const keys=h.seats.map(identity),members=new Map();
  keys.forEach((key,i)=>{
   if(!members.has(key))members.set(key,[]);
   members.get(key).push(i);
  });
  if(members.size<2)continue;
  const map=h.mapKey||h.map;
  const roster=JSON.stringify([map,h.roundTime,keys]);
  h.rounds.forEach((r,k)=>{
   const points=roundPoints(r);
   if(!points)return;
   const offset=((h.spawnOffset??0)+(r.round||k+1)-1)%keys.length;
   const setup=JSON.stringify([roster,r.seed??h.seed,offset]);
   for(const [key,ids] of members){
    if(!byKey.has(key))byKey.set(key,new Map());
    const setups=byKey.get(key);
    if(!setups.has(setup))setups.set(setup,{map,points:emptyPoints(),count:0});
    const entry=setups.get(setup);
    for(const i of ids)addPoints(entry.points,points[i]);
    entry.count+=ids.length;
   }
  });
 }
 const result=new Map();
 for(const [key,setups] of byKey){
  const totals=emptyPoints(),maps=new Set();
  let low=100,high=0;
  for(const entry of setups.values()){
   const s=scoreFrom(entry.points,entry.count);
   addPoints(totals,s.points);maps.add(entry.map);
   low=Math.min(low,s.index);high=Math.max(high,s.index);
  }
  const score=scoreFrom(totals,setups.size);
  const swing=setups.size>1?Math.max(high-score.index,score.index-low)/(setups.size-1):null;
  result.set(key,{...score,samples:setups.size,maps:maps.size,swing});
 }
 cache.set(history,result);
 return result;
}

// Descriptive sensitivity check, not a confidence interval. Recompute after
// omitting each map in turn. No interval is inferred from one map alone.
function omitEach(maps){
 if(maps.length<2)return [];
 const count=sum(maps.map(m=>m.games)),total=sum(maps.map(m=>m.games*m.index));
 return maps.map(m=>(total-m.index*m.games)/(count-m.games));
}
export function mapSensitivity(report,i){
 const values=omitEach(report.maps.map(m=>m.results[i]).filter(m=>m.games&&m.index!=null));
 if(!values.length)return null;
 return [Math.min(...values),Math.max(...values)];
}

// Only compare complete schedules for robustness. Paired omissions must
// remove the same map from both players, even if their weakest maps differ.
export function compareRatings(report,i,j){
 const a=report.players[i],b=report.players[j];
 if(i===j||report.indexVersion!==INDEX_VERSION||!a?.games||!b?.games)return null;
 const gap=a.index-b.index,parts=a.points.map((v,k)=>v-b.points[k]);
 const n=report.players.length,duel=report.type==='duel';
 const required=report.cycles*(duel?2*(n-1):n);
 const maps=report.maps.map(m=>({name:m.name,left:m.results[i],right:m.results[j]}));
 const complete=!report.planned&&!report.excluded&&required>0&&maps.every(m=>m.left.games===required&&m.right.games===required);
 const pair=duel&&report.pairs.find(p=>p[0]===Math.min(i,j)&&p[1]===Math.max(i,j));
 const record=pair?[pair[i<j?2:3],pair[4],pair[i<j?3:2]]:null;
 const result={gap,parts,record,maps,complete};
 if(!complete)return result;
 const outcome=parts[0]+parts[1],process=sum(parts.slice(2));
 const weights=[50,60,70].map(w=>({weight:w,gap:outcome*w/60+process*(100-w)/40}));
 const left=omitEach(maps.map(m=>m.left)),right=omitEach(maps.map(m=>m.right));
 const omitted=left.map((v,k)=>v-right[k]);
 const spread=key=>{
  const xs=maps.map(m=>m[key].index);
  return Math.max(...xs)-Math.min(...xs);
 };
 return {...result,weights,omitted,spreads:omitted.length?[spread('left'),spread('right')]:null};
}
export function validScores(report){
 const {players,maps,indexVersion}=report;
 if(indexVersion===undefined)return players.every(p=>!('index' in p||'points' in p))&&maps.every(m=>m.results.every(s=>!('index' in s)));
 const valid=x=>Number.isFinite(x)&&x>=0&&x<=100;
 const near=(a,b)=>Math.abs(a-b)<1e-6;
 if(indexVersion!==INDEX_VERSION)return false;
 // Every complete game contributes 50 points per seat, even when some
 // rotation blocks have been excluded and sample sizes differ.
 if(!maps.every(m=>m.results.every(s=>s.games?valid(s.index):s.index===null)&&
  near(sum(m.results.map(s=>s.games*(s.index-50))),0)))return false;
 return players.every((p,i)=>{
  const samples=maps.map(m=>m.results[i]);
  if(sum(samples.map(s=>s.games))!==p.games)return false;
  if(!p.games)return p.points===null&&p.index===null;
  return valid(p.index)&&Array.isArray(p.points)&&p.points.length===criteria.length&&
   p.points.every((v,j)=>valid(v)&&v<=criteria[j][1])&&near(sum(p.points),p.index)&&
   near(sum(samples.map(s=>s.games*s.index))/p.games,p.index);
 });
}
