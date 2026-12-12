import {clean,environmentEnd,group,trivia} from './tblr.mjs';

const commands={
  tablefirsthead:'firsthead',tablehead:'head',tablelasthead:'lasthead',
  tabletail:'foot',tablelasttail:'lastfoot',
  tablecaption:'caption',topcaption:'caption',bottomcaption:'caption',
};
export const xtabDeclaration=/^\\(?:tablefirsthead|tablehead|tablelasthead|tabletail|tablelasttail|tablecaption|topcaption|bottomcaption)(?![A-Za-z@])/;

// Declarations and the immediately following environment share a source
// range. Nothing in this scan applies global xtab state to a later table.
export function xtabSourceAt(source,start=0){
  let at=trivia(source,start);
  const sections={};
  let caption=null,label=null;
  for(;;){
    const head=xtabDeclaration.exec(source.slice(at));
    if(!head)break;
    const name=head[0].slice(1),section=commands[name];
    at=trivia(source,at+head[0].length);
    const short=section==='caption'?group(source,at,'[',']'):null;
    if(short)at=trivia(source,short.end);
    const argument=group(source,at);
    if(!argument)return null;
    const entry={value:argument.value,from:at+1,to:argument.end-1};
    if(section==='caption'){
      if(caption)return null;
      caption={...entry,short:short?.value??null,position:name==='bottomcaption'?'bottom':'top'};
    }else{
      if(sections[section])return null;
      sections[section]=entry;
    }
    at=trivia(source,argument.end);
    if(caption&&!label&&/^\\label(?![A-Za-z@])/.test(source.slice(at))){
      const target=group(source,trivia(source,at+6));
      if(!target||!/^[^\s{}\\]+$/.test(clean(target.value)))return null;
      label=clean(target.value);
      at=trivia(source,target.end);
    }
  }
  if(!Object.keys(sections).length&&!caption)return null;
  const opening=/^\\begin\{((?:mp)?xtabular)\}/.exec(source.slice(at));
  if(!opening)return null;
  const environment=opening[1],close=environmentEnd(source,at,environment);
  if(!close)return null;
  return {from:start,end:close.end,environment,opening:at,content:trivia(source,at+opening[0].length),
    bodyEnd:close.start,sections,caption,label};
}
