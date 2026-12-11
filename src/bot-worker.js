/* Custom algorithms execute off the UI thread. Not a security sandbox. */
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
      self.postMessage({type:'action',requestId,action:result});
    }
  }catch(error){self.postMessage({type:'error',requestId,message:String(error.message||error).slice(0,300)});}
};
