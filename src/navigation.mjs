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
 // Clip each axis explicitly. This is the inner loop of the grid search.
 let lo=0,hi=1;
 const dx=b.x-a.x,dy=b.y-a.y;
 if(Math.abs(dx)<EPS){if(a.x<w.x||a.x>w.x+w.w)return false;}
 else{
  const u=(w.x-a.x)/dx,v=(w.x+w.w-a.x)/dx;
  lo=Math.max(0,Math.min(u,v));hi=Math.min(1,Math.max(u,v));
  if(lo>hi)return false;
 }
 if(Math.abs(dy)<EPS)return a.y>=w.y&&a.y<=w.y+w.h;
 const u=(w.y-a.y)/dy,v=(w.y+w.h-a.y)/dy;
 return Math.max(lo,Math.min(u,v))<=Math.min(hi,Math.max(u,v));
}
export function pointFree(map,p,r){
 if(p.x<r-EPS||p.y<r-EPS||p.x>map.width-r+EPS||p.y>map.height-r+EPS)return false;
 return !map.walls.some(w=>pointRectSq(p.x,p.y,w)<r*r-EPS);
}
export function travelClear(map,a,b,r){
 if(!pointFree(map,a,r)||!pointFree(map,b,r))return false;
 return clearSegment(map,a,b,r);
}
// Both endpoints have already passed the required clearance test.
function clearSegment(map,a,b,r){
 if(Math.abs(a.x-b.x)<EPS&&Math.abs(a.y-b.y)<EPS&&dist(a,b)<EPS)return true;
 const x0=Math.min(a.x,b.x)-r,x1=Math.max(a.x,b.x)+r,y0=Math.min(a.y,b.y)-r,y1=Math.max(a.y,b.y)+r;
 for(const w of map.walls){
  if(w.x>x1||w.x+w.w<x0||w.y>y1||w.y+w.h<y0)continue;
  if(intersectsRect(a,b,w))return false;
  const d=r*r-EPS;
  if(pointSegmentSq(w.x,w.y,a,b)<d||pointSegmentSq(w.x,w.y+w.h,a,b)<d||
     pointSegmentSq(w.x+w.w,w.y,a,b)<d||pointSegmentSq(w.x+w.w,w.y+w.h,a,b)<d)return false;
 }
 return true;
}
// Store IDs and priorities separately so pushing a neighbor never allocates
// a temporary entry. Keep the original strict tie-breaking order.
class MinHeap{
 constructor(){this.ids=[];this.priorities=[];this.length=0;}
 push(id,cost){
  const ids=this.ids,p=this.priorities;
  let i=this.length++;
  while(i){
   const parent=(i-1)>>1;
   if(p[parent]<=cost)break;
   ids[i]=ids[parent];p[i]=p[parent];i=parent;
  }
  ids[i]=id;p[i]=cost;
 }
 pop(){
  const ids=this.ids,p=this.priorities,head=ids[0],n=--this.length;
  if(n){
   const last=ids[n],cost=p[n];
   let i=0;
   while(i*2+1<n){
    let child=i*2+1;
    if(child+1<n&&p[child+1]<p[child])child++;
    if(p[child]>=cost)break;
    ids[i]=ids[child];p[i]=p[child];i=child;
   }
   ids[i]=last;p[i]=cost;
  }
  return head;
 }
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
  const j=yy*g.nx+xx;if(!g.free[j]||!clearSegment(map,g.nodes[i],g.nodes[j],r+1))continue;
  out.push(j,dist(g.nodes[i],g.nodes[j]));
 }
 return g.edges[i]=out;
}
function connectors(map,g,p,r){
 if(!pointFree(map,p,r))return [];
 const cx=clamp(Math.round((p.x-g.margin)/g.dx),0,g.nx-1),cy=clamp(Math.round((p.y-g.margin)/g.dy),0,g.ny-1),out=[];
 // Expand the connection window if an obstructed/slender corner has no nearest node.
 for(const reach of [2,4,7]){
  for(let y=Math.max(0,cy-reach);y<=Math.min(g.ny-1,cy+reach);y++)for(let x=Math.max(0,cx-reach);x<=Math.min(g.nx-1,cx+reach);x++){
   const i=y*g.nx+x;if(g.free[i]&&clearSegment(map,p,g.nodes[i],r))out.push([i,dist(p,g.nodes[i])]);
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
 const g=getGrid(map,r),starts=connectors(map,g,start,clearance),ends=connectors(map,g,goal,clearance);
 if(!starts.length)return goal;
 // Routes are synchronous. Reuse the per-grid search buffers without
 // retaining any previous goal or path after the next reset.
 const n=g.nodes.length;
 const {cost,prev,closed,h,queue,end}=g.search??={cost:new Float64Array(n),prev:new Int32Array(n),
  closed:new Uint8Array(n),h:new Float64Array(n),end:new Uint8Array(n),queue:new MinHeap()};
 cost.fill(Infinity);prev.fill(-1);closed.fill(0);queue.length=0;end.fill(0);
 for(const [id] of ends)end[id]=1;
 const heuristic=i=>(h[i]=dist(g.nodes[i],goal));
 for(const [i,c] of starts){cost[i]=c;queue.push(i,c+heuristic(i));}
 let best=-1,bestDist=Infinity;
 while(queue.length){
  const i=queue.pop();if(closed[i])continue;closed[i]=1;
  if(h[i]<bestDist){best=i;bestDist=h[i];}
  // A* stops once a node with unobstructed connection to goal is reached.
  if(end[i]){best=i;break;}
  const edges=links(map,g,i,r);
  for(let k=0;k<edges.length;k+=2){
   const j=edges[k];
   if(closed[j])continue;
   const v=cost[i]+edges[k+1];
   if(v+EPS<cost[j]){
    if(cost[j]===Infinity)heuristic(j);
    cost[j]=v;prev[j]=i;queue.push(j,v+h[j]);
   }
  }
 }
 if(best<0)return goal;
 let first=goal;
 for(let at=best;at!==-1;at=prev[at]){
  first=g.nodes[at];
  if(dist(start,first)>2&&clearSegment(map,start,first,clearance))break;
 }
 return first;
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
  for(let at=0;at<queue.length;at++){
   const edges=links(map,g,queue[at],r);
   for(let k=0;k<edges.length;k+=2){
    const j=edges[k];
    if(!seen[j]){seen[j]=1;queue.push(j);}
   }
  }
  const group=[i];assigned.add(i);
  for(let j=i+1;j<starts.length;j++){
    if(assigned.has(j))continue;
    if(starts[j].some(([k])=>seen[k])||travelClear(map,map.spawns[i],map.spawns[j],r-.025)){group.push(j);assigned.add(j);}
  }
  groups.push(group);
 }
 return {connected:groups.length===1,groups:groups.map(a=>a.map(x=>x+1))};
}

// Reuse the same obstacle graph as the bots for objectives and safe spawn sites.
export function reachableSites(map,r){
 const g=getGrid(map,r),seen=new Uint8Array(g.nodes.length),queue=[];
 function visit(i){if(!seen[i]){seen[i]=1;queue.push(i);}}
 for(const [j] of connectors(map,g,map.spawns[0],r))visit(j);
 for(let k=0;k<queue.length;k++){
  const edges=links(map,g,queue[k],r);
  for(let i=0;i<edges.length;i+=2)visit(edges[i]);
 }
 if(!queue.length||map.spawns.some(p=>!connectors(map,g,p,r).some(([i])=>seen[i])))
  throw Error('出生点之间未找到可通行路线。请拓宽通道或更换地图。');
 return queue.map(i=>g.nodes[i]);
}
