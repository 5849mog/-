/** Original map presets and strict custom-map validation. */
const rect=(x,y,w,h)=>({x,y,w,h});
const corners=(w,h)=>[{x:82,y:100},{x:w-82,y:h-100},{x:w-82,y:100},{x:82,y:h-100},{x:w/2,y:36}];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const isNumber=v=>typeof v==='number'&&Number.isFinite(v);
export const PRESETS=[
 {id:'classic',name:'交叉火线',description:'紧凑型 · 960 × 600 · 随种子变化',width:960,height:600,spawns:corners(960,600),walls:[rect(220,110,34,150),rect(706,340,34,150),rect(220,368,136,30),rect(604,202,136,30),rect(461,252,38,96)]},
 {id:'depot',name:'环形仓库',description:'中大型 · 1280 × 800 · 多条侧翼通道',width:1280,height:800,spawns:corners(1280,800),walls:[rect(250,160,180,35),rect(850,605,180,35),rect(440,235,35,135),rect(805,430,35,135),rect(250,445,35,120),rect(995,235,35,120),rect(575,360,130,80),rect(440,605,150,35),rect(690,160,150,35)]},
 {id:'maze',name:'迷雾走廊',description:'大型 · 1600 × 1000 · 复杂折线路径',width:1600,height:1000,spawns:corners(1600,1000),walls:[rect(230,150,35,280),rect(1335,570,35,280),rect(230,570,240,35),rect(1130,395,240,35),rect(440,230,290,35),rect(870,735,290,35),rect(660,370,35,270),rect(905,360,35,270),rect(380,800,200,35),rect(1020,165,200,35),rect(760,120,80,95),rect(760,785,80,95)]},
 {id:'expanse',name:'巨型要塞',description:'超大型 · 2000 × 1200 · 远程交战',width:2000,height:1200,spawns:corners(2000,1200),walls:[rect(310,200,260,40),rect(1430,960,260,40),rect(310,760,40,250),rect(1650,190,40,250),rect(650,330,40,200),rect(1310,670,40,200),rect(810,245,380,40),rect(810,915,380,40),rect(865,475,270,40),rect(865,685,270,40),rect(600,590,100,35),rect(1300,575,100,35),rect(990,520,20,160),rect(450,520,40,160),rect(1510,520,40,160)]}
];
export function validateMap(raw,{radius=17}={}){
 if(!raw||typeof raw!=='object')throw new Error('地图必须是对象');
 const {width,height}=raw;
 if(!Number.isInteger(width)||width<640||width>2400||!Number.isInteger(height)||height<400||height>1600)throw new Error('地图尺寸需为整数：宽 640–2400，高 400–1600');
 if(!Array.isArray(raw.walls)||raw.walls.length>60)throw new Error('障碍物最多 60 个');
 const walls=raw.walls.map((v,i)=>{
  if(!v||!['x','y','w','h'].every(k=>isNumber(v[k]))||v.w<12||v.h<12||v.x<0||v.y<0||v.x+v.w>width||v.y+v.h>height)throw new Error('障碍 '+(i+1)+' 超出边界或小于 12 单位');
  return {x:v.x,y:v.y,w:v.w,h:v.h};
 });
 if(!Array.isArray(raw.spawns)||raw.spawns.length<2)throw new Error('至少需要 2 个出生点');
 const spawns=raw.spawns.map((p,i)=>{
  const pad=radius+12;
  if(!p||!isNumber(p.x)||!isNumber(p.y)||p.x<pad||p.y<pad||p.x>width-pad||p.y>height-pad)throw new Error('出生点 '+(i+1)+' 距边界太近');
  if(walls.some(w=>Math.hypot(p.x-clamp(p.x,w.x,w.x+w.w),p.y-clamp(p.y,w.y,w.y+w.h))<pad))throw new Error('出生点 '+(i+1)+' 距障碍太近');
  return {x:p.x,y:p.y};
 });
 for(let i=0;i<spawns.length;i++)for(let j=0;j<i;j++)if(Math.hypot(spawns[i].x-spawns[j].x,spawns[i].y-spawns[j].y)<radius*2+30)throw new Error('出生点 '+(i+1)+' 与 '+(j+1)+' 太近');
 return {name:String(raw.name||'自定义地图').trim().slice(0,60)||'自定义地图',width,height,walls,spawns};
}
export function blankMap(width=1280,height=800){return {name:'新地图',width,height,walls:[],spawns:corners(width,height)};}
export function presetMap(id){const p=PRESETS.find(m=>m.id===id)||PRESETS[0];return validateMap(p);}
