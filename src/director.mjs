import {alive,distance,hotspots} from './director-focus.mjs';
export {highlightReel,validReel} from './highlights.mjs';
// Observer only. All positions are world coordinates, all clip times are
// absolute simulation ticks. No camera state lives in the engine or its RNG.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export const directorPreferences={
 directorFocus:['balanced','action','objective'],directorPace:['normal','steady','quick'],
 splitLayout:['auto','columns','rows','inset'],directorTags:['brief','off'],autoSlow:['auto','off']
};
export const automatic=mode=>mode==='director'||mode==='split';

export function viewport(map,x,y,width,aspect=map.width/map.height){
 const w=Math.min(map.width,map.height*aspect,width),h=w/aspect;
 return {x:clamp(x-w/2,0,map.width-w),y:clamp(y-h/2,0,map.height-h),w,h};
}

const pacing={
 steady:{hold:4200,threshold:1.5,glide:285,space:1.17},
 normal:{hold:2300,threshold:1.3,glide:185,space:1},
 quick:{hold:1350,threshold:1.18,glide:135,space:.94}
};
function choose(shots,prior,now,pace,hint,quiet){
 const best=shots.reduce((p,s)=>!p||s.score>p.score?s:p,null);
 if(!best)return null;
 const current=shots.find(s=>s.id===prior?.id),age=current?now-prior.since:Infinity;
 // A replay cue is verified. A live prediction must earn an early cut.
 const critical=(best.urgent||best.deciding)&&!current?.urgent&&!current?.deciding;
 const cut=best.id===hint||!quiet&&critical&&age>=pace.hold*.5;
 if(current&&(best.id===current.id||!cut&&(age<pace.hold||best.score<current.score*pace.threshold+18))){
  const hold=now-prior.captionAt<1600||current.label===prior.label;
  return {...current,since:prior.since,label:hold?prior.label:current.label,captionAt:hold?prior.captionAt:now};
 }
 return {...best,since:now,captionAt:now};
}

function layoutFor(map,layout){
 if(layout==='inset')return [
  {left:0,top:0,width:1,height:1},
  {left:.645,top:.025,width:.34,height:.34,inset:true}
 ];
 const columns=layout==='columns'||layout!=='rows'&&map.width>=map.height;
 return [0,.5].map(p=>columns?{left:p,top:0,width:.5,height:1}:{left:0,top:p,width:1,height:.5});
}
function frameSubject(a,shot,split,aspect,pace,quiet){
 const t=a.tanks[shot.id],u=a.tanks[shot.partner];
 const partner=alive(u)&&(!split||distance(t,u)<242)?u:null;
 const targets=[t];
 if(partner)targets.push(partner);
 if(shot.anchor&&distance(t,shot.anchor)<255)targets.push(shot.anchor);
 let left=t.x,right=t.x,top=t.y,bottom=t.y;
 for(const p of targets){
  const lead=quiet||p!==t&&p!==partner?0:.18;
  const x=p.x+(p.vx??0)*lead,y=p.y+(p.vy??0)*lead;
  left=Math.min(left,p.x,x);right=Math.max(right,p.x,x);
  top=Math.min(top,p.y,y);bottom=Math.max(bottom,p.y,y);
 }
 const width=Math.max((split?300:475)*pace.space,(split?248:310)*aspect*pace.space,
  right-left+(split?155:206),(bottom-top+(split?145:177))*aspect);
 return viewport(a.map,(left+right)/2,(top+bottom)/2,width,aspect);
}
function glide(prev,next,dt,pace,quiet,map){
 if(!prev||prev.pane?.width!==next.pane?.width||prev.pane?.height!==next.pane?.height)return next;
 const amount=quiet?1:1-Math.exp(-dt/pace.glide);
 // A small neutral zone absorbs rapid steering reversals. Give subjects room
 // faster than we tighten the shot so a retreat doesn't crop the second tank.
 const center=(k,size)=>{
  const from=prev[k]+prev[size]/2,to=next[k]+next[size]/2;
  const slack=next[size]*(quiet ? .065 : .018);
  return from+Math.sign(to-from)*Math.max(0,Math.abs(to-from)-slack)*amount;
 };
 const scale=quiet?1:1-Math.exp(-dt/(pace.glide*(next.w>prev.w ? .62 : 1.6)));
 const w=prev.w+(next.w-prev.w)*scale;
 return viewport(map,center('x','w'),center('y','h'),w,next.w/next.h);
}

