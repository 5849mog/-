import {traceShot} from './engine.mjs';
export function drawCourse(ctx,a,color,unit){
 const c=a.challenge;
 ctx.save();
 const circle=(p,r,ink,fill)=>{
  ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI);
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  ctx.strokeStyle=ink;ctx.lineWidth=Math.max(2,unit*1.5);ctx.stroke();
 };
 ctx.textAlign='center';ctx.textBaseline='middle';
 ctx.font='bold '+Math.max(16,unit*11)+'px system-ui';
 const focus=a.tanks.find(t=>t.id===a.viewSeat&&t.hp)||a.tanks.find(t=>t.hp)||a.tanks[0];
 if(c.course==='fog'){
  ctx.beginPath();ctx.rect(0,0,a.map.width,a.map.height);
  ctx.moveTo(focus.x+c.overrides.sight,focus.y);
  ctx.arc(focus.x,focus.y,c.overrides.sight,0,2*Math.PI,true);
  ctx.fillStyle='#0d1119';ctx.fill('evenodd');
  circle(focus,c.overrides.sight,'#668ba9');
 }
 if(c.course==='route'||c.course==='unknown'){
  ctx.beginPath();ctx.setLineDash([6,9]);ctx.strokeStyle='#a6c7de66';ctx.lineWidth=2;
  for(const g of a.goals)ctx.lineTo(g.x,g.y);
  ctx.stroke();ctx.setLineDash([]);
 }
 for(const [i,p] of a.goals.entries()){
  const active=a.target(focus.id)===p,team=c.course==='sync';
  const ink=team?color(i):active?'#c1f671':'#8499b4';
  if(p.vx!=null){
   ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x+p.vx*.35,p.y+p.vy*.35);
   ctx.strokeStyle=ink;ctx.lineWidth=3;ctx.stroke();
  }
  circle(p,a.radius,ink,ink+(team&&a.results[i].progress?'80':active?'33':'17'));
  if(active)circle(p,a.radius+6,ink+'55');
  ctx.fillStyle=ink;ctx.fillText(a.goals.length>1?String(i+1):c.course==='chase'?'◎':'终',p.x,p.y);
 }
 for(const gun of a.turrets){
  const warn=gun.fireAt-a.tick<=18;
  const ink=warn?'#ffd29c':'#ff886f';
  if(warn){
   const [segment]=traceShot(a.map,gun.x,gun.y,gun.aim,{bounces:0});
   ctx.save();ctx.setLineDash([8,6]);ctx.strokeStyle='#ff836cbb';ctx.lineWidth=Math.max(2,unit);
   ctx.beginPath();ctx.moveTo(gun.x,gun.y);ctx.lineTo(segment.x2,segment.y2);ctx.stroke();ctx.restore();
  }
  circle(gun,16,ink,'#492729');
  ctx.save();ctx.translate(gun.x,gun.y);ctx.rotate(gun.aim);
  ctx.fillStyle=ink;ctx.fillRect(0,-5,25,10);ctx.fillRect(-7,-7,14,14);
  ctx.fillStyle='#442425';ctx.fillRect(-3,-3,6,6);ctx.restore();
 }
 ctx.restore();
}
