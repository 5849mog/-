import {challengeView} from './challenge-view.mjs';
import {copyText} from './clipboard.mjs';
import {codeTools} from './code-editor.mjs';
import {createLeaderboard} from './leaderboard.mjs';
import {identity} from './analysis.mjs';
import {historyRatings,indexText,scoreRounds,INDEX_VERSION,sampleLabel} from './rating.mjs';
import {showEvaluation,showVersions,showInsights} from './lab-view.mjs';
import {cameraControls,directorOptions,openDirectorPrefs} from './camera-controls.mjs';
import {automatic,directorPreferences} from './director.mjs';
import {Recorder} from './replay.mjs';
import {showReplay} from './replay-view.mjs';
import {openVideoExport} from './clip-video.mjs';
import {playlistFor} from './highlights.mjs';
import {$,element,button,option,seatName,download} from './ui.mjs';
import {showReport} from './report.mjs';
import {seatControl,searchTerms} from './opponent-picker.mjs';
import {customKey,pinVersion,resolveVersion,versionsOf} from './versions.mjs';
import {allocateSeats,planCounts,validAllocation} from './allocation.mjs';
import {MatchHud,write} from './hud.mjs';
import {modeSettings} from './mode-settings.mjs';
import {modeSummary,resultText} from './modes.mjs';
import {fitArena} from './spawns.mjs';
import {MapEdits,flipMap,previewWalls,scaledMap,wallAt} from './map-tools.mjs';
import {Arena,DT,EMPTY_ACTION,createMap,RULES} from './engine.mjs';
import {BOT_NAMES} from './bots.mjs';
import {BotController,DecisionGate,DECISION_TICKS} from './controller.mjs';
import {percent} from './performance.mjs';
import {MatchSeries} from './series.mjs';
import {analyzeConnectivity} from './navigation.mjs';
import {createArchive} from './archive.mjs';
import {extractSource,checkSource} from './algorithm-source.mjs';
import {PRESETS,validateMap,blankMap} from './maps.mjs';
import {Library,STORAGE_KEY,validateBackup,validSavedCount,readReplay,readPlaylist} from './storage.mjs';
import {AI_PROMPT,PRO_PROMPT} from './prompt.mjs';
import {seatColor,drawMap,previewMap,renderArena,pickSeat} from './render.mjs';
let storage;try{storage=window.localStorage;}catch{storage={getItem:()=>null,setItem:()=>{throw new Error('禁用本地存储');}};}
const library=new Library(storage);
let toastTimer=0;
function toast(message,error=false){const box=$('toast');box.hidden=false;box.textContent=message;box.classList.toggle('error',error);clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.hidden=true,5000);}
function notice(id,message,error=false){const x=$(id);x.textContent=message;x.classList.toggle('error',error);}
function attempt(fn,onError=e=>toast(e.message,true)){try{return fn();}catch(e){onError(e);return null;}}
function filename(name){return String(name).replace(/[\\/:*?"<>|]/g,'_').slice(0,60)||'untitled';}
const readFile=async(file,max=2*1024*1024)=>{if(!file)throw new Error('未选择文件');if(file.size>max)throw new Error('文件超过大小限制');return file.text();};
const botInfo={
 pursuit:{name:BOT_NAMES.pursuit,description:'预判对手走位，抓住冷却间隙追近。混战残血时会短暂拉开。',tags:'追击 · 预判'},
 bank:{name:BOT_NAMES.bank,description:'利用场地边界和障碍寻找反弹路线，近身时侧移避让。',tags:'弹道预测 · 折射'},
 guard:{name:BOT_NAMES.guard,description:'根据生命和周围对手调整距离，优先避开墙角，僵持时主动靠近。',tags:'防守 · 距离控制'}
};
const defaultSeat=i=>i===0?'human':['bank','pursuit','guard'][(i-1)%3];
const pageSize=10;
let seatPage=0,spawnOffset=0;
let moveThreshold=.09,aimThreshold=.18;
const preferences=['stickSide','stickSize','stickZone','aimMode','motion',...Object.keys(directorPreferences)];
const settingIds=['seed','wins','speed','roundTime','batch','cameraMode',...preferences];
function applyControls(){
 const c=$('touchControls');
 c.classList.toggle('right-hand',$('stickSide').value==='right');
 c.dataset.size=$('stickSize').value;
 const manual=$('aimMode').value==='manual';
 [moveThreshold,aimThreshold]=({light:[.05,.10],wide:[.20,.30]})[$('stickZone').value]??[.09,.18];
 write($('aimLabel'),manual?'瞄准':'瞄准开火');
 $('aimJoy').setAttribute('aria-label',manual?'瞄准摇杆':'瞄准并射击摇杆');
 if($('motion').value==='quiet')effects=[];
 clearInput();
}
const defaults=Object.fromEntries(settingIds.map(id=>[id,$(id).value]));
let playerCount,seats,mapKey,swapped,savedAllocation;
const play=modeSettings({size:()=>playerCount,roster,apply:applyConfig,resize:setCount,error:msg=>toast(msg,true)});
function loadSettings(){
 const saved=library.data.settings;
 savedAllocation=validAllocation(saved.allocation,library.data.algorithms)?saved.allocation:null;
 resetAssignment();
 const stored=Array.isArray(saved.seats)?saved.seats:[];
 playerCount=validSavedCount(saved)?saved.playerCount:2;play.load(saved.modeBook);
 spawnOffset=Number.isInteger(saved.spawnOffset)&&saved.spawnOffset>=0?saved.spawnOffset%playerCount:0;
 seats=Array.from({length:Math.max(playerCount,stored.length)},(_,i)=>typeof stored[i]==='string'?stored[i]:defaultSeat(i));
 seatPage=0;
 mapKey=typeof saved.mapKey==='string'?saved.mapKey:'classic';
 swapped=null;
 for(const id of settingIds){
  const input=$(id),value=String(saved[id]??defaults[id]);
  const valid=id==='seed'?Number.isFinite(Number(value)):[...input.options].some(o=>o.value===value);
  input.value=valid?value:defaults[id];
 }
 applyControls();
}
const canvas=$('arena'),hud=new MatchHud();
const reducedMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
const resets=[];
let camera=null,follow=-1;
const lens=cameraControls(canvas,$('liveZoom'),redraw,directorOptions);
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
function openHelp(id){
 challenges?.suspend();pauseHuman();
 $(id).showModal();
}
$('showGuide').onclick=()=>openHelp('guide');
$('showPrefs').onclick=$('rulePrefs').onclick=()=>openHelp('controlPrefs');
$('closeGuide').onclick=()=>$('guide').close();
$('closePrefs').onclick=()=>$('controlPrefs').close();
$('closeDirector').onclick=$('doneDirector').onclick=()=>$('directorPrefs').close();
$('resetDirector').onclick=()=>{
 for(const key of Object.keys(directorPreferences))$(key).value=defaults[key];
 persistSettings();
};
$('liveDirector').onclick=$('prefsDirector').onclick=()=>{
 const resume=running&&!paused&&humanId<0;
 if(resume)setPaused(true);
 openDirectorPrefs(()=>{lens.reset();redraw();if(resume)setPaused(false);});
};
function jumpTo(id){
 $(id).focus({preventScroll:true});
 $(id).scrollIntoView?.({block:'start'});
}
$('jumpSetup').onclick=()=>jumpTo('setup');
$('jumpStage').onclick=()=>jumpTo('stage');
window.addEventListener('resize',redraw);
if(typeof ResizeObserver!=='undefined')new ResizeObserver(redraw).observe(canvas);

let recorder,arena,controllers=[],gate=null,series=null,matchRecorded=false,savedMatches=0,activeSeats=[],humanId=-1,running=false,paused=false,acc=0,last=performance.now(),roundDelay=0,effects=[],currentView='arenaView';
const input={keys:new Set(),move:[0,0],aim:null,mouse:null,mouseFire:false,joyFire:false,buttonFire:false};
let algId=null,mapId=null,editingMap=blankMap(),mapTool='wall',edits=new MapEdits(),drag=null;
function info(key){
 if(key==='human')return {name:'玩家',kind:'human'};
 if(customKey(key)){
  const seat=resolveVersion(key,library.data.algorithms);
  if(!seat)throw new Error('找不到指定的算法版本，请重新选择席位。');
  return seat;
 }
 if(Object.hasOwn(botInfo,key))return {...botInfo[key],kind:key};return {...botInfo.bank,kind:'bank'};
}
function mapInfo(key){
 if(key.startsWith('custom:')){const row=library.data.maps.find(m=>m.id===key.slice(7));if(row)return {...row,map:row.map};}
 const p=PRESETS.find(x=>x.id===key)||PRESETS[0];return {name:p.name,map:p,description:p.description};
}
function persistSettings(){
 attempt(()=>library.settings({modeBook:play.remember(),playerCount,seats,mapKey,...(spawnOffset?{spawnOffset}:{}),...(savedAllocation?{allocation:savedAllocation}:{}),seed:$('seed').value,wins:$('wins').value,speed:$('speed').value,cameraMode:$('cameraMode').value,...Object.fromEntries(preferences.map(k=>[k,$(k).value])),roundTime:$('roundTime').value,batch:$('batch').value}),e=>toast(e.message,true));
}
const available=k=>k==='human'||Object.hasOwn(botInfo,k)||!!resolveVersion(k,library.data.algorithms);
const lineupPick=$('lineupPick');
const roundTimeText=seconds=>seconds===0?'不限时':seconds+' 秒';
function lineupDetails(){
 const item=library.data.lineups?.find(x=>x.name===lineupPick.value);
 const missing=item&&(!item.seats.every(available)||!$('mapSelect').options.length||
  !Array.from($('mapSelect').options).some(o=>o.value===item.mapKey));
 $('loadLineup').disabled=!item||!!missing;
 $('deleteLineup').disabled=!item;
 write($('lineupHint'),!item?'记录席位、地图、种子和规则。固定的版本会随方案保留。':missing?
  '缺少方案引用的算法、版本或地图，无法加载。可重新配置后同名保存。':
  (item.competition?modeSummary(item.competition)+' · ':'')+item.seats.length+' 席 · '+mapInfo(item.mapKey).name+' · 先胜 '+item.wins+' 局 · '+roundTimeText(item.roundTime)+' · 种子 '+item.seed);
}
function refreshLineups(selected=lineupPick.value){
 const rows=library.data.lineups??[];
 lineupPick.replaceChildren(option('','选择已存方案'),...rows.map(r=>option(r.name,r.name)));
 lineupPick.value=rows.some(x=>x.name===selected)?selected:'';
 write($('lineupCount'),rows.length?String(rows.length):'');
 lineupDetails();
}
lineupPick.onchange=()=>{$('lineupName').value=lineupPick.value;lineupDetails();};
$('saveLineup').onclick=()=>attempt(()=>{
 const name=$('lineupName').value.trim();
 if(!name)throw new Error('请先给方案命名。');
 const rows=library.data.lineups??[];
 if(rows.some(r=>r.name===name)&&!confirm('更新同名对局方案「'+name+'」？'))return;
 const row={name,...(play.config?{competition:play.config}:{}),seats:seats.slice(0,playerCount),mapKey,seed:getSeed(),spawnOffset,
  wins:Number($('wins').value),roundTime:Number($('roundTime').value),batch:$('batch').disabled?1:Number($('batch').value)};
 library.saveLineups([row,...rows.filter(r=>r.name!==name)]);
 refreshLineups(name);toast('已保存方案「'+name+'」');
});
$('loadLineup').onclick=()=>attempt(()=>{
 const item=library.data.lineups?.find(x=>x.name===lineupPick.value);
 if(!item||$('loadLineup').disabled)return;
 play.restore(item.competition);playerCount=item.seats.length;seats=item.seats.slice();mapKey=item.mapKey;spawnOffset=item.spawnOffset;
 for(const k of ['seed','wins','roundTime','batch'])$(k).value=String(item[k]);
 seatPage=0;swapped=null;resetAssignment();applyConfig();
 toast('已加载「'+item.name+'」'+(running?'，下次开局生效':''));
});
$('deleteLineup').onclick=()=>attempt(()=>{
 const name=lineupPick.value;
 if(!name||!confirm('删除对局方案「'+name+'」？算法和地图会保留。'))return;
 library.saveLineups(library.data.lineups.filter(s=>s.name!==name));
 $('lineupName').value='';refreshLineups('');
});
function validateSettings(){
 while(seats.length<playerCount)seats.push(defaultSeat(seats.length));
 seats=seats.map(key=>available(key)?key:'bank');
 let seen=false;seats=seats.map(k=>{if(k==='human'){if(seen)return 'bank';seen=true;}return k;});
 if(!PRESETS.some(p=>p.id===mapKey)&&!library.data.maps.some(m=>mapKey==='custom:'+m.id))mapKey='classic';
}
function rulesBrief(){
 write($('rulesBrief'),(play.active==='survival'?'单次挑战':'先胜 '+$('wins').value+' 局')+' · '+roundTimeText(Number($('roundTime').value))+($('batch').disabled?'':' · '+$('batch').value+' 场'));
}
function selected(button,active){
 button.classList.toggle('selected',active);
 button.setAttribute('aria-pressed',String(active));
}
function updateSpeedAvailability(){const human=running?humanId>=0:seats.slice(0,playerCount).includes('human');for(const o of $('speed').options)if(['8','16','max'].includes(o.value))o.disabled=human;if(human&&['8','16','max'].includes($('speed').value))$('speed').value='1';}
function refreshConfig(){
 validateSettings();play.refresh();
 $('resetOffset').hidden=spawnOffset===0;
 write($('resetOffset'),'01 号从出生点 '+(spawnOffset+1)+' 开始 · 重置');
 $('playerCount').value=String(playerCount);
 $('countTabs').querySelectorAll('button').forEach(b=>selected(b,Number(b.dataset.count)===playerCount));
 $('mapSelect').replaceChildren(...PRESETS.map(p=>option(p.id,p.name+' · '+p.width+'×'+p.height)),...library.data.maps.map(p=>option('custom:'+p.id,p.name+' · 自定义')));
 $('mapSelect').value=mapKey;
 lineupDetails();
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
 $('openEval').hidden=hasHuman||playerCount<2;
 $('batch').disabled=hasHuman;$('batchField').hidden=hasHuman;rulesBrief();updateSpeedAvailability();
}
function renderSeats(){
 const used=new Set(seats.slice(0,playerCount).map(customKey));
 $('seatControls').replaceChildren();
 for(let i=seatPage*pageSize;i<Math.min(playerCount,(seatPage+1)*pageSize);i++){
  const row=element('div','seat-row'),label=element('span','seat-number',String(i+1).padStart(2,'0'));label.style.color=seatColor(play.active==='survival'?0:play.config?.teams?.[i]??i);
  const control=seatControl({index:i,value:seats[i],algorithms:library.data.algorithms,used,onOpen:pauseHuman,choose:key=>{
   if(key==='human')swapped={index:i,bot:seats[i]};
   seats[i]=key;
   if(key==='human')seats=seats.map((k,j)=>j!==i&&k==='human'?'bank':k);
   applyConfig();
   $('seatControls').children[i%pageSize]?.children[1]?.focus({preventScroll:true});
  }});
  row.append(label,control);play.seat(row,i);$('seatControls').append(row);
 }
}
$('seatPage').onchange=()=>{seatPage=Number($('seatPage').value);renderSeats();$('seatControls').scrollTop=0;};
function applyConfig(){refreshConfig();persistSettings();previewIdle();}
// Draft quantities stay local until Apply. A plan never runs on its own at match start.
let assignmentRows=[],assignmentSignature='',aiCount=0,undoAssignment=null;
function resetAssignment(){
 assignmentRows=[];assignmentSignature='';undoAssignment=null;
 $('allocationSearch').value='';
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
   if(customKey(key))workers+=counts.get(key);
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
 const history=library.data.algorithms.some(a=>a.versions?.length);
 $('allocationSearch').hidden=!history;
 if(!history)$('allocationSearch').value='';
 const options=[
  ...Object.entries(BOT_NAMES).map(([key,name])=>({key,name})),
  ...library.data.algorithms.map(a=>({key:'custom:'+a.id,name:a.name+(history?' · 当前 v'+(a.revision??1):''),favorite:a.favorite})),
  ...library.data.algorithms.flatMap(a=>history?versionsOf(a).map(v=>({
   key:pinVersion(a.id,v.revision),name:a.name+' · 固定 v'+v.revision,pin:v.revision,favorite:a.favorite
  })):[])
 ];
 const signature=JSON.stringify(options);
 if(signature!==assignmentSignature){
  const previous=assignmentRows.length?readPlan():savedAllocation;
  const choices=new Map(previous?.entries.map(e=>[e.key,e.count]));
  assignmentSignature=signature;
  $('chooseCustom').hidden=!library.data.algorithms.length;
  $('chooseFavorites').hidden=!options.some(a=>a.favorite);
  $('allocationList').replaceChildren();
  assignmentRows=options.map(({key,name,favorite,pin})=>{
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
   return {row,key,name,favorite,box,input,pin};
  });
 }
 filterAssignment();
 previewAssignment();
}
function filterAssignment(){
 const {revision,matches}=searchTerms($('allocationSearch').value);
 const filtered=!!$('allocationSearch').value.trim();
 write($('chooseAll'),$('allocationSearch').hidden?'全选':filtered?'全选匹配':'全选当前');
 for(const item of assignmentRows)item.row.hidden=!matches(item.name)||!!revision&&item.pin!==revision;
}
$('allocationSearch').oninput=filterAssignment;
$('allocation').ontoggle=refreshAssignment;
$('allocationOrder').onchange=previewAssignment;
function chooseAlgorithms(matches){
 const filtered=!!$('allocationSearch').value.trim();
 for(const row of assignmentRows){
  if(matches){
   // In a filtered list use one fixed seat per revision, never double up
   // on the current revision via its floating alias.
   const eligible=filtered?!row.key.startsWith('custom:'):!row.pin;
   row.box.checked=!row.row.hidden&&eligible&&matches(row);
  }
  if(!row.box.checked||!matches)row.input.value='';
 }
 previewAssignment();
}
$('chooseAll').onclick=()=>chooseAlgorithms(()=>true);
$('chooseCustom').onclick=()=>chooseAlgorithms(row=>!!customKey(row.key));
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
let challenges;
function view(id){
 drag=null;currentView=id;document.querySelectorAll('.view').forEach(x=>x.hidden=x.id!==id);
 document.querySelectorAll('[data-view]').forEach(b=>{const active=b.dataset.view===id;b.classList.toggle('selected',active);b.setAttribute('aria-current',active?'page':'false');});
 if(id==='arenaView'){refresh();redraw();}else{if(focused)focusMode(false);pauseHuman();}
 if(id==='challengeView')challenges??=challengeView({library,info,roster:()=>seats.slice(0,playerCount)});
 challenges?.show(id==='challengeView');
 if(id==='algorithmsView')renderAlgorithms();if(id==='mapsView'){$('rosterPreview').hidden=true;renderMaps();drawEditor();}if(id==='historyView')renderHistory();
 window.scrollTo?.(0,0);
}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>view(b.dataset.view));
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>view(b.dataset.go));
function setCount(n){
 const input=$('playerCount');
 if(!Number.isSafeInteger(n)||n<(play.active==='survival'?1:2)||n>0xffffffff){
  input.value=String(playerCount);toast('请填写至少为 '+$('playerCount').min+' 且浏览器能表示的整数人数',true);return;
 }
 if(n>256&&n>playerCount&&!confirm('将创建 '+n+' 个席位，可能使浏览器变慢或耗尽内存。继续吗？')){
  input.value=String(playerCount);return;
 }
 if(n===playerCount){input.value=String(playerCount);return;}
 playerCount=n;spawnOffset=0;seatPage=0;applyConfig();
}
$('countTabs').querySelectorAll('button').forEach(b=>b.onclick=()=>setCount(Number(b.dataset.count)));
$('shuffleRelay').onclick=()=>{
 const teams=new Map();
 play.config.teams.forEach((team,i)=>{
  if(!teams.has(team))teams.set(team,[]);
  teams.get(team).push(i);
 });
 for(const ids of teams.values())for(let j=ids.length-1;j>0;j--){
  const x=ids[j],y=ids[Math.floor(Math.random()*(j+1))];
  [seats[x],seats[y]]=[seats[y],seats[x]];
 }
 swapped=null;applyConfig();
};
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
$('resetOffset').onclick=()=>{spawnOffset=0;applyConfig();};
$('mapSelect').onchange=()=>setMap($('mapSelect').value);
$('resetControls').onclick=()=>{
 for(const key of preferences)$(key).value=defaults[key];
 applyControls();persistSettings();lens.reset();redraw();
};
for(const id of settingIds)$(id).onchange=()=>{
 if(preferences.includes(id)){applyControls();persistSettings();redraw();return;}
 if(id==='speed')updateSpeedAvailability();
 if(id==='roundTime')play.refresh();
 persistSettings();
 if(id==='cameraMode'){
  follow=-1;lens.reset();updateScore();redraw();return;
 }
 if(id==='speed'){
  lens.reset();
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
 const warning=$('modeWarning');warning.hidden=true;
 try{arena=new Arena({competition:play.config,playerCount,spawnOffset,seed:getSeed(),map:selectedMap(),rules:rules()});}
 catch(e){
  warning.hidden=false;warning.textContent=e.message;
  $('start').disabled=true;
  if(arena)return;
  arena=new Arena({playerCount:Math.max(2,playerCount),seed:getSeed(),map:selectedMap(),rules:rules()});
 }
 const base=mapInfo(mapKey).map;
 $('arenaSize').hidden=playerCount<=base.spawns.length;
 write($('arenaSize'),'自动补足 '+Math.max(0,playerCount-base.spawns.length)+' 个出生点 · 首局 '+arena.map.width+' × '+arena.map.height);
 activeSeats=roster();
 humanId=activeSeats.findIndex(s=>s.kind==='human');
 document.body.classList.toggle('spectator',humanId<0);
 outcome='';lastControllers=[];effects=[];follow=-1;camera=null;hud.reset();
 refresh();$('start').disabled=!warning.hidden;redraw();
}
function addToRoster(key){let i=seats.slice(0,playerCount).findIndex(k=>k!=='human'&&!customKey(k));if(i<0)i=seats.slice(0,playerCount).findIndex(k=>k!=='human');if(i<0)i=playerCount-1;seats[i]=key;seatPage=Math.floor(i/pageSize);applyConfig();view('arenaView');toast('已加入席位 '+(i+1)+'，新对局生效');}
function setMap(key){
 if(mapKey!==key)spawnOffset=0;
 mapKey=key;applyConfig();
 if(currentView!=='arenaView'){view('arenaView');toast('已选择地图，新对局生效');}
}
function evaluateRoster(lineup){
 if(running)return toast('请在当前比赛结束后启动标准评测');
 const name=mapInfo(mapKey).name;
 showEvaluation({seats:lineup,map:{name,key:mapKey,map:selectedMap()},seed:getSeed(),seconds:rules().roundTime||RULES.roundTime,
  viewBatch,saveGame:match=>library.recordMatch(match),
  retainedClips:id=>library.data.history.filter(h=>h.evaluationId===id&&h.replay).length,
  onClose:()=>{if(currentView==='algorithmsView')renderAlgorithms();},
  save:r=>{library.saveEvaluation(r);renderEvaluationHistory();}});
}
$('openEval').onclick=()=>evaluateRoster([...new Map(roster().filter(s=>s.kind!=='human').map(s=>[identity(s),s])).values()]);
function renderEvaluationHistory(){
 const list=$('evalHistoryList'),reports=library.data.evaluations||[],counts=new Map();
 for(const h of library.data.history)if(h.evaluationId)counts.set(h.evaluationId,(counts.get(h.evaluationId)||0)+1);
 $('evalHistory').hidden=!reports.length;list.replaceChildren();
 for(const r of reports){
  const label=new Date(r.date).toLocaleString('zh-CN')+' · '+(r.type==='duel'?'单挑':'混战')+' · '+r.players.length+' 方 · '+(r.total-r.excluded)+' 局'+(r.planned?' · 提前停止':'');
  const row=element('div','mini-row'),count=counts.get(r.id);
  row.append(button(label,()=>showEvaluation({report:r,viewBatch:count?viewBatch:null}),'link'));
  if(count)row.append(button('查看 '+count+' 局',()=>viewBatch(r.id)));
  list.append(row);
 }
}
function openVersions(entry){
 showVersions(entry,revision=>{
  if(algId===entry.id&&botDirty&&!confirm('切换版本会替换编辑中的内容，继续吗？'))return false;
  const row=library.activate(entry.id,revision);
  if(algId===entry.id)editAlgorithm(row);
  renderAlgorithms();refreshConfig();previewIdle();toast('已切换至 v'+revision+'，下次开局生效');
  return true;
 },evaluateRoster);
}
const refreshRanking=createLeaderboard(()=>library.data.history,(player,filters)=>{
 archive.reset(null,{...player,...filters});$('evalHistory').open=false;view('historyView');
});
// Safari can move focus to the document when a menu button is pressed.
document.addEventListener('pointerdown',e=>{
 for(const menu of document.querySelectorAll('.extra-actions[open]')){
  if(!menu.contains(e.target))menu.open=false;
 }
});
function renderAlgorithms(){
 refreshRanking();
 const ratings=historyRatings(library.data.history);
 const query=$('algorithmSearch').value.trim().toLowerCase(),filter=$('algorithmFilter').value,sort=$('algorithmSort').value;
 const rows=[...Object.entries(botInfo).map(([key,value])=>({...value,key,custom:false,...library.builtinStats(key)})),...library.data.algorithms.map(a=>({...a,key:'custom:'+a.id,custom:true}))].filter(a=>(filter!=='favorite'||a.favorite)&&(filter!=='custom'||a.custom)&&[a.name,a.author,a.tags,a.description].join(' ').toLowerCase().includes(query));
 for(const a of rows)a.rating=ratings.get(identity(a));
 rows.sort((a,b)=>sort==='index'?(b.rating?.index??-1)-(a.rating?.index??-1):sort==='winrate'?(b.games?b.wins/b.games:0)-(a.games?a.wins/a.games:0):sort==='games'?b.games-a.games:sort==='name'?a.name.localeCompare(b.name):Number(b.updated||0)-Number(a.updated||0));
 const list=$('algorithmList');list.replaceChildren();if(!rows.length)list.append(element('div','library-empty','没有找到算法。复制开发规范，邀请 AI 创建一个新策略。'));
 for(const a of rows){
  const card=element('article','library-card'),top=element('div','card-top');top.append(element('h3','',a.custom?a.name+' · v'+(a.revision??1):a.name));
  card.dataset.kind=a.custom?'custom':a.key;
  if(a.custom){const fav=button(a.favorite?'★':'☆',()=>attempt(()=>{library.favorite('algorithms',a.id);renderAlgorithms();refreshConfig();}),a.favorite?'favorite':'');fav.setAttribute('aria-label','收藏算法 '+a.name);fav.setAttribute('aria-pressed',String(a.favorite));top.append(fav);}
  else top.append(element('span','tag','内置'));
  const stats=element('div','card-stats');stats.append(element('span','',a.games+' 次完赛'),element('span','',a.games?Math.round(a.wins/a.games*100)+'% 整场胜率':'暂无整场胜率'));
  const score=a.rating;
  const badge=element('strong','index-badge','综合指数 '+indexText(score?.index)+(score?' · '+sampleLabel(score):''));
  stats.title='完赛次数与整场胜率仅统计经典歼灭，综合指数覆盖全部玩法。';
  badge.title=score?'全部玩法 · 日常与标准评测 · '+score.samples+' 个去重有效小局 · '+score.maps+' 张地图。详见战绩趋势。':'暂无有效战报';
  stats.append(badge);
  const tags=element('p','',[(a.custom?a.author||'自主算法':'参考算法'),a.tags].filter(Boolean).join(' · '));
  const actions=element('div','card-actions');
  if(a.custom){
   actions.append(button('编辑',()=>openBot(a)));
   const extra=element('details','extra-actions');
   const trigger=element('summary','','更多操作'),menu=element('div');
   trigger.title='复制或删除';trigger.setAttribute('aria-label',a.name+' 更多操作');
   extra.append(trigger,menu);
   extra.addEventListener('keydown',e=>{
    if(e.key==='Escape'){extra.open=false;trigger.focus();e.stopPropagation();}
   });
   extra.addEventListener('focusout',e=>{if(e.relatedTarget&&!extra.contains(e.relatedTarget))extra.open=false;});
   menu.append(button('复制',()=>openBot({...a,id:null,name:a.name.slice(0,57)+' 副本'})),button('删除',()=>{if(confirm('删除算法「'+a.name+'」？历史比赛记录保留。'))attempt(()=>{library.remove('algorithms',a.id);if(algId===a.id)editAlgorithm();refreshCounts();renderAlgorithms();applyConfig();});}));
   menu.onclick=()=>{extra.open=false;};
   top.append(extra);
  }
  if(a.custom)actions.append(button('版本历史',()=>openVersions(a)));
  actions.append(button('战绩趋势',()=>{
   const history=library.data.history;
   showInsights(a,history,()=>{if(history!==library.data.history)renderAlgorithms();});
  }));
  actions.append(button('加入阵容',()=>addToRoster(a.key),'primary'));card.append(top,tags,element('p','description',a.description||'尚未添加策略说明'),stats,actions);list.append(card);
 }
}
let botDirty=false,mapDirty=false;
window.addEventListener('beforeunload',e=>{
 if(!botDirty&&!mapDirty)return;
 e.preventDefault();e.returnValue=true;
});
window.addEventListener('storage',e=>{
 if(e.key!==null&&e.key!==STORAGE_KEY)return;
 try{library.assertCurrent();$('storageNotice').hidden=true;}
 catch(e){write($('storageNotice'),e.message);$('storageNotice').hidden=false;}
});
$('botEditor').addEventListener('input',e=>{if(e?.target?.closest?.('#sourceTools'))return;botDirty=true;notice('algorithmNotice','');});
$('mapEditor').addEventListener('input',e=>{if(e?.target&&e.target.tagName!=='INPUT')return;mapDirty=true;notice('mapNotice','');});
const refreshSource=codeTools((text,error)=>notice('algorithmNotice',text,error));
let wideEditor=false;
function expandEditor(value){
 wideEditor=value;
 $('algorithmsView').classList.toggle('code-wide',value);
 $('expandCode').setAttribute('aria-pressed',String(value));
 write($('expandCode'),value?'返回算法库':'宽屏编辑');
 if(value)$('source').focus();
}
$('expandCode').onclick=()=>expandEditor(!wideEditor);
// Collapsing an editor keeps its DOM, undo history and unsaved-input guard.
function displayEditor(bot,open){
 const editor=$(bot?'botEditor':'mapEditor'),workspace=$(bot?'algorithmsView':'mapsView');
 const resume=$(bot?'resumeBot':'resumeMap');
 if(bot&&wideEditor&&!open)expandEditor(false);
 editor.hidden=!open;
 workspace.classList.toggle('editing',open);
 resume.hidden=open||!(bot?botDirty||algId:mapDirty||mapId);
 if(open){
  if(!bot)drawEditor();
  editor.scrollIntoView?.({block:'start'});
  $(bot?'algorithmName':'mapName').focus({preventScroll:true});
 }else{
  const target=resume.hidden?$(bot?'newAlgorithm':'newMap'):resume;
  target.focus();
 }
}
$('hideBot').onclick=()=>displayEditor(true,false);
$('hideMap').onclick=()=>displayEditor(false,false);
$('resumeBot').onclick=()=>displayEditor(true,true);
$('resumeMap').onclick=()=>displayEditor(false,true);
function openBot(a){
 if(botDirty&&!confirm('放弃尚未保存的算法修改？'))return;
 editAlgorithm(a);botDirty=!!a&&!a.id;displayEditor(true,true);
}
function editAlgorithm(a=null){if(!a)$('resumeBot').hidden=true;botDirty=false;algId=a?.id||null;$('algorithmEditorTitle').textContent=algId?'编辑算法':'新建算法';$('algorithmName').value=a?.name||'';$('algorithmAuthor').value=a?.author||'';$('algorithmTags').value=a?.tags||'';$('algorithmDescription').value=a?.description||'';$('source').value=a?.source||'';$('saveCopy').hidden=!algId;refreshSource();notice('algorithmNotice','');}
$('newAlgorithm').onclick=()=>openBot();
['algorithmSearch','algorithmFilter','algorithmSort'].forEach(id=>$(id).addEventListener(id==='algorithmSearch'?'input':'change',renderAlgorithms));
for(const [id,body,label] of [['copyPrompt',AI_PROMPT,'AI 开发规范'],['copyProPrompt',PRO_PROMPT,'扩展版 AI 开发规范']]){
 const pro=id==='copyProPrompt',file=pro?'ricochet-pro.txt':'ricochet.txt';
 $(pro?'proPromptText':'promptText').textContent=body;
 $(id).onclick=()=>copyText(body,label,file,()=>toast(label+'已复制'));
 $(pro?'downloadProPrompt':'downloadPrompt').onclick=()=>download(file,body,'text/plain;charset=utf-8');
}
$('loadFile').onclick=()=>$('file').click();
const unwrapCode=extractSource;
$('file').onchange=async()=>{const file=$('file').files[0];if(!file)return;try{const code=unwrapCode(await readFile(file,262144));if(botDirty&&$('source').value&&!confirm('用文件替换当前未保存的代码？'))return;$('source').value=code;refreshSource();botDirty=true;if(!$('algorithmName').value)$('algorithmName').value=file.name.replace(/\.m?js$/i,'');notice('algorithmNotice','代码已导入，保存后可参赛。');}catch(e){notice('algorithmNotice',e.message,true);}finally{$('file').value='';}};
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
  const source=checkSource($('source').value);
  const a=await testSource(source,new Arena({playerCount:2,seed:1}));
  const z=await testSource(source,new Arena({playerCount:size,map:PRESETS[3],seed:1}));
  if(draft===$('source').value)notice('algorithmNotice','试运行通过：'+(a.decisions+z.decisions)+' 次连续决策，最长往返 '+Math.max(a.maxMs,z.maxMs)+'ms。'+size+' 方动作：'+JSON.stringify(z.action));
 }catch(e){if(draft===$('source').value)notice('algorithmNotice','试运行失败：'+e.message,true);}finally{b.disabled=false;}
};
$('saveAlgorithm').onclick=()=>saveBot(false);
$('saveCopy').onclick=()=>saveBot(true);
function saveBot(copy){return attempt(()=>{
 const source=checkSource($('source').value);
 const row=library.saveAlgorithm({id:copy?undefined:algId||undefined,name:copy?$('algorithmName').value.slice(0,56)+' 副本':$('algorithmName').value,author:$('algorithmAuthor').value,tags:$('algorithmTags').value,description:$('algorithmDescription').value,source});
 editAlgorithm(row);notice('algorithmNotice','已保存 v'+(row.revision??1)+'，可在版本历史中对比。');refreshCounts();renderAlgorithms();refreshConfig();previewIdle();
},e=>notice('algorithmNotice',e.message,true));}
function openMap(record){
 if(mapDirty&&!confirm('放弃尚未保存的地图修改？'))return;
 editMap(record);mapDirty=!!record&&!record.id;displayEditor(false,true);
}
function editMap(record=null){
 mapDirty=false;if(!record)$('resumeMap').hidden=true;
 mapId=record?.id||null;editingMap=structuredClone(record?.map||blankMap());edits=new MapEdits();drag=null;$('rosterPreview').hidden=true;$('mapEditorTitle').textContent=mapId?'编辑地图':'创作地图';$('mapName').value=editingMap.name;$('mapWidth').value=editingMap.width;$('mapHeight').value=editingMap.height;notice('mapNotice','');drawEditor();
}
function renderMaps(){
 const query=$('mapSearch').value.toLowerCase().trim(),filter=$('mapFilter').value;
 const rows=[...PRESETS.map(p=>({...p,map:p.id==='classic'?createMap(getSeed()):p,key:p.id,custom:false})),...library.data.maps.map(p=>({...p,key:'custom:'+p.id,custom:true}))].filter(p=>(filter!=='favorite'||p.favorite)&&(filter!=='custom'||p.custom)&&[p.name,p.description].join(' ').toLowerCase().includes(query));
 const list=$('mapList');list.replaceChildren();if(!rows.length)list.append(element('div','library-empty','没有找到地图。'));
 for(const m of rows){
  const card=element('article','library-card'),top=element('div','card-top'),thumb=element('canvas','map-thumb');top.append(element('h3','',m.name));
  card.classList.toggle('current-map',mapKey===m.key);
  thumb.setAttribute('aria-label',m.name+' · 地图预览');
  if(m.custom){
   const fav=button(m.favorite?'★':'☆',()=>attempt(()=>{library.favorite('maps',m.id);renderMaps();}),m.favorite?'favorite':'');
   fav.setAttribute('aria-label','收藏地图 '+m.name);fav.setAttribute('aria-pressed',String(m.favorite));top.append(fav);
  }else top.append(element('span','tag','内置'));
  previewMap(thumb,m.map);const actions=element('div','card-actions');
  actions.append(button(m.custom?'编辑':'改编',()=>openMap(m.custom?m:{map:{...m.map,name:m.name+' 改编'}})));
  if(m.custom)actions.append(button('复制',()=>openMap({map:{...m.map,name:m.map.name.slice(0,55)+' 副本'}})),button('删除',()=>{if(confirm('删除地图「'+m.name+'」？'))attempt(()=>{library.remove('maps',m.id);if(mapId===m.id)editMap();refreshCounts();renderMaps();applyConfig();});}));
  actions.append(button(mapKey===m.key?'当前地图':'使用',()=>setMap(m.key),'primary'));card.append(top,thumb,element('p','',m.map.width+'×'+m.map.height+' · '+m.map.walls.length+' 障碍 · '+m.map.spawns.length+' 出生点'),element('p','',m.description||'自定义地图'),actions);list.append(card);
 }
}
$('newMap').onclick=()=>openMap();
$('mapSearch').oninput=renderMaps;$('mapFilter').onchange=renderMaps;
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
 const c=$('mapEditorCanvas'),m=editingMap;
 if(c.width!==m.width||c.height!==m.height){c.width=m.width;c.height=m.height;}
 c.style.aspectRatio=m.width+'/'+m.height;
 const ctx=c.getContext('2d');
 const proposal=drag?previewWalls(m,drag,$('symmetry').value):null;
 drawMap(ctx,drag?.index>=0?proposal.map:m,{spawns:true,preview:true,grid:$('mapGrid').value!=='off'});
 let status=m.walls.length+' / 60 个障碍 · '+m.spawns.length+' 个出生点';
 if(proposal){
  let error='';
  try{validateMap(proposal.map);}catch(e){error=e.message;}
  const first=proposal.added[0];
  status=error||(first?first.w.toFixed(0)+' × '+first.h.toFixed(0)+' · ('+first.x.toFixed(0)+', '+first.y.toFixed(0)+')':'已存在相同障碍');
  ctx.fillStyle=error?'#ffad9d44':'#93e0c544';ctx.strokeStyle=error?'#ffad9d':'#93e0c5';ctx.lineWidth=3;
  for(const w of proposal.added){ctx.fillRect(w.x,w.y,w.w,w.h);ctx.strokeRect(w.x,w.y,w.w,w.h);}
 }
 write($('mapStatus'),status);
 $('undoMap').disabled=!edits.past.length;$('redoMap').disabled=!edits.future.length;
 $('clearWalls').disabled=!m.walls.length;
}
function worldPoint(e,snap=true){
 const r=$('mapEditorCanvas').getBoundingClientRect(),step=Number($('mapGrid').value)||1;
 const unit=(x,size)=>Math.max(0,Math.min(size,snap?Math.round(x*size/step)*step:x*size));
 return {x:unit((e.clientX-r.left)/r.width,editingMap.width),y:unit((e.clientY-r.top)/r.height,editingMap.height)};
}
function changeMap(next){
 const value=edits.change(editingMap,{...next,name:$('mapName').value||'新地图'});
 if(value===editingMap){drawEditor();return;}
 mapDirty=true;editingMap=value;$('rosterPreview').hidden=true;
 drawEditor();notice('mapNotice','地图数据有效，保存后进入地图库。');
}
function mapError(e){notice('mapNotice',e.message,true);drawEditor();}
$('mapGrid').onchange=drawEditor;
$('mapTools').querySelectorAll('button').forEach(b=>b.onclick=()=>{
 drag=null;mapTool=b.dataset.tool;
 $('mapTools').querySelectorAll('button').forEach(x=>selected(x,x===b));
 $('spawnControls').hidden=mapTool!=='spawn';$('symmetry').disabled=mapTool!=='wall';
 $('mapHelp').textContent={wall:'拖动绘制障碍，点击添加 40×40 方块。红色预览表示位置无效。',erase:'点击删除最上方障碍。',spawn:'选择编号后点按放置，或选「新增出生点」连续添加。',move:'拖动一个障碍调整位置，松手后生效。'}[mapTool];
 drawEditor();
});
const mapCanvas=$('mapEditorCanvas');
mapCanvas.addEventListener('pointerdown',e=>{
 if(drag||e.button>0)return;
 const p=worldPoint(e),index=wallAt(editingMap,worldPoint(e,false));
 if(mapTool==='wall'||mapTool==='move'){
  if(mapTool==='move'&&index<0)return;
  drag={id:e.pointerId,start:p,end:p,index:mapTool==='move'?index:-1};
  mapCanvas.setPointerCapture(e.pointerId);drawEditor();
 }else if(mapTool==='erase'){
  if(index>=0)attempt(()=>changeMap({...editingMap,walls:editingMap.walls.filter((_,i)=>i!==index)}),mapError);
 }else attempt(()=>{
  const spawns=editingMap.spawns.slice(),v=$('spawnIndex').value;
  spawns[v==='add'?spawns.length:Number(v)]=p;changeMap({...editingMap,spawns});
 },mapError);
});
let editorScheduled=false;
mapCanvas.addEventListener('pointermove',e=>{
 if(drag?.id!==e.pointerId)return;
 drag.end=worldPoint(e);
 if(!editorScheduled){editorScheduled=true;requestAnimationFrame(()=>{editorScheduled=false;if(drag)drawEditor();});}
});
mapCanvas.addEventListener('pointerup',e=>{
 if(drag?.id!==e.pointerId)return;
 const proposal=previewWalls(editingMap,{...drag,end:worldPoint(e)},$('symmetry').value);
 drag=null;attempt(()=>changeMap(proposal.map),mapError);
});
for(const name of ['pointercancel','lostpointercapture'])mapCanvas.addEventListener(name,e=>{if(drag?.id===e.pointerId){drag=null;drawEditor();}});
$('resizeMap').onclick=()=>attempt(()=>changeMap(scaledMap(editingMap,Number($('mapWidth').value),Number($('mapHeight').value))),mapError);
function stepMap(redo){
 const m=edits.step(editingMap,redo);
 if(m===editingMap)return;
 drag=null;editingMap=m;mapDirty=true;$('rosterPreview').hidden=true;
 $('mapWidth').value=m.width;$('mapHeight').value=m.height;
 drawEditor();notice('mapNotice',redo?'已重做':'已撤销');
}
$('undoMap').onclick=()=>stepMap(false);$('redoMap').onclick=()=>stepMap(true);
for(const [id,axis] of [['flipX','x'],['flipY','y'],['rotateMap','xy']])$(id).onclick=()=>attempt(()=>changeMap(flipMap(editingMap,axis)),mapError);
$('previewRoster').onclick=()=>attempt(()=>{
 const map=fitArena(editingMap,playerCount,RULES.tankRadius);
 const spawns=Array.from({length:playerCount},(_,i)=>map.spawns[(i+spawnOffset)%playerCount]);
 const canvas=$('rosterPreview');canvas.hidden=false;
 canvas.width=900;canvas.height=Math.round(900*map.height/map.width);
 const ctx=canvas.getContext('2d');ctx.save();ctx.scale(canvas.width/map.width,canvas.height/map.height);
 drawMap(ctx,{...map,spawns},{preview:true,spawns:true,grid:false});ctx.restore();
 notice('mapNotice','首局预览 · '+playerCount+' 席 · '+map.width+' × '+map.height+' · 自动补足 '+Math.max(0,playerCount-editingMap.spawns.length)+' 个出生点');
},mapError);
$('clearWalls').onclick=()=>attempt(()=>changeMap({...editingMap,walls:[]}),mapError);
function connectivityMessage(map){const check=analyzeConnectivity(map);return check.connected?{text:'全部 '+map.spawns.length+' 个出生点通过连通检测。',error:false}:{text:'可能存在不连通区域：'+check.groups.map(g=>g.join('/')).join(' | ')+'。狭窄通道可能导致网格检测误判。',error:true};}
$('checkMap').onclick=()=>attempt(()=>{const r=connectivityMessage(editingMap);notice('mapNotice',r.text,r.error);},mapError);
$('saveMap').onclick=()=>attempt(()=>{const map=validateMap({...editingMap,name:$('mapName').value});const check=connectivityMessage(map);const row=library.saveMap({id:mapId||undefined,map});editMap(row);notice('mapNotice','地图已保存。'+check.text,check.error);refreshCounts();renderMaps();refreshConfig();previewIdle();},mapError);
$('exportMap').onclick=()=>attempt(()=>download(filename($('mapName').value)+'.json',JSON.stringify(validateMap({...editingMap,name:$('mapName').value}),null,2)),mapError);
$('importMap').onclick=()=>$('mapFile').click();$('mapFile').onchange=async()=>{try{const map=validateMap(JSON.parse(await readFile($('mapFile').files[0])));if(mapDirty&&!confirm('用文件替换未保存的地图？'))return;editMap({map});mapDirty=true;notice('mapNotice','地图已导入，请保存。');}catch(e){mapError(e);}finally{$('mapFile').value='';}};
function reuseConfig(h){

 const refs=h.seats.map(s=>s.revision&&s.key.startsWith('custom:')?pinVersion(s.key.slice(7),s.revision):s.key);
 if(!refs.every(available)){toast('原算法或参赛版本已不存在，无法完整复用。',true);return;}
 let key=h.mapKey||PRESETS.find(p=>p.name===h.map)?.id||library.data.maps.find(m=>m.name===h.map)?.id;
 if(key&&!PRESETS.some(p=>p.id===key)&&!library.data.maps.some(m=>'custom:'+m.id===key)){const found=library.data.maps.find(m=>m.id===key);key=found?'custom:'+found.id:null;}
 if(!key){toast('原地图已不存在，无法完整复用。',true);return;}
 play.restore(h.competition);playerCount=h.seats.length;spawnOffset=h.spawnOffset??0;seats=refs;seatPage=0;swapped=null;mapKey=key;
 if(h.seed!==null)$('seed').value=h.seed;
 if([...$('wins').options].some(o=>Number(o.value)===h.roundsToWin))$('wins').value=h.roundsToWin;
 if(h.roundsToWin&&[...$('roundTime').options].some(o=>Number(o.value)===h.roundTime))$('roundTime').value=h.roundTime;
 $('batch').value='1';applyConfig();view('arenaView');toast('已复用阵容及配置');
}
function watchReplay(match,options={}){
 showReplay(match,{...options,library,onClose:()=>{
  if(currentView==='historyView'&&archive.stale())renderHistory();
 }});
}
function playClips(matches,favorites=false){
 const playlist=playlistFor(matches,favorites);
 if(!playlist.length)return toast('当前筛选中没有可播放的片段。');
 if(!favorites&&playlist.every(e=>e.match===playlist[0].match))return watchReplay(playlist[0].match,{reel:true});
 watchReplay(playlist[0].match,{reel:true,playlist});
}
const archive=createArchive({getHistory:()=>library.data.history,openReport,reuse:reuseConfig,play:watchReplay,playClips});
function renderHistory(){renderEvaluationHistory();archive.render();}
function viewBatch(id){
 archive.reset(id);$('evalHistory').open=false;view('historyView');
}
$('importReplay').onclick=()=>$('replayFile').click();
$('replayFile').onchange=async()=>{
 try{
  const text=await readFile($('replayFile').files[0],64*1024*1024);
  const raw=JSON.parse(text);
  if(raw.type==='ricochet-playlist'){
   const playlist=readPlaylist(raw);
   showReplay(playlist[0].match,{reel:true,playlist});
  }else showReplay(readReplay(raw),{reel:raw.watch==='highlights'});
 }catch(e){toast('无法打开回放 · '+e.message,true);}
 finally{$('replayFile').value='';}
};
function openReport(matches){
 showReport(matches,()=>{
  if(currentView==='historyView'&&archive.stale())renderHistory();
 },watchReplay);
}
$('watchHighlights').onclick=()=>playClips(series.reports);
$('exportMatchVideo').onclick=()=>openVideoExport(series.reports[0],{angle:$('cameraMode').value});
$('reviewMatch').onclick=$('lastReport').onclick=()=>openReport(series.reports);
$('closeReport').onclick=()=>$('report').close();
const backupDialog=$('backupDialog');
let pendingBackup=null;
function summary(data){
 return data.algorithms.length+' 个算法 · '+data.maps.length+' 张地图 · '+(data.lineups?.length||0)+' 个方案 · '+data.history.length+' 份战报 · '+data.history.filter(h=>h.replay).length+' 份回放 · '+(data.evaluations?.length||0)+' 份评测 · '+(data.challenges?.length||0)+' 次挑战';
}
$('exportBackup').onclick=()=>attempt(()=>{
 if((botDirty||mapDirty||running)&&!confirm('备份包含已保存的小局，未结算的小局和未保存的编辑不会导出。继续导出吗？'))return;
 library.assertCurrent();
 if(library.warning)throw new Error(library.warning);
 const stamp=new Date().toISOString().slice(0,19).replace(/:/g,'-');
 download('ricochet-lab-backup-'+stamp+'.json',library.export());
});
$('importBackup').onclick=()=>{
 if(challenges?.running){toast('请先结束当前挑战或回放，再恢复备份。',true);return;}
 if(running){toast('请先结束当前对局或等待连战完成，再恢复备份。',true);return;}
 $('backupFile').click();
};
$('backupFile').onchange=async()=>{
 const input=$('backupFile'),file=input.files[0];
 if(!file)return;
 try{
  library.assertCurrent();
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
 pendingBackup=null;backupDialog.close();$('storageNotice').hidden=true;
 if(mode==='restore'){
  loadSettings();expandEditor(false);editAlgorithm();editMap();
  $('algorithmSearch').value=$('mapSearch').value='';
  $('algorithmFilter').value=$('mapFilter').value='all';
  $('algorithmSort').value='recent';
  archive.reset();series=null;renderSeries();
 }
 $('lineupName').value='';refreshCounts();refreshConfig();refreshLineups('');previewIdle();renderHistory();
 toast((mode==='restore'?'已完整恢复，阵容和规则已生效':'已合并，本机设置已保留')+' · '+summary(library.data));
}
function log(message){hud.log(arena.round,message);}
function clearInput(){for(const reset of resets)reset();input.keys.clear();input.move=[0,0];input.mouseFire=input.joyFire=input.buttonFire=false;input.aim=input.mouse=null;}
function disposeControllers(){gate?.reset();controllers.forEach(c=>c?.dispose());controllers=[];}
function renderSeries(){
 if(!series||series.total===1&&!series.completed&&(!series.partial||running)){$('seriesPanel').hidden=true;return;}
 $('seriesPanel').hidden=false;
 write($('seriesProgress'),series.completed+' / '+series.total+' 场'+(series.partial?' · 本场 '+series.partial.rounds.length+' 局':'')+(series.stopped?' · 已停止':series.done?' · 完成':' · 进行中'));
 $('seriesProgressBar').max=series.total;$('seriesProgressBar').value=series.completed;$('exportSeries').disabled=!series.completed&&!series.partial;
 const list=$('seriesStandings');
 if(list.children.length!==series.standings.length){
  list.replaceChildren();
  for(const _ of series.standings){
   const row=element('div','series-row');row.append(element('strong'),element('span'));list.append(row);
  }
 }
 // Keep the table in seat order while running. Rank once at the end.
 const display=running?series.standings:[...series.standings].sort((a,b)=>b.wins-a.wins||b.roundWins-a.roundWins||b.hits-a.hits);
 display.forEach((s,i)=>{
  const row=list.children[i],name=row.children[0];
  const text=seatName(series.config.seats,s.seat);
  if(name.title!==text)name.title=text;
  write(name,text);
  write(row.lastChild,s.wins+' 胜 · '+s.roundWins+' 局 · '+percent(s.shots?s.hits/s.shots*100:null)+' 命中');
 });
}
$('exportSeries').onclick=()=>{
 if(!series?.reports.length)return;
 const matches=series.reports,scores=scoreRounds(matches.flatMap(m=>m.rounds));
 const standings=series.standings.map((row,i)=>({...row,...scores[i]}));
 download('ricochet-series.json',JSON.stringify({completed:series.completed,total:series.total,indexVersion:INDEX_VERSION,standings,matches},null,2));
};
function launchMatch(seed){
 lens.reset();
 disposeControllers();clearInput();effects=[];matchRecorded=false;outcome='';lastControllers=[];hud.reset();
 activeSeats=series.config.seats;humanId=activeSeats.findIndex(s=>s.kind==='human');
 arena=new Arena({competition:series.config.competition,seed,playerCount:activeSeats.length,map:series.config.map,rules:series.config.rules,spawnOffset:series.nextSpawnOffset});
 recorder=new Recorder(arena);
 controllers=activeSeats.map(()=>null);syncControllers();
 gate=new DecisionGate(controllers);
 beginSession(seed);
}
function syncControllers(){
 for(const [i,s] of activeSeats.entries()){
  if(controllers[i]||s.kind==='human'||arena.tanks[i].waiting)continue;
  controllers[i]=new BotController(s.kind,s.source,msg=>{log((i+1)+'号 '+s.name+' 算法停止：'+msg);toast(s.name+'：'+msg,true);if(running)queueMicrotask(updateScore);});
 }
}
function beginSession(seed){
 document.body.classList.toggle('spectator',humanId<0);running=true;paused=false;acc=0;roundDelay=0;last=performance.now();
 log('第 '+(series.completed+1)+' / '+series.total+' 场 · '+arena.map.name+' · 种子 '+seed);
 updateSpeedAvailability();if(humanId>=0)canvas.focus({preventScroll:true});
 renderSeries();refresh();redraw();
}
function start(){
 if(running)return;
 follow=-1;camera=null;
 const seed=getSeed();$('seed').value=seed;
 const total=$('batch').disabled?1:Number($('batch').value);
 series=new MatchSeries({competition:play.config,seed,spawnOffset,mapKey,map:selectedMap(),seats:roster(),rules:rules()},total);savedMatches=0;
 persistSettings();attempt(()=>launchMatch(seed));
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
 series.stop();
 const info=[];
 if(series.completed)info.push('已完成 '+series.completed+' 场');
 if(series.partial)info.push('本场已结算 '+series.partial.rounds.length+' 局，未决出整场胜负');
 endSession('已结束',info.join(' · ')||'尚无已结算的小局');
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
 if(['copyDialog','report','replayDialog','insights','evaluation','versionDialog','backupDialog','guide','controlPrefs','directorPrefs','opponentPicker'].some(id=>$(id).open))return;
 if(e.isComposing)return;
 if(e.code==='Escape'&&wideEditor&&currentView==='algorithmsView'){expandEditor(false);return;}
 if(e.code==='Escape'&&drag){drag=null;drawEditor();return;}
 if(e.code==='Escape'&&!e.target?.closest?.('input,textarea,select')){
  if(currentView==='algorithmsView'&&!$('botEditor').hidden){displayEditor(true,false);return;}
  if(currentView==='mapsView'&&!$('mapEditor').hidden){displayEditor(false,false);return;}
 }
 if((e.ctrlKey||e.metaKey)&&!e.altKey){
  const edit=currentView==='algorithmsView'&&!$('botEditor').hidden;
  const map=currentView==='mapsView'&&!$('mapEditor').hidden;
  if((edit||map)&&e.code==='KeyS'){e.preventDefault();if(!e.repeat)$(edit?'saveAlgorithm':'saveMap').click();return;}
  if(edit&&e.code==='Enter'){e.preventDefault();if(!e.repeat)$('testAlgorithm').click();return;}
  if(map&&!e.target.closest?.('input,textarea,select')&&['KeyZ','KeyY'].includes(e.code)){
   e.preventDefault();stepMap(e.shiftKey||e.code==='KeyY');return;
  }
  return;
 }
 if(e.code==='Escape'&&focused){focusMode(false);return;}
 if(e.target.closest?.('input,textarea,select,button,summary'))return;
 if(e.code==='KeyP'&&!e.repeat&&currentView==='arenaView'&&!e.ctrlKey&&!e.metaKey){setPaused(!paused);return;}
 if(keySet.has(e.code)&&running&&!paused&&humanId>=0&&currentView==='arenaView'){e.preventDefault();input.keys.add(e.code);}});
