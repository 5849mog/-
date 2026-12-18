import {$,button,element,option} from './ui.mjs';
import {BOT_NAMES} from './bots.mjs';
import {customKey,pinVersion,resolveVersion,versionsOf} from './versions.mjs';

const basic={human:'人类玩家',...BOT_NAMES};
const displayName=a=>(a.favorite?'★ ':'')+a.name;

// Keep a single, shared chooser outside the scrolling seat list. There is
// never one hidden version menu (or a copy of the source) per seat.
export function seatControl({index,value,algorithms,used,choose,onOpen}){
 const label='席位 '+(index+1)+' 控制器';
 if(!algorithms.some(a=>a.versions?.length)&&!value.startsWith('pin:')){
  const select=element('select');
  select.setAttribute('aria-label',label);
  select.append(...Object.entries(basic).map(([key,name])=>option(key,name)),
   ...algorithms.map(a=>option('custom:'+a.id,displayName(a))));
  select.value=value;select.onchange=()=>choose(select.value);
  return select;
 }
 const seat=resolveVersion(value,algorithms),name=seat?.name??basic[value];
 const tag=seat?(value===seat.key?'当前 ':'固定 ')+'v'+seat.revision:'';
 const trigger=button('',()=>{onOpen();openPicker(index,value,algorithms,used,choose);},'seat-trigger');
 trigger.value=value;
 trigger.append(element('span','',name));
 if(tag)trigger.append(element('small',value===seat.key?'':'pinned',tag));
 trigger.title=name+' '+tag;
 trigger.setAttribute('aria-label',label+' · '+trigger.title);
 trigger.setAttribute('aria-haspopup','dialog');
 trigger.setAttribute('aria-controls','opponentPicker');
 return trigger;
}

export function searchTerms(input){
 const terms=input.trim().toLowerCase().split(/\s+/);
 const revision=terms.find(t=>/^v[1-9]\d*$/.test(t));
 return {revision:revision?Number(revision.slice(1)):null,
  matches:name=>terms.every(t=>t===revision||name.toLowerCase().includes(t))};
}

function openPicker(index,value,algorithms,used,choose){
 const dialog=$('opponentPicker'),search=$('opponentSearch'),list=$('opponentChoices');
 const selected=customKey(value);
 const priority=a=>selected==='custom:'+a.id?0:used.has('custom:'+a.id)?1:a.favorite?2:3;
 const rows=algorithms.slice().sort((a,b)=>priority(a)-priority(b));
 const families=rows.map(a=>({a,versions:versionsOf(a)}));
 const touch=window.matchMedia?.('(pointer: coarse)')?.matches;
 $('opponentTitle').textContent='席位 '+String(index+1).padStart(2,'0')+' · 选择选手';
 search.value='';
 search.autofocus=!touch;
 let choices=[];
 function item(ref,text,aria,cls){
  const node=button(text,()=>{
   dialog.close();choose(ref);
  },cls);
  node.value=ref;
  node.setAttribute('aria-label',aria);
  node.setAttribute('aria-pressed',String(value===ref));
  choices.push(node);
  return node;
 }
 function render(){
  const {matches,revision}=searchTerms(search.value);
  const nodes=[];choices=[];
  for(const {a,versions:all} of families){
   if(!matches(a.name+' '+(a.author??'')))continue;
   const current=a.revision??1;
   const versions=all.filter(v=>!revision||v.revision===revision);
   if(!versions.length)continue;
   const group=element('div','opponent-family');
   const name=displayName(a);
   if(!revision){
    const auto=item('custom:'+a.id,'',a.name+' 跟随当前 v'+current,'opponent-choice');
    auto.append(element('strong','',name),element('small','','跟随当前 v'+current));
    group.append(auto);
   }else group.append(element('strong','matched-name',name));
   const pins=element('div','opponent-pins');
   pins.append(element('span','','固定'));
   for(const v of versions){
    const chip=item(pinVersion(a.id,v.revision),'v'+v.revision,a.name+' 固定 v'+v.revision,'revision-chip');
    chip.title=a.name+' v'+v.revision+' · '+new Date(v.updated).toLocaleDateString('zh-CN');
    pins.append(chip);
   }
   group.append(pins);nodes.push(group);
  }
  if(!revision){
   const plain=Object.entries(basic).filter(([,name])=>matches(name)).map(([ref,name])=>item(ref,name,name,'opponent-choice'));
   if(selected||rows.some(a=>used.has('custom:'+a.id))||search.value.trim())nodes.push(...plain);
   else{
    nodes.unshift(...plain);
    choices=[...plain,...choices.slice(0,choices.length-plain.length)];
   }
  }
  if(!nodes.length)nodes.push(element('p','library-empty','没有匹配的选手或版本'));
  list.replaceChildren(...nodes);list.scrollTop=0;
 }
 search.oninput=render;
 dialog.onkeydown=e=>{
  if(e.isComposing||!choices.length)return;
  if(e.target===search&&e.key==='Enter'){
   e.preventDefault();choices[0].click();return;
  }
  const step={ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1}[e.key];
  if(!step||e.target===search&&['ArrowRight','ArrowLeft'].includes(e.key))return;
  e.preventDefault();
  const i=choices.indexOf(e.target);
  if(i===0&&step<0)search.focus();
  else choices[i<0?(step>0?0:choices.length-1):Math.min(choices.length-1,i+step)].focus();
 };
 dialog.onclick=e=>{
  if(e.target!==dialog)return;
  const r=dialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
 };
 $('closeOpponent').onclick=()=>dialog.close();
 dialog.onclose=()=>{
  if(dialog.open)return;
  list.replaceChildren();search.oninput=dialog.onkeydown=dialog.onclick=dialog.onclose=null;
 };
 dialog.style.height='';
 render();dialog.showModal();
 // Keep the search field stationary as filtering changes the result count.
 dialog.style.height=Math.ceil(dialog.getBoundingClientRect().height)+'px';
 if(touch)dialog.focus({preventScroll:true});else search.focus({preventScroll:true});
}
