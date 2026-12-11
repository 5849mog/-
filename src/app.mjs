import {Arena,DT,EMPTY_ACTION,createMap} from './engine.mjs';
import {BOT_NAMES} from './bots.mjs';
import {BotController,DecisionGate,DECISION_TICKS} from './controller.mjs';
import {MatchSeries} from './series.mjs';
import {analyzeConnectivity} from './navigation.mjs';
import {extractSource,csvRows} from './algorithm-source.mjs';
import {PRESETS,validateMap,blankMap,presetMap} from './maps.mjs';
import {Library} from './storage.mjs';
import {AI_PROMPT} from './prompt.mjs';
import {COLORS,drawMap,previewMap,renderArena} from './render.mjs';
const $=id=>document.getElementById(id);
const element=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls='')=>{const b=element('button',cls,text);b.onclick=fn;return b;};
const option=(value,label)=>{const x=element('option','',label);x.value=value;return x;};
let storage;try{storage=window.localStorage;}catch{storage={getItem:()=>null,setItem:()=>{throw new Error('禁用本地存储');}};}
const library=new Library(storage);
let toastTimer=0;
function toast(message,error=false){const box=$('toast');box.hidden=false;box.textContent=message;box.classList.toggle('error',error);clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.hidden=true,5000);}
function notice(id,message,error=false){const x=$(id);x.textContent=message;x.classList.toggle('error',error);}
function attempt(fn,onError=e=>toast(e.message,true)){try{return fn();}catch(e){onError(e);return null;}}
function download(name,text,type='application/json'){const url=URL.createObjectURL(new Blob([text],{type}));const a=element('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function filename(name){return String(name).replace(/[\\/:*?"<>|]/g,'_').slice(0,60)||'untitled';}
const readFile=async(file,max=2*1024*1024)=>{if(!file)throw new Error('未选择文件');if(file.size>max)throw new Error('文件超过大小限制');return file.text();};
const botInfo={
 pursuit:{name:BOT_NAMES.pursuit,description:'主动追击、A* 全局寻路与弹丸规避。',tags:'追击 · 寻路'},
 bank:{name:BOT_NAMES.bank,description:'扫描反弹射击角度，寻找间接命中机会。',tags:'弹道预测 · 折射'},
 guard:{name:BOT_NAMES.guard,description:'控制交战距离，兼顾躲避与反弹射击。',tags:'防守 · 距离控制'}
};
const defaultSeats=['human','bank','pursuit','guard','bank'];
const saved=library.data.settings;
let playerCount=[2,3,4,5].includes(saved.playerCount)?saved.playerCount:2;
let seats=defaultSeats.map((v,i)=>Array.isArray(saved.seats)&&typeof saved.seats[i]==='string'?saved.seats[i]:v);
let mapKey=typeof saved.mapKey==='string'?saved.mapKey:'classic';
const canvas=$('arena');
let arena,controllers=[],gate=null,series=null,matchRecorded=false,savedMatches=0,activeSeats=[],humanId=-1,running=false,paused=false,acc=0,last=performance.now(),roundDelay=0,effects=[],currentView='arenaView';
const input={keys:new Set(),move:[0,0],aim:null,mouse:null,mouseFire:false,joyFire:false,buttonFire:false};
let algId=null,mapId=null,editingMap=blankMap(),mapTool='wall',undoStack=[],drag=null;
function info(key){
 if(key==='human')return {name:'玩家',kind:'human'};
 if(key.startsWith('custom:')){const a=library.data.algorithms.find(x=>x.id===key.slice(7));if(a)return {...a,kind:'custom'};}
 if(botInfo[key])return {...botInfo[key],kind:key};return {...botInfo.bank,kind:'bank'};
}
function mapInfo(key){
 if(key.startsWith('custom:')){const row=library.data.maps.find(m=>m.id===key.slice(7));if(row)return {...row,map:row.map};}
 const p=PRESETS.find(x=>x.id===key)||PRESETS[0];return {name:p.name,map:p,description:p.description};
}
function persistSettings(){
 attempt(()=>library.settings({playerCount,seats,mapKey,seed:$('seed').value,wins:$('wins').value,speed:$('speed').value,roundTime:$('roundTime').value,batch:$('batch').value}),e=>toast(e.message,true));
}
function validateSettings(){
 seats=seats.map((key,i)=>key==='human'||botInfo[key]||key.startsWith('custom:')&&library.data.algorithms.some(a=>key==='custom:'+a.id)?key:defaultSeats[i]);
 let seen=false;seats=seats.map(k=>{if(k==='human'){if(seen)return 'bank';seen=true;}return k;});
 if(!PRESETS.some(p=>p.id===mapKey)&&!library.data.maps.some(m=>mapKey==='custom:'+m.id))mapKey='classic';
}
function updateMapPreview(){previewMap($('mapPreview'),mapKey==='classic'?createMap(getSeed()):mapInfo(mapKey).map);}
function updateSpeedAvailability(){const human=running?humanId>=0:seats.slice(0,playerCount).includes('human');for(const o of $('speed').options)if(['8','16','max'].includes(o.value))o.disabled=human;if(human&&['8','16','max'].includes($('speed').value))$('speed').value='1';}
function refreshConfig(){
 validateSettings();
 $('countTabs').querySelectorAll('button').forEach(b=>{b.classList.toggle('selected',Number(b.dataset.count)===playerCount);b.setAttribute('aria-pressed',String(Number(b.dataset.count)===playerCount));});
 $('mapSelect').replaceChildren(...PRESETS.map(p=>option(p.id,p.name+' · '+p.width+'×'+p.height)),...library.data.maps.map(p=>option('custom:'+p.id,p.name+' · 自定义')));
 $('mapSelect').value=mapKey;updateMapPreview();
 $('seatControls').replaceChildren();
 for(let i=0;i<playerCount;i++){
  const row=element('div','seat-row'),label=element('span','seat-number',String(i+1).padStart(2,'0'));label.style.color=COLORS[i];
  const select=element('select');select.setAttribute('aria-label','席位 '+(i+1)+' 控制器');select.append(option('human','人类玩家'),...Object.keys(botInfo).map(k=>option(k,botInfo[k].name)),...library.data.algorithms.map(a=>option('custom:'+a.id,(a.favorite?'★ ':'')+a.name)));select.value=seats[i];
  select.onchange=()=>{seats[i]=select.value;if(select.value==='human')seats=seats.map((k,j)=>j!==i&&k==='human'?'bank':k);refreshConfig();persistSettings();previewIdle();};row.append(label,select);$('seatControls').append(row);
 }
 const hasHuman=seats.slice(0,playerCount).includes('human');$('batch').disabled=hasHuman;if(hasHuman)$('batch').value='1';updateSpeedAvailability();
}
function refreshCounts(){$('algorithmCount').textContent=library.data.algorithms.length;$('mapCount').textContent=PRESETS.length+library.data.maps.length;}
function view(id){
 currentView=id;document.querySelectorAll('.view').forEach(x=>x.hidden=x.id!==id);
 document.querySelectorAll('[data-view]').forEach(b=>{const active=b.dataset.view===id;b.classList.toggle('selected',active);b.setAttribute('aria-selected',String(active));});
 if(id!=='arenaView'&&running&&humanId>=0&&!paused){paused=true;clearInput();$('pause').textContent='继续';refresh();}
 if(id==='algorithmsView')renderAlgorithms();if(id==='mapsView'){renderMaps();drawEditor();}if(id==='historyView')renderHistory();
}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>view(b.dataset.view));
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>view(b.dataset.go));
$('countTabs').querySelectorAll('button').forEach(b=>b.onclick=()=>{playerCount=Number(b.dataset.count);refreshConfig();persistSettings();previewIdle();});
$('allAI').onclick=()=>{seats=seats.map((key,i)=>i<playerCount&&key==='human'?(i%2?'guard':'bank'):key);refreshConfig();persistSettings();previewIdle();};
$('humanAI').onclick=()=>{seats=seats.map((key,i)=>i===0?'human':key==='human'?'bank':key);refreshConfig();persistSettings();previewIdle();};
$('mapSelect').onchange=()=>{mapKey=$('mapSelect').value;updateMapPreview();persistSettings();previewIdle();};
['seed','wins','speed','roundTime','batch'].forEach(id=>{if(saved[id]!==undefined&&[...($(id).options||[])].some(o=>o.value===String(saved[id])))$(id).value=String(saved[id]);$(id).onchange=()=>{if(id==='speed'&&running&&humanId>=0&&['8','16','max'].includes($('speed').value)){$('speed').value='1';toast('人机对局不支持高速评测模式');}persistSettings();if(id!=='speed'){updateMapPreview();previewIdle();}};});
if(saved.seed!==undefined&&Number.isFinite(Number(saved.seed)))$('seed').value=String(saved.seed);
function selectedMap(){return mapKey==='classic'?null:mapInfo(mapKey).map;}
function getSeed(){const n=Number($('seed').value);return Number.isFinite(n)?Math.max(0,Math.min(4294967295,Math.trunc(n))):5849;}
function previewIdle(){if(running)return;arena=new Arena({playerCount,seed:getSeed(),map:selectedMap(),rules:{roundsToWin:Number($('wins').value),roundTime:Number($('roundTime').value)}});activeSeats=seats.slice(0,playerCount).map(key=>({key,...info(key)}));humanId=activeSeats.findIndex(s=>s.kind==='human');document.body.classList.toggle('spectator',humanId<0);renderArena(canvas,arena,[]);$('overlay').hidden=false;$('overlay').querySelector('.eyebrow').textContent='SIMULATION READY';$('overlay').querySelector('h1').textContent='进入竞技场';$('overlay').querySelector('p:not(.eyebrow)').textContent=playerCount+' 方混战 · '+arena.map.name;$('overlayStart').firstChild.textContent='启动对局 ';refresh();}
function addToRoster(key){let i=seats.slice(0,playerCount).findIndex(k=>k!=='human'&&!k.startsWith('custom:'));if(i<0)i=seats.slice(0,playerCount).findIndex(k=>k!=='human');if(i<0)i=playerCount-1;seats[i]=key;refreshConfig();persistSettings();previewIdle();view('arenaView');toast('已加入席位 '+(i+1)+'，新对局生效');}
function setMap(key){mapKey=key;refreshConfig();persistSettings();previewIdle();view('arenaView');toast('已选择地图，新对局生效');}
function statForBuiltin(key){
 let games=0,wins=0;for(const h of library.data.history){games+=h.seats.filter(s=>s.key===key).length;if(h.winner!==null&&h.seats[h.winner].key===key)wins++;}return {games,wins};
}
function renderAlgorithms(){
 const query=$('algorithmSearch').value.trim().toLowerCase(),filter=$('algorithmFilter').value,sort=$('algorithmSort').value;
 const rows=[...Object.entries(botInfo).map(([key,value])=>({...value,key,custom:false,...statForBuiltin(key)})),...library.data.algorithms.map(a=>({...a,key:'custom:'+a.id,custom:true}))].filter(a=>(filter!=='favorite'||a.favorite)&&(filter!=='custom'||a.custom)&&[a.name,a.author,a.tags,a.description].join(' ').toLowerCase().includes(query));
 rows.sort((a,b)=>sort==='winrate'?(b.games?b.wins/b.games:0)-(a.games?a.wins/a.games:0):sort==='games'?b.games-a.games:sort==='name'?a.name.localeCompare(b.name):Number(b.updated||0)-Number(a.updated||0));
 const list=$('algorithmList');list.replaceChildren();if(!rows.length)list.append(element('div','library-empty','没有找到算法。复制开发规范，邀请 AI 创建一个新策略。'));
 for(const a of rows){
  const card=element('article','library-card'),top=element('div','card-top');top.append(element('h3','',a.name));
  if(a.custom){const fav=button(a.favorite?'★':'☆',()=>attempt(()=>{library.favorite('algorithms',a.id);renderAlgorithms();refreshConfig();}),a.favorite?'favorite':'');fav.title='收藏';top.append(fav);}
  else top.append(element('span','tag','内置'));
  const stats=element('div','card-stats');stats.append(element('span','',a.games+' 次参赛'),element('span','',a.games?Math.round(a.wins/a.games*100)+'% 胜率':'未参赛'));
  const tags=element('p','',[(a.custom?a.author||'自主算法':'参考算法'),a.tags].filter(Boolean).join(' · '));
  const actions=element('div','card-actions');
  if(a.custom){actions.append(button('编辑',()=>{editAlgorithm(a);$('algorithmName').focus();}),button('复制',()=>{editAlgorithm({...a,id:null,name:a.name+' 副本',games:0,wins:0});$('algorithmName').focus();}),button('删除',()=>{if(confirm('删除算法「'+a.name+'」？历史比赛记录保留。'))attempt(()=>{library.remove('algorithms',a.id);if(algId===a.id)editAlgorithm();refreshCounts();renderAlgorithms();refreshConfig();persistSettings();previewIdle();});}));}
  actions.append(button('加入阵容',()=>addToRoster(a.key),'primary'));card.append(top,tags,element('p','description',a.description||'尚未添加策略说明'),stats,actions);list.append(card);
 }
}
function editAlgorithm(a=null){algId=a?.id||null;$('algorithmEditorTitle').textContent=algId?'编辑算法':'新建算法';$('algorithmName').value=a?.name||'';$('algorithmAuthor').value=a?.author||'';$('algorithmTags').value=a?.tags||'';$('algorithmDescription').value=a?.description||'';$('source').value=a?.source||'';notice('algorithmNotice','');}
$('newAlgorithm').onclick=()=>{editAlgorithm();$('algorithmName').focus();};
['algorithmSearch','algorithmFilter','algorithmSort'].forEach(id=>$(id).addEventListener(id==='algorithmSearch'?'input':'change',renderAlgorithms));
$('promptText').textContent=AI_PROMPT;
$('copyPrompt').onclick=async()=>{try{await navigator.clipboard.writeText(AI_PROMPT);toast('AI 开发规范已复制');}catch{$('promptText').parentElement.open=true;toast('无法自动复制，请在展开的规范中手动复制',true);}};
$('loadFile').onclick=()=>$('file').click();
const unwrapCode=extractSource;
$('file').onchange=async()=>{const file=$('file').files[0];if(!file)return;try{$('source').value=unwrapCode(await readFile(file,262144));if(!$('algorithmName').value)$('algorithmName').value=file.name.replace(/\.m?js$/i,'');notice('algorithmNotice','代码已导入，保存后可参赛。');}catch(e){notice('algorithmNotice',e.message,true);}finally{$('file').value='';}};
$('downloadCode').onclick=()=>attempt(()=>download(filename($('algorithmName').value)+'.js',unwrapCode($('source').value),'text/javascript'));
async function testSource(source,arena){
 let error=null;const controller=new BotController('custom',source,msg=>{error=msg;});
 try{
  if(!await controller.whenReady)throw new Error(error||'初始化失败');
  let action;
  for(let i=0;i<8&&arena.status==='running';i++){
   action=await controller.requestDecision(arena.snapshot(0));if(error)throw new Error(error);
   for(let j=0;j<DECISION_TICKS&&arena.status==='running';j++)arena.step([action]);
  }
  return {action,maxMs:Math.round(controller.maxElapsed),decisions:controller.decisions};
 }finally{controller.dispose();}
}
$('testAlgorithm').onclick=async()=>{
 const b=$('testAlgorithm');b.disabled=true;notice('algorithmNotice','正在独立 Worker 中验证 2 方及 5 方连续决策…');
 try{
  const source=unwrapCode($('source').value);if(!source)throw new Error('请先输入代码');
  const a=await testSource(source,new Arena({playerCount:2,seed:1}));
  const z=await testSource(source,new Arena({playerCount:5,map:PRESETS[3],seed:1}));
  notice('algorithmNotice','试运行通过：'+(a.decisions+z.decisions)+' 次连续决策，最长往返 '+Math.max(a.maxMs,z.maxMs)+'ms。五方动作：'+JSON.stringify(z.action));
 }catch(e){notice('algorithmNotice','试运行失败：'+e.message,true);}finally{b.disabled=false;}
};
$('saveAlgorithm').onclick=()=>attempt(()=>{
 const source=unwrapCode($('source').value);new Function('"use strict";\n'+source+'\n;return typeof decide==="function"?decide:null;'); // syntax check only: never execute on main thread
 if(!/\bdecide\b/.test(source))throw new Error('需定义同步 decide(state) 函数');
 const row=library.saveAlgorithm({id:algId||undefined,name:$('algorithmName').value,author:$('algorithmAuthor').value,tags:$('algorithmTags').value,description:$('algorithmDescription').value,source});
 editAlgorithm(row);notice('algorithmNotice','已保存到本地算法库。');refreshCounts();renderAlgorithms();refreshConfig();previewIdle();
},e=>notice('algorithmNotice',e.message,true));
function editMap(record=null){
 mapId=record?.id||null;editingMap=structuredClone(record?.map||blankMap());undoStack=[];drag=null;$('mapEditorTitle').textContent=mapId?'编辑地图':'创作地图';$('mapName').value=editingMap.name;$('mapWidth').value=editingMap.width;$('mapHeight').value=editingMap.height;notice('mapNotice','');drawEditor();
}
function renderMaps(){
 const query=$('mapSearch').value.toLowerCase().trim(),filter=$('mapFilter').value;
 const rows=[...PRESETS.map(p=>({...p,map:p,key:p.id,custom:false})),...library.data.maps.map(p=>({...p,key:'custom:'+p.id,custom:true}))].filter(p=>(filter!=='favorite'||p.favorite)&&(filter!=='custom'||p.custom)&&[p.name,p.description].join(' ').toLowerCase().includes(query));
 const list=$('mapList');list.replaceChildren();if(!rows.length)list.append(element('div','library-empty','没有找到地图。'));
 for(const m of rows){
  const card=element('article','library-card'),top=element('div','card-top'),thumb=element('canvas','map-thumb');top.append(element('h3','',m.name));
  if(m.custom){top.append(button(m.favorite?'★':'☆',()=>attempt(()=>{library.favorite('maps',m.id);renderMaps();}),m.favorite?'favorite':''));}else top.append(element('span','tag','内置'));
  previewMap(thumb,m.map);const actions=element('div','card-actions');
  actions.append(button(m.custom?'编辑':'改编',()=>{editMap(m.custom?m:{map:{...m.map,name:m.name+' 改编'}});$('mapName').focus();}));
  if(m.custom)actions.append(button('删除',()=>{if(confirm('删除地图「'+m.name+'」？'))attempt(()=>{library.remove('maps',m.id);if(mapId===m.id)editMap();refreshCounts();renderMaps();refreshConfig();persistSettings();previewIdle();});}));
  actions.append(button('使用',()=>setMap(m.key),'primary'));card.append(top,thumb,element('p','',m.map.width+'×'+m.map.height+' · '+m.map.walls.length+' 障碍 · 5 出生点'),element('p','',m.description||'自定义地图'),actions);list.append(card);
 }
}
$('newMap').onclick=()=>{editMap();$('mapName').focus();};
$('mapSearch').oninput=renderMaps;$('mapFilter').onchange=renderMaps;
function pushUndo(){undoStack.push(structuredClone(editingMap));if(undoStack.length>30)undoStack.shift();}
function drawEditor(){
 const c=$('mapEditorCanvas');if(c.width!==editingMap.width||c.height!==editingMap.height){c.width=editingMap.width;c.height=editingMap.height;}c.style.aspectRatio=editingMap.width+'/'+editingMap.height;const ctx=c.getContext('2d');drawMap(ctx,editingMap,{spawns:true,preview:true});
 if(drag){const w=dragRect(drag.start,drag.end);ctx.fillStyle='#93e0c544';ctx.strokeStyle='#93e0c5';ctx.lineWidth=3;ctx.fillRect(w.x,w.y,w.w,w.h);ctx.strokeRect(w.x,w.y,w.w,w.h);}
 $('undoMap').disabled=undoStack.length===0;
}
function snap(v){return Math.round(v/10)*10;}
function worldPoint(e){const r=$('mapEditorCanvas').getBoundingClientRect();return {x:Math.max(0,Math.min(editingMap.width,snap((e.clientX-r.left)*editingMap.width/r.width))),y:Math.max(0,Math.min(editingMap.height,snap((e.clientY-r.top)*editingMap.height/r.height)))};}
function dragRect(a,b){
 const w=Math.max(20,Math.abs(b.x-a.x)),h=Math.max(20,Math.abs(b.y-a.y));
 return {x:Math.min(Math.min(a.x,b.x),editingMap.width-w),y:Math.min(Math.min(a.y,b.y),editingMap.height-h),w,h};
}
function changeMap(next){const value=validateMap({...next,name:$('mapName').value||'新地图'});pushUndo();editingMap=value;drawEditor();notice('mapNotice','地图数据有效，保存后进入地图库。');}
function mapError(e){notice('mapNotice',e.message,true);drawEditor();}
$('mapTools').querySelectorAll('button').forEach(b=>b.onclick=()=>{mapTool=b.dataset.tool;$('mapTools').querySelectorAll('button').forEach(x=>x.classList.toggle('selected',x===b));$('spawnControls').hidden=mapTool!=='spawn';$('mapHelp').textContent=mapTool==='wall'?'拖动绘制矩形障碍，点击添加 40×40 障碍。10 单位网格吸附。':mapTool==='erase'?'点击障碍物即可删除。':'选择出生点编号，然后点击地图上的新位置。';});
const mapCanvas=$('mapEditorCanvas');
mapCanvas.addEventListener('pointerdown',e=>{
 if(drag)return;const p=worldPoint(e);
 if(mapTool==='wall'){drag={id:e.pointerId,start:p,end:p};mapCanvas.setPointerCapture(e.pointerId);drawEditor();}
 else if(mapTool==='erase'){const walls=editingMap.walls;const i=walls.findLastIndex(w=>p.x>=w.x&&p.x<=w.x+w.w&&p.y>=w.y&&p.y<=w.y+w.h);if(i>=0)attempt(()=>changeMap({...editingMap,walls:walls.filter((_,j)=>i!==j)}),mapError);}
 else attempt(()=>{const next=structuredClone(editingMap);next.spawns[Number($('spawnIndex').value)]=p;changeMap(next);},mapError);
});
mapCanvas.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId){drag.end=worldPoint(e);drawEditor();}});
mapCanvas.addEventListener('pointerup',e=>{if(drag?.id!==e.pointerId)return;const {start}=drag,end=worldPoint(e);drag=null;let w=dragRect(start,end);if(start.x===end.x&&start.y===end.y)w={x:Math.max(0,Math.min(editingMap.width-40,start.x-20)),y:Math.max(0,Math.min(editingMap.height-40,start.y-20)),w:40,h:40};attempt(()=>changeMap({...editingMap,walls:[...editingMap.walls,w]}),mapError);});
for(const name of ['pointercancel','lostpointercapture'])mapCanvas.addEventListener(name,e=>{if(drag?.id===e.pointerId){drag=null;drawEditor();}});
$('resizeMap').onclick=()=>attempt(()=>{const width=Number($('mapWidth').value),height=Number($('mapHeight').value),sx=width/editingMap.width,sy=height/editingMap.height;changeMap({...editingMap,width,height,walls:editingMap.walls.map(w=>({x:w.x*sx,y:w.y*sy,w:w.w*sx,h:w.h*sy})),spawns:editingMap.spawns.map(p=>({x:Math.max(30,Math.min(width-30,p.x*sx)),y:Math.max(30,Math.min(height-30,p.y*sy))}))});},mapError);
$('undoMap').onclick=()=>{if(undoStack.length){editingMap=undoStack.pop();$('mapWidth').value=editingMap.width;$('mapHeight').value=editingMap.height;drawEditor();notice('mapNotice','已撤销');}};
$('clearWalls').onclick=()=>attempt(()=>changeMap({...editingMap,walls:[]}),mapError);
function connectivityMessage(map){const check=analyzeConnectivity(map);return check.connected?{text:'全部五个出生点通过连通检测。',error:false}:{text:'可能存在不连通区域：'+check.groups.map(g=>g.join('/')).join(' | ')+'。狭窄通道可能导致网格检测误判。',error:true};}
$('checkMap').onclick=()=>attempt(()=>{const r=connectivityMessage(editingMap);notice('mapNotice',r.text,r.error);},mapError);
$('saveMap').onclick=()=>attempt(()=>{const map=validateMap({...editingMap,name:$('mapName').value});const check=connectivityMessage(map);const row=library.saveMap({id:mapId||undefined,map});editMap(row);notice('mapNotice','地图已保存。'+check.text,check.error);refreshCounts();renderMaps();refreshConfig();previewIdle();},mapError);
$('exportMap').onclick=()=>attempt(()=>download(filename($('mapName').value)+'.json',JSON.stringify(validateMap({...editingMap,name:$('mapName').value}),null,2)),mapError);
$('importMap').onclick=()=>$('mapFile').click();$('mapFile').onchange=async()=>{try{const map=validateMap(JSON.parse(await readFile($('mapFile').files[0])));editMap({map});notice('mapNotice','地图已导入，请保存。');}catch(e){mapError(e);}finally{$('mapFile').value='';}};
function reuseConfig(h){
 const available=k=>k==='human'||Object.hasOwn(botInfo,k)||library.data.algorithms.some(a=>'custom:'+a.id===k);
 if(h.seats.some(s=>!available(s.key))){toast('该记录使用了已删除的算法，无法完整复用。',true);return;}
 let key=h.mapKey||PRESETS.find(p=>p.name===h.map)?.id||library.data.maps.find(m=>m.name===h.map)?.id;
 if(key&&!PRESETS.some(p=>p.id===key)&&!library.data.maps.some(m=>'custom:'+m.id===key)){const found=library.data.maps.find(m=>m.id===key);key=found?'custom:'+found.id:null;}
 if(!key){toast('原地图已不存在，无法完整复用。',true);return;}
 playerCount=h.seats.length;seats=[...h.seats.map(s=>s.key),...defaultSeats.slice(playerCount)];mapKey=key;
 if(h.seed!==null)$('seed').value=h.seed;
 if([...$('wins').options].some(o=>Number(o.value)===h.roundsToWin))$('wins').value=h.roundsToWin;
 if([...$('roundTime').options].some(o=>Number(o.value)===h.roundTime))$('roundTime').value=h.roundTime;
 $('batch').value='1';refreshConfig();persistSettings();previewIdle();view('arenaView');toast('已复用阵容及配置（使用当前保存的算法版本）');
}
function renderHistory(){
 const list=$('historyList');list.replaceChildren();
 if(!library.data.history.length)list.append(element('div','library-empty','暂无已完成比赛。'));
 for(const h of library.data.history){
  const card=element('article','library-card history-card');card.append(element('h3','',h.map+' · '+h.seats.length+' 方混战'),element('p','',new Date(h.date).toLocaleString('zh-CN')+(h.seed!==null?' · 种子 '+h.seed:'')),element('p','winner',h.winner===null?'比赛平局':'冠军 · '+h.seats[h.winner].name));
  h.seats.forEach((s,i)=>{const row=element('div','history-line');row.append(element('span','',String(i+1).padStart(2,'0')+' · '+s.name),element('span','score-count',String(h.score[i])));row.style.color=COLORS[i];card.append(row);});
  if(h.rounds?.length){
   const d=element('details','history-details'),summary=element('summary','','查看 '+h.rounds.length+' 局详细战绩 · '+Math.round(h.ticks/60)+'s 模拟时间');d.append(summary);
   for(let i=0;i<h.seats.length;i++){const shots=h.rounds.reduce((n,r)=>n+r.shots[i],0),hits=h.rounds.reduce((n,r)=>n+r.hits[i],0),kills=h.rounds.reduce((n,r)=>n+r.kills[i],0);d.append(element('p','history-round',h.seats[i].name+' · '+shots+' 射击 / '+hits+' 命中 / '+kills+' 淘汰 · '+(shots?Math.round(hits/shots*100):0)+'% 命中率'));}
   for(const r of h.rounds)d.append(element('p','history-round','第 '+r.round+' 局 · '+(r.winner===null?'平局':h.seats[r.winner]?.name||'未知')+' · '+Math.round(r.ticks/60)+'s · HP '+r.hp.join('/')));
   card.append(d);
  }
  const actions=element('div','card-actions');actions.append(button('复用配置',()=>reuseConfig(h)));card.append(actions);list.append(card);
 }
}
$('exportHistory').onclick=()=>{
 const rows=[['日期','地图','种子','席位','算法','胜局','是否冠军','射击','命中','淘汰']];
 for(const h of library.data.history)h.seats.forEach((s,i)=>rows.push([new Date(h.date).toISOString(),h.map,h.seed??'',i+1,s.name,h.score[i],h.winner===null?'平局':h.winner===i?'是':'否',h.rounds?.length?h.rounds.reduce((n,r)=>n+r.shots[i],0):'',h.rounds?.length?h.rounds.reduce((n,r)=>n+r.hits[i],0):'',h.rounds?.length?h.rounds.reduce((n,r)=>n+r.kills[i],0):'']));
 download('ricochet-history.csv',csvRows(rows),'text/csv;charset=utf-8');
};
$('exportBackup').onclick=()=>download('ricochet-lab-backup.json',library.export());
$('importBackup').onclick=()=>$('backupFile').click();
$('backupFile').onchange=async()=>{try{const result=library.import(JSON.parse(await readFile($('backupFile').files[0],10*1024*1024)));refreshCounts();refreshConfig();renderHistory();previewIdle();toast('备份已合并 · '+result.algorithms+' 个算法 / '+result.maps+' 张地图（已存在 ID 保留）');}catch(e){toast(e.message,true);}finally{$('backupFile').value='';}};
function log(message){const li=element('li','', '['+String(arena.round).padStart(2,'0')+'] '+message);$('log').prepend(li);while($('log').children.length>20)$('log').lastChild.remove();}
function clearInput(){input.keys.clear();input.move=[0,0];input.mouseFire=input.joyFire=input.buttonFire=false;input.aim=input.mouse=null;}
function disposeControllers(){gate?.reset();controllers.forEach(c=>c?.dispose());controllers=[];}
function renderSeries(){
 if(!series){$('seriesPanel').hidden=true;return;}
 $('seriesPanel').hidden=false;$('seriesProgress').textContent=series.completed+' / '+series.total+' 场'+(series.stopped?' · 已停止':series.done?' · 完成':' · 进行中');
 $('seriesProgressBar').max=series.total;$('seriesProgressBar').value=series.completed;$('exportSeries').disabled=series.completed===0;
 const list=$('seriesStandings');list.replaceChildren();
 [...series.standings].sort((a,b)=>b.wins-a.wins||b.roundWins-a.roundWins||b.hits-a.hits).forEach(s=>{
  const row=element('div','series-row'),name=element('strong','',String(s.seat+1).padStart(2,'0')+' · '+s.name);name.title=s.name;row.append(name,element('span','',s.wins+' 胜 · '+s.roundWins+' 局 · '+(s.shots?Math.round(s.hits/s.shots*100):0)+'% 命中'));list.append(row);
 });
}
$('exportSeries').onclick=()=>{if(series?.completed)download('ricochet-series.json',JSON.stringify({completed:series.completed,total:series.total,standings:series.standings,matches:series.results},null,2));};
function launchMatch(seed){
 disposeControllers();clearInput();effects=[];matchRecorded=false;
 activeSeats=series.config.seats;humanId=activeSeats.findIndex(s=>s.kind==='human');
 arena=new Arena({seed,playerCount:activeSeats.length,map:series.config.map,rules:series.config.rules,spawnOffset:series.completed%activeSeats.length});
 controllers=activeSeats.map((s,i)=>s.kind==='human'?null:new BotController(s.kind,s.source,msg=>{log((i+1)+'号 '+s.name+' 算法停止：'+msg);toast(s.name+'：'+msg,true);}));
 gate=new DecisionGate(controllers);
 document.body.classList.toggle('spectator',humanId<0);running=true;paused=false;acc=0;roundDelay=0;last=performance.now();
 $('start').disabled=true;$('stop').disabled=false;$('pause').disabled=false;$('pause').textContent='暂停';$('overlay').hidden=true;$('log').replaceChildren();log('第 '+(series.completed+1)+' / '+series.total+' 场 · '+arena.playerCount+' 方 · '+arena.map.name+' · Seed '+seed);
 updateSpeedAvailability();if(humanId>=0)canvas.focus({preventScroll:true});
 renderSeries();refresh();
}
function start(){
 if(running)return;
 const seed=getSeed();$('seed').value=seed;
 const roster=seats.slice(0,playerCount).map(key=>({key,...info(key)}));const hasHuman=roster.some(s=>s.kind==='human');
 const total=hasHuman?1:Number($('batch').value);
 series=new MatchSeries({seed,mapKey,map:selectedMap(),seats:roster,rules:{roundsToWin:Number($('wins').value),roundTime:Number($('roundTime').value)}},total);savedMatches=0;
 persistSettings();launchMatch(seed);
}
function stop(){
 if(!running)return;if(arena.status==='matchOver')saveCompletedMatch();running=false;paused=false;clearInput();disposeControllers();if(!series?.done)series?.stop();renderSeries();updateSpeedAvailability();$('start').disabled=false;$('stop').disabled=true;$('pause').disabled=true;
 $('overlay').hidden=false;$('overlay').querySelector('.eyebrow').textContent='SESSION STOPPED';$('overlay').querySelector('h1').textContent='评测已停止';$('overlay').querySelector('p:not(.eyebrow)').textContent='已完成的比赛记录保留';$('overlayStart').firstChild.textContent='新对局 ';refresh();
}
$('start').onclick=start;$('overlayStart').onclick=start;$('stop').onclick=stop;
$('pause').onclick=()=>{if(!running)return;paused=!paused;clearInput();acc=0;$('pause').textContent=paused?'继续':'暂停';if(!paused&&humanId>=0)canvas.focus({preventScroll:true});refresh();};
const keySet=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space']);
window.addEventListener('keydown',e=>{if(e.target.closest?.('input,textarea,select,button'))return;if(keySet.has(e.code)&&running&&!paused&&humanId>=0&&currentView==='arenaView'){e.preventDefault();input.keys.add(e.code);}});
window.addEventListener('keyup',e=>input.keys.delete(e.code));window.addEventListener('blur',clearInput);document.addEventListener('visibilitychange',()=>{if(document.hidden){clearInput();acc=0;}});
function pointAim(e){const p=canvas.getBoundingClientRect();input.mouse={x:(e.clientX-p.left)*arena.map.width/p.width,y:(e.clientY-p.top)*arena.map.height/p.height};}
canvas.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&humanId>=0)pointAim(e);});
canvas.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button===0&&humanId>=0){canvas.focus({preventScroll:true});pointAim(e);input.mouseFire=true;canvas.setPointerCapture(e.pointerId);}});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(ev,()=>input.mouseFire=false);
function joystick(el,change,end){let pointer=null;const knob=el.querySelector('.knob');function update(e){const r=el.getBoundingClientRect(),max=r.width*.32;let x=(e.clientX-r.left-r.width/2)/max,y=(e.clientY-r.top-r.height/2)/max;const l=Math.hypot(x,y);if(l>1){x/=l;y/=l;}knob.style.transform='translate('+x*max+'px,'+y*max+'px)';change(x,y);}
 el.addEventListener('pointerdown',e=>{if(pointer!==null)return;pointer=e.pointerId;el.setPointerCapture(pointer);update(e);});el.addEventListener('pointermove',e=>{if(e.pointerId===pointer)update(e);});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(ev,e=>{if(e.pointerId!==pointer)return;pointer=null;knob.style.transform='';end();});}
