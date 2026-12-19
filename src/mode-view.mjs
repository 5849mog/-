import {modeName,teamName,scoreText} from './modes.mjs';
import {points} from './objectives.mjs';

export function modeHud(node,a,color,showMode=true){
 const {game:o,competition:c,tanks}=a;
 node.hidden=!o;
 if(!o)return;
 const caption=o.extra?(o.overtimeEnd?'加时 · 领先 1 分胜':'加时'):c.target?'目标 '+c.target+' 分':'';
 const parts=showMode?[[modeName(c)+(caption?' · '+caption:'')]]:caption?[[caption]]:[];
 if(o.wave)parts.push(['第 '+o.wave+' 波 · 存活 '+tanks.filter(t=>t.hp).length]);
 if(o.ring)parts.push(['第 '+o.ring.phase+' 圈 · '+(o.ring.shrinking?'收缩中':'安全区')]);
 if(o.crown)parts.push([o.crown.holder==null?'王冠待拾取':'持冠 '+(o.crown.holder+1)+' 号']);
 if(o.zones)o.zones.forEach((z,i)=>parts.push([String.fromCharCode(65+i)+' '+
  (z.contested?'争夺中':z.claim!==null?teamName(c,z.claim)+' '+Math.floor(z.progress/12)*10+'%':
   z.owner===null?'中立':teamName(c,z.owner)),z.claim??z.owner]));
 if(!o.wave)for(const g of o.groups){
  let value;
  if(c.mode==='relay'){
   const active=g.ids.find(i=>tanks[i].hp);
   value=active==null?'出局':(active+1)+' 号 · 候补 '+g.ids.filter(i=>tanks[i].waiting).length;
  }else if(c.target){
   const score=points(c,g);
   // Never round a live score up to a target that hasn't been reached.
   value=a.status!=='running'?scoreText(score):o.extra?Math.floor(score*10)/10:Math.floor(score);
  }
  else value=g.ids.reduce((sum,i)=>sum+tanks[i].hp,0)+' HP';
  parts.push([teamName(c,g.id)+'  '+value,g.id]);
 }
 if(o.resources)parts.push(['密度 '+c.density+'× · 场上 '+o.resources.length+' 处']);
 if(node.children.length!==parts.length){
  node.replaceChildren(...parts.map((_,i)=>document.createElement(i||parts[i][1]!=null?'span':'strong')));
 }
 parts.forEach(([text,id],i)=>{
  const cell=node.children[i];
  if(cell.textContent!==text)cell.textContent=text;
  if(cell.dataset.side!==String(id)){
   cell.dataset.side=String(id);cell.style.color=id==null?'':color(id);
  }
 });
}
export function drawObjectives(ctx,a,color,unit){
 const {game:o,map,roundTick:k}=a;
 ctx.save();
 function disc(p,r,ink,label,fill=true){
  ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI);
  ctx.lineWidth=Math.max(2,unit*1.5);ctx.strokeStyle=ink;
  if(fill){ctx.fillStyle=ink+'25';ctx.fill();}
  ctx.stroke();
  if(label){
   ctx.font='bold '+Math.max(16,unit*11)+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
   ctx.fillStyle=ink;ctx.fillText(label,p.x,p.y);
  }
 }
 if(o.ring){
  const p=o.ring;
  ctx.beginPath();ctx.rect(0,0,map.width,map.height);ctx.arc(p.x,p.y,p.radius,0,Math.PI*2);
  ctx.fillStyle='#b7465b55';ctx.fill('evenodd');
  disc(p,p.radius,'#84f6c7','',false);
  ctx.setLineDash([10,8]);disc(p.next,p.next.radius,'#e9f8ff','',false);ctx.setLineDash([]);
 }
 o.zones?.forEach((z,i)=>{
  disc(z,z.radius,z.contested?'#ffc575':z.owner==null?'#adc9df':color(z.owner),String.fromCharCode(65+i));
  if(z.progress){
   ctx.beginPath();ctx.arc(z.x,z.y,z.radius-6,-Math.PI/2,2*Math.PI*z.progress/120-Math.PI/2);
   ctx.strokeStyle=color(z.claim);ctx.lineWidth=6;ctx.stroke();
  }
 });
 for(const b of o.bases??[])disc(b,43,color(b.team),'⌂ '+(b.team+1));
 for(const p of o.resources??[])disc(p,Math.max(14,8*unit),'#86f7da',String(p.value));
 for(const p of o.dangers??[]){
  disc(p,p.radius,'#fe907e');
  disc(p,p.radius*Math.min(1,(p.at-k)/100),'#ffa987','',false);
 }
 for(const t of a.tanks){
  if(t.shield)disc(t,28,'#e7ffff','',false);
  if(t.cargo){
   ctx.fillStyle='#8affdf';ctx.font='bold '+Math.max(15,unit*10)+'px system-ui';ctx.textAlign='center';
   ctx.fillText('◆ '+t.cargo,t.x,t.y+37);
  }
 }
 if(o.crown){
  const p=o.crown;ctx.translate(p.x,p.y-(p.holder==null?0:Math.max(47,unit*22)));
  const size=Math.max(1,unit*.68);ctx.scale(size,size);ctx.beginPath();
  ctx.moveTo(-14,10);for(const [x,y] of [[-19,-10],[-8,0],[0,-16],[8,0],[19,-10],[14,10]])ctx.lineTo(x,y);
  ctx.closePath();ctx.strokeStyle='#413116';ctx.lineWidth=4;ctx.stroke();ctx.fillStyle='#ffdb63';ctx.fill();
 }
 ctx.restore();
}
