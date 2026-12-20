import {$,download} from './ui.mjs';

// Start the native write directly in the click handler. A permission query
// beforehand can consume the user gesture, especially on mobile.
export async function copyText(text,label,filename,success){
 try{
  await navigator.clipboard.writeText(text);
 }catch{
  // Use a real, visible field so the same selection remains usable if the
  // browser blocks both programmatic methods. Never hide it on blur.
  const dialog=$('copyDialog'),box=$('copyFallback'),hint=$('copyHint');
  const select=()=>{
   box.focus({preventScroll:true});
   box.select();
   box.setSelectionRange?.(0,box.value.length);
  };
  const attempt=()=>{
   select();
   try{if(document.execCommand?.('copy')===true)return true;}catch{}
   return false;
  };
  $('copyTitle').textContent=label;
  box.value=text;
  hint.textContent='自动复制受限。可按 Ctrl+C 或 ⌘C 复制，手机上长按选区选择「复制」。';
  $('selectCopy').onclick=select;
  $('downloadCopy').onclick=()=>download(filename,text,'text/plain;charset=utf-8');
  $('closeCopy').onclick=()=>dialog.close();
  $('retryCopy').onclick=async()=>{
   // A new click gives the selection method a fresh user activation.
   if(!attempt()){
    try{await navigator.clipboard.writeText(text);}
    catch{
     if(dialog.open&&box.value===text){
      select();hint.textContent='仍无法自动复制。请手动复制选区，或下载完整文本。';
     }
     return;
    }
   }
   if(dialog.open&&box.value===text){dialog.close();success();}
  };
  dialog.onclose=()=>{
   if(dialog.open)return;
   box.value='';
   $('retryCopy').onclick=$('downloadCopy').onclick=null;
  };
  if(!dialog.open)dialog.showModal();
  if(!attempt())return;
  dialog.close();
 }
 success();
}
