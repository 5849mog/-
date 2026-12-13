import {INDEX_VERSION,addPoints,emptyPoints,scoreFrom,validScores} from './rating.mjs';
import {Arena,normalizeAction} from './engine.mjs';
import {BotController,DECISION_TICKS} from './controller.mjs';
import {decisionFrame} from './decision-frame.mjs';
import {bots} from './bots.mjs';
import {Recorder} from './replay.mjs';
import {roundSummary} from './series.mjs';
import {performanceRows} from './performance.mjs';
import {timing,combineTimes} from './analysis.mjs';

export function trialCount({seats,maps,cycles,type}){
 const n=seats.length;
 return maps.length*cycles*n*(type==='duel'?n-1:1);
}
export function* schedule({seats,maps,cycles,type,seed}){
 const ids=seats.map((_,i)=>i);
 for(let cycle=0;cycle<cycles;cycle++)for(let map=0;map<maps.length;map++){
  const base={map,seed:(seed+cycle)>>>0};
  if(type==='duel'){
   for(let a=0;a<ids.length;a++)for(let b=a+1;b<ids.length;b++)yield {...base,ids:[a,b]};
  }else yield {...base,ids};
 }
}
const yieldUI=()=>new Promise(resolve=>setTimeout(resolve,0));
async function trial(config,block,offset,signal){
 const seats=block.ids.map(i=>config.seats[i]);
 const arena=new Arena({seed:block.seed,map:config.maps[block.map].map,spawnOffset:offset,
  playerCount:seats.length,rules:{roundTime:config.seconds,roundsToWin:1,maxRounds:1}});
 const recorder=config.recordReplay?new Recorder(arena):null;
 const cs=seats.map(s=>new BotController(s.kind,s.source));
 const dispose=()=>cs.forEach(c=>c.dispose());
 signal.addEventListener('abort',dispose,{once:true});
 try{
  await Promise.all(cs.map(c=>c.whenReady));
  let start=performance.now(),actions;
  while(arena.status==='running'){
   signal.throwIfAborted();
   if(arena.roundTick%DECISION_TICKS===0){
    const frame=decisionFrame(arena),pending=[];
    actions=[];
    for(let i=0;i<cs.length;i++){
     if(!arena.tanks[i].hp)continue;
     const value=cs[i].requestDecision(frame(i,bots[seats[i].kind]));
     if(value?.then)pending.push(value.then(action=>{actions[i]=action;}));
     else actions[i]=value;
     if(performance.now()-start>=9){await yieldUI();signal.throwIfAborted();start=performance.now();}
    }
    if(pending.length)await Promise.all(pending);
    signal.throwIfAborted();
    // Match the action normalization at the live DecisionGate boundary.
    actions=actions.map(normalizeAction);
    if(cs.some(c=>c.failed))return {failed:cs.flatMap((c,i)=>c.failed?[block.ids[i]]:[])};
    recorder?.capture(arena,actions);
   }
   arena.step(actions);
   if(arena.status==='running'&&performance.now()-start>=9){await yieldUI();start=performance.now();}
  }
  const r=roundSummary(arena);
  r.times=cs.map(c=>timing(c.samples));
  return {round:r,rows:performanceRows([r]),winner:r.winner,replay:recorder?.data};
 }finally{signal.removeEventListener('abort',dispose);dispose();}
}
function empty(){
 return {games:0,wins:0,draws:0,rank:0,square:0,top:0,behind:0,turns:0,shots:0,hits:0,kills:0,survival:0,errors:0,hist:new Map(),points:emptyPoints()};
}
function finishStats(s){
 const {games:n,wins:w}=s,rate=n?w/n:0,z=1.96,den=1+z*z/n;
 const middle=(rate+z*z/(2*n))/den,spread=z*Math.sqrt((rate*(1-rate)+z*z/(4*n))/n)/den;
 const {hist,points,...totals}=s;
 return {...totals,...scoreFrom(points,n),rank:n?s.rank/n:null,deviation:n?Math.sqrt(Math.max(0,s.square/n-(s.rank/n)**2)):null,
  rate:n?rate*100:null,interval:n?[100*Math.max(0,middle-spread),100*Math.min(1,middle+spread)]:null,
  accuracy:s.shots?100*s.hits/s.shots:null,survival:n?s.survival/n:null,
  ...combineTimes([[...hist].flat()])};
}
export async function evaluate(config,{signal=new AbortController().signal,progress=()=>{},onCycle,onGame,beforeGame,keepCompleted=false,run=trial}={}){
 const {seats,maps,type,cycles,seed,seconds}=config;
 if(seats.length<2||!maps.length||!Number.isInteger(cycles)||cycles<1)throw new Error('至少需要两位 AI 和一张地图');
 const players=seats.map(()=>empty()),byMap=maps.map(()=>seats.map(()=>({games:0,wins:0,points:emptyPoints()})));
 const pairs=new Map(),id=globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
 let completed=0,excluded=0;
 const total=trialCount(config),perCycle=total/cycles;
 function report(stopped=false){
  return {indexVersion:INDEX_VERSION,id,date:Date.now(),type,cycles:stopped?cycles:completed/perCycle,seed,seconds,total:completed,excluded,
   ...(stopped?{planned:total}:{}),
   players:players.map((s,i)=>({name:seats[i].name,key:seats[i].key,revision:seats[i].revision??0,...finishStats(s)})),
   maps:maps.map((m,i)=>({name:m.name,results:byMap[i].map(({games,wins,points})=>({games,wins,index:scoreFrom(points,games).index}))})),
   pairs:Array.from(pairs.values(),p=>p.slice())};
 }
 function settle(block,offset,{round,rows,winner,replay}){
  const map=maps[block.map];
  // Persist the finished game before publishing progress or starting another seat rotation.
  onGame?.({id:id+'-'+(completed+1),evaluationId:id,map:map.name,mapKey:map.key??map.map?.id??'classic',
   ...(replay?{replay}:{}),seed:block.seed,spawnOffset:offset,roundTime:seconds,roundsToWin:1,ticks:round.ticks,rounds:[round],winner,
   score:block.ids.map((_,i)=>Number(i===winner)),seats:block.ids.map(k=>{
    const {key,name,revision}=seats[k];return {key,name,...(revision?{revision}:{})};
   })});
  if(type==='duel'){
   const pairKey=block.ids.join(',');
   if(!pairs.has(pairKey))pairs.set(pairKey,[...block.ids,0,0,0]);
   pairs.get(pairKey)[winner===null?4:2+winner]++;
  }
  rows.forEach((r,i)=>{
   const idx=block.ids[i],s=players[idx],m=byMap[block.map][idx];
   addPoints(s.points,r.points);addPoints(m.points,r.points);
   s.games++;m.games++;if(i===winner){s.wins++;m.wins++;}
   if(winner===null)s.draws++;
   for(const k of ['rank','behind','turns','shots','hits','kills','survival'])s[k]+=r[k];
   s.top+=r.top/100;s.square+=r.rank*r.rank;
   for(const h of r.histograms??[])if(h)for(let j=0;j<h.length;j+=2)s.hist.set(h[j],(s.hist.get(h[j])||0)+h[j+1]);
  });
 }
 for(const block of schedule(config)){
  for(let offset=0;offset<block.ids.length;offset++){
   let result;
   try{
    signal.throwIfAborted();
    if(beforeGame){
     await beforeGame({map:block.map,seed:block.seed,offset,ids:block.ids});
     signal.throwIfAborted();
    }
    result=await run(config,block,offset,signal);
    signal.throwIfAborted();
   }catch(error){
    if(keepCompleted&&signal.aborted&&completed>excluded)return report(true);
    throw error;
   }
   if(result.failed){
    excluded++;
    for(const idx of result.failed)players[idx].errors++;
   }else settle(block,offset,result);
   progress(++completed,total,excluded);
   if(completed<total){
    if(onCycle&&completed%perCycle===0)onCycle(report());
    await yieldUI();
   }
  }
 }
 return report();
}
export function validEvaluation(x){
 const nonneg=n=>Number.isSafeInteger(n)&&n>=0;
 const label=n=>typeof n==='string'&&n.length>0&&n.length<=150;
 if(!x||!label(x.id)||!nonneg(x.date)||x.date>8640000000000000||!['duel','melee'].includes(x.type)||
  ![x.cycles,x.seed,x.seconds,x.total,x.excluded].every(nonneg)||x.excluded>x.total||
  !Array.isArray(x.players)||x.players.length<2||!Array.isArray(x.maps)||!x.maps.length||!Array.isArray(x.pairs))return false;
 const n=x.players.length;
 if(x.planned!==undefined&&(!nonneg(x.planned)||x.planned<=x.total||x.planned!==trialCount({...x,seats:x.players})))return false;
 return x.players.every(p=>p&&label(p.name)&&label(p.key)&&
  ['games','wins','shots','hits','kills','draws','top','turns','behind','errors','revision','decisions'].every(k=>nonneg(p[k]))&&
  ['rate','rank','average','p95','accuracy','survival','deviation'].every(k=>p[k]===null||Number.isFinite(p[k]))&&
  (p.interval===null||Array.isArray(p.interval)&&p.interval.length===2&&p.interval.every(Number.isFinite)))&&
  x.maps.every(m=>m&&label(m.name)&&Array.isArray(m.results)&&m.results.length===n&&m.results.every(r=>r&&nonneg(r.games)&&nonneg(r.wins)))&&
  x.pairs.every(p=>Array.isArray(p)&&p.length===5&&p.every(nonneg)&&p[0]<p[1]&&p[1]<n)&&validScores(x);
}

export function evaluationCsv(report){
 const header=['选手','算法 ID','版本','类型','有效局数','胜','平','负','综合指数','胜局率(%)','平均名次','命中率(%)','平均决策(ms)','P95(ms)','异常次数'];
 for(const m of report.maps)header.push(m.name+' · 指数',m.name+' · 有效局');
 const fixed=x=>x==null?'':Number(x.toFixed(3));
 const rows=report.players.map((p,i)=>[p.name,p.key,p.revision||'',report.type==='duel'?'单挑':'混战',
  p.games,p.wins,p.draws,p.games-p.wins-p.draws,fixed(p.index),fixed(p.rate),fixed(p.rank),fixed(p.accuracy),
  fixed(p.average),fixed(p.p95),p.errors,...report.maps.flatMap(m=>[fixed(m.results[i].index),m.results[i].games])]);
 return [header,...rows.sort((a,b)=>(b[8]===''?-1:b[8])-(a[8]===''?-1:a[8])||b[5]-a[5])];
}
