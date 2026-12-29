// Local to enumerate. A list that grows past the alphabet must still compile.
const alphabet=cmd=>'\\ifnum\\value{enumi}>26 \\arabic{enumi}\\else\\'+cmd+'{enumi}\\fi.';
export const stems='甲乙丙丁戊己庚辛壬癸';
export const labelFormats={
  '1.':'\\arabic{enumi}.','a.':alphabet('alph'),'A.':alphabet('Alph'),'I.':'\\Roman{enumi}.',
  '甲':'\\ifcase\\value{enumi}\\or '+[...stems].join('\\or ')+'\\else\\arabic{enumi}\\fi、',
};
export function labelDefinition(format){
  return '\\renewcommand{\\labelenumi}{'+format+'}';
}
const known=new Map([...Object.values(labelFormats),'(\\arabic{enumi})','\\arabic{enumi})','\\arabic{enumi}、']
  .map(value=>[labelDefinition(value),value]));
export function readLabelDefinition(source){
  return known.get(source);
}
