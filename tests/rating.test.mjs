import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleLabel,compareRatings,criteria,historyRatings,mapSensitivity,roundPoints,scoreRounds} from '../src/rating.mjs';
import {identity} from '../src/analysis.mjs';
import {algorithmRows,performanceRows,roundCsvRows} from '../src/performance.mjs';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' != '+b);
const win={ticks:120,winner:0,hp:[3,0],shots:[3,3],hits:[3,0],kills:[1,0],
 distance:[20,50],impacts:[[10,0,1,0],[45,0,1,0],[120,0,1,0]]};
const draw={ticks:120,winner:null,hp:[3,3],shots:[0,0],hits:[0,0],kills:[0,0],distance:[1,80],impacts:[]};
const seats=[{key:'a',name:'A'},{key:'b',name:'B'}];

test('the full 0–100 range is attainable and a tied silent game is neutral',()=>{
 const max=criteria.map(c=>c[1]);
 assert.deepEqual(roundPoints(win),[max,max.map(()=>0)]);
 assert.deepEqual(scoreRounds([win]).map(p=>p.index),[100,0]);
 assert.deepEqual(scoreRounds([draw]).map(p=>p.index),[50,50]);
 assert.deepEqual(scoreRounds([win,draw]).map(p=>p.index),[75,25]);
 assert.deepEqual(roundPoints({...win,distance:[1000,0],times:[[80,900],[10,4]],ticks:900}),roundPoints(win));
 const csv=roundCsvRows({seats,rounds:[win]});
 assert.deepEqual(csv[1].slice(-6),[100,...max]);
});

test('single-shot accuracy is shrunk toward the pooled rate and self damage lowers net',()=>{
 const one={...draw,winner:0,hp:[3,2],shots:[1,3],hits:[1,0],impacts:[[1,0,1,0]]};
 close(roundPoints(one)[0][4],3.75);
 const self={...one,hp:[2,2],winner:null,impacts:[[1,0,1,0],[2,0,0,1]],shots:[2,3]};
 assert.ok(roundPoints(self)[0][2]<roundPoints(one)[0][2]);
});

test('failed rounds and old incomplete records supply no evidence',()=>{
 const failed={...win,failedSeats:[1]},old={...win,impacts:undefined};
 assert.deepEqual(scoreRounds([]),[]);
 assert.deepEqual(scoreRounds([failed,old,{...win,ticks:0}])[0],{rated:0,index:null,points:null});
 assert.deepEqual(scoreRounds([draw,failed,old]),scoreRounds([draw]));
 assert.equal(performanceRows([failed])[0].index,null);
 const mixed=performanceRows([draw,failed,old]);
 assert.equal(mixed[0].rated,1);
 assert.equal(algorithmRows(seats,mixed,3)[0].index,50);
 assert.equal(roundCsvRows({seats,rounds:[old]})[1].at(-6),'');
});

test('large fields match direct pair comparisons, including ties and capped margins',()=>{
 for(const n of [2,3,5,32,513]){
  const items=Array.from({length:n},(_,i)=>i);
  const hp=items.map(i=>i%4),hits=items.map(i=>(7*i)%9),kills=items.map(i=>i%3);
  const shots=hits.map((h,i)=>h+3+i%7);
  const places=items.map(i=>({rank:n-i,assists:i%2}));
  const points=roundPoints({hp,hits,kills,shots,ticks:1,impacts:[],distance:hp,winner:n-1},places);
  const fields=[items.map(i=>hits[i]+hp[i]-3),items.map(i=>kills[i]+places[i].assists*.5),items.map(i=>hits[i]/shots[i])];
  for(const i of items){
   fields.forEach((v,k)=>{
    const d=v.reduce((a,x)=>a+Math.min(1,Math.max(-1,(v[i]-x)/[6,1,1][k])),0);
    close(points[i][k+2],(.5+.5*d/(n-1))*criteria[k+2][1]);
   });
  }
  criteria.forEach(([,max],j)=>close(points.reduce((a,p)=>a+p[j],0)/n,max/2));
 }
});

test('history averages repeated setups, isolates revisions and excludes mirror-only matches',()=>{
 const match={seats,mapKey:'x',seed:12,rounds:[win]};
 const reverse={...match,seats:[...seats].reverse(),seed:13};
 const v2={...match,seats:[{...seats[0],revision:2},seats[1]]};
 const mirror={...match,mapKey:'other',seats:[seats[0],seats[0]]};
 const ratings=historyRatings([...Array(10).fill(match),reverse,v2,mirror]);
 const a=ratings.get(identity(seats[0]));
 assert.equal(a.samples,2);assert.equal(a.maps,1);assert.equal(a.index,50);
 assert.equal(ratings.get(identity(v2.seats[0])).index,100);
 assert.equal(historyRatings([mirror]).size,0);
 const group=algorithmRows(mirror.seats,performanceRows([win]),1)[0];
 assert.equal(group.rated,1);assert.equal(group.index,50);
});

