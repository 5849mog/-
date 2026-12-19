// A single silent AVC track. Baseline profile has no B-frame reordering.
// File times come from the simulated frame number, never the render speed.
const fps=30,width=1280,height=720;
const config={codec:'avc1.42001f',avc:{format:'avc'},width,height,framerate:fps,
 bitrate:5_000_000,latencyMode:'realtime'};
const bytes=n=>new Uint8Array(n);
const u16=n=>Uint8Array.of(n>>>8,n);
const u32=n=>Uint8Array.of(n>>>24,n>>>16,n>>>8,n);
const table=values=>{
 const data=new DataView(new ArrayBuffer(values.length*4));
 values.forEach((v,i)=>data.setUint32(i*4,v));
 return data;
};
function box(type,...parts){
 const body=new Blob([type,...parts]);
 return new Blob([u32(body.size+4),body]);
}
const full=(type,flags,...parts)=>box(type,u32(flags),...parts);
const matrix=table([65536,0,0,0,65536,0,0,0,1<<30]);

export function packMP4(parts,keys,description,sizes=parts.map(f=>f.byteLength)){
 const n=sizes.length;
 if(!n||keys[0]!==1||!description?.byteLength)throw Error('未收到完整的视频编码数据。');
 const ftyp=box('ftyp','isom',u32(512),'isomiso2avc1mp41');
 const avc1=box('avc1',bytes(6),u16(1),bytes(16),u16(width),u16(height),
  u32(72<<16),u32(72<<16),bytes(4),u16(1),bytes(32),u16(24),u16(65535),box('avcC',description));
 // All samples are in a single contiguous chunk with one fixed frame duration.
 const stsd=full('stsd',0,u32(1),avc1);
 const stts=full('stts',0,table([1,n,1]));
 const stss=full('stss',0,u32(keys.length),table(keys));
 const stsc=full('stsc',0,table([1,1,n,1]));
 const stsz=full('stsz',0,u32(0),u32(n),table(sizes));
 const mvhd=full('mvhd',0,bytes(8),u32(fps),u32(n),u32(65536),u16(256),bytes(10),matrix,bytes(24),u32(2));
 const tkhd=full('tkhd',7,bytes(8),u32(1),bytes(4),u32(n),bytes(16),matrix,u32(width<<16),u32(height<<16));
 const mdhd=full('mdhd',0,bytes(8),u32(fps),u32(n),u16(0x55c4),u16(0));
 const hdlr=full('hdlr',0,bytes(4),'vide',bytes(12),'VideoHandler\0');
 const dinf=box('dinf',full('dref',0,u32(1),full('url ',1)));
 function movie(offset){
  const stbl=box('stbl',stsd,stts,stss,stsc,stsz,full('stco',0,u32(1),u32(offset)));
  const minf=box('minf',full('vmhd',1,bytes(8)),dinf,stbl);
  return box('moov',mvhd,box('trak',tkhd,box('mdia',mdhd,hdlr,minf)));
 }
 const data=new Blob(parts);
 if(data.size>0xffffffff-8)throw Error('视频过大，请分局或分段导出。');
 const moov=movie(ftyp.size+movie(0).size+8);
 return new Blob([ftyp,moov,box('mdat',data)],{type:'video/mp4'});
}

export async function avcWriter(canvas){
 if(!globalThis.VideoEncoder?.isConfigSupported||!globalThis.VideoFrame)return null;
 // Give completed batches to browser-managed Blob storage instead of
 // retaining a typed array per frame on the JS heap for an entire match.
 const parts=[],frames=[],sizes=[],keys=[];
 let description,error,last=-1,submitted=0,pendingBytes=0;
 function flushFrames(){
  if(!frames.length)return;
  parts.push(new Blob(frames));frames.length=0;pendingBytes=0;
 }
 const encoderConfig=await VideoEncoder.isConfigSupported(config).catch(()=>null);
 if(!encoderConfig?.supported)return null;
 const encoder=new VideoEncoder({
  output(chunk,meta){
   if(chunk.timestamp<=last)error=Error('编码器返回了乱序画面。');
   last=chunk.timestamp;
   if(meta?.decoderConfig?.description)description??=meta.decoderConfig.description;
   const data=bytes(chunk.byteLength);
   chunk.copyTo(data);frames.push(data);
   sizes.push(data.byteLength);pendingBytes+=data.byteLength;
   if(chunk.type==='key')keys.push(sizes.length);
   if(pendingBytes>=2*1024*1024)flushFrames();
  },
  error(e){error=e;}
 });
 try{encoder.configure(config);}
 catch{if(encoder.state!=='closed')encoder.close();return null;}
 return {
  step:1000/fps,
  get busy(){return !error&&encoder.encodeQueueSize>=4;},
  write(first){
   if(error)throw error;
   const timestamp=Math.round(submitted*1e6/fps),frame=new VideoFrame(canvas,{timestamp});
   try{encoder.encode(frame,{keyFrame:first||submitted%(fps*2)===0});submitted++;}
   finally{frame.close();}
  },
  async finish(){
   await encoder.flush();
   if(error)throw error;
   if(sizes.length!==submitted)throw Error('编码缺帧，请尝试其他视频格式。');
   flushFrames();
   return packMP4(parts,keys,description,sizes);
  },
  close(){if(encoder.state!=='closed')encoder.close();}
 };
}
