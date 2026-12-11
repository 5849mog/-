import {Arena,EMPTY_ACTION,normalizeAction} from './engine.mjs';
/** Synchronous deterministic evaluator. Supports both legacy two-function signature and an array of 2–5 functions. */
export function simulateMatch(left,right,options={}){
 const decisions=Array.isArray(left)?left:[left,right];
 const {seed=1,rules={},decisionTicks=6,map=null,spawnOffset=0}=Array.isArray(left)?(right||{}):options;
 if(decisions.length<2||decisions.length>5||decisions.some(d=>typeof d!=='function'))throw new TypeError('2–5 synchronous decision functions required');
 if(!Number.isInteger(decisionTicks)||decisionTicks<1)throw new RangeError('Invalid decisionTicks');
 const arena=new Arena({seed,rules,playerCount:decisions.length,map,spawnOffset}),rounds=[];let actions=decisions.map(()=>EMPTY_ACTION);
 while(arena.status!=='matchOver'){
   if(arena.roundTick%decisionTicks===0)actions=decisions.map((decide,i)=>arena.tanks[i].hp>0?normalizeAction(decide(arena.snapshot(i))):EMPTY_ACTION);
   arena.step(actions);
   if(arena.status!=='running'){
     rounds.push({round:arena.round,seed:arena.map.seed,winner:arena.roundWinner,ticks:arena.roundTick,hp:arena.tanks.map(t=>t.hp),shots:arena.tanks.map(t=>t.shots),hits:arena.tanks.map(t=>t.hits),kills:arena.tanks.map(t=>t.kills)});
     arena.nextRound();
   }
 }
 return {winner:arena.winner,score:[...arena.score],ticks:arena.tick,rounds};
}
