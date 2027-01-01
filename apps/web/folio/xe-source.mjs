import {cellProbe} from './xe-table-metrics.mjs';
import {documentOpening,skipTrivia} from '../latex/source-structure.mjs';
import {parse} from './parse.mjs';
import {slices} from './model.mjs';

// Keep every range in the author's UTF-16 coordinates. Never feed this
// probe into save, export or the editing model. Each special emits a
// self-contained PDF marked-content point, even across page breaks.
export function xeRanges(source,doc){
  const ranges=[],gaps=[];
  if(placeholderOnly(source,doc))return ranges;
  function range(block,part,start,end,atom,paragraph=false){
    const entry={id:ranges.length,block,part,start,end,atom,paragraph};
    ranges.push(entry);
    return entry;
  }
  function annotate(block,part,start,end,paragraph,parent){
    const outer=range(block,part,start,end,null,paragraph);
    outer.parent=parent;
    outer.atoms=[];
    let afterBreak=false,explicitEnd;
    for(const run of part.runs){
      // The first and last glyph give the full gap, not the boundary
      // between two consecutive control spaces or unbreakable spaces.
      const explicit=run.type==='text'&&(run.text===' '||run.text==='\u00a0')&&
        (source.startsWith('\\ ',run.from)||source.startsWith('\\space{}',run.from)||source[run.from]==='~');
      if(explicit&&run.from===explicitEnd&&run.from>=start)gaps.push({outer,run});
      explicitEnd=explicit?run.to:undefined;
      // Endpoints locate leading and trailing blank rows. Between consecutive
      // hard breaks there is no glyph, so ask Xe for that exact baseline.
      if(run.text==='\n'&&afterBreak&&run.from>=start){
        (outer.blanks??=[]).push(range(block,part,run.from,run.from,run));
      }
      if(run.text!==' ')afterBreak=run.text==='\n';
      if(run.from<start||!['math','image','raw'].includes(run.type))continue;
      // Do not put a special where TeX may consume it as an argument.
      if(run.type==='raw'&&!run.nullary&&!run.arguments?.length&&source[run.to-1]!=='}')continue;
      const atom=range(block,part,run.from,run.to,run);
      outer.atoms.push(atom);
      for(const arg of run.arguments??[])
        annotate(block,arg,arg.bodyFrom,arg.emptyTo??arg.bodyTo,false,outer);
    }
  }
  for(const block of doc.blocks){
    if(block.type==='raw')continue;
    if(block.type==='image'){
      const start=source.lastIndexOf('\\includegraphics',block.bodyFrom);
      if(block.decorated)range(block,block,block.from,block.to,block,true);
      else if(start>=block.from)range(block,block,start,block.bodyTo+1,block,true);
    }else if(block.type==='math'){
      range(block,block,block.bodyFrom,block.bodyTo,block);
    }else for(const part of slices(block)){
      if(!part.runs)continue;
      let start=part.bodyFrom;
      // Starting horizontal mode before a page break can create an extra
      // paragraph. Put the first marker after any vertical directives.
      for(const run of part.runs){
        if(run.type==='raw'&&/^\\(?:newpage|clearpage|pagebreak|noindent)$/.test(source.slice(run.from,run.to)))start=run.to;
        else if(run.from>=start)break;
      }
      if(start>=part.bodyTo&&part.runs.length)continue;
      // In p/m/b/X cells the first whatsit must follow the start of
      // horizontal mode, or TeX can add an entire strut above the text.
      annotate(block,part,start,part.emptyTo??part.bodyTo,block.type!=='table'||!!part.paragraphColumn);
    }
    const c=block.caption;
    if(c?.runs)annotate(block,c,c.bodyFrom,c.bodyTo,false);
  }
  // Append gap ids after the primary ranges. The resident Xe driver uses
  // stable paragraph ids as its cache slots, regardless of extra spaces.
  for(const {outer,run} of gaps)
    (outer.gaps??=new Map()).set(run.from,range(outer.block,outer.part,run.from,run.from,run));
  return ranges;
}

// A tall strut exceeds \topskip with some CTeX configurations. An
// empty horizontal box lets XeTeX place both the first caret and the
// first typed line at the document's own top baseline.
const blankBox='\\hbox{}';
// A document consisting of \input or generated content has an editor
// placeholder, but it is not empty. Do not append a paragraph to the PDF.
function placeholderOnly(source,doc){
  return doc.blocks.length===1&&doc.blocks[0].from===doc.to&&skipTrivia(source,doc.from)<doc.to;
}
export function xeBlank(source,doc=parse(source,{xe:true})){
  const {blocks,to}=doc;
  if(blocks.length!==1||blocks[0].from!==to||placeholderOnly(source,doc)||!source.startsWith('\\end{document}',to))return source;
  return source.slice(0,to)+'\\leavevmode'+blankBox+'\n'+source.slice(to);
}

