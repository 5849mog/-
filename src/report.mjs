import {labels,modeSummary,resultText,teamName,scoreText} from './modes.mjs';
import {timeline} from './timeline.mjs';
import {indexText} from './rating.mjs';
import {ratingPanel} from './rating-view.mjs';
import {ms,identity} from './analysis.mjs';
import {showReplay} from './replay-view.mjs';
import {$,element,button,option,seatName,download} from './ui.mjs';
import {write} from './hud.mjs';
import {DT} from './engine.mjs';
import {seatColor} from './render.mjs';
import {csvRows} from './algorithm-source.mjs';
import {performanceRows,algorithmRows,orderedSeats,decimal,percent,seconds,roundCsvRows,seriesCsvRows} from './performance.mjs';
// Build charts only on demand. Opening a report never starts a second simulation.
const metrics={
 ...Object.fromEntries(Object.entries(labels).map(([k,name])=>[k,[name,'当前玩法的实测数据。'] ])),
 objectivePoints:[labels.objectivePoints,'本局或所选局次的个人积分。',scoreText],
 index:['综合指数','满分 100。对抗局已登场席位平均 50 分，生存按挑战表现计分。点击选手后展开综合指数，查看各项得分。',indexText],
 winRate:['胜局率','胜局数 ÷ 参赛席次，平局计入分母。',percent],
 accuracy:['命中率','命中对手次数 ÷ 射击次数。未开火显示 —。',percent],
 hits:['命中次数','只计对手实际扣血的次数。'],
 kills:['淘汰次数','只计让对手生命值归零的最后一次命中。'],
 assists:['助攻','曾命中该对手，最终由其他选手淘汰。每名对手每局最多计一次，自伤出局不计。'],
 bank:['反弹命中','至少反弹一次后命中对手，每次命中只算一次。'],
 received:['承受伤害','来自对手和自身的全部有效伤害。'],
 net:['净伤害','命中对手次数减去承受伤害，向左为负。'],
 survival:['存活占比','存活时间 ÷ 所选各局总时长。',percent],
 rank:['平均排名','存活者按剩余生命排名，出局越晚排名越高。并列取平均名次，越小越好。'],
 top:['前 25% 率','进入前四分之一的局数占比，席位数向上取整。',percent],
 comeback:['逆转率','曾在存活时落后其他选手生命值，最终获胜的比例。',percent],
 average:['平均决策','每次决策耗时，含自定义算法通信等待。越小越快。',ms],
 p95:['P95 决策','95% 的决策用时不超过该值。',ms],
 distance:['移动距离','按实际走过的地图距离累计，原地撞墙不计。']
};
export function showReport(matches,onClose,play=showReplay){
 const mode=$('reportMode'),events=timeline();
 let lastLower=false,grouped=false,allGames=false,individual,rounds,seat=matches.at(-1).winner??0;
 const dialog=$('report'),game=$('reportGame'),scope=$('reportRound'),metric=$('reportMetric');
 const bars=$('reportBars'),order=$('reportOrder');
 const columns=['outgoing','incoming'];
 let column='outgoing',direction='desc';
 let match,round,rows,selected=0;
 const seatBars=[];
 const name=i=>grouped?rows[i].name:seatName(match.seats,i);
 const color=i=>seatColor(match.competition?.teams?.[i]??(grouped?rows[i].members[0]:i));
 function showPlayer(i){
  seatBars[selected].setAttribute('aria-pressed','false');
  selected=i;
  seatBars[i].setAttribute('aria-pressed','true');
  const p=rows[i];
  if(!grouped)seat=i;
  else if(!p.members.includes(seat))seat=p.members[0];
  write($('playerTitle'),name(i));$('playerTitle').style.color=color(i);
  const indexBox=$('playerIndex'),expanded=indexBox.lastChild?.open;
  indexBox.replaceChildren();
  if(p.rated!=null){
   const panel=ratingPanel(p,'有效 '+p.rated+' / '+rounds.length+' 局',
    '先按每局评分，再对有效局和同算法席位取平均。有算法异常的局次整体排除。单局分只反映本局表现。');
   panel.open=!!expanded;indexBox.append(panel);
  }
  const items=grouped?[
   ['胜局率',percent(p.winRate)],['胜局 / 席次',p.wins+' / '+p.samples],
   ['命中率',percent(p.accuracy)],['命中 / 射击',p.totalHits+' / '+p.totalShots],
   ['平均命中',decimal(p.hits)],['平均淘汰',decimal(p.kills)]
  ]:[
   ['命中率',percent(p.accuracy)],['命中 / 射击',p.hits+' / '+p.shots],
   ['淘汰',p.kills],round?['剩余生命',p.hp+' HP']:['胜局',p.wins]
  ];
  if(p.fields){
   if(match.competition.teams)items.unshift(['队伍',teamName(match.competition,rounds[0].game.sides[i])]);
   if(round&&match.competition.mode!=='survival')items.unshift(['本方成绩',scoreText(round.game.scores[i])]);
   items.unshift(...p.fields.filter(k=>k!=='alive'&&k!=='assists').map(k=>[labels[k],k==='objectivePoints'?scoreText(p[k]):decimal(p[k])]));
  }
  if(!grouped&&p.winRate!=null)items.push(['胜局率',percent(p.winRate)]);
  if(p.against){
   items.push(['直击 / 反弹',(p.hits-p.bank)+' / '+p.bank],['承伤 / 自伤',p.received+' / '+p.self],
    ['净伤害',p.net],['移动距离',decimal(p.distance)],['存活时间',seconds(p.alive)],['存活占比',percent(p.survival)]);
   if(rows.length>2||p.fields?.includes('assists'))items.push(['助攻',p.assists]);
   if(round)items.push(['首次命中',seconds(p.first)]);
  }
  if(grouped&&p.net!=null){
   items.push(['平均净伤害',decimal(p.net)],['平均存活',seconds(p.alive)],['平均移动',decimal(p.distance)],['异常席位',p.failed]);
  }
  if(p.rank!=null)items.push(['平均排名',decimal(p.rank)],['前 25% 率',percent(p.top)],['逆转率',percent(p.comeback)]);
  if(p.decisions)items.push(['平均决策',ms(p.average)],['P95 决策',ms(p.p95)],['决策次数',p.decisions]);
  $('playerStats').replaceChildren(...items.map(([key,value])=>{
   const cell=element('div');cell.append(element('dt','',key),element('dd','',value));return cell;
  }));
  events.select(allGames?matches:[match],seat,round,!grouped&&!!p.against);
  $('matchups').hidden=!p.against||rows.length<2;
  if(p.against&&rows.length>1)showOpponents();else $('opponents').replaceChildren();
  write($('reportNote'),p.fields?'承伤只统计弹丸。纪录取最高，名次与剩余人数取平均。':grouped?'每个席位每局计一次。均值按参赛席次计算，命中率按总命中和总射击计算。':p.against?'承伤包含自伤。净伤害 = 命中对手次数 − 承伤。时间按模拟时钟计算。':'旧档案仅显示当时记录的指标。');
 }
 function showOpponents(){
  const outgoing=rows.map((_,j)=>rows[selected].against[j]??0);
  const incoming=rows.map(other=>other.against[selected]??0);
  const list=$('opponents');
  list.replaceChildren();
  for(const key of columns){
   $(key+'Header').setAttribute('aria-sort',key!==column?'none':direction==='desc'?'descending':'ascending');
  }
  for(const j of orderedSeats(column==='outgoing'?outgoing:incoming,direction)){
   if(j===selected)continue;
   const tr=element('tr'),who=element('th','',name(j));who.style.color=color(j);who.scope='row';
   tr.append(who,element('td','',outgoing[j]),element('td','',incoming[j]));list.append(tr);
  }
  $('opponentList').scrollTop=0;
 }
 for(const key of columns)$(key+'Sort').onclick=()=>{
  direction=column===key&&direction==='desc'?'asc':'desc';
  column=key;showOpponents();
 };
 function chart(){
  const key=metric.value,[,hint,format=decimal]=metrics[key],signed=key==='net';
  const limit=format===percent||key==='index'?100:rows.reduce((m,p)=>Math.max(m,Math.abs(p[key]??0)),1);
  bars.replaceChildren();seatBars.length=0;
  for(const i of orderedSeats(rows.map(p=>p[key]),order.value)){
   const p=rows[i];
   const row=button('',()=>showPlayer(i),'compare'),track=element('span','bar-track'),fill=element('i');
   const value=p[key],width=Math.abs(value??0)/limit*(signed?50:100);
   seatBars[i]=row;
   row.dataset.seat=String(i);
   row.setAttribute('aria-pressed',String(i===selected));
   row.style.setProperty('--seat',color(i));
   track.classList.toggle('signed',signed||key==='index');
   fill.style.width=width+'%';fill.style.left=(signed?50-(value<0?width:0):0)+'%';
   track.append(fill);
   const label=element('span','bar-label',name(i));label.title=name(i);
   const detail=grouped?p.members.length+' 席'+(p.failed?' · 异常 '+p.failed:''):
    p.failed?'算法异常':p.entries===0?'未登场':round?p.hp+' HP':p.wins+' 胜局';
   const sub=element('small','',detail);
   if(p.failed)sub.className='error';
   label.append(sub);
   const number=element('strong','',format(value));
   if(key==='accuracy')number.append(element('small','',(p.totalHits??p.hits)+' / '+(p.totalShots??p.shots)));
   row.append(label,track,number);
   bars.append(row);
  }
  bars.scrollTop=0;
  write($('reportHint'),key==='index'?hint:(grouped?'非百分比指标按每席每局取均值。':'点击选手查看个人数据。')+hint);
 }
 function refreshRows(){
  rows=grouped?algorithmRows(match.seats,individual,rounds.length):individual;
  selected=grouped?rows.findIndex(r=>r.members.includes(seat)):seat;
  const previous=metric.value,keys=Object.keys(metrics).filter(k=>Object.hasOwn(rows[0],k)&&k!=='points'&&(k!=='assists'||individual.length>2));
  metric.replaceChildren(...keys.map(k=>option(k,metrics[k][0])));
  metric.value=keys.includes(previous)?previous:rows[0].fields?'index':'accuracy';
  if(previous!==metric.value)order.value='desc';
  order.options[2].textContent=grouped?'按出场':'按席位';
  chart();showPlayer(selected);
 }
 function changeRound(){
  round=allGames?null:match.rounds[Number(scope.value)];
  rounds=allGames?matches.flatMap(m=>m.rounds):round?[round]:match.rounds;
  individual=performanceRows(rounds);
  if(rounds.length>1)for(const row of individual)row.winRate=100*row.wins/rounds.length;
  const result=round||match;
  write($('reportSummary'),allGames?match.map+' · '+matches.length+' 场'+(matches.some(m=>m.partial)?'（含未完赛）':'')+' · '+rounds.length+' 局':
   modeSummary(match.competition)+' · '+match.map+' · '+seconds(result.ticks*DT)+' · '+
   (round?'本局 ':'')+(result.partial?'未完赛':resultText(match.competition,result.winner,result.winner===null?'':seatName(match.seats,result.winner)))+(round||individual.length>8?'':' · 胜局 '+match.score.join(' : ')));
  refreshRows();
 }
 function changeMatch(){
  allGames=game.value==='all';
  match=allGames?matches[0]:matches[Number(game.value)];
  $('playReport').hidden=allGames||!match.replay;
  $('playReport').onclick=()=>{
   const index=match.rounds.indexOf(round);
   const tick=index>0?match.rounds.slice(0,index).reduce((n,r)=>n+r.ticks,1):0;
   play(match,{tick,seat:grouped?-1:seat});
  };
  scope.disabled=allGames;
  scope.replaceChildren(option('-1',allGames?'全部局次':(match.partial?'已结算':'整场')+' · '+match.rounds.length+' 局'));
  if(!allGames)match.rounds.forEach((r,i)=>scope.append(
   option(String(i),'第 '+r.round+' 局 · '+(resultText(match.competition,r.winner,(r.winner+1)+' 号')))));
  scope.value='-1';changeRound();
 }
 mode.hidden=!!matches[0].competition||new Set(matches[0].seats.map(identity)).size===matches[0].seats.length;
 mode.value='seat';
 mode.onchange=()=>{grouped=mode.value==='algorithm';refreshRows();};
 game.hidden=matches.length===1;
 game.replaceChildren(...matches.map((m,i)=>option(String(i),'第 '+(i+1)+' 场'+(m.partial?'（未完赛）':'')+' · 种子 '+m.seed)));
 if(matches.length>1)game.append(option('all','汇总全部 '+matches.length+' 场'));
 game.value=String(matches.length-1);metric.value=matches[0].competition?'index':'accuracy';order.value='desc';
 game.onchange=changeMatch;scope.onchange=changeRound;order.onchange=chart;
 metric.onchange=()=>{
  if(metric.value==='index')order.value='desc';
  else if(order.value!=='seat'&&['rank','place','average','p95'].includes(metric.value))order.value='asc';
  else if(order.value!=='seat'&&order.value==='asc'&&lastLower)order.value='desc';
  lastLower=['rank','place','average','p95'].includes(metric.value);chart();
 };
 $('roundCsv').onclick=()=>download(allGames?'ricochet-series.csv':'ricochet-rounds-'+(match.seed??'archive')+'.csv',
  csvRows(allGames?seriesCsvRows(matches):roundCsvRows(match)),'text/csv;charset=utf-8');
 dialog.onclose=()=>{
  events.clear();bars.replaceChildren();$('opponents').replaceChildren();
  for(const key of columns)$(key+'Sort').onclick=null;
  $('playReport').onclick=mode.onchange=game.onchange=scope.onchange=metric.onchange=order.onchange=$('roundCsv').onclick=dialog.onclose=null;
  onClose();
 };
 changeMatch();dialog.showModal();dialog.scrollTop=0;
}
