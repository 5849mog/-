import {plannedConcurrency} from './evaluation-pool.mjs';
import {compareRatings,criteria,historyRatings,sampleLabel,RATING_MIN_ROUNDS,indexText,mapSensitivity,INDEX_VERSION} from './rating.mjs';
import {ratingPanel} from './rating-view.mjs';
import {$,element,option,button,download} from './ui.mjs';
import {csvRows} from './algorithm-source.mjs';
import {evaluate,trialCount,evaluationCsv} from './evaluation.mjs';
import {PRESETS} from './maps.mjs';
import {percent,decimal,performanceRows} from './performance.mjs';
import {identity,ms} from './analysis.mjs';
import {diffLines,versionsOf} from './versions.mjs';

const title=s=>s.name+(s.revision?' v'+s.revision:'');
const note=text=>element('p','tip',text);
const ratio=(a,b)=>b?percent(100*a/b):'—';
function table(parent,headers,rows){
 const wrap=element('div','data-scroll'),grid=element('table'),head=element('thead'),body=element('tbody');
 function line(values,header=false){
  const tr=element('tr');
  values.forEach((v,i)=>{
   const cell=element(header||!i?'th':'td','',v);
   if(header||!i)cell.scope=header?'col':'row';
   tr.append(cell);
  });
  return tr;
 }
 head.append(line(headers,true));
 for(const row of rows)body.append(line(row));
 grid.append(head,body);wrap.append(grid);parent.append(wrap);
}
function drawRadar(parent,values){
 const canvas=element('canvas','radar');
 canvas.width=660;canvas.height=388;
 const c=canvas.getContext('2d');c.scale(2,2);c.translate(165,97);
 const axis=i=>i*Math.PI*2/values.length-Math.PI/2;
 function ring(size,fill){
  c.beginPath();
  values.forEach(([,v],i)=>{
   const r=65*(fill?(v??0)/100:size);
   c.lineTo(r*Math.cos(axis(i)),r*Math.sin(axis(i)));
  });
  c.closePath();c.strokeStyle=fill?'#c1f671':'#384557';c.stroke();
  if(fill){c.fillStyle='#c1f6712b';c.fill();}
 }
 for(const k of [.25,.5,.75,1])ring(k,false);
 ring(1,true);c.textAlign='center';c.textBaseline='middle';c.font='11px system-ui';c.fillStyle='#e4eef5';
 for(const [i,[name,v]] of values.entries())c.fillText(name+' '+ratio(v,100),104*Math.cos(axis(i)),82*Math.sin(axis(i)));
 canvas.setAttribute('aria-label',values.map(([k,v])=>k+ratio(v,100)).join('，'));
 canvas.setAttribute('role','img');parent.append(canvas);
}
function mapsTable(parent,maps){
 parent.append(element('h3','','分地图表现'));
 const rated=maps.some(m=>'index' in m);
 table(parent,['地图','胜局','参赛席次','胜局率',...(rated?['综合指数']:[])],
  maps.map(m=>[m.name,m.wins,m.games,ratio(m.wins,m.games),...(rated?[indexText(m.index)]:[])]));
}
export function showInsights(bot,history,onClose){
 const dialog=$('insights'),picker=$('insightVersion'),body=$('insightBody');
 $('insightTitle').textContent=bot.name+' · 战绩趋势';
 const options=bot.custom?versionsOf(bot):[{revision:1}];
 picker.replaceChildren(...options.map(v=>option(String(v.revision),'版本 v'+v.revision)));
 picker.hidden=options.length<2;picker.value=String(bot.revision??1);
 function draw(){
  body.replaceChildren();
  const key=identity({key:bot.key,revision:Number(picker.value)});
  const games=[],maps=new Map();
  let wins=0,samples=0,duels=0,won=0,top=0,behind=0,turns=0,shots=0,hits=0,alive=0,detailed=0;
  for(const m of history.slice().reverse()){
   if(m.competition)continue;
   const ids=m.seats.flatMap((s,i)=>identity(s)===key?[i]:[]);
   if(!ids.length||!m.rounds.length)continue;
   const rows=performanceRows(m.rounds);
   let score=0;
   const size=ids.length*m.rounds.length;
   const map=maps.get(m.map)||{name:m.map,wins:0,games:0};
   for(const i of ids){
    const p=rows[i];score+=p.wins;shots+=p.shots;hits+=p.hits;
    if(p.rank!=null){
     detailed+=m.rounds.length;top+=p.top*m.rounds.length;
     behind+=p.behind;turns+=p.turns;alive+=p.survival*m.rounds.length;
    }
   }
   if(m.seats.length===2&&ids.length===1){duels+=size;won+=score;}
   samples+=size;wins+=score;map.games+=size;map.wins+=score;maps.set(m.map,map);
   games.push({rate:100*score/size,date:m.date,map:m.map});
  }
  const score=historyRatings(history).get(key);
  if(score){
   const swing=score.swing==null?'再完成一个不同的小局，就能查看单局对指数的影响。':
    '去掉任一去重样本，指数最多变化 '+indexText(score.swing)+' 分。';
   body.append(ratingPanel(score,sampleLabel(score),
    '每个有效小局结算后即计分，未完赛也保留。相同局面先取均值，同版本多席合并，对抗局纯镜像不计。满 '+RATING_MIN_ROUNDS+' 个不同小局后取消暂定。'),
    note('覆盖 '+score.maps+' 张地图。'+swing+(score.maps===1?' 目前只反映这张地图的表现。':'')));
  }else body.append(note('综合指数暂无有效样本。'));
  if(!samples){if(!score)body.append(note('当前版本还没有带逐局数据的比赛档案。'));return;}
  body.append(note('经典歼灭 · '+games.length+' 份战报 · '+samples+' 席次 · 单挑 '+won+' / '+duels+'（'+ratio(won,duels)+'） · 逆转 '+turns+' / '+behind+'（'+ratio(turns,behind)+'）'));
  drawRadar(body,[['胜局',100*wins/samples],['命中',shots?100*hits/shots:null],['存活',detailed?alive/detailed:null],['前25%',detailed?top/detailed:null],['单挑',duels?100*won/duels:null]]);
  const trend=element('div','trend'),recent=games.slice(-24);
  const line=element('canvas');
  line.width=960;line.height=172;
  const ctx=line.getContext('2d');
  ctx.strokeStyle='#c1f671';ctx.lineWidth=3;ctx.beginPath();
  recent.forEach(({rate},i)=>ctx.lineTo((i+.5)*line.width/recent.length,166-1.6*rate));
  ctx.stroke();trend.append(line);
  for(const g of recent){
   const column=button('',()=>{label.textContent=column.title;});
   column.title=new Date(g.date).toLocaleDateString('zh-CN')+' · '+g.map+' · '+percent(g.rate);
   column.setAttribute('aria-label',column.title);
   const bar=element('i');bar.style.height=g.rate+'%';column.append(bar);trend.append(column);
  }
  const label=note('左旧右新 · 点选一场查看胜局率');
  body.append(element('h3','','最近 '+recent.length+' 场胜局率'),trend,label);
  mapsTable(body,[...maps.values()]);
  body.append(note('统计本机留存的日常比赛和标准评测对局。每席每局计一次，单挑排除同算法互打。无样本显示 —，图中留在中心。'));
 }
 picker.onchange=draw;$('closeInsight').onclick=()=>dialog.close();
 dialog.onclose=()=>{picker.onchange=null;body.replaceChildren();dialog.onclose=null;onClose?.();};
 draw();dialog.showModal();
}

