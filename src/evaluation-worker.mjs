// One worker runs one full game at a time. Each custom controller still
// creates its own isolated bot-worker and is disposed at the game boundary.
import {trial} from './evaluation-trial.mjs';

self.onmessage=async({data})=>{
 const {config,block,offset}=data;
 try{
  const result=await trial(config,block,offset,new AbortController().signal,true);
  self.postMessage({result});
 }catch(e){self.postMessage({error:e.message||String(e)});}
};
self.postMessage({ready:true,nested:typeof Worker==='function'});
