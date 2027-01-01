// Local to enumerate. A list that grows past the alphabet must still compile.
const alphabet=cmd=>'\\ifnum\\value{enumi}>26 \\arabic{enumi}\\else\\'+cmd+'{enumi}\\fi.';
export const stems='甲乙丙丁戊己庚辛壬癸';
const cases=items=>'\\ifcase\\value{enumi}\\or '+[...items].join('\\or ')+'\\else\\arabic{enumi}\\fi';
export const chineseNumbers='一二三四五六七八九十';
export const circled='①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
export const bullets={'•':'\\textbullet','◦':'$\\circ$','▪':'\\rule{.45em}{.45em}','–':'\\textendash','*':'*'};
const bulletNames=new Map(Object.entries(bullets).map(([label,value])=>[value,label]));
export function bulletName(format){return bulletNames.get(format);}
export const labelFormats={
  '1.':'\\arabic{enumi}.','a.':alphabet('alph'),'A.':alphabet('Alph'),'I.':'\\Roman{enumi}.',
  '甲':cases(stems)+'、','i.':'\\roman{enumi}.','天干':cases(stems),'中文':cases(chineseNumbers)+'、',
  '圈':cases(circled),
};
// TeX numbers enumerate and itemize independently in a mixed tree.
// Generate and recognise exactly the same declaration at the active level.
const levels=['i','ii','iii','iv'];
export function labelDefinition(format,level=0){
  const counter=(bulletName(format)?'item':'enum')+levels[level];
  return '\\renewcommand{\\label'+counter+'}{'+format.replaceAll('{enumi}','{'+counter+'}')+'}';
}
const formats=[...Object.values(bullets),...Object.values(labelFormats),'(\\arabic{enumi})','\\arabic{enumi})','\\arabic{enumi}、'];
const known=levels.map((_,level)=>new Map(formats.map(value=>[labelDefinition(value,level),value])));
export function readLabelDefinition(source,ordered=true,level=0){
  const value=known[level]?.get(source);
  if(value&&ordered!==!!bulletName(value))return value;
}
