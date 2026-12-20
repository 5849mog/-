import {tacticalData,usesPro} from './pro.mjs';
import {decisionFrame} from './decision-frame.mjs';
import {EMPTY_ACTION,normalizeAction} from './engine.mjs';
import {bots,getAction} from './bots.mjs';
export const DECISION_TICKS=6;
export const DECISION_TIMEOUT=150;
export const DEFAULT_SOURCE = `function decide(state) {
  const {self, opponent} = state;
  const angle = Math.atan2(opponent.y-self.y, opponent.x-self.x);
  return {moveX:Math.cos(angle),moveY:Math.sin(angle),aim:angle,fire:true};
}`;
/** One worker per custom seat. Every request resolves, including timeout and cancellation. */
export class BotController {
  constructor(kind,source,onError=()=>{},{workerFactory=()=>new Worker(new URL('./bot-worker.js'+new URL(import.meta.url).search,import.meta.url)),timeout=DECISION_TIMEOUT}={}){
    this.kind=kind;this.source=source;this.onError=onError;this.timeout=timeout;
    this.pro=kind==='custom'&&usesPro(source);
    this.ready=kind!=='custom';this.failed=false;this.disposed=false;this.request=0;this.pending=null;this.lastElapsed=0;this.maxElapsed=0;this.decisions=0;this.samples=[];
    this.whenReady=new Promise(resolve=>{this.resolveReady=resolve;});
    if(kind!=='custom')this.resolveReady(true);else this.init(workerFactory);
  }
  init(factory){
    try{
      this.worker=factory();
      this.worker.onmessage=({data})=>{
        if(this.disposed||this.failed||!data||typeof data!=='object')return;
        if(data.type==='ready'&&!this.ready){clearTimeout(this.timer);this.ready=true;this.resolveReady(true);}
        else if(data.type==='action'&&this.pending&&data.requestId===this.pending.id){
          const value=data.action;
          if(!value||typeof value!=='object'||Array.isArray(value))return this.fail('decide 必须返回动作对象');
          this.settle(normalizeAction(value));
        }else if(data.type==='error'&&(!this.ready||this.pending&&data.requestId===this.pending.id))this.fail(String(data.message||'算法错误'));
      };
      this.worker.onerror=e=>this.fail(e.message||'Worker error');
      this.worker.onmessageerror=()=>this.fail('Worker 消息无法解析');
      this.worker.postMessage({type:'init',source:this.source});
      if(!this.ready&&!this.failed)this.timer=setTimeout(()=>this.fail('初始化超时'),1200);
    }catch(e){this.fail(e.message);}
  }
  settle(action){
    clearTimeout(this.timer);
    if(!this.pending)return;
    const p=this.pending;this.pending=null;
    this.lastElapsed=performance.now()-p.started;this.maxElapsed=Math.max(this.maxElapsed,this.lastElapsed);this.decisions++;this.samples.push(this.lastElapsed);
    p.resolve(action);
  }
  fail(message){
    if(this.failed||this.disposed)return;
    this.failed=true;this.ready=false;this.resolveReady(false);
    this.settle(EMPTY_ACTION);this.worker?.terminate();this.worker=null;clearTimeout(this.timer);
    this.onError(String(message).slice(0,300));
  }
  requestDecision(state){
    if(this.failed||this.disposed)return EMPTY_ACTION;
    if(this.kind!=='custom'){
      const start=performance.now();
      try{const action=getAction(this.kind,state);this.lastElapsed=performance.now()-start;this.maxElapsed=Math.max(this.maxElapsed,this.lastElapsed);this.decisions++;this.samples.push(this.lastElapsed);return action;}
      catch(error){this.fail(error.message);return EMPTY_ACTION;}
    }
    if(!this.ready)return this.whenReady.then(ok=>ok?this.requestDecision(state):EMPTY_ACTION);
    if(this.pending)return this.pending.promise;
    const id=++this.request;
    let resolve;const promise=new Promise(r=>resolve=r);
    this.pending={id,resolve,promise,started:performance.now()};
    try{
      // One controller per match and seat. A relay reserve can start well after tick 0.
      state={...state,reset:this.decisions===0};
      if(this.pro)state.pro=tacticalData(state);
      this.worker.postMessage({type:'decide',requestId:id,state});
      if(this.pending)this.timer=setTimeout(()=>this.fail('单次决策超过 '+this.timeout+'ms，已停止该算法'),this.timeout);
    }catch(error){this.fail(error.message);}
    return promise;
  }
  dispose(){if(this.disposed)return;this.disposed=true;this.ready=false;this.resolveReady(false);this.settle(EMPTY_ACTION);this.worker?.terminate();this.worker=null;clearTimeout(this.timer);}
}
/**
 * Same simulation-tick barrier for all AI seats. A slow worker can slow down
 * real-time playback, but never causes skipped decisions or stale commands.
 */
export class DecisionGate {
  constructor(controllers,{decisionTicks=DECISION_TICKS}={}){this.controllers=controllers;this.decisionTicks=decisionTicks;this.generation=0;this.key=null;this.actions=[];this.waiting=0;this.frame=null;}
  reset(){this.generation++;this.key=null;this.actions=[];this.waiting=0;this.frame=null;}
  poll(arena,deadline=Infinity){
    const key=arena.round+':'+Math.floor(arena.roundTick/this.decisionTicks);
    if(this.key!==key){
      this.key=key;this.generation++;this.waiting=0;this.actions=this.controllers.map(()=>EMPTY_ACTION);
      this.next=0;this.frame=decisionFrame(arena);
    }
    // Dispatch large rosters across frames while simulation time stays frozen.
    const generation=this.generation;
    while(this.next<this.controllers.length){
        if(performance.now()>=deadline)return null;
        const i=this.next++;
        const controller=this.controllers[i];
        if(!controller||controller.failed||arena.tanks[i].hp<=0)continue;
        try{
          const decide=controller instanceof BotController?bots[controller.kind]:undefined;
          const result=controller.requestDecision(this.frame(i,decide));
          if(result&&typeof result.then==='function'){
            this.waiting++;
            const complete=value=>{if(this.generation!==generation)return;this.actions[i]=normalizeAction(value);this.waiting--;};
            Promise.resolve(result).then(complete,()=>complete(EMPTY_ACTION));
          }else this.actions[i]=normalizeAction(result);
        }catch{this.actions[i]=EMPTY_ACTION;}
    }
    this.frame=null;
    return this.waiting?null:this.actions;
  }
}
