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
import {theoremNames,theoremHeading} from './theorem.mjs';
import {headingOutline} from './heading-numbering.mjs';
import {resolveChineseProfile} from './chinese-profile.mjs';
import {pifontLabelCode} from './list-numbering.mjs';
import {numberedMathRows,subequationsParts} from './math-environments.mjs';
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

const LIST_CONTAINER_TYPES=new Set(['orderedList','bulletList','descriptionList']);
function itemCounterText(style,value){
  const number=Math.trunc(Number(value)||0);
  if(style==='alph'||style==='Alph'){
    let n=Math.max(1,number),text='';
    while(n>0){const digit=(n-1)%26;text=String.fromCharCode((style==='Alph'?65:97)+digit)+text;n=Math.floor((n-1)/26);}
    return text;
  }
  if(style==='roman'||style==='Roman'){
    let n=Math.max(0,number),text='';
    for(const [amount,symbol] of [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],[90,'xc'],
      [50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']]){
      while(n>=amount){text+=symbol;n-=amount;}
    }
    return style==='Roman'?text.toUpperCase():text;
  }
  return String(number);
}

// An enumitem ref can mix the enclosing counters with the item counter, e.g.
// shortcuts.sty's ref=\textup{\thedefinition.\alph*}. Resolve only the
// counters and formatting commands the model already owns; unknown control
// sequences stay opaque rather than being guessed.
function listRefText(template,ordinal,counters,profile,appendix){
  if(template==null)return null;
  let text=String(template);
  text=text.replace(/\\the([A-Za-z]+)/g,(_,name)=>formatCounter(name,{...counters},profile,appendix));
  text=text.replace(/\\(arabic|alph|Alph|roman|Roman)\s*\*/g,
    (_,style)=>itemCounterText(style,ordinal));
  text=text.replace(/\\(?:textup|textnormal|textrm|textsf|texttt|textmd|textbf|textit|emph|mathrm|operatorname)\s*\{/g,'{');
  text=text.replace(/\\(?:,|;|:|!|quad|qquad| )/g,' ');
  text=text.replace(/~|\$/g,' ');
  text=text.replace(/[{}]/g,'');
  text=text.replace(/\\([A-Za-z@]+)\s*/g,(match,name)=>name===' '?' ':'');
  return text.replace(/\s+/g,' ').trim();
}

function listStartValue(node){
  const own=node.attrs?.start;
  if(Number.isFinite(own))return own;
  const start=node.attrs?.enumitem?.start;
  if(start?.kind==='literal')return start.value;
  return 1;
}

// \qedhere moves the mark into the last math or list line; the tail symbol
// must then stay off. It can live in a math block's source or in prose.
function hasQedhere(node){
  let found=false;
  node.descendants(child=>{
    if(found)return false;
    if(child.isText&&/\\qedhere\b/.test(child.text)){found=true;return false;}
    if(child.type.name==='mathBlock'&&/\\qedhere\b/.test(child.attrs.latex??'')){found=true;return false;}
  });
  return found;
}
const cache=new WeakMap();
export function documentNumbers(doc){
 if(cache.has(doc))return cache.get(doc);
 const preamble=doc.attrs?.layoutPreamble??'';
 const profile=counterProfile(preamble),headings=new Map(headingOutline(doc).map(item=>[item.position,item]));
 profile.proofName=resolveChineseProfile({preamble}).names.proofname??null;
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
 const listScopes=[];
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
 const restoreListScopes=position=>{
  while(listScopes.length){
   const scope=listScopes[listScopes.length-1];
   if(position>=scope.start&&position<scope.end)break;
   listScopes.pop();
  }
 };
 const record=details=>({number:null,page:null,title:'',kind:'label',type:'label',anchor:null,position:null,...details});
 let current=record({});
 // restatable pairs each replay macro with the number the definition stored;
 // mutedUntil disables \label inside thmtools' starred "not the one" block.
 const restatables=new Map();let mutedUntil=-1;
 const add=(key,details)=>{if(!key)return;const old=labels.find(item=>item.key===key);if(old){Object.assign(old,{ambiguous:true,number:null,page:null,position:null,anchor:null});return;}labels.push({key,...record(details)});};
 const stepTheorem=(declaration,kind)=>{
  const counter=declaration?.counter??kind;
  // An alias counter steps the counter it aliases, as \newaliascnt defines.
  let target=counter,guard=0;
  while(profile.aliases?.[target]&&guard++<10)target=profile.aliases[target];
  counters[target]=(counters[target]??0)+1;
  return formatCounter(counter,counters,profile,appendix);
 };
 doc.descendants((node,position,parent)=>{
  restoreScopes(parent);
  restoreListScopes(position);
  if(node.type.name==='matterStart'){
   // memoir's matter commands counterwithin/counterwithout figure and table;
   // article option never adds the prefix and back matter zeroes both
   // (memoir.cls:2729-2742, 2761-2778). Equation keeps its chapter prefix.
   const kind=node.attrs.matter||'main';
   if(profile.memoir&&!profile.memoir.article){
    if(kind==='main'){profile.resets.figure='chapter';profile.resets.table='chapter';}
    else{
     profile.resets.figure=null;profile.resets.table=null;
     if(kind==='back'){counters.figure=0;counters.table=0;}
    }
   }
   return false;
  }
  if(LIST_CONTAINER_TYPES.has(node.type.name)){
   const variant=node.attrs?.listVariant;
   const ref=node.attrs?.enumitem?.ref??null;
   const pifont=variant?.kind==='pifont'?variant:null;
   const ordered=node.type.name==='orderedList'&&(ref?.template!=null||Boolean(pifont?.auto));
   listScopes.push({node,ordered,template:ref?.template??null,
     ordinal:listStartValue(node)-1,pifont,
     start:position+1,end:position+1+node.content.size});
  }else if((node.type.name==='listItem'||node.type.name==='descriptionItem')&&parent){
   const state=listScopes[listScopes.length-1];
   if(state&&state.node===parent&&state.ordered&&node.attrs?.itemLabel==null){
    // \item[explicit] prints the given label without stepping the counter.
    state.ordinal++;
    if(state.pifont){
     const code=pifontLabelCode(state.pifont,state.ordinal);
     current=record({number:null,title:'',kind:'item',type:'item',position,
       symbol:code==null?null:{font:state.pifont.font,code}});
    }else if(state.template!=null){
     const number=listRefText(state.template,state.ordinal,counters,profile,appendix);
     current=record({number,title:'',kind:'item',type:'item',position,
       anchor:number?`item.${number}`:null});
    }
   }
  }
  if(node.type.name==='counterDirective'){const declaration=counterDeclarationAt(node.attrs.expanded??node.attrs.latex,0);if(declaration)applyCounterDeclaration(profile,counters,declaration);return false;}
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
   if(node.type.name==='theoremBlock'){
    const kind=String(node.attrs.kind??''),declaration=profile.theorems?.get(kind),note=node.attrs.title??'';
    const restatable=node.attrs.restatable?String(node.attrs.restatable):null;
    // restatable* is thmtools' "not the one" occurrence: after a compile its
    // number comes from the unstarred replay, and labels inside it are off.
    const restatableStar=Boolean(node.attrs.restatableStar);
    if(restatableStar)mutedUntil=Math.max(mutedUntil,position+node.nodeSize);
    // The preamble decides; with no declaration at all the editor's base names
    // keep amsthm defaults (proof never steps a counter). `unless unique` needs
    // a compiled run to know whether the environment repeats, so it stays
    // unnumbered rather than guessing.
    const numbered=!restatableStar&&(declaration
      ?declaration.numbered!==false&&declaration.numbered!=='unless unique'
      :kind!=='proof');
    let number=null;
    if(numbered)number=stepTheorem(declaration,kind);
    // The head is computed here so the DOM only displays declared order,
    // punctuation, fonts and QED instead of hardcoding amsthm assumptions.
    const display=theoremHeading(profile,kind,number,note);
    if(restatable)restatables.set(restatable,{kind,number,display,note});
    if(number!==null){
     const title=declaration?.title??theoremNames[kind]??kind;
     current=record({number,title:note,kind:'theorem',type:kind,
       name:/^[^{}\\$%&#_\r\n]*$/.test(title)?title:null,
       counter:declaration?.counter??kind,swap:display.swap,
       anchor:number?`${kind}.${number}`:null,position});
    }
    objects.set(position,{kind:'theorem',heading:display.heading,head:display.head,
      body:display.body,swap:display.swap,qed:display.qed&&hasQedhere(node)?'':display.qed??'',
      above:display.above,below:display.below});
    // An unnumbered theorem leaves `current` alone: its \label resolves to the
    // most recent numbered environment, exactly as TeX's last \refstepcounter.
   }
   if(node.type.name==='theoremReplay'){
    const macro=String(node.attrs.macro??''),definition=restatables.get(macro);
    const kind=definition?.kind??String(node.attrs.kind??'');
    let number=null,display=null;
    if(node.attrs.star){
     // A starred replay announces the stored number and steps nothing; reusing
     // the definition's head keeps the original section number in a new one.
     number=definition?.number??null;
     display=definition?.display??theoremHeading(profile,kind,number,definition?.note??'');
    }else{
     // thm-restate runs the environment again for an unstarred replay: it
     // steps the counter, becomes the reference target and stores the number.
     number=stepTheorem(profile.theorems?.get(kind),kind);
     display=theoremHeading(profile,kind,number,definition?.note??'');
     if(definition)restatables.set(macro,{...definition,number,display});
    }
    objects.set(position,{kind:'theorem',heading:display.heading,head:display.head,body:display.body,
      swap:display.swap,qed:display.qed??'',above:display.above,below:display.below,replay:true});
   }
   if(node.type.name==='mathBlock'){
    const group=subequationsParts(node.attrs.latex);
    const nextEquation=()=>formatCounter('equation',{...counters,equation:++counters.equation},profile,appendix);
    const parentNumber=group?nextEquation():null;
    let childNumber=0;
    const equationRecord=number=>record({number,title:node.attrs.latex,kind:'equation',type:'equation',
      anchor:number?`equation.${number}`:null,position});
    if(group){
     current=equationRecord(parentNumber);
     add(group.label,current);
    }
    const rows=numberedMathRows(node.attrs).map(row=>{
     if(row.unnumbered&&row.tag===undefined)return {...row,number:null};
     // TeX's explicit tags replace the automatic number and do not step it.
     const number=row.tag??(group?parentNumber+String.fromCharCode(97+childNumber++):nextEquation());
     current=equationRecord(number);
     add(row.label??(row.index===(node.attrs.labelRow??0)?node.attrs.label:null),current);
     return {...row,number};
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
   if(node.type.name==='label'&&position>=mutedUntil){
     if(node.attrs?.command==='linelabel')
       add(node.attrs.key,record({number:null,title:'',kind:'line',type:'line',position}));
     else add(node.attrs.key,current.kind==='label'?{...current,position}:current);
   }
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
