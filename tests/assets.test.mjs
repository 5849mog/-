import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pageForRelease} from '../scripts/sync-assets.mjs';
import {checkSource,extractSource} from '../src/algorithm-source.mjs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
test('all browser imports use the same release even on a GitHub project subpath',()=>{
 const html=read('index.html'),version=JSON.parse(read('package.json')).version;
 assert.equal(pageForRelease(html),html,'Run npm run sync-assets after changing modules or version');
 const base='https://example.org/-/';
 const url=path=>new URL(path,base).href;
 const {imports}=JSON.parse(html.match(/<script type="importmap">([\s\S]+?)<\/script>/)[1]);
 const map=new Map(Object.entries(imports).map(([key,target])=>[url(key),url(target)]));
 const entry=url(html.match(/import\('(.+?app\.mjs\?[^']+)'\)/)[1]);
 const visited=new Set();
 function visit(resource){
  if(visited.has(resource))return;
  visited.add(resource);
  const asset=new URL(resource);
  assert.equal(asset.search,'?v='+version);
  const source=read(asset.pathname.slice(3));
  for(const [,path] of source.matchAll(/\bfrom\s*['"](\.\.?\/[^'"]+\.mjs)['"]/g)){
   const absolute=new URL(path,resource).href;
   assert.ok(map.has(absolute),absolute);
   visit(map.get(absolute));
  }
 }
 visit(entry);
 assert.ok(visited.has(url('./src/storage.mjs?v='+version)));
 assert.ok(visited.has(url('./src/replay-view.mjs?v='+version)));
});
test('custom scripts accept JS fences with tildes or longer backticks and explain incomplete blocks',()=>{
 const js='function decide(){return {}}';
 for(const marker of ['~~~','````','```']){
  assert.equal(checkSource('说明\r\n'+marker+'javascript\r\n'+js+'\r\n'+marker+'\r\n说明'),js);
  assert.throws(()=>extractSource(marker+'js\n'+js),/没有闭合/);
 }
 assert.throws(()=>checkSource('function decide( {'),/自定义 AI 语法错误/);
 assert.throws(()=>checkSource('~~~js\n~~~'),/请先输入/);
 assert.doesNotThrow(()=>checkSource('throw Error("must not execute");'+js));
});
