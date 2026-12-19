// Persist plain data only. A missing competition is the original v2 ruleset.
// Unmarked non-classic archives were recorded with the original settlement rules.
export const SETTLEMENT_VERSION=2;
export const OVERTIME_SECONDS=10;
export const DEFAULT_ROUND_TIME=95;
export const resourceDensities=[[.25,'极低'],[.5,'低'],[1,'标准'],[2,'高'],[4,'极高']];
// The standard setting preserves the original spawn attempts and PRNG order.
// Natural spawns stop at 48 at most, leaving room for dropped cargo.
export function resourceSupply(players,density=1){
 const base=Math.min(24,Math.max(4,players*2));
 return {initial:Math.min(48,Math.round(base*density)),interval:120/density,limit:Math.min(48,48*density)};
}
// Save 0 in JSON. Only live clock and duration calculations use Infinity.
export const validRoundTime=seconds=>[0,30,60,DEFAULT_ROUND_TIME,150].includes(seconds);
export const roundLimit=seconds=>seconds===0?Infinity:seconds;
export const maxRoundTicks=(seconds,c)=>(roundLimit(seconds)+(c?.target?OVERTIME_SECONDS:0))*60;
export function matchFinished(mode,version,wins,round,rules){
 return wins>=rules.roundsToWin||round>=rules.maxRounds||mode==='survival'||
  (version===1&&mode!=='classic'&&rules.roundsToWin===1);
}
export const scoreText=value=>String(Number(value.toFixed(2)));
export const modes={
 classic:{name:'经典歼灭',help:'2 人以上 · 最后存活者胜。',timed:'到时比剩余生命。'},
 control:{name:'据点争夺',help:'2–6 人 · 独占 2 秒夺点，每秒 1 分。敌方进入即停分。',target:25,teams:true},
 zone:{name:'动态缩圈',help:'2 人以上 · 虚线预告下一圈，圈外累计 2 秒扣 1 HP。坚持到最后。'},
 team:{name:'团队竞技',help:'推荐 4 人以上 · 队友免伤。最后一队获胜。',timed:'到时比全队剩余生命。',required:true},
 respawn:{name:'无限复活',help:'2 人以上 · 每淘汰一名对手得 1 分，出局后自动归场。',target:8},
 crown:{name:'王冠争夺',help:'推荐 3–6 人 · 靠近拾取，持冠每秒 1 分，出局掉落。',target:25,teams:true},
 resource:{name:'资源争夺',help:'2–8 人 · 收集晶体，回到己方基地交付。出局掉落。',target:15,teams:true},
 domination:{name:'多据点统治',help:'推荐 4 人以上 · 各点独立占领，每点每秒 1 分，可分队协作。',target:50,teams:true},
 survival:{name:'极限生存',help:'1 人或多人合作 · 离开红色预警区，躲过逐波加快的冲击。',timed:'至少一人坚持到终点即通关。',untimed:'不限时，持续挑战至全员出局。'},
 relay:{name:'AI 接力赛',help:'推荐 6 席 · 各队按席号依次登场，胜者保留状态。全队耗尽出局。',timed:'到时比剩余总生命。',required:true}
};
export const modeName=c=>modes[c?.mode??'classic'].name;
export const modeSummary=c=>modeName(c)+(c?.mode==='resource'?' · 密度 '+(c.density??1)+'×':'');
export const teamName=(c,id)=>c.teams?'队 '+(id+1):(id+1)+' 号';
export const side=(c,i)=>c?.teams?.[i]??(c?.mode==='survival'?0:i);
export const won=(c,i,winner)=>winner!=null&&side(c,i)===side(c,winner);
export function resultText(c,winner,fallback){
 if(c?.mode==='survival')return winner===null?'挑战结束':'生存通关';
 if(winner===null)return '平局';
 return (c?.teams?teamName(c,side(c,winner)):fallback)+' 获胜';
}
export function competition(input,n){
 if(!input||input.mode==='classic')return null;
 const {mode}=input;
 if(!Object.hasOwn(modes,mode))throw Error('未知竞技模式');
 const spec=modes[mode],out={mode};
 const number=(k,d,max)=>{
  const v=input[k]??d;
  if(!Number.isInteger(v)||v<1||v>max)throw Error('模式参数超出范围');
  out[k]=v;
 };
 if(spec.target){number('target',spec.target,999);number('delay',3,10);}
 if(mode==='domination')number('points',3,5);
 if(mode==='resource'){
  number('capacity',5,20);
  out.density=input.density===undefined?1:input.density;
  if(!resourceDensities.some(([v])=>v===out.density))throw Error('请选择有效的资源密度。');
 }
 if(spec.required||spec.teams&&input.teams){
  const teams=input.teams??Array.from({length:n},(_,i)=>i%2);
  if(!Array.isArray(teams)||teams.length!==n||teams.some(v=>!Number.isInteger(v)||v<0||v>=n)||
    new Set(teams).size<2)throw Error('至少需要两支有成员的队伍，请调整分队。');
  out.teams=teams.slice();
  if(input.radio===true)out.radio=true;
 }
 return out;
}
export function validCompetition(c,n){
 try{
  const normalized=competition(c,n);
  // Historical replays and saved lineups omit density. Keep their JSON intact.
  if(normalized?.mode==='resource'&&!Object.hasOwn(c,'density'))delete normalized.density;
  return !!normalized&&Object.keys(c).length===Object.keys(normalized).length&&
   Object.entries(normalized).every(([k,v])=>Array.isArray(v)?v.every((x,i)=>x===c[k][i]):v===c[k]);
 }catch{return false;}
}
export const statsByMode={
 control:['captures','control','support','points'],domination:['captures','control','support','points'],
 crown:['pickups','held','longest','points'],resource:['collected','delivered','lost','trips'],
 team:['assists','alive'],zone:['alive','inside','outside','place'],
 respawn:['points','streak','deaths'],relay:['entries','streak','remaining','alive'],
 survival:['alive','waves','wave']
};
export const labels={
 captures:'参与夺点',control:'控制秒数',support:'占领贡献秒',points:'个人积分',objectivePoints:'个人积分',pickups:'拾冠',
 held:'持冠秒数',longest:'最长持冠秒',collected:'收集量',delivered:'交付量',lost:'丢失量',trips:'交付次数',
 assists:'助攻',alive:'存活秒数',inside:'圈内秒数',outside:'圈外秒数',place:'最终名次',
 streak:'最高连杀',deaths:'出局次数',entries:'登场次数',remaining:'剩余成员',waves:'完成波次',wave:'最高波次'
};

