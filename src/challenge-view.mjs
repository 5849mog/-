import {ChallengeArena,challengeRules,courses,levels,densities,ranked,stars} from './challenge.mjs';
import {ChallengeTape,challengeRecord,bestScores,challengeHistory} from './challenge-records.mjs';
import {BotController,DecisionGate} from './controller.mjs';
import {seatControl} from './opponent-picker.mjs';
import {customKey,resolveVersion,pinVersion} from './versions.mjs';
import {renderArena,seatColor} from './render.mjs';
import {$,option,element,button,download} from './ui.mjs';
import {write} from './hud.mjs';

const seconds=ticks=>(ticks/60).toFixed(2)+' 秒';
const resultName={clear:'完成',out:'出局',timeout:'超时',running:'进行中'};
const defaultSeat=i=>['pursuit','bank','guard'][i%3];
const error=(node,message='')=>{node.hidden=!message;write(node,message);};
const label=r=>r.name+(r.revision?' v'+r.revision:'');
const medals=(c,r)=>'★'.repeat(stars(c,r));
const names={health:'生命值',tankSpeed:'移速',bulletSpeed:'弹速',reloadTicks:'起始发射间隔（帧）',
 maxBounces:'反弹次数',holdTicks:'同步时长（帧）',sight:'视野半径',targetSpeed:'目标速度参数'};

