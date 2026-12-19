// Read-only scouting pass. The current velocities are estimates, never future
// controller inputs. Only the first tank on a projectile's path is threatened.
import {DT,RULES,lineClear,traceShot} from './engine.mjs';
import {points} from './objectives.mjs';

export const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
export const alive=t=>t?.hp>0&&!t.waiting&&!t.respawn;
const side=t=>t.team??t.id;
const cellSize=320;
function spatialIndex(live){
 const cells=new Map();
 for(const t of live){
  const key=Math.floor(t.x/cellSize)+':'+Math.floor(t.y/cellSize);
  if(!cells.has(key))cells.set(key,[]);
  cells.get(key).push(t);
 }
 return (p,visit)=>{
  const x=Math.floor(p.x/cellSize),y=Math.floor(p.y/cellSize);
  for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++){
   const cell=cells.get(i+':'+j);
   if(cell)for(const t of cell)visit(t);
  }
 };
}

// Swept circle entry in seconds, relative to a moving tank.
function contact(x,y,vx,vy,r){
 const c=x*x+y*y-r*r;
 if(c<=0)return 0;
 const dot=x*vx+y*vy,speed2=vx*vx+vy*vy,disc=dot*dot-speed2*c;
 if(dot>=0||disc<0)return Infinity;
 return c/(-dot+Math.sqrt(disc));
}
export function incoming(a,b,nearby=spatialIndex(a.tanks.filter(alive))){
 const r=a.rules??RULES,speed=Math.hypot(b.vx,b.vy),horizon=Math.min(.55,b.life-DT);
 if(!speed||horizon<=0)return null;
 const path=traceShot(a.map,b.x,b.y,Math.atan2(b.vy,b.vx),{
  distance:speed*horizon,bounces:Math.min(2,r.maxBounces-b.bounces),radius:r.bulletRadius
 });
 let elapsed=0;
 for(const [i,{x1,y1,x2,y2}] of path.entries()){
  const duration=Math.hypot(x2-x1,y2-y1)/speed;
  if(!duration)continue;
  const vx=(x2-x1)/duration,vy=(y2-y1)/duration,bounces=b.bounces+i;
  let target=null,first=duration;
  nearby({x:x1,y:y1},t=>{
   if(t.id===b.owner?!bounces:side(t)===side(a.tanks[b.owner]))return;
   const at=contact(x1-t.x-t.vx*elapsed,y1-t.y-t.vy*elapsed,vx-t.vx,vy-t.vy,r.tankRadius+r.bulletRadius);
   if(t.shield*DT>elapsed+at||at>first||at===first&&(!target||t.id>target.id))return;
   target=t;first=at;
  });
  if(target)return {id:target.id,at:elapsed+first,bounces};
  elapsed+=duration;
 }
 return null;
}

function objective(a,t,s,bases){
 const o=a.game,c=a.competition;
 if(!o)return;
 const group=o.byTeam?.[t.team];
 const nearGoal=c?.target&&group&&c.target-points(c,group)<=1;
 if(t.cargo){
  const base=bases.get(t.team);
  const home=base&&distance(t,base)<150;
  const finish=home&&group.score+t.cargo>=c.target;
  s.deciding=!!finish;
  s.add(finish?144:home?85:18+5*t.cargo,finish?'交付冲刺':home?'即将交付':'资源运输',home?base:null);
 }
 if(o.crown?.holder===t.id){
  s.deciding=!!nearGoal;
  s.add(nearGoal?138:62,nearGoal?'持冠冲刺':'王冠争夺');
 }
 else if(o.crown?.holder==null&&o.crown&&distance(t,o.crown)<100)s.add(35,'抢夺王冠',o.crown);
 if(o.ring&&distance(t,o.ring)>o.ring.radius-45){
  s.add(25,'圈边求生');
  if(t.hp===1&&distance(t,o.ring)>o.ring.radius&&o.stats[t.id].outside%120>=102)s.urgent=true;
 }
 for(const z of o.zones??[])if(distance(z,t)<z.radius+50){
  const taking=z.claim===t.team&&z.progress>=92&&!z.contested;
  const finish=nearGoal&&z.owner===t.team&&!z.contested;
  if(finish)s.deciding=true;
  s.add(finish?126:taking?84:z.contested?62:z.progress?38:12,
   finish?'守点冲刺':taking?'即将夺点':z.contested?'据点争夺':'控制据点',z);
 }
 for(const d of o.dangers??[])if(distance(t,d)<d.radius+20){
  s.add(35,'躲避冲击',d);
  if(t.hp===1&&d.at-a.roundTick<=18)s.urgent=true;
 }
 if(c?.mode==='relay'&&o.log.at(-1)?.[1]===t.id+1+' 号接棒'&&a.roundTick-o.log.at(-1)[0]<90)s.add(55,'接力登场');
}