export function showVersions(a,activate,compare){
 const dialog=$('versionDialog'),picker=$('versionPick'),list=versionsOf(a);
 const current=a.revision??1;
 $('versionTitle').textContent=a.name+' · 当前 v'+current;
 picker.replaceChildren(...list.map(v=>option(String(v.revision),'v'+v.revision+(v.revision===current?' · 当前':'')+' · '+new Date(v.updated).toLocaleString('zh-CN'))));
 picker.value=String((list.find(v=>v.revision!==current)||list[0]).revision);
 const chosen=()=>list.find(v=>v.revision===Number(picker.value));
 function draw(){
  const v=chosen(),same=v.revision===current;
  $('versionMessage').textContent='';
  $('versionStats').textContent=v.games+' 次参赛 · '+v.wins+' 胜 · 胜率 '+ratio(v.wins,v.games);
  $('rollback').disabled=$('versus').disabled=same;
  $('diffHint').textContent=same?'修改源码并保存后会自动生成新版本。':'从 v'+v.revision+' 到 v'+current+' 的变化，红色为删除，绿色为新增。';
  const pre=$('diff');pre.replaceChildren();
  const lines=diffLines(v.source,a.source);
  let last=null,chunk='';
  function flush(){if(chunk)pre.append(element('span',last==='+'?'added':last==='-'?'removed':'',chunk));chunk='';}
  for(const [sign,text] of lines){
   if(sign!==last)flush();
   last=sign;chunk+=sign+' '+text+'\n';
  }
  flush();
 }
 picker.onchange=draw;$('closeVersions').onclick=()=>dialog.close();
 $('versionFile').onclick=()=>download('ricochet-v'+chosen().revision+'.js',chosen().source,'text/javascript');
 $('rollback').onclick=()=>{
  try{if(activate(chosen().revision))dialog.close();}
  catch(e){$('versionMessage').textContent=e.message;}
 };
 $('versus').onclick=()=>{
  const selected=[a,chosen()].map(v=>({key:a.key,name:a.name,revision:v.revision??1,kind:'custom',source:v.source}));
  dialog.close();compare(selected);
 };
 dialog.onclose=()=>{picker.onchange=$('rollback').onclick=$('versus').onclick=$('versionFile').onclick=dialog.onclose=null;$('diff').replaceChildren();};
 draw();dialog.showModal();
}