test('leave-one-map-out range uses actual valid game counts',()=>{
 const report={maps:[[2,30],[4,60],[2,90],[0,null]].map(([games,index])=>({results:[{games,index}]}))};
 assert.deepEqual(mapSensitivity(report,0),[50,70]);
 assert.equal(mapSensitivity({maps:report.maps.slice(0,1)},0),null);
});

// A leads overall by 2, but trails without map C or with a 50:50 split.
function comparison(type='duel'){
 const duel=type==='duel',games=duel?4:3;
 const points=[[27,9,10,3,2],[18,6,15,7,3],[22.5,7.5,12.5,5,2.5]];
 const maps=[43,48,62].map((x,i)=>({name:'ABC'[i],results:[x,100-x,50].map(index=>({games,index}))}));
 const players=points.map(row=>({games:3*games,index:row.reduce((n,v)=>n+v),points:row}));
 return {type,cycles:1,players,maps,indexVersion:1,excluded:0,pairs:duel?[[0,1,2,3,1]]:[]};
}
test('comparison pairs map omissions, recomputes weights and preserves the stored report',()=>{
 const r=comparison(),copy=structuredClone(r);
 const d=compareRatings(r,0,1),back=compareRatings(r,1,0);
 assert.equal(d.gap,2);
 assert.deepEqual(d.parts,[9,3,-5,-4,-1]);
 assert.deepEqual(d.omitted,[10,5,-9]);
 assert.deepEqual(d.spreads,[19,19]);
 assert.deepEqual(d.record,[2,1,3]);assert.deepEqual(back.record,[3,1,2]);
 assert.deepEqual(d.weights.map(w=>w.gap),[-2.5,2,6.5]);
 assert.deepEqual(back.omitted,d.omitted.map(x=>-x));
 assert.deepEqual(back.weights.map(w=>w.gap),d.weights.map(w=>-w.gap));
 assert.deepEqual(r,copy);
});
test('melee supports the same checks without implying a direct matchup',()=>{
 const r=comparison('melee'),d=compareRatings(r,0,2);
 assert.ok(d.complete);assert.equal(d.record,null);
 assert.deepEqual(d.spreads,[19,0]);
 assert.deepEqual(d.omitted,[5,2.5,-4.5]);
 r.maps.length=1;
 for(const [k,p] of r.players.entries()){p.games=3;p.index=r.maps[0].results[k].index;}
 const single=compareRatings(r,0,2);
 assert.equal(single.spreads,null);assert.deepEqual(single.omitted,[]);
});
test('no stability verdict for incomplete schedules, missing data, identical picks or old reports',()=>{
 const r=comparison();
 assert.equal(compareRatings(r,1,1),null);
 assert.equal(compareRatings({...r,indexVersion:undefined},0,1),null);
 assert.equal(compareRatings({...r,excluded:2},0,1).complete,false);
 r.maps[2].results[0].games=2;
 const partial=compareRatings(r,0,1);
 assert.equal(partial.complete,false);assert.equal(partial.weights,undefined);
 assert.equal(partial.omitted,undefined);
 r.players[0].games=0;
 assert.equal(compareRatings(r,0,1),null);
});

test('daily samples count unique completed rounds, even when a match is still open',()=>{
 const rounds=Array.from({length:6},(_,i)=>({...(i?draw:win),round:i+1,seed:100+i}));
 const h={seats,map:'X',seed:100,roundTime:30,roundsToWin:5,rounds,partial:true};
 const score=history=>historyRatings(history).get(identity(seats[0]));
 const first=score([{...h,rounds:rounds.slice(0,1)}]);
 assert.equal(first.samples,1);assert.equal(first.swing,null);assert.match(sampleLabel(first),/暂定/);
 const all=score([h,{...h,roundsToWin:3,rounds:rounds.slice(0,3)},{...h,rounds:[{...win,failedSeats:[0]}]}]);
 assert.equal(all.samples,6);assert.equal(all.maps,1);
 assert.doesNotMatch(sampleLabel(all),/暂定/);
 close(all.index,350/6);close(all.swing,350/6-50);
 assert.deepEqual(score([{...h,partial:false}]),all);
 const rotated=score([h,{...h,spawnOffset:1,rounds:[rounds[0]]}]);
 assert.equal(rotated.samples,7);
});

