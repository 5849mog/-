// Exercise the browser's real worker entry points in Node, with trusted fixtures only.
import {Worker as Thread,parentPort,workerData,isMainThread} from 'node:worker_threads';

export class LocalWorker{
 constructor(url){
  this.thread=new Thread(new URL(import.meta.url),{workerData:url.href});
  this.thread.on('message',data=>this.onmessage?.({data}));
  this.thread.on('error',error=>this.onerror?.(error));
 }
 postMessage(message){this.thread.postMessage(message);}
 terminate(){return this.thread.terminate();}
}
export const workerFactory=()=>new LocalWorker(new URL('../src/evaluation-worker.mjs',import.meta.url));
if(!isMainThread){
 globalThis.self=globalThis;
 globalThis.postMessage=data=>parentPort.postMessage(data);
 if(workerData.endsWith('evaluation-worker.mjs'))globalThis.Worker=LocalWorker;
 await import(workerData);
 parentPort.on('message',data=>self.onmessage({data}));
}
