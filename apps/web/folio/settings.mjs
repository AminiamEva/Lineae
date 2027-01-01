import {namedFontSizes} from '../latex/typeset-layout.mjs';

import {groupEnd,skipTrivia,staticCommands} from '../latex/source-structure.mjs';
import {packageDeclarations,readOptionList} from '../latex/packages.mjs';

// Keep document-level declarations out of body edits. Only modify literal
// values whose owner is unambiguous. All three preview controls share a draft.


export function draftPageSettings(source){
  const text=source.replace(/\\[\\%]|%[^\r\n]*/g,s=>s.startsWith('%')?' '.repeat(s.length):s);
  const commands=new Map([...staticCommands(source,{environments:true})].map(t=>[t.index,t.value]));
  const active=pattern=>[...text.matchAll(pattern)].filter(m=>commands.has(m.index));
  const layout=active(/\\(?:usepackage\s*\[([^\]]*)\]\s*\{([^{}]*)\}|geometry\s*\{([^{}]*)\})/g)
    .filter(item=>item[2]==null||item[2].split(',').some(name=>name.trim()==='geometry'));
  const last=layout.findLast(item=>readOptionList(item[1]??item[3]).some(o=>o.key==='margin'));
  const values=last?.[1]??last?.[3]??'';
  const slot=readOptionList(values).findLast(o=>o.key==='margin');
  const margin=slot&&/^\s*margin\s*=\s*(\d*\.?\d+)\s*(in|cm|mm|pt)\s*$/.exec(slot.raw);
  return {text,commands,active,layout,values,slot,margin};
}

// geometry's pass option intentionally leaves driver layout untouched.
export function geometryPass(source,packages){
  const pass=raw=>readOptionList(raw??'').some(o=>o.key==='pass'&&o.value!=='false');
  if(packages.some(p=>p.name==='geometry'&&pass(p.optionsRaw)))return true;
  for(const t of staticCommands(source)){
    if(t.value!=='\\geometry')continue;
    const at=source.indexOf('{',t.end),end=at<0?-1:groupEnd(source,at);
    if(end>0&&pass(source.slice(at+1,end-1)))return true;
  }
  return false;
}

function deferredSpacing(source,token){
  let at=skipTrivia(source,token.end);
  if(token.value==='\\AddToHook'){
    const end=groupEnd(source,at);
    if(end<0||!/^begindocument(?:\/(?:before|end))?$/.test(source.slice(at+1,end-1)))return false;
    at=skipTrivia(source,end);
    if(source[at]==='[')at=skipTrivia(source,groupEnd(source,at));
  }
  const end=groupEnd(source,at);
  return end>at&&[...staticCommands(source.slice(at+1,end-1))].some(t=>
    /^\\(?:linespread|setstretch|singlespacing|onehalfspacing|doublespacing)$/.test(t.value));
}

