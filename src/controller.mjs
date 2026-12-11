import {EMPTY_ACTION,normalizeAction} from './engine.mjs';
import {getAction} from './bots.mjs';
export const DEFAULT_SOURCE = `// API v1: x right, y down, angles in radians.
function decide(state) {
  const {self, opponent, bullets, map, rules} = state;
  const dx = opponent.x - self.x;
  const dy = opponent.y - self.y;
  const angle = Math.atan2(dy, dx);
  // Orbit the opponent and aim independently.
  return {
    moveX: Math.cos(angle + Math.PI / 3),
    moveY: Math.sin(angle + Math.PI / 3),
    aim: angle,
    fire: true
  };
}`;
export class BotController {
  constructor(kind,source,onError=()=>{}){
    this.kind=kind;this.source=source;this.onError=onError;this.action={...EMPTY_ACTION};
    this.ready=kind!=='custom';this.failed=false;this.pending=false;this.lastTick=-60;this.request=0;
    if(kind==='custom')this.init();
  }
  init(){
    try{
      this.worker=new Worker(new URL('./bot-worker.js',import.meta.url));
      this.worker.onmessage=({data})=>{
        if(data.type==='ready'){clearTimeout(this.timer);this.ready=true;}
        else if(data.type==='action'&&data.requestId===this.request){clearTimeout(this.timer);this.pending=false;this.action=normalizeAction(data.action);}
        else if(data.type==='error')this.fail(data.message);
      };
      this.worker.onerror=e=>this.fail(e.message||'Worker error');
      this.worker.postMessage({type:'init',source:this.source});this.timer=setTimeout(()=>this.fail('初始化超时'),1200);
    }catch(e){this.fail(e.message);}
  }
  fail(message){if(this.failed)return;this.failed=true;this.ready=false;this.action={...EMPTY_ACTION};this.dispose();this.onError(message);}
  decide(state){
    if(this.failed)return EMPTY_ACTION;
    if(this.kind!=='custom'){
      if(state.tick-this.lastTick>=6){this.action=getAction(this.kind,state);this.lastTick=state.tick;}return this.action;
    }
    if(this.ready&&!this.pending&&state.tick-this.lastTick>=6){
      this.pending=true;this.lastTick=state.tick;
      this.worker.postMessage({type:'decide',requestId:++this.request,state});
      this.timer=setTimeout(()=>this.fail('单次决策超过 150ms，已停止该算法'),150);
    }
    return this.action;
  }
  dispose(){clearTimeout(this.timer);this.worker?.terminate();this.worker=null;this.pending=false;}
}
