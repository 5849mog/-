import {validateMap} from './maps.mjs';
const bound=(v,max)=>Math.max(0,Math.min(v,max));
export function wallAt(map,p){
 return map.walls.findLastIndex(w=>p.x>=w.x&&p.x<=w.x+w.w&&p.y>=w.y&&p.y<=w.y+w.h);
}
function flip(item,map,axis){
 const x=map.width-item.x-(item.w??0),y=map.height-item.y-(item.h??0);
 return {...item,x:axis==='y'?item.x:x,y:axis==='x'?item.y:y};
}
export function flipMap(map,axis){
 return {...map,walls:map.walls.map(w=>flip(w,map,axis)),spawns:map.spawns.map(p=>flip(p,map,axis))};
}
export function scaledMap(map,width,height){
 const sx=width/map.width,sy=height/map.height;
 return {...map,width,height,walls:map.walls.map(w=>({x:w.x*sx,y:w.y*sy,w:w.w*sx,h:w.h*sy})),
  spawns:map.spawns.map(p=>({x:Math.max(30,Math.min(width-30,p.x*sx)),y:Math.max(30,Math.min(height-30,p.y*sy))}))};
}
export function previewWalls(map,{start:a,end:b,index=-1},symmetry){
 const walls=map.walls.slice();
 if(index>=0){
  const w=walls[index];
  const moved={...w,x:bound(w.x+b.x-a.x,map.width-w.w),y:bound(w.y+b.y-a.y,map.height-w.h)};
  walls[index]=moved;
  return {map:{...map,walls},added:[moved]};
 }
 const tap=a.x===b.x&&a.y===b.y;
 const w=tap?40:Math.max(20,Math.abs(b.x-a.x)),h=tap?40:Math.max(20,Math.abs(b.y-a.y));
 const wall={x:bound(tap?a.x-20:Math.min(a.x,b.x),map.width-w),y:bound(tap?a.y-20:Math.min(a.y,b.y),map.height-h),w,h};
 const axes=symmetry==='four'?['x','y','xy']:['x','y','xy'].includes(symmetry)?[symmetry]:[];
 const added=[];
 for(const v of [wall,...axes.map(axis=>flip(wall,map,axis))]){
  if(walls.some(u=>['x','y','w','h'].every(k=>Math.abs(u[k]-v[k])<1e-7)))continue;
  walls.push(v);added.push(v);
 }
 return {map:{...map,walls},added};
}
export class MapEdits{
 constructor(){this.past=[];this.future=[];}
 change(current,next){
  const valid=validateMap(next);
  if(JSON.stringify(current)===JSON.stringify(valid))return current;
  this.past.push(current);
  if(this.past.length>30)this.past.shift();
  this.future.length=0;
  return valid;
 }
 step(current,redo=false){
  const [take,put]=redo?[this.future,this.past]:[this.past,this.future];
  if(!take.length)return current;
  put.push(current);return take.pop();
 }
}
