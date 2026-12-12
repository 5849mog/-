import {allocateSeats,planCounts,validAllocation} from './allocation.mjs';
import {MatchHud,write} from './hud.mjs';
import {Arena,DT,EMPTY_ACTION,createMap} from './engine.mjs';
import {BOT_NAMES} from './bots.mjs';
import {BotController,DecisionGate,DECISION_TICKS} from './controller.mjs';
import {performanceRows,orderedSeats,decimal,percent,seconds,roundCsvRows} from './performance.mjs';
import {MatchSeries} from './series.mjs';
import {analyzeConnectivity} from './navigation.mjs';
import {extractSource,csvRows} from './algorithm-source.mjs';
import {PRESETS,validateMap,blankMap} from './maps.mjs';
import {Library,validateBackup,validSavedCount} from './storage.mjs';
import {AI_PROMPT} from './prompt.mjs';
import {seatColor,drawMap,previewMap,renderArena} from './render.mjs';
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
 pursuit:{name:BOT_NAMES.pursuit,description:'预判对手走位，抓住冷却间隙追近。混战残血时会短暂拉开。',tags:'追击 · 预判'},
 bank:{name:BOT_NAMES.bank,description:'利用场地边界和障碍寻找反弹路线，近身时侧移避让。',tags:'弹道预测 · 折射'},
 guard:{name:BOT_NAMES.guard,description:'根据生命和周围对手调整距离，优先避开墙角，僵持时主动靠近。',tags:'防守 · 距离控制'}
};
const defaultSeat=i=>i===0?'human':['bank','pursuit','guard'][(i-1)%3];
const seatName=(seats,i)=>String(i+1).padStart(2,'0')+' · '+seats[i].name;
const pageSize=10;
let seatPage=0;
const settingIds=['seed','wins','speed','roundTime','batch'];
const defaults=Object.fromEntries(settingIds.map(id=>[id,$(id).value]));
let playerCount,seats,mapKey,swapped,savedAllocation;
function loadSettings(){
 const saved=library.data.settings;
 savedAllocation=validAllocation(saved.allocation,library.data.algorithms)?saved.allocation:null;
 resetAssignment();
 const stored=Array.isArray(saved.seats)?saved.seats:[];
 playerCount=validSavedCount(saved)?saved.playerCount:2;
 seats=Array.from({length:Math.max(playerCount,stored.length)},(_,i)=>typeof stored[i]==='string'?stored[i]:defaultSeat(i));
 seatPage=0;
 mapKey=typeof saved.mapKey==='string'?saved.mapKey:'classic';
 swapped=null;
 for(const id of settingIds){
  const input=$(id),value=String(saved[id]??defaults[id]);
  const valid=id==='seed'?Number.isFinite(Number(value)):[...input.options].some(o=>o.value===value);
  input.value=valid?value:defaults[id];
 }
}
const canvas=$('arena'),hud=new MatchHud();
const reducedMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
const resets=[];
let focused=false,scheduled=false,dirty=true,lastDetails=0,lastRefresh=0;
let lastControllers=[],outcome='';
const fastMode=()=>running&&!paused&&humanId<0&&$('speed').value==='max';
function schedule(){
 if(!scheduled&&!document.hidden){scheduled=true;requestAnimationFrame(loop);}
}
function redraw(){dirty=true;schedule();}
function focusMode(value){
 focused=value;
 document.body.classList.toggle('focused',focused);
 $('focusMode').setAttribute('aria-pressed',String(focused));
 write($('focusMode'),focused?'退出专注':'专注');
 if(running&&humanId>=0)canvas.focus({preventScroll:true});
 redraw();
}
$('focusMode').onclick=()=>focusMode(!focused);
window.addEventListener('resize',redraw);
if(typeof ResizeObserver!=='undefined')new ResizeObserver(redraw).observe(canvas);

