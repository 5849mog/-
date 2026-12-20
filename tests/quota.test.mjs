import test from 'node:test';
import assert from 'node:assert/strict';
import {Library,validateBackup} from '../src/storage.mjs';
import {isPacked,packLocal,unpackLocal} from '../src/local-pack.mjs';
import {ChallengeArena} from '../src/challenge.mjs';
import {challengeRecord} from '../src/challenge-records.mjs';

function device(){
 return {limit:Infinity,value:null,attempts:0,getItem(){return this.value;},setItem(key,value){
  this.attempts++;
  if(value.length>this.limit)throw new DOMException('The quota has been exceeded.','QuotaExceededError');
  this.value=value;
 }};
}
function result(id,interval=1){
 const arena=new ChallengeArena({course:'route',seconds:30});
 const changes=[];
 while(arena.status==='running'){
  const x=Math.floor(arena.tick/interval)%2?1:-1;
  if(arena.tick%interval===0)changes.push([arena.tick,0,x,0]);
  arena.step([{moveX:x}]);
 }
 return {...challengeRecord(arena,[{key:'guard',name:'测试员'}],changes),id};
}
test('second challenge fits a full existing store without losing scores, sources or recordings',()=>{
 const storage=device(),lib=new Library(storage);
 lib.saveAlgorithm({name:'躲避 🏁',source:'// 保留\r\nfunction decide(){return {}}'});
 const first=result('one'),second=result('two');
 lib.recordChallenge(first);
 assert.equal(isPacked(storage.value),false);
 storage.limit=storage.value.length; // Not enough space for even a new summary.
 const stale=new Library(storage);
 lib.recordChallenge(second);
 assert.ok(isPacked(storage.value));
 const reloaded=new Library(storage);
 assert.deepEqual(reloaded.data.challenges,[second,first]);
 assert.deepEqual(reloaded.data.algorithms,stale.data.algorithms);
 assert.throws(()=>stale.settings({seed:5}),/其他页面/);
 reloaded.settings({seed:42});
 const backup=reloaded.export();
 assert.deepEqual(validateBackup(JSON.parse(backup)),reloaded.data);
 assert.equal(new Library(storage).export(),backup);
 const fresh=new Library(device());
 fresh.import(JSON.parse(backup));
 assert.equal(fresh.export(),backup);
});
test('only the new replay is skipped if a score fits and even compressed actions do not',()=>{
 const storage=device(),lib=new Library(storage);
 const first=result('one',10),second=result('two');
 lib.recordChallenge(first);
 const {changes,...summary}=second;
 storage.limit=packLocal(JSON.stringify({...lib.data,challenges:[summary,first]})).length;
 assert.deepEqual(lib.recordChallenge(second),summary);
 assert.deepEqual(new Library(storage).data.challenges,[summary,first]);
 assert.ok(changes.length);
});
test('no space, denied storage and stale retries leave the previous data intact',()=>{
 const storage=device(),lib=new Library(storage);
 lib.settings({seed:11});
 const before=storage.value,entry=result('blocked');
 storage.limit=0;
 assert.throws(()=>lib.recordChallenge(entry),/空间不足/);
 assert.equal(storage.value,before);assert.equal(lib.export(),before);
 let attempts=0;
 storage.setItem=()=>{attempts++;throw new DOMException('denied','SecurityError');};
 assert.throws(()=>lib.recordChallenge(entry),/权限/);
 assert.equal(attempts,1);assert.equal(storage.value,before);assert.equal(lib.export(),before);
 storage.setItem=()=>{storage.value='{}';throw new Error('The quota has been exceeded.');};
 assert.throws(()=>lib.recordChallenge(entry),/其他页面/);
 assert.equal(storage.value,'{}');assert.equal(lib.export(),before);
});
test('packed snapshots handle long overlapping copies, multilingual text and damaged data',()=>{
 const text=JSON.stringify({source:'一🚗é'.repeat(60000),changes:Array.from({length:5000},(_,i)=>[i,i%5,Math.sin(i),Math.cos(i)])});
 const packed=packLocal(text);
 assert.ok(isPacked(packed));
 assert.equal(unpackLocal(packed),text);
 const storage=device();
 for(const damaged of [packed.slice(0,-1),packed+'x','RLZ1:5000000000:abc','RLZ1:11:ƀ']){
  storage.value=damaged;
  const lib=new Library(storage);
  assert.ok(lib.warning);
  assert.throws(()=>lib.settings({seed:1}),/恢复/);
  assert.equal(storage.value,damaged);
 }
});
