import {element} from './ui.mjs';
import {criteria,indexText,INDEX_VERSION} from './rating.mjs';

export function ratingPanel(score,sample,explanation){
 const panel=element('details','rating-panel'),head=element('summary');
 head.append(element('span','','综合指数'),element('strong','',indexText(score.index)),
  element('span','rating-cap',' / 100'),element('span','rating-sample',sample));
 panel.append(head);
 if(!score.points){
  panel.append(element('p','tip','没有可评分的完整对局。缺少明细或出现算法异常的局次不计分。'));
  return panel;
 }
 const parts=element('div','rating-parts');
 criteria.forEach(([name,max,hint],i)=>{
  const line=element('div','rating-row'),track=element('span','rating-track'),fill=element('i');
  fill.style.width=100*score.points[i]/max+'%';track.append(fill);
  line.append(element('b','',name),track,element('span','',indexText(score.points[i])+' / '+max),element('small','',hint));
  parts.append(line);
 });
 panel.append(parts,
  element('p','tip','规则 v'+INDEX_VERSION+' · 50 分是同局平均。后三项逐一与对手比较，持平得一半，分差按比例加减，取所有对手的平均分。'),
  element('p','tip',explanation));
 return panel;
}
