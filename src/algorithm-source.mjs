/** Accept raw JS or exactly one Markdown JS fence, even with surrounding prose. */
export function extractSource(value){
 const text=String(value??'').replace(/^\uFEFF/,'').trim();
 const fences=[...text.matchAll(/^\s*\x60{3}([^\r\n]*)\r?\n([\s\S]*?)\r?\n\s*\x60{3}[ \t]*$/gm)];
 if(fences.length>1)throw new Error('检测到多个代码块，请只保留一个完整的 JS 代码块');
 if(fences.length===1){
  if(!/^(?:javascript|js|mjs)?$/i.test(fences[0][1].trim()))throw new Error('请选择 JavaScript 代码块');
  return fences[0][2].trim();
 }
 return text;
}
export function csvRows(rows){
 const escape=v=>{let s=String(v??'');if(typeof v==='string'&&/^[\s]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 return '\uFEFF'+rows.map(row=>row.map(escape).join(',')).join('\r\n');
}
