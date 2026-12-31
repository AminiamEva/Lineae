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
// The editor's shared input rule returns a counter name and a delimiter.
// Keep a closed set of local TeX spellings for exact read-back after reopen.
const inputLabels=new Map(),labels=new Map();
const counters={
  decimal:'\\arabic{enumi}',
  'lower-alpha':homeNumbers['lower-alpha'].slice(0,-1),'upper-alpha':homeNumbers['upper-alpha'].slice(0,-1),
  'lower-roman':'\\roman{enumi}','upper-roman':'\\Roman{enumi}',
  'cjk-heavenly-stem':homeNumbers['cjk-heavenly-stem-bare'],
  'cjk-ideographic':'\\zhnumber{\\arabic{enumi}}','circled-decimal':homeNumbers['circled-decimal-bare'],
  'lower-alphalph':'\\protect\\alphalph{\\arabic{enumi}}','upper-alphalph':'\\protect\\AlphAlph{\\arabic{enumi}}',
};
const suffixes={'':['','.'],'-paren':['',')'],'-parens':['(',')'],'-comma':['','、'],'-bare':['','']};
for(const [kind,counter] of Object.entries(counters)){
  for(const [suffix,[left,right]] of Object.entries(suffixes)){
    if(suffix==='-bare'&&!['cjk-heavenly-stem','circled-decimal'].includes(kind))continue;
    const format=left+counter+right;
    inputLabels.set(kind+suffix,format);
    labels.set(format,{left,right,kind});
  }
}
export function inputLabel(style,start){
  return style&&inputLabels.get(start>26?style.replace('-alpha','-alphalph'):style);
}
export function counterLabel(format){
  return labels.get(format);
}
const known=new Map([...labels.keys()].map(value=>[labelDefinition(value),value]));
const markers=new Map(bullets.map(value=>[labelDefinition(value,false),value]));
export function readLabelDefinition(source,ordered=true){
  return (ordered?known:markers).get(source);
}