window.addEventListener('keyup',e=>input.keys.delete(e.code));window.addEventListener('blur',()=>{clearInput();pauseHuman();challenges?.suspend();});
document.addEventListener('visibilitychange',()=>{
 clearInput();acc=0;last=performance.now();
 if(document.hidden){pauseHuman();challenges?.suspend();}else redraw();
});
function pointAim(e){const p=canvas.getBoundingClientRect();input.mouse={x:(e.clientX-p.left)*arena.map.width/p.width,y:(e.clientY-p.top)*arena.map.height/p.height};}
canvas.addEventListener('pointermove',e=>{if(running&&!paused&&e.pointerType==='mouse'&&humanId>=0)pointAim(e);});
canvas.addEventListener('pointerdown',e=>{if(running&&!paused&&e.pointerType==='mouse'&&e.button===0&&humanId>=0){canvas.focus({preventScroll:true});pointAim(e);input.mouseFire=true;canvas.setPointerCapture(e.pointerId);}});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(ev,()=>input.mouseFire=false);
function joystick(el,change,end){let pointer=null;const knob=el.querySelector('.knob');function update(e){const r=el.getBoundingClientRect(),max=r.width*.32;let x=(e.clientX-r.left-r.width/2)/max,y=(e.clientY-r.top-r.height/2)/max;const l=Math.hypot(x,y);if(l>1){x/=l;y/=l;}knob.style.transform='translate('+x*max+'px,'+y*max+'px)';change(x,y);}
 function reset(){pointer=null;knob.style.transform='';end();}
 resets.push(reset);
 el.addEventListener('pointerdown',e=>{if(!running||paused||humanId<0||pointer!==null)return;pointer=e.pointerId;el.setPointerCapture(pointer);update(e);});el.addEventListener('pointermove',e=>{if(e.pointerId===pointer)update(e);});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(ev,e=>{if(e.pointerId===pointer)reset();});}
