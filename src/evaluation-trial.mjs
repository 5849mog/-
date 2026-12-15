import {Arena,normalizeAction} from './engine.mjs';
import {BotController,DECISION_TICKS} from './controller.mjs';
import {decisionFrame} from './decision-frame.mjs';
import {bots} from './bots.mjs';
import {Recorder} from './replay.mjs';
import {roundSummary} from './series.mjs';
import {timing} from './analysis.mjs';

export const yieldUI=()=>globalThis.scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0));
export async function trial(config,block,offset,signal,background=false){
 const seats=block.ids.map(i=>config.seats[i]);
 const arena=new Arena({seed:block.seed,map:config.maps[block.map].map,spawnOffset:offset,
  playerCount:seats.length,rules:{roundTime:config.seconds,roundsToWin:1,maxRounds:1}});
 const recorder=config.recordReplay?new Recorder(arena):null;
 const cs=seats.map(s=>new BotController(s.kind,s.source));
 const dispose=()=>cs.forEach(c=>c.dispose());
 signal.addEventListener('abort',dispose,{once:true});
 try{
  await Promise.all(cs.map(c=>c.whenReady));
  let start=performance.now(),actions;
  while(arena.status==='running'){
   signal.throwIfAborted();
   if(arena.roundTick%DECISION_TICKS===0){
    const frame=decisionFrame(arena),pending=[];
    actions=[];
    for(let i=0;i<cs.length;i++){
     if(!arena.tanks[i].hp)continue;
     const value=cs[i].requestDecision(frame(i,bots[seats[i].kind]));
     if(value?.then)pending.push(value.then(action=>{actions[i]=action;}));
     else actions[i]=value;
     if(!background&&performance.now()-start>=9){await yieldUI();signal.throwIfAborted();start=performance.now();}
    }
    if(pending.length){await Promise.all(pending);start=performance.now();}
    signal.throwIfAborted();
    // Match the action normalization at the live DecisionGate boundary.
    actions=actions.map(normalizeAction);
    if(cs.some(c=>c.failed))return {failed:cs.flatMap((c,i)=>c.failed?[block.ids[i]]:[])};
    recorder?.capture(arena,actions);
   }
   arena.step(actions);
   if(!background&&arena.status==='running'&&arena.roundTick%DECISION_TICKS===0&&performance.now()-start>=9){await yieldUI();start=performance.now();}
  }
  const r=roundSummary(arena);
  r.times=cs.map(c=>timing(c.samples));
  return {round:r,winner:r.winner,replay:recorder?.data};
 }finally{signal.removeEventListener('abort',dispose);dispose();}
}