let arena,controllers=[],gate=null,series=null,matchRecorded=false,savedMatches=0,activeSeats=[],humanId=-1,running=false,paused=false,acc=0,last=performance.now(),roundDelay=0,effects=[],currentView='arenaView';
const input={keys:new Set(),move:[0,0],aim:null,mouse:null,mouseFire:false,joyFire:false,buttonFire:false};
let algId=null,mapId=null,editingMap=blankMap(),mapTool='wall',undoStack=[],drag=null;
function info(key){
 if(key==='human')return {name:'玩家',kind:'human'};
 if(key.startsWith('custom:')){const a=library.data.algorithms.find(x=>x.id===key.slice(7));if(a)return {...a,kind:'custom'};}
 if(Object.hasOwn(botInfo,key))return {...botInfo[key],kind:key};return {...botInfo.bank,kind:'bank'};
}
function mapInfo(key){
 if(key.startsWith('custom:')){const row=library.data.maps.find(m=>m.id===key.slice(7));if(row)return {...row,map:row.map};}
 const p=PRESETS.find(x=>x.id===key)||PRESETS[0];return {name:p.name,map:p,description:p.description};
}
function persistSettings(){
 attempt(()=>library.settings({playerCount,seats,mapKey,...(savedAllocation?{allocation:savedAllocation}:{}),seed:$('seed').value,wins:$('wins').value,speed:$('speed').value,roundTime:$('roundTime').value,batch:$('batch').value}),e=>toast(e.message,true));
}
const available=k=>k==='human'||Object.hasOwn(botInfo,k)||library.data.algorithms.some(a=>'custom:'+a.id===k);
function validateSettings(){
 while(seats.length<playerCount)seats.push(defaultSeat(seats.length));
 seats=seats.map((key,i)=>available(key)?key:defaultSeat(i));
 let seen=false;seats=seats.map(k=>{if(k==='human'){if(seen)return 'bank';seen=true;}return k;});
 if(!PRESETS.some(p=>p.id===mapKey)&&!library.data.maps.some(m=>mapKey==='custom:'+m.id))mapKey='classic';
}
function rulesBrief(){
 write($('rulesBrief'),'先胜 '+$('wins').value+' 局 · '+$('roundTime').value+' 秒'+($('batch').disabled?'':' · '+$('batch').value+' 场'));
}
function selected(button,active){
 button.classList.toggle('selected',active);
 button.setAttribute('aria-pressed',String(active));
}
function updateSpeedAvailability(){const human=running?humanId>=0:seats.slice(0,playerCount).includes('human');for(const o of $('speed').options)if(['8','16','max'].includes(o.value))o.disabled=human;if(human&&['8','16','max'].includes($('speed').value))$('speed').value='1';}
function refreshConfig(){
 validateSettings();
 $('playerCount').value=String(playerCount);
 $('countTabs').querySelectorAll('button').forEach(b=>selected(b,Number(b.dataset.count)===playerCount));
 $('mapSelect').replaceChildren(...PRESETS.map(p=>option(p.id,p.name+' · '+p.width+'×'+p.height)),...library.data.maps.map(p=>option('custom:'+p.id,p.name+' · 自定义')));
 $('mapSelect').value=mapKey;
 const pages=Math.ceil(playerCount/pageSize);
 seatPage=Math.min(seatPage,pages-1);
 const picker=$('seatPage');
 picker.hidden=pages===1;
 picker.replaceChildren();
 for(let i=0;i<pages;i++)picker.append(option(String(i),'席位 '+(i*pageSize+1)+' – '+Math.min(playerCount,(i+1)*pageSize)+' / '+playerCount));
 picker.value=String(seatPage);
 renderSeats();
 const hasHuman=seats.slice(0,playerCount).includes('human');
 refreshAssignment();
 selected($('humanAI'),hasHuman);selected($('allAI'),!hasHuman);
 $('batch').disabled=hasHuman;$('batchField').hidden=hasHuman;rulesBrief();updateSpeedAvailability();
}
function renderSeats(){
 $('seatControls').replaceChildren();
 for(let i=seatPage*pageSize;i<Math.min(playerCount,(seatPage+1)*pageSize);i++){
  const row=element('div','seat-row'),label=element('span','seat-number',String(i+1).padStart(2,'0'));label.style.color=seatColor(i);
  const select=element('select');select.setAttribute('aria-label','席位 '+(i+1)+' 控制器');select.append(option('human','人类玩家'),...Object.keys(botInfo).map(k=>option(k,botInfo[k].name)),...library.data.algorithms.map(a=>option('custom:'+a.id,(a.favorite?'★ ':'')+a.name)));select.value=seats[i];
  select.onchange=()=>{if(select.value==='human')swapped={index:i,bot:seats[i]};seats[i]=select.value;if(select.value==='human')seats=seats.map((k,j)=>j!==i&&k==='human'?'bank':k);applyConfig();};row.append(label,select);$('seatControls').append(row);
 }
}
$('seatPage').onchange=()=>{seatPage=Number($('seatPage').value);renderSeats();$('seatControls').scrollTop=0;};
function applyConfig(){refreshConfig();persistSettings();previewIdle();}
// Draft quantities stay local until Apply. A plan never runs on its own at match start.
let assignmentRows=[],assignmentSignature='',aiCount=0,undoAssignment=null;
function resetAssignment(){
 assignmentRows=[];assignmentSignature='';undoAssignment=null;
 $('allocationOrder').value=savedAllocation?.order??'cycle';
}
function readPlan(){
 const entries=assignmentRows.filter(r=>r.box.checked).map(({key,input})=>({
  key,count:input.validity?.badInput?NaN:input.value===''?null:Number(input.value)
 }));
 return {order:$('allocationOrder').value,entries};
}
function previewAssignment(){
 const plan=readPlan();
 for(const {box,input} of assignmentRows)input.placeholder=box.checked?'自动':'数量';
 $('applyAllocation').disabled=true;
 if(!plan.entries.length){notice('allocationNote','勾选一种 AI 即可填满所有 AI 席位。');return;}
 try{
  const counts=planCounts(plan.entries,aiCount);
  let workers=0;
  for(const {key,input} of assignmentRows){
   if(!counts.has(key))continue;
   if(!input.value)input.placeholder='自动 '+counts.get(key);
   if(key.startsWith('custom:'))workers+=counts.get(key);
  }
  const extra=workers>=10?' · '+workers+' 个自定义 AI 将各自占用一个 Worker':'';
  notice('allocationNote','将替换全部 '+aiCount+' 个 AI 席位'+(playerCount>aiCount?'，保留玩家':'')+extra);
  $('applyAllocation').disabled=false;
 }catch(e){notice('allocationNote',e.message,true);}
}
function refreshAssignment(){
 const player=seats.indexOf('human');
 aiCount=playerCount-Number(player>=0&&player<playerCount);
 write($('allocationSize'),aiCount+' 个 AI 席位');
 if(savedAllocation&&!validAllocation(savedAllocation,library.data.algorithms))savedAllocation=null;
 if(undoAssignment&&(undoAssignment.size!==playerCount||undoAssignment.after.some((k,i)=>k!==seats[i])||
    undoAssignment.before.some(k=>!available(k))))undoAssignment=null;
 $('undoAllocation').hidden=!undoAssignment;
 if(!$('allocation').open)return;
 const options=[
  ...Object.entries(BOT_NAMES).map(([key,name])=>({key,name})),
  ...library.data.algorithms.map(a=>({key:'custom:'+a.id,name:a.name,favorite:a.favorite}))
 ];
 const signature=JSON.stringify(options);
 if(signature!==assignmentSignature){
  const previous=assignmentRows.length?readPlan():savedAllocation;
  const choices=new Map(previous?.entries.map(e=>[e.key,e.count]));
  assignmentSignature=signature;
  $('chooseCustom').hidden=!library.data.algorithms.length;
  $('chooseFavorites').hidden=!options.some(a=>a.favorite);
  $('allocationList').replaceChildren();
  assignmentRows=options.map(({key,name,favorite})=>{
   const row=element('div','allocation-row'),label=element('label'),box=element('input'),input=element('input');
   box.type='checkbox';box.checked=choices.has(key);
   const title=(favorite?'★ ':'')+name;
   label.title=title;label.append(box,element('span','',title));
   input.type='number';input.inputMode='numeric';input.min='1';input.step='1';
   input.setAttribute('aria-label',name+' 席位数，留空均分');
   input.value=String(choices.get(key)??'');
   box.onchange=()=>{if(!box.checked)input.value='';previewAssignment();};
   input.oninput=()=>{box.checked=true;previewAssignment();};
   row.append(label,input);$('allocationList').append(row);
   return {key,favorite,box,input};
  });
 }
 previewAssignment();
}
$('allocation').ontoggle=refreshAssignment;
$('allocationOrder').onchange=previewAssignment;
function chooseAlgorithms(matches){
 for(const row of assignmentRows){
  if(matches)row.box.checked=matches(row);
  if(!row.box.checked||!matches)row.input.value='';
 }
 previewAssignment();
}
$('chooseAll').onclick=()=>chooseAlgorithms(()=>true);
$('chooseCustom').onclick=()=>chooseAlgorithms(row=>row.key.startsWith('custom:'));
$('chooseFavorites').onclick=()=>chooseAlgorithms(row=>!!row.favorite);
$('clearChoices').onclick=()=>chooseAlgorithms(()=>false);
$('evenCounts').onclick=()=>chooseAlgorithms();
$('applyAllocation').onclick=()=>attempt(()=>{
 const plan=readPlan();
 if(!validAllocation(plan,library.data.algorithms))throw new Error('请检查算法和席位数');
 const next=allocateSeats(seats,playerCount,plan);
 undoAssignment={before:seats,after:next.slice(),size:playerCount,plan:savedAllocation};
 seats=next;savedAllocation=plan;
 applyConfig();
 notice('allocationNote','已分配 '+aiCount+' 个 AI 席位'+(running?'，下次开局生效':'，可继续逐席调整'));
},e=>notice('allocationNote',e.message,true));
$('undoAllocation').onclick=()=>{
 if(!undoAssignment)return;
 seats=undoAssignment.before;savedAllocation=undoAssignment.plan;undoAssignment=null;
 applyConfig();notice('allocationNote','已恢复分配前的阵容');
};
function refreshCounts(){
 write($('algorithmCount'),Object.keys(botInfo).length+library.data.algorithms.length);
 write($('mapCount'),PRESETS.length+library.data.maps.length);
}
function view(id){
 currentView=id;document.querySelectorAll('.view').forEach(x=>x.hidden=x.id!==id);
 document.querySelectorAll('[data-view]').forEach(b=>{const active=b.dataset.view===id;b.classList.toggle('selected',active);b.setAttribute('aria-current',active?'page':'false');});
 if(id==='arenaView'){refresh();redraw();}else{if(focused)focusMode(false);pauseHuman();}
 if(id==='algorithmsView')renderAlgorithms();if(id==='mapsView'){renderMaps();drawEditor();}if(id==='historyView')renderHistory();
 window.scrollTo?.(0,0);
}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>view(b.dataset.view));
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>view(b.dataset.go));
function setCount(n){
 const input=$('playerCount');
 if(!Number.isSafeInteger(n)||n<2||n>0xffffffff){
  input.value=String(playerCount);toast('请填写至少为 2 且浏览器能表示的整数人数',true);return;
 }
 if(n>256&&n>playerCount&&!confirm('将创建 '+n+' 个席位，可能使浏览器变慢或耗尽内存。继续吗？')){
  input.value=String(playerCount);return;
 }
 if(n===playerCount){input.value=String(playerCount);return;}
 playerCount=n;seatPage=0;applyConfig();
}
$('countTabs').querySelectorAll('button').forEach(b=>b.onclick=()=>setCount(Number(b.dataset.count)));
$('playerCount').onchange=()=>setCount(Number($('playerCount').value));
$('playerCount').onkeydown=e=>{if(e.key==='Enter')e.target.blur();};
$('allAI').onclick=()=>{
 const active=seats.slice(0,playerCount),i=active.indexOf('human');
 if(i<0)return;
 const fallback=Object.keys(botInfo).find(k=>!active.includes(k))||'pursuit';
 seats[i]=swapped?.index===i&&available(swapped.bot)?swapped.bot:fallback;
 swapped={index:i,bot:seats[i]};applyConfig();
};
$('humanAI').onclick=()=>{
 if(seats.slice(0,playerCount).includes('human'))return;
 const i=swapped?.index<playerCount?swapped.index:0;
 swapped={index:i,bot:seats[i]};seats[i]='human';applyConfig();
};
$('mapSelect').onchange=()=>{mapKey=$('mapSelect').value;persistSettings();previewIdle();};
for(const id of settingIds)$(id).onchange=()=>{
 if(id==='speed')updateSpeedAvailability();
 persistSettings();
 if(id==='speed'){
  acc=0;refresh();redraw();
  if(running&&humanId>=0)canvas.focus({preventScroll:true});
 }else{rulesBrief();previewIdle();}
};
function selectedMap(){return mapKey==='classic'?null:mapInfo(mapKey).map;}
function getSeed(){const n=Number($('seed').value);return Number.isFinite(n)?Math.max(0,Math.min(4294967295,Math.trunc(n))):5849;}
function roster(){return seats.slice(0,playerCount).map(key=>({key,...info(key)}));}
function rules(){return {roundsToWin:Number($('wins').value),roundTime:Number($('roundTime').value)};}
function previewIdle(){
 $('arenaSize').hidden=true;
 if(running)return;
 arena=new Arena({playerCount,seed:getSeed(),map:selectedMap(),rules:rules()});
 const base=mapInfo(mapKey).map;
 $('arenaSize').hidden=playerCount<=base.spawns.length;
 write($('arenaSize'),'自动补足 '+Math.max(0,playerCount-base.spawns.length)+' 个出生点 · 首局 '+arena.map.width+' × '+arena.map.height);
 activeSeats=roster();
 humanId=activeSeats.findIndex(s=>s.kind==='human');
 document.body.classList.toggle('spectator',humanId<0);
 outcome='';lastControllers=[];effects=[];hud.reset();
 refresh();redraw();
}
function addToRoster(key){let i=seats.slice(0,playerCount).findIndex(k=>k!=='human'&&!k.startsWith('custom:'));if(i<0)i=seats.slice(0,playerCount).findIndex(k=>k!=='human');if(i<0)i=playerCount-1;seats[i]=key;seatPage=Math.floor(i/pageSize);applyConfig();view('arenaView');toast('已加入席位 '+(i+1)+'，新对局生效');}
function setMap(key){mapKey=key;applyConfig();view('arenaView');toast('已选择地图，新对局生效');}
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
  if(a.custom){const fav=button(a.favorite?'★':'☆',()=>attempt(()=>{library.favorite('algorithms',a.id);renderAlgorithms();refreshConfig();}),a.favorite?'favorite':'');fav.setAttribute('aria-label','收藏算法 '+a.name);fav.setAttribute('aria-pressed',String(a.favorite));top.append(fav);}
  else top.append(element('span','tag','内置'));
  const stats=element('div','card-stats');stats.append(element('span','',a.games+' 次参赛'),element('span','',a.games?Math.round(a.wins/a.games*100)+'% 胜率':'未参赛'));
  const tags=element('p','',[(a.custom?a.author||'自主算法':'参考算法'),a.tags].filter(Boolean).join(' · '));
  const actions=element('div','card-actions');
  if(a.custom){actions.append(button('编辑',()=>openBot(a)),button('复制',()=>openBot({...a,id:null,name:a.name.slice(0,57)+' 副本'})),button('删除',()=>{if(confirm('删除算法「'+a.name+'」？历史比赛记录保留。'))attempt(()=>{library.remove('algorithms',a.id);if(algId===a.id)editAlgorithm();refreshCounts();renderAlgorithms();applyConfig();});}));}
  actions.append(button('加入阵容',()=>addToRoster(a.key),'primary'));card.append(top,tags,element('p','description',a.description||'尚未添加策略说明'),stats,actions);list.append(card);
 }
}
let botDirty=false,mapDirty=false;
$('botEditor').addEventListener('input',()=>{botDirty=true;notice('algorithmNotice','');});
$('mapEditor').addEventListener('input',()=>{mapDirty=true;notice('mapNotice','');});
function openBot(a){
 if(botDirty&&!confirm('放弃尚未保存的算法修改？'))return;
 editAlgorithm(a);botDirty=!!a&&!a.id;$('algorithmName').focus();
}
function editAlgorithm(a=null){botDirty=false;algId=a?.id||null;$('algorithmEditorTitle').textContent=algId?'编辑算法':'新建算法';$('algorithmName').value=a?.name||'';$('algorithmAuthor').value=a?.author||'';$('algorithmTags').value=a?.tags||'';$('algorithmDescription').value=a?.description||'';$('source').value=a?.source||'';notice('algorithmNotice','');}
$('newAlgorithm').onclick=()=>openBot();
['algorithmSearch','algorithmFilter','algorithmSort'].forEach(id=>$(id).addEventListener(id==='algorithmSearch'?'input':'change',renderAlgorithms));
$('promptText').textContent=AI_PROMPT;
$('copyPrompt').onclick=async()=>{try{await navigator.clipboard.writeText(AI_PROMPT);toast('AI 开发规范已复制');}catch{$('promptText').parentElement.open=true;toast('无法自动复制，请在展开的规范中手动复制',true);}};
$('loadFile').onclick=()=>$('file').click();
const unwrapCode=extractSource;
$('file').onchange=async()=>{const file=$('file').files[0];if(!file)return;try{const code=unwrapCode(await readFile(file,262144));if(botDirty&&$('source').value&&!confirm('用文件替换当前未保存的代码？'))return;$('source').value=code;botDirty=true;if(!$('algorithmName').value)$('algorithmName').value=file.name.replace(/\.m?js$/i,'');notice('algorithmNotice','代码已导入，保存后可参赛。');}catch(e){notice('algorithmNotice',e.message,true);}finally{$('file').value='';}};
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
 const b=$('testAlgorithm'),draft=$('source').value,size=Math.max(5,playerCount);b.disabled=true;notice('algorithmNotice','正在独立 Worker 中验证 2 方及 '+size+' 方连续决策…');
 try{
  const source=unwrapCode($('source').value);if(!source)throw new Error('请先输入代码');
  const a=await testSource(source,new Arena({playerCount:2,seed:1}));
  const z=await testSource(source,new Arena({playerCount:size,map:PRESETS[3],seed:1}));
  if(draft===$('source').value)notice('algorithmNotice','试运行通过：'+(a.decisions+z.decisions)+' 次连续决策，最长往返 '+Math.max(a.maxMs,z.maxMs)+'ms。'+size+' 方动作：'+JSON.stringify(z.action));
 }catch(e){if(draft===$('source').value)notice('algorithmNotice','试运行失败：'+e.message,true);}finally{b.disabled=false;}
};
$('saveAlgorithm').onclick=()=>attempt(()=>{
 const source=unwrapCode($('source').value);new Function('"use strict";\n'+source+'\n;return typeof decide==="function"?decide:null;'); // syntax check only: never execute on main thread
 if(!/\bdecide\b/.test(source))throw new Error('需定义同步 decide(state) 函数');
 const row=library.saveAlgorithm({id:algId||undefined,name:$('algorithmName').value,author:$('algorithmAuthor').value,tags:$('algorithmTags').value,description:$('algorithmDescription').value,source});
 editAlgorithm(row);notice('algorithmNotice','已保存到本地算法库。');refreshCounts();renderAlgorithms();refreshConfig();previewIdle();
},e=>notice('algorithmNotice',e.message,true));
function openMap(record){
 if(mapDirty&&!confirm('放弃尚未保存的地图修改？'))return;
 editMap(record);mapDirty=!!record&&!record.id;$('mapName').focus();
}
function editMap(record=null){
 mapDirty=false;
 mapId=record?.id||null;editingMap=structuredClone(record?.map||blankMap());undoStack=[];drag=null;$('mapEditorTitle').textContent=mapId?'编辑地图':'创作地图';$('mapName').value=editingMap.name;$('mapWidth').value=editingMap.width;$('mapHeight').value=editingMap.height;notice('mapNotice','');drawEditor();
}
function renderMaps(){
 const query=$('mapSearch').value.toLowerCase().trim(),filter=$('mapFilter').value;
 const rows=[...PRESETS.map(p=>({...p,map:p.id==='classic'?createMap(getSeed()):p,key:p.id,custom:false})),...library.data.maps.map(p=>({...p,key:'custom:'+p.id,custom:true}))].filter(p=>(filter!=='favorite'||p.favorite)&&(filter!=='custom'||p.custom)&&[p.name,p.description].join(' ').toLowerCase().includes(query));
 const list=$('mapList');list.replaceChildren();if(!rows.length)list.append(element('div','library-empty','没有找到地图。'));
 for(const m of rows){
  const card=element('article','library-card'),top=element('div','card-top'),thumb=element('canvas','map-thumb');top.append(element('h3','',m.name));
  if(m.custom){
   const fav=button(m.favorite?'★':'☆',()=>attempt(()=>{library.favorite('maps',m.id);renderMaps();}),m.favorite?'favorite':'');
   fav.setAttribute('aria-label','收藏地图 '+m.name);fav.setAttribute('aria-pressed',String(m.favorite));top.append(fav);
  }else top.append(element('span','tag','内置'));
  previewMap(thumb,m.map);const actions=element('div','card-actions');
  actions.append(button(m.custom?'编辑':'改编',()=>openMap(m.custom?m:{map:{...m.map,name:m.name+' 改编'}})));
  if(m.custom)actions.append(button('删除',()=>{if(confirm('删除地图「'+m.name+'」？'))attempt(()=>{library.remove('maps',m.id);if(mapId===m.id)editMap();refreshCounts();renderMaps();applyConfig();});}));
  actions.append(button('使用',()=>setMap(m.key),'primary'));card.append(top,thumb,element('p','',m.map.width+'×'+m.map.height+' · '+m.map.walls.length+' 障碍 · '+m.map.spawns.length+' 出生点'),element('p','',m.description||'自定义地图'),actions);list.append(card);
 }
}
$('newMap').onclick=()=>openMap();
$('mapSearch').oninput=renderMaps;$('mapFilter').onchange=renderMaps;
function pushUndo(){undoStack.push(structuredClone(editingMap));if(undoStack.length>30)undoStack.shift();}
function spawnOptions(){
 const picker=$('spawnIndex'),n=editingMap.spawns.length;
 if(picker.options.length!==n+1){
  const old=picker.value;
  picker.replaceChildren(...editingMap.spawns.map((_,i)=>option(String(i),'出生点 '+(i+1))),option('add','＋ 新增出生点'));
  picker.value=old==='add'?'add':String(Math.min(Number(old)||0,n-1));
 }
 $('deleteSpawn').disabled=n<=2||picker.value==='add';
}
$('spawnIndex').onchange=spawnOptions;
$('deleteSpawn').onclick=()=>attempt(()=>{
 const index=Number($('spawnIndex').value);
 changeMap({...editingMap,spawns:editingMap.spawns.filter((_,i)=>i!==index)});
},mapError);
function drawEditor(){
 if(currentView!=='mapsView')return;
 spawnOptions();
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
function changeMap(next){const value=validateMap({...next,name:$('mapName').value||'新地图'});pushUndo();mapDirty=true;editingMap=value;drawEditor();notice('mapNotice','地图数据有效，保存后进入地图库。');}
function mapError(e){notice('mapNotice',e.message,true);drawEditor();}
$('mapTools').querySelectorAll('button').forEach(b=>b.onclick=()=>{mapTool=b.dataset.tool;$('mapTools').querySelectorAll('button').forEach(x=>x.classList.toggle('selected',x===b));$('spawnControls').hidden=mapTool!=='spawn';$('mapHelp').textContent=mapTool==='wall'?'拖动绘制矩形障碍，点击添加 40×40 障碍。10 单位网格吸附。':mapTool==='erase'?'点击障碍物即可删除。':'选择编号移动出生点，或选「新增出生点」连续添加。';});
const mapCanvas=$('mapEditorCanvas');
mapCanvas.addEventListener('pointerdown',e=>{
 if(drag)return;const p=worldPoint(e);
 if(mapTool==='wall'){drag={id:e.pointerId,start:p,end:p};mapCanvas.setPointerCapture(e.pointerId);drawEditor();}
 else if(mapTool==='erase'){const walls=editingMap.walls;const i=walls.findLastIndex(w=>p.x>=w.x&&p.x<=w.x+w.w&&p.y>=w.y&&p.y<=w.y+w.h);if(i>=0)attempt(()=>changeMap({...editingMap,walls:walls.filter((_,j)=>i!==j)}),mapError);}
 else attempt(()=>{const next=structuredClone(editingMap);const v=$('spawnIndex').value;next.spawns[v==='add'?next.spawns.length:Number(v)]=p;changeMap(next);},mapError);
});
mapCanvas.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId){drag.end=worldPoint(e);drawEditor();}});
mapCanvas.addEventListener('pointerup',e=>{if(drag?.id!==e.pointerId)return;const {start}=drag,end=worldPoint(e);drag=null;let w=dragRect(start,end);if(start.x===end.x&&start.y===end.y)w={x:Math.max(0,Math.min(editingMap.width-40,start.x-20)),y:Math.max(0,Math.min(editingMap.height-40,start.y-20)),w:40,h:40};attempt(()=>changeMap({...editingMap,walls:[...editingMap.walls,w]}),mapError);});
for(const name of ['pointercancel','lostpointercapture'])mapCanvas.addEventListener(name,e=>{if(drag?.id===e.pointerId){drag=null;drawEditor();}});
$('resizeMap').onclick=()=>attempt(()=>{const width=Number($('mapWidth').value),height=Number($('mapHeight').value),sx=width/editingMap.width,sy=height/editingMap.height;changeMap({...editingMap,width,height,walls:editingMap.walls.map(w=>({x:w.x*sx,y:w.y*sy,w:w.w*sx,h:w.h*sy})),spawns:editingMap.spawns.map(p=>({x:Math.max(30,Math.min(width-30,p.x*sx)),y:Math.max(30,Math.min(height-30,p.y*sy))}))});},mapError);
$('undoMap').onclick=()=>{if(undoStack.length){editingMap=undoStack.pop();$('mapWidth').value=editingMap.width;$('mapHeight').value=editingMap.height;drawEditor();notice('mapNotice','已撤销');}};
$('clearWalls').onclick=()=>attempt(()=>changeMap({...editingMap,walls:[]}),mapError);
function connectivityMessage(map){const check=analyzeConnectivity(map);return check.connected?{text:'全部 '+map.spawns.length+' 个出生点通过连通检测。',error:false}:{text:'可能存在不连通区域：'+check.groups.map(g=>g.join('/')).join(' | ')+'。狭窄通道可能导致网格检测误判。',error:true};}
$('checkMap').onclick=()=>attempt(()=>{const r=connectivityMessage(editingMap);notice('mapNotice',r.text,r.error);},mapError);
$('saveMap').onclick=()=>attempt(()=>{const map=validateMap({...editingMap,name:$('mapName').value});const check=connectivityMessage(map);const row=library.saveMap({id:mapId||undefined,map});editMap(row);notice('mapNotice','地图已保存。'+check.text,check.error);refreshCounts();renderMaps();refreshConfig();previewIdle();},mapError);
$('exportMap').onclick=()=>attempt(()=>download(filename($('mapName').value)+'.json',JSON.stringify(validateMap({...editingMap,name:$('mapName').value}),null,2)),mapError);
$('importMap').onclick=()=>$('mapFile').click();$('mapFile').onchange=async()=>{try{const map=validateMap(JSON.parse(await readFile($('mapFile').files[0])));if(mapDirty&&!confirm('用文件替换未保存的地图？'))return;editMap({map});mapDirty=true;notice('mapNotice','地图已导入，请保存。');}catch(e){mapError(e);}finally{$('mapFile').value='';}};
function reuseConfig(h){

 if(h.seats.some(s=>!available(s.key))){toast('该记录使用了已删除的算法，无法完整复用。',true);return;}
 let key=h.mapKey||PRESETS.find(p=>p.name===h.map)?.id||library.data.maps.find(m=>m.name===h.map)?.id;
 if(key&&!PRESETS.some(p=>p.id===key)&&!library.data.maps.some(m=>'custom:'+m.id===key)){const found=library.data.maps.find(m=>m.id===key);key=found?'custom:'+found.id:null;}
 if(!key){toast('原地图已不存在，无法完整复用。',true);return;}
 playerCount=h.seats.length;seats=h.seats.map(s=>s.key);seatPage=0;swapped=null;mapKey=key;
 if(h.seed!==null)$('seed').value=h.seed;
 if([...$('wins').options].some(o=>Number(o.value)===h.roundsToWin))$('wins').value=h.roundsToWin;
 if([...$('roundTime').options].some(o=>Number(o.value)===h.roundTime))$('roundTime').value=h.roundTime;
 $('batch').value='1';applyConfig();view('arenaView');toast('已复用阵容及配置（使用当前保存的算法版本）');
}
let historyLimit=12;
$('moreHistory').onclick=()=>{historyLimit+=12;renderHistory(true);};
const totals=(h,i)=>['shots','hits','kills'].map(key=>h.rounds?.length?h.rounds.reduce((n,r)=>n+r[key][i],0):'');
function renderHistory(append=false){
 $('moreHistory').hidden=library.data.history.length<=historyLimit;
 const list=$('historyList');if(!append||list.children[0]?.dataset.match!==library.data.history[0]?.id)list.replaceChildren();
 if(!library.data.history.length)list.append(element('div','library-empty','暂无已完成比赛。'));
 for(const h of library.data.history.slice(append?list.children.length:0,historyLimit)){
  const card=element('article','library-card history-card');card.dataset.match=h.id;card.append(element('h3','',h.map+' · '+h.seats.length+' 方混战'),element('p','',new Date(h.date).toLocaleString('zh-CN')+(h.seed!==null?' · 种子 '+h.seed:'')),element('p','winner',h.winner===null?'比赛平局':'冠军 · '+seatName(h.seats,h.winner)));
  const players=element('div','history-players');card.append(players);
  h.seats.forEach((s,i)=>{const row=element('div','history-line');row.append(element('span','',String(i+1).padStart(2,'0')+' · '+s.name),element('span','score-count',String(h.score[i])));row.style.color=seatColor(i);players.append(row);});
  const actions=element('div','card-actions');
  actions.append(button('复用配置',()=>reuseConfig(h)));
  if(h.rounds?.length){
   card.append(element('p','',h.rounds.length+' 局 · '+seconds(h.ticks*DT)));
   actions.append(button('实战分析',()=>openReport([h]),'primary'));
  }
  card.append(actions);list.append(card);
 }
}
$('exportHistory').onclick=()=>{
 const rows=[['日期','地图','种子','席位','算法','胜局','是否冠军','射击','命中','淘汰']];
 for(const h of library.data.history)h.seats.forEach((s,i)=>rows.push([new Date(h.date).toISOString(),h.map,h.seed??'',i+1,s.name,h.score[i],h.winner===null?'平局':h.winner===i?'是':'否',...totals(h,i)]));
 download('ricochet-history.csv',csvRows(rows),'text/csv;charset=utf-8');
};
// Build charts only on demand. Opening a report never starts a second simulation.
const metrics={
 accuracy:['命中率','命中对手次数 ÷ 射击次数。未开火显示 —。',percent],
 hits:['命中次数','只计对手实际扣血的次数。'],
 kills:['淘汰次数','只计让对手生命值归零的最后一次命中。'],
 assists:['助攻','曾命中该对手，最终由其他选手淘汰。每名对手每局最多计一次，自伤出局不计。'],
 bank:['反弹命中','至少反弹一次后命中对手，每次命中只算一次。'],
 received:['承受伤害','来自对手和自身的全部有效伤害。'],
 net:['净伤害','命中对手次数减去承受伤害，向左为负。'],
 survival:['存活占比','存活时间 ÷ 所选各局总时长。',percent],
 distance:['移动距离','按实际走过的地图距离累计，原地撞墙不计。']
};
$('reviewMatch').onclick=()=>openReport(series.results);
$('closeReport').onclick=()=>$('report').close();
function openReport(matches){
 const dialog=$('report'),game=$('reportGame'),scope=$('reportRound'),metric=$('reportMetric');
 const bars=$('reportBars'),order=$('reportOrder');
 const columns=['outgoing','incoming'];
 let column='outgoing',direction='desc';
 let match,round,rows,selected=0;
 const seatBars=[];
 const name=i=>seatName(match.seats,i);
 function showPlayer(i){
  seatBars[selected].setAttribute('aria-pressed','false');
  selected=i;
  seatBars[i].setAttribute('aria-pressed','true');
  const p=rows[i];
  write($('playerTitle'),name(i));$('playerTitle').style.color=seatColor(i);
  const items=[
   ['命中率',percent(p.accuracy)],['命中 / 射击',p.hits+' / '+p.shots],
   ['淘汰',p.kills],round?['剩余生命',p.hp+' HP']:['胜局',p.wins]
  ];
  if(p.against){
   items.push(['直击 / 反弹',(p.hits-p.bank)+' / '+p.bank],['承伤 / 自伤',p.received+' / '+p.self],
    ['净伤害',p.net],['移动距离',decimal(p.distance)],['存活时间',seconds(p.alive)],['存活占比',percent(p.survival)]);
   if(rows.length>2)items.push(['助攻',p.assists]);
   if(round)items.push(['首次命中',seconds(p.first)]);
  }
  $('playerStats').replaceChildren(...items.map(([key,value])=>{
   const cell=element('div');cell.append(element('dt','',key),element('dd','',value));return cell;
  }));
  $('matchups').hidden=!p.against;
  if(p.against)showOpponents();
  write($('reportNote'),p.against?'承伤包含自伤。净伤害 = 命中对手次数 − 承伤。时间按模拟时钟计算。':'旧档案仅显示当时记录的指标。');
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
   const tr=element('tr'),who=element('th','',name(j));who.style.color=seatColor(j);who.scope='row';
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
  const limit=format===percent?100:rows.reduce((m,p)=>Math.max(m,Math.abs(p[key]??0)),1);
  bars.replaceChildren();
  for(const i of orderedSeats(rows.map(p=>p[key]),order.value)){
   const p=rows[i];
   const row=button('',()=>showPlayer(i),'compare'),track=element('span','bar-track'),fill=element('i');
   const value=p[key],width=Math.abs(value??0)/limit*(signed?50:100);
   seatBars[i]=row;
   row.dataset.seat=String(i);
   row.setAttribute('aria-pressed',String(i===selected));
   row.style.setProperty('--seat',seatColor(i));
   track.classList.toggle('signed',signed);
   fill.style.width=width+'%';fill.style.left=(signed?50-(value<0?width:0):0)+'%';
   track.append(fill);
   const label=element('span','bar-label',name(i));label.title=name(i);
   const sub=element('small','',p.failed?'算法异常':round?p.hp+' HP':p.wins+' 胜局');
   if(p.failed)sub.className='error';
   label.append(sub);
   const number=element('strong','',format(value));
   if(key==='accuracy')number.append(element('small','',p.hits+' / '+p.shots));
   row.append(label,track,number);
   bars.append(row);
  }
  bars.scrollTop=0;
  write($('reportHint'),'点击选手查看个人数据。'+hint);
 }
 function changeRound(){
  round=match.rounds[Number(scope.value)];
  rows=performanceRows(round?[round]:match.rounds);
  const previous=metric.value,keys=Object.keys(metrics).filter(k=>Object.hasOwn(rows[0],k)&&(k!=='assists'||rows.length>2));
  metric.replaceChildren(...keys.map(k=>option(k,metrics[k][0])));
  metric.value=keys.includes(previous)?previous:'accuracy';
  const result=round||match;
  write($('reportSummary'),match.map+' · '+seconds(result.ticks*DT)+' · '+
   (result.winner===null?'平局':name(result.winner)+' 获胜')+(round||rows.length>8?'':' · '+match.score.join(' : ')));
  chart();
  showPlayer(selected);
 }
 function changeMatch(){
  match=matches[Number(game.value)];
  scope.replaceChildren(option('-1','整场 · '+match.rounds.length+' 局'),...match.rounds.map((r,i)=>
   option(String(i),'第 '+r.round+' 局 · '+(r.winner===null?'平局':(r.winner+1)+' 号胜'))));
  scope.value='-1';changeRound();
 }
 game.hidden=matches.length===1;
 game.replaceChildren(...matches.map((m,i)=>option(String(i),'第 '+(i+1)+' 场 · 种子 '+m.seed)));
 game.value=String(matches.length-1);metric.value='accuracy';order.value='desc';selected=matches.at(-1).winner??0;
 game.onchange=changeMatch;scope.onchange=changeRound;metric.onchange=order.onchange=chart;
 $('roundCsv').onclick=()=>download('ricochet-rounds-'+(match.seed??'archive')+'.csv',csvRows(roundCsvRows(match)),'text/csv;charset=utf-8');
 dialog.onclose=()=>{
  bars.replaceChildren();$('opponents').replaceChildren();
  for(const key of columns)$(key+'Sort').onclick=null;
  game.onchange=scope.onchange=metric.onchange=order.onchange=$('roundCsv').onclick=dialog.onclose=null;
  if(currentView==='historyView'&&$('historyList').children[0]?.dataset.match!==library.data.history[0]?.id)renderHistory();
 };
 changeMatch();dialog.showModal();dialog.scrollTop=0;
}
const backupDialog=$('backupDialog');
let pendingBackup=null;
function summary(data){
 return data.algorithms.length+' 个算法 · '+data.maps.length+' 张自定义地图 · '+data.history.length+' 场比赛';
}
$('exportBackup').onclick=()=>attempt(()=>{
 if((botDirty||mapDirty||running)&&!confirm('备份只包含已保存的数据，未保存的编辑和正在进行的比赛不会导出。继续导出吗？'))return;
 const stamp=new Date().toISOString().slice(0,19).replace(/:/g,'-');
 download('ricochet-lab-backup-'+stamp+'.json',library.export());
});
$('importBackup').onclick=()=>{
 if(running){toast('请先结束当前对局或等待连战完成，再恢复备份。',true);return;}
 $('backupFile').click();
};
$('backupFile').onchange=async()=>{
 const input=$('backupFile'),file=input.files[0];
 if(!file)return;
 try{
  const text=await readFile(file,128*1024*1024);
  const data=validateBackup(JSON.parse(text.replace(/^\uFEFF/,'')));
  if(running)throw new Error('请在对局结束后恢复备份');
  write($('backupSummary'),'备份　'+summary(data));
  write($('localSummary'),'本机　'+summary(library.data));
  write($('backupError'),botDirty||mapDirty?'完整恢复还会丢弃未保存的编辑。':'');
  pendingBackup=data;
  backupDialog.showModal();
 }catch(e){
  pendingBackup=null;
  toast(e instanceof SyntaxError?'无法读取 JSON，请检查备份文件是否完整。':e.message,true);
 }finally{input.value='';}
};
backupDialog.onclose=()=>{pendingBackup=null;};
$('cancelBackup').onclick=()=>backupDialog.close();
$('mergeBackup').onclick=()=>importBackup('merge');
$('restoreBackup').onclick=()=>importBackup('restore');
function importBackup(mode){
 if(!pendingBackup||running)return;
 try{library.import(pendingBackup,{mode});}
 catch(e){write($('backupError'),e.message);return;}
 pendingBackup=null;backupDialog.close();
 if(mode==='restore'){
  loadSettings();editAlgorithm();editMap();
  $('algorithmSearch').value=$('mapSearch').value='';
  $('algorithmFilter').value=$('mapFilter').value='all';
  $('algorithmSort').value='recent';
  historyLimit=12;series=null;renderSeries();
 }
 refreshCounts();refreshConfig();previewIdle();renderHistory();
 toast((mode==='restore'?'已完整恢复，阵容和规则已生效':'已合并，本机设置已保留')+' · '+summary(library.data));
}
function log(message){hud.log(arena.round,message);}
function clearInput(){for(const reset of resets)reset();input.keys.clear();input.move=[0,0];input.mouseFire=input.joyFire=input.buttonFire=false;input.aim=input.mouse=null;}
function disposeControllers(){gate?.reset();controllers.forEach(c=>c?.dispose());controllers=[];}
function renderSeries(){
 if(!series||series.total===1&&!series.completed){$('seriesPanel').hidden=true;return;}
 $('seriesPanel').hidden=false;$('seriesProgress').textContent=series.completed+' / '+series.total+' 场'+(series.stopped?' · 已停止':series.done?' · 完成':' · 进行中');
 $('seriesProgressBar').max=series.total;$('seriesProgressBar').value=series.completed;$('exportSeries').disabled=series.completed===0;
 const list=$('seriesStandings');list.replaceChildren();
 [...series.standings].sort((a,b)=>b.wins-a.wins||b.roundWins-a.roundWins||b.hits-a.hits).forEach(s=>{
  const row=element('div','series-row'),name=element('strong','',String(s.seat+1).padStart(2,'0')+' · '+s.name);name.title=s.name;row.append(name,element('span','',s.wins+' 胜 · '+s.roundWins+' 局 · '+percent(s.shots?s.hits/s.shots*100:null)+' 命中'));list.append(row);
 });
}
$('exportSeries').onclick=()=>{if(series?.completed)download('ricochet-series.json',JSON.stringify({completed:series.completed,total:series.total,standings:series.standings,matches:series.results},null,2));};
function launchMatch(seed){
 disposeControllers();clearInput();effects=[];matchRecorded=false;outcome='';lastControllers=[];hud.reset();
 activeSeats=series.config.seats;humanId=activeSeats.findIndex(s=>s.kind==='human');
 arena=new Arena({seed,playerCount:activeSeats.length,map:series.config.map,rules:series.config.rules,spawnOffset:series.completed%activeSeats.length});
 controllers=activeSeats.map((s,i)=>s.kind==='human'?null:new BotController(s.kind,s.source,msg=>{log((i+1)+'号 '+s.name+' 算法停止：'+msg);toast(s.name+'：'+msg,true);if(running)queueMicrotask(updateScore);}));
 gate=new DecisionGate(controllers);
 document.body.classList.toggle('spectator',humanId<0);running=true;paused=false;acc=0;roundDelay=0;last=performance.now();
 log('第 '+(series.completed+1)+' / '+series.total+' 场 · '+arena.map.name+' · 种子 '+seed);
 updateSpeedAvailability();if(humanId>=0)canvas.focus({preventScroll:true});
 renderSeries();refresh();redraw();
}
function start(){
 if(running)return;
 const seed=getSeed();$('seed').value=seed;
 const total=$('batch').disabled?1:Number($('batch').value);
 series=new MatchSeries({seed,mapKey,map:selectedMap(),seats:roster(),rules:rules()},total);savedMatches=0;
 persistSettings();launchMatch(seed);
}
function endSession(title,info){
 running=false;paused=false;clearInput();
 lastControllers=controllers.map(c=>c&&({failed:c.failed,decisions:c.decisions,maxElapsed:c.maxElapsed}));
 disposeControllers();updateSpeedAvailability();renderSeries();
 outcome=title;write($('resultInfo'),info);refresh();redraw();
}
function stop(){
 if(!running)return;
 if(arena.status==='matchOver')saveCompletedMatch();
 if(series.done){finish();return;}
 series.stop();endSession('已结束',series.completed?'已完成 '+series.completed+' 场':'本场未计入战绩');
}
function setPaused(value){
 if(!running||paused===value)return;
 paused=value;clearInput();acc=0;last=performance.now();
 if(!paused&&humanId>=0)canvas.focus({preventScroll:true});
 refresh();redraw();
}
function pauseHuman(){if(running&&humanId>=0)setPaused(true);}
$('start').onclick=start;$('stop').onclick=stop;
$('pause').onclick=()=>setPaused(!paused);
const keySet=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space']);
window.addEventListener('keydown',e=>{
 if($('report').open)return;
 if(e.code==='Escape'&&focused){focusMode(false);return;}
 if(e.target.closest?.('input,textarea,select,button,summary'))return;
 if(e.code==='KeyP'&&!e.repeat&&currentView==='arenaView'&&!e.ctrlKey&&!e.metaKey){setPaused(!paused);return;}
 if(keySet.has(e.code)&&running&&!paused&&humanId>=0&&currentView==='arenaView'){e.preventDefault();input.keys.add(e.code);}});
