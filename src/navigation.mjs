/**
 * Collision-aware deterministic navigation for the built-in reference bots.
 * Cached 24-unit grid + A* with line-of-sight shortcutting. Geometry uses
 * swept circular clearance rather than an over-conservative square collider.
 */
const EPS=1e-7, CELL=24, CACHE_LIMIT=10;
const grids=new Map();
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const sq=x=>x*x;
function pointRectSq(x,y,w){return sq(x-clamp(x,w.x,w.x+w.w))+sq(y-clamp(y,w.y,w.y+w.h));}
function pointSegmentSq(x,y,a,b){const dx=b.x-a.x,dy=b.y-a.y,n=dx*dx+dy*dy,t=n?clamp(((x-a.x)*dx+(y-a.y)*dy)/n,0,1):0;return sq(x-(a.x+dx*t))+sq(y-(a.y+dy*t));}
function intersectsRect(a,b,w){
 let lo=0,hi=1;
 for(const [p,d,min,max] of [[a.x,b.x-a.x,w.x,w.x+w.w],[a.y,b.y-a.y,w.y,w.y+w.h]]){
  if(Math.abs(d)<EPS){if(p<min||p>max)return false;continue;}
  let t0=(min-p)/d,t1=(max-p)/d;if(t0>t1)[t0,t1]=[t1,t0];lo=Math.max(lo,t0);hi=Math.min(hi,t1);if(lo>hi)return false;
 }
 return true;
}
export function pointFree(map,p,r){
 if(p.x<r-EPS||p.y<r-EPS||p.x>map.width-r+EPS||p.y>map.height-r+EPS)return false;
 return !map.walls.some(w=>pointRectSq(p.x,p.y,w)<r*r-EPS);
}
export function travelClear(map,a,b,r){
 if(!pointFree(map,a,r)||!pointFree(map,b,r))return false;
 if(dist(a,b)<EPS)return true;
 const x0=Math.min(a.x,b.x)-r,x1=Math.max(a.x,b.x)+r,y0=Math.min(a.y,b.y)-r,y1=Math.max(a.y,b.y)+r;
 for(const w of map.walls){
  if(w.x>x1||w.x+w.w<x0||w.y>y1||w.y+w.h<y0)continue;
  if(intersectsRect(a,b,w))return false;
  for(const x of [w.x,w.x+w.w])for(const y of [w.y,w.y+w.h])if(pointSegmentSq(x,y,a,b)<r*r-EPS)return false;
 }
 return true;
}
class MinHeap{
 constructor(){this.items=[];}
 push(item){const a=this.items;a.push(item);let i=a.length-1;while(i){const p=(i-1)>>1;if(a[p].cost<=item.cost)break;a[i]=a[p];i=p;}a[i]=item;}
 pop(){const a=this.items,head=a[0],tail=a.pop();if(a.length){let i=0;while(true){let j=i*2+1;if(j>=a.length)break;if(j+1<a.length&&a[j+1].cost<a[j].cost)j++;if(a[j].cost>=tail.cost)break;a[i]=a[j];i=j;}a[i]=tail;}return head;}
 get length(){return this.items.length;}
}
function getGrid(map,r){
 // Geometry, not round seed: reuse cache when fixed map is returned as a fresh snapshot.
 const key=JSON.stringify([map.width,map.height,r,map.walls.map(w=>[w.x,w.y,w.w,w.h])]);
 if(grids.has(key)){const g=grids.get(key);grids.delete(key);grids.set(key,g);return g;}
 const margin=r+1.5,nx=Math.max(2,Math.ceil((map.width-2*margin)/CELL)+1),ny=Math.max(2,Math.ceil((map.height-2*margin)/CELL)+1),dx=(map.width-2*margin)/(nx-1),dy=(map.height-2*margin)/(ny-1);
 const nodes=Array.from({length:nx*ny},(_,i)=>({x:margin+(i%nx)*dx,y:margin+Math.floor(i/nx)*dy}));
 const free=nodes.map(p=>pointFree(map,p,margin)),edges=Array(nodes.length);
 const g={nodes,free,edges,nx,ny,dx,dy,margin};
 grids.set(key,g);if(grids.size>CACHE_LIMIT)grids.delete(grids.keys().next().value);
 return g;
}
function links(map,g,i,r){
 if(g.edges[i])return g.edges[i];
 const x=i%g.nx,y=Math.floor(i/g.nx),out=[];
 for(let oy=-1;oy<=1;oy++)for(let ox=-1;ox<=1;ox++){
  if(!ox&&!oy)continue;const xx=x+ox,yy=y+oy;if(xx<0||yy<0||xx>=g.nx||yy>=g.ny)continue;
  const j=yy*g.nx+xx;if(!g.free[j]||!travelClear(map,g.nodes[i],g.nodes[j],r+1))continue;
  out.push([j,dist(g.nodes[i],g.nodes[j])]);
 }
 return g.edges[i]=out;
}
function connectors(map,g,p,r){
 const cx=clamp(Math.round((p.x-g.margin)/g.dx),0,g.nx-1),cy=clamp(Math.round((p.y-g.margin)/g.dy),0,g.ny-1),out=[];
 // Expand the connection window if an obstructed/slender corner has no nearest node.
 for(const reach of [2,4,7]){
  for(let y=Math.max(0,cy-reach);y<=Math.min(g.ny-1,cy+reach);y++)for(let x=Math.max(0,cx-reach);x<=Math.min(g.nx-1,cx+reach);x++){
   const i=y*g.nx+x;if(g.free[i]&&travelClear(map,p,g.nodes[i],r))out.push([i,dist(p,g.nodes[i])]);
  }
  if(out.length)break;
 }
 return out.sort((a,b)=>a[1]-b[1]).slice(0,12);
}
/** Route to an accessible point. Return a short-cut waypoint, or best reachable frontier. */
export function routeWaypoint(map,start,target,r){
 const goal={x:clamp(target.x,r,map.width-r),y:clamp(target.y,r,map.height-r)};
 const clearance=Math.max(0,r-.025); // allow legal tangency from a tank touching a wall
 if(travelClear(map,start,goal,clearance))return goal;
 const g=getGrid(map,r),starts=connectors(map,g,start,clearance),ends=connectors(map,g,goal,clearance),endSet=new Set(ends.map(e=>e[0]));
 if(!starts.length)return goal;
 const n=g.nodes.length,cost=new Float64Array(n).fill(Infinity),prev=new Int32Array(n).fill(-1),closed=new Uint8Array(n),queue=new MinHeap();
 const heuristic=i=>dist(g.nodes[i],goal);
 for(const [i,c] of starts){cost[i]=c;queue.push({i,cost:c+heuristic(i)});}
 let best=-1,bestDist=Infinity;
 while(queue.length){
  const {i}=queue.pop();if(closed[i])continue;closed[i]=1;
  const h=heuristic(i);if(h<bestDist){best=i;bestDist=h;}
  // A* stops once a node with unobstructed connection to goal is reached.
  if(endSet.has(i)){best=i;break;}
  for(const [j,length] of links(map,g,i,r)){
   if(closed[j])continue;const v=cost[i]+length;if(v+EPS<cost[j]){cost[j]=v;prev[j]=i;queue.push({i:j,cost:v+heuristic(j)});}
  }
 }
 if(best<0)return goal;
 const path=[];for(let at=best;at!==-1;at=prev[at])path.push(g.nodes[at]);path.reverse();
 // Skip short grid waypoints whenever a longer segment remains safely reachable.
 for(let i=path.length-1;i>=0;i--)if(dist(start,path[i])>2&&travelClear(map,start,path[i],clearance))return path[i];
 return path[0]||goal;
}
/** Conservative connectivity diagnostic for spawn points, not a hard validity rule.
 * Grid resolution may miss extremely thin but physically passable corridors. */
export function analyzeConnectivity(map,r=17){
 const g=getGrid(map,r),groups=[],seen=new Uint8Array(g.nodes.length);
 const starts=map.spawns.map(p=>connectors(map,g,p,r-.025));
 const assigned=new Set();
 for(let i=0;i<starts.length;i++){
  if(assigned.has(i))continue;
  seen.fill(0);const queue=[];
  for(const [j] of starts[i])if(!seen[j]){seen[j]=1;queue.push(j);}
  for(let at=0;at<queue.length;at++)for(const [j] of links(map,g,queue[at],r))if(!seen[j]){seen[j]=1;queue.push(j);}
  const group=[i];assigned.add(i);
  for(let j=i+1;j<starts.length;j++){
    if(assigned.has(j))continue;
    if(starts[j].some(([k])=>seen[k])||travelClear(map,map.spawns[i],map.spawns[j],r-.025)){group.push(j);assigned.add(j);}
  }
  groups.push(group);
 }
 return {connected:groups.length===1,groups:groups.map(a=>a.map(x=>x+1))};
}
