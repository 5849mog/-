export function versionOf(a){
 return {revision:a.revision??1,source:a.source,updated:a.updated,games:a.games,wins:a.wins};
}
export function versionsOf(a){
 return [versionOf(a),...(a.versions||[])].sort((x,y)=>y.revision-x.revision);
}
export function validVersions(a){
 if(!('versions' in a)&&!('revision' in a))return true;
 if(!Array.isArray(a.versions)||!Number.isSafeInteger(a.revision)||a.revision<1)return false;
 const ids=new Set([a.revision]);
 for(const v of a.versions){
  if(!v||!Number.isSafeInteger(v.revision)||v.revision<1||ids.has(v.revision)||
    typeof v.source!=='string'||!v.source.trim()||v.source.length>262144||
    !Number.isFinite(v.updated)||v.updated<=0||![v.games,v.wins].every(n=>Number.isSafeInteger(n)&&n>=0)||v.wins>v.games)return false;
  ids.add(v.revision);
 }
 return ids.size===a.versions.length+1&&[...ids].every(n=>n<=ids.size);
}
export function updatedVersion(old,row){
 if(!old||old.source===row.source)return row;
 return {...row,revision:(old.versions?.length||0)+2,versions:versionsOf(old),games:0,wins:0};
}
export function switchVersion(a,id){
 const versions=versionsOf(a),chosen=versions.find(v=>v.revision===id);
 if(!chosen)throw new Error('找不到这个版本');
 return {...a,...chosen,versions:versions.filter(v=>v!==chosen)};
}
export function credit(a,seats,winner){
 const counts=new Map(),key='custom:'+a.id;
 for(const s of seats)if(s.key===key)counts.set(s.revision??1,(counts.get(s.revision??1)||0)+1);
 const won=winner!==null&&seats[winner].key===key?(seats[winner].revision??1):0;
 const add=v=>({...v,games:v.games+(counts.get(v.revision??1)||0),wins:v.wins+Number(won===(v.revision??1))});
 const next=add(a);
 if(a.versions)next.versions=a.versions.map(add);
 return next;
}
// Trim unchanged ends and bound the LCS table for large generated programs.
export function diffLines(before,after){
 const a=before.split(/\r?\n/),b=after.split(/\r?\n/),out=[];
 let i=0,j=0,m=a.length,n=b.length;
 while(i<m&&j<n&&a[i]===b[j]){out.push([' ',a[i++]]);j++;}
 while(m>i&&n>j&&a[m-1]===b[n-1]){m--;n--;}
 const width=n-j+1,size=width*(m-i+1);
 if(size<=1000000){
  const d=new Uint32Array(size),idx=(x,y)=>(m-x)*width+n-y;
  for(let x=m-1;x>=i;x--)for(let y=n-1;y>=j;y--){
   const k=idx(x,y);
   d[k]=a[x]===b[y]?1+d[k-width-1]:Math.max(d[k-width],d[k-1]);
  }
  while(i<m&&j<n){
   if(a[i]===b[j]){out.push([' ',a[i++]]);j++;}
   else if(d[idx(i+1,j)]>=d[idx(i,j+1)])out.push(['-',a[i++]]);
   else out.push(['+',b[j++]]);
  }
 }
 while(i<m)out.push(['-',a[i++]]);
 while(j<n)out.push(['+',b[j++]]);
 while(i<a.length)out.push([' ',a[i++]]);
 return out;
}

// Only lineup settings use a pinned reference. Reports and ratings always
// receive the canonical algorithm key and a separate, resolved revision.
export const pinVersion=(id,revision)=>'pin:'+revision+':'+id;
export function customKey(ref){
 if(typeof ref!=='string')return null;
 if(ref.startsWith('custom:'))return ref;
 const pin=/^pin:([1-9]\d*):([\s\S]+)$/.exec(ref);
 return pin?'custom:'+pin[2]:null;
}
export function resolveVersion(ref,algorithms){
 const key=customKey(ref);
 if(!key)return null;
 const a=algorithms.find(row=>row.id===key.slice(7));
 if(!a)return null;
 const current=a.revision??1;
 const revision=ref===key?current:Number(ref.split(':',2)[1]);
 const version=revision===current?a:a.versions?.find(v=>v.revision===revision);
 return version?{key,kind:'custom',name:a.name,source:version.source,revision,versioned:!!a.versions?.length||key!==ref}:null;
}
