import {$} from './ui.mjs';
import {write} from './hud.mjs';
import {checkSource,locateText,markdownSource} from './algorithm-source.mjs';

export function codeTools(message){
 const source=$('source'),query=$('sourceQuery');
 let lines=1;
 function position(){
  const n=source.selectionStart??0,start=source.value.lastIndexOf('\n',n-1);
  const line=source.value.slice(0,n).split('\n').length;
  write($('cursorInfo'),'行 '+line+' / '+lines+' · 列 '+Math.max(1,n-start));
 }
 function refresh(){
  lines=source.value.split('\n').length;
  $('sourceLine').max=String(lines);
  write($('codeSize'),source.value.length.toLocaleString()+' 字符');
  position();
 }
 function select(start,end,line){
  source.focus();source.setSelectionRange(start,end);
  const step=parseFloat(getComputedStyle(source).lineHeight)||22;
  source.scrollTop=Math.max(0,(line-1)*step-source.clientHeight/3);position();
 }
 function find(reverse){
  const m=locateText(source.value,query.value,reverse?source.selectionStart:source.selectionEnd,reverse);
  if(!m)return message(query.value?'没有找到匹配的内容。':'请先输入要查找的内容。',true);
  select(m.start,m.end,m.line);message('已定位到第 '+m.line+' 行。');
 }
 $('sourceNext').onclick=()=>find(false);$('sourcePrev').onclick=()=>find(true);
 query.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();find(e.shiftKey);}};
 $('gotoLine').onclick=()=>{
  const line=Number($('sourceLine').value);
  if(!Number.isInteger(line)||line<1||line>lines)return message('请输入 1 到 '+lines+' 的行号。',true);
  const rows=source.value.split('\n'),start=rows.slice(0,line-1).reduce((n,s)=>n+s.length+1,0);
  select(start,start+rows[line-1].length,line);
 };
 $('sourceLine').onkeydown=e=>{if(e.key==='Enter')$('gotoLine').click();};
 $('checkCode').onclick=()=>{
  try{checkSource(source.value);message('语法检查通过。试运行可以进一步检查返回值和耗时。');}
  catch(e){message(e.message,true);}
 };
 $('copyCode').onclick=async()=>{
  try{
   const text=markdownSource(source.value);
   try{await navigator.clipboard.writeText(text);message('已复制 JavaScript 代码块。');}
   catch{const box=$('copyFallback');box.hidden=false;box.value=text;box.focus();box.select();message('请从已选中的代码块手动复制。');}
  }catch(e){message(e.message,true);}
 };
 $('copyFallback').onblur=()=>{$('copyFallback').hidden=true;$('copyFallback').value='';};
 $('wrapSource').onchange=()=>{source.wrap=$('wrapSource').value;};
 for(const key of ['keyup','click','select'])source.addEventListener(key,position);
 source.addEventListener('input',refresh);
 return refresh;
}
