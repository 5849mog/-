/* Custom algorithms run off the UI thread. This is NOT a security sandbox. */
let decide=null;
self.onmessage=({data})=>{
  const {type,requestId}=data;
  try {
    if(type==='init'){
      decide=new Function('"use strict";\n'+data.source+'\n;return typeof decide==="function"?decide:null;')();
      if(typeof decide!=='function')throw new Error('请定义 function decide(state)');
      self.postMessage({type:'ready'});
    }else if(type==='decide'){
      if(!decide)throw new Error('算法未初始化');
      const result=decide(data.state);
      if(result&&typeof result.then==='function')throw new Error('decide 必须同步返回');
      if(!result||typeof result!=='object'||Array.isArray(result))throw new Error('decide 必须返回动作对象');
      // Transfer only the four primitive action fields, not arbitrary objects.
      const finite=v=>typeof v==='number'&&Number.isFinite(v);
      const clamp=v=>Math.max(-1,Math.min(1,v));
      let x=finite(result.moveX)?clamp(result.moveX):0,y=finite(result.moveY)?clamp(result.moveY):0;
      const length=Math.hypot(x,y);if(length>1){x/=length;y/=length;}
      self.postMessage({type:'action',requestId,action:{moveX:x,moveY:y,aim:finite(result.aim)?Math.atan2(Math.sin(result.aim),Math.cos(result.aim)):null,fire:result.fire===true,...(typeof result.message==='string'?{message:result.message.slice(0,32)}:{})}});
    }
  }catch(error){self.postMessage({type:'error',requestId,message:String(error?.message||error).slice(0,300)});}
};
