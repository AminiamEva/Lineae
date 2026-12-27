import {groupEnd} from './source-structure.mjs';
import {environmentEnd} from './tblr.mjs';

// A grid includes two 6pt tabcolseps per column and one more .4pt rule
// than columns. TeX's p width describes only the text inside each cell.
export const minGridTextWidth=12;
export function gridColumns(widths,minimum=minGridTextWidth){
  return '|'+widths.map(points=>'p{'+Math.max(minimum,points).toFixed(2)+'pt}|').join('');
}

export function gridTextWidth(widthPx,cols){
  return (widthPx*72.27/96-.4)/cols-12.4;
}

export function equalGridColumns(widthPx,cols,minimum=minGridTextWidth){
  return gridColumns(Array(cols).fill(gridTextWidth(widthPx,cols)),minimum);
}

const sum=widths=>widths.reduce((total,width)=>total+width,0);
function gridWidths(columns){
  if(!/^\|(?:p\{\d+(?:\.\d+)?pt\}\|)+$/.test(columns))return null;
  const widths=columns.slice(1,-1).split('|').map(spec=>parseFloat(spec.slice(2)));
  return widths.every(width=>width>=1&&Number.isFinite(width))?widths:null;
}

export function distributeGridColumns(columns){
  const widths=gridWidths(columns);
  if(!widths||widths.length<2||widths.every(width=>width===widths[0]))return null;
  return gridColumns(widths.fill(sum(widths)/widths.length),1);
}

// Keep the table width and the proportions of manually adjusted columns.
// Limit automatic resizing to the plain preamble produced by the editor.
export function resizeGridColumns(columns,from,to){
  if(!/^\|(?:p\{\d+\.\d{2}pt\}\|)+$/.test(columns))return null;
  const widths=gridWidths(columns);
  if(!widths||from<0||to<from||to>widths.length)return null;
  const total=sum(widths),count=widths.length;
  if(from===to)widths.splice(from,0,total/count);
  else widths.splice(from,to-from);
  if(!widths.length)return null;
  const adjusted=total+12.4*(count-widths.length);
  const minimum=Math.max(1,Math.min(minGridTextWidth,adjusted/widths.length));
  const remaining=Math.max(0,adjusted-minimum*widths.length);
  const room=widths.map(width=>Math.max(0,width-minimum));
  const available=sum(room);
  return gridColumns(room.map(space=>minimum+remaining*(available?space/available:1/widths.length)),minimum);
}

