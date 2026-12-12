import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,DT} from '../src/engine.mjs';
import {blankMap} from '../src/maps.mjs';
import {roundSummary} from '../src/series.mjs';
import {performanceRows,roundCsvRows,percent,orderedSeats} from '../src/performance.mjs';
import {Library} from '../src/storage.mjs';
import {csvRows} from '../src/algorithm-source.mjs';
import {simulateMatch} from '../src/simulate.mjs';

const round={round:1,seed:0,winner:0,ticks:600,hp:[2,0,1],shots:[6,1,1],hits:[4,1,0],kills:[1,0,0],
 distance:[210.3,9,0],impacts:[[30,1,0,0],[60,0,1,0],[120,0,1,2],[300,0,1,1],[400,0,2,0],[530,2,2,1]]};
const match={map:'test',seats:['=A','B','C'].map(name=>({key:'bank',name})),score:[1,0,0],winner:0,rounds:[round]};

test('per-seat report separates self damage, opponent hits, ricochets and survival time',()=>{
 const [a,b,c]=performanceRows([round]);
 assert.deepEqual(a.against,[0,3,1]);assert.deepEqual(b.against,[1,0,0]);
 assert.equal(a.bank,2);assert.equal(a.received,1);assert.equal(a.net,3);
 assert.equal(b.alive,5);assert.equal(b.survival,50);assert.equal(b.first,.5);
 assert.equal(c.alive,10);assert.equal(c.received,2);assert.equal(c.self,1);
 assert.equal(c.net,-2);assert.equal(c.bank,0);assert.equal(c.first,null);
 assert.equal(percent(c.accuracy),'0%');assert.equal(percent(a.accuracy),'66.7%');
});
test('multi-round rates weight actual attempts and durations and maintain seat identity',()=>{
 const second={...round,round:2,ticks:1200,shots:[4,9,0],hits:[0,0,0],hp:[3,3,3],kills:[0,0,0],winner:null,impacts:[]};
 const [a,b]=performanceRows([round,second]);
 assert.equal(a.accuracy,40);assert.equal(a.wins,1);assert.equal(b.accuracy,10);
 assert.equal(b.alive,25);assert.equal(percent(b.survival),'83.3%');
 assert.equal(a.distance,420.6);assert.equal(a.first,null);assert.equal(a.hp,null);
});
test('real engine excludes overkill, counts simultaneous elimination, and resets at the next round',()=>{
 const a=new Arena({map:blankMap(),rules:{health:1}});
 for(const [id,owner,to] of [[1,0,1],[2,1,0],[3,0,1]]){
  const t=a.tanks[to];a.bullets.push({id,owner,x:t.x-22,y:t.y,vx:345,vy:0,bounces:1,life:1});
 }
 a.step();const r=roundSummary(a);
 assert.deepEqual(r.impacts,[[1,0,1,1],[1,1,0,1]]);
 assert.deepEqual(r.kills,[1,1]);assert.equal(r.winner,null);
 assert.equal(performanceRows([r])[0].alive,DT);
 a.nextRound();assert.deepEqual(a.impacts,[]);assert.equal(r.impacts.length,2);
});
test('movement counts actual displacement after wall clipping, without changing bot snapshots',()=>{
 const a=new Arena({map:blankMap()});
 a.tanks[0].x=a.rules.tankRadius;
 for(let i=0;i<60;i++)a.step([{moveX:-1},{moveY:-1}]);
 assert.deepEqual(roundSummary(a).distance,[0,152]);
 assert.equal('distance' in a.snapshot(0).self,false);
 assert.equal('impacts' in a.snapshot(0),false);
});
test('offline matches generate the same report and distinguish zero accuracy from no attempts',()=>{
 const result=simulateMatch([()=>({fire:true}),()=>({})],{rules:{roundTime:DT,maxRounds:1}});
 assert.deepEqual(result.rounds[0].impacts,[]);
 assert.deepEqual(performanceRows(result.rounds).map(p=>p.accuracy),[0,null]);
});
test('new metrics survive full backup, invalid impact records cannot overwrite it',()=>{
 const device=()=>({getItem(){return this.text;},setItem(_,s){this.text=s;}});
 const source=new Library(device());source.recordMatch(match);
 const file=source.export(),storage=device(),dest=new Library(storage);
 dest.import(JSON.parse(file));assert.equal(new Library(storage).export(),file);
 assert.deepEqual(dest.data.history[0].rounds[0].impacts,round.impacts);
 const invalid=JSON.parse(file);invalid.history[0].rounds[0].impacts[0][1]=99;
 assert.throws(()=>dest.import(invalid));assert.equal(dest.export(),file);
});
test('CSV has one row per seat per round, safely escapes names, leaves unavailable data blank',()=>{
 const {distance,impacts,...legacy}=round;
 const rows=roundCsvRows({...match,rounds:[round,legacy]});
 assert.equal(rows.length,7);assert.ok(rows.every(r=>r.length===rows[0].length));
 assert.equal(rows[2][16],5);assert.equal(rows[4][16],'');
 assert.ok(csvRows(rows).includes('"\'=A"'));
 assert.equal(performanceRows([legacy])[0].net,undefined);
});
test('one assist per rival regardless of repeated hits, none on self-elimination',()=>{
 const r={...round,hp:[3,0,3],shots:[2,0,1],hits:[2,0,1],kills:[0,0,1],
  impacts:[[1,0,1,0],[2,0,1,0],[3,2,1,0]],failedSeats:[1]};
 const rows=performanceRows([r]);
 assert.deepEqual(rows.map(p=>p.assists),[1,0,0]);assert.equal(rows[1].failed,true);
 r.impacts[2]=[3,1,1,1];r.hits[2]=0;r.kills[2]=0;
 assert.deepEqual(performanceRows([r]).map(p=>p.assists),[0,0,0]);
});

test('report orders keep ties stable, signed numbers numeric and missing values last',()=>{
 const values=Object.freeze([null,0,-1,10,2,0,-8,undefined]);
 assert.deepEqual(orderedSeats(values),[3,4,1,5,2,6,0,7]);
 assert.deepEqual(orderedSeats(values,'asc'),[6,2,1,5,4,3,0,7]);
 assert.deepEqual(orderedSeats(values,'seat'),[0,1,2,3,4,5,6,7]);
 assert.deepEqual(orderedSeats([null,null,null]),[0,1,2]);
});

test('per-algorithm comparisons weight attempts, normalize seat counts and distinguish identically named bots',async()=>{
 const {algorithmRows,seriesCsvRows}=await import('../src/performance.mjs');
 const seats=['custom:a','custom:a','custom:b'].map(key=>({key,name:'Same name'}));
 const rows=performanceRows([round,round]);
 const [a,b]=algorithmRows(seats,rows,2);
 assert.deepEqual(a.members,[0,1]);
 assert.equal(a.samples,4);
 assert.equal(a.totalHits,10);
 assert.equal(a.totalShots,14);
 assert.equal(a.accuracy,100*10/14);
 assert.equal(a.hits,2.5);
 assert.equal(a.kills,.5);
 assert.equal(a.winRate,50);
 assert.equal(b.samples,2);
 assert.equal(b.winRate,0);
 const csv=seriesCsvRows([match,match]);
 assert.deepEqual(csv.map(r=>r[0]),['场次',1,1,1,2,2,2]);
 assert.deepEqual(csv[1].slice(1),roundCsvRows(match)[1]);
});