class Subject{
 constructor(id){
  this.id=id;this.score=0;this.priority=0;this.label='战场观察';this.partner=null;
  this.anchor=null;this.urgency=0;this.urgent=false;this.deciding=false;
 }
 add(value,label,anchor=null){
  this.score+=value;
  if(value>this.priority){this.label=label;this.priority=value;this.anchor=anchor;}
 }
}

export function hotspots(a,{hint=null,partner=null,style='balanced'}={}){
 const live=a.tanks.filter(alive),nearby=spatialIndex(live);
 const combat=style==='action'?1.55:style==='objective' ? .72 : 1;
 const goal=style==='objective'?1.6:style==='action' ? .65 : 1;
 const byId=new Map(),bases=a.game?.bases&&new Map(a.game.bases.map(b=>[b.team,b]));
 for(const t of live){
  const s=new Subject(t.id);
  objective(a,t,s,bases);
  s.score*=goal;s.priority*=goal;
  s.score+=(t.hp===1?10:0)+(t.cooldown>0?6:0);
  byId.set(t.id,s);
 }
 // Score approaching exchanges even before a hit. A close pair separated by
 // cover should not attract the camera as strongly as a clear firing lane.
 for(const t of live){
  const s=byId.get(t.id);
  let best=0,crowd=0;
  // Distant walls cannot block an exchange within one grid cell's reach.
  const range=cellSize+RULES.bulletRadius;
  const walls=a.map.walls.filter(w=>w.x<=t.x+range&&w.x+w.w>=t.x-range&&w.y<=t.y+range&&w.y+w.h>=t.y-range);
  const local={width:a.map.width,height:a.map.height,walls};
  const aimX=Math.cos(t.aim),aimY=Math.sin(t.aim);
  nearby(t,u=>{
   if(side(t)===side(u))return;
   const dx=u.x-t.x,dy=u.y-t.y,d2=dx*dx+dy*dy;
   if(d2>=cellSize*cellSize||!d2)return;
   const d=Math.sqrt(d2);
   const closing=((t.vx-u.vx)*dx+(t.vy-u.vy)*dy)/d;
   const aiming=t.cooldown<=.18&&(aimX*dx+aimY*dy)>.976*d;
   if(d>235&&closing<50&&!aiming)return;
   const clear=!walls.length||lineClear(local,t.x,t.y,u.x,u.y,RULES.bulletRadius);
   const value=clear?Math.max(0,32-d/8)+(aiming?15:0)+Math.min(17,Math.max(0,closing)*.09):d<160?5:0;
   if(clear&&d<220)crowd++;
   if(value>best){best=value;s.partner=u.id;}
  });
  if(best)s.add((best+Math.min(26,Math.max(0,crowd-1)*7))*combat,crowd>1?'多人交锋':best>=25?'近身交火':'双方接近');
 }
 for(let i=a.impacts.length-1;i>=0;i--){
  const [tick,from,to,bounces]=a.impacts[i],age=a.roundTick-tick;
  if(age>60)break;
  for(const id of from===to?[to]:[from,to]){
   const s=byId.get(id);
   if(!s)continue;
   const other=id===from?to:from;
   s.add((45+5*bounces)*(1-age/60)*combat,bounces?'反弹命中':'火力交锋');
   if(age<24&&from!==to&&byId.has(other)&&distance(a.tanks[id],a.tanks[other])<350)s.partner=other;
  }
 }
 // Limit ray work on very large rosters, rotating the sample over time.
 const count=Math.min(192,a.bullets.length);
 const start=count===a.bullets.length?0:Math.floor(a.roundTick/6)*count;
 for(let i=0;i<count;i++){
  const b=a.bullets[(i+start)%a.bullets.length],hit=incoming(a,b,nearby);
  if(!hit)continue;
  const s=byId.get(hit.id),t=a.tanks[hit.id];
  const value=(hit.bounces?56:39)*(1.2-hit.at)*combat;
  s.add(value,hit.bounces?'反弹来袭':'来弹逼近',b);
  if(hit.at<.38&&++s.urgency>=t.hp)s.urgent=true;
  if(byId.has(b.owner)&&hit.id!==b.owner&&distance(t,a.tanks[b.owner])<360)s.partner=b.owner;
 }
 const shots=[...byId.values()];
 const duel=live.length===2&&side(live[0])!==side(live[1]);
 for(const s of shots){
  if(s.urgent)s.add(85,'生死一线',s.anchor);
  if(duel){
   s.partner=live[0].id===s.id?live[1].id:live[0].id;
   if(!a.competition?.target&&s.priority<30)s.label='双人对决';
  }
  if(s.id===hint){
   s.score+=260;
   if(partner!==s.id&&byId.has(partner)&&(duel||distance(a.tanks[s.id],a.tanks[partner])<450))s.partner=partner;
  }
 }
 return {shots,byId,duel};
}
