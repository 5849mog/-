import {lineClear,traceShot,normalizeAction} from './engine.mjs';
import {pointFree,travelClear,routeWaypoint} from './navigation.mjs';
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const unit=(x,y)=>{const d=Math.hypot(x,y)||1;return [x/d,y/d];};
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const segmentDist=(x,y,s)=>{const dx=s.x2-s.x1,dy=s.y2-s.y1,t=clamp(((x-s.x1)*dx+(y-s.y1)*dy)/(dx*dx+dy*dy||1),0,1);return Math.hypot(x-s.x1-t*dx,y-s.y1-t*dy);};
const opponents=s=>(s.opponents||[s.opponent]).filter(t=>t&&t.hp>0);
function expectedBulletRisk(s,x,y,bullets){
 // Estimate closest approach using relative position and velocity over the short steering horizon.
 let risk=0;const self=s.self,dt=.3,tx=(x-self.x)/dt,ty=(y-self.y)/dt;
 for(const b of bullets){
  if(b.owner===self.id&&b.bounces===0)continue;
  const dx=b.x-self.x,dy=b.y-self.y;
  const vx=b.vx-tx,vy=b.vy-ty,t=clamp(-(dx*vx+dy*vy)/(vx*vx+vy*vy||1),0,dt);
  const d=Math.hypot(dx+vx*t,dy+vy*t);
  if(d<50)risk+=(50-d)*2.5;
 }
 return risk;
}
/**
 * Short, variable-length steering. An exact waypoint vector is considered first;
 * close waypoints scale down speed instead of overshooting a corner by 55 units.
 */
function steer(s,target,aggression=1){
 const self=s.self,map=s.map,r=s.rules.tankRadius,range=s.rules.tankSpeed*.1;
 // Distant objects cannot affect any local candidate. Cull once per decision.
 const near=opponents(s).filter(t=>dist(self,t)<=range+Math.max(70,2*r+.1));
 const bullets=s.bullets.filter(b=>dist(self,b)<=s.rules.bulletSpeed*.5+80);
 const start=dist(self,target),a0=Math.atan2(target.y-self.y,target.x-self.x);
 const maxStep=Math.max(1,Math.min(range,start)),baseSpeed=maxStep/range;
 let best=-Infinity,out=[0,0];
 const offsets=[0,...Array.from({length:12},(_,i)=>(i+1)*Math.PI/12).flatMap(v=>[v,-v])];
 const candidates=[];
 if(start>1)for(const angle of offsets)for(const speed of [baseSpeed,Math.min(baseSpeed,.6),Math.min(baseSpeed,.3)])candidates.push({x:Math.cos(a0+angle)*speed,y:Math.sin(a0+angle)*speed});
 candidates.push({x:0,y:0});
 for(const move of candidates){
  const next={x:self.x+move.x*range,y:self.y+move.y*range},m=Math.hypot(move.x,move.y);
  if(!travelClear(map,self,next,Math.max(0,r-.025)))continue;
  // Test the engine's axis-separated movement and avoid dead ends that are only legal diagonally.
  const mid={x:next.x,y:self.y};if(!pointFree(map,mid,r-.025))continue;
  if(near.some(t=>dist(next,t)<2*r+.1&&dist(next,t)<dist(self,t)-.1))continue;
  const progress=start-dist(next,target);
  let score=progress*aggression*2.5-expectedBulletRisk(s,next.x,next.y,bullets);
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
function targetFor(s){return s.opponent?.hp>0?s.opponent:opponents(s)[0];}
function retreatTarget(s,opponent){
 const {self,map,rules}=s,r=rules.tankRadius,others=opponents(s);
 const [ux,uy]=unit(self.x-opponent.x,self.y-opponent.y),a=Math.atan2(uy,ux);
 let best=null;
 // Retreat or flank only toward a legal point; never request a point outside the arena.
 for(let i=0;i<16;i++){
  const ang=a+i*Math.PI/8,p={x:clamp(self.x+Math.cos(ang)*180,r+2,map.width-r-2),y:clamp(self.y+Math.sin(ang)*180,r+2,map.height-r-2)};
  if(!pointFree(map,p,r+1))continue;
  const separation=others.reduce((d,t)=>Math.min(d,dist(p,t)),Infinity),clear=travelClear(map,self,p,r-.025);
  const value=separation+(clear?55:-25)-Math.abs(Math.atan2(Math.sin(ang-a),Math.cos(ang-a)))*8;
  if(!best||value>best.value)best={...p,value};
 }
 return best||opponent;
}
function aimBank(s,opponent){
 const {self,map,rules}=s,base=Math.atan2(opponent.y-self.y,opponent.x-self.x),range=rules.bulletSpeed*rules.bulletLife;
 if(lineClear(map,self.x,self.y,opponent.x,opponent.y,rules.bulletRadius))return {aim:base,fire:dist(self,opponent)<=range};
 if(self.cooldown>.1||dist(self,opponent)>range)return {aim:base,fire:false};
 let best=null;
 for(let i=0;i<72;i++){
  const aim=base+i*Math.PI/36,ux=Math.cos(aim),uy=Math.sin(aim);
  const muzzle=rules.tankRadius+rules.bulletRadius+8;
  if(!lineClear(map,self.x,self.y,self.x+ux*muzzle,self.y+uy*muzzle,rules.bulletRadius))continue;
  const segs=traceShot(map,self.x+ux*muzzle,self.y+uy*muzzle,aim,{distance:range,bounces:Math.min(3,rules.maxBounces),radius:rules.bulletRadius});
  let path=0;
  for(let k=0;k<segs.length;k++){
    const seg=segs[k];if(k>0&&segmentDist(self.x,self.y,seg)<rules.tankRadius+8)break;
    if(segmentDist(opponent.x,opponent.y,seg)<rules.tankRadius+rules.bulletRadius){const value=path+Math.hypot(opponent.x-seg.x1,opponent.y-seg.y1);if(!best||value<best.value)best={aim,fire:true,value};break;}
    path+=Math.hypot(seg.x2-seg.x1,seg.y2-seg.y1);
  }
 }
 return best?{aim:best.aim,fire:true}:{aim:base,fire:false};
}
function decide(s,kind){
 const opponent=targetFor(s);if(!opponent)return {};
 const {self,map,rules}=s;
 const target=kind==='guard'&&dist(self,opponent)<240?retreatTarget(s,opponent):opponent;
 const waypoint=routeWaypoint(map,self,target,rules.tankRadius);
 const [moveX,moveY]=steer(s,waypoint,kind==='pursuit'?1.4:kind==='bank'?1:.9);
 const aim=Math.atan2(opponent.y-self.y,opponent.x-self.x);
 const shot=kind==='pursuit'?{aim,fire:dist(self,opponent)<=rules.bulletSpeed*rules.bulletLife&&lineClear(map,self.x,self.y,opponent.x,opponent.y,rules.bulletRadius)}:aimBank(s,opponent);
 return {moveX,moveY,...shot};
}
export const BOT_NAMES={pursuit:'先锋 · Pursuit',bank:'折射 · Bank',guard:'哨兵 · Guard'};
export const bots={pursuit:s=>decide(s,'pursuit'),bank:s=>decide(s,'bank'),guard:s=>decide(s,'guard')};
export const getAction=(id,state)=>normalizeAction((bots[id]||bots.pursuit)(state));
