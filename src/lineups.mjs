import {validCompetition,validRoundTime} from './modes.mjs';
// A lineup stores references only. Loading one never runs an algorithm.
export function validLineup(row){
 if(!row||typeof row!=='object'||Array.isArray(row))return false;
 const {name,seats,mapKey,spawnOffset,seed,wins,roundTime,batch}=row;
 const text=x=>typeof x==='string'&&!!x.trim()&&x.length<=120;
 return text(name)&&name.length<=60&&name===name.trim()&&text(mapKey)&&
  Array.isArray(seats)&&seats.length>=(row.competition?.mode==='survival'?1:2)&&seats.every(text)&&seats.filter(s=>s==='human').length<=1&&
  Number.isSafeInteger(seed)&&seed>=0&&seed<=4294967295&&
  Number.isSafeInteger(spawnOffset)&&spawnOffset>=0&&spawnOffset<seats.length&&
  [1,3,5].includes(wins)&&validRoundTime(roundTime)&&[1,3,5,10,20].includes(batch)&&
  (row.competition?Object.keys(row).length===9&&validCompetition(row.competition,seats.length):Object.keys(row).length===8);
}
export function validLineups(rows){
 return Array.isArray(rows)&&rows.every(validLineup)&&new Set(rows.map(r=>r.name)).size===rows.length;
}
export function mergeLineups(local,remote){
 const names=new Set(local.map(x=>x.name));
 return [...local,...remote.filter(x=>!names.has(x.name))];
}