function scoredGame(mode,scores,stats,sides=scores.map((_,i)=>i)){
 const zero=scores.map(()=>0);
 return {ticks:1800,round:1,seed:9,winner:0,hp:scores.map(()=>3),shots:zero,hits:zero,kills:zero,distance:zero,impacts:[],
  game:{mode,sides,scores,stats:stats.map(s=>({alive:30,assists:0,...s}))}};
}
test('mode-aware deduplication, mixed score, setup changes and partial matches',()=>{
 const r=scoredGame('control',[6,0],[{points:6,support:2},{points:0,support:0}]);
 const base={seats,map:'X',seed:9,roundTime:30,rounds:[r],competition:{mode:'control',target:6,delay:3}};
 const read=history=>historyRatings(history).get(identity(seats[0]));
 const score=read([base]);
 close(score.index,97.5);
 assert.equal(score.samples,1);
 const alt={...base,competition:{...base.competition,target:8}};
 const other={...base,competition:{...base.competition,mode:'domination',points:3},rounds:[{...r,game:{...r.game,mode:'domination'}}]};
 const old={seats,map:'X',seed:9,roundTime:30,rounds:[draw]};
 const mixed=read([base,{...base,partial:true},alt,other,old,{...base,rounds:[{...r,failedSeats:[1]}]}]);
 assert.equal(mixed.samples,4);assert.equal(mixed.ratingMode,'mixed');
 close(mixed.index,(3*97.5+50)/4);
 const [head,row]=roundCsvRows(base);
 assert.equal(row[head.indexOf('个人积分')],6);
 assert.equal(row[head.indexOf('综合指数')],97.5);
 assert.equal(row[head.indexOf('据点贡献得分')],25);
});
test('resource density separates rating samples but old games share the standard setting',()=>{
 const round=scoredGame('resource',[4,1],[{delivered:4,lost:0},{delivered:1,lost:0}]);
 const base={seats,map:'X',seed:9,roundTime:30,rounds:[round],competition:{mode:'resource',target:15,delay:3,capacity:5}};
 const samples=(...levels)=>historyRatings([base,...levels.map(density=>({...base,competition:{...base.competition,density}}))]).get(identity(seats[0])).samples;
 assert.equal(samples(1),1);
 assert.equal(samples(1,2,.5,2),3);
});
test('uneven team results use every deployed seat, while delivery distinguishes teammates',()=>{
 const r=scoredGame('resource',[4,1,4],[{delivered:4,lost:0},{delivered:1,lost:1},{delivered:0,lost:1}],[0,1,0]);
 const rows=scoreRounds([r]);close(rows.reduce((v,s)=>v+s.index,0),150);
 assert.deepEqual(rows[0].points.slice(0,2),rows[2].points.slice(0,2));
 assert.ok(rows[0].index>rows[2].index&&rows[2].index>rows[1].index);
 const roster=[...seats,{key:'c',name:'C'}];
 const match=(teams)=>({seats:roster,map:'X',competition:{mode:'resource',teams},rounds:[{...r,game:{...r.game,sides:teams}}]});
 const ratings=historyRatings([match([0,1,0]),match([1,0,1]),match([0,1,2])]);
 assert.equal(ratings.get(identity(seats[0])).samples,2);
});
test('relay reserves receive neither a score nor a sample, across different deployment counts',()=>{
 const r=scoredGame('relay',[4,0,4],[{entries:1},{entries:1},{entries:0}],[0,1,0]);
 const roster=[...seats,{key:'c',name:'C'}];
 const match={seats:roster,competition:{mode:'relay',teams:r.game.sides},rounds:[r]};
 assert.deepEqual(scoreRounds([r])[2],{rated:0,index:null,points:null});
 assert.equal(historyRatings([match]).has(identity(roster[2])),false);
 const next=structuredClone(r);next.game.stats[2].entries=1;
 assert.deepEqual(scoreRounds([r,next])[2],scoreRounds([next])[2]);
});
test('solo survival is rated against challenge progress, including when no opponent exists',()=>{
 const solo=(alive,waves,hp)=>({...scoredGame('survival',[0],[{alive,waves}]),hp:[hp],ticks:alive*60,winner:hp?0:null});
 const full=solo(150,15,3),short=solo(30,3,3),loss=solo(5,0,0);
 const score=r=>scoreRounds([r])[0].index;
 assert.equal(score(full),100);assert.ok(score(loss)<score(short)&&score(short)<score(full));
 const h={seats:seats.slice(0,1),competition:{mode:'survival'},rounds:[full]};
 assert.equal(historyRatings([h,h]).get(identity(seats[0])).samples,1);
 assert.equal(roundPoints({...full,failedSeats:[0]}),null);
});
