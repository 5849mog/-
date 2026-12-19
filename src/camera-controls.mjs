import {Director,automatic,viewport} from './director.mjs';
import {$} from './ui.mjs';

export function directorOptions(){
 return {style:$('directorFocus').value,pace:$('directorPace').value,layout:$('splitLayout').value,
  captions:$('directorTags').value!=='off'};
}
export function openDirectorPrefs(afterClose){
 const dialog=$('directorPrefs');
 if(!dialog.open)dialog.onclose?.();
 dialog.onclose=()=>{if(dialog.open)return;dialog.onclose=null;afterClose();};
 dialog.showModal();
}

// Keep gesture handlers confined to free view. Live player input and normal
// touch scrolling must continue to work when the camera controls are hidden.
export function cameraControls(canvas,tools,redraw,readSettings=()=>({})){
 const director=new Director(),reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)');
 const minus=tools.querySelector('[data-out]'),plus=tools.querySelector('[data-in]');
 let view,map,drag,moved=false,mode,slow=false,preferences;
 function reset(){
  director.reset();view=drag=null;slow=false;preferences=readSettings();
 }
 function change(next){
  if(mode===next)return;
  mode=next;reset();moved=false;
  tools.hidden=mode!=='free';
  canvas.classList.toggle('free-camera',mode==='free');
 }
 function zoom(factor,u=.5,v=.5){
  if(!view)return;
  const w=Math.max(map.width/6,Math.min(map.width,view.w*factor));
  view=viewport(map,view.x+u*view.w+(.5-u)*w,view.y+v*view.h+(.5-v)*w*map.height/map.width,w);
  redraw();
 }
 minus.onclick=()=>zoom(1.35);plus.onclick=()=>zoom(1/1.35);
 canvas.onwheel=e=>{
  if(mode!=='free'||!view||e.ctrlKey||e.metaKey)return;
  e.preventDefault();
  const r=canvas.getBoundingClientRect();
  zoom(e.deltaY>0?1.16:1/1.16,(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
 };
 canvas.onpointerdown=e=>{
  moved=false;
  if(mode!=='free'||!view||e.button!==0||drag)return;
  canvas.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,view,rect:canvas.getBoundingClientRect()};
 };
 canvas.onpointermove=e=>{
  if(drag?.id!==e.pointerId||!drag)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!moved&&Math.hypot(dx,dy)<4)return;
  moved=true;
  const {x,y,w,h}=drag.view;
  view=viewport(map,x+w*(.5-dx/drag.rect.width),y+h*(.5-dy/drag.rect.height),w);
  redraw();
 };
 canvas.onpointercancel=canvas.onpointerup=canvas.onlostpointercapture=e=>{
  if(drag?.id===e.pointerId)drag=null;
 };
 return {
  change,
  reset,
  get dragged(){return moved;},
  get slow(){return slow;},
  speed(now,enabled,peak=false){
   slow=!!(enabled&&automatic(mode)&&!reduce?.matches&&(peak||director.slowing(now)));
   return slow ? .4 : 1;
  },
  views(a,now,hint=null,partner=null){
   if(automatic(mode))return director.update(a,now,mode,{...preferences,quiet:reduce?.matches,hint,partner});
   if(mode!=='free')return null;
   if(!view||map.width!==a.map.width||map.height!==a.map.height){
    map=a.map;
    view=viewport(map,map.width/2,map.height/2,map.width/2);
   }
   minus.disabled=view.w>=map.width;plus.disabled=view.w<=map.width/6;
   return [view];
  },
  dispose(){
   change(null);
   canvas.onwheel=canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=
    canvas.onpointercancel=canvas.onlostpointercapture=minus.onclick=plus.onclick=null;
  }
 };
}
