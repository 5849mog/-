import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena} from '../src/engine.mjs';
import {getAction} from '../src/bots.mjs';
import {PRESETS,blankMap} from '../src/maps.mjs';
import {pointFree,travelClear,routeWaypoint} from '../src/navigation.mjs';
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
test('swept-circle navigation distinguishes wall collision, corners and tangent escape',()=>{
 const map={width:640,height:500,walls:[{x:100,y:100,w:50,h:70}]};
 assert.equal(travelClear(map,{x:65,y:130},{x:185,y:130},17),false);
 assert.equal(travelClear(map,{x:83,y:130},{x:60,y:80},17),true);
 assert.equal(travelClear(map,{x:85,y:85},{x:85,y:50},17),true);
 assert.equal(pointFree(map,{x:90,y:110},17),false);
});
test('A* finds reachable waypoint through corridor around a long obstacle',()=>{
 const map={width:640,height:500,walls:[{x:290,y:80,w:40,h:340}]},start={x:100,y:250},goal={x:540,y:250};
 assert.equal(travelClear(map,start,goal,17),false);
 const w=routeWaypoint(map,start,goal,17);assert.ok(distance(start,w)>20);
 assert.ok(travelClear(map,start,w,17-.025));
 assert.ok(w.y<80||w.y>420,'first shortcut follows obstacle perimeter');
});
function simulateBotRound(map,ids,{seconds=40,seed=5849}={}){
 const a=new Arena({map,seed,playerCount:ids.length,rules:{roundTime:seconds}});
 const idle=Array(ids.length).fill(0),peak=[...idle],previous=a.tanks.map(t=>({...t}));
 let actions=[],firstShot=null;
 for(let i=0;i<seconds*60&&a.status==='running';i++){
  if(i%6===0)actions=ids.map((id,j)=>a.tanks[j].hp>0?getAction(id,a.snapshot(j)):{});
  const es=a.step(actions);if(firstShot===null&&es.some(e=>e.type==='shot'))firstShot=(i+1)/60;
  if(i%60===59)for(const [j,t] of a.tanks.entries()){
    const nearest=Math.min(...a.tanks.filter(x=>x.id!==j&&x.hp>0).map(x=>distance(t,x)));
    if(t.hp>0&&Number.isFinite(nearest)&&nearest>300&&distance(t,previous[j])<5){idle[j]++;peak[j]=Math.max(peak[j],idle[j]);}else idle[j]=0;
    previous[j]={...t};
  }
 }
 return {firstShot,peak,shots:a.tanks.reduce((sum,t)=>sum+t.shots,0),hits:a.tanks.reduce((sum,t)=>sum+t.hits,0),status:a.status};
}
test('regression: default bots no longer stall at the exact maze and expanse corners',()=>{
 for(const map of PRESETS.slice(2))for(const ids of [['bank','bank'],['guard','guard'],['pursuit','bank']]){
   const r=simulateBotRound(map,ids);
   assert.ok(r.firstShot!==null&&r.firstShot<12,map.id+' '+ids+' no engagement');
   assert.ok(Math.max(...r.peak)<=2,map.id+' '+ids+' stuck '+r.peak);
   assert.ok(r.hits>0,map.id+' '+ids+' no hits');
 }
});
test('five-way fights on all larger maps engage and avoid prolonged distant stalls',()=>{
 for(const map of PRESETS.slice(1)){
   const r=simulateBotRound(map,['bank','guard','pursuit','bank','guard']);
   assert.ok(r.firstShot!==null&&r.firstShot<12,map.id);
   assert.ok(Math.max(...r.peak)<=3,map.id+' stuck '+r.peak);
   assert.ok(r.hits>0,map.id);
 }
});
test('out-of-range opponents in a maximum-size open map approach before engaging',()=>{
 const map=blankMap(2400,1600),a=new Arena({map,playerCount:2});
 const initial=distance(a.tanks[0],a.tanks[1]),actions=a.tanks.map((t,i)=>getAction('bank',a.snapshot(i)));
 assert.ok(initial>a.rules.bulletSpeed*a.rules.bulletLife);
 assert.ok(actions.every(v=>Math.hypot(v.moveX,v.moveY)>.5&&!v.fire));
 const result=simulateBotRound(map,['bank','guard'],{seconds:30});
 assert.ok(result.firstShot!==null&&result.firstShot<12);
 assert.ok(Math.max(...result.peak)<=2);
});
