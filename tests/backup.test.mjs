import test from 'node:test';
import assert from 'node:assert/strict';
import {Library,STORAGE_KEY} from '../src/storage.mjs';
import {blankMap} from '../src/maps.mjs';

function device(){
 const files=new Map();
 return {getItem:key=>files.get(key),setItem:(key,value)=>files.set(key,value)};
}
function example(){
 const app=new Library(device());
 app.saveAlgorithm({id:'alpha',name:'弧线',author:'A',tags:'🟦,路径',description:'中文策略',
  source:'// 逐字保留\r\nfunction decide(){return {}}\n',games:315,wins:127,favorite:true});
 app.saveAlgorithm({id:'beta',name:'Beta',source:'function decide(){return {aim:0}}'});
 const map=blankMap(1540,988);
 map.walls.push({x:200.25,y:230,w:42,h:140});
 app.saveMap({id:'custom1',map,favorite:true,description:'带小数坐标'});
 const seats=['custom:alpha','custom:beta','pursuit','bank','guard'];
 app.settings({playerCount:5,seats,mapKey:'custom:custom1',seed:'0',speed:'max',batch:'20',roundTime:'150',wins:'5'});
 for(let i=0;i<100;i++)app.recordMatch({
  id:'result-'+i,seed:i,ticks:1000,mapKey:'custom:custom1',map:map.name,roundTime:150,roundsToWin:5,
  spawnOffset:i%5,score:[1,0,0,0,0],winner:0,seats:seats.map(key=>({key,name:key})),
  rounds:[{round:1,seed:i,winner:0,ticks:1000,hp:[2,0,0,0,0],shots:[11,2,0,0,1],hits:[5,1,0,0,0],kills:[3,1,0,0,0]}]
 });
 return app;
}
const source=example();
const file=source.export();
test('full device migration round-trips the complete export after a reload, without re-counting wins',()=>{
 const storage=device(),target=new Library(storage);
 target.import(JSON.parse(file));
 assert.deepEqual(target.data,source.data);
 assert.equal(target.data.history.length,100);
 assert.equal(target.data.algorithms[1].games,415);
 assert.equal(new Library(storage).export(),file);
});
test('full restore replaces conflicts and device-only records and retains archive order',()=>{
 const storage=device(),target=new Library(storage);
 target.saveAlgorithm({id:'alpha',name:'Conflict',source:'different'});
 target.saveMap({id:'other',map:blankMap()});
 target.settings({playerCount:2});
 const data=JSON.parse(file);
 data.history.reverse();
 target.import(data);
 assert.deepEqual(new Library(storage).data,data);
 target.import(data);
 assert.deepEqual(target.data,data);
 target.import(JSON.parse(new Library(device()).export()));
 assert.deepEqual(target.data,new Library(device()).data);
});
test('explicit merge preserves settings and conflicts, refusing overflow without dropping rows',()=>{
 const storage=device(),target=new Library(storage);
 target.saveAlgorithm({id:'alpha',name:'Conflict',source:'different'});
 target.settings({playerCount:2});
 target.import(JSON.parse(file),{mode:'merge'});
 assert.equal(target.data.algorithms[0].name,'Conflict');
 assert.equal(target.data.algorithms.length,2);
 assert.deepEqual(target.data.settings,{playerCount:2});
 const before=storage.getItem(STORAGE_KEY),extra=JSON.parse(file);
 extra.history[0].id='another';
 assert.throws(()=>target.import(extra,{mode:'merge'}),/容量/);
 assert.equal(storage.getItem(STORAGE_KEY),before);
});
test('malformed, partial, duplicated or oversized backups never replace existing storage',()=>{
 const storage=device(),target=new Library(storage);
 target.saveMap({map:blankMap()});
 const before=storage.getItem(STORAGE_KEY);
 for(const mutate of [
  data=>delete data.history,data=>delete data.settings,data=>data.version=3,
  data=>data.maps[0].map.walls[0].w=-1,data=>data.algorithms[0].source='',
  data=>data.algorithms.push(data.algorithms[0]),data=>data.history.push(data.history[0]),
  data=>data.history[1].rounds[0].hp.pop(),data=>data.settings.seats=[null],
  data=>delete data.history[0].rounds,data=>data.maps.pop(),data=>data.algorithms.pop(),
  data=>data.history[2].score.pop(),data=>data.algorithms[0].wins=99999
 ]){
  const data=JSON.parse(file);mutate(data);
  assert.throws(()=>target.import(data));
  assert.equal(storage.getItem(STORAGE_KEY),before);
  assert.equal(target.export(),before);
 }
});
test('quota failure leaves the whole previous library available in memory and on disk',()=>{
 const storage=device(),target=new Library(storage);
 target.settings({seed:'27'});
 const before=target.export();
 storage.setItem=()=>{throw new Error('QuotaExceededError');};
 assert.throws(()=>target.import(JSON.parse(file)),/QuotaExceededError/);
 assert.equal(target.export(),before);
 assert.equal(new Library(storage).export(),before);
});
test('v0.2 backup imports without inventing match details',()=>{
 const old={version:2,algorithms:[],maps:[],settings:{seed:'5849',wins:'3',speed:'1'},
  history:[{id:'old',date:123,map:'经典',score:[2,1],winner:0,seats:[{key:'bank',name:'A'},{key:'guard',name:'B'}]}]};
 const target=new Library(device());
 target.import(old);
 assert.equal(target.data.history[0].id,'old');
 assert.deepEqual(target.data.history[0].rounds,[]);
 assert.deepEqual(target.data.settings,old.settings);
});

test('a stale tab cannot overwrite a newer saved library, including during restore',()=>{
 const storage=device(),active=new Library(storage),stale=new Library(storage);
 active.saveAlgorithm({name:'New',source:'function decide(){}'});
 const before=active.export();
 assert.throws(()=>stale.settings({seed:1}),/其他页面/);
 assert.throws(()=>stale.import(JSON.parse(file)),/其他页面/);
 assert.equal(new Library(storage).export(),before);
});

test('a damaged local JSON file survives incidental writes until explicit recovery',()=>{
 const storage=device();storage.setItem(STORAGE_KEY,'{');
 const app=new Library(storage);
 assert.throws(()=>app.settings({seed:1}),/恢复/);
 assert.equal(storage.getItem(STORAGE_KEY),'{');
 app.import(JSON.parse(file));
 assert.equal(app.export(),file);
 assert.equal(app.warning,'');
});

test('removing referenced library items produces a restorable backup in one write',()=>{
 const app=example();
 app.settings({...app.data.settings,spawnOffset:3,allocation:{order:'cycle',entries:[{key:'custom:alpha',count:null}]}});
 app.remove('algorithms','alpha');
 assert.equal(app.data.settings.seats[0],'bank');
 assert.equal('allocation' in app.data.settings,false);
 app.remove('maps','custom1');
 assert.equal(app.data.settings.mapKey,'classic');
 assert.equal('spawnOffset' in app.data.settings,false);
 const dest=new Library(device());
 dest.import(JSON.parse(app.export()));
 assert.equal(dest.export(),app.export());
 const invalid=JSON.parse(app.export());
 invalid.settings.spawnOffset=invalid.settings.playerCount;
 assert.throws(()=>dest.import(invalid),/设置/);
});