export class Director{
 reset(){
  this.round=this.map=null;this.views=null;this.picks=[];this.mergedAt=-Infinity;this.opening=true;this.insetBottom=false;
  this.scan=-Infinity;this.slowUntil=this.cooldown=-Infinity;
 }
 constructor(){this.reset();}
 update(a,now,mode,{quiet=false,hint=null,partner=null,style='balanced',pace='normal',layout='auto',captions=true}={}){
  if(this.round!==a.round||this.map!==a.map||this.mode!==mode||a.tick<this.tick||a.tick-this.tick>60){
   this.reset();this.mode=mode;this.round=a.round;this.map=a.map;this.last=now;
  }
  const rhythm=quiet?pacing.steady:pacing[pace]??pacing.normal;
  const dt=clamp(now-this.last,0,100);
  this.last=now;this.tick=a.tick;
  if(quiet)this.slowUntil=-Infinity;
  // Keep the final exchange in view through the post-round hold, even when
  // both tanks disappeared on the same tick.
  if(a.status!=='running'&&this.views?.length)return this.views;
  if(now-this.scan>=110||this.picks.some(s=>!alive(a.tanks[s.id]))||this.hint!==hint||this.style!==style){
   this.scan=now;this.hint=hint;this.style=style;
   const {shots,byId,duel}=hotspots(a,{hint,partner,style});
   const [prior,prev]=this.picks;
   let first=choose(shots,prior,now,rhythm,hint,quiet);
   if(first&&prev?.id===first.id&&byId.has(prior.id)&&layout!=='inset'){
    first=choose([byId.get(prior.id)],prior,now,rhythm,null,quiet);
   }
   this.picks=first?[first]:[];
   if(first&&mode==='split'&&now-this.mergedAt>1500){
    const far=shots.filter(s=>{
     const held=prev?.id===s.id;
     if(distance(a.tanks[first.id],a.tanks[s.id])<=(held?260:410))return false;
     // Keep the duel exception. In larger arenas do not fill half the display
     // with a distant idle spawn or a second angle on the same exchange.
     if(duel)return true;
     if(s.partner===first.id||s.id===first.partner)return false;
     return s.score>=(held?10:15)||held&&now-prev.since<rhythm.hold;
    });
    const second=choose(far,prev,now,rhythm,hint,quiet);
    if(second)this.picks.push(second);
    else if(prev)this.mergedAt=now;
   }
   for(const s of this.picks)s.partnerUrgent=byId.get(s.partner)?.urgent;
  }
  if(!this.picks.length)return this.views=null;
  const split=this.picks.length===2,ratio=a.map.width/a.map.height;
  const panes=split?layoutFor(a.map,layout):null;
  const previous=this.views?.length===this.picks.length?this.views:null;
  if(this.opening&&!split&&this.picks[0].partner===null&&this.picks[0].score<10&&
     !a.game?.wave&&a.roundTick<120&&a.tanks.length>2){
   return this.views=[viewport(a.map,a.map.width/2,a.map.height/2,a.map.width)];
  }
  this.opening=false;
  this.views=this.picks.map((s,i)=>{
   const pane=panes?.[i],aspect=pane?ratio*pane.width/pane.height:ratio;
   const next=frameSubject(a,s,split,aspect,rhythm,quiet);
   if(pane)next.pane=pane;
   const old=previous?.[i],t=a.tanks[s.id];
   // A long pan to a verified replay event or a lethal projectile can arrive
   // after the impact. Cut directly only if it is outside the current shot.
   const outside=old&&(t.x<old.x||t.x>old.x+old.w||t.y<old.y||t.y>old.y+old.h);
   const cut=outside&&(s.id===hint||!quiet&&s.urgent);
   const view=glide(cut?null:old,next,dt,rhythm,quiet,a.map);
   if(pane)view.pane=pane;
   if(captions)view.tag={id:s.id,label:s.label};
   return view;
  });
  if(panes?.[1].inset){
   const main=this.views[0],t=a.tanks[this.picks[0].id];
   // Move the inset only when the main subject actually reaches its corner.
   if((t.x-main.x)/main.w>.59){
    const y=(t.y-main.y)/main.h;
    if(y<.43)this.insetBottom=true;
    else if(y>.57)this.insetBottom=false;
   }
   if(this.insetBottom)panes[1].top=.635;
  }else this.insetBottom=false;
  if(!quiet&&now>=this.cooldown&&this.picks.some((s,i)=>this.urgentInFrame(s,this.views[i],a))){
   this.slowUntil=now+900;this.cooldown=now+5500;
  }
  return this.views;
 }
 urgentInFrame(s,v,a){
  const visible=id=>{
   const t=a.tanks[id];
   return alive(t)&&t.x>=v.x&&t.y>=v.y&&t.x<=v.x+v.w&&t.y<=v.y+v.h;
  };
  return s.urgent&&visible(s.id)||s.partnerUrgent&&visible(s.partner);
 }
 slowing(now){return now<this.slowUntil;}
}
