import {$,element,option,button,download} from './ui.mjs';
import {modes} from './modes.mjs';
import {identity} from './analysis.mjs';
import {historyRatings,indexText,criteriaFor,RATING_MIN_ROUNDS} from './rating.mjs';
import {filterHistory} from './archive.mjs';
import {csvRows} from './algorithm-source.mjs';

export function leaderboard(history,filters={}){
 const scope=filterHistory(history,filters);
 const labels=new Map();
 for(const h of scope)for(const s of h.seats)if(!labels.has(identity(s)))labels.set(identity(s),s);
 const rows=[];
 for(const [key,score] of historyRatings(scope)){
  const s=labels.get(key);
  if(score.samples<(filters.min??1)||s.key==='human')continue;
  rows.push({...score,key,name:s.name+(s.revision?' v'+s.revision:'')});
 }
 return rows.sort((a,b)=>b.index-a.index||b.samples-a.samples||a.name.localeCompare(b.name));
}

export function createLeaderboard(history,inspect){
 const panel=$('leaderboard'),list=$('rankingList'),map=$('rankingMap');
 const game=$('rankingGame');
 for(const [id,m] of Object.entries(modes))game.append(option(id,m.name));
 let source,visible=[];
 function draw(){
  if(!panel.open)return;
  if(source!==history()){
   source=history();
   const old=map.value,maps=new Map();
   for(const h of source)if(!maps.has(h.mapKey||h.map))maps.set(h.mapKey||h.map,h.map);
   map.replaceChildren(option('','全部地图'),...Array.from(maps,([id,name])=>option(id,name)));
   map.value=maps.has(old)?old:'';
  }
  const filters={game:game.value,source:$('rankingSource').value,mode:$('rankingMode').value,map:map.value,min:Number($('rankingMin').value)};
  visible=leaderboard(source,filters);
  list.replaceChildren();
  $('exportRanking').disabled=!visible.length;
  if(!visible.length){list.append(element('p','tip','当前范围没有符合条件的算法。可以放宽局数或地图筛选。'));return;}
  visible.forEach((p,i)=>{
   const row=button('',()=>inspect(p,filters),'rank-line');
   const label=element('span','rank-name',p.name),bar=element('span','rank-track'),fill=element('i');
   label.title=p.name;
   label.append(element('small','',p.samples+' 局 · '+p.maps+' 图'+(p.samples<RATING_MIN_ROUNDS?' · 暂定':'')));
   fill.style.width=p.index+'%';bar.append(fill);
   row.title='查看相关战报';row.append(element('span','',String(i+1)),label,bar,element('b','',indexText(p.index)));
   list.append(row);
  });
 }
 $('exportRanking').onclick=()=>{
  const header=['排名','算法版本','综合指数','去重有效局','地图数','移除单样本最大变化',...criteriaFor(game.value==='all'?'mixed':game.value).map(c=>c[0]),'算法标识','玩法范围'];
  const fixed=n=>n==null?'':Number(n.toFixed(3));
  const rows=visible.map((p,i)=>[i+1,p.name,fixed(p.index),p.samples,p.maps,fixed(p.swing),...p.points.map(fixed),p.key,modes[game.value]?.name??'全部玩法']);
  download('ricochet-ranking.csv',csvRows([header,...rows]),'text/csv;charset=utf-8');
 };
 for(const id of ['rankingGame','rankingMap','rankingMin','rankingMode','rankingSource'])$(id).onchange=draw;
 panel.ontoggle=draw;
 return ()=>{if(source!==history())draw();};
}
