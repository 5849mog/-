import {$,option,element} from './ui.mjs';
import {competition,modes,validBook,DEFAULT_ROUND_TIME,resourceDensities,resourceSupply} from './modes.mjs';
import {identity} from './analysis.mjs';
import {seatColor} from './render.mjs';

export function modeSettings({size,roster,apply,resize,error}){
 let active='classic',pages={},config=null;
 const select=$('competition');
 select.replaceChildren(...Object.entries(modes).map(([id,m])=>option(id,m.name)));
 $('density').replaceChildren(...resourceDensities.map(([value,label])=>option(String(value),label+' · '+value+'×')));
 const fields=['target','delay','points','capacity','density'];
 function remember(){
  pages[active]={config,wins:Number($('wins').value),roundTime:Number($('roundTime').value)};
  return {active,pages};
 }
 function selectPage(id){
  active=id;
  const p=pages[id];
  config=p?.config??competition({mode:id},Math.max(2,size()));
  $('wins').value=String(p?.wins??(id==='classic'?3:1));
  $('roundTime').value=String(p?.roundTime??DEFAULT_ROUND_TIME);
 }
 function adjust(){
  if(!config?.teams||config.teams.length===size())return;
  const count=Math.min(size(),Math.max(...config.teams)+1);
  const teams=Array.from({length:size()},(_,i)=>config.teams[i]<count?config.teams[i]:i%count);
  config.teams=new Set(teams).size>1?teams:teams.map((_,i)=>i%count);
 }
 function refresh(){
  adjust();
  select.value=active;
  const spec=modes[active];
  $('playerCount').min=active==='survival'?1:2;
  const timed=$('roundTime').value!=='0';
  const tie=timed?'达标或到时并列':'达标时并列';
  $('modeHelp').textContent=spec.help+(spec.target?tie+'，加时最多 10 秒。领先 1 分即胜，到时比精确分。':
   (timed?spec.timed:spec.untimed)??'');
  $('shuffleRelay').hidden=active!=='relay';
  $('modeReset').hidden=!config;
  $('wins').disabled=active==='survival';
  $('drawRule').hidden=active==='survival';
  $('teamChoice').hidden=!spec.teams;
  $('teamPlay').checked=!!config?.teams;
  $('teamSetup').hidden=!config?.teams;
  $('teamCount').max=size();
  $('teamCount').value=config?.teams?Math.max(...config.teams)+1:2;
  $('teamRadio').checked=!!config?.radio;
  const resource=active==='resource';
  $('densityHint').hidden=!resource;
  if(resource){
   config.density??=1;
   const {initial,interval,limit}=resourceSupply(size(),config.density);
   $('densityHint').textContent='开局最多 '+initial+' 处 · 每 '+interval/60+' 秒补 1 处 · 满 '+limit+' 处暂停补给';
  }
  for(const k of fields){
   $(k+'Field').hidden=!config?.[k];
   $(k).value=config?.[k]??'';
  }
  $('modeOptions').hidden=!spec.teams&&!spec.target&&!spec.required;
  const summary=config?.target?'目标 '+config.target+' 分':config?.teams?'分队与协作':'玩法设置';
  $('modeBrief').textContent=summary+(resource?' · 资源密度 '+config.density+'×':'');
  $('openEval').textContent=config?'经典标准评测 ↗':'标准评测 ↗';
 }
 function update(patch){
  try{config=competition({...config,...patch},size());}
  catch(e){error(e.message);refresh();return false;}
  apply();return true;
 }
 select.onchange=()=>{
  remember();selectPage(select.value);
  if(size()===1&&active!=='survival')resize(2);
  else apply();
 };
 $('modeReset').onclick=()=>{delete pages[active];selectPage(active);apply();};
 for(const k of fields)$(k).onchange=()=>update({[k]:Number($(k).value)});
 $('teamPlay').onchange=()=>update({teams:$('teamPlay').checked?roster().map((_,i)=>i%2):null});
 $('teamRadio').onchange=()=>update({radio:$('teamRadio').checked});
 function distribute(kind){
  const n=Number($('teamCount').value);
  if(!Number.isInteger(n)||n<2||n>size()){error('队数应介于 2 和参赛人数之间');refresh();return;}
  const keys=new Map();
  const teams=roster().map((seat,i)=>{
   const key=identity(seat);
   if(!keys.has(key))keys.set(key,keys.size);
   return (kind==='algorithm'?keys.get(key):i)%n;
  });
  if(kind==='shuffle')for(let i=teams.length-1;i>0;i--){
   const j=Math.floor(Math.random()*(i+1));[teams[i],teams[j]]=[teams[j],teams[i]];
  }
  update({teams});
 }
 for(const n of [2,3,5])$('squad'+n).onclick=()=>{
  config.teams=Array.from({length:n*2},(_,i)=>i%2);
  if(size()===2*n)apply();else resize(2*n);
 };
 $('teamCount').onchange=()=>distribute('even');
 for(const k of ['even','shuffle','algorithm'])$('teams-'+k).onclick=()=>distribute(k);
 function seat(row,i){
  if(!config?.teams)return;
  const input=element('input','team-seat');
  input.type='number';input.min=1;input.max=size();input.value=config.teams[i]+1;
  input.title='队伍编号';input.setAttribute('aria-label','席位 '+(i+1)+' 队伍编号');
  input.style.color=seatColor(config.teams[i]);
  input.onchange=()=>{
   const teams=config.teams.slice();teams[i]=Number(input.value)-1;
   if(!update({teams}))input.value=config.teams[i]+1;
  };
  row.append(input);
 }
 return {refresh,remember,seat,get config(){return config;},get active(){return active;},
  load(saved){
   const valid=validBook(saved);
   pages=valid?structuredClone(saved.pages):{};
   active=valid?saved.active:'classic';
   config=pages[active]?.config??competition({mode:active},Math.max(2,size()));
  },
  restore(c){active=c?.mode??'classic';config=structuredClone(c??null);}
 };
}