// Bracket the final TeX output box before the page style adds running
// heads and footers. Its contents stay boxed, preserving the glue set by
// TeX. Use the standard command hook without changing the catcode of @.
const pageHook=String.raw`\ifdefined\AddToHook\AddToHook{cmd/@outputpage/before}{\setbox\csname @outputbox\endcsname=\vbox{\special{pdf:content /LnxStart BMC EMC}\box\csname @outputbox\endcsname\special{pdf:content /LnxStop BMC EMC}}}\fi`;

// Only the active chapter receives source markers. Page hooks belong to
// the outer document so a paragraph crossing a page excludes running heads.
const reserved=/\/Lnx(?:Start|Stop|\d+[ABI])/;
export function xeEntryProbe(source){
  const i=documentOpening(source);
  if(i<0||reserved.test(source))return;
  return source.slice(0,i)+pageHook+source.slice(i);
}
// graphicx computes the natural viewport (after trim, before scale) in
// TeX points. Observe it inside the existing image inclusion: PNG pixels
// alone do not encode the size TeX uses. No second read of the asset.
function observeImage(id){
  return String.raw`\begingroup\expandafter\let\expandafter\LnxSet\csname Gin@setfile\endcsname`+
    String.raw`\expandafter\def\csname Gin@setfile\endcsname{`+
    String.raw`\expandafter\let\expandafter\LnxReq\csname Gin@req@sizes\endcsname`+
    String.raw`\expandafter\def\csname Gin@req@sizes\endcsname{`+
    String.raw`\special{pdf:content /Lnx`+id+String.raw`I\number\csname Gin@nat@width\endcsname`+
    String.raw` J\number\csname Gin@nat@height\endcsname\space BMC EMC}\LnxReq}\LnxSet}`;
}
export function xeProbe(source,doc,chapter=false){
  if(reserved.test(source)||!chapter&&!source.includes('\\begin{document}'))return null;
  doc??=parse(source,{xe:true});
  const points=new Map();
  for(const {id,start,end,atom,paragraph,block,part} of xeRanges(source,doc)){
    if(id>=8000)return null;
    const mark=side=>'\\special{pdf:content /Lnx'+id+side+
      'H\\number\\ht\\strutbox D\\number\\dp\\strutbox F\\number\\dimexpr1em\\relax W\\number\\linewidth'+
      (side==='A'&&block.tableRange&&!atom&&part!==block.caption&&!part.argument?' '+cellProbe:'')+
      '\\space BMC EMC}';
    const blank=block.from===doc.to&&block.to===doc.to;
    const picture=atom?.type==='image'&&!atom.decorated&&source.startsWith('\\includegraphics',start);
    const a=(paragraph?'\\leavevmode':'')+mark('A');
    // At a CJK paragraph end TeX would discard the last glue. A whatsit
    // after that glue would retain it and can push a word to the next line.
    const trim=paragraph&&!atom&&/[\u3000-\u303f\uff01-\uff65]/.test(source[end-1]);
    const b=(blank?blankBox:trim?'\\unskip':'')+mark('B');
    const insert=(at,s,first)=>points.set(at,first?s+(points.get(at)??''):(points.get(at)??'')+s);
    // xeCJK looks at the previous horizontal node when math starts. A
    // special before the opening delimiter can swallow the preceding glue.
    // Observe inside math but keep the entire invocation as the edit range.
    const inner=atom?.type==='math'&&atom!==block&&!atom.display&&
      (source[start]==='$'||source.startsWith('\\(',start));
    const left=inner?atom.bodyFrom:start,right=inner?atom.bodyTo:end;
    if(left===right)insert(left,a+b,false);
    else{
      insert(left,picture?a+observeImage(id):a,false);
      insert(right,picture?'\\endgroup'+b:b,atom&&atom!==block);
    }
  }
  if(!points.size)return null;
  const begin=doc.from-'\\begin{document}'.length;
  if(!chapter&&begin>=0&&source.startsWith('\\begin{document}',begin))points.set(begin,pageHook);
  const output=[];
  let offset=0;
  for(const at of [...points.keys()].sort((a,b)=>a-b)){
    output.push(source.slice(offset,at),points.get(at));
    offset=at;
  }
  const text=output.join('')+source.slice(offset);
  return text.length<=2*1024*1024?text:null;
}
