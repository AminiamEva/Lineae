import {sourceStructure} from './source-structure.mjs';
import {environmentEnd} from './tblr.mjs';
function hasNumberedCaption(attrs) {
  if(attrs.caption===null || attrs.caption===undefined)return false;
  const source=attrs.figureSource??attrs.tblr?.source??attrs.tabularx?.source;
  const opening=typeof source==='string'?/^\s*\\begin\{((?:figure|table|sidewaysfigure|sidewaystable)\*?)\}/.exec(source):null;
  const closing=opening?environmentEnd(source,source.indexOf('\\begin'),opening[1]):null;
  if(closing) {
    const body=source.slice(opening[0].length,closing.start);
    for(const token of sourceStructure(body))if(token.topLevel && token.value==='\\caption')return body[token.end]!=='*';
  }
  return true;
}
import {counterDeclarationAt,applyCounterDeclaration} from './counter-declarations.mjs';
import {counterProfile,formatCounter} from './counter-profile.mjs';
import {headingOutline} from './heading-numbering.mjs';
import {numberedMathRows} from './math-environments.mjs';
import {isAppendixEnvironmentNode} from './appendix-package.mjs';
import {subfigureConfiguration,subfigureLabel,subfigureSubref} from './subfigure-model.mjs';
import {floatTypeConfiguration} from './table-floats.mjs';

function childrenOf(node) {
  if(typeof node?.forEach==='function') {
    const children=[];
    node.forEach((child,offset)=>children.push({node:child,offset}));
    return children;
  }
  if(Array.isArray(node?.content)) return node.content.map((child,offset)=>({node:child,offset}));
  return [];
}

function floatKindFor(node) {
  if(node.type?.name==='table') return node.attrs?.floatType??node.attrs?.floatKind??'table';
  if(['documentImage','subfigures'].includes(node.type?.name)) return node.attrs?.floatType??node.attrs?.floatKind??'figure';
  return null;
}

function continuedFloat(node) {
  if(node.attrs?.continuedFloat===true) return true;
  const source=node.attrs?.figureSource??node.attrs?.floatSource?.body??node.attrs?.source??'';
  return /(^|[^A-Za-z])\\ContinuedFloat(?![A-Za-z])/.test(String(source??''));
}