const alignment={centering:'center',raggedleft:'right',raggedright:'left'};
const wrappers=[
  {key:'tableGap',prefix:/^\{\s*\\vspace\*\{(\d+(?:\.\d+)?)pt\}\s*/,number:true},
  {key:'align',prefix:/^\{\s*\\(centering|raggedleft|raggedright)(?![A-Za-z@])\s*/,paragraph:true},
  {key:'tableOffset',prefix:/^\{\s*\\noindent\s*\\hspace\*\{(\d+(?:\.\d+)?)pt\}/,number:true,paragraph:true},
  {key:'tableScale',prefix:/^\\scalebox\{(\d+(?:\.\d+)?|\.\d+)\}\{/,number:true,scale:true},
  {key:'borderWidth',prefix:/^\{\s*\\setlength\s*\{\\arrayrulewidth\}\s*\{(\d+(?:\.\d+)?pt)\}\s*/},
  {key:'arrayStretch',prefix:/^\{\s*\\renewcommand\s*\{\\arraystretch\}\s*\{(\d+(?:\.\d+)?)\}\s*/,number:true},
  {key:'fontSize',prefix:/^\{\s*\\fontsize\{(\d+(?:\.\d+)?pt)\}\{\d+(?:\.\d+)?pt\}\\selectfont\s+/},
  {key:'fontSize',prefix:/^\{\s*\\(small|footnotesize|scriptsize)\s+/},
];

export function tableStyleParts(source){
  if(!source.includes('\\begin{tabular}'))return null;
  let from=source.length-source.trimStart().length,to=source.trimEnd().length;
  // Source-preserving edits can leave the previous paragraph terminator
  // immediately after a grouped table. It is outside all style layers.
  to=source.slice(0,to).replace(/\s*\\par$/,'').length;
  const attrs={},layers=new Map();
  for(;;){
    const inner=source.slice(from,to);
    const match=wrappers.map(rule=>({rule,match:rule.prefix.exec(inner)})).find(entry=>entry.match);
    if(!match)break;
    const {rule:{key,number,scale,paragraph},match:[prefix,value]}=match;
    if(Object.hasOwn(attrs,key)||groupEnd(inner,scale?prefix.length-1:0)!==inner.length)return null;
    const start=from,end=to;
    attrs[key]=key==='align'?alignment[value]:number?Number(value):value;
    from+=prefix.length;
    to--;
    if(paragraph){
      const suffix=/\\par\s*$/.exec(source.slice(from,to));
      if(!suffix||('align' in attrs&&'tableOffset' in attrs))return null;
      to-=suffix[0].length;
    }
    from+=source.slice(from,to).length-source.slice(from,to).trimStart().length;
    to=from+source.slice(from,to).trimEnd().length;
    layers.set(key,{start,end,from,to,prefix,value});
  }
  const body=source.slice(from,to);
  return body.startsWith('\\begin{tabular}')&&environmentEnd(body,0,'tabular')?.end===body.length?{from,to,body,attrs,layers}:null;
}
export function writeTableStyle(source,key,value,eol){
  const parts=tableStyleParts(source);
  if(!parts)return null;
  const layer=parts.layers.get(key);
  const replace=(from,to,text)=>source.slice(0,from)+text+source.slice(to);
  const wrap=(from,to)=>replace(from,to,serializeTableStyle(source.slice(from,to),{[key]:value},eol));
  if(layer){
    // A local edit keeps the original trivia and an explicit custom baseline.
    const {start,end,from,to,prefix,value:old}=layer;
    const command=key==='align'&&Object.keys(alignment).find(name=>alignment[name]===value);
    if(command)return replace(start,start+prefix.length,prefix.replace(old,command));
    if(key==='fontSize'&&old.endsWith('pt')&&/^\d+(?:\.\d+)?pt$/.test(value)){
      const baseline='{'+(parseFloat(old)*1.2).toFixed(1)+'pt}';
      if(!prefix.includes('}'+baseline))
        return replace(start,start+prefix.length,prefix.replace(old,value));
    }
    return replace(start,end,serializeTableStyle(source.slice(from,to),{[key]:value},eol));
  }
  // Scale only the grid. Paragraph alignment and vertical spacing cannot
  // run inside the horizontal box built by graphicx.
  const outer=parts.layers.values().next().value;
  if(key==='tableScale'||!outer)return wrap(parts.from,parts.to);
  return wrap(outer.start,outer.end);
}

export function serializeTableStyle(tabular,attrs,eol='\n'){
  if(attrs.arrayStretch&&Number(attrs.arrayStretch)!==1)
    tabular='{\\renewcommand{\\arraystretch}{'+attrs.arrayStretch+'}'+eol+tabular+eol+'}';
  if(/^(small|footnotesize|scriptsize)$/.test(attrs.fontSize??''))
    tabular='{\\'+attrs.fontSize+' '+tabular+'}';
  else if(/^\d+(?:\.\d+)?pt$/.test(attrs.fontSize??'')){
    const baseline=(Number.parseFloat(attrs.fontSize)*1.2).toFixed(1);
    tabular='{\\fontsize{'+attrs.fontSize+'}{'+baseline+'pt}\\selectfont '+tabular+'}';
  }
  if(attrs.tableScale&&Number(attrs.tableScale)!==1)tabular='\\scalebox{'+attrs.tableScale+'}{'+tabular+'}';
  if(/^\d+(?:\.\d+)?pt$/.test(attrs.borderWidth??''))
    tabular='{\\setlength{\\arrayrulewidth}{'+attrs.borderWidth+'}'+eol+tabular+eol+'}';
  // Scope paragraph alignment to this block without making the table a float.
  const command=Object.keys(alignment).find(key=>alignment[key]===attrs.align);
  if(attrs.tableOffset!=null&&Number.isFinite(attrs.tableOffset)&&attrs.tableOffset>=0)
    tabular='{\\noindent\\hspace*{'+attrs.tableOffset+'pt}'+tabular+'\\par}';
  else if(command)tabular='{\\'+command+eol+tabular+'\\par}';
  if(Number.isFinite(attrs.tableGap)&&attrs.tableGap>0)
    tabular='{\\vspace*{'+attrs.tableGap+'pt}'+eol+tabular+eol+'}';
  return tabular;
}
