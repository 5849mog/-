// Build estimates from the individual public observation, never from Arena,
// so vision limits, hidden reserves and private radio stay intact.
import {lineClear,traceShot} from './engine.mjs';
import {routeWaypoint,travelClear} from './navigation.mjs';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const bearing=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x);
export const usesPro=source=>/^\s*\/\/\s*@ricochet-pro[ \t]*(?:\r?\n|$)/.test(source);
export function tacticalData(s){
 const {map,self,rules:r}=s;
 const nearest=(rows,count)=>rows.slice().sort((a,b)=>distance(self,a)-distance(self,b)||a.id-b.id).slice(0,count);
 const rivals=nearest(s.opponents.filter(t=>t.hp>0),12).map(t=>({
  id:t.id,distance:distance(self,t),bearing:bearing(self,t),closing:
   ((self.vx-t.vx)*(t.x-self.x)+(self.vy-t.vy)*(t.y-self.y))/Math.max(distance(self,t),1),
  visible:lineClear(map,self.x,self.y,t.x,t.y,r.bulletRadius),
  direct:travelClear(map,self,t,r.tankRadius-.025),
  lead:{x:t.x+t.vx*.3,y:t.y+t.vy*.3}
 }));
 const projectiles=nearest(s.bullets,24).map(b=>{
  const speed=Math.hypot(b.vx,b.vy),horizon=Math.min(.8,b.life);
  const path=traceShot(map,b.x,b.y,Math.atan2(b.vy,b.vx),{
   distance:speed*horizon,bounces:Math.min(2,r.maxBounces-b.bounces),radius:r.bulletRadius});
  let elapsed=0,closest=null;
  for(const [i,seg] of path.entries()){
   const duration=Math.hypot(seg.x2-seg.x1,seg.y2-seg.y1)/speed;
   seg.start=elapsed;seg.end=elapsed+duration;
   if(duration>0&&(b.owner!==self.id||b.bounces+i>0)){
    const x=seg.x1-self.x-self.vx*elapsed,y=seg.y1-self.y-self.vy*elapsed;
    const vx=(seg.x2-seg.x1)/duration-self.vx,vy=(seg.y2-seg.y1)/duration-self.vy;
    const t=Math.max(0,Math.min(duration,-(x*vx+y*vy)/(vx*vx+vy*vy||1)));
    const clearance=Math.hypot(x+vx*t,y+vy*t)-r.tankRadius-r.bulletRadius;
    if(!closest||closest.clearance>clearance)closest={at:elapsed+t,clearance};
   }
   elapsed=seg.end;
  }
  return {id:b.id,path,closest};
 });
 const exits=Array.from({length:16},(_,i)=>{
  const a=i*Math.PI/8,x=Math.cos(a),y=Math.sin(a);
  let free=0;
  for(const d of [1,2,3,4]){
   const reach=d*r.tankSpeed*.1;
   if(!travelClear(map,self,{x:self.x+x*reach,y:self.y+y*reach},r.tankRadius-.025))break;
   free=reach;
  }
  return {x,y,free};
 });
 const target=s.challenge?.goal??(rivals.length?s.opponents.find(t=>t.id===rivals[0].id):null);
 const nav=target?{x:target.x,y:target.y,next:routeWaypoint(map,self,target,r.tankRadius)}:null;
 const ammo=r.maxBulletsPerTank-s.bullets.filter(b=>b.owner===self.id).length;
 return {version:1,decisionTicks:6,ready:!s.challenge&&self.cooldown<=s.dt&&ammo>0,ammo,rivals,projectiles,exits,nav};
}
