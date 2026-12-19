import {side,statsByMode,matchFinished,OVERTIME_SECONDS,DEFAULT_ROUND_TIME,roundLimit,resourceSupply} from './modes.mjs';
import {reachableSites,travelClear} from './navigation.mjs';
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const pos=({x,y})=>({x,y});
const best=(items,score)=>{
 let result,high=-Infinity;
 for(const p of items){const value=score(p);if(value>high){result=p;high=value;}}
 return result;
};
const pick=(o,pool)=>{
 let s=o.seed||1;s^=s<<13;s^=s>>>17;s^=s<<5;o.seed=s>>>0;
 return pool[Math.floor(o.seed/4294967296*pool.length)];
};
function mark(a,text){
 const log=a.game.log;
 if(log.length<512)log.push([a.roundTick,text]);
 a.events.push({type:'objective',text});
}
function sites(a,count){
 const {map,game:o}=a,mid={x:map.width/2,y:map.height/2};
 const spawn=map.spawns.slice(0,Math.min(a.playerCount,32));
 const selected=[];
 for(let i=0;i<count;i++){
  const p=best(o.pool,q=>{
   if(selected.some(v=>dist(v,q)<134))return -Infinity;
   const ds=spawn.map(v=>dist(v,q));
   const spread=Math.max(...ds)-Math.min(...ds);
   return i?Math.min(...selected.map(v=>dist(v,q)),Math.min(...ds)*1.35)-dist(q,mid)*.25:
    -dist(q,mid)-.45*spread;
  });
  if(!p)throw Error('可通行区域不足，请减少据点或更换地图。');
  selected.push(pos(p));
 }
 return selected;
}
export function startGame(a){
 const {competition:c,tanks,map,rules:r}=a,{mode}=c;
 const teams=new Map();
 const o=a.game={seed:map.seed,log:[],messages:[],extra:0,stats:[],groups:[],pool:[],contributors:[]};
 for(const t of tanks){
  t.team=side(c,t.id);t.shield=0;t.respawn=0;t.cargo=0;
  if(!teams.has(t.team))teams.set(t.team,{id:t.team,ids:[],score:0});
  const g=teams.get(t.team);
  if(mode==='relay'&&g.ids.length){t.hp=0;t.waiting=true;}
  g.ids.push(t.id);
  o.stats.push({alive:0,assists:0,entries:+!!t.hp,run:0,...Object.fromEntries(statsByMode[mode].filter(k=>k!=='entries').map(k=>[k,0]))});
  o.contributors.push([]);
 }
 o.groups=[...teams.values()];
 o.byTeam=Object.fromEntries(o.groups.map(g=>[g.id,g]));
 // Sample the connected component once. Keep checkpoints small even on giant maps.
 const all=reachableSites(map,r.tankRadius),stride=Math.max(1,Math.ceil(all.length/640));
 o.pool=all.filter((_,i)=>i%stride===0).map(pos);
 if(mode==='control'||mode==='domination'){
  o.zones=sites(a,c.points??1).map(p=>({...p,radius:62,owner:null,claim:null,progress:0,contested:false,holders:[]}));
 }
 if(mode==='crown')o.crown={...sites(a,1)[0],holder:null,idle:0};
 if(mode==='resource'){
  o.bases=o.groups.map(g=>({...pos(tanks[g.ids[0]]),team:g.id}));
  o.sources=o.pool.filter(p=>o.bases.every(b=>dist(p,b)>85));
  if(!o.sources.length)throw Error('没有可用的资源位置，请调整出生点。');
  o.resources=[];
  o.supply=resourceSupply(tanks.length,c.density);
  for(let i=0;i<o.supply.initial;i++)spawnResource(o);
 }
 if(mode==='zone'){
  const mid={x:map.width/2,y:map.height/2},size=Math.min(map.width,map.height);
  o.rings=[{...mid,radius:Math.hypot(mid.x,mid.y)}];
  for(const fraction of [.51,.34,.22,.12]){
   const prev=o.rings.at(-1),radius=size*fraction;
   const pool=o.pool.filter(p=>dist(p,mid)<size*.24&&dist(p,prev)<=prev.radius-radius);
   const p=pool.length?pick(o,pool):o.rings.length>1?prev:sites(a,1)[0];
   o.rings.push({...pos(p),radius});
  }
  updateRing(a);
 }
 if(mode==='survival'){o.wave=1;o.dangers=[];schedulePulse(a);}
}
function spawnResource(o){
 if(o.resources.length>=o.supply.limit)return;
 for(let i=0;i<12;i++){
  const p=pick(o,o.sources);
  if(o.resources.every(q=>dist(p,q)>50)){
   o.resources.push({...p,value:pick(o,[1,1,2,3])});return;
  }
 }
}
function updateRing(a){
 const o=a.game,u=Math.min(4,a.roundTick/((a.rules.roundTime||DEFAULT_ROUND_TIME)*60)*4.4);
 const i=Math.min(3,Math.floor(u)),p=o.rings[i],next=o.rings[i+1];
 const f=Math.max(0,(u-i-.45)/.55);
 const mix=k=>p[k]+(next[k]-p[k])*f;
 o.ring={x:mix('x'),y:mix('y'),radius:mix('radius'),next,phase:i+1,shrinking:f>0&&u<4};
}
function schedulePulse(a){
 const o=a.game,level=Math.min(12,o.wave-1),live=a.tanks.filter(t=>t.hp);
 const delay=100-level*5;
 o.dangers=[];
 if(!live.length)return;
 const offset=pick(o,live).id;
 for(let i=0;i<Math.min(24,live.length+level+2);i++){
  const p=i<live.length?live[(offset+i)%live.length]:pick(o,o.pool);
  o.dangers.push({...pos(p),radius:66+level*4,at:a.roundTick+delay});
 }
}
function environment(a,limitTicks){
 const o=a.game,k=a.roundTick;
 if(o.ring){
  const phase=o.ring.phase;
  updateRing(a);
  if(phase!==o.ring.phase)mark(a,'第 '+o.ring.phase+' 圈');
 }
 if(o.dangers&&k%600===0&&k<limitTicks){o.wave++;mark(a,'第 '+o.wave+' 波');}
 for(const t of a.tanks){
  if(!t.hp)continue;
  const s=o.stats[t.id];s.alive++;
  if(t.shield)t.shield--;
  let harm=false;
  if(o.ring){
   if(dist(t,o.ring)>o.ring.radius)harm=++s.outside%120===0;
   else s.inside++;
  }
  if(o.dangers){
   s.wave=o.wave;
   harm=o.dangers.some(d=>d.at===k&&dist(t,d)<=d.radius);
  }
  if(harm&&!--t.hp){
   t.vx=t.vy=0;a.events.push({type:'elimination',id:t.id,owner:null});
  }
  if(o.dangers&&t.hp&&(k%600===0||k>=limitTicks))s.waves=o.wave-(k%600===0&&k<limitTicks?1:0);
 }
 if(o.dangers&&o.dangers[0]?.at===k)schedulePulse(a);
}
function enter(a,t){
 const o=a.game,live=a.tanks.filter(v=>v.hp);
 const gap=a.rules.tankRadius*2;
 const value=p=>{
  let nearest=Infinity;
  for(const v of live){
   const d=dist(p,v);
   if(d<gap)return -Infinity;
   if(v.team!==t.team)nearest=Math.min(nearest,d);
  }
  return nearest;
 };
 const p=best(a.map.spawns,value)??best(o.pool,value);
 if(!p)return false;
 Object.assign(t,pos(p),{hp:a.rules.health,vx:0,vy:0,cooldown:0,shield:60,respawn:0,waiting:false});
 o.stats[t.id].entries++;
 a.events.push({type:'entry',id:t.id});
 mark(a,(t.id+1)+' 号'+(a.competition.mode==='relay'?'接棒':'复活'));
 return true;
}
function departures(a){
 const {game:o,competition:c,tanks}=a;
 for(const e of a.events){
  if(e.type==='hit'&&e.owner!==e.id&&!o.contributors[e.id].includes(e.owner))o.contributors[e.id].push(e.owner);
  if(e.type!=='elimination')continue;
  const t=tanks[e.id],s=o.stats[e.id];
  mark(a,(e.id+1)+' 号出局');
  if(e.owner!=null&&e.owner!==e.id){
   const killer=o.stats[e.owner];
   killer.streak=Math.max(killer.streak||0,++killer.run);
   for(const id of o.contributors[e.id])if(id!==e.owner)o.stats[id].assists=(o.stats[id].assists||0)+1;
   if(c.mode==='respawn'){killer.points++;o.byTeam[tanks[e.owner].team].score++;}
  }
  o.contributors[e.id]=[];s.run=0;s.deaths=(s.deaths||0)+1;
  if(c.delay)t.respawn=a.roundTick+c.delay*60;
  if(o.crown?.holder===t.id){
   Object.assign(o.crown,pos(t),{holder:null,idle:0});s.current=0;mark(a,'王冠掉落');
  }
  if(t.cargo){
   s.lost+=t.cargo;
   if(o.resources.length>=64)o.resources.shift();
   o.resources.push({...pos(t),value:t.cargo});t.cargo=0;
  }
 }
 if(c.mode==='relay'){
  for(const g of o.groups){
   if(g.ids.some(i=>tanks[i].hp))continue;
   const id=g.ids.find(i=>tanks[i].waiting);
   if(id!=null){enter(a,tanks[id]);}
  }
 }else if(c.delay){
  for(const t of tanks)if(t.respawn&&a.roundTick>=t.respawn)enter(a,t);
 }
}
function capture(a,z,i,live){
 const o=a.game,inside=live.filter(t=>dist(t,z)<=z.radius&&travelClear(a.map,t,z,0));
 const team=inside[0]?.team;
 z.contested=inside.some(t=>t.team!==team);
 if(z.contested)return;
 if(team!=null&&team!==z.owner){
  if(z.claim!==team){z.claim=team;z.progress=0;}
  for(const t of inside)o.stats[t.id].support+=1/inside.length;
  if(++z.progress<120)return;
  z.owner=team;z.holders=inside.map(t=>t.id);
  for(const t of inside)o.stats[t.id].captures++;
  mark(a,String.fromCharCode(65+i)+' 点易主 · '+(inside[0].id+1)+' 号');
 }
 z.claim=null;z.progress=0;
 if(z.owner==null)return;
 o.byTeam[z.owner].score++;
 for(const id of z.holders){
  const s=o.stats[id];s.control++;s.points+=1/z.holders.length;
 }
}
// Compare simultaneous contacts by distance. Exact ties use the round PRNG.
function contact(a,p,live,capacity){
 let nearest=29,ids=[];
 for(const t of live){
  if(t.cargo>=capacity)continue;
  const d=dist(t,p);
  if(d>nearest||!travelClear(a.map,t,p,0))continue;
  if(d<nearest){nearest=d;ids=[];}
  ids.push(t);
 }
 return ids.length>1?pick(a.game,ids):ids[0];
}
function collect(a,live){
 const {game:o,competition:c}=a;
 if(o.crown){
  const p=o.crown;
  if(p.holder==null){
   const t=contact(a,p,live,Infinity);
   if(t){p.holder=t.id;o.stats[t.id].pickups++;mark(a,(t.id+1)+' 号拾冠');}
   else if(++p.idle>=720){const free=o.pool.filter(q=>live.every(t=>dist(q,t)>80));
    Object.assign(p,pos(pick(o,free.length?free:o.pool)),{idle:0});mark(a,'王冠重置');}
  }
  if(p.holder!=null){
   const t=a.tanks[p.holder],s=o.stats[t.id];
   p.x=t.x;p.y=t.y;s.held++;s.points++;s.current=(s.current||0)+1;
   s.longest=Math.max(s.longest,s.current);o.byTeam[t.team].score++;
  }
 }
 if(o.resources){
  if(a.roundTick%o.supply.interval===0){
   const before=o.resources.length;
   spawnResource(o);
   if(o.resources.length>before)mark(a,'资源刷新');
  }
  o.resources=o.resources.filter(p=>{
   const t=contact(a,p,live,c.capacity);
   if(!t)return true;
   const n=Math.min(c.capacity-t.cargo,p.value);t.cargo+=n;p.value-=n;
   o.stats[t.id].collected+=n;return p.value>0;
  });
  for(const t of live)if(t.cargo){
   const b=o.bases.find(v=>v.team===t.team);
   if(dist(t,b)>43||!travelClear(a.map,t,b,0))continue;
   o.byTeam[t.team].score+=t.cargo;o.stats[t.id].delivered+=t.cargo;o.stats[t.id].trips++;
   mark(a,(t.id+1)+' 号交付 '+t.cargo);t.cargo=0;
  }
 }
}
const scale=c=>['control','domination','crown'].includes(c.mode)?60:1;
export const points=(c,g)=>g.score/scale(c);
export function objectiveState(a,id){
 const {game:o,competition:c}=a;
 const state={config:{...c},scores:o.groups.map(g=>({team:g.id,score:points(c,g)})),overtime:o.extra,
  messages:o.messages.filter(m=>m.from!==id&&a.tanks[m.from].team===a.tanks[id].team)};
 // No controller, source, future order or random stream is ever part of this view.
 delete state.config.teams;
 for(const key of ['zones','ring','crown','bases','resources','wave','dangers'])if(o[key])state[key]=o[key];
 if(c.mode==='relay')state.lineups=o.groups.map(g=>({team:g.id,active:g.ids.find(i=>a.tanks[i].hp)??null,
  waiting:g.ids.filter(i=>a.tanks[i].waiting).length}));
 return structuredClone(state);
}
function end(a,g){
 const o=a.game,c=a.competition;
 a.roundWinner=g?.ids[0]??null;
 if(g)for(const i of g.ids)a.score[i]++;
 const high=o.groups.reduce((v,x)=>Math.max(v,a.score[x.ids[0]]),0);
 const done=matchFinished(c.mode,a.settlementVersion,high,a.round,a.rules);
 a.status=done?'matchOver':'roundOver';
 const leaders=o.groups.filter(x=>a.score[x.ids[0]]===high);
 a.winner=done&&high&&leaders.length===1?leaders[0].ids[0]:null;
 a.events.push({type:a.status,winner:done?a.winner:a.roundWinner,roundWinner:a.roundWinner,score:[...a.score]});
}
export function advanceGame(a){
 const {game:o,competition:c,tanks,roundTick:k}=a;
 // Count the last active tick for a seat eliminated by the physics step.
 for(const e of a.events)if(e.type==='elimination'){
  const s=o.stats[e.id];s.alive++;
  if(o.ring)s[dist(tanks[e.id],o.ring)>o.ring.radius?'outside':'inside']++;
 }
 const limitTicks=roundLimit(a.rules.roundTime)*60;
 environment(a,limitTicks);departures(a);
 const live=tanks.filter(t=>t.hp);
 if(o.zones)o.zones.forEach((z,i)=>capture(a,z,i,live));
 if(o.crown||o.resources)collect(a,live);
 const timeout=k>=limitTicks-1e-6;
 if(c.mode==='survival'){
  if(!live.length||timeout)end(a,live.length?o.groups[0]:null);
  return;
 }
 if(!c.target){
  for(const g of o.groups)g.score=g.ids.reduce((v,i)=>v+(tanks[i].waiting?a.rules.health:tanks[i].hp),0);
  if(!timeout&&o.groups.filter(g=>g.score>0).length>1)return;
 }
 // Rank sides, not seats. Internal scores are integer ticks for timed goals.
 let high=-1,second=-1,leader=null;
 for(const group of o.groups){
  if(group.score>high){second=high;high=group.score;leader=group;}
  else if(group.score>second)second=group.score;
 }
 if(c.target){
  const unit=scale(c);
  if(!timeout&&high<c.target*unit)return;
  if(a.settlementVersion===1){
   // Old replays need the original event text, deadline and sudden death.
   if(high===second&&k<(a.rules.roundTime+10)*60){
    if(!o.extra){o.extra=10;mark(a,'加时 · 领先即胜');}
    return;
   }
  }else if(o.overtimeEnd!=null){
   // Apply this frame's scores before settling the last tick. The deadline
   // never moves, even when the lead changes or a second tie occurs.
   if(k<o.overtimeEnd&&high-second<unit)return;
  }else if(high===second){
   o.extra=OVERTIME_SECONDS;
   o.overtimeEnd=k+OVERTIME_SECONDS*60;
   mark(a,'加时 · 领先 1 分即胜');
   return;
  }
 }
 end(a,high>0&&high>second?leader:null);
}
export function gameSummary(a){
 const {competition:c,game:o,tanks}=a;
 const timed=new Set(['alive','control','support','held','longest','outside','inside']);
 const stats=o.stats.map((s,i)=>{
  const row={};
  for(const k of new Set(['alive','assists',...statsByMode[c.mode]])){
   let v=s[k]/(timed.has(k)?60:k==='points'?scale(c):1);
   if(k==='remaining')v=o.byTeam[tanks[i].team].ids.filter(j=>tanks[j].waiting||tanks[j].hp).length;
   if(k==='place')v=1+tanks.filter(t=>t.hp>tanks[i].hp||t.hp===tanks[i].hp&&o.stats[t.id].alive>s.alive).length;
   row[k]=Math.round(v*1000)/1000;
  }
  return row;
 });
 return {mode:c.mode,stats,sides:tanks.map(t=>t.team),scores:tanks.map(t=>points(c,o.byTeam[t.team])),events:o.log.map(e=>e.slice())};
}