joystick($('moveJoy'),(x,y)=>{input.move=[x,y];},()=>input.move=[0,0]);
joystick($('aimJoy'),(x,y)=>{if(Math.hypot(x,y)>.18){input.mouse=null;input.aim=Math.atan2(y,x);input.joyFire=true;}else input.joyFire=false;},()=>input.joyFire=false);
$('fire').addEventListener('pointerdown',e=>{input.buttonFire=true;$('fire').setPointerCapture(e.pointerId);});
for(const e of ['pointerup','pointercancel','lostpointercapture'])$('fire').addEventListener(e,()=>input.buttonFire=false);
function human(){const k=input.keys,t=arena.tanks[humanId];return {moveX:input.move[0]+Number(k.has('KeyD')||k.has('ArrowRight'))-Number(k.has('KeyA')||k.has('ArrowLeft')),moveY:input.move[1]+Number(k.has('KeyS')||k.has('ArrowDown'))-Number(k.has('KeyW')||k.has('ArrowUp')),aim:input.mouse?Math.atan2(input.mouse.y-t.y,input.mouse.x-t.x):input.aim,fire:input.mouseFire||input.joyFire||input.buttonFire||k.has('Space')};}
function tick(aiActions){
 const events=arena.step(activeSeats.map((s,i)=>arena.tanks[i].hp<=0?EMPTY_ACTION:s.kind==='human'?human():aiActions[i]||EMPTY_ACTION));
 for(const e of events){
  if(e.type==='hit'){effects.push({x:e.x,y:e.y,color:COLORS[e.id],life:.34});log((e.id+1)+'号被命中'+(e.owner===e.id?' · 反弹自伤':''));}
  if(e.type==='elimination')log((e.id+1)+'号 '+activeSeats[e.id].name+' 淘汰');
  if(e.type==='roundOver'||e.type==='matchOver'){log(e.winner===null?'平局':activeSeats[e.winner].name+' 赢得'+(e.type==='matchOver'?'比赛':'本局'));series?.captureRound(arena);if(e.type==='matchOver')saveCompletedMatch();roundDelay=$('speed').value==='max' ? .04 : 1.7;}
 }
 effects=effects.filter(e=>(e.life-=DT)>0);
}
function refresh(){
 const scoreboard=$('scoreboard');scoreboard.replaceChildren();
 arena.tanks.forEach((t,i)=>{
  const card=element('div','score-seat'+(t.hp<=0?' dead':''));card.style.color=COLORS[i];const name=element('strong','',activeSeats[i]?.name||'选手');name.title=name.textContent;
  const score=element('span','score-value',String(arena.score[i]));const id=element('span','seat-id','SEAT '+String(i+1).padStart(2,'0')+(t.hp<=0?' · OUT':''));const hp=element('div','hp');for(let j=0;j<arena.rules.health;j++){const bar=element('i',j>=t.hp?'empty':'');hp.append(bar);}
  const c=controllers[i],stat=element('span','seat-stat'+(c?.failed?' failed':''),c?.failed?'算法异常 · 已停用':t.shots+' 射击 · '+t.hits+' 命中 · '+t.kills+' 淘汰'+(c?.decisions?' · '+Math.round(c.lastElapsed)+'ms':''));card.append(id,score,name,hp,stat);scoreboard.append(card);
 });
 const seconds=Math.max(0,Math.ceil(arena.rules.roundTime-arena.roundTick*DT));$('timer').textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
 $('round').textContent='ROUND '+String(arena.round).padStart(2,'0');$('mapLabel').textContent=arena.map.name;$('bullets').textContent=arena.bullets.length;$('alive').textContent=arena.tanks.filter(t=>t.hp>0).length+' / '+arena.playerCount;$('hits').textContent=arena.tanks.reduce((n,t)=>n+t.hits,0);
 $('state').textContent=!running?(arena.status==='matchOver'?'比赛结束':'待命'):paused?'暂停':arena.status==='roundOver'?'下一局准备':arena.status==='matchOver'?'比赛结束':controllers.some(c=>c&&!c.ready&&!c.failed)?'算法初始化':gate?.waiting?'等待 AI 决策':'对战中';
}
function saveCompletedMatch(){
 if(matchRecorded)return;matchRecorded=true;
 const result=series.finishMatch(arena);
 try{library.recordMatch(result);savedMatches++;refreshCounts();if(currentView==='historyView')renderHistory();if(currentView==='algorithmsView')renderAlgorithms();}
 catch(error){toast('比赛结果尚未写入本地存储：'+error.message+'。可在连战结果中导出。',true);}
}
function finish(){
 saveCompletedMatch();renderSeries();
 if(!series.done){launchMatch(series.nextSeed);return;}
 running=false;disposeControllers();updateSpeedAvailability();$('start').disabled=false;$('stop').disabled=true;$('pause').disabled=true;refresh();
 $('overlay').hidden=false;$('overlay').querySelector('.eyebrow').textContent='MATCH COMPLETE';$('overlay').querySelector('h1').textContent=series.total>1?'连战评测完成':arena.winner===null?'比赛平局':activeSeats[arena.winner].name+' 获胜';$('overlay').querySelector('p:not(.eyebrow)').textContent=series.total>1?series.completed+' 场 · 已保存 '+savedMatches+' 场':arena.score.join(' : ')+' · '+arena.round+' 局';$('overlayStart').firstChild.textContent='再来一轮 ';
 toast(savedMatches===series.completed?'比赛结束，可查看战绩和导出评测结果':'部分档案未保存，请手动导出评测结果',savedMatches!==series.completed);
}
let lastRefresh=0,lastPaint=0,drawnArena=null,drawnTick=-1,drawnRound=-1,drawnWidth=0;
function loop(now){
 const elapsed=Math.max(0,Math.min(.1,(now-last)/1000));last=now;
 const maxSpeed=$('speed').value==='max'&&humanId<0;
 if(running&&!paused&&!document.hidden){
  if(arena.status==='roundOver'||arena.status==='matchOver'){
   roundDelay-=elapsed;if(roundDelay<=0){if(arena.status==='matchOver')finish();else{arena.nextRound();gate.reset();effects=[];log('第 '+arena.round+' 局开始');}acc=0;}
  }else if(controllers.every(c=>!c||c.ready||c.failed)){
   let speed=Number($('speed').value);if(!Number.isFinite(speed)||humanId>=0&&speed>4)speed=1;
   acc=maxSpeed?DT*240:Math.min(DT*24,acc+elapsed*speed);
   const budget=performance.now()+12;let steps=0;
   while(acc>=DT&&steps++<240&&arena.status==='running'&&performance.now()<budget){
    const actions=gate.poll(arena);
    if(!actions){acc=Math.min(acc,DT*DECISION_TICKS);break;}
    tick(actions);acc-=DT;
   }
  }
 }
 const dirty=drawnArena!==arena||drawnTick!==arena.tick||drawnRound!==arena.round||drawnWidth!==canvas.clientWidth;
 if(currentView==='arenaView'&&dirty&&(!maxSpeed||!running||now-lastPaint>=100)){
  renderArena(canvas,arena,effects);drawnArena=arena;drawnTick=arena.tick;drawnRound=arena.round;drawnWidth=canvas.clientWidth;lastPaint=now;
 }
 if(now-lastRefresh>100){if(running)refresh();lastRefresh=now;}requestAnimationFrame(loop);
}
refreshCounts();refreshConfig();previewIdle();editAlgorithm();editMap();if(library.warning)toast(library.warning,true);requestAnimationFrame(loop);
