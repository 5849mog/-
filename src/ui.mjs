export const $=id=>document.getElementById(id);
export const element=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
export const button=(text,fn,cls='')=>{const b=element('button',cls,text);b.onclick=fn;return b;};
export const option=(value,label)=>{const x=element('option','',label);x.value=value;return x;};
export function download(name,text,type='application/json'){const url=URL.createObjectURL(new Blob([text],{type}));const a=element('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export const seatName=(seats,i)=>String(i+1).padStart(2,'0')+' · '+seats[i].name+(seats[i].revision?' v'+seats[i].revision:'');
