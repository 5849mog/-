import {gameSummary} from './objectives.mjs';
import {won} from './modes.mjs';
import {timing} from './analysis.mjs';
/** Collect complete rounds and aggregate repeated AI matches without DOM. */
export function roundSummary(arena){
 return {...(arena.game?{game:gameSummary(arena)}:{}),round:arena.round,seed:arena.map.seed,winner:arena.roundWinner,ticks:arena.roundTick,hp:arena.tanks.map(t=>t.hp),shots:arena.tanks.map(t=>t.shots),hits:arena.tanks.map(t=>t.hits),kills:arena.tanks.map(t=>t.kills),
  distance:arena.distance.map(d=>Math.round(d*10)/10),impacts:arena.impacts.map(hit=>[...hit])};
}
export class MatchSeries{
 constructor(config,total=1){
  if(!Number.isInteger(total)||total<1||total>50)throw new RangeError('比赛数量应为 1–50');
  this.config=structuredClone(config);this.total=total;this.results=[];this.rounds=[];this.partial=null;this.stopped=false;
  this.standings=config.seats.map((s,i)=>({seat:i,key:s.key,name:s.name,...(s.revision?{revision:s.revision}:{}),games:0,wins:0,draws:0,roundWins:0,shots:0,hits:0,kills:0}));
 }
 get completed(){return this.results.length;}
 get reports(){return this.partial?[...this.results,this.partial]:this.results;}
 get nextSeed(){return (this.config.seed+this.completed)>>>0;}
 get nextSpawnOffset(){return ((this.config.spawnOffset??0)+this.completed)%this.config.seats.length;}
 get done(){return this.stopped||this.completed>=this.total;}
 captureRound(arena,failedSeats=[],controllers){
  if(this.done||arena.status==='running'||this.rounds.at(-1)?.round===arena.round)return;
  const summary=roundSummary(arena);
  if(controllers)summary.times=controllers.map(c=>c?timing(c.samples.splice(0)):null);
  if(failedSeats.length)summary.failedSeats=[...failedSeats];
  this.rounds.push(summary);
  this.standings.forEach((s,i)=>{
   if(won(arena.competition,i,summary.winner))s.roundWins++;
   for(const key of ['shots','hits','kills'])s[key]+=summary[key][i];
  });
  if(arena.status==='roundOver'){
   this.partial=this.snapshot(arena,true);
   return this.partial;
  }
 }
 snapshot(arena,partial=false){
  const id=this.partial?.id??globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
  return {id,...(arena.competition?{competition:structuredClone(arena.competition)}:{}),
   ...(arena.competition&&arena.settlementVersion>1?{settlementVersion:arena.settlementVersion}:{}),...(partial?{partial:true}:{}),map:arena.map.name,mapKey:this.config.mapKey,seed:arena.seed,
   spawnOffset:arena.spawnOffset,roundTime:arena.rules.roundTime,roundsToWin:arena.rules.roundsToWin,
   rounds:this.rounds.slice(),ticks:arena.tick,winner:partial?null:arena.winner,score:[...arena.score],
   seats:this.config.seats.map(({key,name,revision})=>({key,name,...(revision?{revision}:{})}))};
 }
 finishMatch(arena){
  if(arena.status!=='matchOver'||this.done)throw new Error('对局尚未结束或系列赛结束');
  this.captureRound(arena);
  const result=this.snapshot(arena);
  this.standings.forEach((s,i)=>{s.games++;if(won(arena.competition,i,arena.winner))s.wins++;if(arena.winner===null)s.draws++;});
  this.results.push(result);this.rounds=[];this.partial=null;return result;
 }
 stop(){this.stopped=true;this.rounds=[];}
}
