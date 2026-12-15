import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import {strict as assert} from 'node:assert';
import {workerFactory} from './eval-node.mjs';
import {evaluate,validEvaluation} from '../src/evaluation.mjs';
import {Library} from '../src/storage.mjs';
import {PRESETS} from '../src/maps.mjs';
import {BOT_NAMES} from '../src/bots.mjs';

const seats=Object.keys(BOT_NAMES).map(key=>({key,kind:key,name:BOT_NAMES[key]}));
const maps=PRESETS.map(m=>({key:m.id,name:m.name,map:m.id==='classic'?null:m}));
let reference;
for(const parallel of [1,2,4]){
 const db=new Library({getItem(){return this.text;},setItem(k,s){this.text=s;}});
 const start=performance.now(),games=[];
 for(const type of ['duel','melee']){
  const result=await evaluate({type,seats,maps,cycles:3,seed:5849,seconds:30,parallel},{
   workerFactory,onParallelism:n=>assert.equal(n,parallel),
   onGame:game=>{
    db.recordMatch(game);
    const {id,evaluationId,rounds,...meta}=game;
    games.push({type,num:Number(id.split('-').at(-1)),meta,rounds:rounds.map(({times,...r})=>r)});
   }
  });
  assert.ok(validEvaluation(result));assert.equal(result.excluded,0);db.saveEvaluation(result);
 }
 const ms=performance.now()-start;
 games.sort((a,b)=>a.type.localeCompare(b.type)||a.num-b.num);
 const hash=createHash('sha256').update(JSON.stringify(games)).digest('hex');
 reference??=hash;assert.equal(hash,reference);
 console.log(parallel+' 路 · '+games.length+' 局 · '+(ms/1000).toFixed(2)+' 秒 · '+(games.length*1000/ms).toFixed(1)+' 局/秒 · '+hash.slice(0,16));
}
