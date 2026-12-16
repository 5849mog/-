import {decisionFrame} from './decision-frame.mjs';
import {roundSummary} from './series.mjs';
import {Arena,EMPTY_ACTION,normalizeAction} from './engine.mjs';
/** Synchronous deterministic evaluator. Supports both legacy two-function signature and an array of at least two functions. */
export function simulateMatch(left,right,options={}){
 const decisions=Array.isArray(left)?left:[left,right];
 const {seed=1,rules={},competition=null,decisionTicks=6,map=null,spawnOffset=0}=Array.isArray(left)?(right||{}):options;
 if(decisions.length<(competition?.mode==='survival'?1:2)||decisions.some(d=>typeof d!=='function'))throw new TypeError('At least two synchronous decision functions required');
 if(!Number.isInteger(decisionTicks)||decisionTicks<1)throw new RangeError('Invalid decisionTicks');
 const arena=new Arena({competition,seed,rules,playerCount:decisions.length,map,spawnOffset}),rounds=[];let actions=decisions.map(()=>EMPTY_ACTION);
 while(arena.status!=='matchOver'){
   if(arena.roundTick%decisionTicks===0){
     const frame=decisionFrame(arena);
     actions=decisions.map((decide,i)=>arena.tanks[i].hp>0?normalizeAction(decide(frame(i,decide))):EMPTY_ACTION);
   }
   arena.step(actions);
   if(arena.status!=='running'){
     rounds.push(roundSummary(arena));
     arena.nextRound();
   }
 }
 return {winner:arena.winner,score:[...arena.score],ticks:arena.tick,rounds};
}
