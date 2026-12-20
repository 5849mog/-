import {drawCourse} from './challenge-render.mjs';
import {drawObjectives} from './mode-view.mjs';
export const COLORS=['#62c9ff','#ffa373','#7bdb9d','#d4a7f8','#f2db70'];
// Keep the original colors and generate stable hex colors for additional seats.
export function seatColor(i){
 if(COLORS[i])return COLORS[i];
 const phase=(i-5)*2.399963229728653;
 const rgb=[0,-1,1].map(k=>Math.round(171+76*Math.cos(phase+k*2*Math.PI/3)).toString(16));
 return COLORS[i]='#'+rgb.join('');
}
// Static layers are built once per map and resolution. Wall outlines stay on
// the actual collision edges, including in the editor and replay viewer.
function drawDeck(ctx,map,grid,preview){
 const {width:w,height:h}=map;
 ctx.fillStyle='#141b24';ctx.fillRect(0,0,w,h);
 if(grid){
  const cell=preview?50:30;
  ctx.lineWidth=1;ctx.strokeStyle='#202b37';ctx.beginPath();
  for(let x=cell;x<w;x+=cell){ctx.moveTo(x,0);ctx.lineTo(x,h);}
  for(let y=cell;y<h;y+=cell){ctx.moveTo(0,y);ctx.lineTo(w,y);}
  ctx.stroke();
  if(!preview){
   ctx.strokeStyle='#3c4a58';ctx.beginPath();
   for(let x=120;x<w;x+=120)for(let y=120;y<h;y+=120){
    ctx.moveTo(x-4,y);ctx.lineTo(x+4,y);ctx.moveTo(x,y-4);ctx.lineTo(x,y+4);
   }
   ctx.stroke();
  }
 }
 ctx.strokeStyle='#41505f';ctx.lineWidth=3;ctx.strokeRect(1.5,1.5,w-3,h-3);
 if(preview)return;
 // Subtle perimeter ticks and corner registration marks.
 ctx.fillStyle='#354250';
 for(let x=30;x<w;x+=30){
  const length=x%120?4:9;ctx.fillRect(x,3,1.5,length);ctx.fillRect(x,h-3,1.5,-length);
 }
 for(let y=30;y<h;y+=30){
  const length=y%120?4:9;ctx.fillRect(3,y,length,1.5);ctx.fillRect(w-3,y,-length,1.5);
 }
 for(const x of [0,w])for(const y of [0,h]){
  ctx.save();ctx.translate(x,y);ctx.scale(x?-1:1,y?-1:1);
  ctx.fillStyle='#91ae75';ctx.fillRect(0,0,28,4);ctx.fillRect(0,0,4,28);
  ctx.strokeStyle='#435160';ctx.lineWidth=2;ctx.beginPath();
  for(let i=0;i<5;i++){ctx.moveTo(35+i*7,11);ctx.lineTo(40+i*7,5);}
  ctx.stroke();ctx.restore();
 }
}
function drawWall(ctx,{x,y,w,h},preview){
 ctx.fillStyle='#090e15aa';ctx.fillRect(x+3,y+5,w,h);
 ctx.fillStyle='#455363';ctx.fillRect(x,y,w,h);
 ctx.fillStyle='#35404e';ctx.fillRect(x+3,y+3,w-6,h-6);
 ctx.strokeStyle='#738397';ctx.lineWidth=1.6;ctx.strokeRect(x+.8,y+.8,w-1.6,h-1.6);
 if(preview||Math.min(w,h)<19)return;
 ctx.save();ctx.translate(x,y);
 if(h>w){ctx.translate(w,0);ctx.rotate(Math.PI/2);[w,h]=[h,w];}
 // Recessed steel panels with two fasteners on each end.
 const count=Math.max(1,Math.round(w/76)),pitch=(w-4)/count;
 for(let i=0;i<count;i++){
  const left=3+i*pitch;
  ctx.fillStyle='#495868';ctx.fillRect(left,3,pitch-2,h-6);
  ctx.fillStyle='#536273';ctx.fillRect(left,3,pitch-2,2);
  ctx.fillStyle='#3d4b5b';ctx.fillRect(left,h-6,pitch-2,3);
 }
 ctx.fillStyle='#24303e';
 for(const u of [6,w-9])for(const v of [6,h-9])ctx.fillRect(u,v,3,3);
 if(w>64){
  ctx.fillStyle='#93a3b2';
  for(const u of [0,w-3])ctx.fillRect(u,h*.33,3,h*.34);
 }
 ctx.restore();
}
export function drawMap(ctx,map,{grid=true,spawns=false,preview=false}={}){
 drawDeck(ctx,map,grid,preview);
 for(const wall of map.walls)drawWall(ctx,wall,preview);
 if(spawns)map.spawns.forEach((p,i)=>{ctx.strokeStyle=seatColor(i);ctx.fillStyle=seatColor(i)+'33';ctx.lineWidth=3;ctx.beginPath();ctx.arc(p.x,p.y,20,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle=seatColor(i);ctx.font='bold 15px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(i+1),p.x,p.y);ctx.textBaseline='alphabetic';});
}
export function previewMap(canvas,map){canvas.width=Math.min(540,Math.round(720*map.width/map.height));canvas.height=Math.round(canvas.width*map.height/map.width);const ctx=canvas.getContext('2d');ctx.save();ctx.scale(canvas.width/map.width,canvas.height/map.height);drawMap(ctx,map,{spawns:true,grid:false,preview:true});ctx.restore();}
const backgrounds=new WeakMap();
export function pickSeat(canvas,camera,tanks,event){
 if(!camera)return -1;
 const rect=canvas.getBoundingClientRect();
 if(!rect.width||!rect.height)return -1;
 const u=(event.clientX-rect.left)/rect.width,v=(event.clientY-rect.top)/rect.height;
 const pane=camera.panes?.findLast(p=>u>=p.left&&v>=p.top&&u<=p.left+p.width&&v<=p.top+p.height);
 if(camera.panes&&!pane)return -1;
 const view=pane?.view??camera;
 const x=view.x+(u-(pane?.left??0))*view.w/(pane?.width??1);
 const y=view.y+(v-(pane?.top??0))*view.h/(pane?.height??1);
 let best=Math.max(26,18*view.w/(rect.width*(pane?.width??1))),id=-1;
 for(const t of tanks){
  if(t.waiting||t.respawn||t.hp===0)continue;
  if(t.x<view.x||t.x>view.x+view.w||t.y<view.y||t.y>view.y+view.h)continue;
  const d=Math.hypot(t.x-x,t.y-y);
  if(d<best){best=d;id=t.id;}
 }
 return id;
}
export function renderArena(canvas,arena,effects,humanId=-1,follow=false,views=null,slow=false){
 const {map,tanks}=arena;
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

 const height=Math.round(width*map.height/map.width);
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}

 const ctx=canvas.getContext('2d'),sx=width/map.width,sy=height/map.height;
 let cache=backgrounds.get(canvas);
 if(!cache||cache.map!==map||cache.width!==width||cache.height!==height){
  const bg=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(width,height):document.createElement('canvas');bg.width=width;bg.height=height;
  const bctx=bg.getContext('2d');bctx.setTransform(sx,0,0,sy,0,0);drawMap(bctx,map);cache={map,width,height,bg};backgrounds.set(canvas,cache);
 }
 const split=views?.length===2,horizontal=split&&ratio>=1;
 const panes=[];
 for(const [i,view] of (views??[{x:left,y:top,w,h}]).entries()){
  const {left:x,top:y,width:pw,height:ph,inset}=view.pane??{
   left:horizontal?i/2:0,top:split&&!horizontal?i/2:0,width:horizontal ? .5 : 1,height:split&&!horizontal ? .5 : 1
  };
  panes.push({view,left:x,top:y,width:pw,height:ph});
  ctx.save();ctx.setTransform(1,0,0,1,0,0);
  const dx=x*width,dy=y*height,dw=pw*width,dh=ph*height;
  if(split){ctx.beginPath();ctx.rect(dx,dy,dw,dh);ctx.clip();}
  ctx.drawImage(cache.bg,view.x*sx,view.y*sy,view.w*sx,view.h*sy,dx,dy,dw,dh);
  ctx.setTransform(dw/view.w,0,0,dh/view.h,dx-view.x*dw/view.w,dy-view.y*dh/view.h);
  drawAction(ctx,arena,effects,humanId,focus,view,view.w/(display*pw));
  ctx.restore();
  if(inset){
   ctx.save();ctx.setTransform(1,0,0,1,0,0);
   ctx.strokeStyle='#0b0e13';ctx.lineWidth=6;ctx.strokeRect(dx,dy,dw,dh);
   ctx.strokeStyle='#a3acbb';ctx.lineWidth=1.5;ctx.strokeRect(dx,dy,dw,dh);ctx.restore();
  }
  if(view.tag)drawCaption(ctx,view.tag,arena,dx,dy,dw,dh,width/display);
 }
 if(split&&!views[1].pane?.inset){
  ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#0b0e13';
  if(panes[1].left)ctx.fillRect(width/2-2,0,4,height);
  else ctx.fillRect(0,height/2-2,width,4);
  ctx.restore();
 }
 if(slow){
  ctx.save();ctx.setTransform(width/display,0,0,width/display,0,0);
  ctx.fillStyle='#0b0e13e0';ctx.fillRect(8,8,49,22);
  ctx.fillStyle='#c4f878';ctx.font='bold 12px system-ui';ctx.textAlign='center';
  ctx.fillText('0.4×',32,24);ctx.restore();
 }
 return split?{panes}:panes[0].view;
}
// Keep short, stable captions at display size regardless of zoom. Avoid
// covering tiny inset panes on phones. Slow motion uses the opposite corner.
function drawCaption(ctx,{id,label},a,x,y,w,h,scale){
 if(w/scale<72||h/scale<64)return;
 const seat=String(id+1).padStart(2,'0'),color=seatColor(a.tanks[id].team??id);
 const text=w/scale>=150?seat+'  '+label:seat;
 const size=11;
 ctx.save();ctx.setTransform(scale,0,0,scale,x,y+h);
 ctx.font='600 '+size+'px system-ui';ctx.textAlign='left';ctx.textBaseline='middle';
 const width=Math.min(w/scale-16,(ctx.measureText(text)?.width??90)+22);
 ctx.fillStyle='#0b0e13dc';ctx.beginPath();ctx.roundRect(8,-30,width,22,5);ctx.fill();
 ctx.fillStyle=color;ctx.fillRect(14,-23,3,8);ctx.fillStyle='#f3f5f8';
 ctx.fillText(text,22,-19,width-18);ctx.restore();
}
function drawAction(ctx,arena,effects,humanId,focus,{x:left,y:top,w,h},unit){
 const {map,tanks,bullets}=arena;
 if(arena.game)drawObjectives(ctx,arena,seatColor,unit);
 if(arena.challenge)drawCourse(ctx,arena,seatColor,unit);
 // Omit overlapping numbers when a whole arena is scaled down on a small screen.
 const dense=tanks.length>5&&65/unit<7*String(tanks.length).length+4;
 for(const t of tanks){
  if((t.x<left-45||t.x>left+w+45||t.y<top-45||t.y>top+h+45))continue;
  if(t.waiting||t.respawn)continue;
  if(arena.challenge?.course==='fog'){
   const observer=tanks[arena.viewSeat]?.hp?tanks[arena.viewSeat]:tanks.find(v=>v.hp)??tanks[0];
   if(Math.hypot(t.x-observer.x,t.y-observer.y)>arena.challenge.overrides.sight)continue;
  }
  const col=seatColor(t.team??t.id);
  const detail=!dense&&unit<=1.8;
  ctx.save();ctx.translate(t.x,t.y);ctx.globalAlpha=t.hp>0?1:.22;
  ctx.save();ctx.rotate(t.heading);
  ctx.fillStyle='#080d13';ctx.fillRect(-19,-17,38,34);
  ctx.fillStyle=col;
  ctx.fillRect(-17,-15,34,5);ctx.fillRect(-17,10,34,5);
  if(detail){
   ctx.fillStyle='#13202a99';
   for(let x=-15;x<=15;x+=5){ctx.fillRect(x,-15,2,5);ctx.fillRect(x,10,2,5);}
  }
  ctx.fillStyle=col;ctx.fillRect(-15,-9,30,18);
  ctx.fillStyle='#152330';ctx.fillRect(-13,-6,8,12);
  ctx.fillStyle='#ffffffb3';ctx.fillRect(11,-7,3,14);
  ctx.restore();ctx.rotate(t.aim);
  ctx.fillStyle='#080e15';ctx.fillRect(4,-5,24,10);
  ctx.fillStyle=col;ctx.fillRect(4,-3,23,6);ctx.fillRect(22,-4,5,8);
  ctx.beginPath();ctx.arc(0,0,10,0,2*Math.PI);ctx.fillStyle='#111923';ctx.fill();
  ctx.beginPath();ctx.arc(0,0,7.5,0,2*Math.PI);ctx.fillStyle=col;ctx.fill();
  if(detail){ctx.fillStyle='#1d3040';ctx.fillRect(-4,-3,6,6);}
  ctx.restore();
  if(t.hp>0&&(!dense||t.id===humanId)){
   const size=Math.max(14,10*unit);
   ctx.fillStyle=col;ctx.font='bold '+size+'px system-ui';ctx.textAlign='center';
   const offset=t.id===humanId&&tanks.length>5?Math.max(34,14*unit):30;
   const x=Math.max(size,Math.min(map.width-size,t.x)),y=Math.max(size,t.y-offset);
   const label=String(t.id+1).padStart(2,'0');
   ctx.strokeStyle='#0c1016';ctx.lineWidth=2*unit;
   ctx.strokeText(label,x,y);ctx.fillText(label,x,y);
  }
 }
 for(const b of bullets){
  if((b.x<left-24||b.x>left+w+24||b.y<top-24||b.y>top+h+24))continue;
  const ink=b.owner<0?'#ff9876':seatColor(tanks[b.owner]?.team??b.owner);
  ctx.strokeStyle=ink+'77';ctx.lineWidth=Math.max(2,unit);ctx.beginPath();ctx.moveTo(b.x,b.y);ctx.lineTo(b.x-b.vx*.035,b.y-b.vy*.035);ctx.stroke();ctx.fillStyle=ink;ctx.beginPath();ctx.arc(b.x,b.y,Math.max(3.5,1.6*unit),0,Math.PI*2);ctx.fill();}
 const player=tanks[humanId];
 if((focus||tanks.length>5)&&player?.hp>0){
  ctx.beginPath();ctx.arc(player.x,player.y,Math.max(24,10*unit),0,Math.PI*2);
  ctx.strokeStyle='#0c1016';ctx.lineWidth=4*unit;ctx.stroke();
  ctx.strokeStyle='#fff';ctx.lineWidth=2*unit;ctx.stroke();
 }
 for(const e of effects){ctx.globalAlpha=e.life/.34;ctx.strokeStyle=e.color;ctx.lineWidth=3;ctx.beginPath();ctx.arc(e.x,e.y,8+(1-e.life/.34)*35,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1;}

}
