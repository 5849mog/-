// Standalone, seeded skill courses. No competitive wins or rating events.
import {Arena,rng,DT} from './engine.mjs';

export const courses={
 dodge:{name:'极限闪避',hint:'躲开固定炮台的弹幕。红线预警后锁定方向，按每席存活时间排名。',guns:true},
 maze:{name:'迷宫大师',hint:'绕过交错的长墙，到达绿色终点。用时越短越好。'},
 chase:{name:'无尽追逐',hint:'追上移动光球。触碰一次即完成，注意它的速度和转向。'},
 escape:{name:'突围挑战',hint:'穿过交叉火力和掩体，抵达右侧出口。',guns:true},
 route:{name:'精准导航',hint:'按编号依次通过 5 个检查点。当前目标会高亮。'},
 unknown:{name:'陌生世界',hint:'在种子生成的障碍场内，依次到达 3 座信标。'},
 fog:{name:'战争迷雾',hint:'终点方向已知，只有视野内的障碍和其他选手可见。'},
 sync:{name:'团队默契',hint:'各自站上同编号的圆台。全员同时就位并保持到计时完成。'}
};
export const levels=['入门','标准','专家'];
export const densities=[2,4,6,8,12,16];
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const point=(x,y)=>({x,y});
const range=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;

// Declarative overrides are data only, including when imported in a backup.
export function challengeRules({course='dodge',players=1,seed=5849,level=1,seconds=course==='dodge'?0:60,
 turrets=6,overrides={}}={}){
 if(!Object.hasOwn(courses,course)||!range(players,course==='sync'?2:1,16)||!range(level,0,2)||
    !range(seed,0,4294967295)||![0,30,60,90,120,180].includes(seconds)||!densities.includes(turrets))
  throw Error('请检查关卡、人数、难度、时限、炮台数和种子。');
 const guns=courses[course].guns;
 const limits={tankSpeed:[60,300],...(guns?{health:[1,10],bulletSpeed:[120,600],reloadTicks:[24,360],maxBounces:[0,5]}:{}),
  ...(course==='sync'?{holdTicks:[30,360]}:{}),...(course==='fog'?{sight:[80,320]}:{}),
  ...(course==='chase'?{targetSpeed:[40,240]}:{})};
 if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))throw Error('高级规则需要一个 JSON 对象。');
 for(const [key,value] of Object.entries(overrides)){
  if(!Object.hasOwn(limits,key))throw Error('当前关卡不支持参数 '+key);
  if(!range(value,...limits[key]))throw Error(key+' 应为 '+limits[key].join('–')+' 之间的整数。');
 }
 const defaults={tankSpeed:152,...(guns?{health:[5,3,2][level],bulletSpeed:[220,285,355][level],
  reloadTicks:[138,102,78][level],maxBounces:[0,1,2][level]}:{}),
  ...(course==='sync'?{holdTicks:[60,90,150][level]}:{}),...(course==='fog'?{sight:[225,165,115][level]}:{}),
  ...(course==='chase'?{targetSpeed:[80,128,180][level]}:{})};
 const values=Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,overrides[k]??v]));
 return {course,players,seed,level,seconds,...(guns?{turrets}:{}),overrides:values};
}

