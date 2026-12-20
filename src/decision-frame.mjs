// Built-ins only read their inputs. Reuse a detached snapshot for one decision
// boundary. External code always receives the complete, private API snapshot.
import {bots,RETREAT_RADIUS,TARGET_MARGIN} from './bots.mjs';
const builtins=new Set(Object.values(bots));
export function decisionFrame(arena){
 let state,live,reach,byId;
 return (i,decide)=>{
  if(arena.challenge||arena.competition?.radio||!builtins.has(decide))return arena.snapshot(i);
  if(!state){
   state=arena.snapshot(i);
   live=state.tanks.filter(t=>t.alive);
   if(arena.game)byId=new Map(live.map(t=>[t.id,t]));
   const {tankSpeed,tankRadius}=state.rules;
   reach=Math.max(RETREAT_RADIUS,tankSpeed*.1+2*tankRadius+70);
  }
  // Reserve seats are absent from the public list. Preserve absolute IDs and
  // distant objective holders. Radio-enabled teams use private snapshots above.
  if(byId){
   const self=byId.get(i),allies=[],opponents=[];
   let opponent,best=Infinity;
   for(const t of live){
    if(t.id===i)continue;
    if(t.team===self.team){allies.push(t);continue;}
    opponents.push(t);
    const d=Math.hypot(t.x-self.x,t.y-self.y);
    if(d<best){opponent=t;best=d;}
   }
   return {...state,self,allies,opponents,opponent};
  }
  const self=state.tanks[i];
  let opponents=[],opponent,best=Infinity;
  for(const t of live){
   if(t.id===i)continue;
   const dx=t.x-self.x,dy=t.y-self.y;
   if(Math.abs(dx)>reach||Math.abs(dy)>reach)continue;
   opponents.push(t);
   const d=Math.hypot(dx,dy);
   if(d<best){opponent=t;best=d;}
  }
  // A distant rival can still be the best target. Preserve seat order for ties.
  if(best+TARGET_MARGIN>reach){
   opponents=live.filter(t=>t.id!==i);
   best=Infinity;
   for(const t of opponents){
    const d=Math.hypot(t.x-self.x,t.y-self.y);
    if(d<best){opponent=t;best=d;}
   }
  }
  return {...state,self,opponents,opponent};
 };
}
