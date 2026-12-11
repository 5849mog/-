import {Arena,EMPTY_ACTION,normalizeAction} from './engine.mjs';
/**
 * Synchronous offline evaluation; decisions use exactly the same snapshot cadence.
 * Caller must supply trusted functions. No wall clock scheduling or DOM.
 */
export function simulateMatch(left,right,{seed=1,rules={},decisionTicks=6}={}){
 if(typeof left!=='function'||typeof right!=='function')throw new TypeError('Two synchronous decision functions are required');
 if(!Number.isInteger(decisionTicks)||decisionTicks<1)throw new RangeError('Invalid decisionTicks');
 const arena=new Arena({seed,rules}),rounds=[];let actions=[EMPTY_ACTION,EMPTY_ACTION];
 while(arena.status!=='matchOver'){
   if(arena.roundTick%decisionTicks===0)actions=[left,right].map((decide,i)=>normalizeAction(decide(arena.snapshot(i))));
   arena.step(actions);
   if(arena.status!=='running'){
     rounds.push({round:arena.round,seed:arena.map.seed,winner:arena.roundWinner,ticks:arena.roundTick,hp:arena.tanks.map(t=>t.hp),shots:arena.tanks.map(t=>t.shots),hits:arena.tanks.map(t=>t.hits)});
     arena.nextRound();
   }
 }
 return {winner:arena.winner,score:[...arena.score],ticks:arena.tick,rounds};
}
