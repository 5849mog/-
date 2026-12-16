import {drawObjectives} from './mode-view.mjs';
export const COLORS=['#57bdf7','#f3ae66','#7bdb9d','#d4a7f8','#f2db70'];
// Keep the original colors and generate stable hex colors for additional seats.
export function seatColor(i){
 if(COLORS[i])return COLORS[i];
 const phase=(i-5)*2.399963229728653;
 const rgb=[0,-1,1].map(k=>Math.round(171+76*Math.cos(phase+k*2*Math.PI/3)).toString(16));
 return COLORS[i]='#'+rgb.join('');
}
export function drawMap(ctx,map,{grid=true,spawns=false,preview=false}={}){
 const {width:w,height:h}=map;ctx.fillStyle='#121e29';ctx.fillRect(0,0,w,h);
 if(grid){ctx.strokeStyle='#1d3040';ctx.lineWidth=1;ctx.beginPath();const cell=preview?50:30;for(let x=0;x<=w;x+=cell){ctx.moveTo(x,0);ctx.lineTo(x,h);}for(let y=0;y<=h;y+=cell){ctx.moveTo(0,y);ctx.lineTo(w,y);}ctx.stroke();}
 ctx.strokeStyle='#3a5263';ctx.lineWidth=3;ctx.strokeRect(2,2,w-4,h-4);
 for(const wall of map.walls){ctx.fillStyle='#09141b';ctx.fillRect(wall.x+3,wall.y+4,wall.w,wall.h);ctx.fillStyle='#384e60';ctx.fillRect(wall.x,wall.y,wall.w,wall.h);ctx.strokeStyle='#60788b';ctx.lineWidth=2;ctx.strokeRect(wall.x+1,wall.y+1,wall.w-2,wall.h-2);}
 if(spawns)map.spawns.forEach((p,i)=>{ctx.strokeStyle=seatColor(i);ctx.fillStyle=seatColor(i)+'33';ctx.lineWidth=3;ctx.beginPath();ctx.arc(p.x,p.y,20,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle=seatColor(i);ctx.font='bold 15px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(i+1),p.x,p.y);ctx.textBaseline='alphabetic';});
}
export function previewMap(canvas,map){canvas.width=360;canvas.height=Math.round(360*map.height/map.width);const ctx=canvas.getContext('2d');ctx.save();ctx.scale(canvas.width/map.width,canvas.height/map.height);drawMap(ctx,map,{spawns:true,grid:false,preview:true});ctx.restore();}
const backgrounds=new WeakMap();
export function pickSeat(canvas,camera,tanks,event){
 if(!camera)return -1;
 const rect=canvas.getBoundingClientRect();
 if(!rect.width||!rect.height)return -1;
 const x=camera.x+(event.clientX-rect.left)*camera.w/rect.width;
 const y=camera.y+(event.clientY-rect.top)*camera.h/rect.height;
 let best=Math.max(26,18*camera.w/rect.width),id=-1;
 for(const t of tanks){
  if(t.waiting)continue;
  const d=Math.hypot(t.x-x,t.y-y);
  if(d<best){best=d;id=t.id;}
 }
 return id;
}
export function renderArena(canvas,arena,effects,humanId=-1,follow=false){
 const {map,tanks,bullets}=arena;
 // Render at display resolution, capped to avoid huge allocations on high-DPI mobile devices.
 const ratio=map.width/map.height;
 if(canvas.style.aspectRatio!==map.width+' / '+map.height){
  canvas.style.aspectRatio=map.width+' / '+map.height;
  canvas.style.setProperty('--ratio',String(ratio));
 }
 const display=canvas.clientWidth||960;
 const width=Math.max(256,Math.min(1920,Math.round(1920*ratio),Math.round(display*Math.min(globalThis.devicePixelRatio||1,2))));
 const focus=follow?tanks[humanId]:null;
 const zoom=focus?Math.max(1.65,Math.min(6,map.width/490)):1;
 const w=map.width/zoom,h=map.height/zoom;
 const left=focus?Math.max(0,Math.min(map.width-w,focus.x-w/2)):0;
 const top=focus?Math.max(0,Math.min(map.height-h,focus.y-h/2)):0;
 const unit=w/display;
 const height=Math.round(width*map.height/map.width);
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}

 const ctx=canvas.getContext('2d'),sx=width/map.width,sy=height/map.height;
 let cache=backgrounds.get(canvas);
 if(!cache||cache.map!==map||cache.width!==width||cache.height!==height){
  const bg=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(width,height):document.createElement('canvas');bg.width=width;bg.height=height;
  const bctx=bg.getContext('2d');bctx.setTransform(sx,0,0,sy,0,0);drawMap(bctx,map);cache={map,width,height,bg};backgrounds.set(canvas,cache);
 }
 ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(cache.bg,left*sx,top*sy,w*sx,h*sy,0,0,width,height);ctx.setTransform(sx*zoom,0,0,sy*zoom,-left*sx*zoom,-top*sy*zoom);
 if(arena.game)drawObjectives(ctx,arena,seatColor,unit);
 // Omit overlapping numbers when a whole arena is scaled down on a small screen.
 const dense=tanks.length>5&&65/unit<7*String(tanks.length).length+4;
 for(const t of tanks){
  if(focus&&(t.x<left-45||t.x>left+w+45||t.y<top-45||t.y>top+h+45))continue;
  if(t.waiting||t.respawn)continue;
  const col=seatColor(t.team??t.id);ctx.save();ctx.translate(t.x,t.y);ctx.globalAlpha=t.hp>0?1:.22;ctx.rotate(t.heading);
  ctx.fillStyle='#0b151b';ctx.fillRect(-20,-17,40,10);ctx.fillRect(-20,7,40,10);ctx.fillStyle=col;ctx.fillRect(-15,-11,30,22);ctx.fillStyle='#121e27';ctx.fillRect(-12,-7,14,14);ctx.fillStyle=col;ctx.fillRect(7,-6,5,12);
  ctx.restore();ctx.save();ctx.translate(t.x,t.y);ctx.rotate(t.aim);ctx.globalAlpha=t.hp>0?1:.22;ctx.strokeStyle='#07131b';ctx.lineWidth=11;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(27,0);ctx.stroke();ctx.strokeStyle=col;ctx.lineWidth=7;ctx.stroke();ctx.fillStyle='#182b38';ctx.beginPath();ctx.arc(0,0,9,0,Math.PI*2);ctx.fill();ctx.strokeStyle=col;ctx.lineWidth=2;ctx.stroke();ctx.restore();
  if(t.hp>0&&(!dense||t.id===humanId)){
   const size=Math.max(14,10*unit);
   ctx.fillStyle=col;ctx.font='bold '+size+'px system-ui';ctx.textAlign='center';
   const offset=t.id===humanId&&tanks.length>5?Math.max(29,14*unit):26;
   const x=Math.max(size,Math.min(map.width-size,t.x)),y=Math.max(size,t.y-offset);
   const label=String(t.id+1).padStart(2,'0');
   ctx.strokeStyle='#0c1016';ctx.lineWidth=2*unit;
   ctx.strokeText(label,x,y);ctx.fillText(label,x,y);
  }
 }
 for(const b of bullets){
  if(focus&&(b.x<left-24||b.x>left+w+24||b.y<top-24||b.y>top+h+24))continue;
  ctx.strokeStyle=seatColor(tanks[b.owner]?.team??b.owner)+'77';ctx.lineWidth=Math.max(2,unit);ctx.beginPath();ctx.moveTo(b.x,b.y);ctx.lineTo(b.x-b.vx*.035,b.y-b.vy*.035);ctx.stroke();ctx.fillStyle=seatColor(tanks[b.owner]?.team??b.owner);ctx.beginPath();ctx.arc(b.x,b.y,Math.max(3.5,1.6*unit),0,Math.PI*2);ctx.fill();}
 const player=tanks[humanId];
 if((focus||tanks.length>5)&&player?.hp>0){
  ctx.beginPath();ctx.arc(player.x,player.y,Math.max(24,10*unit),0,Math.PI*2);
  ctx.strokeStyle='#0c1016';ctx.lineWidth=4*unit;ctx.stroke();
  ctx.strokeStyle='#fff';ctx.lineWidth=2*unit;ctx.stroke();
 }
 for(const e of effects){ctx.globalAlpha=e.life/.34;ctx.strokeStyle=e.color;ctx.lineWidth=3;ctx.beginPath();ctx.arc(e.x,e.y,8+(1-e.life/.34)*35,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1;}
 return {x:left,y:top,w,h};
}
