import {won,labels,statsByMode,modeName} from './modes.mjs';
import {scoreRounds,scoreFrom,criteria,criteriaFor} from './rating.mjs';
import {advancedRows,combineTimes,identity} from './analysis.mjs';
import {DT} from './engine.mjs';

// Only sort seat indices. Stats, colors, opponent lookups and exports use original IDs.
export function orderedSeats(values,order='desc'){
 const seats=values.map((_,i)=>i);
 if(order==='seat')return seats;
 const direction=order==='asc'?1:-1;
 return seats.sort((a,b)=>{
  const x=values[a],y=values[b];
  if(x==null||y==null)return Number(x==null)-Number(y==null)||a-b;
  return direction*(x-y)||a-b;
 });
}

// Totals are computed from raw counts and simulation ticks, never averages of percentages.
export function performanceRows(rounds){
 if(!rounds.length)return [];
 const detailed=rounds.every(r=>r.impacts&&r.distance);
 const ticks=rounds.reduce((sum,r)=>sum+r.ticks,0);
 const rows=rounds[0].shots.map((_,i)=>{
  const sum=key=>rounds.reduce((total,r)=>total+r[key][i],0);
  const shots=sum('shots'),hits=sum('hits');
  const row={shots,hits,kills:sum('kills'),accuracy:shots?100*hits/shots:null,
   wins:rounds.filter(r=>r.game?won({teams:r.game.sides},i,r.winner):r.winner===i).length,hp:rounds.length===1?rounds[0].hp[i]:null};
  if(detailed)Object.assign(row,{distance:sum('distance'),received:0,self:0,bank:0,
   failed:rounds.some(r=>r.failedSeats?.includes(i)),assists:0,first:null,alive:0,against:rounds[0].shots.length>64?Object.create(null):rounds[0].shots.map(()=>0)});
  return row;
 });
 if(!detailed&&!rounds.some(r=>r.impacts&&r.distance))return rows;
 if(rounds[0].game){
  const fields=statsByMode[rounds[0].game.mode];
  const scores=scoreRounds(rounds);
  rows.forEach((row,i)=>{
   row.assists=rounds.reduce((n,r)=>n+r.game.stats[i].assists,0);
   // Reserve points for the five rating components, not objective currency.
   Object.assign(row,scores[i],{ratingMode:rounds[0].game.mode});
   row.fields=fields.map(k=>k==='points'?'objectivePoints':k);
   for(const k of fields){
    const vs=rounds.map(r=>r.game.stats[i][k]);
    row[k==='points'?'objectivePoints':k]=['longest','streak','wave','waves'].includes(k)?Math.max(...vs):
     vs.reduce((x,y)=>x+y,0)/(['place','remaining'].includes(k)?vs.length:1);
   }
   if(rounds.every(r=>r.times))Object.assign(row,combineTimes(rounds.map(r=>r.times[i])));
  });
 }else{
  const scores=scoreRounds(rounds,detailed?advancedRows(rounds,rows):undefined);
  rows.forEach((p,i)=>Object.assign(p,scores[i]));
 }
 if(!detailed)return rows;
 for(const r of rounds){
  const lastHit=rows.map(()=>0);
  for(const [tick,from,to,bounces] of r.impacts){
   lastHit[to]=tick;
   rows[to].received++;
   if(from===to){rows[to].self++;continue;}
   rows[from].against[to]=(rows[from].against[to]??0)+1;
   if(bounces>0)rows[from].bank++;
   if(rounds.length===1&&rows[from].first===null)rows[from].first=tick*DT;
  }
  rows.forEach((row,i)=>{
   if(r.game){
    if(!row.fields.includes('alive'))row.alive+=r.game.stats[i].alive;
   }else row.alive+=r.hp[i]>0?r.ticks:lastHit[i];
  });
 }
 for(const row of rows){
  row.net=row.hits-row.received;
  if(!row.fields)row.alive*=DT;
  row.survival=ticks?100*row.alive/(ticks*DT):null;
 }
 return rows;
}
export const decimal=value=>value==null?'—':String(Number(value.toFixed(1)));
export const percent=value=>value==null?'—':decimal(value)+'%';
export const seconds=value=>value==null?'—':(value>0&&value<.05?'<0.1':decimal(value))+' 秒';