const signOf=x=>Math.abs(x)<1e-9?0:Math.sign(x);
function gapText(value){
 if(value==null)return '—';
 if(!signOf(value))return '0.0';
 const v=Math.abs(value);
 return (value>0?'+':'−')+(v<.01?'(<0.01)':v.toFixed(v<.1?2:1));
}
function checkLead(gap,alternatives){
 const base=signOf(gap),signs=alternatives.map(signOf);
 if(!base)return signs.some(Boolean)?'原本持平，调整后拉开差距':'仍然持平';
 if(signs.includes(-base))return '出现反超';
 if(signs.includes(0))return '出现平手';
 return '领先方不变';
}
function comparisonPanel(report,sorted){
 const panel=element('details','rating-panel comparison'),head=element('summary');
 const controls=element('div','compare-picks'),body=element('div');
 const available=sorted.filter(p=>p.games);
 if(available.length<2)return null;
 const ids=new Map(report.players.map((p,i)=>[p,i]));
 const picks=['甲','乙'].map((label,i)=>{
  const select=element('select');
  select.setAttribute('aria-label','对比选手'+label);
  for(const p of available)select.append(option(String(ids.get(p)),label+' '+(ids.get(p)+1)+' · '+title(p)));
  select.value=String(ids.get(available[i]));
  return select;
 });
 const swap=button('⇄',()=>{[picks[0].value,picks[1].value]=[picks[1].value,picks[0].value];draw();});
 swap.setAttribute('aria-label','交换甲乙');swap.title='交换甲乙';
 controls.append(picks[0],swap,picks[1]);panel.append(head,controls,body);
 let previous;
 function draw(){
  previous=picks.map(s=>s.value);
  const [i,j]=previous.map(Number),d=compareRatings(report,i,j);
  const a=report.players[i],b=report.players[j];
  const [first,second]=d.gap<0?[j+1,i+1]:[i+1,j+1];
  const margin=Math.abs(d.gap)<.01?'不到 0.01':gapText(Math.abs(d.gap)).slice(1);
  head.textContent='双人对比 · '+(signOf(d.gap)?first+' 号领先 '+second+' 号 '+margin+' 分':
   (i+1)+' 号与 '+(j+1)+' 号持平')+(d.complete?'':' · 赛程不完整');
  const totals=element('div','compare-totals');
  totals.append(element('b','','甲　'+indexText(a.index)),element('span','','甲 − 乙'),element('b','','乙　'+indexText(b.index)));
  body.replaceChildren(totals);
  if(!d.complete)body.append(note('赛程不完整，两人的对手或样本可能不同。仅展示已有数据，暂停稳定性判断。'));
  if(d.record)body.append(note('仅看两人直接交手，甲取得 '+d.record[0]+' 胜、'+d.record[1]+' 平、'+d.record[2]+' 负。下方分差取自整个赛程。'));
  const parts=element('div','gap-parts'),limit=Math.max(1,...d.parts.map(Math.abs));
  criteria.forEach(([name],k)=>{
   const v=d.parts[k],row=element('div','gap-row'),track=element('span','gap-track'),fill=element('i');
   fill.style.width=50*Math.abs(v)/limit+'%';
   fill.className=v<0?'toward-b':'toward-a';track.append(fill);
   row.append(element('span','',name),track,element('b','',gapText(v)));parts.append(row);
  });
  body.append(parts,note('正值表示甲领先，负值表示乙领先。五项分差按同一比例绘制，合计为总分差。'));
  if(d.maps.length>1){
   if(d.complete){
    body.append(element('h3','','逐张去掉地图 · '+checkLead(d.gap,d.omitted)));
    const flips=d.maps.filter((m,k)=>signOf(d.gap)*signOf(d.omitted[k])<0);
    if(flips.length)body.append(element('p','flip-note','单独去掉'+flips.map(m=>'「'+m.name+'」').join('或')+'，'+(d.gap>0?'乙':'甲')+'会反超。'));
    body.append(note('跨图最高分与最低分相差 '+indexText(d.spreads[0])+' 分（甲）和 '+indexText(d.spreads[1])+' 分（乙）。差值越小，本次评测中跨图表现越稳定。'));
   }
   table(body,['地图','甲','乙',...(d.complete?['去掉该图后甲 − 乙']:[])],
    d.maps.map((m,k)=>[m.name,indexText(m.left.index),indexText(m.right.index),...(d.complete?[gapText(d.omitted[k])]:[])]));
  }else body.append(note('只有一张地图，无法判断跨图稳定性。'));
  if(!d.complete)return;
  body.append(element('h3','','调整结果权重 · '+checkLead(d.gap,d.weights.map(w=>w.gap))));
  const weights=element('div','weight-check');
  for(const w of d.weights){
   const cell=element('div',w.weight===60?'standard':'');
   cell.append(element('span','',w.weight+'%'+(w.weight===60?' · 原值':'')),element('b','',gapText(w.gap)));
   weights.append(cell);
  }
  body.append(weights,note('名次与胜局合计占比从 50% 调到 70%，其余三项按原比例分配余分。只复算本次分差，不改动正式排名。结果仅反映本次赛程。'));
 }
 picks.forEach((s,k)=>s.onchange=()=>{
  if(s.value===picks[1-k].value)picks[1-k].value=previous[k];
  draw();
 });
 draw();return panel;
}