window.addEventListener('keyup',e=>input.keys.delete(e.code));window.addEventListener('blur',()=>{clearInput();pauseHuman();});
document.addEventListener('visibilitychange',()=>{
 clearInput();acc=0;last=performance.now();
 if(document.hidden)pauseHuman();else redraw();
});
function pointAim(e){const p=canvas.getBoundingClientRect();input.mouse={x:(e.clientX-p.left)*arena.map.width/p.width,y:(e.clientY-p.top)*arena.map.height/p.height};}
canvas.addEventListener('pointermove',e=>{if(running&&!paused&&e.pointerType==='mouse'&&humanId>=0)pointAim(e);});
canvas.addEventListener('pointerdown',e=>{if(running&&!paused&&e.pointerType==='mouse'&&e.button===0&&humanId>=0){canvas.focus({preventScroll:true});pointAim(e);input.mouseFire=true;canvas.setPointerCapture(e.pointerId);}});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(ev,()=>input.mouseFire=false);
function joystick(el,change,end){let pointer=null;const knob=el.querySelector('.knob');function update(e){const r=el.getBoundingClientRect(),max=r.width*.32;let x=(e.clientX-r.left-r.width/2)/max,y=(e.clientY-r.top-r.height/2)/max;const l=Math.hypot(x,y);if(l>1){x/=l;y/=l;}knob.style.transform='translate('+x*max+'px,'+y*max+'px)';change(x,y);}
 function reset(){pointer=null;knob.style.transform='';end();}
 resets.push(reset);
 el.addEventListener('pointerdown',e=>{if(!running||paused||pointer!==null)return;pointer=e.pointerId;el.setPointerCapture(pointer);update(e);});el.addEventListener('pointermove',e=>{if(e.pointerId===pointer)update(e);});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(ev,e=>{if(e.pointerId===pointer)reset();});}