joystick($('moveJoy'),(x,y)=>{input.move=Math.hypot(x,y)<moveThreshold?[0,0]:[x,y];},()=>input.move=[0,0]);
joystick($('aimJoy'),(x,y)=>{if(Math.hypot(x,y)>aimThreshold){input.mouse=null;input.aim=Math.atan2(y,x);input.joyFire=$('aimMode').value!=='manual';}else input.joyFire=false;},()=>input.joyFire=false);
let firePointer=null;
resets.push(()=>{firePointer=null;});
$('fire').addEventListener('pointerdown',e=>{if(!running||paused||humanId<0||firePointer!==null)return;firePointer=e.pointerId;input.buttonFire=true;$('fire').setPointerCapture(e.pointerId);});
for(const e of ['pointerup','pointercancel','lostpointercapture'])$('fire').addEventListener(e,event=>{
 if(event.pointerId===firePointer){firePointer=null;input.buttonFire=false;}
});
function human(){const k=input.keys,t=arena.tanks[humanId];return {moveX:input.move[0]+Number(k.has('KeyD')||k.has('ArrowRight'))-Number(k.has('KeyA')||k.has('ArrowLeft')),moveY:input.move[1]+Number(k.has('KeyS')||k.has('ArrowDown'))-Number(k.has('KeyW')||k.has('ArrowUp')),aim:input.mouse?Math.atan2(input.mouse.y-t.y,input.mouse.x-t.x):input.aim,fire:input.mouseFire||input.joyFire||input.buttonFire||k.has('Space')};}
function tick(aiActions){
 const actions=activeSeats.map((s,i)=>arena.tanks[i].hp<=0?EMPTY_ACTION:s.kind==='human'?human():aiActions[i]||EMPTY_ACTION);
 recorder.capture(arena,actions);
 const events=arena.step(actions);
 if(arena.competition?.mode==='relay'&&events.some(e=>e.type==='entry'))syncControllers();
 for(const e of events){
  if(e.type==='hit'){if(!fastMode()&&$('motion').value!=='quiet'&&!reducedMotion?.matches)effects.push({x:e.x,y:e.y,color:seatColor(e.id),life:.34});log((e.id+1)+'号被命中'+(e.owner===e.id?' · 反弹自伤':''));}
  if(e.type==='objective')log(e.text);
  if(!arena.game&&e.type==='elimination')log((e.id+1)+'号 '+activeSeats[e.id].name+' 淘汰');
  if(e.type==='roundOver'||e.type==='matchOver'){
   const result=id=>resultText(arena.competition,id,id===null?'':seatName(activeSeats,id));
   log('本局 · '+result(e.roundWinner));
   if(e.type==='matchOver'&&arena.round>1)log('整场 · '+result(e.winner));
   const partial=series.captureRound(arena,controllers.flatMap((c,i)=>c?.failed?[i]:[]),controllers);
   if(e.type==='matchOver')saveCompletedMatch();
   else if(partial){
    if(arena.game&&recorder.data)partial.replay={...recorder.data,changes:recorder.data.changes.slice()};
    storeReport(partial);
    if(series.total>1){
     if(!fastMode())renderSeries();
     else $('exportSeries').disabled=false;
    }
   }
   roundDelay=$('speed').value==='max' ? .04 : 1.7;
  }
 }
 if(effects.length)effects=effects.filter(e=>(e.life-=DT)>0);
}
function watchSeat(id){
 if(humanId>=0||fastMode()||!running)return;
 follow=id===follow?-1:id;
 if(follow<0)$('cameraMode').value='wide';
 updateScore();redraw();
}
canvas.onclick=e=>{if(humanId<0&&running&&!fastMode()&&!lens.dragged)watchSeat(pickSeat(canvas,camera,arena.tanks,e));};
$('resetCamera').onclick=()=>watchSeat(-1);
function updateScore(){
 const fast=fastMode();
 const state=!running?(outcome?'已结束':'准备就绪'):paused?'已暂停':fast?'评测中':
  arena.status==='roundOver'?(arena.roundWinner===null?'平局续赛':'局间休息'):arena.status==='matchOver'?'本场结束':'对战中';
 const watch=humanId<0&&running&&!fast;
 const menu=$('cameraMode');
 menu.hidden=humanId>=0||fast||watch&&follow>=0;
 $('liveDirector').hidden=menu.hidden||!automatic(menu.value);
 lens.change(watch&&follow<0?menu.value:null);
 $('resetCamera').hidden=!watch||follow<0;
 if(watch&&follow>=0)write($('resetCamera'),(follow+1)+' 号 · 返回全景');
 hud.update(arena,activeSeats,running?controllers:lastControllers,state,fast,watch?watchSeat:null,watch?follow:-1);
}
function refresh(){
 const fast=fastMode();
 updateScore();
 $('start').disabled=$('start').hidden=running;
 $('pause').disabled=$('pause').hidden=$('stop').disabled=$('stop').hidden=!running;
 write($('start'),outcome?'再来一场':'开始对局');
 write($('pause'),paused?'继续':'暂停');
 write($('configTitle'),running?'下次开局设置':'对局设置');
 const hasReport=!!(series?.completed||series?.partial);
 $('reviewMatch').hidden=!outcome||!hasReport;
 const reports=series?.reports??[];
 $('watchHighlights').hidden=!outcome||!reports.some(h=>h.replay);
 $('exportMatchVideo').hidden=!outcome||reports.length!==1||!reports[0].replay;
 write($('watchHighlights'),reports.length>1?'连战集锦':'精彩集锦');
 $('openEval').disabled=running;
 $('lastReport').hidden=!!outcome||running||!hasReport;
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
 if(recorder.data){
  result.replay=recorder.data;
  // Bound the live series cache too. Archived recordings keep their own copy.
  let left=750000;
  for(let i=series.results.length-1;i>=0;i--){
   const r=series.results[i];
   if(!r.replay)continue;
   if(r.replay.changes.length<=left)left-=r.replay.changes.length;
   else delete r.replay;
  }
 }
 else toast('本场动作过多，已保留战报，未录制回放。');
 storeReport(result);
}
function storeReport(result){
 try{
  const stored=library.recordMatch(result);
  if(!result.partial&&stored)savedMatches++;
  if(result.replay&&!stored?.replay)toast('本场回放较大，仅本次可用。请在战报里导出。');
  if(currentView==='historyView'&&!$('report').open)renderHistory();
  if(currentView==='algorithmsView'&&!$('versionDialog').open&&!$('insights').open)renderAlgorithms();}
 catch(error){toast('战报未写入本机。'+error.message+'。请在结束后导出结果。',true);}
}
function finish(){
 saveCompletedMatch();
 if(!series.done){launchMatch(series.nextSeed);return;}
 endSession(series.total>1?'连战完成':arena.competition?resultText(arena.competition,arena.winner,arena.winner===null?'':seatName(activeSeats,arena.winner)):arena.winner===null?'比赛平局':seatName(activeSeats,arena.winner)+' 获胜',
  series.total>1?series.completed+' 场 · 已保存 '+savedMatches+' 场':(arena.playerCount>8?arena.playerCount+' 方':'胜局 '+arena.score.join(' : '))+' · 共 '+arena.round+' 局');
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
   roundDelay-=elapsed;if(roundDelay<=0){if(arena.status==='matchOver')finish();else{arena.nextRound();if(arena.game)syncControllers();gate.reset();effects=[];log('第 '+arena.round+' 局开始');}acc=0;}
  }else if(controllers.every(c=>!c||c.ready||c.failed)){
   let speed=Number($('speed').value);if(!Number.isFinite(speed)||humanId>=0&&speed>4)speed=1;
   if(!maxSpeed&&humanId<0&&currentView==='arenaView'){
    speed*=lens.speed(now,speed===1&&$('autoSlow').value==='auto'&&!$('replayDialog').open);
   }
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
   const watching=humanId<0&&running&&!fast;
   const zoom=watching&&follow>=0;
   const views=watching&&!zoom?lens.views(arena,now):null;
   camera=renderArena(canvas,arena,effects,zoom?follow:humanId,zoom,views,watching&&lens.slow&&!paused);dirty=false;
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
loadSettings();refreshCounts();refreshConfig();refreshLineups();previewIdle();editAlgorithm();editMap();if(library.warning)toast(library.warning,true);
