import {lineClear,traceShot,normalizeAction} from './engine.mjs';
import {pointFree,travelClear,routeWaypoint} from './navigation.mjs';
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const unit=(x,y)=>{const d=Math.hypot(x,y)||1;return [x/d,y/d];};
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const segmentDist=(x,y,s)=>{const dx=s.x2-s.x1,dy=s.y2-s.y1,t=clamp(((x-s.x1)*dx+(y-s.y1)*dy)/(dx*dx+dy*dy||1),0,1);return Math.hypot(x-s.x1-t*dx,y-s.y1-t*dy);};
const offsets=[0,...Array.from({length:12},(_,i)=>(i+1)*Math.PI/12).flatMap(v=>[v,-v])];
export const RETREAT_RADIUS=620,TARGET_MARGIN=220;
const opponents=s=>(s.opponents||[s.opponent]).filter(t=>t&&t.hp>0);
// A short preview shared by every candidate move, including returning ricochets.
function hazards({self,map,rules:r,bullets}){
 const paths=[],horizon=.38,margin=r.tankRadius+r.bulletRadius+18;
 for(const b of bullets){
  const time=Math.min(horizon,b.life);
  const padding=r.tankSpeed*time+margin;
  if(Math.abs(self.x-b.x)>Math.abs(b.vx)*time+padding||Math.abs(self.y-b.y)>Math.abs(b.vy)*time+padding)continue;
  const speed=Math.hypot(b.vx,b.vy);
  if(!speed||time<=0||dist(self,b)>(speed+r.tankSpeed)*time+margin)continue;
  const segments=traceShot(map,b.x,b.y,Math.atan2(b.vy,b.vx),{
   distance:speed*time,bounces:Math.min(2,r.maxBounces-b.bounces),radius:r.bulletRadius
  });
  let start=0;
  for(const seg of segments){
   const dx=seg.x2-seg.x1,dy=seg.y2-seg.y1,dt=Math.hypot(dx,dy)/speed;
   if(dt>1e-8&&(b.owner!==self.id||b.bounces||seg!==segments[0])&&
      segmentDist(self.x,self.y,seg)<margin+r.tankSpeed*(start+dt)){
    paths.push({x:seg.x1-self.x,y:seg.y1-self.y,vx:dx/dt,vy:dy/dt,start,dt});
   }
   start+=dt;
  }
 }
 return paths;
}
function risk(paths,mx,my,r){
 let cost=0;
 for(const p of paths){
  const x=p.x-mx*p.start,y=p.y-my*p.start,vx=p.vx-mx,vy=p.vy-my;
  const t=clamp(-(x*vx+y*vy)/(vx*vx+vy*vy||1),0,p.dt);
  const clearance=Math.hypot(x+vx*t,y+vy*t)-r.tankRadius-r.bulletRadius;
  if(clearance<18)cost+=(18-clearance)*(clearance<2?10:3)/(1+3*(p.start+t));
 }
 return cost;
}
/**
 * Short, variable-length steering. An exact waypoint vector is considered first;
 * close waypoints scale down speed instead of overshooting a corner by 55 units.
 */
