export const COLORS=['#57bdf7','#f3ae66','#7bdb9d','#d4a7f8','#f2db70'];
export function drawMap(ctx,map,{grid=true,spawns=false,preview=false}={}){
 const {width:w,height:h}=map;ctx.fillStyle='#101f2a';ctx.fillRect(0,0,w,h);
 if(grid){ctx.strokeStyle='#203847';ctx.lineWidth=1;ctx.beginPath();const cell=preview?50:30;for(let x=0;x<=w;x+=cell){ctx.moveTo(x,0);ctx.lineTo(x,h);}for(let y=0;y<=h;y+=cell){ctx.moveTo(0,y);ctx.lineTo(w,y);}ctx.stroke();}
 ctx.strokeStyle='#516d7c';ctx.lineWidth=3;ctx.strokeRect(2,2,w-4,h-4);
 for(const wall of map.walls){ctx.fillStyle='#09141b';ctx.fillRect(wall.x+3,wall.y+4,wall.w,wall.h);ctx.fillStyle='#395262';ctx.fillRect(wall.x,wall.y,wall.w,wall.h);ctx.strokeStyle='#688191';ctx.lineWidth=2;ctx.strokeRect(wall.x+1,wall.y+1,wall.w-2,wall.h-2);}
 if(spawns)map.spawns.forEach((p,i)=>{ctx.strokeStyle=COLORS[i];ctx.fillStyle=COLORS[i]+'33';ctx.lineWidth=3;ctx.beginPath();ctx.arc(p.x,p.y,20,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle=COLORS[i];ctx.font='bold 15px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(i+1),p.x,p.y);ctx.textBaseline='alphabetic';});
}
export function previewMap(canvas,map){canvas.width=360;canvas.height=Math.round(360*map.height/map.width);const ctx=canvas.getContext('2d');ctx.save();ctx.scale(canvas.width/map.width,canvas.height/map.height);drawMap(ctx,map,{spawns:true,grid:false,preview:true});ctx.restore();}
const backgrounds=new WeakMap();
export function renderArena(canvas,arena,effects){
 const {map,tanks,bullets}=arena;
 // Render at display resolution, capped to avoid huge allocations on high-DPI mobile devices.
 const width=Math.max(320,Math.min(1920,Math.round((canvas.clientWidth||960)*Math.min(globalThis.devicePixelRatio||1,2))));
 const height=Math.round(width*map.height/map.width);
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
 canvas.style.aspectRatio=map.width+'/'+map.height;
 const ctx=canvas.getContext('2d'),sx=width/map.width,sy=height/map.height;
 let cache=backgrounds.get(canvas);
 if(!cache||cache.map!==map||cache.width!==width||cache.height!==height){
  const bg=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(width,height):document.createElement('canvas');bg.width=width;bg.height=height;
  const bctx=bg.getContext('2d');bctx.setTransform(sx,0,0,sy,0,0);drawMap(bctx,map);cache={map,width,height,bg};backgrounds.set(canvas,cache);
 }
 ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(cache.bg,0,0);ctx.setTransform(sx,0,0,sy,0,0);
 for(const t of tanks){
  const col=COLORS[t.id];ctx.save();ctx.translate(t.x,t.y);ctx.globalAlpha=t.hp>0?1:.22;ctx.rotate(t.heading);
  ctx.fillStyle='#0b151b';ctx.fillRect(-20,-17,40,10);ctx.fillRect(-20,7,40,10);ctx.fillStyle=col;ctx.fillRect(-15,-11,30,22);ctx.fillStyle='#121e27';ctx.fillRect(-12,-7,14,14);ctx.fillStyle=col;ctx.fillRect(7,-6,5,12);
  ctx.restore();ctx.save();ctx.translate(t.x,t.y);ctx.rotate(t.aim);ctx.globalAlpha=t.hp>0?1:.22;ctx.strokeStyle='#07131b';ctx.lineWidth=11;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(27,0);ctx.stroke();ctx.strokeStyle=col;ctx.lineWidth=7;ctx.stroke();ctx.fillStyle='#182b38';ctx.beginPath();ctx.arc(0,0,9,0,Math.PI*2);ctx.fill();ctx.strokeStyle=col;ctx.lineWidth=2;ctx.stroke();ctx.restore();
  ctx.fillStyle=col;ctx.font='bold 14px system-ui';ctx.textAlign='center';ctx.fillText(String(t.id+1).padStart(2,'0'),t.x,t.y-26);
 }
 for(const b of bullets){ctx.strokeStyle=COLORS[b.owner]+'77';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(b.x,b.y);ctx.lineTo(b.x-b.vx*.035,b.y-b.vy*.035);ctx.stroke();ctx.fillStyle=COLORS[b.owner];ctx.beginPath();ctx.arc(b.x,b.y,3.5,0,Math.PI*2);ctx.fill();}
 for(const e of effects){ctx.globalAlpha=e.life/.34;ctx.strokeStyle=e.color;ctx.lineWidth=3;ctx.beginPath();ctx.arc(e.x,e.y,8+(1-e.life/.34)*35,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1;}
}
