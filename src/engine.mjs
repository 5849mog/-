/**
 * Ricochet Lab — deterministic, DOM-independent simulation.
 * Coordinate system: +x right, +y down; angles in radians, clockwise.
 */
import {competition,matchFinished,SETTLEMENT_VERSION,DEFAULT_ROUND_TIME,roundLimit} from './modes.mjs';
import {startGame,advanceGame,objectiveState} from './objectives.mjs';
import {fitArena} from './spawns.mjs';
import {validateMap, presetMap} from "./maps.mjs";
export const VERSION = 2;
export const DT = 1 / 60;
export const RULES = Object.freeze({
  width: 960, height: 600, tankRadius: 17, tankSpeed: 152,
  turnSpeed: 8, bulletRadius: 3, bulletSpeed: 345, fireCooldown: .48,
  health: 3, maxBounces: 7, bulletLife: 6, roundTime: DEFAULT_ROUND_TIME,
  maxBulletsPerTank: 6, roundsToWin: 3, maxRounds: 15
});
export const EMPTY_ACTION = Object.freeze({moveX:0,moveY:0,aim:null,fire:false});
const EPS = 1e-6;
const clamp = (n,a,b)=>Math.max(a,Math.min(b,n));
const finite = n=>typeof n==='number' && Number.isFinite(n);
export const angleDiff = (a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
export function normalizeAction(raw) {
  if (!raw || typeof raw !== 'object') return {...EMPTY_ACTION};
  let x=finite(raw.moveX)?clamp(raw.moveX,-1,1):0, y=finite(raw.moveY)?clamp(raw.moveY,-1,1):0;
  const len=Math.hypot(x,y); if(len>1){x/=len;y/=len;}
  const action={moveX:x,moveY:y,aim:finite(raw.aim)?Math.atan2(Math.sin(raw.aim),Math.cos(raw.aim)):null,fire:raw.fire===true};
  if(typeof raw.message==='string')action.message=raw.message.slice(0,32);
  return action;
}
export function rng(seed=1) {
  let s=(Number(seed)>>>0)||1;
  return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)/4294967296;};
}
export function createMap(seed=1) {
  const random=rng(seed), variant=Math.floor(random()*3);
  const walls=[
    {x:220,y:110,w:34,h:150},{x:706,y:340,w:34,h:150},
    {x:220,y:368,w:136,h:30},{x:604,y:202,w:136,h:30},
    {x:461,y:252,w:38,h:96}
  ];
  if(variant===0) walls.push({x:390,y:70,w:180,h:28},{x:390,y:502,w:180,h:28});
  if(variant===1) walls.push({x:110,y:280,w:126,h:28},{x:724,y:292,w:126,h:28});
  if(variant===2) walls.push({x:365,y:120,w:30,h:90},{x:565,y:390,w:30,h:90});
  return {...presetMap("classic"),walls,seed:Number(seed)>>>0,variant};
}
export function circleRect(x,y,r,rect) {
  const dx=x-clamp(x,rect.x,rect.x+rect.w),dy=y-clamp(y,rect.y,rect.y+rect.h);
  return dx*dx+dy*dy<r*r-EPS;
}
function blocked(map,x,y,r) {
  return x<r||y<r||x>map.width-r||y>map.height-r||map.walls.some(w=>circleRect(x,y,r,w));
}
// Ray vs expanded axis-aligned rectangle, returning impact time in [0,1].
function rayBox(x,y,dx,dy,rect,r=0) {
  const mins=[rect.x-r,rect.y-r],maxs=[rect.x+rect.w+r,rect.y+rect.h+r];
  const p=[x,y],d=[dx,dy];let enter=-Infinity,exit=Infinity,nx=0,ny=0;
  for(let axis=0;axis<2;axis++){
    if(Math.abs(d[axis])<EPS){if(p[axis]<mins[axis]||p[axis]>maxs[axis])return null;continue;}
    let a=(mins[axis]-p[axis])/d[axis],b=(maxs[axis]-p[axis])/d[axis],n=-Math.sign(d[axis]);
    if(a>b)[a,b]=[b,a];
    if(a>enter+EPS){enter=a;nx=axis===0?n:0;ny=axis===1?n:0;}
    else if(Math.abs(a-enter)<EPS){if(axis===0)nx=n;else ny=n;}
    exit=Math.min(exit,b);if(enter>exit)return null;
  }
  if(enter<-EPS||enter>1||exit<0)return null;
  if(dx*nx+dy*ny>=0)return null;
  return {t:Math.max(0,enter),nx,ny};
}
function wallImpact(map,x,y,dx,dy,r) {
  let best=null;
  const take=h=>{if(h&&h.t>=-EPS&&h.t<=1&&(!best||h.t<best.t))best=h;};
  if(dx<0)take({t:(r-x)/dx,nx:1,ny:0});
  if(dx>0)take({t:(map.width-r-x)/dx,nx:-1,ny:0});
  if(dy<0)take({t:(r-y)/dy,nx:0,ny:1});
  if(dy>0)take({t:(map.height-r-y)/dy,nx:0,ny:-1});
  for(const wall of map.walls)take(rayBox(x,y,dx,dy,wall,r));
  return best;
}
function rayCircle(x,y,dx,dy,cx,cy,r) {
  const ox=x-cx,oy=y-cy,a=dx*dx+dy*dy,c=ox*ox+oy*oy-r*r;
  if(c<=0)return 0;if(a<EPS)return null;
  const b=ox*dx+oy*dy,disc=b*b-a*c;if(disc<0)return null;
  const t=(-b-Math.sqrt(disc))/a;return t>=0&&t<=1?t:null;
}
export function traceShot(map,x,y,angle,{distance=1200,bounces=3,radius=RULES.bulletRadius}={}) {
  let vx=Math.cos(angle),vy=Math.sin(angle),left=distance;
  const segments=[];
  for(let i=0;i<=bounces&&left>EPS;i++){
    const h=wallImpact(map,x,y,vx*left,vy*left,radius);
    const t=h?h.t:1,sx=x+vx*left*t,sy=y+vy*left*t;
    segments.push({x1:x,y1:y,x2:sx,y2:sy});left*=1-t;
    if(!h)break;
    if(h.nx)vx=-vx;if(h.ny)vy=-vy;
    x=sx+h.nx*.001;y=sy+h.ny*.001;
  }
  return segments;
}
export function lineClear(map,x,y,tx,ty,r=0) {
  return !wallImpact(map,x,y,tx-x,ty-y,r);
}
// One index per tick. Entries reference moving tanks, so queries include the
// maximum displacement since insertion. Exact tests still decide collisions.
function nearbyTanks(tanks,r,width){
 if(tanks.length<20)return ()=>tanks;
 const drift=r.tankSpeed*DT,cell=Math.max(64,2*r.tankRadius+drift),stride=Math.ceil(width/cell);
 const bins=new Map();
 for(const t of tanks){
  if(t.hp<=0)continue;
  const k=Math.floor(t.y/cell)*stride+Math.floor(t.x/cell);
  if(!bins.has(k))bins.set(k,[]);
  bins.get(k).push(t);
 }
 return (x,y,range)=>{
  const d=range+drift;
  if(d>cell*3)return tanks;
  const result=[];
  const left=Math.max(0,Math.floor((x-d)/cell)),right=Math.min(stride-1,Math.floor((x+d)/cell));
  for(let j=Math.max(0,Math.floor((y-d)/cell));j<=Math.floor((y+d)/cell);j++){
   for(let i=left;i<=right;i++){
    const bin=bins.get(j*stride+i);
    if(bin)result.push(...bin);
   }
  }
  return result;
 };
}
export class Arena {
  static minimumPlayers=2;
  constructor({seed=1,rules={},playerCount=2,map=null,spawnOffset=0,competition:config=null,settlementVersion=SETTLEMENT_VERSION}={}) {
    if(!Number.isSafeInteger(playerCount)||playerCount<(config?.mode==='survival'?1:this.constructor.minimumPlayers))throw new RangeError("参赛人数必须为至少 2 的整数");
    if(![1,SETTLEMENT_VERSION].includes(settlementVersion))throw new RangeError('不支持的结算规则版本');
    this.settlementVersion=settlementVersion;
    this.playerCount=playerCount;this.competition=competition(config,playerCount);
    const offset=Number(spawnOffset);this.spawnOffset=Number.isFinite(offset)?((Math.trunc(offset)%playerCount)+playerCount)%playerCount:0;
    this.rules={...RULES,...rules};
    for(const key of ['tankRadius','tankSpeed','turnSpeed','bulletRadius','bulletSpeed','fireCooldown','bulletLife'])if(!finite(this.rules[key])||this.rules[key]<=0)throw new RangeError('Invalid rule: '+key);
    if(!finite(this.rules.roundTime)||this.rules.roundTime<0)throw new RangeError('Invalid rule: roundTime');
    for(const key of ['health','maxBulletsPerTank','roundsToWin','maxRounds'])if(!Number.isInteger(this.rules[key])||this.rules[key]<1)throw new RangeError('Invalid rule: '+key);
    if(!Number.isInteger(this.rules.maxBounces)||this.rules.maxBounces<0)throw new RangeError('Invalid rule: maxBounces');
    this.fixedMap=map?validateMap(map,{radius:this.rules.tankRadius}):null;
    this.seed=Number(seed)>>>0;
    this.score=Array(playerCount).fill(0);this.round=0;this.tick=0;this.events=[];this.status='running';this.winner=null;
    this.nextBulletId=1;this.startRound();
  }
  startRound(){
    this.round++;
    const seed=(this.seed+Math.imul(this.round-1,2654435761))>>>0;
    const base=this.fixedMap?{...structuredClone(this.fixedMap),seed,variant:0}:createMap(seed);
    this.map=fitArena(base,this.playerCount,this.rules.tankRadius);
    this.rules.width=this.map.width;this.rules.height=this.map.height;
    // Rotating assignments make all seats visit each active spawn over successive rounds.
    this.tanks=Array.from({length:this.playerCount},(_,id)=>{
      const slot=(id+this.round-1+this.spawnOffset)%this.playerCount,p=this.map.spawns[slot];
      const aim=Math.atan2(this.map.height/2-p.y,this.map.width/2-p.x);
      return {id,x:p.x,y:p.y,vx:0,vy:0,heading:aim,aim,hp:this.rules.health,cooldown:0,shots:0,hits:0,kills:0};
    });
    // Record only actual travel and credited hits. Keep analytics out of AI snapshots.
    this.distance=Array(this.playerCount).fill(0);
    this.impacts=[];
    this.bullets=[];this.roundTick=0;this.status='running';this.roundWinner=null;
    this.events=[{type:'round',round:this.round}];
    if(this.competition)startGame(this);
  }
  nextRound(){if(this.status==='roundOver')this.startRound();}
  get timeLeft(){
    if(this.game?.overtimeEnd!=null)return Math.max(0,this.game.overtimeEnd-this.roundTick)*DT;
    return Math.max(0,roundLimit(this.rules.roundTime)+(this.game?.extra||0)-this.roundTick*DT);
  }
  snapshot(id){
    const copy=t=>({...t,radius:this.rules.tankRadius,alive:t.hp>0});
    const self=this.tanks[id];
    if(!self)throw new RangeError("Invalid tank id");
    const opponents=this.game?this.tanks.filter(t=>t.team!==self.team&&!t.waiting):this.tanks.filter(t=>t.id!==id);
    let nearest=null,best=Infinity;
    for(const t of opponents){
      if(t.hp<=0)continue;
      const d=Math.hypot(t.x-self.x,t.y-self.y);
      if(d<best){nearest=t;best=d;}
    }
    if(!nearest&&opponents.length)nearest=opponents.reduce((a,b)=>Math.hypot(a.x-self.x,a.y-self.y)<=Math.hypot(b.x-self.x,b.y-self.y)?a:b);
    return {apiVersion:VERSION,mode:this.competition?.mode??'classic',
      ...(this.game?{objective:objectiveState(this,id),allies:this.tanks.filter(t=>t.team===self.team&&t.id!==id&&!t.waiting).map(copy)}:{}),tick:this.tick,roundTick:this.roundTick,dt:DT,round:this.round,
      playerCount:this.playerCount,aliveCount:this.tanks.filter(t=>t.hp>0).length,
      timeLeft:this.timeLeft,seed:this.map.seed,
      map:{name:this.map.name,width:this.map.width,height:this.map.height,walls:this.map.walls.map(w=>({...w})),spawns:this.map.spawns.map(p=>({...p}))},
      rules:{...this.rules},self:copy(self),opponent:nearest?copy(nearest):{...copy(self),id:-1,hp:0,alive:false},opponents:opponents.map(copy),
      tanks:(this.competition?.mode==='relay'?this.tanks.filter(t=>!t.waiting):this.tanks).map(copy),bullets:this.bullets.map(b=>({...b})),score:[...this.score]};
  }
  // Challenges share collision handling and the fixed time step, with their own settlement.
  advancePhysics(actions){
    this.events=[];this.tick++;this.roundTick++;
    const r=this.rules,commands=this.tanks.map(t=>normalizeAction(actions[t.id]));
    if(this.competition?.radio&&this.roundTick%6===1){
      this.game.messages=commands.flatMap((a,i)=>a.message&&this.tanks[i].hp?[{from:i,text:a.message}]:[]);
    }
    const nearby=nearbyTanks(this.tanks,r,this.map.width);
    const activeShots=new Uint32Array(this.playerCount);
    for(const b of this.bullets)if(b.owner>=0)activeShots[b.owner]++;
    // Resolve axis sweeps in alternating order to avoid persistent side priority.
    const order=Array.from({length:this.playerCount},(_,i)=>(i+this.tick)%this.playerCount);
    for(const id of order){
      const t=this.tanks[id],a=commands[id];if(t.hp<=0)continue;
      t.cooldown=Math.max(0,t.cooldown-DT);
      const moving=Math.hypot(a.moveX,a.moveY)>.03;
      if(moving){
        const target=Math.atan2(a.moveY,a.moveX);
        t.heading+=clamp(angleDiff(target,t.heading),-r.turnSpeed*DT,r.turnSpeed*DT);
      }
      const can=(x,y)=>!blocked(this.map,x,y,r.tankRadius)&&(this.ghosts||nearby(x,y,r.tankRadius*2).every(other=>other.id===id||other.hp<=0||Math.hypot(x-other.x,y-other.y)>=r.tankRadius*2-EPS));
      const dx=a.moveX*r.tankSpeed*DT,dy=a.moveY*r.tankSpeed*DT;
      const x=t.x,y=t.y;
      if(dx&&can(t.x+dx,t.y))t.x+=dx;
      if(dy&&can(t.x,t.y+dy))t.y+=dy;
      // Expose only displacement already observed after collision resolution.
      t.vx=(t.x-x)/DT;t.vy=(t.y-y)/DT;
      this.distance[id]+=Math.hypot(t.x-x,t.y-y);
      if(a.aim!==null)t.aim=a.aim;else if(moving)t.aim=t.heading;
    }
    for(const id of order){
      const t=this.tanks[id],a=commands[id];if(t.hp<=0||!a.fire||t.cooldown>EPS)continue;
      if(t.shield)t.shield=0;
      if(activeShots[id]>=r.maxBulletsPerTank)continue;
      const muzzle=r.tankRadius+r.bulletRadius+8,ux=Math.cos(t.aim),uy=Math.sin(t.aim);
      // Do not spawn a projectile inside/across a wall.
      if(wallImpact(this.map,t.x,t.y,ux*muzzle,uy*muzzle,r.bulletRadius))continue;
      this.bullets.push({id:this.nextBulletId++,owner:id,x:t.x+ux*muzzle,y:t.y+uy*muzzle,vx:ux*r.bulletSpeed,vy:uy*r.bulletSpeed,bounces:0,life:r.bulletLife});
      t.cooldown=r.fireCooldown;t.shots++;this.events.push({type:'shot',id});
    }
    const survivors=[],damage=Array(this.playerCount).fill(0),lastHit=Array(this.playerCount).fill(null);
    for(const b of this.bullets){
      b.life-=DT;if(b.life<=0)continue;
      let remain=DT,alive=true;
      for(let k=0;k<5&&remain>EPS&&alive;k++){
        const dx=b.vx*remain,dy=b.vy*remain;
        const wall=wallImpact(this.map,b.x,b.y,dx,dy,r.bulletRadius);
        let best=wall?wall.t:1+EPS,target=null;
        for(const t of nearby(b.x,b.y,r.tankRadius+r.bulletRadius+Math.max(Math.abs(dx),Math.abs(dy)))){
          if(t.hp<=0||(t.id===b.owner&&b.bounces===0))continue;
          if(this.game&&(t.shield||t.id!==b.owner&&t.team===this.tanks[b.owner].team))continue;
          const hit=rayCircle(b.x,b.y,dx,dy,t.x,t.y,r.tankRadius+r.bulletRadius);
          if(hit!==null&&(hit<best||(hit===best&&target&&t.id<target.id))){best=hit;target=t;}
        }
        if(target){
          b.x+=dx*best;b.y+=dy*best;
          if(damage[target.id]<target.hp){
            damage[target.id]++;lastHit[target.id]=b.owner<0?null:b.owner;
            if(b.owner>=0&&target.id!==b.owner)this.tanks[b.owner].hits++;
            this.impacts.push([this.roundTick,b.owner,target.id,b.bounces]);
            this.events.push({type:'hit',id:target.id,owner:b.owner,x:b.x,y:b.y});
          }
          alive=false;
        }
        else if(wall){b.x+=dx*wall.t+wall.nx*.001;b.y+=dy*wall.t+wall.ny*.001;if(wall.nx)b.vx=-b.vx;if(wall.ny)b.vy=-b.vy;b.bounces++;remain*=1-wall.t;if(b.bounces>r.maxBounces)alive=false;else this.events.push({type:'bounce',x:b.x,y:b.y});}
        else{b.x+=dx;b.y+=dy;remain=0;}
      }
      if(alive)survivors.push(b);
    }
    this.bullets=survivors;
    this.tanks.forEach((t,i)=>{
      const previous=t.hp;t.hp=Math.max(0,t.hp-damage[i]);
      if(previous>0&&t.hp===0){t.vx=0;t.vy=0;const owner=lastHit[i];if(owner!==null&&owner!==i)this.tanks[owner].kills++;this.events.push({type:'elimination',id:i,owner});}
    });
  }
  step(actions=[]){
    if(this.status!=='running')return [];
    this.advancePhysics(actions);
    if(this.game){advanceGame(this);return this.events;}
    const r=this.rules,alive=this.tanks.filter(t=>t.hp>0);
    if(alive.length<=1||this.roundTick*DT>=roundLimit(r.roundTime)-EPS){
      const hpMax=this.tanks.reduce((max,t)=>Math.max(max,t.hp),0),leaders=this.tanks.filter(t=>t.hp===hpMax&&t.hp>0);
      const winner=leaders.length===1?leaders[0].id:null;
      this.roundWinner=winner;if(winner!==null)this.score[winner]++;
      const high=this.score.reduce((max,n)=>Math.max(max,n),0),scoreLeaders=this.score.flatMap((v,i)=>v===high?[i]:[]);
      this.status=matchFinished('classic',this.settlementVersion,high,this.round,r)?'matchOver':'roundOver';
      this.winner=this.status==='matchOver'&&scoreLeaders.length===1?scoreLeaders[0]:null;
      this.events.push({type:this.status,winner:this.status==='matchOver'?this.winner:winner,roundWinner:winner,score:[...this.score]});
    }
    return this.events;
  }
}