export function challengeView({library,info,roster}){
 const canvas=$('courseCanvas'),select=$('courseSelect'),count=$('courseCount'),density=$('courseDensity');
 const speed=$('courseSpeed'),seed=$('courseSeed'),limit=$('courseLimit'),level=$('courseLevel');
 const start=$('courseStart'),pause=$('coursePause'),stop=$('courseStop'),rules=$('courseRules');
 const seats=$('courseSeats'),scores=$('courseScores'),history=$('courseHistory');
 let arena,config,team=[],refs=['pursuit'],overrides={},human=-1,latest,controllers=[],gate,tape,replay;
 let unsaved=false;
 let active=false,paused=false,visible=false,scheduled=false,previous=0,acc=0,lastPaint=0,errors=[],state='准备就绪';
 const keys=new Set();
 let drag=null;
 select.replaceChildren(...Object.entries(courses).map(([key,c])=>option(key,c.name)));
 density.replaceChildren(...densities.map((n,i)=>option(String(n),['稀疏','偏低','标准','密集','高密','极密'][i]+' · '+n+' 座')));
 select.value='dodge';density.value='6';

 function clearInput(){keys.clear();drag=null;}
 const read=()=>challengeRules({course:select.value,level:+level.value,players:+count.value,
  seed:+seed.value,turrets:+density.value,seconds:+limit.value,overrides});
 function seatInfo(key){
  if(customKey(key)&&!resolveVersion(key,library.data.algorithms))throw Error('找不到所选算法版本，请重新选择。');
  return {key,...info(key)};
 }
 function renderSeats(){
  const algorithms=library.data.algorithms,used=new Set(refs.slice(0,config.players).map(customKey));
  seats.replaceChildren(...team.map((s,index)=>{
   const row=element('div','course-seat'),number=element('b','',String(index+1).padStart(2,'0'));
   number.style.color=seatColor(index);
   const field=seatControl({index,value:refs[index],algorithms,used,onOpen:()=>{},choose:value=>{
    if(value==='human'){
     const old=refs.indexOf('human');
     if(old>=0&&old!==index)refs[old]=refs[index];
    }
    refs[index]=value;preview();
   }});
   row.append(number,field);return row;
  }));
 }
 function describe(c){
  write($('courseTitle'),courses[c.course].name);
  write($('courseIntro'),courses[c.course].hint);
  write($('courseMetric'),c.course==='dodge'?'存活秒数':'用时 / 秒');
  const rule=c.course==='dodge'?'每 10 秒加压，20 / 40 秒开始三联 / 五联射。坚持 5、15、30 秒获星。':
   c.course==='sync'?'全员同步保持 '+(c.overrides.holdTicks/60).toFixed(1)+' 秒。':'按完成时间评星。';
  write($('courseHelp'),(replay?'':human>=0?'方向键 / WASD 或在场内拖动，P 暂停。':'在挑战阵容选择「人类玩家」可亲自操作。')+rule+' 挑战只需移动，不计入竞技战绩。');
 }
 function preview(){
  if(active)return;
  error($('courseError'));start.disabled=true;
  count.min=select.value==='sync'?2:1;
  $('courseDensityField').hidden=!courses[select.value].guns;
  try{
   if(seed.value===''||count.value==='')throw Error('请输入人数和种子。');
   config=read();
   team=Array.from({length:config.players},(_,i)=>{
    refs[i]??=defaultSeat(i);
    if(customKey(refs[i])&&!resolveVersion(refs[i],library.data.algorithms)){
     refs[i]=defaultSeat(i);error($('courseError'),'部分算法已移除，已换为内置选手。');
    }
    return seatInfo(refs[i]);
   });
   arena=new ChallengeArena(config);
  }catch(e){error($('courseError'),e.message);return;}
  state='准备就绪';errors=[];replay=null;latest=null;
  human=refs.slice(0,team.length).indexOf('human');
  rules.value=JSON.stringify(config.overrides,null,2);
  write($('courseRuleHelp'),Object.entries(config.overrides).map(([k])=>k+' '+names[k]).join('、')+'。60 帧为 1 秒。');
  error($('courseRuleError'));
  start.disabled=false;describe(config);renderSeats();controls();draw();records();
 }
 function resetRules(){
  overrides={};preview();
 }
 function resetCourse(){
  level.value='1';density.value='6';limit.value=select.value==='dodge'?'0':'60';
  if(select.value==='sync'&&+count.value<2)count.value='2';
  resetRules();
 }
 select.onchange=resetCourse;
 $('courseReset').onclick=()=>{
  refs=['pursuit'];count.value='1';seed.value='5849';resetCourse();
 };
 level.onchange=$('resetCourseRules').onclick=resetRules;
 for(const node of [count,seed,density,limit])node.onchange=preview;
 $('applyCourseRules').onclick=()=>{
  try{
   const patch=JSON.parse(rules.value);
   challengeRules({...config,overrides:patch});overrides=patch;preview();
  }catch(e){error($('courseRuleError'),e instanceof SyntaxError?'JSON 格式错误，请检查双引号、逗号和括号。':e.message);}
 };
 $('copyCourseRoster').onclick=()=>{
  const current=roster();
  if(current.length>16){error($('courseError'),'挑战最多支持 16 席。请先在竞技场缩小阵容。');return;}
  refs=current;count.value=String(Math.max(refs.length,Number(count.min)));preview();
 };
 function controls(){
  start.hidden=active;pause.hidden=stop.hidden=!active;
  $('courseFields').disabled=active;$('courseReset').disabled=active;
  $('courseReplay').hidden=active||!latest?.changes;
  $('courseBackup').hidden=active||!latest||!unsaved;
  speed.disabled=human>=0&&!replay;
  if(speed.disabled)speed.value='1';
  write(start,latest?'再挑战一次':'开始挑战');
  write(pause,paused?'继续':'暂停');
  canvas.classList.toggle('course-play',active&&!replay&&human>=0);
 }
 function records(){
  const all=(library.data.challenges??[]).filter(r=>r.config.course===config.course);
  const leaders=bestScores(config,all),best=leaders[0];
  const winner=best?.team.length===1?label(best.team[0]):'团队';
  write($('courseBest'),best?'同规则最佳 · '+winner+' '+seconds(best.ticks):'同规则暂无纪录');
  $('courseRanks').hidden=!best;
  let rank=0;
  $('courseLeaders').replaceChildren(...leaders.map(({team,ticks},i)=>{
   if(ticks!==leaders[i-1]?.ticks)rank=i+1;
   const row=element('div','course-record');
   row.append(element('div','',rank+' · '+team.map(label).join(' / ')),element('strong','',seconds(ticks)));
   return row;
  }));
  history.replaceChildren();
  if(!all.length)history.append(element('p','tip','完成挑战后，将在这里保留成绩与近期回放。'));
  for(const entry of all){
   const {config:c,rows}=entry,leader=ranked(c,rows)[0];
   const row=element('div','course-record'),meta=element('div'),tools=element('div','card-actions');
   const title=c.course==='dodge'||leader.status==='clear'?label(leader)+' · '+seconds(leader.ticks):'未通关';
   meta.append(element('strong','',title+' '+medals(c,leader)),element('p','tip',levels[c.level]+' · '+c.players+' 人'+
    (c.turrets?' · '+c.turrets+' 座':'')+' · 种子 '+c.seed+' · '+new Date(entry.date).toLocaleDateString('zh-CN')));
   const reuse=button('复用',()=>{
    refs=rows.map(s=>s.revision?pinVersion(s.key.slice(7),s.revision):s.key);
    seed.value=String(c.seed);count.value=String(c.players);level.value=String(c.level);
    density.value=String(c.turrets??6);limit.value=String(c.seconds);overrides=c.overrides;
    preview();$('challengeStage').scrollIntoView?.({block:'start'});
   },'link');
   reuse.disabled=active;tools.append(reuse);
   if(entry.changes){
    const play=button('回放',()=>launch(entry),'link');play.disabled=active;tools.append(play);
   }
   row.append(meta,tools);history.append(row);
  }
 }
 function draw(){
  const c=arena.challenge;
  arena.viewSeat=human>=0?human:0;
  renderArena(canvas,arena,[],human);
  write($('courseTime'),(arena.tick/60).toFixed(2));
  const left=c.seconds?' / '+c.seconds+' 秒':' · 不限时';
  const extra=c.course==='sync'?' · 同步 '+Math.floor(arena.hold/c.overrides.holdTicks*100)+'%':
   c.turrets?' · '+c.turrets+' 座炮台':'';
  write($('courseState'),(paused?'已暂停':state)+' · '+levels[c.level]+left+extra);
  const rows=active||!arena.tick?arena.results:ranked(c,arena.results);
  if(scores.children.length!==rows.length){
   scores.replaceChildren(...rows.map(()=>{
    const row=element('div','course-score');
    row.append(element('b'),element('span'),element('small'));return row;
   }));
  }
  rows.forEach((r,i)=>{
   const [id,name,score]=scores.children[i].children;
   id.style.color=seatColor(r.id);
   write(id,String(r.id+1).padStart(2,'0'));write(name,label(team[r.id]));
   const detail=c.turrets?r.hp+' HP':c.course==='sync'?r.progress?'就位':'前往圆台':r.progress+' / '+arena.goals.length;
   const finished=r.status!=='running';
   write(score,errors[r.id]?'算法异常':finished?resultName[r.status]+' · '+seconds(r.ticks)+' '+medals(c,r):
    detail+(c.turrets?' · '+seconds(r.ticks):''));
  });
 }
 function launch(record=null){
  if(active)return;
  error($('courseError'));errors=[];
  try{
   replay=record;
   if(record){team=record.rows;human=team.findIndex(s=>s.key==='human');}
   else{
    latest=null;unsaved=false;config=read();team=refs.slice(0,config.players).map(seatInfo);
    human=refs.slice(0,config.players).indexOf('human');
   }
   arena=new ChallengeArena(record?.config??config);
   tape=new ChallengeTape(record?.changes);
   if(!record){
    controllers=team.map((s,i)=>s.kind==='human'?null:new BotController(s.kind,s.source,msg=>{
     errors[i]=msg;error($('courseError'),(i+1)+' 号算法异常，本次不计成绩。'+msg);
    }));
    gate=new DecisionGate(controllers);
   }
   state=record?'回放中':'挑战中';active=true;paused=false;acc=0;lastPaint=0;
   previous=performance.now();clearInput();describe(arena.challenge);controls();records();draw();
   $('challengeStage').scrollIntoView?.({block:'start'});canvas.focus({preventScroll:true});queue();
  }catch(e){finish(false);error($('courseError'),e.message);}
 }
 function finish(complete){
  active=false;paused=false;clearInput();
  gate?.reset();gate=null;
  for(const c of controllers)c?.dispose();
  controllers=[];
  if(replay){
   const record=replay;replay=null;
   if(complete&&arena.results.some((r,i)=>['ticks','hp','progress','status'].some(k=>r[k]!==record.rows[i][k]))){
    complete=false;error($('courseError'),'回放结果与记录不一致。');
   }
   state=complete?'回放结束':'回放已停止';
   human=refs.slice(0,config.players).indexOf('human');
  }else{
   state=complete?'挑战结束':'已停止 · 未记分';
   if(complete&&!errors.some(Boolean)){
    latest=challengeRecord(arena,team,tape.changes);
    try{
     const saved=library.recordChallenge(latest);
     if(!saved.changes)state+=latest.changes?' · 已保存成绩，回放仅本次可看':' · 仅保存成绩';
    }catch(e){
     unsaved=true;state='挑战结束 · 成绩未写入本机';
     error($('courseError'),e.message+' 请在换关、重开或刷新前下载含本次成绩的完整备份。');
    }
   }
  }
  tape=null;controls();draw();records();
 }
 function queue(){
  if(visible&&active&&!paused&&!scheduled){scheduled=true;requestAnimationFrame(frame);}
 }
 function frame(now){
  scheduled=false;
  if(!visible||!active||paused)return;
  const fast=speed.value==='max',elapsed=Math.min(.1,Math.max(0,(now-previous)/1000));
  previous=now;acc=fast?240:Math.min(24,acc+elapsed*60*Number(speed.value));
  const deadline=performance.now()+10;
  try{
   while(acc>=1&&performance.now()<deadline){
    const actions=replay?tape.read(arena.tick):gate.poll(arena,deadline);
    if(errors.some(Boolean)){finish(false);return;}
    if(!actions){acc=Math.min(acc,6);break;}
    if(!replay){
     if(human>=0)actions[human]=movement();
     tape.capture(arena,actions);
     if(arena.tick%600===0)for(const c of controllers)if(c)c.samples.length=0;
    }
    arena.step(actions);acc--;
    if(arena.status==='matchOver'){finish(true);return;}
    if(replay&&arena.tick>=Math.max(...replay.rows.map(r=>r.ticks)))throw Error('挑战回放时长不匹配。');
   }
   if(!fast||now-lastPaint>=150){draw();lastPaint=now;}
   queue();
  }catch(e){finish(false);error($('courseError'),e.message);}
 }
 function pauseRun(value){
  if(!active)return;
  paused=value;clearInput();acc=0;previous=performance.now();
  controls();draw();
  if(!paused){canvas.focus({preventScroll:true});queue();}
 }
 function movement(){
  const held=(a,b)=>Number(keys.has(a)||keys.has(b));
  return {moveX:drag?.x??held('KeyD','ArrowRight')-held('KeyA','ArrowLeft'),
   moveY:drag?.y??held('KeyS','ArrowDown')-held('KeyW','ArrowUp')};
 }
 canvas.onkeydown=e=>{
  if(e.code==='KeyP'&&!e.repeat)pauseRun(!paused);
  if(!active||paused||human<0||replay||!/^Arrow|^Key[WASD]$/.test(e.code))return;
  keys.add(e.code);e.preventDefault();
 };
 canvas.onkeyup=e=>keys.delete(e.code);canvas.onblur=clearInput;
 canvas.onpointerdown=e=>{
  if(active&&!paused&&!replay&&human>=0&&!drag){
   canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true});
   drag={id:e.pointerId,left:e.clientX,top:e.clientY,x:0,y:0};
  }
 };
 canvas.onpointermove=e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const dx=e.clientX-drag.left,dy=e.clientY-drag.top,d=Math.max(35,Math.hypot(dx,dy));
  drag.x=dx/d;drag.y=dy/d;
 };
 canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{if(e.pointerId===drag?.id)drag=null;};
 start.onclick=()=>launch();pause.onclick=()=>pauseRun(!paused);stop.onclick=()=>finish(false);
 $('courseReplay').onclick=()=>launch(latest);
 $('courseBackup').onclick=()=>{
  const challenges=challengeHistory([latest,...(library.data.challenges??[])]);
  download('ricochet-lab-backup-'+latest.date+'.json',JSON.stringify({...library.data,challenges}));
 };
 $('courseSetupLink').onclick=()=>$('courseSetup').scrollIntoView?.();
 $('courseReturn').onclick=()=>$('challengeStage').scrollIntoView?.();
 return {
  get running(){return active;},
  show(open){
   visible=open;
   if(!visible){if(active)pauseRun(true);return;}
   if(!active)preview();else draw();
  },
  suspend(){if(active)pauseRun(true);}
 };
}
