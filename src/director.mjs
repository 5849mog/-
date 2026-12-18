import {lineClear,RULES} from './engine.mjs';
// Observer only. All positions are world coordinates, all clip times are
// absolute simulation ticks. No camera state lives in the engine or its RNG.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const side=t=>t.team??t.id;
const alive=t=>t?.hp>0&&!t.waiting&&!t.respawn;
export const automatic=mode=>mode==='director'||mode==='split';

export function viewport(map,x,y,width,aspect=map.width/map.height){
 const w=Math.min(map.width,map.height*aspect,width),h=w/aspect;
 return {x:clamp(x-w/2,0,map.width-w),y:clamp(y-h/2,0,map.height-h),w,h};
}

// Bucket local interactions instead of scanning every pair of tanks and shots.
function hotspots(a,hint){
 const live=a.tanks.filter(alive),cells=new Map(),heat=new Map(),o=a.game;
 const key=(x,y)=>x+':'+y;
 function add(t,score){heat.set(t,(heat.get(t)||0)+score);}
 function nearby(p,fn){
  const x=Math.floor(p.x/240),y=Math.floor(p.y/240);
  for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++){
   const cell=cells.get(key(i,j));
   if(cell)for(const t of cell)fn(t);
  }
 }
 const urgent=new Set();
 for(const t of live){
  const k=key(Math.floor(t.x/240),Math.floor(t.y/240));
  if(!cells.has(k))cells.set(k,[]);
  cells.get(k).push(t);
  add(t,(t.hp===1?10:0)+(t.cooldown>0?6:0));
  if(t.cargo)add(t,18+5*t.cargo);
  if(o?.crown&&o.crown.holder==null&&distance(t,o.crown)<100)add(t,35);
  if(o?.crown?.holder===t.id)add(t,62);
  if(o?.ring&&distance(t,o.ring)>o.ring.radius-45)add(t,25);
  for(const z of o?.zones??[])if(distance(z,t)<z.radius+50)add(t,z.contested?58:z.progress?38:12);
  for(const d of o?.dangers??[])if(distance(t,d)<d.radius+20){
   add(t,35);
   if(t.hp===1&&d.at-a.roundTick<=18)urgent.add(t.id);
  }
 }
 for(let i=a.impacts.length-1;i>=0;i--){
  const [tick,from,to,bounces]=a.impacts[i],age=a.roundTick-tick;
  if(age>60)break;
  for(const id of [from,to])add(a.tanks[id],(45+5*bounces)*(1-age/60));
 }
 for(const b of a.bullets)nearby(b,t=>{
  if(t.shield||(t.id===b.owner?!b.bounces:side(t)===side(a.tanks[b.owner])))return;
  const dx=t.x-b.x,dy=t.y-b.y,vx=b.vx-t.vx,vy=b.vy-t.vy;
  const time=(dx*vx+dy*vy)/(vx*vx+vy*vy);
  if(time>=0&&time<.38&&time<b.life&&Math.hypot(dx-time*vx,dy-time*vy)<25&&
     lineClear(a.map,b.x,b.y,b.x+b.vx*time,b.y+b.vy*time,RULES.bulletRadius)){
   add(t,28);
   if(t.hp===1&&time<.3)urgent.add(t.id);
  }
 });
 const shots=live.map(t=>{
  let other=null,gap=Infinity,score=heat.get(t);
  nearby(t,u=>{
   if(side(t)===side(u))return;
   const d=distance(t,u);
   if(d<240)score+=32-d/8;
   if(d<gap){other=u;gap=d;}
  });
  if(urgent.has(t.id))score+=65;
  if(t.id===hint)score+=240;
  return {id:t.id,score,partner:gap<245?other.id:null};
 });
 if(live.length===2&&side(live[0])!==side(live[1])){
  // Keep both finalists in frame even when they disengage.
  shots[0].partner=live[1].id;shots[1].partner=live[0].id;
 }
 return {shots,urgent};
}

function choose(shots,prior,now,quiet){
 const best=shots.reduce((p,s)=>!p||s.score>p.score?s:p,null);
 if(!best)return null;
 const current=shots.find(s=>s.id===prior?.id);
 if(current&&(now-prior.since<(quiet?4200:2300)||best.score<current.score*1.3+18)){
  return {...current,since:prior.since};
 }
 return {...best,since:now};
}
function frameSubject(a,shot,split,aspect){
 const t=a.tanks[shot.id],u=a.tanks[shot.partner];
 const partner=alive(u)&&(!split||distance(t,u)<205)?u:t;
 const w=Math.max(split?305:530,(split?250:335)*aspect,
  Math.abs(t.x-partner.x)+226,(Math.abs(t.y-partner.y)+190)*aspect);
 return viewport(a.map,(t.x+partner.x)/2,(t.y+partner.y)/2,w,aspect);
}
function glide(prev,next,dt){
 if(!prev)return next;
 const amount=1-Math.exp(-dt/190);
 const result={};
 for(const k of ['x','y','w','h'])result[k]=prev[k]+(next[k]-prev[k])*amount;
 return result;
}

