// Sparse hundredths-of-a-millisecond bins allow pooled percentiles across rounds.
export function timing(samples){
 if(!samples.length)return null;
 const bins=new Map();
 for(const t of samples){
  const value=Math.round(t*100);
  bins.set(value,(bins.get(value)||0)+1);
 }
 return [...bins].sort((a,b)=>a[0]-b[0]).flat();
}
export function combineTimes(histograms){
 const bins=new Map();let count=0,sum=0;
 for(const h of histograms){
  if(!h)continue;
  for(let i=0;i<h.length;i+=2){
   const t=h[i],n=h[i+1];
   bins.set(t,(bins.get(t)||0)+n);count+=n;sum+=n*t;
  }
 }
 if(!count)return {average:null,p95:null,decisions:0};
 let left=Math.ceil(count*.95);
 for(const [value,n] of [...bins].sort((a,b)=>a[0]-b[0])){
  left-=n;
  if(left<=0)return {average:sum/count/100,p95:value/100,decisions:count};
 }
}

// Resolve simultaneous damage before checking deficits. All tied seats share
// the midpoint of their occupied places, independent of seat order.
export function placements(r){
 const n=r.hp.length,alive=Array(n).fill(3),out=Array(n).fill(0),behind=Array(n).fill(false);
 const counts=[0,0,0,n],assists=Array(n).fill(0),contributors=[];
 for(let i=0;i<r.impacts.length;){
  const tick=r.impacts[i][0],changed=[];
  while(i<r.impacts.length&&r.impacts[i][0]===tick){
   const [,from,target]=r.impacts[i++];
   if(from!==target)(contributors[target]??=new Set()).add(from);
   counts[alive[target]]--;counts[--alive[target]]++;
   if(!alive[target]){
    out[target]=tick;
    if(from!==target)for(const id of contributors[target])if(id!==from)assists[id]++;
   }
   changed.push(target);
  }
  const high=counts.findLastIndex(v=>v>0);
  for(const j of changed)if(alive[j]>0&&alive[j]<high)behind[j]=true;
 }
 const order=r.hp.map((_,i)=>i).sort((a,b)=>r.hp[b]-r.hp[a]||out[b]-out[a]);
 const ranks=Array(n);
 for(let i=0;i<n;){
  let j=i+1;
  while(j<n&&r.hp[order[i]]===r.hp[order[j]]&&out[order[i]]===out[order[j]])j++;
  const rank=(i+1+j)/2;
  while(i<j)ranks[order[i++]]=rank;
 }
 return ranks.map((rank,i)=>({rank,assists:assists[i],top:rank<=Math.ceil(n/4),behind:behind[i],comeback:behind[i]&&r.winner===i}));
}
export function advancedRows(rounds,rows){
 const results=rounds.map(placements),timed=rounds.every(r=>r.times);
 rows.forEach((p,i)=>{
  p.rank=0;p.top=0;p.behind=0;p.turns=0;
  for(const result of results){
   const x=result[i];
   p.assists+=x.assists;p.rank+=x.rank;p.top+=Number(x.top);p.behind+=Number(x.behind);p.turns+=Number(x.comeback);
  }
  p.rank/=rounds.length;p.top=100*p.top/rounds.length;
  p.comeback=p.behind?100*p.turns/p.behind:null;
  if(timed){
   p.histograms=rounds.map(r=>r.times[i]);Object.assign(p,combineTimes(p.histograms));
  }
 });
 return results;
}
export const ms=v=>v==null?'—':v.toFixed(2)+' ms';
export const identity=s=>JSON.stringify([s.key,s.revision??1]);
