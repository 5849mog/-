/**
 * Lightweight DOM/canvas test double to execute the actual app module in Node.
 * It checks wiring and session lifecycle, not real layout or touch behavior.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
function harness(){
 const ids=new Map(),scheduled=[],stored=new Map(),noOp=()=>{};
 const context=new Proxy({}, {get:(obj,k)=>obj[k]??noOp,set:(obj,k,v)=>(obj[k]=v,true)});
 class Node{
  constructor(tag='div',dataset={}){this.tagName=tag.toUpperCase();this.dataset=dataset;this.children=[];this.style={setProperty:noOp};this.value='';this.text='';this.writes=0;this.events={};this.rebuilds=0;this.disabled=false;this.hidden=false;this.width=960;this.height=600;this.clientWidth=960;this.firstChild={textContent:''};this.classList={toggle:noOp,add:noOp,remove:noOp};this.parts=new Map();}
  get textContent(){return this.text;}
  set textContent(value){this.writes++;this.text=String(value);}
  get options(){return this.tagName==='SELECT'?this.children:undefined;}
  get lastChild(){return this.children.at(-1);}
  append(...items){this.children.push(...items);}
  prepend(...items){this.children.unshift(...items);}
  replaceChildren(...items){this.rebuilds++;this.children=items;}
  remove(){for(const node of ids.values()){node.children=node.children.filter(n=>n!==this);}}
  addEventListener(name,handler){this.events[name]=handler;}
  setPointerCapture(){}
  setAttribute(name,value){this[name]=value;}
  focus(){}
  showModal(){this.open=true;}
  close(){this.open=false;this.onclose?.();}
  click(){this.onclick?.();}
  getContext(){return context;}
  getBoundingClientRect(){return {left:0,top:0,width:960,height:600};}
  querySelectorAll(sel){return sel==='button'?this.children:[];}
  querySelector(sel){if(!this.parts.has(sel))this.parts.set(sel,new Node());return this.parts.get(sel);}
 }
 for(const m of html.matchAll(/<([\w-]+)\b[^>]*\bid="([^"]+)"[^>]*>/g)){
  const node=new Node(m[1]);node.id=m[2];node.hidden=/\shidden(?:\s|>)/.test(m[0]);const value=m[0].match(/\bvalue="([^"]*)"/);if(value)node.value=value[1];assert.ok(!ids.has(m[2]),"duplicate id "+m[2]);ids.set(m[2],node);
 }
 for(const m of html.matchAll(/<select\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){
  const select=ids.get(m[1]);
  for(const opt of m[2].matchAll(/<option\b[^>]*\bvalue="([^"]+)"[^>]*>/g)){const n=new Node('option');n.value=opt[1];select.append(n);if(!select.value||opt[0].includes('selected'))select.value=n.value;}
 }
 for(const key of ['count','tool'])for(const m of html.matchAll(new RegExp('<button[^>]*data-'+key+'="([^"]+)"[^>]*>','g')))ids.get(key==='count'?'countTabs':'mapTools').append(new Node('button',{[key]:m[1]}));
 const nav=[...html.matchAll(/<button[^>]*data-view="([^"]+)"[^>]*>/g)].map(m=>new Node('button',{view:m[1]}));
 const go=[...html.matchAll(/<button[^>]*data-go="([^"]+)"[^>]*>/g)].map(m=>new Node('button',{go:m[1]}));
 const events={},listen=(key,callback)=>events[key]=callback;
 globalThis.document={getElementById:k=>ids.get(k),createElement:tag=>new Node(tag),querySelectorAll:sel=>sel==='[data-view]'?nav:sel==='[data-go]'?go:sel==='.view'?nav.map(n=>ids.get(n.dataset.view)):[],body:new Node('body'),addEventListener:listen,hidden:false};
 globalThis.window={localStorage:{getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)},addEventListener:listen};
 globalThis.requestAnimationFrame=fn=>scheduled.push(fn);

 return {ids,scheduled,stored,nav,events};
}
test('actual app initializes, completes multiple AI matches, saves history, then stops an incomplete match',async()=>{
 const {ids,scheduled,stored,nav}=harness();
 await import('../src/app.mjs');
 const by=id=>ids.get(id);
 by('allAI').onclick();by('batch').value='3';by('roundTime').value='30';by('wins').value='1';by('speed').value='max';
 by('start').onclick();assert.equal(by('start').disabled,true);
 let now=performance.now();
 for(let i=0;i<4000&&by('start').disabled;i++){assert.ok(scheduled.length);scheduled.shift()(now+=100);}
 assert.equal(by('start').disabled,false,'series should finish');
 const data=JSON.parse(stored.get('ricochet-lab-v2'));assert.equal(data.history.length,3);assert.equal(data.history[0].rounds.length>0,true);assert.match(by('seriesProgress').textContent,/3 \/ 3/);
 assert.deepEqual(data.history.map(h=>h.spawnOffset),[0,1,0]);
 assert.ok(data.history.every(h=>h.rounds.every(r=>r.distance.length===2&&Array.isArray(r.impacts))));
 assert.equal(by('reviewMatch').hidden,false);by('reviewMatch').click();
 assert.equal(by('reportGame').children.length,4);
 assert.equal(by('reportGame').lastChild.value,'all');
 by('reportGame').value='0';by('reportGame').onchange();
 by('reportRound').value='0';by('reportRound').onchange();
 by('reportMetric').value='net';by('reportMetric').onchange();
 by('reportBars').children.find(row=>row.dataset.seat==='1').click();
 assert.match(by('playerTitle').textContent,/^02/);
 assert.equal(by('opponents').children.length,1);
 assert.ok(by('playerStats').children.some(c=>c.children[0].textContent==='首次命中'));
 by('closeReport').click();
 nav.find(n=>n.dataset.view==='historyView').onclick();assert.ok(by('historyList').children.length===3);
 nav.find(n=>n.dataset.view==='arenaView').onclick();by('start').onclick();by('stop').onclick();
 assert.equal(by('start').disabled,false);assert.equal(JSON.parse(stored.get('ricochet-lab-v2')).history.length,3);
});

test('a delayed custom seat never changes the phase or rebuilds the five-seat scoreboard',async()=>{
 const {ids,scheduled,stored}=harness(),by=id=>ids.get(id);
 const ticks=[],pending=[];
 stored.set('ricochet-lab-v2',JSON.stringify({
  algorithms:[{id:'slow',name:'Slow',source:'function decide(){return {}}'}],
  settings:{playerCount:5,seats:['custom:slow','bank','guard','pursuit','bank'],mapKey:'expanse'}
 }));
 globalThis.Worker=class{
  postMessage(data){
   if(data.type==='init')this.onmessage({data:{type:'ready'}});
   else{
    ticks.push(data.state.tick);
    pending.push(()=>this.onmessage({data:{type:'action',requestId:data.requestId,action:{}}}));
   }
  }
  terminate(){}
 };
 await import('../src/app.mjs?slow');
 const board=by('scoreboard'),status=by('state');
 assert.equal(board.children.length,5);
 const cards=[...board.children],builds=board.rebuilds;
 by('start').onclick();
 const writes=status.writes;
 let now=performance.now();
 for(let i=0;i<120;i++){
  scheduled.shift()(now+=20);
  if(i%4===3&&pending.length){pending.shift()();await Promise.resolve();}
  assert.equal(status.textContent,'对战中');
 }
 assert.ok(ticks.length>12);
 assert.deepEqual(ticks,ticks.map((_,i)=>i*6));
 assert.equal(status.writes,writes);
 assert.equal(board.rebuilds,builds);
 cards.forEach((card,i)=>assert.equal(board.children[i],card));
 assert.equal(by('log').rebuilds,0);
 by('metrics').open=true;by('metrics').ontoggle();
 assert.ok(by('log').children.length);
 assert.match(by('seatStats').children[0].textContent,/峰值/);
 by('stop').onclick();
 delete globalThis.Worker;
});

test('no continuous idle or paused frames, focus escape and human input reset on blur',async()=>{
 const {ids,scheduled,events}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?pause');
 scheduled.shift()(performance.now());
 assert.equal(scheduled.length,0);
 by('focusMode').onclick();assert.equal(by('focusMode').textContent,'退出专注');
 events.keydown({code:'Escape'});assert.equal(by('focusMode').textContent,'专注');
 by('start').onclick();
 const joy=by('moveJoy'),knob=joy.querySelector('.knob');
 joy.events.pointerdown({pointerId:1,clientX:880,clientY:100});
 assert.match(knob.style.transform,/translate/);
 events.blur();assert.equal(by('state').textContent,'已暂停');assert.equal(knob.style.transform,'');
 scheduled.shift()(performance.now());
 assert.equal(scheduled.length,0);
 by('pause').onclick();
 joy.events.pointerdown({pointerId:2,clientX:20,clientY:10});
 assert.match(knob.style.transform,/translate/);
 document.hidden=true;events.visibilitychange();assert.equal(by('state').textContent,'已暂停');
 document.hidden=false;events.visibilitychange();assert.equal(by('state').textContent,'已暂停');
 by('stop').onclick();
});

test('speed switching exposes live play without a restart and mode switching preserves a selected bot',async()=>{
 const {ids,scheduled}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?speed');
 by('allAI').onclick();
 const first=()=>by('seatControls').children[0].children[1];
 first().value='guard';first().onchange();
 by('batch').value='5';by('batch').onchange();
 by('humanAI').onclick();assert.equal(first().value,'human');assert.ok(by('batch').disabled);
 by('allAI').onclick();assert.equal(first().value,'guard');assert.equal(by('batch').value,'5');
 by('speed').value='max';by('start').onclick();
 assert.equal(by('state').textContent,'评测中');
 const writes=by('timer').writes;
 scheduled.shift()(performance.now()+100);
 assert.equal(by('timer').writes,writes);
 by('speed').value='1';by('speed').onchange();
 assert.equal(by('state').textContent,'对战中');
 assert.ok(by('overlay').hidden);assert.notEqual(by('timer').textContent,'--:--');
 by('stop').onclick();
});

test('archive loads in batches and builds round details only on demand',async()=>{
 const {stored,nav,ids}=harness(),by=id=>ids.get(id);
 const history=Array.from({length:16},(_,i)=>({id:String(i),score:[1,0],seats:[{key:'bank'},{key:'guard'}],rounds:[{round:1}]}));
 stored.set('ricochet-lab-v2',JSON.stringify({history}));
 await import('../src/app.mjs?records');
 nav.find(n=>n.dataset.view==='historyView').onclick();
 const list=by('historyList');assert.equal(list.children.length,12);
 const card=list.children[0];
 assert.equal(by('reportBars').children.length,0);
 card.lastChild.children.find(b=>b.textContent==='实战分析').click();
 assert.ok(by('report').open);assert.equal(by('reportBars').children.length,2);
 assert.match(by('reportNote').textContent,/旧档案/);
 assert.equal(by('matchups').hidden,true);
 assert.equal(by('reportMetric').children.length,3);
 by('closeReport').click();assert.equal(by('reportBars').children.length,0);
 by('moreHistory').onclick();assert.equal(list.children.length,16);
 assert.equal(list.children[0],card);assert.ok(by('moreHistory').hidden);
});

test('editing guards unsaved code and maps, including a Markdown strategy',async()=>{
 const {ids,nav,stored}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?editor');
 globalThis.confirm=()=>false;
 nav.find(n=>n.dataset.view==='algorithmsView').onclick();
 by('algorithmName').value='Test';by('source').value='```js\nfunction decide(){return {}}\n```';
 by('botEditor').events.input();by('newAlgorithm').onclick();
 assert.equal(by('algorithmName').value,'Test');by('saveAlgorithm').onclick();
 assert.equal(JSON.parse(stored.get('ricochet-lab-v2')).algorithms[0].source,'function decide(){return {}}');
 nav.find(n=>n.dataset.view==='mapsView').onclick();
 by('mapName').value='Map';by('mapEditor').events.input();by('newMap').onclick();
 assert.equal(by('mapName').value,'Map');
 delete globalThis.confirm;
});

test('a worker initialization error stays visible on the affected seat, including after stop',async()=>{
 const {ids,stored}=harness(),by=id=>ids.get(id);
 stored.set('ricochet-lab-v2',JSON.stringify({
  algorithms:[{id:'invalid',name:'Broken',source:'function other(){}'}],
  settings:{seats:['custom:invalid','guard']}
 }));
 globalThis.Worker=class{
  postMessage(){this.onmessage({data:{type:'error',message:'缺少 decide'}});}
  terminate(){}
 };
 const timeout=globalThis.setTimeout;
 globalThis.setTimeout=(fn,ms)=>{const t=timeout(fn,ms);t.unref();return t;};
 try{
  await import('../src/app.mjs?failure');
  by('start').onclick();
  const label=by('scoreboard').children[0].children[1];
  assert.equal(label.textContent,'算法异常');assert.equal(label.title,'Broken');
  assert.equal(by('state').textContent,'对战中');
  by('stop').onclick();assert.equal(label.textContent,'算法异常');
  by('metrics').open=true;by('metrics').ontoggle();
  assert.ok(by('log').children.some(li=>li.textContent.includes('缺少 decide')));
 }finally{globalThis.setTimeout=timeout;delete globalThis.Worker;}
});

test('backup buttons transfer a JSON file to a second app, apply all settings and reset stale editors',async t=>{
 const timeout=globalThis.setTimeout;
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timeout(fn,ms,...args).unref());
 let blob;
 t.mock.method(URL,'createObjectURL',value=>{blob=value;return 'blob:backup';});
 const original=harness(),from=id=>original.ids.get(id);
 await import('../src/app.mjs?backupSource');
 from('algorithmName').value='设备一';from('source').value='function decide(){return {}}';
 from('saveAlgorithm').onclick();
 from('mapName').value='新地图 A';from('saveMap').onclick();
 from('countTabs').children[3].onclick();
 from('allAI').onclick();
 const seat=from('seatControls').children[0].children[1];
 seat.value=seat.children.at(-1).value;seat.onchange();
 from('mapSelect').value=from('mapSelect').children.at(-1).value;from('mapSelect').onchange();
 const settings={seed:'4294967295',wins:'5',roundTime:'60',speed:'max',batch:'10'};
 for(const [id,value] of Object.entries(settings)){from(id).value=value;from(id).onchange();}
 from('exportBackup').onclick();
 assert.equal(blob.type,'application/json');
 const backup=await blob.text();
 assert.equal(backup,original.stored.get('ricochet-lab-v2'));

 const target=harness(),by=id=>target.ids.get(id);
 await import('../src/app.mjs?backupTarget');
 by('algorithmName').value='仅目标设备';by('source').value='function decide(){return {}}';by('saveAlgorithm').onclick();
 const local=target.stored.get('ricochet-lab-v2');
 target.nav.find(n=>n.dataset.view==='historyView').onclick();
 by('backupFile').files=[blob];
 await by('backupFile').onchange();
 assert.ok(by('backupDialog').open);
 assert.equal(target.stored.get('ricochet-lab-v2'),local);
 by('cancelBackup').onclick();
 assert.equal(target.stored.get('ricochet-lab-v2'),local);
 await by('backupFile').onchange();
 by('restoreBackup').onclick();
 assert.equal(by('backupDialog').open,false);
 assert.equal(target.stored.get('ricochet-lab-v2'),backup);
 assert.equal(by('algorithmName').value,'');
 assert.equal(by('seatControls').children.length,5);
 assert.equal(by('seatControls').children[0].children[1].value,seat.value);
 assert.equal(by('mapLabel').textContent,'新地图 A');
 for(const [id,value] of Object.entries(settings))assert.equal(by(id).value,value);
 by('exportBackup').onclick();assert.equal(await blob.text(),backup);

 // An old or empty archive must not inherit the previous device's form values.
 by('backupFile').files=[new Blob([JSON.stringify({version:2,maps:[],algorithms:[],history:[],settings:{}})])];
 await by('backupFile').onchange();by('restoreBackup').onclick();
 assert.equal(by('seed').value,'5849');assert.equal(by('speed').value,'1');
 assert.equal(by('seatControls').children.length,2);assert.equal(by('batch').value,'1');
});

test('custom count pages, a complete 12-way match, last-seat report and map edits',async()=>{
 const {ids,stored,scheduled,nav}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?many');
 by('allAI').click();
 const count=n=>{by('playerCount').value=String(n);by('playerCount').onchange();};
 count(12);
 assert.equal(by('seatControls').children.length,10);
 assert.equal(by('seatPage').children.length,2);
 assert.equal(by('scoreboard').children.length,12);
 assert.match(by('arenaSize').textContent,/补足 7/);
 by('seatPage').value='1';by('seatPage').onchange();
 assert.equal(by('seatControls').children.length,2);
 const last=by('seatControls').lastChild.lastChild;
 last.value='guard';last.onchange();
 count(3);count(12);
 by('speed').value='max';by('wins').value='1';by('roundTime').value='30';
 by('start').click();
 let now=performance.now();
 for(let i=0;i<4000&&by('start').disabled;i++)scheduled.shift()(now+=100);
 assert.equal(by('start').disabled,false);
 const data=JSON.parse(stored.get('ricochet-lab-v2'));
 assert.equal(data.settings.playerCount,12);
 assert.equal(data.history[0].seats[11].key,'guard');
 assert.equal(data.history[0].rounds[0].hp.length,12);
 by('reviewMatch').click();
 assert.equal(by('reportBars').children.length,12);
 by('reportBars').children.find(row=>row.dataset.seat==='11').click();
 assert.match(by('playerTitle').textContent,/^12/);
 assert.equal(by('opponents').children.length,11);
 by('closeReport').click();
 count(2);
 nav.find(n=>n.dataset.view==='historyView').click();
 by('historyList').children[0].lastChild.children[0].click();
 assert.equal(by('playerCount').value,'12');
 nav.find(n=>n.dataset.view==='mapsView').click();
 by('mapTools').children[2].click();
 const picker=by('spawnIndex');
 picker.value='add';picker.onchange();
 by('mapEditorCanvas').events.pointerdown({pointerId:1,clientX:480,clientY:300});
 assert.equal(picker.options.length,7);
 picker.value='5';picker.onchange();by('deleteSpawn').click();
 assert.equal(picker.options.length,6);
 by('undoMap').click();assert.equal(picker.options.length,7);
});

test('report sorts metrics and opponent columns without confusing position with seat ID',async()=>{
 const {stored,nav,ids}=harness(),by=id=>ids.get(id);
 const seats=['A','B','C','D'].map(name=>({name,key:'bank'}));
 const first={round:1,seed:0,winner:1,ticks:600,hp:[2,3,1,3],
  shots:[4,1,1,0],hits:[2,1,0,0],kills:[0,0,0,0],distance:[100,1,300,2],
  impacts:[[11,0,2,0],[16,1,0,0],[42,0,2,1]]};
 const second={round:2,seed:1,winner:2,ticks:600,hp:[3,2,3,3],
  shots:[0,1,1,0],hits:[0,0,1,0],kills:[0,0,0,0],distance:[1,2,3,4],
  impacts:[[25,2,1,0]]};
 const history=[{id:'sorted',score:[0,1,1,0],winner:null,seats,rounds:[first,second]}];
 stored.set('ricochet-lab-v2',JSON.stringify({history}));
 await import('../src/app.mjs?sort');
 nav.find(n=>n.dataset.view==='historyView').click();
 const review=by('historyList').children[0].lastChild.children.find(b=>b.textContent==='实战分析');
 const change=(key,value)=>{by(key).value=value;by(key).onchange();};
 const bars=()=>by('reportBars').children;
 const order=()=>bars().map(b=>Number(b.dataset.seat));
 const rivals=()=>by('opponents').children.map(tr=>tr.children[0].textContent.slice(-1));
 review.click();
 assert.deepEqual(order(),[0,1,2,3]);
 change('reportRound','0');
 assert.deepEqual(order(),[1,0,2,3]);
 bars()[1].click();
 assert.match(by('playerTitle').textContent,/^01 · A/);
 assert.deepEqual(rivals(),['C','B','D']);
 assert.equal(by('opponents').children[0].children[1].textContent,'2');
 by('incomingSort').click();
 assert.deepEqual(rivals(),['B','C','D']);
 assert.equal(by('incomingHeader')['aria-sort'],'descending');
 by('incomingSort').click();
 assert.deepEqual(rivals(),['C','D','B']);
 assert.equal(by('incomingHeader')['aria-sort'],'ascending');
 const updates=by('opponents').rebuilds;
 change('reportOrder','asc');
 assert.deepEqual(order(),[2,0,1,3]);
 change('reportMetric','net');
 assert.deepEqual(order(),[2,3,0,1]);
 assert.equal(by('opponents').rebuilds,updates);
 assert.equal(bars()[2]['aria-pressed'],'true');
 assert.equal(bars()[0]['aria-pressed'],'false');
 assert.match(by('playerTitle').textContent,/^01 · A/);
 change('reportOrder','desc');
 change('reportRound','1');
 assert.deepEqual(order(),[2,0,3,1]);
 change('reportOrder','seat');
 assert.deepEqual(order(),[0,1,2,3]);
 by('closeReport').click();
 review.click();
 assert.equal(by('reportOrder').value,'desc');
 assert.equal(by('reportMetric').value,'accuracy');
 assert.equal(by('outgoingHeader')['aria-sort'],'descending');
});

test('bulk assignment previews across pages, protects a human, undoes and remembers custom plans',async()=>{
 const {stored,ids}=harness(),by=id=>ids.get(id);
 const seats=Array(24).fill('guard');seats[17]='human';
 stored.set('ricochet-lab-v2',JSON.stringify({
  algorithms:[{id:'x',name:'My Bot',source:'function decide(){return {}}',favorite:true}],
  settings:{playerCount:24,seats}
 }));
 const settings=()=>JSON.parse(stored.get('ricochet-lab-v2')).settings;
 await import('../src/app.mjs?bulk');
 by('allocation').open=true;by('allocation').ontoggle();
 assert.equal(by('applyAllocation').disabled,true);
 by('chooseCustom').click();
 assert.equal(by('allocationList').lastChild.lastChild.placeholder,'自动 23');
 by('chooseFavorites').click();
 const rows=by('allocationList').children,custom=rows[3].lastChild;
 assert.equal(custom.placeholder,'自动 23');
 by('chooseAll').click();
 custom.value='24';custom.oninput();
 assert.ok(by('applyAllocation').disabled);
 assert.deepEqual(settings().seats,seats);
 custom.value='5';custom.oninput();
 assert.equal(rows[0].lastChild.placeholder,'自动 6');
 assert.equal(by('applyAllocation').disabled,false);
 by('allocationOrder').value='group';by('applyAllocation').click();
 const mixed=settings();
 assert.equal(mixed.seats[17],'human');
 assert.equal(mixed.seats.filter(k=>k==='custom:x').length,5);
 assert.equal(mixed.seats.filter(k=>k==='bank').length,6);
 by('seatPage').value='2';by('seatPage').onchange();
 assert.ok(by('seatControls').children.every(row=>row.lastChild.value==='custom:x'));
 by('undoAllocation').click();
 assert.deepEqual(settings().seats,seats);
 assert.ok(by('undoAllocation').hidden);
 by('applyAllocation').click();
 const target=harness(),to=id=>target.ids.get(id);
 target.stored.set('ricochet-lab-v2',stored.get('ricochet-lab-v2'));
 await import('../src/app.mjs?bulkReload');
 to('allocation').open=true;to('allocation').ontoggle();
 assert.equal(to('allocationOrder').value,'group');
 assert.equal(to('allocationList').lastChild.lastChild.value,'5');
 to('evenCounts').click();
 assert.equal(to('allocationList').lastChild.lastChild.value,'');
 to('clearChoices').click();
 assert.ok(to('applyAllocation').disabled);
 to('chooseFavorites').click();to('applyAllocation').click();
 const result=JSON.parse(target.stored.get('ricochet-lab-v2')).settings;
 assert.equal(result.seats.filter(k=>k==='custom:x').length,23);
 assert.equal(result.seats[17],'human');
 const manual=to('seatControls').children[0].lastChild;
 manual.value='guard';manual.onchange();
 assert.ok(to('undoAllocation').hidden);
});

test('bulk edits during a live match affect the next roster only',async()=>{
 const {ids,stored,scheduled}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?bulkLive');
 by('allAI').click();by('speed').value='max';by('wins').value='1';by('roundTime').value='30';
 const data=()=>JSON.parse(stored.get('ricochet-lab-v2'));
 by('start').click();
 const original=data().settings.seats.slice(0,2);
 by('allocation').open=true;by('allocation').ontoggle();
 const box=by('allocationList').children[2].children[0].children[0];
 box.checked=true;box.onchange();by('applyAllocation').click();
 assert.match(by('allocationNote').textContent,/下次开局/);
 assert.deepEqual(data().settings.seats.slice(0,2),['guard','guard']);
 let now=performance.now();
 for(let i=0;i<4000&&by('start').disabled;i++)scheduled.shift()(now+=100);
 assert.deepEqual(data().history[0].seats.map(s=>s.key),original);
});

test('series overview, per-algorithm comparison and rematching rotated starts',async()=>{
 const {ids,stored,scheduled,nav}=harness(),by=id=>ids.get(id);
 const change=(id,value)=>{by(id).value=value;by(id).onchange();};
 const data=()=>JSON.parse(stored.get('ricochet-lab-v2'));
 await import('../src/app.mjs?overview');
 by('allAI').click();change('playerCount','4');
 by('batch').value='3';by('roundTime').value='30';by('wins').value='1';by('speed').value='max';
 let now=performance.now();
 function run(){
  by('start').click();
  for(let i=0;i<8000&&by('start').disabled;i++)scheduled.shift()(now+=100);
  assert.equal(by('start').disabled,false);
 }
 run();
 const original=data().history[0];assert.equal(original.spawnOffset,2);
 by('reviewMatch').click();
 change('reportGame','all');
 assert.match(by('reportSummary').textContent,/3 场/);
 assert.ok(by('reportRound').disabled);
 assert.equal(by('reportMode').hidden,false);
 change('reportMode','algorithm');
 assert.equal(by('reportBars').children.length,3);
 assert.equal(by('matchups').hidden,true);
 change('reportMetric','winRate');
 const values=by('reportBars').children.map(row=>parseFloat(row.lastChild.textContent));
 assert.deepEqual(values,values.slice().sort((a,b)=>b-a));
 change('reportMode','seat');
 assert.equal(by('reportBars').children.length,4);
 assert.equal(by('opponents').children.length,3);
 change('reportGame','1');assert.equal(by('reportRound').disabled,false);
 by('closeReport').click();
 change('playerCount','2');
 assert.equal(by('lastReport').hidden,false);
 by('lastReport').click();assert.equal(by('reportGame').children.length,4);by('closeReport').click();
 nav.find(n=>n.dataset.view==='historyView').click();
 by('historyList').children[0].lastChild.children[0].click();
 assert.equal(data().settings.spawnOffset,2);
 assert.equal(by('resetOffset').hidden,false);
 run();
 const withoutTimes=rounds=>rounds.map(({times,...game})=>game);
 assert.deepEqual(withoutTimes(data().history[0].rounds),withoutTimes(original.rounds));
 assert.deepEqual(data().history[0].replay,original.replay);
 assert.ok(original.rounds[0].times.every(h=>h.length));
 by('resetOffset').click();assert.ok(by('resetOffset').hidden);
 assert.equal(data().settings.spawnOffset,undefined);
});

test('warn on leaving unsaved editors and detect a write from another tab',async()=>{
 const {ids,stored,events}=harness();
 await import('../src/app.mjs?multiTab');
 let prevented=false;
 const event={preventDefault(){prevented=true;}};
 events.beforeunload(event);assert.equal(prevented,false);
 ids.get('botEditor').events.input();
 events.beforeunload(event);assert.equal(prevented,true);
 const key='ricochet-lab-v2';
 stored.set(key,'{}');events.storage({key});
 assert.equal(ids.get('storageNotice').hidden,false);
 assert.match(ids.get('storageNotice').textContent,/其他页面/);
});

test('live match yields an exportable, seekable replay with complete analytics',async t=>{
 const {ids,scheduled,nav,stored}=harness(),by=id=>ids.get(id);
 let blob;
 t.mock.method(URL,'createObjectURL',v=>{blob=v;return 'blob:replay';});
 const timeout=globalThis.setTimeout;
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timeout(fn,ms,...args).unref());
 await import('../src/app.mjs?replay');
 by('allAI').click();by('speed').value='max';by('roundTime').value='30';by('wins').value='1';
 by('start').click();
 let now=performance.now();
 for(let i=0;i<4000&&by('start').disabled;i++)scheduled.shift()(now+=100);
 const storedMatch=JSON.parse(stored.get('ricochet-lab-v2')).history[0];
 assert.ok(storedMatch.replay.changes.length);
 by('reviewMatch').click();
 const metrics=by('reportMetric').children.map(x=>x.value);
 for(const k of ['p95','average','rank','comeback','top','index'])assert.ok(metrics.includes(k));
 by('reportMetric').value='index';by('reportMetric').onchange();
 const bars=by('reportBars').children,values=bars.map(b=>Number(b.lastChild.textContent));
 assert.deepEqual(values,[...values].sort((a,b)=>b-a));
 assert.ok(Math.abs(values.reduce((a,b)=>a+b,0)/values.length-50)<.06);
 assert.equal(by('playerIndex').lastChild.children[1].children.length,5);
 by('playerIndex').lastChild.open=true;bars.at(-1).click();
 assert.ok(by('playerIndex').lastChild.open);
 by('exportSeries').click();
 const exported=JSON.parse(await blob.text());
 assert.equal(exported.indexVersion,1);
 bars.forEach((row,i)=>assert.equal(exported.standings[row.dataset.seat].index.toFixed(1),String(values[i].toFixed(1))));
 by('exportHistory').click();
 assert.match(await blob.text(),/综合指数.*有效局数/);
 assert.equal(by('playReport').hidden,false);
 by('playReport').click();
 assert.ok(by('replayDialog').open);
 by('timeline').value=String(storedMatch.ticks);by('timeline').oninput();
 while(scheduled.length)scheduled.shift()(now+=16);
 assert.match(by('replayTime').textContent,/完赛校验通过/);
 by('prevFrame').click();
 while(scheduled.length)scheduled.shift()(now+=16);
 assert.ok(by('replayTime').textContent.includes((storedMatch.ticks-1)+' 帧'));
 by('exportReplay').click();by('exitReplay').click();by('closeReport').click();
 assert.equal(JSON.parse(await blob.text()).type,'ricochet-replay');
 nav.find(b=>b.dataset.view==='historyView').click();
 by('replayFile').files=[blob];await by('replayFile').onchange();
 assert.ok(by('replayDialog').open);by('exitReplay').click();
 assert.equal(JSON.parse(stored.get('ricochet-lab-v2')).history.length,1);
 nav.find(b=>b.dataset.view==='algorithmsView').click();
 const card=by('algorithmList').children.find(c=>c.children[0].children[0].textContent.includes('Pursuit'));
 card.lastChild.children.find(b=>b.textContent==='战绩趋势').click();
 assert.ok(by('insights').open);assert.ok(by('insightBody').children.length>=5);
 by('closeInsight').click();
});

test('version dialog compares the saved code, restores it and runs a fair A/B with isolated workers',async t=>{
 const {ids,nav,stored}=harness(),by=id=>ids.get(id);
 const timeout=globalThis.setTimeout;
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timeout(fn,ms,...args).unref());
 const sources=[];
 globalThis.Worker=class{
  postMessage(m){
   if(m.type==='init'){sources.push(m.source);this.onmessage({data:{type:'ready'}});}
   else this.onmessage({data:{type:'action',requestId:m.requestId,action:{}}});
  }
  terminate(){}
 };
 t.after(()=>{delete globalThis.Worker;});
 await import('../src/app.mjs?versions');
 nav.find(b=>b.dataset.view==='algorithmsView').click();
 const v1='function decide(){return {}}',v2='function decide(){return {moveX:1}}';
 by('algorithmName').value='tester';
 for(const v of [v1,v2]){by('source').value=v;by('saveAlgorithm').click();}
 const open=()=>by('algorithmList').children[0].lastChild.children.find(b=>b.textContent==='版本历史').click();
 open();assert.equal(by('versionPick').value,'1');
 assert.ok(by('diff').children.some(x=>x.className==='added'));
 by('roundTime').value='30';
 by('versus').click();
 assert.ok(by('evaluation').open);by('evalMap').value='current';by('evalMap').onchange();
 await by('runEvaluation').onclick();
 assert.equal(by('evalStatus').textContent,'评测完成');
 assert.deepEqual(sources,[v2,v1,v2,v1]);
 const saved=JSON.parse(stored.get('ricochet-lab-v2'));
 assert.equal(saved.evaluations[0].total,2);
 assert.equal(saved.history.length,2);
 assert.equal(saved.algorithms[0].games,2);
 assert.equal(saved.algorithms[0].versions[0].games,2);
 assert.deepEqual(saved.history.map(h=>h.spawnOffset),[1,0]);
 for(const h of saved.history){
  assert.equal(h.evaluationId,saved.evaluations[0].id);
  assert.deepEqual(h.seats.map(s=>s.revision),[2,1]);
  assert.ok(h.seats.every(s=>!('source' in s)));
 }
 by('closeEvaluation').click();
 open();by('rollback').click();assert.equal(by('source').value,v1);
 nav.find(b=>b.dataset.view==='historyView').click();
 by('evalHistoryList').children[0].children[0].click();assert.ok(by('evaluation').open);by('closeEvaluation').click();
});

test('archived benchmarks compare, swap and flag map reversals without changing scores',async()=>{
 const {ids}=harness(),by=id=>ids.get(id);
 const {showEvaluation}=await import('../src/lab-view.mjs');
 const {evaluate}=await import('../src/evaluation.mjs');
 const {PRESETS}=await import('../src/maps.mjs');
 const seats=['pursuit','bank','guard'].map(key=>({key,kind:key,name:key}));
 const maps=PRESETS.map(m=>({name:m.name,map:m.id==='classic'?null:m}));
 const report=await evaluate({type:'melee',cycles:1,seconds:1,seed:1,seats,maps});
 const original=structuredClone(report);
 const getPanel=()=>by('evalResult').children.find(n=>n.className==='rating-panel comparison');
 const show=()=>showEvaluation({report});
 show();
 const [summary,controls,body]=getPanel().children;
 const [a,swap,b]=controls.children;
 const before=[a.value,b.value];
 assert.notEqual(a.value,b.value);
 swap.click();assert.deepEqual([a.value,b.value],before.slice().reverse());
 a.value=b.value;a.onchange();assert.deepEqual([a.value,b.value],before);
 a.value='0';a.onchange();b.value='2';b.onchange();
 assert.match(summary.textContent,/1 号.*3 号|3 号.*1 号/);
 assert.equal(body.children.find(x=>x.className==='gap-parts').children.length,5);
 assert.equal(body.children.find(x=>x.className==='weight-check').children.length,3);
 assert.deepEqual(report,original);by('closeEvaluation').click();
 // Use explicit map scores so this regression is independent of bot tuning.
 [43,48,62,51].forEach((score,k)=>{
  report.maps[k].results.forEach((v,i)=>v.index=[score,100-score,50][i]);
 });
 report.players.forEach((p,i)=>{p.index=[51,49,50][i];p.points=[[27,9,10,3,2],[18,6,15,7,3],[22.5,7.5,12.5,5,2.5]][i];});
 show();
 const [,pick,view]=getPanel().children;
 pick.lastChild.value='1';pick.lastChild.onchange();
 assert.ok(view.children.some(n=>n.className==='flip-note'&&n.textContent.includes(maps[2].name)));
 assert.ok(view.children.some(n=>n.textContent.includes('调整结果权重 · 出现反超')));
 by('closeEvaluation').click();
 report.excluded=3;show();
 assert.ok(getPanel().lastChild.children.some(n=>n.textContent.includes('暂停稳定性判断')));
 by('closeEvaluation').click();
 delete report.indexVersion;
 for(const p of report.players){delete p.points;delete p.index;}
 for(const m of report.maps)for(const v of m.results)delete v.index;
 show();assert.equal(getPanel(),undefined);by('closeEvaluation').click();
});

test('a first-to-five match saves each completed round, including an early stop and backup',async t=>{
 const {ids,scheduled,stored,nav}=harness(),by=id=>ids.get(id);
 let blob,now=performance.now();
 t.mock.method(URL,'createObjectURL',v=>{blob=v;return 'blob:rounds';});
 const timeout=globalThis.setTimeout;
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timeout(fn,ms,...args).unref());
 await import('../src/app.mjs?round-checkpoints');
 by('allAI').click();by('speed').value='max';by('roundTime').value='30';by('wins').value='5';
 const data=()=>JSON.parse(stored.get('ricochet-lab-v2'));
 by('start').click();
 function through(n){
  for(let i=0;i<5000&&(data().history[0]?.rounds.length??0)<n;i++)scheduled.shift()(now+=100);
  assert.equal(data().history.length,1);
  const h=data().history[0];
  assert.equal(h.rounds.length,n);assert.equal(h.partial,true);
  assert.equal(h.winner,null);assert.equal(h.replay,undefined);
  assert.equal(by('start').disabled,true);
  return h;
 }
 const first=through(1),second=through(2);
 assert.equal(first.id,second.id);
 assert.deepEqual(first.rounds[0],second.rounds[0]);
 scheduled.shift()(now+=100);
 by('speed').value='1';scheduled.shift()(now+=20);
 by('stop').click();
 assert.deepEqual(data().history,[second]);
 assert.match(by('resultInfo').textContent,/已结算 2 局/);
 assert.equal(by('reviewMatch').hidden,false);by('reviewMatch').click();
 assert.match(by('reportSummary').textContent,/未完赛/);
 assert.equal(by('reportRound').children.length,3);
 assert.equal(by('playReport').hidden,true);
 assert.match(by('playerIndex').lastChild.children[0].lastChild.textContent,/2 \/ 2/);
 by('closeReport').click();by('exportSeries').click();
 const out=JSON.parse(await blob.text());
 assert.equal(out.completed,0);assert.equal(out.matches.length,1);assert.ok(out.matches[0].partial);
 assert.ok(out.standings.every(s=>s.rated===2&&s.games===0&&s.draws===0));
 nav.find(b=>b.dataset.view==='algorithmsView').click();
 const stats=by('algorithmList').children.map(c=>c.children.find(n=>n.className==='card-stats'));
 assert.equal(stats.filter(s=>s.lastChild.textContent.includes('2/6')).length,2);
 assert.ok(stats.every(s=>s.children[0].textContent==='0 次完赛'));
 nav.find(b=>b.dataset.view==='historyView').click();
 assert.match(by('historyList').children[0].children[2].textContent,/未完赛/);
 by('exportHistory').click();assert.match(await blob.text(),/未完赛/);
 by('exportBackup').click();
 const {Library}=await import('../src/storage.mjs');
 const db=new Library({getItem(){return this.v;},setItem(k,v){this.v=v;}});
 db.import(JSON.parse(await blob.text()));
 assert.deepEqual(db.data.history,[second]);
});

test('a series keeps completed matches distinct from the last unfinished match',async()=>{
 const {ids,scheduled,stored}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?round-series');
 by('allAI').click();by('speed').value='max';by('roundTime').value='30';
 by('wins').value='3';by('batch').value='3';by('start').click();
 let now=performance.now();
 const history=()=>JSON.parse(stored.get('ricochet-lab-v2')).history;
 for(let i=0;i<6000&&history().length<2;i++)scheduled.shift()(now+=100);
 by('stop').click();
 const [current,finished]=history();
 assert.equal(history().length,2);assert.ok(current.partial);assert.equal(current.rounds.length,1);
 assert.ok(!finished.partial);assert.ok(finished.replay);assert.notEqual(current.id,finished.id);
 assert.match(by('seriesProgress').textContent,/1 \/ 3 场/);
 by('reviewMatch').click();
 assert.match(by('reportSummary').textContent,/未完赛/);
 by('reportGame').value='all';by('reportGame').onchange();
 assert.match(by('reportSummary').textContent,new RegExp('含未完赛.*'+(finished.rounds.length+1)+' 局'));
 by('closeReport').click();
});

test('first standard game counts before the next rotation, even on stop or close',async()=>{
 const {ids,nav,stored}=harness(),by=id=>ids.get(id);
 const data=()=>JSON.parse(stored.get('ricochet-lab-v2'));
 await import('../src/app.mjs?instant-evaluation');
 by('allAI').click();by('roundTime').value='30';
 const waitForGame=async n=>{
  for(let i=0;i<3000&&data().history.length<n;i++)await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(data().history.length,n);
 };
 by('openEval').click();by('evalCycles').value='5';
 const running=by('runEvaluation').onclick();
 await waitForGame(1);
 assert.equal(data().evaluations?.length??0,0);
 const first=data().history[0];
 assert.equal(first.rounds.length,1);assert.equal(first.roundsToWin,1);
 assert.equal(first.spawnOffset,0);assert.equal(first.mapKey,'classic');
 assert.ok(first.rounds[0].impacts);assert.ok(first.rounds[0].times);
 by('cancelEvaluation').click();await running;
 const r=data().evaluations[0];
 assert.equal(r.total,1);assert.equal(r.planned,40);
 assert.equal(r.id,first.evaluationId);
 assert.ok(r.players.every(p=>p.games===1));
 assert.equal(data().history.length,1);
 assert.match(by('evalStatus').textContent,/保留 1 局/);
 by('closeEvaluation').click();
 nav.find(b=>b.dataset.view==='algorithmsView').click();
 const stats=by('algorithmList').children.map(c=>c.children.find(n=>n.className==='card-stats'));
 assert.equal(stats.filter(s=>s.children[0].textContent==='1 次完赛').length,2);
 assert.equal(stats.filter(s=>s.lastChild.textContent.includes('1/6')).length,2);
 nav.find(b=>b.dataset.view==='historyView').click();
 assert.match(by('historyList').children[0].children[0].textContent,/标准评测/);
 by('evalHistoryList').children[0].children[0].click();by('closeEvaluation').click();
 assert.equal(data().history.length,1);
 nav.find(b=>b.dataset.view==='arenaView').click();
 by('openEval').click();const again=by('runEvaluation').onclick();
 await waitForGame(2);by('closeEvaluation').click();await again;
 assert.equal(data().history.length,2);assert.notEqual(data().history[0].id,first.id);
 const {Library}=await import('../src/storage.mjs');
 const db=new Library({getItem(){return this.v;},setItem(k,v){this.v=v;}});
 db.import(data());
 for(const s of first.seats)assert.equal(db.builtinStats(s.key).games,2);
 assert.deepEqual(db.data.history,data().history);
 by('openEval').click();const empty=by('runEvaluation').onclick();
 by('cancelEvaluation').click();await empty;
 assert.equal(data().history.length,2);by('closeEvaluation').click();
});

test('live follow works in spectator mode without replacing the scoreboard',async()=>{
 const {ids,scheduled}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?camera15');
 by('allAI').click();by('start').click();
 const board=by('scoreboard'),second=board.children[1],before=board.rebuilds;
 second.click();assert.equal(second['aria-pressed'],'true');
 assert.equal(by('resetCamera').hidden,false);scheduled.shift()(performance.now()+50);
 by('resetCamera').click();assert.equal(second['aria-pressed'],'false');
 by('pause').click();second.click();assert.equal(second['aria-pressed'],'true');
 by('pause').click();by('speed').value='max';by('speed').onchange();
 assert.equal(second.disabled,true);assert.equal(by('resetCamera').hidden,true);
 assert.equal(board.rebuilds,before);
 by('stop').click();
});

test('editor copies, checks syntax, and handles save, test and focus shortcuts',async()=>{
 const {ids,events,nav,stored}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?code15');
 nav.find(b=>b.dataset.view==='algorithmsView').click();by('newAlgorithm').click();
 by('algorithmName').value='Edit';
 by('source').value='function decide( {';
 by('checkCode').click();assert.match(by('algorithmNotice').textContent,/语法错误/);
 by('source').value='function decide(){return {}}';
 by('checkCode').click();assert.match(by('algorithmNotice').textContent,/语法检查通过/);
 const key=code=>events.keydown({code,ctrlKey:true,target:by('source'),preventDefault(){}});
 key('KeyS');assert.equal(by('saveCopy').hidden,false);
 by('source').value='function decide(){return {moveX:1}}';
 by('saveCopy').click();
 const a=JSON.parse(stored.get('ricochet-lab-v2')).algorithms;
 assert.equal(a.length,2);assert.notEqual(a[0].id,a[1].id);assert.match(a[0].name,/副本/);
 assert.equal(a[1].source,'function decide(){return {}}');
 by('expandCode').click();assert.equal(by('expandCode')['aria-pressed'],'true');
 events.keydown({code:'Escape'});assert.equal(by('expandCode')['aria-pressed'],'false');
 let tests=0;by('testAlgorithm').onclick=()=>tests++;key('Enter');assert.equal(tests,1);
});

test('map brush supports symmetric undo, redo, moving one wall and full-roster preview',async()=>{
 const {ids,nav,stored,events}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?map15');
 nav.find(b=>b.dataset.view==='mapsView').click();by('newMap').click();
 const canvas=by('mapEditorCanvas'),point={pointerId:8,clientX:210,clientY:160};
 by('symmetry').value='four';
 canvas.events.pointerdown(point);canvas.events.pointerup(point);
 assert.match(by('mapStatus').textContent,/^4 \/ 60/);
 by('undoMap').click();assert.match(by('mapStatus').textContent,/^0 \/ 60/);
 events.keydown({code:'KeyZ',metaKey:true,shiftKey:true,target:canvas,preventDefault(){}});
 assert.match(by('mapStatus').textContent,/^4 \/ 60/);
 by('mapTools').children[3].click();canvas.events.pointerdown(point);
 canvas.events.pointerup({...point,clientX:300});
 by('previewRoster').click();assert.equal(by('rosterPreview').hidden,false);
 by('flipX').click();assert.equal(by('rosterPreview').hidden,true);
 by('undoMap').click();by('saveMap').click();
 const walls=JSON.parse(stored.get('ricochet-lab-v2')).maps[0].map.walls;
 assert.equal(walls.length,4);assert.equal(walls[0].x,380);
});

test('touch preferences survive reload and reset without affecting the selected roster',async()=>{
 const src=harness(),by=id=>src.ids.get(id);
 await import('../src/app.mjs?touch15');
 const prefs={stickSide:'right',stickZone:'wide',stickSize:'large',aimMode:'manual',motion:'quiet'};
 for(const [id,v] of Object.entries(prefs)){by(id).value=v;by(id).onchange();}
 const raw=src.stored.get('ricochet-lab-v2'),dst=harness();
 dst.stored.set('ricochet-lab-v2',raw);
 await import('../src/app.mjs?touch15-copy');
 for(const [id,v] of Object.entries(prefs))assert.equal(dst.ids.get(id).value,v);
 assert.equal(dst.ids.get('touchControls').dataset.size,'large');
 assert.equal(dst.ids.get('aimLabel').textContent,'瞄准');
 dst.ids.get('resetControls').click();
 assert.equal(dst.ids.get('aimMode').value,'auto');
 assert.deepEqual(JSON.parse(dst.stored.get('ricochet-lab-v2')).settings.seats,JSON.parse(raw).settings.seats);
});

test('pause an evaluation between games, stop from paused state and inspect its filtered archive',async()=>{
 const {ids,nav,stored}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?eval-pause15');
 by('allAI').click();by('openEval').click();by('evalRecord').value='on';by('evalSeconds').value='30';
 const run=by('runEvaluation').onclick();
 by('pauseEvaluation').click();
 for(let n=0;n<1000&&!by('evalStatus').textContent.includes('已暂停');n++)await new Promise(resolve=>setTimeout(resolve,0));
 assert.match(by('evalStatus').textContent,/已暂停/);
 const d=()=>JSON.parse(stored.get('ricochet-lab-v2'));
 assert.equal(d().history.length,1);assert.ok(d().history[0].replay);
 by('cancelEvaluation').click();await run;
 assert.equal(d().evaluations[0].total,1);
 by('batchGames').click();
 assert.ok(!by('evaluation').open);assert.equal(by('historySource').disabled,true);
 assert.equal(by('historyList').children.length,1);assert.match(by('historyCount').textContent,/本次评测/);
 by('historySearch').value='missing-text';by('historySearch').oninput();
 assert.equal(by('exportHistory').disabled,true);by('historyReset').click();
 assert.equal(by('historySource').disabled,false);
 nav.find(b=>b.dataset.view==='algorithmsView').click();
 by('leaderboard').open=true;by('leaderboard').ontoggle();
 assert.equal(by('rankingList').children.length,2);
 by('rankingList').children[0].click();assert.ok(!by('historyView').hidden);
 assert.match(by('historyCount').textContent,/1 \/ 1/);
});

test('timeline links to a seat, supports loop endpoints, frame keys and cleanup across reopening',async()=>{
 const {ids,scheduled,stored}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?clip15');
 by('allAI').click();by('speed').value='max';by('roundTime').value='30';by('wins').value='1';by('start').click();
 let now=performance.now();
 for(let n=0;n<5000&&by('start').disabled;n++)scheduled.shift()(now+=100);
 const m=JSON.parse(stored.get('ricochet-lab-v2')).history[0];
 assert.ok(m.rounds[0].impacts.length);
 by('reviewMatch').click();by('impactPanel').open=true;by('impactPanel').ontoggle();
 by('impactList').children[0].lastChild.click();
 assert.ok(by('replayDialog').open);assert.notEqual(by('followSeat').value,'-1');
 function flush(){for(let i=0;scheduled.length&&i<500;i++)scheduled.shift()(now+=17);}
 function go(t){by('timeline').value=String(t);by('timeline').oninput();flush();}
 go(10);by('loopIn').click();go(20);by('loopOut').click();flush();
 assert.match(by('loopNote').textContent,/循环已开启/);
 assert.equal(by('timeline').value,'10');
 by('playReplay').click();
 for(let i=0;i<30;i++){scheduled.shift()(now+=20);assert.ok(+by('timeline').value<=20);}
 by('playReplay').click();flush();by('loopClear').click();
 go(15);by('replayDialog').onkeydown({code:'ArrowLeft',shiftKey:true,target:by('replayCanvas'),preventDefault(){}});flush();
 assert.equal(by('timeline').value,'14');
 by('exitReplay').click();assert.equal(by('loopIn').onclick,null);
 by('playReport').click();assert.equal(by('loopClear').disabled,true);
 by('exitReplay').click();by('closeReport').click();
});

test('a saved lineup restores seats and rules independently of device preferences',async()=>{
 const {ids,stored}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?lineup15');
 by('allAI').click();
 by('playerCount').value='12';by('playerCount').onchange();
 by('mapSelect').value='expanse';by('mapSelect').onchange();
 by('wins').value='5';by('batch').value='10';
 by('lineupName').value='Twelve';by('saveLineup').click();
 const data=()=>JSON.parse(stored.get('ricochet-lab-v2'));
 assert.equal(data().lineups[0].seats.length,12);
 by('humanAI').click();by('playerCount').value='2';by('playerCount').onchange();
 by('wins').value='1';by('mapSelect').value='depot';by('mapSelect').onchange();
 by('stickSize').value='large';by('stickSize').onchange();
 by('loadLineup').click();
 assert.equal(by('playerCount').value,'12');assert.equal(by('wins').value,'5');
 assert.equal(by('batch').value,'10');assert.equal(by('mapSelect').value,'expanse');
 assert.equal(by('stickSize').value,'large');
 assert.equal(by('start').disabled,false);
 assert.deepEqual(data().settings.seats,data().lineups[0].seats);
});

test('the evaluation dialog uses the selected parallel limit and persists the speed report',async t=>{
 const {LocalWorker}=await import('../scripts/eval-node.mjs');
 const {showEvaluation}=await import('../src/lab-view.mjs');
 const {Library}=await import('../src/storage.mjs');
 const db=new Library({getItem(){return this.v;},setItem(_,v){this.v=v;}});
 const {ids}=harness(),by=id=>ids.get(id);
 const workers=[];
 const original=globalThis.Worker;
 globalThis.Worker=class extends LocalWorker{
  constructor(url){super(url);workers.push(this);}
  addEventListener(){}
 };
 t.after(()=>{if(original)globalThis.Worker=original;else delete globalThis.Worker;});
 const seats=['pursuit','bank','guard'].map(kind=>({key:kind,name:kind,kind}));
 showEvaluation({seats,map:{key:'classic',map:null,name:'Classic'},seed:12,seconds:1,
  saveGame:m=>db.recordMatch(m),save:r=>db.saveEvaluation(r)});
 by('evalMap').value='current';by('evalParallel').value='2';by('evalParallel').onchange();
 assert.match(by('evalParallelHint').textContent,/并行 2 局/);
 await by('runEvaluation').onclick();
 assert.equal(workers.length,2);
 assert.equal(by('evalStatus').textContent,'评测完成');
 assert.equal(db.data.history.length,6);
 const saved=db.data.evaluations[0];
 assert.equal(saved.concurrency,2);assert.ok(saved.elapsedMs>=1);
 assert.ok(by('evalResult').children.some(e=>e.textContent.includes('局/秒')));
 by('closeEvaluation').click();
 const other=new Library({getItem(){return this.v;},setItem(_,v){this.v=v;}});
 other.import(JSON.parse(db.export()));assert.deepEqual(other.data,db.data);
});

test('resource density previews follow player count, persist in lineups and only affect future matches',async()=>{
 const {ids,stored}=harness(),by=id=>ids.get(id);
 const change=(id,v)=>{by(id).value=String(v);by(id).onchange();};
 await import('../src/app.mjs?resourceDensity');
 assert.ok(by('densityField').hidden&&by('densityHint').hidden);
 by('allAI').click();change('competition','resource');
 assert.equal(+by('density').value,1);
 assert.deepEqual(by('density').options.map(o=>+o.value),[.25,.5,1,2,4]);
 change('density',4);
 assert.match(by('densityHint').textContent,/开局最多 16 处.*0.5 秒/);
 change('playerCount',4);
 assert.match(by('densityHint').textContent,/开局最多 32 处/);
 assert.match(by('objectiveHud').lastChild.textContent,/密度 4× · 场上 32 处/);
 by('lineupName').value='密集';by('saveLineup').click();
 change('competition','respawn');assert.ok(by('densityField').hidden);
 change('competition','resource');assert.equal(+by('density').value,4);
 by('modeReset').click();assert.equal(+by('density').value,1);
 by('loadLineup').click();assert.equal(+by('density').value,4);
 by('start').click();change('density',.25);
 assert.match(by('modeBrief').textContent,/资源密度 0.25×/);
 assert.match(by('objectiveHud').lastChild.textContent,/密度 4×/);
 const data=JSON.parse(stored.get('ricochet-lab-v2'));
 assert.equal(data.settings.modeBook.pages.resource.config.density,.25);
 assert.equal(data.lineups[0].competition.density,4);
 by('stop').click();
});

test('switch all nine modes in the real app, run AI games, inspect reports and replay from saved history',async()=>{
 const {ids,scheduled,stored,nav}=harness(),by=id=>ids.get(id);
 const change=(id,value)=>{by(id).value=String(value);by(id).onchange();};
 await import('../src/app.mjs?allModes');
 assert.equal(by('competition').children.length,10);
 by('allAI').click();change('speed','max');change('playerCount',4);
 const modes=['control','crown','team','zone','respawn','resource','domination','relay','survival'];
 let now=performance.now();
 for(const id of modes){
  change('competition',id);
  if(id==='survival')change('playerCount',1);
  if(id==='control'||id==='resource'){
   by('teamPlay').checked=true;by('teamPlay').onchange();change('target',4);
   by('teams-even').click();assert.equal(by('seatControls').children[2].lastChild.value,1);
  }
  change('roundTime',30);
  assert.equal(by('modeWarning').hidden,true);
  assert.equal(by('objectiveHud').hidden,false);
  by('start').click();
  for(let k=0;k<4;k++){by('pause').click();by('pause').click();}
  for(let j=0;j<1500&&by('start').disabled;j++)scheduled.shift()(now+=100);
  assert.equal(by('start').disabled,false,id);
  const h=JSON.parse(stored.get('ricochet-lab-v2')).history[0];
  assert.equal(h.competition.mode,id);assert.ok(h.replay,id);
  by('reviewMatch').click();assert.equal(by('report').open,true);
  assert.equal(by('reportBars').children.length,h.seats.length);
  assert.ok(by('reportMetric').children.some(opt=>opt.value==='index'));
  assert.equal(by('reportMetric').value,'index');
  assert.ok(by('playerIndex').children.length);
  if(id==='control'||id==='crown'||id==='respawn'||id==='domination'){
   change('reportMetric','objectivePoints');
   assert.ok(by('reportBars').children.every(b=>Number.isFinite(Number(b.lastChild.textContent))));
  }
  by('closeReport').click();
 }
 change('competition','control');assert.equal(Number(by('target').value),4);
 change('competition','classic');assert.equal(by('objectiveHud').hidden,true);
 assert.equal(by('playerCount').value,'2');
 nav.find(n=>n.dataset.view==='algorithmsView').click();
 by('leaderboard').open=true;by('leaderboard').ontoggle();
 assert.equal(by('rankingGame').children.length,11);
 assert.ok(by('rankingList').children.length>=2);
 change('rankingGame','survival');
 assert.equal(by('rankingList').children.length,1);by('rankingList').children[0].click();
 assert.equal(by('historyGame').value,'survival');assert.equal(by('historyList').children.length,1);
 by('historyReset').click();change('historyGame','resource');
 assert.equal(by('historyList').children.length,1);assert.equal(by('modeRanks').hidden,false);
 assert.ok(by('modeLeaders').children.length>0);
 const card=by('historyList').children[0];card.lastChild.children.find(b=>b.textContent==='回放').click();
 assert.ok(by('replayDialog').open);
 while(scheduled.length)scheduled.shift()(now+=100);
 assert.equal(by('replayHud').hidden,false);
});
test('mixed teams and reserve workers start lazily and stop cleanly',async()=>{
 const {ids,scheduled,stored}=harness(),by=id=>ids.get(id);
 let created=0,disposed=0;
 stored.set('ricochet-lab-v2',JSON.stringify({algorithms:[{id:'x',name:'X',source:'function decide(){return {}}'}],
  settings:{playerCount:6,seats:['human',...Array(5).fill('custom:x')]}}));
 globalThis.Worker=class{
  constructor(){created++;}
  postMessage(d){if(d.type==='init')this.onmessage({data:{type:'ready'}});
   else this.onmessage({data:{type:'action',requestId:d.requestId,action:{moveY:.3}}});}
  terminate(){disposed++;}
 };
 try{
  await import('../src/app.mjs?mixedModes');
  for(const [mode,count] of [['relay',1],['team',5],['relay',1]]){
   by('competition').value=mode;by('competition').onchange();
   const start=created;by('start').click();assert.equal(created-start,count);
   let now=performance.now();
   for(let j=0;j<12;j++){scheduled.shift()(now+=30);await Promise.resolve();}
   by('stop').click();assert.equal(created,disposed);
  }
 }finally{delete globalThis.Worker;}
});

test('squad presets, relay shuffle and per-mode settings survive a reload',async()=>{
 const h=harness(),by=id=>h.ids.get(id);
 await import('../src/app.mjs?squadPreset');
 const change=(id,value)=>{by(id).value=value;by(id).onchange();};
 change('competition','relay');by('squad3').click();by('shuffleRelay').click();
 assert.equal(by('seatControls').children.length,6);
 by('teamRadio').checked=true;by('teamRadio').onchange();
 change('competition','crown');change('target','21');
 const reload=harness(),after=id=>reload.ids.get(id);
 for(const [k,v] of h.stored)reload.stored.set(k,v);
 await import('../src/app.mjs?squadReload');
 assert.equal(after('competition').value,'crown');assert.equal(Number(after('target').value),21);
 after('competition').value='relay';after('competition').onchange();
 assert.equal(after('teamRadio').checked,true);
 assert.deepEqual(after('seatControls').children.map(row=>Number(row.lastChild.value)),[1,2,1,2,1,2]);
});

test('collection editors keep drafts and map undo while collapsed, and ignore hidden shortcuts',async()=>{
 const {ids,nav,events,stored}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?editorPanels');
 nav.find(n=>n.dataset.view==='algorithmsView').click();
 assert.ok(by('botEditor').hidden&&by('resumeBot').hidden);
 by('newAlgorithm').click();assert.equal(by('botEditor').hidden,false);
 const source='function decide(){return {moveX:.4}}';
 by('source').value=source;by('algorithmName').value='试验';by('botEditor').events.input();
 by('expandCode').click();by('hideBot').click();
 assert.equal(by('expandCode')['aria-pressed'],'false');assert.ok(by('botEditor').hidden);
 assert.equal(by('resumeBot').hidden,false);
 const snapshot=stored.get('ricochet-lab-v2');
 events.keydown({code:'KeyS',ctrlKey:true,target:by('resumeBot'),preventDefault(){}});
 assert.equal(stored.get('ricochet-lab-v2'),snapshot);
 nav.find(n=>n.dataset.view==='mapsView').click();
 assert.ok(by('mapEditor').hidden);by('newMap').click();
 const c=by('mapEditorCanvas'),p={pointerId:1,clientX:430,clientY:300};
 c.events.pointerdown(p);c.events.pointerup(p);
 assert.match(by('mapStatus').textContent,/^1 /);
 by('hideMap').click();assert.ok(by('mapEditor').hidden);assert.equal(by('resumeMap').hidden,false);
 by('resumeMap').click();by('undoMap').click();assert.match(by('mapStatus').textContent,/^0 /);
 nav.find(n=>n.dataset.view==='algorithmsView').click();by('resumeBot').click();
 assert.equal(by('source').value,source);assert.equal(by('algorithmName').value,'试验');
 by('saveAlgorithm').click();
 const card=by('algorithmList').children.find(a=>a.dataset.kind==='custom');
 const more=card.children[0].children.find(el=>el.className==='extra-actions');
 assert.deepEqual(more.lastChild.children.map(x=>x.textContent),['复制','删除']);
 more.lastChild.children[0].click();assert.match(by('algorithmName').value,/副本/);
});
test('live mode stays stable when editing the next setup, help pauses human play',async()=>{
 const {ids,events}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?arenaLayout');
 assert.equal(by('modeLabel').textContent,'经典歼灭');
 by('competition').value='crown';by('competition').onchange();
 assert.equal(by('modeLabel').textContent,'王冠争夺');
 by('start').click();by('competition').value='zone';by('competition').onchange();
 assert.equal(by('modeLabel').textContent,'王冠争夺');assert.equal(by('configTitle').textContent,'下次开局设置');
 by('showGuide').click();assert.ok(by('guide').open);assert.equal(by('pause').textContent,'继续');
 events.keydown({code:'KeyP',target:by('arena')});assert.equal(by('pause').textContent,'继续');
 by('closeGuide').click();by('pause').click();by('rulePrefs').click();
 assert.ok(by('controlPrefs').open);assert.equal(by('pause').textContent,'继续');by('closePrefs').click();
 by('jumpSetup').click();by('jumpStage').click();by('stop').click();
 by('start').click();assert.equal(by('modeLabel').textContent,'动态缩圈');by('stop').click();
});

test('live director hands off to manual follow, free view and fast simulation without losing the match',async()=>{
 const {ids,stored,scheduled}=harness(),by=id=>ids.get(id);
 await import('../src/app.mjs?live-director');
 const set=(id,value)=>{by(id).value=value;by(id).onchange();};
 assert.ok(by('cameraMode').hidden);
 by('allAI').click();assert.ok(!by('cameraMode').hidden);
 set('cameraMode','split');set('autoSlow','off');
 const settings=JSON.parse(stored.get('ricochet-lab-v2')).settings;
 assert.equal(settings.cameraMode,'split');assert.equal(settings.autoSlow,'off');
 by('start').click();let now=performance.now();
 const frame=()=>scheduled.shift()(now+=33);
 for(let i=0;i<12;i++)frame();
 const board=by('scoreboard'),writes=by('state').writes;
 board.children[0].click();frame();assert.ok(!by('resetCamera').hidden);
 by('resetCamera').click();frame();assert.equal(by('cameraMode').value,'wide');
 set('cameraMode','free');frame();assert.ok(!by('liveZoom').hidden);
 by('liveZoom').querySelector('[data-in]').click();frame();
 set('cameraMode','director');frame();assert.ok(by('liveZoom').hidden);
 assert.equal(by('state').writes,writes);
 set('speed','max');assert.ok(by('cameraMode').hidden);
 set('speed','1');assert.ok(!by('cameraMode').hidden);
 by('pause').click();frame();assert.equal(scheduled.length,0);
 by('stop').click();by('humanAI').click();assert.ok(by('cameraMode').hidden);
});

test('saved highlights play to the verified end, export, import and yield to seeking and A/B',async t=>{
 const {ids,stored,scheduled}=harness(),by=id=>ids.get(id);
 let blob,now=performance.now();
 t.mock.method(URL,'createObjectURL',v=>{blob=v;return 'blob:reel';});
 const timeout=globalThis.setTimeout;
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timeout(fn,ms,...args).unref());
 await import('../src/app.mjs?reel');
 const finish=()=>{for(let i=0;scheduled.length&&i<5000;i++)scheduled.shift()(now+=65);assert.equal(scheduled.length,0);};
 by('allAI').click();by('speed').value='max';by('roundTime').value='30';by('wins').value='3';
 by('start').click();finish();
 const before=stored.get('ricochet-lab-v2'),match=JSON.parse(before).history[0];
 const clips=match.replay.highlights;assert.ok(clips.length>1);
 assert.ok(!by('watchHighlights').hidden);
 assert.equal(by('exportMatchVideo').hidden,false);
 by('exportMatchVideo').click();
 assert.equal(by('videoDialog').open,true);
 assert.equal(by('videoScope').value,'match');
 assert.equal(by('videoScope').options.length,1+match.rounds.length);
 assert.equal(by('videoBuild').disabled,true,'no encoder in the DOM test double');
 by('videoCancel').click();
 by('watchHighlights').click();assert.ok(by('replayDialog').open);
 assert.equal(by('followSeat').value,'director');
 assert.equal(by('reelRow').hidden,false);
 finish();
 by('exportVideo').click();
 assert.equal(by('videoCamera').value,'director');
 assert.equal(by('videoScope').value,'one');
 assert.deepEqual(by('videoScope').options.slice(0,3).map(o=>o.value),['one','all','match']);
 by('videoCancel').click();finish();
 assert.equal(+by('timeline').value,match.ticks);
 assert.match(by('replayTime').textContent,/完赛校验通过/);
 assert.equal(by('playReplay').textContent,'播放');
 by('clipSelect').value='0';by('clipSelect').onchange();
 scheduled.shift()(now+=65);
 by('playReplay').click();finish();
 assert.ok(+by('timeline').value<=clips[0].end);
 by('exportReel').click();
 const raw=JSON.parse(await blob.text());
 assert.equal(raw.watch,'highlights');
 assert.deepEqual(raw.match.replay.highlights,clips);
 by('exitReplay').click();
 assert.equal(by('replayCanvas').onwheel,null);
 by('replayFile').files=[blob];await by('replayFile').onchange();
 assert.equal(by('playReel')['aria-pressed'],'true');
 by('timeline').value='24';by('timeline').oninput();finish();
 assert.ok(by('reelRow').hidden);assert.equal(by('timeline').value,'24');
 by('followSeat').value='split';by('followSeat').onchange();
 by('exportVideo').click();
 assert.equal(by('videoScope').value,'match');
 assert.equal(by('videoCamera').value,'split');
 by('videoCancel').click();finish();
 assert.equal(by('timeline').value,'24');
 by('loopIn').click();assert.equal(by('loopOut').disabled,false);
 by('playReel').click();assert.equal(by('loopOut').disabled,true);
 by('exitReplay').click();finish();
 assert.equal(stored.get('ricochet-lab-v2'),before);
 const {readReplay,validateBackup}=await import('../src/storage.mjs');
 const backup=JSON.parse(before);
 assert.deepEqual(validateBackup(backup).history[0].replay.highlights,clips);
 raw.match.replay.highlights[0].end=match.ticks+1;
 assert.throws(()=>readReplay(raw));delete raw.match.replay.highlights;
 assert.ok(readReplay(raw).replay);
});

test('one picker pins any revision, searches exactly, keeps current on edit and reuses historical seats',async t=>{
 const {ids,nav,stored}=harness(),by=id=>ids.get(id);
 const timeout=globalThis.setTimeout;
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timeout(fn,ms,...args).unref());
 const received=[];
 globalThis.Worker=class{
  postMessage(m){
   if(m.type==='init'){received.push(m.source);this.onmessage({data:{type:'ready'}});}
   else this.onmessage({data:{type:'action',requestId:m.requestId,action:{}}});
  }
  terminate(){}
 };
 t.after(()=>{delete globalThis.Worker;});
 await import('../src/app.mjs?pinRevisions');
 const code=i=>'function decide(){return {aim:'+i+'}}';
 const data=()=>JSON.parse(stored.get('ricochet-lab-v2'));
 const seat=i=>by('seatControls').children[i].children[1];
 const view=id=>nav.find(b=>b.dataset.view===id).click();
 const search=q=>{by('opponentSearch').value=q;by('opponentSearch').oninput();};
 const buttons=()=>by('opponentChoices').children.flatMap(group=>group.tagName==='BUTTON'?[group]:group.children.flatMap(row=>row.tagName==='BUTTON'?[row]:row.children.filter(x=>x.tagName==='BUTTON')));
 const choose=ref=>buttons().find(b=>b.value===ref).click();
 view('algorithmsView');
 by('algorithmName').value='Nova';
 for(let i=1;i<=12;i++){by('source').value=code(i);by('saveAlgorithm').click();}
 const id=data().algorithms[0].id;
 view('arenaView');by('allAI').click();
 seat(0).click();
 assert.ok(by('opponentPicker').open);
 assert.equal(buttons().filter(b=>b.className==='revision-chip').length,12);
 choose('custom:'+id);seat(1).click();
 search('nova V1');
 assert.deepEqual(buttons().map(b=>b.value),['pin:1:'+id]);
 by('opponentPicker').onkeydown({key:'Enter',target:by('opponentSearch'),preventDefault(){}});
 assert.ok(!by('opponentPicker').open);
 assert.deepEqual(data().settings.seats.slice(0,2),['custom:'+id,'pin:1:'+id]);
 assert.equal(data().algorithms[0].revision,12);
 assert.equal(seat(1).lastChild.textContent,'固定 v1');
 by('lineupName').value='AB';by('saveLineup').click();
 view('algorithmsView');by('source').value=code(13);by('saveAlgorithm').click();
 view('arenaView');
 seat(0).click();choose('pin:12:'+id);
 by('loadLineup').click();
 assert.equal(seat(0).lastChild.textContent,'当前 v13');assert.equal(seat(1).lastChild.textContent,'固定 v1');
 by('start').click();assert.deepEqual(received,[code(13),code(1)]);
 assert.match(by('scoreboard').children[1].children[1].textContent,/v1 · Nova/);
 by('stop').click();received.length=0;
 by('playerCount').value='3';by('playerCount').onchange();
 seat(2).click();choose('pin:13:'+id);
 by('competition').value='team';by('competition').onchange();by('teams-algorithm').click();
 assert.deepEqual(by('seatControls').children.map(row=>+row.lastChild.value),[1,2,1]);
 by('roundTime').value='30';by('openEval').click();
 assert.equal(by('evalRoster').textContent,'Nova v13 · Nova v1');
 by('evalMap').value='current';by('evalMap').onchange();await by('runEvaluation').onclick();
 assert.deepEqual(received,[code(13),code(1),code(13),code(1)]);
 const saved=data();
 assert.deepEqual(saved.history[0].seats.map(s=>[s.key,s.revision]),[['custom:'+id,13],['custom:'+id,1]]);
 assert.equal(saved.algorithms[0].games,2);assert.equal(saved.algorithms[0].versions.find(v=>v.revision===1).games,2);
 by('closeEvaluation').click();view('historyView');
 by('historyList').children[0].lastChild.children.find(b=>b.textContent==='复用配置').click();
 assert.deepEqual(data().settings.seats,['pin:13:'+id,'pin:1:'+id]);
});

test('versioned bulk assignment keeps quick selection small, supports multiple pinned versions and restores',async()=>{
 const {ids,stored}=harness(),by=id=>ids.get(id);
 const v={source:'function decide(){return {}}',updated:123,games:0,wins:0,revision:1};
 const a={...v,id:'x',name:'Nova',revision:2,versions:[v],source:'function decide(){return {fire:true}}'};
 stored.set('ricochet-lab-v2',JSON.stringify({algorithms:[a],settings:{playerCount:4,seats:['bank','guard','guard','bank']}}));
 await import('../src/app.mjs?pinMany');
 by('allocation').open=true;by('allocation').ontoggle();
 by('chooseCustom').click();by('applyAllocation').click();
 const data=()=>JSON.parse(stored.get('ricochet-lab-v2'));
 assert.deepEqual(data().settings.seats,Array(4).fill('custom:x'));
 by('allocationSearch').value='Nova';by('allocationSearch').oninput();
 by('chooseAll').click();by('applyAllocation').click();
 const pinned=['pin:2:x','pin:1:x','pin:2:x','pin:1:x'];
 assert.deepEqual(data().settings.seats,pinned);
 const target=harness();
 target.stored.set('ricochet-lab-v2',stored.get('ricochet-lab-v2'));
 await import('../src/app.mjs?pinRestore');
 assert.deepEqual(target.ids.get('seatControls').children.map(row=>row.children[1].value),pinned);
});

test('an early target tie shows ten seconds, credits a draw once and starts a fresh round in the same match',async t=>{
 const {ids,stored,scheduled}=harness(),by=id=>ids.get(id);
 const map={name:'双向',width:960,height:600,walls:[],spawns:[{x:380,y:300},{x:580,y:300}]};
 stored.set('ricochet-lab-v2',JSON.stringify({
  algorithms:[{id:'duel',name:'Duel',source:'function decide(){return {}}'}],
  maps:[{id:'face',map}],settings:{mapKey:'custom:face',seats:['custom:duel','custom:duel']}
 }));
 globalThis.Worker=class{
  postMessage(m){
   if(m.type==='init')return this.onmessage({data:{type:'ready'}});
   const {round,roundTick,self}=m.state;
   const action=round===1&&roundTick<60?{aim:self.id?Math.PI:0,fire:true}:{};
   this.onmessage({data:{type:'action',requestId:m.requestId,action}});
  }
  terminate(){}
 };
 t.after(()=>{delete globalThis.Worker;});
 await import('../src/app.mjs?overtime');
 const change=(id,value)=>{by(id).value=String(value);by(id).onchange();};
 change('competition','respawn');change('target',1);change('roundTime',30);
 by('start').click();
 const history=()=>JSON.parse(stored.get('ricochet-lab-v2')).history;
 let now=performance.now(),sawOvertime=false,sawDraw=false;
 for(let i=0;i<2000;i++){
  scheduled.shift()(now+=40);await Promise.resolve();
  if(!sawOvertime&&by('objectiveHud').children[0].textContent.includes('加时')){
   assert.equal(by('timer').textContent,'00:10');
   sawOvertime=true;
  }
  if(by('state').textContent==='平局续赛'){
   sawDraw=true;assert.equal(history()[0].partial,true);
  }
  if(by('round').textContent==='第 2 局')break;
 }
 assert.ok(sawOvertime&&sawDraw);
 assert.equal(by('round').textContent,'第 2 局');assert.equal(by('timer').textContent,'00:30');
 assert.ok(!by('objectiveHud').children[0].textContent.includes('加时'));
 by('stop').click();const records=history();
 assert.equal(records.length,1);assert.equal(records[0].rounds.length,1);
 assert.equal(records[0].rounds[0].ticks,685);
 assert.deepEqual(records[0].score,[0,0]);assert.ok(records[0].partial);
 assert.ok(records[0].replay);
});

test('untimed choice is visible, saved per mode and in lineups, while evaluation stays timed',async()=>{
 const {ids}=harness(),by=id=>ids.get(id);
 const change=(id,value)=>{by(id).value=String(value);by(id).onchange();};
 await import('../src/app.mjs?untimed');
 assert.ok(by('roundTime').options.some(o=>o.value==='0'));
 change('roundTime',0);
 assert.equal(by('timer').textContent,'∞');
 assert.match(by('rulesBrief').textContent,/不限时/);
 by('lineupName').value='自由对战';by('saveLineup').click();
 assert.match(by('lineupHint').textContent,/不限时/);
 change('competition','survival');
 assert.equal(by('roundTime').value,'95');
 change('roundTime',0);
 assert.match(by('modeHelp').textContent,/全员出局/);
 change('competition','classic');
 assert.equal(by('roundTime').value,'0');
 by('allAI').click();by('openEval').click();
 assert.equal(by('evalSeconds').value,'95');
 by('closeEvaluation').click();
 change('roundTime',30);
 assert.equal(by('timer').textContent,'00:30');
});

test('series highlights advance through match boundaries, save bookmarks and share director settings',async()=>{
 const {ids,stored,scheduled,nav}=harness(),by=id=>ids.get(id);
 const choose=(id,value)=>{by(id).value=value;by(id).onchange();};
 let now=performance.now();
 function flush(){
  for(let i=0;scheduled.length&&i<5000;i++)scheduled.shift()(now+=70);
  assert.equal(scheduled.length,0);
 }
 await import('../src/app.mjs?crossMatch');
 by('allAI').click();choose('cameraMode','split');
 assert.equal(by('liveDirector').hidden,false);
 by('liveDirector').click();choose('splitLayout','inset');choose('directorFocus','action');by('doneDirector').click();
 choose('speed','max');choose('roundTime','30');choose('wins','1');choose('batch','3');
 by('start').click();flush();
 const data=()=>JSON.parse(stored.get('ricochet-lab-v2'));
 const scores=data().history.map(h=>h.score);
 assert.equal(data().settings.splitLayout,'inset');
 assert.equal(by('watchHighlights').hidden,false);
 by('watchHighlights').click();by('replayDirector').click();
 assert.equal(by('directorFocus').value,'action');
 by('doneDirector').click();by('starClip').click();
 assert.equal(by('starClip')['aria-pressed'],'true');
 flush();
 assert.match(by('replayTitle').textContent,/第 3 场/);
 assert.equal(by('playReplay').textContent,'播放');
 by('starClip').click();by('exitReplay').click();
 nav.find(x=>x.dataset.view==='historyView').click();
 assert.match(by('showFavorites').textContent,/2/);
 by('showFavorites').click();
 assert.equal(by('clipSelect').options.length,2);
 flush();
 by('exitReplay').click();
 choose('historyGame','crown');assert.ok(by('playlistActions').hidden);
 assert.deepEqual(data().history.map(h=>h.score),scores);
});

test('challenge tab, independent history, replay, rule editing and both prompt copy buttons',async t=>{
 const {ids,nav,scheduled,stored}=harness(),by=id=>ids.get(id);
 const tab=id=>nav.find(n=>n.dataset.view===id).click();
 const change=(id,v)=>{by(id).value=String(v);by(id).onchange();};
 const data=()=>JSON.parse(stored.get('ricochet-lab-v2'));
 let now=performance.now();
 const drain=()=>{for(let i=0;scheduled.length&&i<800;i++)scheduled.shift()(now+=90);assert.equal(scheduled.length,0);};
 await import('../src/app.mjs?courseUI');
 tab('challengeView');
 assert.equal(by('courseSelect').options.length,8);
 assert.equal(by('courseSeats').children.length,1);
 assert.equal(by('courseDensity').value,'6');
 change('courseCount',4);change('courseDensity',12);
 assert.equal(by('courseSeats').children.length,4);
 by('courseRules').value='{"reloadTicks":0}';by('applyCourseRules').click();
 assert.equal(by('courseRuleError').hidden,false);
 by('courseRules').value='{"health":1,"bulletSpeed":500}';by('applyCourseRules').click();
 assert.equal(by('courseRuleError').hidden,true);
 by('courseSpeed').value='max';by('courseStart').click();
 assert.equal(by('courseFields').disabled,true);
 tab('mapsView');drain();tab('challengeView');
 assert.equal(by('coursePause').textContent,'继续');
 by('coursePause').click();drain();
 assert.equal(by('courseFields').disabled,false);
 assert.equal(by('courseReplay').hidden,false);
 const first=data().challenges[0];
 assert.equal(first.config.turrets,12);assert.equal(first.config.overrides.health,1);
 assert.equal(first.rows.length,4);
 assert.equal(by('courseLeaders').children.length,3);
 assert.equal(data().history.length,0);
 by('courseReplay').click();drain();
 assert.match(by('courseState').textContent,/回放结束/);
 assert.equal(data().challenges.length,1);
 change('courseSelect','sync');assert.ok(by('courseDensityField').hidden);
 by('courseStart').click();drain();
 assert.ok(data().challenges[0].rows.every(r=>r.status==='clear'));
 assert.equal(by('courseLeaders').children.length,1);
 change('courseSelect','dodge');by('courseStart').click();by('courseStop').click();drain();
 assert.equal(data().challenges.length,2);
 const clipboard=[],old=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 t.after(()=>{if(old)Object.defineProperty(globalThis,'navigator',old);else delete globalThis.navigator;});
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:s=>clipboard.push(s)}}});
 const timeout=globalThis.setTimeout;
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timeout(fn,ms,...args).unref());
 tab('algorithmsView');await by('copyPrompt').onclick();await by('copyProPrompt').onclick();
 assert.equal(clipboard[0],by('promptText').textContent);assert.doesNotMatch(clipboard[0],/@ricochet-pro/);
 assert.equal(clipboard[1],by('proPromptText').textContent);assert.match(clipboard[1],/@ricochet-pro/);
});

test('a full store leaves the challenge replay available and offers a restorable emergency backup',async t=>{
 const {ids,nav,scheduled,stored}=harness(),by=id=>ids.get(id);
 const timeout=globalThis.setTimeout;
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timeout(fn,ms,...args).unref());
 let blob;
 t.mock.method(URL,'createObjectURL',v=>{blob=v;return 'blob:emergency';});
 await import('../src/app.mjs?courseQuota');
 nav.find(n=>n.dataset.view==='challengeView').click();
 const play=()=>{
  by('courseSpeed').value='max';by('courseStart').click();
  let now=performance.now();
  for(let i=0;scheduled.length&&i<800;i++)scheduled.shift()(now+=90);
  assert.equal(scheduled.length,0);
 };
 play();
 assert.equal(by('courseBackup').hidden,true);
 const before=stored.get('ricochet-lab-v2');
 window.localStorage.setItem=()=>{throw new DOMException('The quota has been exceeded.','QuotaExceededError');};
 play();
 assert.equal(stored.get('ricochet-lab-v2'),before);
 assert.equal(by('courseReplay').hidden,false);
 assert.equal(by('courseBackup').hidden,false);
 assert.match(by('courseState').textContent,/成绩未写入本机/);
 by('courseBackup').click();
 const {validateBackup}=await import('../src/storage.mjs');
 const backup=validateBackup(JSON.parse(await blob.text()));
 assert.equal(backup.challenges.length,2);
 assert.deepEqual(backup.challenges[1],JSON.parse(before).challenges[0]);
});

test('copy fallback uses the selected text, allows retries and downloads both prompt variants and code',async t=>{
 const {ids}=harness(),by=id=>ids.get(id);
 const old=Object.getOwnPropertyDescriptor(globalThis,'navigator'),timeout=globalThis.setTimeout;
 t.after(()=>{if(old)Object.defineProperty(globalThis,'navigator',old);else delete globalThis.navigator;});
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timeout(fn,ms,...args).unref());
 let blob;
 t.mock.method(URL,'createObjectURL',v=>{blob=v;return 'blob:copy';});
 const browser={clipboard:{writeText:async()=>{throw new Error('permission denied');}}};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:browser});
 await import('../src/app.mjs?copyFallback');
 const box=by('copyFallback'),dialog=by('copyDialog');
 let selection='',copied='';
 box.select=()=>{selection=box.value;};
 box.setSelectionRange=(a,b)=>{selection=box.value.slice(a,b);};
 document.execCommand=command=>{
  assert.equal(command,'copy');assert.equal(dialog.open,true);
  copied=selection;return true;
 };
 await by('copyPrompt').onclick();
 assert.equal(copied,by('promptText').textContent);
 assert.ok(!dialog.open);assert.equal(box.value,'');
 delete browser.clipboard;
 document.execCommand=()=>false;
 await by('copyProPrompt').onclick();
 assert.equal(dialog.open,true);
 const pro=by('proPromptText').textContent;
 assert.equal(selection,pro);
 selection='';by('selectCopy').click();assert.equal(selection,pro);
 by('downloadCopy').click();assert.equal(await blob.text(),pro);
 document.execCommand=()=>{throw Error('blocked');};
 await by('retryCopy').onclick();
 assert.equal(dialog.open,true);assert.equal(box.value,pro);
 browser.clipboard={writeText:async text=>{copied=text;}};
 await by('retryCopy').onclick();assert.equal(copied,pro);
 assert.ok(!dialog.open);assert.equal(box.value,'');
 delete browser.clipboard;delete document.execCommand;
 by('source').value='function decide(s){return {moveX:1}}';
 await by('copyCode').onclick();
 assert.ok(dialog.open);
 assert.equal(selection,'```javascript\n'+by('source').value+'\n```');
 by('closeCopy').click();assert.ok(!dialog.open);
 for(const [button,pre] of [['downloadPrompt','promptText'],['downloadProPrompt','proPromptText']]){
  by(button).click();
  assert.equal(await blob.text(),by(pre).textContent);
 }
});
