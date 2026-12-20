// Only the localStorage value is packed. An unquoted prefix makes older
// clients reject it as unreadable instead of overwriting it as an empty library.
const prefix='RLZ1:',maxBytes=32*1024*1024,windowSize=32768;
export const isPacked=text=>text?.startsWith(prefix)===true;

// LZ-style references over UTF-8. One UTF-16 unit per literal byte (32..287),
// or two per match (287 + backward distance, 32 + length). No surrogate units.
export function packLocal(text){
 if(text.length>maxBytes)return text;
 const bytes=new TextEncoder().encode(text);
 if(bytes.length>maxBytes)return text;
 const last=new Int32Array(65536).fill(-1);
 const units=new Uint16Array(8192),parts=[prefix,bytes.length,':'];
 let n=0;
 for(let i=0;i<bytes.length;){
  if(n>=units.length-1){parts.push(String.fromCharCode(...units.subarray(0,n)));n=0;}
  if(i+3<bytes.length){
   const word=bytes[i]|bytes[i+1]<<8|bytes[i+2]<<16|bytes[i+3]<<24;
   const key=Math.imul(word,0x9e3779b1)>>>16;
   const prev=last[key],distance=i-prev;
   last[key]=i;
   if(prev>=0&&distance<=windowSize){
    const limit=Math.min(windowSize,bytes.length-i);
    let length=0;
    while(length<limit&&bytes[prev+length]===bytes[i+length])length++;
    if(length>=4){
     units[n++]=287+distance;units[n++]=32+length;
     i+=length;continue;
    }
   }
  }
  units[n++]=32+bytes[i++];
 }
 parts.push(String.fromCharCode(...units.subarray(0,n)));
 const packed=parts.join('');
 return packed.length<text.length?packed:text;
}

export function unpackLocal(text){
 if(!isPacked(text))return text;
 const start=text.indexOf(':',prefix.length)+1;
 const size=Number(text.slice(prefix.length,start-1));
 const invalid=()=>{throw Error('本地压缩存档损坏');};
 if(!start||!Number.isInteger(size)||size<1||size>maxBytes)invalid();
 const bytes=new Uint8Array(size);
 let n=0;
 for(let i=start;i<text.length;i++){
  const code=text.charCodeAt(i);
  if(code<32||n>=size)invalid();
  if(code<=287){bytes[n++]=code-32;continue;}
  const distance=code-287,length=text.charCodeAt(++i)-32;
  if(distance>windowSize||distance>n||!(length>=4&&length<=windowSize)||n+length>size)invalid();
  // Copies may overlap, e.g. a long run of a repeated action.
  for(let j=0;j<length;j++){bytes[n]=bytes[n-distance];n++;}
 }
 if(n!==size)invalid();
 return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