joystick($('moveJoy'),(x,y)=>{input.move=Math.hypot(x,y)<.09?[0,0]:[x,y];},()=>input.move=[0,0]);
joystick($('aimJoy'),(x,y)=>{if(Math.hypot(x,y)>.18){input.mouse=null;input.aim=Math.atan2(y,x);input.joyFire=true;}else input.joyFire=false;},()=>input.joyFire=false);
$('fire').addEventListener('pointerdown',e=>{if(!running||paused)return;input.buttonFire=true;$('fire').setPointerCapture(e.pointerId);});
for(const e of ['pointerup','pointercancel','lostpointercapture'])$('fire').addEventListener(e,()=>input.buttonFire=false);
function human(){const k=input.keys,t=arena.tanks[humanId];return {moveX:input.move[0]+Number(k.has('KeyD')||k.has('ArrowRight'))-Number(k.has('KeyA')||k.has('ArrowLeft')),moveY:input.move[1]+Number(k.has('KeyS')||k.has('ArrowDown'))-Number(k.has('KeyW')||k.has('ArrowUp')),aim:input.mouse?Math.atan2(input.mouse.y-t.y,input.mouse.x-t.x):input.aim,fire:input.mouseFire||input.joyFire||input.buttonFire||k.has('Space')};}
function tick(aiActions){
 const events=arena.step(activeSeats.map((s,i)=>arena.tanks[i].hp<=0?EMPTY_ACTION:s.kind==='human'?human():aiActions[i]||EMPTY_ACTION));
 for(const e of events){
  if(e.type==='hit'){if(!fastMode()&&!reducedMotion?.matches)effects.push({x:e.x,y:e.y,color:seatColor(e.id),life:.34});log((e.id+1)+'号被命中'+(e.owner===e.id?' · 反弹自伤':''));}
  if(e.type==='elimination')log((e.id+1)+'号 '+activeSeats[e.id].name+' 淘汰');
  if(e.type==='roundOver'||e.type==='matchOver'){log(e.winner===null?'平局':seatName(activeSeats,e.winner)+' 赢得'+(e.type==='matchOver'?'比赛':'本局'));series?.captureRound(arena,controllers.flatMap((c,i)=>c?.failed?[i]:[]));if(e.type==='matchOver')saveCompletedMatch();roundDelay=$('speed').value==='max' ? .04 : 1.7;}
 }
 if(effects.length)effects=effects.filter(e=>(e.life-=DT)>0);
}
function updateScore(){
 const fast=fastMode();
 const state=!running?(outcome?'已结束':'准备就绪'):paused?'已暂停':fast?'评测中':
  arena.status==='roundOver'?'局间休息':arena.status==='matchOver'?'本场结束':'对战中';
 hud.update(arena,activeSeats,running?controllers:lastControllers,state,fast);
}
function refresh(){
 const fast=fastMode();
 updateScore();
 $('start').disabled=$('start').hidden=running;
 $('pause').disabled=$('pause').hidden=$('stop').disabled=$('stop').hidden=!running;
 write($('start'),outcome?'再来一场':'开始对局');
 write($('pause'),paused?'继续':'暂停');
 write($('configTitle'),running?'下次开局设置':'对局设置');
 $('reviewMatch').hidden=!outcome||!series?.completed;
 $('overlay').hidden=!outcome&&!fast;
 if(fast){
  write($('resultTitle'),'极速评测中');
  write($('resultInfo'),'第 '+(series.completed+1)+' / '+series.total+' 场 · 切换倍速可观看实况');
 }else if(outcome)write($('resultTitle'),outcome);
 updateDetails();
}
function updateDetails(){hud.details(arena,running?controllers:lastControllers);}
$('metrics').ontoggle=updateDetails;
function saveCompletedMatch(){
 if(matchRecorded)return;matchRecorded=true;
 const result=series.finishMatch(arena);
 try{library.recordMatch(result);savedMatches++;
  if(currentView==='historyView'&&!$('report').open)renderHistory();}
 catch(error){toast('比赛结果尚未写入本地存储：'+error.message+'。可在连战结果中导出。',true);}
}
function finish(){
 saveCompletedMatch();
 if(!series.done){launchMatch(series.nextSeed);return;}
 endSession(series.total>1?'连战完成':arena.winner===null?'比赛平局':seatName(activeSeats,arena.winner)+' 获胜',
  series.total>1?series.completed+' 场 · 已保存 '+savedMatches+' 场':(arena.playerCount>8?arena.playerCount+' 方':arena.score.join(' : '))+' · 共 '+arena.round+' 局');
 if(savedMatches!==series.completed)toast('部分档案未保存，请手动导出评测结果',true);
}
function loop(now){
 scheduled=false;
 if(document.hidden)return;
 const previous=arena.tick,round=arena.round;
 const elapsed=Math.max(0,Math.min(.1,(now-last)/1000));last=now;
 const maxSpeed=fastMode();
 if(running&&!paused){
  if(arena.status==='roundOver'||arena.status==='matchOver'){
   roundDelay-=elapsed;if(roundDelay<=0){if(arena.status==='matchOver')finish();else{arena.nextRound();gate.reset();effects=[];log('第 '+arena.round+' 局开始');}acc=0;}
  }else if(controllers.every(c=>!c||c.ready||c.failed)){
   let speed=Number($('speed').value);if(!Number.isFinite(speed)||humanId>=0&&speed>4)speed=1;
   acc=maxSpeed?DT*240:Math.min(DT*24,acc+elapsed*speed);
   const budget=performance.now()+(maxSpeed?10:7);let steps=0;
   while(acc>=DT&&steps++<240&&arena.status==='running'&&performance.now()<budget){
    const actions=gate.poll(arena,budget);
    if(!actions){acc=Math.min(acc,DT*DECISION_TICKS);break;}
    tick(actions);acc-=DT;
   }
   // Begin the next shared decision at its boundary, leaving the frame interval for workers.
   if(arena.status==='running'&&arena.roundTick%DECISION_TICKS===0&&
      controllers.some(c=>c?.kind==='custom'&&!c.failed)&&performance.now()<budget)gate.poll(arena,budget);
  }
 }
 const changed=round!==arena.round||previous!==arena.tick;
 if(currentView==='arenaView'){
  const fast=fastMode();
  if(dirty||(!fast&&changed)){
   renderArena(canvas,arena,effects,humanId);dirty=false;
  }
  if(running&&!paused){
   if(!fast&&(round!==arena.round||now-lastRefresh>=150||(arena.status!=='running'&&changed))){
    updateScore();
    lastRefresh=now;
   }
   if(now-lastDetails>=750){updateDetails();lastDetails=now;}
  }
 }
 if(running&&!paused)schedule();
}
loadSettings();refreshCounts();refreshConfig();previewIdle();editAlgorithm();editMap();if(library.warning)toast(library.warning,true);
