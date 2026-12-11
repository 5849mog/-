/** Collect complete rounds and aggregate repeated AI matches without DOM. */
export function roundSummary(arena){
 return {round:arena.round,seed:arena.map.seed,winner:arena.roundWinner,ticks:arena.roundTick,hp:arena.tanks.map(t=>t.hp),shots:arena.tanks.map(t=>t.shots),hits:arena.tanks.map(t=>t.hits),kills:arena.tanks.map(t=>t.kills)};
}
export class MatchSeries{
 constructor(config,total=1){
  if(!Number.isInteger(total)||total<1||total>50)throw new RangeError('比赛数量应为 1–50');
  this.config=structuredClone(config);this.total=total;this.results=[];this.rounds=[];this.stopped=false;
  this.standings=config.seats.map((s,i)=>({seat:i,key:s.key,name:s.name,games:0,wins:0,draws:0,roundWins:0,shots:0,hits:0,kills:0}));
 }
 get completed(){return this.results.length;}
 get nextSeed(){return (this.config.seed+this.completed)>>>0;}
 get done(){return this.stopped||this.completed>=this.total;}
 captureRound(arena){if(arena.status==='running')return;if(this.rounds.at(-1)?.round===arena.round)return;this.rounds.push(roundSummary(arena));}
 finishMatch(arena){
  if(arena.status!=='matchOver'||this.done)throw new Error('对局尚未结束或系列赛结束');
  this.captureRound(arena);
  const result={map:arena.map.name,mapKey:this.config.mapKey,seed:arena.seed,spawnOffset:arena.spawnOffset,roundTime:arena.rules.roundTime,roundsToWin:arena.rules.roundsToWin,rounds:this.rounds.map(r=>structuredClone(r)),ticks:arena.tick,winner:arena.winner,score:[...arena.score],seats:this.config.seats.map(({key,name})=>({key,name}))};
  this.standings.forEach((s,i)=>{s.games++;if(arena.winner===i)s.wins++;if(arena.winner===null)s.draws++;s.roundWins+=arena.score[i];for(const r of this.rounds){s.shots+=r.shots[i];s.hits+=r.hits[i];s.kills+=r.kills[i];}});
  this.results.push(result);this.rounds=[];return result;
 }
 stop(){this.stopped=true;this.rounds=[];}
}