function steer(s,target,opponent,kind,visible){
 const self=s.self,map=s.map,r=s.rules.tankRadius,range=s.rules.tankSpeed*.1;
 // Distant objects cannot affect any local candidate. Cull once per decision.
 const near=(s.allies?[...opponents(s),...s.allies.filter(t=>t.hp)]:opponents(s)).filter(t=>dist(self,t)<=range+Math.max(70,2*r+.1));
 const paths=hazards(s);
 const aggression=kind==='pursuit'?1.35:kind==='bank'?1.25:.9;
 const distance=dist(self,opponent),side=(self.id+s.round)%2?1:-1;
 const duel=distance<330&&visible;
 const [ux,uy]=unit(opponent.x-self.x,opponent.y-self.y);
 const dodge=duel&&opponent.cooldown<=.12;
 const close=kind==='pursuit'?75:kind==='bank'?95:195;
 const rush=duel&&self.cooldown+.12<opponent.cooldown;
 const crowded=duel&&s.aliveCount>2&&s.opponents.some(t=>t.hp>0&&t.id!==opponent.id&&dist(t,self)<190);
 const start=dist(self,target),a0=Math.atan2(target.y-self.y,target.x-self.x);
 const baseSpeed=paths.length?1:Math.min(1,start/range);
 let best=-Infinity,out=[0,0];
 const candidates=[];
 const speeds=paths.length||near.length||start<range*2?[baseSpeed,Math.min(baseSpeed,.6),Math.min(baseSpeed,.3)]:[baseSpeed];
 if(start>1||paths.length)for(const angle of offsets)for(const speed of speeds)candidates.push({x:Math.cos(a0+angle)*speed,y:Math.sin(a0+angle)*speed});
 candidates.push({x:0,y:0});
 for(const move of candidates){
  const next={x:self.x+move.x*range,y:self.y+move.y*range},m=Math.hypot(move.x,move.y);
  if(!travelClear(map,self,next,Math.max(0,r-.025)))continue;
  // Test the engine's axis-separated movement and avoid dead ends that are only legal diagonally.
  const mid={x:next.x,y:self.y};if(!pointFree(map,mid,r-.025))continue;
  if(near.some(t=>dist(next,t)<2*r+.1&&dist(next,t)<dist(self,t)-.1))continue;
  const progress=start-dist(next,target);
  const mx=move.x*s.rules.tankSpeed,my=move.y*s.rules.tankSpeed;
  let score=progress*aggression*2.5-risk(paths,mx,my,s.rules);
  if(paths.length&&!travelClear(map,self,{x:self.x+mx*.2,y:self.y+my*.2},r-.025))score-=18;
  if(duel){
   const lateral=ux*move.y-uy*move.x,forward=move.x*ux+move.y*uy;
   if(rush)score+=forward*(kind==='guard'?16:38);
   if(crowded)score-=forward*42;
   score+=Math.abs(lateral)*(dodge?72:kind==='guard'?24:10)+side*lateral*4;
   if(distance<close&&self.cooldown>.1)score-=Math.max(0,forward)*45;
   if(kind==='bank'&&distance<160&&opponent.cooldown<.15)score-=forward*42;
  }
  // A real route takes priority over waiting, but evasion can still briefly stand still.
  if(start>30)score+=m*2.5;
  if(start>90&&m<.01)score-=5;
  const enemyD=near.reduce((d,t)=>Math.min(d,dist(t,next)),Infinity);if(enemyD<70)score-=(70-enemyD)*.3;
  // Prefer forward motion when scores are tied; slight deterministic left/right bias breaks symmetry.
  score+=m*.03+(Math.sin(s.self.id*2.1+s.round*.37)*move.y)*.015;
  if(score>best+1e-8){best=score;out=[move.x,move.y];}
 }
 return out;
}
function targetFor(s,kind){
 const {self,opponent,map,rules}=s;
 const nearest=opponent?.hp>0?opponent:opponents(s)[0];
 if(!nearest||s.aliveCount===2)return nearest;
 const limit=dist(self,nearest)+TARGET_MARGIN;
 let best=nearest,score=Infinity;
 for(const t of s.opponents||[nearest]){
  if(t.hp<=0)continue;
  const d=dist(self,t);
  if(d>limit||d>score+90)continue;
  const visible=lineClear(map,self.x,self.y,t.x,t.y,rules.bulletRadius);
  const value=d+(visible?0:kind==='bank'?65:145)-(t.hp===1?65:0)-(t.cooldown>.2?18:0);
  if(value<score){best=t;score=value;}
 }
 return best;
}
function retreatTarget(s,opponent){
 const {self,map,rules}=s,r=rules.tankRadius,others=opponents(s).filter(t=>dist(t,self)<RETREAT_RADIUS);
 const [ux,uy]=unit(self.x-opponent.x,self.y-opponent.y),a=Math.atan2(uy,ux);
 let best=null;
 // Retreat or flank only toward a legal point; never request a point outside the arena.
 for(let i=0;i<16;i++){
  const ang=a+i*Math.PI/8,p={x:clamp(self.x+Math.cos(ang)*180,r+2,map.width-r-2),y:clamp(self.y+Math.sin(ang)*180,r+2,map.height-r-2)};
  if(!pointFree(map,p,r+1))continue;
  const separation=others.reduce((d,t)=>Math.min(d,dist(p,t)),Infinity),clear=travelClear(map,self,p,r-.025);
  const edge=Math.min(p.x,p.y,map.width-p.x,map.height-p.y);
  const value=Math.min(separation,270)+Math.min(edge,95)*.55+(clear?55:-25)-Math.abs(Math.atan2(Math.sin(ang-a),Math.cos(ang-a)))*8;
  if(!best||value>best.value)best={...p,value};
 }
 return best||opponent;
}
// Estimate a short continuation of the last visible move. Stop at solid tiles.
function predict(s,t,kind){
 const {rules:r,self,map}=s;
 const horizon=kind==='bank' ? .36 : .48;
 const dt=clamp((dist(self,t)-r.tankRadius-r.bulletRadius-8)/r.bulletSpeed+Math.min(.1,self.cooldown),0,horizon);
 for(let f=dt;f>.025;f*=.5){
  const p={x:t.x+(t.vx||0)*f,y:t.y+(t.vy||0)*f};
  if(travelClear(map,t,p,r.tankRadius-.025))return p;
 }
 return t;
}
function aimBank(s,opponent,kind){
 const {self,map,rules}=s,base=Math.atan2(opponent.y-self.y,opponent.x-self.x),range=rules.bulletSpeed*rules.bulletLife;
 if(lineClear(map,self.x,self.y,opponent.x,opponent.y,rules.bulletRadius))return {aim:base,fire:dist(self,opponent)<=range};
 if(self.cooldown>.1||dist(self,opponent)>range)return {aim:base,fire:false};
 let best=null;
 // Bank also checks exact mirrored positions along the four edges of the arena.
 const r=rules.bulletRadius,dx=opponent.x-self.x,dy=opponent.y-self.y;
 const edges=kind==='bank'&&rules.maxBounces>0?[
  Math.atan2(dy,2*r-opponent.x-self.x),Math.atan2(dy,2*(map.width-r)-opponent.x-self.x),
  Math.atan2(2*r-opponent.y-self.y,dx),Math.atan2(2*(map.height-r)-opponent.y-self.y,dx)
 ]:[];
 for(let i=-edges.length;i<72;i++){
  const aim=i<0?edges[i+edges.length]:base+i*Math.PI/36,ux=Math.cos(aim),uy=Math.sin(aim);
  const muzzle=rules.tankRadius+rules.bulletRadius+8;
  if(!lineClear(map,self.x,self.y,self.x+ux*muzzle,self.y+uy*muzzle,rules.bulletRadius))continue;
  const segs=traceShot(map,self.x+ux*muzzle,self.y+uy*muzzle,aim,{distance:range,bounces:Math.min(3,rules.maxBounces),radius:rules.bulletRadius});
  let path=0;
  for(let k=0;k<segs.length;k++){
    const seg=segs[k];if(k>0&&segmentDist(self.x,self.y,seg)<rules.tankRadius+8)break;
    const miss=segmentDist(opponent.x,opponent.y,seg);
    if(miss<rules.tankRadius+rules.bulletRadius){
     const value=path+Math.hypot(opponent.x-seg.x1,opponent.y-seg.y1)+miss*4+k*30;
     if(!best||value<best.value)best={aim,fire:true,value};
     break;
    }
    path+=Math.hypot(seg.x2-seg.x1,seg.y2-seg.y1);
  }
 }
 return best?{aim:best.aim,fire:true}:{aim:base,fire:false};
}
function destination(s,kind,enemy){
 const {self,objective:o,map}=s;
 if(!o)return null;
 const nearest=(items,cost=p=>dist(self,p))=>items.reduce((v,p)=>!v||cost(p)<cost(v)?p:v,null);
 if(o.dangers){
  const safe=p=>o.dangers.every(d=>dist(p,d)>d.radius+12);
  if(safe(self))return self;
  const choices=[];
  for(let j=0;j<24;j++){
   const a=(j+self.id*3+(kind==='guard'?7:kind==='bank'?4:0))*Math.PI/12;
   const p={x:self.x+Math.cos(a)*145,y:self.y+Math.sin(a)*145};
   if(travelClear(map,self,p,s.rules.tankRadius))choices.push(p);
  }
  return nearest(choices,p=>-Math.min(...o.dangers.map(d=>dist(p,d)-d.radius)))??map.spawns[0];
 }
 if(o.ring){
  const r=o.ring.next;
  if(dist(self,r)>r.radius*.72||dist(self,o.ring)>o.ring.radius*.85)return r;
 }
 if(o.zones){
  const open=o.zones.filter(z=>z.owner!==self.team||z.contested||z.claim!==null);
  if(!open.length)return kind==='guard'?nearest(o.zones):null;
  const order=[self,...s.allies].filter(t=>t.hp).sort((a,b)=>a.id-b.id);
  if(order.length>1&&open.length>1)return open[order.indexOf(self)%open.length];
  if(open.length>1){
   const assigned=o.zones[self.id%o.zones.length];
   if(open.includes(assigned))return assigned;
  }
  return nearest(open);
 }
 if(o.crown){
  if(o.crown.holder===self.id)return enemy?retreatTarget(s,enemy):null;
  if(s.allies.some(t=>t.id===o.crown.holder))return enemy??o.crown;
  return o.crown;
 }
 if(o.resources){
  const base=o.bases.find(b=>b.team===self.team);
  const item=nearest(o.resources,p=>dist(self,p)/(kind==='bank'?Math.sqrt(p.value):1));
  const threshold=kind==='guard'?1:kind==='bank'?o.config.capacity:Math.ceil(o.config.capacity/2);
  if(self.cargo&&(self.cargo>=threshold||!item||s.timeLeft<8||dist(self,base)<dist(self,item)))return base;
  return item;
 }
 return null;
}
function decide(s,kind){
 if(s.challenge){
  const {goal}=s.challenge,{self,rules,map}=s;
  const angle=s.tick/60*(kind==='guard' ? .62:1.1)+self.id*2;
  const target=goal??{x:map.width/2+Math.cos(angle)*240,y:map.height/2+Math.sin(angle)*160};
  const waypoint=routeWaypoint(map,self,target,rules.tankRadius);
  const [moveX,moveY]=steer(s.challenge.ghosts?{...s,opponents:[]}:s,waypoint,self,kind,false);
  return {moveX,moveY};
 }
 let opponent=targetFor(s,kind),goal;
 if(s.objective){
  const holder=s.objective.crown?.holder;
  if(holder!=null)opponent=s.opponents.find(t=>t.hp&&t.id===holder)??opponent;
  goal=destination(s,kind,opponent);
 }
 if(!opponent){
  if(!goal)return {};
  const p=routeWaypoint(s.map,s.self,goal,s.rules.tankRadius);
  const [moveX,moveY]=steer(s,p,s.self,kind,false);
  return {moveX,moveY};
 }
 const {self,map,rules}=s;
 const future=predict(s,opponent,kind);
 const visible=lineClear(map,self.x,self.y,opponent.x,opponent.y,rules.bulletRadius);
 const distance=dist(self,opponent),ahead=self.hp>opponent.hp;
 const defend=kind==='guard'&&visible&&distance<(ahead?215:195)&&
  (ahead||s.roundTick*s.dt<8||self.cooldown>opponent.cooldown+.1);
 const regroup=kind==='pursuit'&&s.aliveCount>2&&self.hp===1&&self.cooldown>.12&&distance<145;
 const sidestep=kind==='bank'&&visible&&distance<130&&opponent.cooldown<.12;
 const target=defend||regroup||sidestep?retreatTarget(s,opponent):
  kind==='pursuit'&&visible?future:opponent;
 const waypoint=routeWaypoint(map,self,goal??target,rules.tankRadius);
 const [moveX,moveY]=steer(s,waypoint,opponent,kind,visible&&!goal);
 const focus=visible&&!lineClear(map,self.x,self.y,future.x,future.y,rules.bulletRadius)?opponent:future;
 const aim=Math.atan2(focus.y-self.y,focus.x-self.x);
 const shot=kind==='pursuit'?{aim,fire:distance<=rules.bulletSpeed*rules.bulletLife&&visible}:aimBank(s,focus,kind);
 return {moveX,moveY,...shot};
}
export const BOT_NAMES={pursuit:'先锋 · Pursuit',bank:'折射 · Bank',guard:'哨兵 · Guard'};
export const bots=Object.freeze({pursuit:s=>decide(s,'pursuit'),bank:s=>decide(s,'bank'),guard:s=>decide(s,'guard')});
export const getAction=(id,state)=>normalizeAction((bots[id]||bots.pursuit)(state));