const cache=new WeakMap();
export function documentNumbers(doc){
 if(cache.has(doc))return cache.get(doc);
 const preamble=doc.attrs?.layoutPreamble??'';
 const profile=counterProfile(preamble),headings=new Map(headingOutline(doc).map(item=>[item.position,item]));
 const counters=Object.assign({chapter:0,section:0,subsection:0,subsubsection:0,equation:0,figure:0,table:0},profile.initialCounters??{}),objects=new Map(),labels=[],subAssignments=new WeakMap();let appendix=false;
 const floatTypes=Object.fromEntries(floatTypeConfiguration(preamble,{chapters:profile.chapters}).types);
 for(const [name,declaration] of Object.entries(floatTypes)){
  if(declaration.opaque)continue;
  const counter=declaration.counter??name;
  counters[name]??=0;
  counters[counter]??=0;
  if(declaration.within)profile.resets[counter]=declaration.within;
 }
 profile.formats.subfigure??='\\alph{subfigure}';
 profile.formats.subtable??='\\alph{subtable}';
 const subConfig=subfigureConfiguration(preamble);
 const primary=profile.chapters?'chapter':'section';
 const scopes=[];
 const inside=(parent,target)=>{for(let node=parent;node;node=node.parent)if(node===target)return true;return false;};
 const restoreScopes=parent=>{
  while(scopes.length&&!inside(parent,scopes[scopes.length-1].node)){
   const scope=scopes.pop();
   counters[primary]=scope.savedPrimary;
   if(scope.hadFormat)profile.formats[primary]=scope.savedFormat;
   else delete profile.formats[primary];
   appendix=scope.savedAppendix;
  }
 };
 const record=details=>({number:null,page:null,title:'',kind:'label',type:'label',anchor:null,position:null,...details});
 let current=record({});
 const add=(key,details)=>{if(!key)return;const old=labels.find(item=>item.key===key);if(old){Object.assign(old,{ambiguous:true,number:null,page:null,position:null,anchor:null});return;}labels.push({key,...record(details)});};
 doc.descendants((node,position,parent)=>{
  restoreScopes(parent);
  if(node.type.name==='counterDirective'){const declaration=counterDeclarationAt(node.attrs.latex,0);if(declaration)applyCounterDeclaration(profile,counters,declaration);return false;}
  if(node.type.name==='appendixStart'){appendix=true;delete profile.formats[primary];counters[primary]=0;counters.section=0;if(!profile.chapters)counters.subsection=0;return false;}
  if(isAppendixEnvironmentNode(node)){
   scopes.push({node,savedPrimary:counters[primary],savedFormat:profile.formats[primary],
    hadFormat:Object.hasOwn(profile.formats,primary),savedAppendix:appendix});
   appendix=true;
   delete profile.formats[primary];
   counters[primary]=0;
   counters.section=0;
   if(!profile.chapters)counters.subsection=0;
   return;
  }
  const heading=headings.get(position);
  if(heading){
   if(heading.number){
    const changed=new Set([heading.command,...({chapter:['section','subsection','subsubsection'],section:['subsection','subsubsection'],subsection:['subsubsection']}[heading.command]??[])]);
    Object.assign(counters,heading.counters);
    for(const [name,parent] of Object.entries(profile.resets))if(changed.has(parent))counters[name]=0;
   }
    current=record({number:heading.number||null,title:heading.text,kind:'heading',type:heading.command,anchor:heading.number?`${heading.command}.${heading.number}`:null,position});add(node.attrs.label,current);
   }
   if(node.type.name==='mathBlock'){
    const rows=numberedMathRows(node.attrs).map(row=>{
     if(row.unnumbered&&row.tag===undefined)return {...row,number:null};
     // TeX's explicit tags replace the automatic number and do not step it.
     const number=row.tag??formatCounter('equation',{...counters,equation:++counters.equation},profile,appendix);
     current=record({number,title:node.attrs.latex,kind:'equation',type:'equation',anchor:number?`equation.${number}`:null,position});add(row.label??(row.index===(node.attrs.labelRow??0)?node.attrs.label:null),current);return {...row,number};
    });objects.set(position,{kind:'equation',rows});
   }
   const kind=floatKindFor(node);
   if(kind&&parent?.type.name!=='subfigures'){
    const numbered=hasNumberedCaption(node.attrs)&&node.attrs.captionNumbered!==false&&node.attrs.captionStarred!==true;
    const continued=continuedFloat(node);
    let number=null;
    const declaration=floatTypes[kind];
    const counter=declaration?.opaque?kind:declaration?.counter??kind;
    const longtable=node.attrs?.longtable?.environment==='longtable';
    if(longtable)counters[counter]=(counters[counter]??0)+1;
    if(numbered){
     if(!continued&&!longtable)counters[counter]=(counters[counter]??0)+1;
     number=formatCounter(counter,{...counters},profile,appendix);
    }
    current=record({number,title:node.attrs.caption??node.attrs.path??'',kind,type:kind,anchor:number?`${kind}.${number}`:null,position});
    if(numbered)objects.set(position,current);add(node.attrs.label,current);
    if(node.type.name==='subfigures'){
     if(node.attrs?.floatRow&&node.attrs?.floatRowIndependent){
      // floatrow (not subfloatrow) puts independent floats in one row: every
      // numbered box steps the owner counter, while subfloatrow shares the
      // subfigure/subtable counters below.
      let childOffset=1;
      for(const {node:child} of childrenOf(node)){
       const childPosition=position+childOffset;
       const childNumbered=child.attrs?.captionEnabled!==false &&
         child.attrs?.caption!==null && child.attrs?.caption!==undefined &&
         child.attrs?.captionNumbered!==false;
       let childNumber=null;
       if(childNumbered){
        if(!continued)counters[kind]=(counters[kind]??0)+1;
        childNumber=child.attrs?.captionStarred?null:formatCounter(kind,{...counters},profile,appendix);
       }
       const childObject=record({number:childNumber,title:child.attrs?.caption??'',kind,type:kind,
         anchor:childNumber?`${kind}.${childNumber}`:null,position:childPosition});
       if(childNumbered){
        objects.set(childPosition,childObject);
        add(child.attrs?.label,childObject);
       }
       childOffset+=child.nodeSize??2;
      }
     }else{
      const subKind=kind==='table'?'subtable':'subfigure';
      if(!continued)counters[subKind]=0;
      const parentNumber=number??(counters[kind]>0?formatCounter(kind,{...counters},profile,appendix):null);
      const everyChildCounts=subConfig.implementation!=='subcaption';
      for(const {node:child} of childrenOf(node)){
       const childNumbered=child.attrs?.captionEnabled!==false &&
         child.attrs?.caption!==null && child.attrs?.caption!==undefined &&
         child.attrs?.captionNumbered!==false;
       if(everyChildCounts||childNumbered)counters[subKind]=(counters[subKind]??0)+1;
       if(!counters[subKind])continue;
       const subNumber=formatCounter(subKind,{...counters},profile,appendix);
       const subLabel=subfigureLabel(subConfig,subNumber);
       const subRef=subfigureSubref(subConfig,subNumber);
       const childNumber=parentNumber===null?null:parentNumber+(subConfig.implementation==='subfigure'?subLabel:subNumber);
       subAssignments.set(child,record({number:childNumber,title:child.attrs?.caption??'',kind:subKind,type:subKind,
         anchor:`${subKind}.${parentNumber??counters[kind]}.${subNumber}`,
         subNumber,subLabel,subRef,parentNumber,parentKind:kind}));
      }
     }
    }
   }
   if(parent?.type.name==='subfigures'&&subAssignments.has(node)){
    const childObject={...subAssignments.get(node),position};
    objects.set(position,childObject);
    add(node.attrs?.label,childObject);
    return false;
   }
   if(node.type.name==='label')add(node.attrs.key,current.kind==='label'?{...current,position}:current);
 });
 const result={profile,headings,objects,labels};cache.set(doc,result);return result;
}

// Page numbering for book/report: frontmatter roman, mainmatter arabic restart.
export function toRoman(n) {
  if (n <= 0) return String(n);
  const table = [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],[90,'xc'],[50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']];
  let out = '';
  for (const [v, s] of table) while (n >= v) { out += s; n -= v; }
  return out;
}
// displayPageNumber(index, {frontmatter, mainStart, pageOffset}) -> {text, value, odd}
// value = LaTeX \\value{page} (drives \\ifodd parity and E/O slots);
// text  = rendered \\thepage (roman in frontmatter, restarted arabic in mainmatter).
// pageOffset accounts for the standard titlepage resetting the page counter:
// the unnumbered title page and the first body page both display page 1.
export function displayPageNumber(index, { frontmatter = false, mainStart = null, pageOffset = 0, pageReset = 0 } = {}) {
  const inMain = frontmatter && mainStart !== null && index >= mainStart;
  const reset = pageReset > 0 && index >= pageReset ? pageReset
    : pageOffset > 0 && index >= pageOffset ? 1 : 0;
  const value = inMain ? index - mainStart + 1 : index + 1 - reset;
  return { text: frontmatter && !inMain ? toRoman(value) : String(value), value, odd: value % 2 === 1 };
}
