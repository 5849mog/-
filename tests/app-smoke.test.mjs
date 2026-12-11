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
  constructor(tag='div',dataset={}){this.tagName=tag.toUpperCase();this.dataset=dataset;this.children=[];this.style={};this.value='';this.textContent='';this.disabled=false;this.hidden=false;this.width=960;this.height=600;this.clientWidth=960;this.firstChild={textContent:''};this.classList={toggle:noOp,add:noOp,remove:noOp};this.parts=new Map();}
  get options(){return this.tagName==='SELECT'?this.children:undefined;}
  get lastChild(){return this.children.at(-1);}
  append(...items){this.children.push(...items);}
  prepend(...items){this.children.unshift(...items);}
  replaceChildren(...items){this.children=items;}
  remove(){for(const node of ids.values()){node.children=node.children.filter(n=>n!==this);}}
  addEventListener(){}
  setAttribute(){}
  focus(){}
  getContext(){return context;}
  getBoundingClientRect(){return {left:0,top:0,width:960,height:600};}
  querySelectorAll(sel){return sel==='button'?this.children:[];}
  querySelector(sel){if(!this.parts.has(sel))this.parts.set(sel,new Node());return this.parts.get(sel);}
 }
 for(const m of html.matchAll(/<([\w-]+)\b[^>]*\bid="([^"]+)"[^>]*>/g)){
  const node=new Node(m[1]),value=m[0].match(/\bvalue="([^"]*)"/);if(value)node.value=value[1];ids.set(m[2],node);
 }
 for(const m of html.matchAll(/<select\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){
  const select=ids.get(m[1]);
  for(const opt of m[2].matchAll(/<option\b[^>]*\bvalue="([^"]+)"[^>]*>/g)){const n=new Node('option');n.value=opt[1];select.append(n);if(!select.value||opt[0].includes('selected'))select.value=n.value;}
 }
 for(const key of ['count','tool'])for(const m of html.matchAll(new RegExp('<button[^>]*data-'+key+'="([^"]+)"[^>]*>','g')))ids.get(key==='count'?'countTabs':'mapTools').append(new Node('button',{[key]:m[1]}));
 const nav=[...html.matchAll(/<button[^>]*data-view="([^"]+)"[^>]*>/g)].map(m=>new Node('button',{view:m[1]}));
 const go=[...html.matchAll(/<button[^>]*data-go="([^"]+)"[^>]*>/g)].map(m=>new Node('button',{go:m[1]}));
 globalThis.document={getElementById:k=>ids.get(k),createElement:tag=>new Node(tag),querySelectorAll:sel=>sel==='[data-view]'?nav:sel==='[data-go]'?go:sel==='.view'?nav.map(n=>ids.get(n.dataset.view)):[],body:new Node('body'),addEventListener:noOp,hidden:false};
 globalThis.window={localStorage:{getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)},addEventListener:noOp};
 globalThis.requestAnimationFrame=fn=>scheduled.push(fn);
 const realTimeout=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...args)=>{const t=realTimeout(fn,ms,...args);t.unref?.();return t;};
 return {ids,scheduled,stored,nav};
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
 nav.find(n=>n.dataset.view==='historyView').onclick();assert.ok(by('historyList').children.length===3);
 nav.find(n=>n.dataset.view==='arenaView').onclick();by('start').onclick();by('stop').onclick();
 assert.equal(by('start').disabled,false);assert.equal(JSON.parse(stored.get('ricochet-lab-v2')).history.length,3);
});
