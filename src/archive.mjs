import {modes,labels,modeName,modeSummary,resultText,won} from './modes.mjs';
import {$,element,option,button,seatName,download} from './ui.mjs';
import {identity} from './analysis.mjs';
import {csvRows} from './algorithm-source.mjs';
import {scoreRounds,historyRatings,indexText} from './rating.mjs';
import {seatColor} from './render.mjs';
import {seconds} from './performance.mjs';
import {DT} from './engine.mjs';

const fields=['historySearch','historySource','historyMode','historyFlag','historySort','historyGame'];
const names=h=>h.seats.map(s=>s.name+(s.revision?' v'+s.revision:'')).join(' ');
const flags={
 replay:h=>!!h.replay,partial:h=>!!h.partial,draw:h=>!h.partial&&h.winner===null,
 error:h=>h.rounds.some(r=>r.failedSeats?.length),human:h=>h.seats.some(s=>s.key==='human')
};
export function filterHistory(history,{query='',source,mode,flag,sort,game,batch,player,map}={}){
 const tokens=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 const rows=history.filter(h=>{
  if(game&&game!=='all'&&(h.competition?.mode??'classic')!==game)return false;
  if(player&&!h.seats.some(s=>identity(s)===player))return false;
  if(map&&(h.mapKey||h.map)!==map)return false;
  if(batch&&h.evaluationId!==batch)return false;
  if(source==='daily'&&h.evaluationId||source==='evaluation'&&!h.evaluationId)return false;
  if(mode==='duel'&&h.seats.length!==2||mode==='melee'&&h.seats.length<=2)return false;
  if(Object.hasOwn(flags,flag)&&!flags[flag](h))return false;
  if(!tokens.length)return true;
  const text=[modeSummary(h.competition),h.map,h.seed,names(h),...h.rounds.map(r=>r.seed)].join(' ').toLowerCase();
  return tokens.every(t=>text.includes(t));
 });
 const compare={oldest:(a,b)=>a.date-b.date,duration:(a,b)=>b.ticks-a.ticks,size:(a,b)=>b.seats.length-a.seats.length};
 return Object.hasOwn(compare,sort)?rows.sort(compare[sort]):rows;
}
export function historyCsv(rows){
 const table=[['日期','地图','种子','席位','算法','胜局','是否冠军','射击','命中','淘汰','综合指数','有效局数','来源','版本','评测批次','出生点偏移','时长(秒)','战报编号','竞技模式']];
 for(const h of rows){
  const scores=scoreRounds(h.rounds);
  h.seats.forEach((s,i)=>{
   const totals=['shots','hits','kills'].map(k=>h.rounds.length?h.rounds.reduce((n,r)=>n+r[k][i],0):'');
   table.push([new Date(h.date).toISOString(),h.map,h.seed??'',i+1,s.name,h.score[i],
    h.partial?'未完赛':h.winner===null?'平局':won(h.competition,i,h.winner)?'是':'否',...totals,scores[i]?.index?.toFixed(3)??'',scores[i]?.rated??0,
    h.evaluationId?'标准评测':'日常对局',s.revision??'',h.evaluationId??'',h.spawnOffset,(h.ticks*DT).toFixed(2),h.id,modeName(h.competition)]);
  });
 }
 return csvRows(table);
}
// One result per actually deployed seat. A reserve cannot improve its own win rate by sitting out.
const contribution={control:'points',domination:'points',zone:'alive',crown:'held',team:'assists',respawn:'points',resource:'delivered',relay:'streak',survival:'waves'};
export function modeRanking(rows,id){
 const table=new Map(),scope=rows.filter(h=>h.competition?.mode===id);
 const ratings=historyRatings(scope);
 for(const h of scope){
  for(const r of h.rounds){
   if(r.failedSeats?.length)continue;
   h.seats.forEach((s,i)=>{
    const stats=r.game.stats[i];
    if(stats.entries===0)return;
    const key=identity(s),p=table.get(key)??{index:ratings.get(key)?.index??null,name:s.name+(s.revision?' v'+s.revision:''),games:0,wins:0,best:0,total:0};
    p.games++;p.wins+=Number(won(h.competition,i,r.winner));
    const value=stats[contribution[id]];p.total+=value;p.best=Math.max(p.best,value);table.set(key,p);
   });
  }
 }
 return [...table.values()].sort((a,b)=>(b.index??-1)-(a.index??-1)||(id==='survival'?b.best-a.best:0)||b.wins/b.games-a.wins/a.games||b.games-a.games||b.total-a.total);
}
function showModeRanking(rows,id){
 const box=$('modeRanks');
 box.hidden=!modes[id]||id==='classic';
 if(box.hidden)return;
 $('modeBasis').textContent='按综合指数降序，指数按局面去重，胜率按出场席次统计。'+
  '使用筛选内已结算小局，含平局，排除算法异常局。分队按队伍结果统计。';
 const result=modeRanking(rows,id);
 const record=['survival','relay'].includes(id);
 const label=(record?'最佳':'场均')+labels[contribution[id]];
 $('modeLeaders').replaceChildren(...result.map((p,i)=>{
  const row=element('div');
  row.append(element('span','',i+1+'　'+p.name+' · 指数 '+indexText(p.index)),element('b','',label+' '+(record?p.best:(p.total/p.games).toFixed(1))+' · '+
   p.wins+'/'+p.games+'　'+(100*p.wins/p.games).toFixed(1)+'%'));
  return row;
 }));
 if(!result.length)$('modeLeaders').textContent='暂无有效样本';
}
export function createArchive({getHistory,openReport,reuse,play,playClips}){
 const list=$('historyList');
 for(const [id,m] of Object.entries(modes))$('historyGame').append(option(id,m.name));
 let limit=12,rows=[],sourceRef,batch=null,subject=null;
 function card(h){
  const box=element('article','library-card history-card'),players=element('div','history-players');
  box.dataset.match=h.id;
  box.append(element('h3','',h.map+' · '+(h.competition?modeSummary(h.competition)+' · '+h.seats.length+' 席':h.seats.length===2?'单挑':h.seats.length+' 方混战')+(h.evaluationId?' · 标准评测':'')),
   element('p','',new Date(h.date).toLocaleString('zh-CN')+(h.seed!==null?' · 种子 '+h.seed:'')),
   element('p',h.partial?'tip':'winner',h.partial?'未完赛 · 仅统计已结束的小局':h.competition?resultText(h.competition,h.winner,h.winner==null?'':seatName(h.seats,h.winner)):h.winner===null?'比赛平局':'冠军 · '+seatName(h.seats,h.winner)),players);
  let visible=0;
  function addSeats(end){
   for(;visible<Math.min(h.seats.length,end);visible++){
    const line=element('div','history-line');
    line.append(element('span','',(h.competition?.teams?'队 '+(h.competition.teams[visible]+1)+' · ':'')+seatName(h.seats,visible)),element('b','score-count',String(h.score[visible])));
    line.style.color=seatColor(h.competition?.teams?.[visible]??visible);players.append(line);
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
   const [query,source,mode,flag,sort,game]=fields.map(id=>$(id).value);
   rows=filterHistory(sourceRef,{query,source,mode,flag,sort,game,batch,player:subject?.key,map:subject?.map});
   showModeRanking(rows,game);
   list.replaceChildren();
   const n=rows.reduce((a,h)=>a+h.rounds.length,0);
   $('historyCount').textContent=(batch?'本次评测 · ':subject?subject.name+' · ':'')+rows.length+' / '+sourceRef.length+' 份战报 · '+n+' 局 · '+rows.filter(h=>h.replay).length+' 份回放';
   const count=rows.reduce((n,h)=>n+(h.replay?.favorites?.length??0),0);
   $('playlistActions').hidden=!rows.some(h=>h.replay);
   $('showFavorites').hidden=!count;
   $('showFavorites').textContent='收藏片段 · '+count;
   $('historyReset').hidden=!batch&&!subject&&!query&&[source,mode,flag,sort,game].every(x=>x==='all');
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
  if(subject){$('historyGame').value=subject.game??'all';$('historyMode').value=subject.mode;$('historySource').value=subject.source;}
 }
 for(const key of fields)$(key)[key==='historySearch'?'oninput':'onchange']=()=>{limit=12;render();};
 $('showPlaylist').onclick=()=>playClips(rows);
 $('showFavorites').onclick=()=>playClips(rows,true);
 $('moreHistory').onclick=()=>{limit+=12;render(true);};
 $('historyReset').onclick=()=>{reset();render();};
 $('exportHistory').onclick=()=>download('ricochet-history.csv',historyCsv(rows),'text/csv;charset=utf-8');
 return {render,reset,stale:()=>sourceRef!==getHistory()};
}
