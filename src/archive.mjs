import {$,element,button,seatName,download} from './ui.mjs';
import {identity} from './analysis.mjs';
import {csvRows} from './algorithm-source.mjs';
import {scoreRounds} from './rating.mjs';
import {seatColor} from './render.mjs';
import {seconds} from './performance.mjs';
import {DT} from './engine.mjs';

const fields=['historySearch','historySource','historyMode','historyFlag','historySort'];
const names=h=>h.seats.map(s=>s.name+(s.revision?' v'+s.revision:'')).join(' ');
const flags={
 replay:h=>!!h.replay,partial:h=>!!h.partial,draw:h=>!h.partial&&h.winner===null,
 error:h=>h.rounds.some(r=>r.failedSeats?.length),human:h=>h.seats.some(s=>s.key==='human')
};
export function filterHistory(history,{query='',source,mode,flag,sort,batch,player,map}={}){
 const tokens=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 const rows=history.filter(h=>{
  if(player&&!h.seats.some(s=>identity(s)===player))return false;
  if(map&&(h.mapKey||h.map)!==map)return false;
  if(batch&&h.evaluationId!==batch)return false;
  if(source==='daily'&&h.evaluationId||source==='evaluation'&&!h.evaluationId)return false;
  if(mode==='duel'&&h.seats.length!==2||mode==='melee'&&h.seats.length<=2)return false;
  if(Object.hasOwn(flags,flag)&&!flags[flag](h))return false;
  if(!tokens.length)return true;
  const text=[h.map,h.seed,names(h),...h.rounds.map(r=>r.seed)].join(' ').toLowerCase();
  return tokens.every(t=>text.includes(t));
 });
 const compare={oldest:(a,b)=>a.date-b.date,duration:(a,b)=>b.ticks-a.ticks,size:(a,b)=>b.seats.length-a.seats.length};
 return Object.hasOwn(compare,sort)?rows.sort(compare[sort]):rows;
}
export function historyCsv(rows){
 const table=[['日期','地图','种子','席位','算法','胜局','是否冠军','射击','命中','淘汰','综合指数','有效局数','来源','版本','评测批次','出生点偏移','时长(秒)','战报编号']];
 for(const h of rows){
  const scores=scoreRounds(h.rounds);
  h.seats.forEach((s,i)=>{
   const totals=['shots','hits','kills'].map(k=>h.rounds.length?h.rounds.reduce((n,r)=>n+r[k][i],0):'');
   table.push([new Date(h.date).toISOString(),h.map,h.seed??'',i+1,s.name,h.score[i],
    h.partial?'未完赛':h.winner===null?'平局':h.winner===i?'是':'否',...totals,scores[i]?.index?.toFixed(3)??'',scores[i]?.rated??0,
    h.evaluationId?'标准评测':'日常对局',s.revision??'',h.evaluationId??'',h.spawnOffset,(h.ticks*DT).toFixed(2),h.id]);
  });
 }
 return csvRows(table);
}
export function createArchive({getHistory,openReport,reuse,play}){
 const list=$('historyList');
 let limit=12,rows=[],sourceRef,batch=null,subject=null;
 function card(h){
  const box=element('article','library-card history-card'),players=element('div','history-players');
  box.dataset.match=h.id;
  box.append(element('h3','',h.map+' · '+(h.seats.length===2?'单挑':h.seats.length+' 方混战')+(h.evaluationId?' · 标准评测':'')),
   element('p','',new Date(h.date).toLocaleString('zh-CN')+(h.seed!==null?' · 种子 '+h.seed:'')),
   element('p',h.partial?'tip':'winner',h.partial?'未完赛 · 仅统计已结束的小局':h.winner===null?'比赛平局':'冠军 · '+seatName(h.seats,h.winner)),players);
  let visible=0;
  function addSeats(end){
   for(;visible<Math.min(h.seats.length,end);visible++){
    const line=element('div','history-line');
    line.append(element('span','',seatName(h.seats,visible)),element('b','score-count',String(h.score[visible])));
    line.style.color=seatColor(visible);players.append(line);
   }
  }
  addSeats(6);
  if(visible<h.seats.length){
   const more=button('显示全部 '+h.seats.length+' 席',()=>{addSeats(h.seats.length);more.hidden=true;},'link');
   box.append(more);
  }
  const actions=element('div','card-actions');
  actions.append(button('复用配置',()=>reuse(h)));
  if(h.replay)actions.append(button('回放',()=>play(h)));
  if(h.rounds.length){
   box.append(element('p','',h.rounds.length+' 局 · '+seconds(h.ticks*DT)+(flags.error(h)?' · 存在异常局':'')));
   actions.append(button('实战分析',()=>openReport([h]),'primary'));
  }
  box.append(actions);return box;
 }
 function render(append=false){
  if(!append||sourceRef!==getHistory()){
   sourceRef=getHistory();
   const [query,source,mode,flag,sort]=fields.map(id=>$(id).value);
   rows=filterHistory(sourceRef,{query,source,mode,flag,sort,batch,player:subject?.key,map:subject?.map});
   list.replaceChildren();
   const n=rows.reduce((a,h)=>a+h.rounds.length,0);
   $('historyCount').textContent=(batch?'本次评测 · ':subject?subject.name+' · ':'')+rows.length+' / '+sourceRef.length+' 份战报 · '+n+' 局 · '+rows.filter(h=>h.replay).length+' 份回放';
   $('historyReset').hidden=!batch&&!subject&&!query&&[source,mode,flag,sort].every(x=>x==='all');
   $('exportHistory').textContent=rows.length===sourceRef.length?'导出战绩 CSV':'导出筛选结果 CSV';
   $('exportHistory').disabled=!rows.length;
   if(!rows.length)list.append(element('div','library-empty',batch?'这次评测没有符合条件的留存单局。':sourceRef.length?'没有匹配的战报，可以重置筛选。':'暂无已结算的小局。'));
  }
  for(const h of rows.slice(list.children.length,limit))list.append(card(h));
  $('moreHistory').hidden=limit>=rows.length;
 }
 function reset(id=null,player=null){
  subject=player;
  batch=id;limit=12;
  for(const key of fields)$(key).value=key==='historySearch'?'':'all';
  $('historySource').disabled=!!batch;
  if(batch)$('historySource').value='evaluation';
  if(subject){$('historyMode').value=subject.mode;$('historySource').value=subject.source;}
 }
 for(const key of fields)$(key)[key==='historySearch'?'oninput':'onchange']=()=>{limit=12;render();};
 $('moreHistory').onclick=()=>{limit+=12;render(true);};
 $('historyReset').onclick=()=>{reset();render();};
 $('exportHistory').onclick=()=>download('ricochet-history.csv',historyCsv(rows),'text/csv;charset=utf-8');
 return {render,reset,stale:()=>sourceRef!==getHistory()};
}
