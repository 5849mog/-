import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const code=fs.readFileSync(new URL('../src/bot-worker.js',import.meta.url),'utf8');
function worker(){
 const messages=[],self={postMessage:v=>messages.push(v)};vm.runInNewContext(code,{self});return {messages,send:data=>self.onmessage({data})};
}
test('custom algorithm receives state and sends action',()=>{
 const w=worker();w.send({type:'init',source:'function decide(s){return {moveX:s.self.x,fire:true};}'});w.send({type:'decide',requestId:3,state:{self:{x:0.5}}});
 assert.equal(w.messages[0].type,'ready');assert.equal(w.messages[1].requestId,3);assert.equal(w.messages[1].action.moveX,.5);
});
test('invalid source, runtime errors and async algorithms are rejected',()=>{
 const w=worker();w.send({type:'init',source:'const x = 1'});assert.equal(w.messages.at(-1).type,'error');
 w.send({type:'init',source:'function decide(){throw new Error("test")}'});w.send({type:'decide',requestId:1,state:{}});assert.equal(w.messages.at(-1).message,'test');
 w.send({type:'init',source:'async function decide(){}'});w.send({type:'decide',requestId:2,state:{}});assert.equal(w.messages.at(-1).type,'error');
});