export class Director{
 reset(){
  this.round=this.map=null;this.views=null;this.picks=[];this.mergedAt=-Infinity;this.opening=true;
  this.scan=-Infinity;this.slowUntil=this.cooldown=-Infinity;
 }
 constructor(){this.reset();}
 update(a,now,mode,{quiet=false,hint=null}={}){
  if(this.round!==a.round||this.map!==a.map||this.mode!==mode||a.tick<this.tick||a.tick-this.tick>60){
   this.reset();this.mode=mode;this.round=a.round;this.map=a.map;this.last=now;
  }
  const dt=clamp(now-this.last,0,100);
  this.last=now;this.tick=a.tick;
  if(now-this.scan>=110||this.picks.some(s=>!alive(a.tanks[s.id]))||this.hint!==hint){
   this.scan=now;this.hint=hint;
   const {shots,urgent}=hotspots(a,hint);
   let first=choose(shots,this.picks[0],now,quiet);
   if(first&&this.picks[1]?.id===first.id&&alive(a.tanks[this.picks[0].id])){
    first={...shots.find(s=>s.id===this.picks[0].id),since:this.picks[0].since};
   }
   const prev=this.picks[1];
   this.picks=first?[first]:[];
   if(first&&mode==='split'&&now-this.mergedAt>1500){
    const far=shots.filter(s=>distance(a.tanks[first.id],a.tanks[s.id])>(s.id===prev?.id?260:410));
    // Preserve left/right identity if both subjects are still the best pair.
    const second=choose(far,prev,now,quiet);
    if(second)this.picks.push(second);
    else if(prev)this.mergedAt=now;
   }
   if(!quiet&&now>=this.cooldown&&this.picks.some(s=>urgent.has(s.id)||urgent.has(s.partner))){
    this.slowUntil=now+900;this.cooldown=now+5500;
   }
  }
  if(!this.picks.length)return this.views=null;
  const split=this.picks.length===2;
  const ratio=a.map.width/a.map.height;
  const aspect=split?(ratio>=1 ? ratio/2 : ratio*2):ratio;
  const previous=this.views?.length===this.picks.length?this.views:null;
  // Establish the arena during quiet openings instead of zooming into an
  // arbitrary spawn. A duel always gets its own two-subject composition.
  if(this.opening&&!split&&this.picks[0].partner===null&&this.picks[0].score<10&&
     !a.game?.wave&&a.roundTick<120&&a.tanks.length>2){
   return this.views=[viewport(a.map,a.map.width/2,a.map.height/2,a.map.width)];
  }
  this.opening=false;
  this.views=this.picks.map((s,i)=>glide(quiet?null:previous?.[i],frameSubject(a,s,split,aspect),dt));
  return this.views;
 }
 slowing(now){return now<this.slowUntil;}
}

// Pick at most eight distinct beats. A close cluster shares one pre-roll,
// never crosses a round boundary and is shown in chronological order.
export function highlightReel(match){
 const candidates=[];
 let offset=0;
 for(const r of match.rounds){
  const start=offset?offset+1:0,end=offset+r.ticks;
  function add(at,score,label,seat=null){
   const tick=offset+at;
   candidates.push({score,tick,start:Math.max(start,tick-180),end:Math.min(end,tick+60),label,seat});
  }
  const hp=r.hp.map(()=>RULES.health);
  let comeback=false;
  for(const [at,from,to,bounces] of r.impacts){
   const out=!r.game&&--hp[to]===0;
   if(!r.game&&r.winner!=null&&to===r.winner&&hp.some(n=>n>hp[to]))comeback=true;
   add(at,(out?80:20)+Math.min(20,bounces*5),
    (to+1)+' 号'+(out?'出局':bounces?'被反弹命中':'被命中'),to);
  }
  for(const [at,label] of r.game?.events??[]){
   if(!/出局|易主|拾冠|掉落|交付|接棒|加时|波|圈/.test(label))continue;
   const id=Number(label.match(/(\d+) 号/)?.[1])-1;
   add(at,/出局|加时/.test(label)?84:/波|圈/.test(label)?32:62,label,
    Number.isInteger(id)&&id>=0&&id<r.hp.length?id:null);
  }
  const final=end===match.ticks;
  add(r.ticks,(final?110:55)+(comeback?30:0),comeback?'逆转获胜':final?'终局':'第 '+r.round+' 局结算',match.competition?.teams?null:r.winner);
  offset=end;
 }
 const result=[];
 for(const {score,...clip} of candidates.sort((a,b)=>b.score-a.score||a.tick-b.tick)){
  if(!result.some(c=>c.start<=clip.end&&clip.start<=c.end))result.push(clip);
  if(result.length===8)break;
 }
 return result.sort((a,b)=>a.tick-b.tick);
}

// Keep already saved edits playable if the ranking heuristics change later.
export function validReel(match,clips){
 if(!Array.isArray(clips)||!clips.length||clips.length>8)return false;
 let prev=-1,offset=0,i=0;
 for(const c of clips){
  if(!c||![c.start,c.tick,c.end].every(Number.isInteger)||c.start<=prev||
    c.start>c.tick||c.tick>c.end||c.end>match.ticks||c.end-c.start>240||
    typeof c.label!=='string'||c.label.length>100||
    !(c.seat===null||Number.isInteger(c.seat)&&c.seat>=0&&c.seat<match.seats.length))return false;
  while(offset+match.rounds[i].ticks<c.start)offset+=match.rounds[i++].ticks;
  if(c.end>offset+match.rounds[i].ticks)return false;
  prev=c.end;
 }
 return true;
}
