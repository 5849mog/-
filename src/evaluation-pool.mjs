import {trial,yieldUI} from './evaluation-trial.mjs';

const supported=()=>typeof globalThis.Worker==='function'&&typeof globalThis.Worker.prototype?.addEventListener==='function';
const createWorker=()=>new Worker(new URL('./evaluation-worker.mjs'+new URL(import.meta.url).search,import.meta.url),{type:'module'});

export function parallelism(config,total,cores=globalThis.navigator?.hardwareConcurrency??4){
 const {seats,type,parallel}=config;
 const width=type==='duel'?2:seats.length;
 const custom=Math.min(width,seats.filter(s=>s.kind==='custom').length);
 const budget=Math.max(1,Math.floor(Number(cores)||4)-1);
 const auto=Math.min(4,Math.max(1,Math.floor(budget/(1+custom))));
 const requested=Number(parallel);
 // Limit the number of simultaneous games, never the seats within a game.
 const cap=Math.max(1,Math.min(8,Math.floor(16/Math.max(1,custom)),Math.floor(64/width)));
 return Math.min(total,cap,Number.isInteger(requested)&&requested>0?requested:auto);
}
export function plannedConcurrency(config,total){
 return supported()?parallelism(config,total):1;
}

// The main thread is the sole owner of aggregate scores and persisted data.
function openLane(factory,needsNested){
 const worker=factory();
 let rejectJob,resolveJob,closed=false,started=false;
 const ready=new Promise((resolve,reject)=>{resolveJob=resolve;rejectJob=reject;});
 const dispose=(reason=new Error('评测线程已关闭'))=>{
  if(closed)return;
  closed=true;clearTimeout(timer);worker.terminate();rejectJob?.(reason);resolveJob=rejectJob=null;
 };
 const timer=setTimeout(()=>dispose(new Error('评测线程启动超时')),6000);
 worker.onerror=e=>{e.preventDefault?.();dispose(new Error(e.message||'评测线程启动失败'));};
 worker.onmessageerror=()=>dispose(new Error('评测数据传输失败'));
 worker.onmessage=({data})=>{
  if(closed)return;
  if(!started){
   if(!data?.ready||needsNested&&!data.nested)return dispose(new Error('浏览器不支持此评测线程'));
   clearTimeout(timer);started=true;resolveJob();return;
  }
  if(data.error||!data.result)return dispose(new Error(data.error||'缺少评测结果'));
  resolveJob(data.result);resolveJob=rejectJob=null;
 };
 return {ready,dispose,run(config,block,offset){
  if(closed)throw new Error('评测线程不可用');
  const plan={seats:block.ids.map(i=>config.seats[i]),maps:[config.maps[block.map]],
   seconds:config.seconds,recordReplay:config.recordReplay};
  const local={map:0,seed:block.seed,ids:plan.seats.map((_,i)=>i)};
  return new Promise((resolve,reject)=>{
   resolveJob=resolve;rejectJob=reject;
   worker.postMessage({config:plan,block:local,offset});
  }).then(result=>result.failed?{failed:result.failed.map(i=>block.ids[i])}:result);
 }};
}

export async function runSchedule(config,blocks,options){
 const {signal,total,run,workerFactory,onParallelism,beforeGame,isPaused,cycleSize,publish}=options;
 const lanes=[],idle=[],pending=new Set();
 let failure,number=0;
 const close=()=>{for(const lane of lanes)lane.dispose(signal.reason);};
 const abort=()=>close();
 signal.throwIfAborted();
 signal.addEventListener('abort',abort,{once:true});
 try{
  const target=parallelism(config,total);
  if(run===trial&&target>1&&(workerFactory||supported())){
   try{
    const custom=config.seats.some(s=>s.kind==='custom');
    for(let i=0;i<target;i++)lanes.push(openLane(workerFactory??createWorker,custom));
    await Promise.all(lanes.map(l=>l.ready));
    idle.push(...lanes);
   }catch{
    close();signal.throwIfAborted();
    await Promise.allSettled(lanes.map(l=>l.ready));
   }
  }
  const background=!!idle.length;
  if(!background)idle.push({run});
  onParallelism?.(idle.length);
  function check(){
   if(failure)throw failure;
   signal.throwIfAborted();
  }
  // Keep at most one outstanding job per lane. A fast game can settle
  // immediately even while an earlier scheduled game is still running.
  function launch(lane,block,offset,id){
   const task=Promise.resolve(lane.run(config,block,offset,signal)).then(result=>{
    check();publish(block,offset,id,result);
   }).catch(error=>{failure??=error;close();}).finally(()=>{pending.delete(task);idle.push(lane);});
   pending.add(task);
  }
  for(const block of blocks){
   for(let offset=0;offset<block.ids.length;offset++){
    if(!idle.length)await Promise.race(pending);
    check();
    if(isPaused?.()){await Promise.all(pending);check();}
    if(beforeGame){
     await beforeGame({map:block.map,seed:block.seed,offset,ids:block.ids});
     check();
    }
    launch(idle.pop(),block,offset,++number);
    if(number%cycleSize===0||!background){
     await Promise.all(pending);check();
     if(number<total&&!background)await yieldUI();
    }
   }
  }
 }finally{
  signal.removeEventListener('abort',abort);close();
 }
}
