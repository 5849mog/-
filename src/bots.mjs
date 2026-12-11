import {lineClear,traceShot,circleRect,normalizeAction} from './engine.mjs';
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const unit=(x,y)=>{const d=Math.hypot(x,y)||1;return [x/d,y/d];};
const segmentDist=(x,y,s)=>{const dx=s.x2-s.x1,dy=s.y2-s.y1,t=Math.max(0,Math.min(1,((x-s.x1)*dx+(y-s.y1)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(x-s.x1-t*dx,y-s.y1-t*dy);};
function canMove(s,x,y) {
 const r=s.rules.tankRadius+2;
 return x>=r&&y>=r&&x<=s.map.width-r&&y<=s.map.height-r&&!s.map.walls.some(w=>circleRect(x,y,r,w));
}
// Evaluate nearby routes and avoid projected bullets.
function chooseMovement(s,tx,ty,aggression=1) {
 const {self,opponent}=s;let best=-Infinity,out=[0,0];
 const start=dist(self,{x:tx,y:ty});
 for(let i=0;i<=16;i++){
  const a=i*Math.PI/8,m=i===16?0:1,x=self.x+Math.cos(a)*55*m,y=self.y+Math.sin(a)*55*m;
  if(!canMove(s,x,y)||!lineClear(s.map,self.x,self.y,x,y,s.rules.tankRadius))continue;
  let score=(start-Math.hypot(x-tx,y-ty))*aggression;
  for(const b of s.bullets){
    if(b.owner===self.id&&b.bounces===0)continue;
    const v={x1:b.x,y1:b.y,x2:b.x+b.vx*.4,y2:b.y+b.vy*.4};
    const d=segmentDist(x,y,v);
    if(d<90)score-=(90-d)*2.4;
  }
  const enemyD=Math.min(...(s.opponents||[opponent]).filter(t=>t.hp>0).map(t=>Math.hypot(x-t.x,y-t.y)));
  if(enemyD<105)score-=(105-enemyD)*.8;
  score+=i===16?-8:0; if(score>best){best=score;out=[Math.cos(a)*m,Math.sin(a)*m];}
 }
 return out;
}
function routeTarget(s) {
 const {self,opponent,map}=s,r=s.rules.tankRadius+5;
 if(lineClear(map,self.x,self.y,opponent.x,opponent.y,r))return opponent;
 const points=[self,opponent];
 for(const w of [...map.walls].sort((a,b)=>Math.hypot(a.x+a.w/2-self.x,a.y+a.h/2-self.y)-Math.hypot(b.x+b.w/2-self.x,b.y+b.h/2-self.y)).slice(0,14))for(const x of [w.x-r,w.x+w.w+r])for(const y of [w.y-r,w.y+w.h+r]){
  if(canMove(s,x,y))points.push({x,y});
 }
 const n=points.length,cost=Array(n).fill(Infinity),prev=Array(n).fill(-1),seen=new Set();cost[0]=0;
 for(let step=0;step<n;step++){
   let k=-1;for(let i=0;i<n;i++)if(!seen.has(i)&&(k<0||cost[i]<cost[k]))k=i;
   if(k<0||cost[k]===Infinity||k===1)break;seen.add(k);
   for(let j=1;j<n;j++)if(!seen.has(j)&&lineClear(map,points[k].x,points[k].y,points[j].x,points[j].y,r-1)){
     const v=cost[k]+dist(points[k],points[j]);if(v<cost[j]){cost[j]=v;prev[j]=k;}
   }
 }
 if(prev[1]===-1)return opponent;
 let k=1;while(prev[k]>0)k=prev[k];return points[k];
}
function aimBank(s) {
 const {self,opponent,map,rules}=s,base=Math.atan2(opponent.y-self.y,opponent.x-self.x);
 if(lineClear(map,self.x,self.y,opponent.x,opponent.y,rules.bulletRadius))return {aim:base,fire:true};
 // Search candidate firing angles; avoid paths that loop back through the shooter.
 let best=null;
 for(let i=0;i<72;i++){
  const aim=base+i*Math.PI/36,ux=Math.cos(aim),uy=Math.sin(aim);
  const muzzle=rules.tankRadius+rules.bulletRadius+8;
  if(!lineClear(map,self.x,self.y,self.x+ux*muzzle,self.y+uy*muzzle,rules.bulletRadius))continue;
  const segs=traceShot(map,self.x+ux*muzzle,self.y+uy*muzzle,aim,{distance:1000,bounces:2});
  let path=0;
  for(let k=0;k<segs.length;k++){
    const seg=segs[k];if(k>0&&segmentDist(self.x,self.y,seg)<rules.tankRadius+8)break;
    if(segmentDist(opponent.x,opponent.y,seg)<rules.tankRadius+2){const value=path+Math.hypot(opponent.x-seg.x1,opponent.y-seg.y1);if(!best||value<best.value)best={aim,fire:true,value};break;}
    path+=Math.hypot(seg.x2-seg.x1,seg.y2-seg.y1);
  }
 }
 return best||{aim:base,fire:false};
}
export const BOT_NAMES={pursuit:'先锋 · Pursuit',bank:'折射 · Bank',guard:'哨兵 · Guard'};
export const bots={
 pursuit:s=>{const t=routeTarget(s),[x,y]=chooseMovement(s,t.x,t.y,1.4),a=Math.atan2(s.opponent.y-s.self.y,s.opponent.x-s.self.x);return {moveX:x,moveY:y,aim:a,fire:lineClear(s.map,s.self.x,s.self.y,s.opponent.x,s.opponent.y,3)};},
 bank:s=>{const t=routeTarget(s),[x,y]=chooseMovement(s,t.x,t.y,.7);return {moveX:x,moveY:y,...aimBank(s)};},
 guard:s=>{const {self,opponent}=s,[ux,uy]=unit(self.x-opponent.x,self.y-opponent.y),d=dist(self,opponent);const t=d<240?{x:self.x+ux*180,y:self.y+uy*180}:routeTarget(s);const [x,y]=chooseMovement(s,t.x,t.y,.8);return {moveX:x,moveY:y,...aimBank(s)};}
};
export const getAction=(id,state)=>normalizeAction((bots[id]||bots.pursuit)(state));
