import test from 'node:test';
import assert from 'node:assert/strict';
import {allocateSeats,planCounts,validAllocation} from '../src/allocation.mjs';
import {Library,validateBackup} from '../src/storage.mjs';

const entries=[{key:'pursuit',count:2},{key:'bank',count:null},{key:'custom:x',count:null}];
test('fixed and automatic counts fill all active AI seats, with stable remainder distribution',()=>{
 assert.deepEqual([...planCounts(entries,9).values()],[2,4,3]);
 assert.deepEqual([...planCounts(entries,10).values()],[2,4,4]);
 assert.deepEqual([...planCounts([{key:'bank',count:null}],1000).values()],[1000]);
 assert.throws(()=>planCounts([],10));
 for(const count of [0,-1,1.5,NaN,Infinity,11,9])assert.throws(()=>planCounts([{key:'bank',count}],10));
 assert.throws(()=>planCounts(entries,3));
});

test('all layouts preserve the player, inactive tail and original input',()=>{
 const seats=Object.freeze(['bank','human','guard','guard','guard','guard','guard','bank','pursuit']);
 const apply=order=>allocateSeats(seats,8,{order,entries});
 assert.deepEqual(apply('cycle'),['pursuit','human','bank','custom:x','pursuit','bank','custom:x','bank','pursuit']);
 const grouped=['pursuit','human','pursuit','bank','bank','bank','custom:x','custom:x','pursuit'];
 assert.deepEqual(apply('group'),grouped);
 const shuffled=apply('shuffle');
 assert.equal(shuffled[1],'human');assert.equal(shuffled[8],'pursuit');
 assert.deepEqual(shuffled.sort(),grouped.sort());
});

test('full backup round trips the last applied plan and validates custom references',()=>{
 const storage=()=>({getItem(){return this.s;},setItem(k,s){this.s=s;}});
 const a=new Library(storage()),b=new Library(storage());
 a.saveAlgorithm({id:'x',name:'test',source:'function decide(){return {}}'});
 const allocation={order:'shuffle',entries};
 const seats=allocateSeats(Array(50).fill('bank'),50,allocation);
 a.settings({playerCount:50,seats,allocation});
 b.import(JSON.parse(a.export()));
 assert.equal(b.export(),a.export());
 const broken=JSON.parse(a.export());
 broken.settings.allocation.entries[2].key='custom:missing';
 assert.throws(()=>validateBackup(broken),/分配/);
 for(const key of ['human','unknown','pursuit'])assert.equal(validAllocation({...allocation,entries:[entries[0],{key,count:null}]},[]),false);
});