export function validBook(book){
 return book&&Object.hasOwn(modes,book.active)&&book.pages&&Object.hasOwn(book.pages,book.active)&&typeof book.pages==='object'&&!Array.isArray(book.pages)&&
 Object.entries(book.pages).every(([id,p])=>Object.hasOwn(modes,id)&&p&&[1,3,5].includes(p.wins)&&
  validRoundTime(p.roundTime)&&(id==='classic'?p.config===null:
  p.config?.mode===id&&validCompetition(p.config,p.config.teams?.length??2)));
}
export function validGame(r,c,n){
 const g=r.game;
 if(!g||g.mode!==c.mode||!Array.isArray(g.stats)||g.stats.length!==n||
    !Array.isArray(g.sides)||g.sides.length!==n||!Array.isArray(g.scores)||g.scores.length!==n||
    !Array.isArray(g.events)||g.events.length>512)return false;
 const keys=new Set(['alive','assists',...statsByMode[c.mode]]);
 const valid=v=>Number.isFinite(v)&&v>=0&&v<=1e9;
 const scores=new Map();
 for(let i=0;i<n;i++){
  const s=g.stats[i],id=side(c,i),v=g.scores[i];
  if(id!==g.sides[i]||!valid(v)||scores.has(id)&&scores.get(id)!==v||
    !s||Object.keys(s).length!==keys.size||![...keys].every(k=>valid(s[k]))||s.alive>r.ticks/60+.001)return false;
  scores.set(id,v);
 }
 const high=Math.max(...scores.values()),leaders=[...scores].filter(([,v])=>v===high);
 const winner=c.mode==='survival'?(r.hp.some(Boolean)?0:null):
  high&&leaders.length===1?g.sides.indexOf(leaders[0][0]):null;
 return winner===r.winner&&g.events.every((v,i)=>Array.isArray(v)&&v.length===2&&Number.isInteger(v[0])&&
  v[0]>=(g.events[i-1]?.[0]??0)&&v[0]<=r.ticks&&typeof v[1]==='string'&&v[1].length<=100);
}