export function roundCsvRows(match){
 const header=['地图','本局种子','局次','局时(秒)','席位','选手','本局胜者','剩余HP','射击','命中','命中率','淘汰','反弹命中','承伤','自伤','净伤害','存活(秒)','存活占比','首次命中(秒)','移动距离','助攻','算法异常','排名','前25%','曾落后','逆转获胜','平均决策ms','P95决策ms','综合指数',...criteriaFor(match.competition?.mode).map(([name])=>name+'得分')];
 const fixed=v=>v==null?'':Number(v.toFixed(3));
 const rate=v=>v==null?'':percent(v);
 const fields=match.competition?statsByMode[match.competition.mode]:[];
 if(fields.length)header.push('模式','阵营','阵营成绩',...fields.map(k=>labels[k]));
 return [header,...match.rounds.flatMap(r=>performanceRows([r]).map((p,i)=>[
  match.map,r.seed,r.round,fixed(r.ticks*DT),i+1,match.seats[i].name+(match.seats[i].revision?' v'+match.seats[i].revision:''),r.winner===null?'平局':won(match.competition,i,r.winner)?'是':'否',
  p.hp,p.shots,p.hits,rate(p.accuracy),p.kills,p.bank,p.received,p.self,p.net,fixed(p.alive),rate(p.survival),fixed(p.first),fixed(p.distance),p.assists,p.failed==null?'':p.failed?'是':'否',fixed(p.rank),p.top==null?'':rate(p.top),p.behind??'',p.turns??'',fixed(p.average),fixed(p.p95),fixed(p.index),...criteria.map((_,j)=>fixed(p.points?.[j])),...(r.game?[modeName(match.competition),r.game.sides[i]+1,r.game.scores[i],...p.fields.map(k=>p[k])]:[])
 ]))];
}

// Each seat in each round counts once, even when the same algorithm fills
// many seats. Percentages use their own denominators instead of averaging rates.
export function algorithmRows(seats,rows,roundCount){
 const groups=new Map();
 seats.forEach(({key,name,revision},i)=>{
  const id=key?identity(seats[i]):i;
  if(!groups.has(id))groups.set(id,{name:name+(revision?' v'+revision:''),members:[]});
  groups.get(id).members.push(i);
 });
 return Array.from(groups.values(),({name,members})=>{
  const sum=k=>members.reduce((n,i)=>n+rows[i][k],0);
  const shots=sum('shots'),hits=sum('hits'),wins=sum('wins'),samples=members.length*roundCount;
  const group={name,members,samples,wins,winRate:100*wins/samples,totalHits:hits,totalShots:shots,
   accuracy:shots?100*hits/shots:null,hits:hits/samples,kills:sum('kills')/samples};
  if(rows[0].rated!=null){
   group.rated=rows[0].rated;
   const totals=criteria.map((_,j)=>members.reduce((n,i)=>n+(rows[i].points?.[j]??0),0));
   Object.assign(group,scoreFrom(totals,group.rated?members.length:0));
  }
  if(rows[0].against){
   for(const k of ['bank','received','self','net','distance','alive','assists'])group[k]=sum(k)/samples;
   group.survival=rows[0].survival==null?null:sum('survival')/members.length;
   group.rank=sum('rank')/members.length;group.top=sum('top')/members.length;
   group.comeback=sum('behind')?100*sum('turns')/sum('behind'):null;
   if(rows[0].histograms)Object.assign(group,combineTimes(members.flatMap(i=>rows[i].histograms)));
   group.failed=members.filter(i=>rows[i].failed).length;
  }
  return group;
 });
}

export function seriesCsvRows(matches){
 const output=[];
 matches.forEach((m,i)=>{
  const [head,...body]=roundCsvRows(m);
  if(!i)output.push(['场次',...head]);
  for(const row of body)output.push([i+1,...row]);
 });
 return output;
}