function renderEvaluation(r,viewBatch){
 const root=$('evalResult'),duel=r.type==='duel';
 root.replaceChildren(note((duel?'两两单挑':'轮换混战')+(r.planned?' · 提前停止 · 原计划 ':' · ')+r.maps.length+' 张地图 × '+r.cycles+' 轮 · 种子 '+r.seed+' · 每局 '+r.seconds+' 秒 · 有效 '+(r.total-r.excluded)+' / '+(r.planned??r.total)+' 局'));
 if(r.concurrency)root.append(note('并发上限 '+r.concurrency+' 局 · 用时 '+decimal(r.elapsedMs/1000)+' 秒 · '+decimal((r.total-r.excluded)*1000/Math.max(1,r.elapsedMs))+' 局/秒（不含暂停）。'));
 const rated=r.indexVersion===INDEX_VERSION;
 const sorted=r.players.slice().sort((a,b)=>(b.index??-1)-(a.index??-1)||(b.rate??-1)-(a.rate??-1)||(a.rank??Infinity)-(b.rank??Infinity));
 table(root,['选手',...(rated?['综合指数']:[]),'胜局率','胜率 95% 参考区间','胜 / 平 / 负','平均排名','排名标准差','前 25%','逆转率','命中率','平均决策','P95','异常'],
  sorted.map(p=>[title(p),...(rated?[indexText(p.index)]:[]),percent(p.rate),p.interval?p.interval.map(decimal).join('–')+'%':'—',
   p.wins+' / '+p.draws+' / '+(p.games-p.wins-p.draws),decimal(p.rank),decimal(p.deviation),ratio(p.top,p.games),ratio(p.turns,p.behind),percent(p.accuracy),ms(p.average),ms(p.p95),p.errors]));
 root.append(note((rated?'按综合指数降序，同分先比较胜局率。':'旧报告缺少逐局数据，按胜局率排列。')+
  '排名标准差越小，名次越稳定。95% 区间仅针对胜局率，同图换位有关联。'));
 if(rated&&(r.excluded||r.planned))root.append(note('本次赛程不完整，选手面对的对手或出生点可能不同，分数仅供参考。'));
 if(rated){
  const comparison=comparisonPanel(r,sorted);
  if(comparison)root.append(comparison);
 }
 const picker=element('select');
 picker.setAttribute('aria-label','选择要分析的选手');
 r.players.forEach((p,i)=>picker.append(option(String(i),(i+1)+' · '+title(p))));
 picker.value=String(r.players.indexOf(sorted[0]));
 const detail=element('div');
 picker.onchange=()=>{
  detail.replaceChildren();const i=Number(picker.value),p=r.players[i];
  if(rated){
   const span=mapSensitivity(r,i);
   const coverage=r.maps.filter(m=>m.results[i].games).length;
   const limited=p.games<6||coverage<3||r.excluded||r.planned;
   detail.append(ratingPanel(p,(limited?'暂定 · ':'')+coverage+' 图 · '+p.games+' 局',
    '每个有效对局等权平均。少于 6 局、少于 3 图或赛程不完整时标为暂定。仅在同一评测中比较。'));
   if(span)detail.append(note('每次去掉一张地图后，指数为 '+indexText(span[0])+' – '+indexText(span[1])+'。范围越宽，说明分数越受选图影响。'));
  }
  if(p.games)drawRadar(detail,[['胜局',p.rate],['命中',p.accuracy],['存活',p.survival],['前25%',100*p.top/p.games],['逆转',p.behind?100*p.turns/p.behind:null]]);
  mapsTable(detail,r.maps.map(m=>({name:m.name,...m.results[i]})));
  detail.append(note('逆转 '+p.turns+' / '+p.behind+' · '+p.decisions+' 次决策。无样本显示 —。自定义 AI 耗时包括 Worker 往返。'));
 };
 root.append(picker,detail);picker.onchange();
 if(duel){
  root.append(element('h3','','胜负矩阵'),note('每个格子显示行对列的胜 / 平 / 负。'));
  const pairs=new Map(r.pairs.map(p=>[p[0]+','+p[1],p]));
  table(root,['选手',...r.players.map((_,i)=>i+1)],r.players.map((p,i)=>[(i+1)+' · '+title(p),...r.players.map((_,j)=>{
   const pair=pairs.get(Math.min(i,j)+','+Math.max(i,j));
   return !pair?'—':[pair[i<j?2:3],pair[4],pair[i<j?3:2]].join(' / ');
  })]));
 }
 $('batchGames').hidden=!viewBatch||!r.players.some(p=>p.games);
 $('batchGames').onclick=()=>{$('evaluation').close();viewBatch(r.id);};
 $('evalCsv').hidden=$('saveEvaluation').hidden=false;
 $('evalCsv').onclick=()=>download('ricochet-evaluation-'+r.seed+'.csv',csvRows(evaluationCsv(r)),'text/csv;charset=utf-8');
 $('saveEvaluation').onclick=()=>download('ricochet-evaluation-'+r.seed+'.json',JSON.stringify(r));
}
export function showEvaluation({seats,map,seed,seconds,save,saveGame,onClose,report,viewBatch,retainedClips}){
 const dialog=$('evaluation'),start=$('runEvaluation'),stop=$('cancelEvaluation'),bar=$('evalProgress'),status=$('evalStatus');
 const pause=$('pauseEvaluation'),estimate=$('evalEstimate');
 let controller=null,resume=null;
 function resetActions(){
  $('evalCsv').hidden=$('saveEvaluation').hidden=$('batchGames').hidden=estimate.hidden=true;
  $('evalCsv').onclick=$('saveEvaluation').onclick=$('batchGames').onclick=null;
 }
 const config=()=>({seats,parallel:Number($('evalParallel').value),seed:Number($('evalSeed').value)>>>0,seconds:Number($('evalSeconds').value)||seconds,recordReplay:$('evalRecord').value==='on',cycles:Number($('evalCycles').value),
  type:$('evalType').value,maps:$('evalMap').value==='current'?[map]:PRESETS.map(m=>({key:m.id,name:m.name,map:m.id==='classic'?null:m}))});
 function update(){
  const plan=config(),n=trialCount(plan);
  const lanes=plannedConcurrency(plan,n);
  $('evalParallelHint').textContent=seats.length<2?'':(lanes>1?'预计并行 '+lanes+' 局。暂停后会先跑完在途对局。':'按顺序逐局运行。')+
   (seats.some(s=>s.kind==='custom')?' 自定义 AI 较多时，降低并发可减少超时。':'');
  $('evalRoster').textContent=seats.map(title).join(' · ');
  status.textContent=seats.length<2?'请选择不同的算法，或同一算法的两个版本。':n+' 局 · 每位 '+(plan.type==='duel'?2*n/seats.length:n)+' 局 · 单局 '+plan.seconds+' 秒';
  start.disabled=seats.length<2;
 }
 $('evalParallel').value='0';$('evalSeed').value=String(seed??0);$('evalSeconds').value=String(seconds??30);$('evalRecord').value='off';
 $('evalMap').value='suite';$('evalType').value='duel';$('evalCycles').value='1';
 $('evalParallel').onchange=$('evalSeconds').onchange=$('evalMap').onchange=$('evalType').onchange=$('evalCycles').onchange=update;
 $('evalResult').replaceChildren();status.textContent='';
 $('evalSetup').hidden=start.hidden=!!report;
 resetActions();pause.hidden=bar.hidden=stop.hidden=true;
 if(report)renderEvaluation(report,viewBatch);else update();
 start.onclick=async()=>{
  if(controller||report||seats.length<2)return;
  const value=$('evalSeed').value;
  if(!value||!Number.isInteger(+value)||+value<0||+value>4294967295){status.textContent='请输入有效种子';return;}
  const plan=config();
  if(trialCount(plan)>500&&!confirm('将执行 '+trialCount(plan)+' 局，可能耗时较长。继续吗？'))return;
  const active=controller=new AbortController();
  $('evalResult').replaceChildren();resetActions();
  start.hidden=$('evalSetup').hidden=true;bar.hidden=stop.hidden=pause.hidden=false;
  bar.value=0;bar.max=trialCount(plan);
  status.textContent='正在评测…';
  let last=0,startTime=performance.now(),pausedAt=0,requested=false,savedClips=0,lanes=1;
  pause.textContent='暂停';
  stop.onclick=()=>active.abort();
  pause.onclick=()=>{
   requested=!requested;pause.textContent=requested?'继续':'暂停';
   if(requested)status.textContent='正在等待已开始的对局结束…';
   else{
    if(resume){startTime+=performance.now()-pausedAt;pausedAt=0;resume();resume=null;}
    status.textContent='继续评测…';
   }
  };
  active.signal.addEventListener('abort',()=>{resume?.();resume=null;},{once:true});
  try{
   const result=await evaluate(plan,{signal:active.signal,keepCompleted:true,
    isPaused:()=>requested,
    onParallelism:n=>{lanes=n;},
    onGame:game=>{if(saveGame?.(game)?.replay)savedClips++;},
    beforeGame:()=>{
     if(!requested)return;
     pausedAt=performance.now();estimate.hidden=true;status.textContent='已暂停 · 进度 '+bar.value+' / '+bar.max+' 局';
     return new Promise(resolve=>{resume=resolve;});
    },
    progress:(n,total,excluded)=>{
     const now=performance.now();
     if(n===1||now-last>500||n===total||requested){
      last=now;bar.value=n;
      status.textContent=(lanes>1?'并行 '+lanes+' 局':'串行')+' · 已完成 '+(n-excluded)+' / '+total+' 局'+(excluded?' · 异常 '+excluded+' 局':'');
      if(n>=3&&n<total){
       const t=Math.ceil((now-startTime)/1000*(total-n)/n);
       estimate.hidden=false;
       estimate.textContent='预计剩余 '+(t<60?t+' 秒':Math.ceil(t/60)+' 分钟')+' · 按已处理的对局估算';
      }
     }
    }});
   if(!dialog.open||controller!==active)return;
   result.concurrency=lanes;
   result.elapsedMs=Math.max(1,Math.round((pausedAt||performance.now())-startTime));
   renderEvaluation(result,viewBatch);
   estimate.hidden=!plan.recordReplay;
   if(plan.recordReplay){
    const kept=retainedClips?.(result.id)??savedClips;
    estimate.textContent='本次还保留 '+kept+' / '+(result.total-result.excluded)+' 份回放。空间有限，优先保留近期回放。';
   }
   status.textContent=result.excluded===result.total?'全部对局异常，没有可比较的数据。':
    result.planned?'已停止，保留 '+(result.total-result.excluded)+' 局。':'评测完成';
   try{save(result);}catch{status.textContent='汇总报告未保存，请导出。';}
  }catch(e){
   if(!dialog.open||controller!==active)return;
   estimate.hidden=true;status.textContent=active.signal.aborted?'已停止，没有已完成的有效对局。':e.message;
  }
  finally{
   if(controller===active){controller=null;pause.onclick=stop.onclick=null;pause.hidden=true;start.hidden=$('evalSetup').hidden=false;bar.hidden=stop.hidden=true;}
  }
 };
 $('closeEvaluation').onclick=()=>{controller?.abort();dialog.close();};
 dialog.onclose=()=>{
  controller?.abort();controller=null;pause.onclick=null;resetActions();
  $('evalParallel').onchange=$('evalSeconds').onchange=$('evalMap').onchange=$('evalType').onchange=$('evalCycles').onchange=start.onclick=stop.onclick=$('saveEvaluation').onclick=$('closeEvaluation').onclick=dialog.onclose=null;
  $('evalResult').replaceChildren();onClose?.();
 };
 dialog.showModal();
}
