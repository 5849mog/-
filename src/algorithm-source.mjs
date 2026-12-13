/** Accept raw JS or one Markdown code block with optional surrounding prose. */
export function extractSource(value){
 const text=String(value??'').replace(/^\uFEFF/,'').trim();
 const marker=/^[ \t]*(\x60{3,}|~{3,})([^\r\n]*)$/gm;
 let opening=null,source;
 for(const m of text.matchAll(marker)){
  const fence=m[1],lang=m[2].trim();
  if(!opening){
   if(source!==undefined)throw new Error('检测到多个代码块，请只保留一个完整的 JS 代码块');
   opening={fence,lang,start:m.index+m[0].length};
  }else if(!lang&&fence[0]===opening.fence[0]&&fence.length>=opening.fence.length){
   if(!/^(?:javascript|js|mjs)?$/i.test(opening.lang))throw new Error('请选择 JavaScript 代码块');
   source=text.slice(opening.start,m.index).trim();
   opening=null;
  }
 }
 if(opening)throw new Error('Markdown 代码块没有闭合，请复制完整代码块，或只粘贴其中的 JavaScript。');
 return source??text;
}

// Compile the same strict function body as the Worker without running user code.
export function checkSource(value){
 const source=extractSource(value);
 if(!source)throw new Error('请先输入代码');
 try{
  new Function('"use strict";\n'+source+'\n;return typeof decide==="function"?decide:null;');
 }catch(error){
  if(!(error instanceof SyntaxError))throw error;
  const line=Number(error.lineNumber??error.line)-3;
  const where=Number.isInteger(line)&&line>=1&&line<=source.split(/\r?\n/).length?'（约第 '+line+' 行）':'';
  throw new Error('自定义 AI 语法错误'+where+' · '+error.message);
 }
 if(!/\bdecide\b/.test(source))throw new Error('需定义同步 decide(state) 函数');
 return source;
}
export function csvRows(rows){
 const escape=v=>{let s=String(v??'');if(typeof v==='string'&&/^[\s]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 return '\uFEFF'+rows.map(row=>row.map(escape).join(',')).join('\r\n');
}

// Keep the outer fence longer than any backtick run inside the code.
export function markdownSource(value){
 const code=extractSource(value);
 if(!code)throw new Error('请先输入代码');
 let size=3;
 for(const m of code.matchAll(/\x60+/g))size=Math.max(size,m[0].length+1);
 const fence=String.fromCharCode(96).repeat(size);
 return fence+'javascript\n'+code+'\n'+fence;
}
export function locateText(code,query,from,reverse=false){
 if(!query)return null;
 const last=reverse?code.lastIndexOf(query):code.indexOf(query);
 if(last<0)return null;
 const hit=reverse?(from<=0?-1:code.lastIndexOf(query,from-1)):code.indexOf(query,from);
 const start=hit<0?last:hit;
 return {start,end:start+query.length,line:code.slice(0,start).split('\n').length};
}
