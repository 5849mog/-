import {element} from './ui.mjs';
import {criteriaFor,indexText,INDEX_VERSION} from './rating.mjs';

export function ratingPanel(score,sample,explanation){
 const panel=element('details','rating-panel'),head=element('summary');
 head.append(element('span','','综合指数'),element('strong','',indexText(score.index)),
  element('span','rating-cap',' / 100'),element('span','rating-sample',sample));
 panel.append(head);
 if(!score.points){
  panel.append(element('p','tip','没有有效评分。未登场的候补、缺少明细或出现算法异常的局次不计分。'));
  return panel;
 }
 const parts=element('div','rating-parts');
 criteriaFor(score.ratingMode).forEach(([name,max,hint],i)=>{
  const line=element('div','rating-row'),track=element('span','rating-track'),fill=element('i');
  fill.style.width=100*score.points[i]/max+'%';track.append(fill);
  line.append(element('b','',name),track,element('span','',indexText(score.points[i])+' / '+max),element('small','',hint));
  parts.append(line);
 });
 const basis=score.ratingMode==='survival'?'生存挑战按个人表现和团队通关评分，单人也可得分。':
  score.ratingMode==='mixed'?'按有效局面等权汇总。对抗局以 50 分为平均，生存挑战按完成表现评分。':
  '对抗局已登场席位平均 50 分。各项逐席比较，持平得一半。';
 panel.append(parts,
  element('p','tip','规则 v'+INDEX_VERSION+' · '+basis),
  element('p','tip',explanation));
 return panel;
}