function courseMap(c,random){
 const {course,level,players}=c,n=Math.max(players,2),walls=[];
 const spawns=Array.from({length:n},(_,i)=>{
  if(course==='dodge'){
   const angle=2*Math.PI*i/n;
   const r=players===1?0:Math.max(84,n*11);
   return players===1&&i===1?point(360,300):point(480+Math.cos(angle)*r,300+Math.sin(angle)*r);
  }
  return point(52+Math.floor(i/8)*74,300+(i%8-(Math.min(8,n)-1)/2)*68);
 });
 if(course==='maze'){
  const count=4+level*2,gap=170-level*40,flip=random()>.5;
  for(let i=0;i<count;i++)walls.push({x:208+i*640/count,y:(i+Number(flip))%2?gap:0,w:27,h:600-gap});
 }else if(course==='escape'){
  for(let i=0;i<3+level;i++)walls.push({x:230+i*140,y:i%2?305:95,w:46,h:200});
 }else if(course==='unknown'||course==='fog'){
  // One inset obstacle per cell leaves continuous horizontal and vertical paths.
  for(let x=195;x<810;x+=130)for(let y=60;y<540;y+=130){
   if(random()<.34-level*.12)continue;
   walls.push({x:x+Math.floor(random()*15),y:y+Math.floor(random()*16),w:48+Math.floor(random()*15),h:48+Math.floor(random()*15)});
  }
 }
 return {name:courses[course].name,width:960,height:600,spawns,walls};
}
function objectives(c,random){
 switch(c.course){
  case 'dodge':return [];
  case 'route':return [point(395,110),point(825,460),point(815,108),point(340,488),point(535,300)];
  case 'unknown':return [point(902,80),point(105,540),point(904,485)];
  case 'sync':return Array.from({length:c.players},(_,i)=>point(715+Math.floor(i/8)*110,300+(i%8-(Math.min(8,c.players)-1)/2)*69));
  case 'chase':return [point(770,300)];
  default:return [point(902,100+Math.floor(random()*401))];
 }
}
function emplacements(c,random){
 if(!c.turrets)return [];
 const shift=random()*2*Math.PI;
 return Array.from({length:c.turrets},(_,id)=>{
  const theta=shift+2*Math.PI*id/c.turrets,x=Math.cos(theta),y=Math.sin(theta);
  const k=1/Math.max(Math.abs(x)/461,Math.abs(y)/281);
  return {id,x:480+x*k,y:300+y*k,aim:theta+Math.PI,fireAt:60+Math.floor(id*c.overrides.reloadTicks/c.turrets),shots:0};
 });
}
function movingTarget(tick,speed){
 const t=tick*DT*speed/265;
 return {x:610+160*Math.cos(t),y:300+190*Math.sin(t*1.25),
  vx:-160*Math.sin(t)*speed/265,vy:237.5*Math.cos(t*1.25)*speed/265};
}
export class ChallengeArena extends Arena{
 static minimumPlayers=1;
 constructor(input){
  const c=challengeRules(input),random=rng((c.seed+0x9e3779b9)>>>0);
  const map=courseMap(c,random),{tankSpeed,health=3,bulletSpeed=345,maxBounces=0}=c.overrides;
  super({playerCount:c.players,seed:c.seed,map,rules:{roundsToWin:1,roundTime:c.seconds,tankSpeed,health,bulletSpeed,maxBounces}});
  this.challenge=c;
  // Time trials use ghost competitors so a stalled seat cannot seal a passage.
  this.ghosts=!c.turrets&&c.course!=='sync';
  this.goals=objectives(c,random);
  if(c.course==='chase')this.goals[0]=movingTarget(0,c.overrides.targetSpeed);
  this.turrets=emplacements(c,random);
  this.hold=0;
  this.radius=c.course==='sync'?30:[36,29,22][c.level];
  this.results=this.tanks.map(t=>({id:t.id,progress:0,ticks:0,status:'running',hp:health}));
 }
 target(id){
  return this.goals[this.challenge.course==='sync'?id:this.results[id].progress]??null;
 }
 snapshot(id){
  const state=super.snapshot(id),c=this.challenge,goal=this.target(id);
  state.mode='challenge';
  state.challenge=structuredClone({course:c.course,level:c.level,ghosts:this.ghosts,goal,goals:this.goals,radius:this.radius,
   progress:this.results[id].progress,turrets:this.turrets,hold:this.hold,config:c.overrides});
  if(c.course==='fog'){
   const near=p=>dist(p,state.self)<=c.overrides.sight;
   const {x,y}=state.self;
   state.seed=null;state.map.spawns=[];
   state.map.walls=state.map.walls.filter(w=>near(point(Math.max(w.x,Math.min(x,w.x+w.w)),Math.max(w.y,Math.min(y,w.y+w.h)))));
   state.tanks=state.tanks.filter(near);state.opponents=state.opponents.filter(near);
   state.opponent=state.opponents.filter(t=>t.hp).sort((a,b)=>dist(a,state.self)-dist(b,state.self))[0]??
    {...state.self,id:-1,hp:0,alive:false};
   state.aliveCount=state.tanks.filter(t=>t.hp).length;
  }
  return state;
 }
 fireTurrets(){
  const {reloadTicks,bulletSpeed}=this.challenge.overrides;
  const live=this.tanks.filter(t=>t.hp>0),k=this.tick+1;
  for(const gun of this.turrets){
   if(k===gun.fireAt-18){
    const t=live[(gun.id+gun.shots)%live.length];
    const lead=gun.shots%3===0?0:Math.min(.75,dist(gun,t)/bulletSpeed)*.6;
    gun.aim=Math.atan2(t.y+lead*t.vy-gun.y,t.x+lead*t.vx-gun.x);
   }
   if(k!==gun.fireAt)continue;
   const pressure=this.challenge.course==='dodge'?Math.min(6,Math.floor(k/600)):0;
   const fan=pressure>=4?2:pressure>=2?1:0;
   for(let i=-fan;i<=fan;i++){
    const angle=gun.aim+i*.17;
    this.bullets.push({id:this.nextBulletId++,owner:-1,x:gun.x,y:gun.y,vx:bulletSpeed*Math.cos(angle),
     vy:bulletSpeed*Math.sin(angle),bounces:0,life:6});
   }
   gun.shots++;gun.fireAt+=Math.max(24,Math.round(reloadTicks*(1-pressure*.1)));
  }
 }
 step(actions=[]){
  if(this.status!=='running')return [];
  const c=this.challenge;
  if(c.turrets)this.fireTurrets();
  this.advancePhysics(actions.map(a=>({moveX:a?.moveX,moveY:a?.moveY})));
  if(c.course==='chase')this.goals[0]=movingTarget(this.tick,c.overrides.targetSpeed);
  if(c.course==='sync'){
   const ready=this.tanks.every(t=>dist(t,this.target(t.id))<=this.radius);
   this.hold=ready?this.hold+1:0;
  }
  const timeout=c.seconds>0&&this.tick>=c.seconds*60;
  for(const r of this.results){
   if(r.status!=='running')continue;
   const t=this.tanks[r.id],goal=this.target(r.id);
   r.hp=t.hp;r.ticks=this.tick;
   if(!t.hp)r.status='out';
   else if(c.course==='sync'){
    r.progress=Number(dist(t,goal)<=this.radius);
    if(this.hold>=c.overrides.holdTicks)r.status='clear';
   }else if(goal&&dist(t,goal)<=this.radius){
    if(++r.progress===this.goals.length)r.status='clear';
   }
   if(timeout&&r.status==='running')r.status=c.course==='dodge'?'clear':'timeout';
   if(r.status!=='running')t.hp=0;
  }
  if(this.results.every(r=>r.status!=='running'))this.status='matchOver';
  return this.events;
 }
}
export function stars(c,r){
 if(c.course==='dodge')return [5,15,30].filter(sec=>r.ticks>=sec*60).length;
 if(r.status!=='clear')return 0;
 const gold={maze:30,chase:7,escape:10,route:18,unknown:25,fog:12,sync:10}[c.course];
 return r.ticks<=gold*60?3:r.ticks<=gold*90?2:1;
}
export function ranked(c,rows){
 const dodge=c.course==='dodge';
 return rows.slice().sort((a,b)=>dodge?b.ticks-a.ticks:
  Number(b.status==='clear')-Number(a.status==='clear')||b.progress-a.progress||a.ticks-b.ticks);
}
