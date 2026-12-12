import {pointFree,travelClear} from './navigation.mjs';

// Sample a regular lattice. Only use cells reachable from a hand-placed start,
// so extra players don't appear inside otherwise empty, sealed rooms.
function candidates(map,radius){
 const gap=radius*2+31,pad=radius+12;
 const cols=1+Math.floor((map.width-2*pad)/gap),rows=1+Math.floor((map.height-2*pad)/gap);
 const left=(map.width-(cols-1)*gap)/2,top=(map.height-(rows-1)*gap)/2;
 const points=Array.from({length:cols*rows},(_,i)=>({x:left+i%cols*gap,y:top+Math.floor(i/cols)*gap}));
 const seen=new Uint8Array(points.length),blocked=new Uint8Array(points.length),queue=[];
 function visit(from,i){
  if(!seen[i]&&travelClear(map,from,points[i],radius)){
   seen[i]=1;queue.push(i);
  }
 }
 for(const p of map.spawns){
  const col=Math.round((p.x-left)/gap),row=Math.round((p.y-top)/gap);
  for(let y=Math.max(0,row-1);y<=Math.min(row+1,rows-1);y++){
   for(let x=Math.max(0,col-1);x<=Math.min(col+1,cols-1);x++){
    const i=y*cols+x,q=points[i];
    if(Math.hypot(p.x-q.x,p.y-q.y)<gap)blocked[i]=1;
    visit(p,i);
   }
  }
 }
 for(let j=0;j<queue.length;j++){
  const i=queue[j],p=points[i];
  if(i%cols)visit(p,i-1);
  if(i%cols<cols-1)visit(p,i+1);
  if(i>=cols)visit(p,i-cols);
  if(i+cols<points.length)visit(p,i+cols);
 }
 return queue.filter(i=>!blocked[i]&&pointFree(map,points[i],pad)).map(i=>points[i]);
}

// Spread early seats out, then interleave a large grid in a deterministic order.
// The cutoff bounds placement work only, never the number of players.
function fill(spawns,pool,count){
 const nearest=new Float64Array(pool.length).fill(Infinity);
 let checked=0;
 while(spawns.length<count&&spawns.length<=64){
  let best=-1;
  for(let i=0;i<pool.length;i++){
   if(nearest[i]<0)continue;
   for(let j=checked;j<spawns.length;j++){
    const d=(pool[i].x-spawns[j].x)**2+(pool[i].y-spawns[j].y)**2;
    nearest[i]=Math.min(nearest[i],d);
   }
   if(best<0||nearest[i]>nearest[best])best=i;
  }
  checked=spawns.length;
  nearest[best]=-1;spawns.push(pool[best]);
 }
 if(spawns.length===count)return;
 const rest=pool.filter((_,i)=>nearest[i]>=0),step=rest.length/(count-spawns.length);
 for(let i=0;spawns.length<count;i++)spawns.push(rest[Math.floor(i*step)]);
}

export function fitArena(base,count,radius){
 if(count<=base.spawns.length)return base;
 let scale=Math.max(1,Math.sqrt(count/(base.width*base.height))*(radius*2+31));
 for(;;){
  const width=Math.ceil(base.width*scale),height=Math.ceil(base.height*scale);
  const sx=width/base.width,sy=height/base.height;
  const walls=base.walls.map(w=>({x:w.x*sx,y:w.y*sy,w:w.w*sx,h:w.h*sy}));
  const spawns=base.spawns.map(p=>({x:p.x*sx,y:p.y*sy}));
  const map={...base,width,height,walls,spawns},pool=candidates(map,radius);
  if(spawns.length+pool.length>=count){
   fill(spawns,pool,count);
   return map;
  }
  scale*=1.3;
 }
}
