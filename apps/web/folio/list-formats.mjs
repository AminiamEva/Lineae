import {bulletLabel} from '../latex/list-numbering.mjs';

// Local to enumerate. A list that grows past the alphabet must still compile.
const alphabet=cmd=>'\\ifnum\\value{enumi}>26 \\arabic{enumi}\\else\\'+cmd+'{enumi}\\fi.';
export const stems='甲乙丙丁戊己庚辛壬癸';
export const labelFormats={
  '1.':'\\arabic{enumi}.','a.':alphabet('alph'),'A.':alphabet('Alph'),'I.':'\\Roman{enumi}.',
  '甲':'\\ifcase\\value{enumi}\\or '+[...stems].join('\\or ')+'\\else\\arabic{enumi}\\fi、',
};
export const homeNumbers={
  decimal:labelFormats['1.'],'lower-alpha':labelFormats['a.'],'upper-alpha':labelFormats['A.'],
  'lower-roman':'\\roman{enumi}.','upper-roman':labelFormats['I.'],
  'cjk-heavenly-stem-bare':labelFormats['甲'].slice(0,-1),
  'cjk-ideographic-comma':'\\zhnumber{\\arabic{enumi}}、',
  'circled-decimal-bare':'\\textcircled{\\arabic{enumi}}',
};
export const bullets=['•','◦','▪','–','*'].map(bulletLabel);
export function labelDefinition(format,ordered=true){
  return '\\renewcommand{\\label'+(ordered?'enumi':'itemi')+'}{'+format+'}';
}
const known=new Map([...Object.values(labelFormats),...Object.values(homeNumbers),'(\\arabic{enumi})','\\arabic{enumi})','\\arabic{enumi}、']
  .map(value=>[labelDefinition(value),value]));
const markers=new Map(bullets.map(value=>[labelDefinition(value,false),value]));
export function readLabelDefinition(source,ordered=true){
  return (ordered?known:markers).get(source);
}