export function pageSettings(m){
  const source=m.source.slice(0,m.doc.from),nl=m.eol;
  const {text,commands,active,layout,values,slot,margin}=draftPageSettings(source);
  const start=source.length-'\\begin{document}'.length;
  const [cls]=active(/\\documentclass\s*(?:\[([^\]]*)\])?\s*\{(article|report|book|ctexart|ctexrep|ctexbook)\}/g);
  if(!cls||commands.get(start)!=='\\begin{document}'||
    [...commands.values()].filter(name=>name==='\\documentclass').length!==1)return;
  const at=cls.index+'\\documentclass'.length;
  const before=cls[1]!=null?text.indexOf('[',at)+1:at;
  const sizeOptions=readOptionList(cls[1]??'',before).filter(o=>/^(10|11|12)pt$/.test(o.semantic));
  const size=sizeOptions[0];
  const spreads=active(/\\linespread\s*\{\s*(\d*\.?\d+)\s*\}/g);
  const spacingConflict=[...staticCommands(source)].some(t=>
    (t.value==='\\AtBeginDocument'||t.value==='\\AddToHook')&&deferredSpacing(source,t))||
    [...commands.values()].some(name=>['\\onehalfspacing','\\doublespacing','\\setstretch'].includes(name))||
    [...commands.values()].filter(name=>name==='\\linespread').length!==spreads.length;
  const zihao=active(/\\(?:documentclass|usepackage|RequirePackage|PassOptionsToPackage|ctexset)\s*[\[{]/g)
    .some(match=>{
      const start=match.index+match[0].length-1;
      const end=groupEnd(text,start);
      return /\bzihao\s*=/.test(text.slice(start,end<0?undefined:end));
    });
  const packages=packageDeclarations(source);
  const loaded=packages.some(p=>p.name==='geometry'&&p.scope==='document'&&!p.opaque);
  const hasGeometry=[...commands.values()].includes('\\geometry')||
    packages.some(p=>p.name==='geometry'&&p.scope!=='group');
  // Grouped loads and noncanonical argument spacing are readable in Draft,
  // but automatic edits still require a single simple owner.
  const simple=layout.length===1&&/^\\(?:usepackage\[[^\]]*\]\{geometry\}|geometry\{)/.test(layout[0][0]);
  const sideOverride=slot&&readOptionList(values).some(o=>o.from>slot.from&&
    /^(?:left|right|top|bottom|inner|outer|[hv]margin|[lr]margin|[tb]margin|[io]margin|[hv]divide|divide)$/.test(o.key));
  const marginDisabled=layout.length?!loaded||!margin||!simple||sideOverride||geometryPass(source,packages):hasGeometry;
  const sizes=namedFontSizes(text);
  // An automatic ctex size need not be any of the three class options.
  // Give the unchanged position its measured label, never write it as 9pt.
  const auto=!size&&sizes.normalsize!==10;
  const spec=[
    {id:'size',label:['Type size','字号'],value:sizeOptions.length>1?Math.round(sizes.normalsize):size?parseInt(size.semantic,10):auto?9:10,min:auto?9:10,max:12,step:1,unit:'pt',
      automatic:auto?Number(sizes.normalsize.toFixed(2)):null,disabled:zihao||sizeOptions.length>1},
    {id:'margin',label:['Margins','页边距'],value:margin?Math.round(+margin[1]*({cm:10,mm:1,pt:25.4/72.27,in:25.4}[margin[2]])):25,min:12,max:48,step:1,unit:'mm',disabled:!!marginDisabled},
    {id:'spacing',label:['Line spacing','行距'],value:sizes.linespread,min:.9,max:1.6,step:.05,unit:'×',disabled:spreads.length>1||spacingConflict},
  ];
  const edits=draft=>{
    const result=[];
    function replace(at,length,insert){result.push({from:at,to:at+length,insert});}
    for(const entry of spec){
      const v=draft[entry.id];
      if(v==null||entry.disabled||entry.value===v||v<entry.min||v>entry.max)continue;
      if(entry.id==='size'){
        if(size)replace(size.from+size.raw.indexOf(size.semantic),2,String(v));
        else replace(before,0,cls[1]!=null?v+'pt'+(cls[1]?',':''):'['+v+'pt]');
      }else if(entry.id==='margin'){
        if(margin){
          const p=layout[0].index+layout[0][0].indexOf(values)+slot.from;
          replace(p+slot.raw.indexOf(margin[1]),margin[1].length,String(v));
          if(margin[2]!=='mm')replace(p+slot.raw.lastIndexOf(margin[2]),margin[2].length,'mm');
        }else replace(start,0,'\\usepackage[margin='+v+'mm]{geometry}'+nl);
      }else if(spreads.length)replace(spreads[0].index+spreads[0][0].indexOf(spreads[0][1]),spreads[0][1].length,String(v));
      else replace(start,0,'\\linespread{'+v+'}'+nl);
    }
    return result;
  };
  return {spec,edits};
}
