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
   wins:rounds.filter(r=>r.winner===i).length,hp:rounds.length===1?rounds[0].hp[i]:null};
  if(detailed)Object.assign(row,{distance:sum('distance'),received:0,self:0,bank:0,
   failed:rounds.some(r=>r.failedSeats?.includes(i)),assists:0,first:null,alive:0,against:rounds[0].shots.length>64?Object.create(null):rounds[0].shots.map(()=>0)});
  return row;
 });
 if(!detailed)return rows;
 for(const r of rounds){
  const lastHit=rows.map(()=>0),lastOwner=[],contributors=rows.map(()=>new Set());
  for(const [tick,from,to,bounces] of r.impacts){
   lastHit[to]=tick;lastOwner[to]=from;
   rows[to].received++;
   if(from===to){rows[to].self++;continue;}
   rows[from].against[to]=(rows[from].against[to]??0)+1;contributors[to].add(from);
   if(bounces>0)rows[from].bank++;
   if(rounds.length===1&&rows[from].first===null)rows[from].first=tick*DT;
  }
  rows.forEach((row,i)=>{
   row.alive+=r.hp[i]>0?r.ticks:lastHit[i];
   // At most one assist per eliminated rival. Self-eliminations award none.
   if(r.hp[i]===0&&lastOwner[i]!==i){
    for(const from of contributors[i])if(from!==lastOwner[i])rows[from].assists++;
   }
  });
 }
 for(const row of rows){
  row.net=row.hits-row.received;
  row.survival=ticks?100*row.alive/ticks:null;
  row.alive*=DT;
 }
 return rows;
}
export const decimal=value=>value==null?'—':String(Number(value.toFixed(1)));
export const percent=value=>value==null?'—':decimal(value)+'%';
export const seconds=value=>value==null?'—':(value>0&&value<.05?'<0.1':decimal(value))+' 秒';

export function roundCsvRows(match){
 const header=['地图','本局种子','局次','局时(秒)','席位','选手','本局胜者','剩余HP','射击','命中','命中率','淘汰','反弹命中','承伤','自伤','净伤害','存活(秒)','存活占比','首次命中(秒)','移动距离','助攻','算法异常'];
 const fixed=v=>v==null?'':Number(v.toFixed(3));
 const rate=v=>v==null?'':percent(v);
 return [header,...match.rounds.flatMap(r=>performanceRows([r]).map((p,i)=>[
  match.map,r.seed,r.round,fixed(r.ticks*DT),i+1,match.seats[i].name,r.winner===null?'平局':r.winner===i?'是':'否',
  p.hp,p.shots,p.hits,rate(p.accuracy),p.kills,p.bank,p.received,p.self,p.net,fixed(p.alive),rate(p.survival),fixed(p.first),fixed(p.distance),p.assists,p.failed==null?'':p.failed?'是':'否'
 ]))];
}
