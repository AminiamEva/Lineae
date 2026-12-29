import {collectPrintEntry} from './package-print.mjs';
import {sourceStructure} from './source-structure.mjs';
import {environmentEnd} from './tblr.mjs';
function nodeChildren(node) {
  if(typeof node?.forEach==='function') {
    const children=[];
    node.forEach((child,offset)=>children.push({node:child,offset}));
    return children;
  }
  if(Array.isArray(node?.content)) return node.content.map((child,offset)=>({node:child,offset}));
  return [];
}

function algorithmCaptionFromNode(node) {
  const attrs = node?.attrs ?? {};
  if (!(node?.type?.name === 'blockquote' && /^algorithm\*?$/.test(String(attrs.latexEnvironment ?? '')))) return null;
  for (const {node: child} of nodeChildren(node)) {
    if ((child.type?.name ?? child.type) !== 'paragraph' || !child.attrs?.algorithmCaption) continue;
    const parts = [];
    const walk = current => {
      const name = current.type?.name ?? current.type;
      if (name === 'text' || current.isText) { parts.push(current.text ?? ''); return; }
      if (name === 'math' && current.attrs?.latex != null) { parts.push('$' + current.attrs.latex + '$'); return; }
      if (name === 'hardBreak') { parts.push('\\\\'); return; }
      for (const {node: nested} of nodeChildren(current)) walk(nested);
    };
    walk(child);
    return parts.join('');
  }
  return attrs.caption ?? null;
}

function algorithmHasCaption(node) {
  for (const {node: child} of nodeChildren(node)) {
    if ((child?.type?.name ?? child?.type) === 'paragraph' && child.attrs?.algorithmCaption) return true;
  }
  return node?.attrs?.caption != null;
}

function hasNumberedCaption(node) {
  const attrs = node?.attrs ?? node ?? {};
  if (attrs.latexEnvironment && /^algorithm\*?$/.test(String(attrs.latexEnvironment))) {
    if (!algorithmHasCaption(node)) return false;
    return attrs.captionNumbered !== false && attrs.captionStarred !== true;
  }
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
import {counterDeclarationAt,applyCounterDeclaration,stepCounter} from './counter-declarations.mjs';
import {counterProfile,formatCounter} from './counter-profile.mjs';
import {theoremNames,theoremHeading} from './theorem.mjs';
import {headingOutline} from './heading-numbering.mjs';
import {resolveChineseProfile} from './chinese-profile.mjs';
import {pifontLabelCode,orderedListSettings,parseEnumitemDeclarations} from './list-numbering.mjs';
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
  if(node.type?.name==='blockquote'&&/^algorithm\*?$/.test(String(node.attrs?.latexEnvironment??'')))
    return node.attrs?.floatType??'algorithm';
  return null;
}

function continuedFloat(node) {
  if(node.attrs?.continuedFloat===true) return true;
  const source=node.attrs?.figureSource??node.attrs?.floatSource?.body??node.attrs?.environmentSource?.source??node.attrs?.source??'';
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
function listRefText(template,ordinal,counters,profile,appendix,ancestors){
  if(template==null)return null;
  let text=String(template).replace(/\\protect\\(alphalph|AlphAlph)\{\\arabic\*\}/g,
    (_,name)=>name==='alphalph'?'\\alph*':'\\Alph*');
  text=text.replace(/\\theenum(i{1,3}|iv)\b/g,(token,level)=>ancestors[['i','ii','iii','iv'].indexOf(level)]?.marker??token);
  text=text.replace(/\\the([A-Za-z]+)/g,(_,name)=>formatCounter(name,{...counters},profile,appendix));
  text=text.replace(/\\(arabic|alph|Alph|roman|Roman)\s*\*/g,
    (_,style)=>itemCounterText(style,ordinal));
  text=text.replace(/\\(?:textup|textnormal|textrm|textsf|texttt|textmd|textbf|textit|emph|mathrm|operatorname)\s*\{/g,'{');
  text=text.replace(/\\(?:,|;|:|!|quad|qquad| )/g,' ');
  text=text.replace(/~|\$/g,' ');
  text=text.replace(/[{}]/g,'');
  text=text.replace(/\\([A-Za-z@]+)\s*/g,(match,name)=>name===' '?' ':'');
  return text.replace(/\\([%&#_$])/g,'$1').replace(/\s+/g,' ').trim();
}

function listStartValue(node){
  const own=node.attrs?.start;
  if(Number.isFinite(own))return own;
  const start=node.attrs?.enumitem?.start;
  if(start?.kind==='literal')return start.value;
  return 1;
}

// exam.cls points are a half-integer counter (numbers and \half). A value the
// model cannot evaluate is reported, not replaced with zero.
function examPointValue(raw){
  const text=String(raw??'').trim();
  if(!text)return {value:0,raw:text,resolved:true};
  let rest=text.replace(/\s+/g,''),value=0;
  const token=/\d+(?:\.\d+)?|\\half/g;
  let consumed='';
  for(const match of rest.matchAll(token)){
    consumed+=match[0];
    value+=match[0]==='\\half'?0.5:Number(match[0]);
  }
  return consumed===rest?{value,raw:text,resolved:true}:{value:null,raw:text,resolved:false};
}
const EXAM_COUNTERS=['question','partno','subpart','subsubpart'];
const EXAM_GREEK=['α','β','γ','δ','ε','ζ','η','θ','ι','κ','λ','μ','ν','ξ','o','π','ρ','σ','τ','υ','φ','χ','ψ','ω'];
function examItemNumber(level,counters){
  if(level===0)return String(counters.question??0);
  if(level===1)return itemCounterText('alph',counters.partno??0);
  if(level===2)return itemCounterText('roman',counters.subpart??0);
  return EXAM_GREEK[(counters.subsubpart??0)-1]??String(counters.subsubpart??0);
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
 let listDeclarations;
 const profile=counterProfile(preamble),headings=new Map(headingOutline(doc).map(item=>[item.position,item]));
 profile.proofName=resolveChineseProfile({preamble}).names.proofname??null;
 const counters=Object.assign({chapter:0,section:0,subsection:0,subsubsection:0,equation:0,figure:0,table:0,
   question:0,partno:0,subpart:0,subsubpart:0,GlobalQCounter:0,QCounter:0},profile.initialCounters??{}),objects=new Map(),labels=[],subAssignments=new WeakMap();let appendix=false,algorithmOrdinal=0;
 const examPoints={total:0,resolved:true,answers:[],questions:[]};
 const examChoices=[];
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
 let current=record({}),lastTheorem=null;
 const referenceScopes=[];
 // restatable pairs each replay macro with the number the definition stored;
 // mutedUntil disables \label inside thmtools' starred "not the one" block.
 const restatables=new Map();let mutedUntil=-1;
 const add=(key,details)=>{if(!key)return;const old=labels.find(item=>item.key===key);if(old){Object.assign(old,{ambiguous:true,number:null,page:null,position:null,anchor:null});return;}labels.push({key,...record(details)});};
 const footnotes=new Map(),packageValues=new Map(),totals=[],printEntries=new Map();
 let plainPrefix=true;
 const stepTheorem=(declaration,kind)=>{
  const counter=declaration?.counter??kind;
  // An alias counter steps the counter it aliases, as \newaliascnt defines.
  let target=counter,guard=0;
  while(profile.aliases?.[target]&&guard++<10)target=profile.aliases[target];
  stepCounter(profile,counters,target);
  return formatCounter(counter,counters,profile,appendix);
 };
 doc.descendants((node,position,parent)=>{
  if(node.type.name==='index'||node.type.name==='rawInline')collectPrintEntry(printEntries,node);
  // A standalone etoolbox test can use its preamble value only before
  // any opaque body instruction, inclusion or enclosing environment.
  if(node.type.name==='raw'&&node.attrs.packagePreview?.kind==='conditional'){
   if(plainPrefix)packageValues.set(position,node.attrs.packagePreview.text);
  }else if(node.type.name!=='paragraph'&&(node.type.name!=='text'||node.marks?.length))plainPrefix=false;
  restoreScopes(parent);
  restoreListScopes(position);
  while(referenceScopes.length&&position>=referenceScopes.at(-1).end)current=referenceScopes.pop().current;
  if(LIST_CONTAINER_TYPES.has(node.type.name)||['theoremBlock','mathBlock'].includes(node.type.name)){
   referenceScopes.push({current,end:position+node.nodeSize});
  }
  if(node.type.name==='footnote'){
   const explicit=node.attrs.number;
   if(explicit==null||explicit==='')stepCounter(profile,counters,'footnote');
   const value=explicit==null||explicit===''?counters.footnote:Number(explicit);
   if(Number.isInteger(value)){
    const formatted=profile.formats.footnote===undefined?null:
      formatCounter('footnote',{...counters,footnote:value},profile,appendix);
    footnotes.set(position,{counterValue:value,formatted});
   }
   return false;
  }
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
   const settings=node.type.name==='orderedList'&&!variant
     ?orderedListSettings(node,1+listScopes.filter(scope=>scope.ordered).length,
        listDeclarations??=parseEnumitemDeclarations(preamble)):null;
   const ref=settings?.ref??node.attrs?.enumitem?.ref??null;
   const pifont=variant?.kind==='pifont'?variant:null;
   const exam=variant?.kind==='exam'?variant:null;
   const examChoicesVariant=variant?.kind==='exam-choices'?variant:null;
   const ordered=node.type.name==='orderedList'&&(!variant||ref?.template!=null||Boolean(pifont?.auto)||Boolean(exam));
   // exam's \list ... \usecounter{...} resets its counter when the scope opens.
   if(exam&&EXAM_COUNTERS.includes(exam.counter))counters[exam.counter]=0;
   listScopes.push({node,ordered,template:ref?.template??null,exam,
     examChoices:examChoicesVariant,
     ordinal:(settings?.ordinal??listStartValue(node))-1,pifont,
     start:position+1,end:position+1+node.content.size});
  }else if((node.type.name==='listItem'||node.type.name==='descriptionItem')&&parent){
   const state=listScopes[listScopes.length-1];
   if(state&&state.node===parent&&state.examChoices&&node.attrs?.itemLabel==null){
    examChoices.push({mode:state.examChoices.mode,
      command:node.attrs?.itemCommand??'\\choice',
      correct:node.attrs?.choiceCorrect===true,position});
   }else if(state&&state.node===parent&&state.exam&&node.attrs?.itemLabel==null){
    const level=Number(state.exam.level)||0;
    const counter=state.exam.counter??EXAM_COUNTERS[level];
    counters[counter]=(counters[counter]??0)+1;
    // \question resets nothing by itself; the nested list scopes reset their
    // own counters via \usecounter when they open. A new part resets the
    // smaller levels only if the author opens the corresponding scope.
    const number=examItemNumber(level,counters);
    const points=examPointValue(node.attrs?.itemPoints);
    if(!points.resolved)examPoints.resolved=false;
    if(points.resolved)examPoints.total+=points.value;
    const recordPoints={points:points.value,pointsRaw:points.raw,pointsResolved:points.resolved};
    examPoints.answers.push({level,number,...recordPoints});
    if(level===0)examPoints.questions.push({number,...recordPoints});
    current=record({number,title:'',kind:'exam-item',type:['question','part','subpart','subsubpart'][level],
      anchor:number?`${['question','part','subpart','subsubpart'][level]}.${
        level===0?number:[counters.question,counters.partno,counters.subpart,counters.subsubpart].slice(0,level+1).join('.')}`:null,
      position,...recordPoints});
   }else if(state&&state.node===parent&&state.ordered&&node.attrs?.itemLabel==null){
    // \item[explicit] prints the given label without stepping the counter.
    state.ordinal++;
    if(state.pifont){
     const code=pifontLabelCode(state.pifont,state.ordinal);
     current=record({number:null,title:'',kind:'item',type:'item',position,
       symbol:code==null?null:{font:state.pifont.font,code}});
    }else{
     const ancestors=listScopes.filter(scope=>scope.ordered);
     const depth=ancestors.length;
     const prefix=ancestors.slice(0,-1).map((scope,i)=>i===1?'('+(scope.marker??'')+')':scope.marker).join('');
     state.marker=state.template!=null?listRefText(state.template,state.ordinal,counters,profile,appendix,ancestors)
       :itemCounterText(['arabic','alph','roman','Alph'][depth-1],state.ordinal);
     const number=state.template!=null?state.marker:prefix+state.marker;
     current=record({number,title:'',kind:'item',type:'item',position,
       anchor:number?`item.${number}`:null});
    }
   }
  }
  if(node.type.name==='blockquote'){
   const saved=node.attrs?.environmentSource;
   if(saved?.exerciseProvider==='qhas'&&['question','Mquestion'].includes(saved.name)){
    counters.GlobalQCounter=(counters.GlobalQCounter??0)+1;
    counters.QCounter=(counters.QCounter??0)+1;
    const prefix=formatCounter('subsection',counters,profile,appendix);
    const global=prefix?prefix+'.'+counters.GlobalQCounter:String(counters.GlobalQCounter);
    current=record({number:String(counters.QCounter),title:'',kind:'exam-item',type:'question',
      anchor:'q:'+global,position});
    add('q:'+global,current);
   }
  }
  if(node.type.name==='raw'&&node.attrs.packagePreview){
   const view=node.attrs.packagePreview;
   const {kind,name}=view;
   if(kind==='register')counters[name]??=0;
   if(kind==='total')totals.push({position,name});
   if(kind==='counter'){
    const key=profile.aliases[name]??name;
    if(Number.isInteger(counters[key]))packageValues.set(position,view.arabic?String(counters[key]):formatCounter(name,counters,profile,appendix));
   }
   if(kind==='float')packageValues.set(position,stepTheorem(null,name));
  }
  if(node.type.name==='counterDirective'){
   const declaration=counterDeclarationAt(node.attrs.expanded??node.attrs.latex,0);
   if(declaration){
    applyCounterDeclaration(profile,counters,declaration);
    if(declaration.kind==='refstepcounter'){
     const type=declaration.key,number=formatCounter(type,counters,profile,appendix);
     current=record({number,type,anchor:number?type+'.'+number:null,position});
    }
   }
   return false;
  }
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
   // qhas.sty resets both question counters at every subsection.
   if(heading.command==='subsection'){counters.GlobalQCounter=0;counters.QCounter=0;}
   if(heading.stepped){
    stepCounter(profile,counters,heading.command);
    Object.assign(counters,heading.counters);
   }
   const target=record({number:heading.stepped?heading.number:current.number,title:heading.text,
     kind:'heading',type:heading.command,anchor:heading.number?`${heading.command}.${heading.number}`:null,position});
   if(heading.stepped)current=target;
   add(node.attrs.label,target);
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
     lastTheorem=current;
    }else if(declaration?.numbered===false&&current.position==null&&lastTheorem){
     // Preserve the editor's previous-theorem fallback in a starred theorem
     // when there is no enclosing target. It ends with this environment.
     current=lastTheorem;
    }
    objects.set(position,{kind:'theorem',heading:display.heading,head:display.head,
      numberOnly:!!number&&!note&&declaration?.title?.trim()===''&&!!display.heading,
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
    const nextEquation=()=>{stepCounter(profile,counters,'equation');return formatCounter('equation',counters,profile,appendix);};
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
   const projected=node.type.name==='raw'&&node.attrs.preview?.type==='subfigures';
   if(projected)node=node.type.schema.nodeFromJSON(node.attrs.preview);
   const kind=floatKindFor(node);
   if(kind&&parent?.type.name!=='subfigures'){
    const algorithm=kind==='algorithm'&&node.type?.name==='blockquote';
    const previous=current;
    const caption=algorithm?algorithmCaptionFromNode(node):null;
    const numbered=hasNumberedCaption(node)&&node.attrs.captionNumbered!==false&&node.attrs.captionStarred!==true;
    const continued=continuedFloat(node);
    let number=null;
    const declaration=floatTypes[kind];
    const counter=declaration?.opaque?kind:declaration?.counter??kind;
    const longtable=node.attrs?.longtable?.environment==='longtable';
    if(longtable)stepCounter(profile,counters,counter);
    if(numbered){
     if(!continued&&!longtable)stepCounter(profile,counters,counter);
     number=formatCounter(counter,{...counters},profile,appendix);
    }
    const algorithmAnchorKind=algorithm&&node.attrs?.floatProvider==='algorithm2e'?'algocf':kind;
    if(algorithm)algorithmOrdinal+=1;
    current=record({number,title:algorithm?(caption??node.attrs.caption??''):(node.attrs.caption??node.attrs.path??''),kind,type:kind,anchor:number?`${algorithmAnchorKind}.${number}`:null,position,...(algorithm&&{ordinal:algorithmOrdinal})});
    if(numbered)objects.set(position,current);
    if(algorithm){
     const labels=Array.isArray(node.attrs.labels)&&node.attrs.labels.length
       ? node.attrs.labels
       : (node.attrs.label?[{key:node.attrs.label,beforeCaption:node.attrs.labelBeforeCaption===true}]:[]);
     for(const entry of labels){
      const target=entry.beforeCaption||!numbered?previous:current;
      add(entry.key,target&&target.kind!=='label'?{...target,position}:target);
     }
    }else add(node.attrs.label,current);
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
        if(!continued)stepCounter(profile,counters,kind);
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
      for(const [index,{node:child}] of childrenOf(node).entries()){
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
       if(projected){
        // The raw atom has one position. Never allocate child positions
        // that would collide with the following paragraph.
        const item={...subAssignments.get(child),position};
        (current.subfigures??=[])[index]=item;
        add(child.attrs?.label,item);
       }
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
   if(node.type.name==='blockquote'&&node.attrs?.algorithm2eSource){
    const lines=node.attrs.algorithm2eSource.lines??[];
    const algorithmRecord=current?.kind==='algorithm'?current:null;
    nodeChildren(node).forEach((entry,index)=>{
      const meta=lines[index];
      if(!meta)return;
      const lineNumber=meta.labelNumber==null?null:Number(meta.labelNumber);
      const linePosition=position+1+entry.offset;
      const lineAnchor=lineNumber==null?algorithmRecord?.anchor??null:
        (algorithmRecord?.ordinal?`AlgoLine.${algorithmRecord.ordinal}.${lineNumber}`:
          algorithmRecord?.anchor??null);
      const lineRecord=record({
        number:lineNumber==null?null:String(lineNumber),
        title:meta.kind??'',kind:'line',type:'line',position:linePosition,
        lineNumber,algorithmLine:true,
        anchor:lineAnchor,
      });
      for(const key of meta.labels??[]){
        add(key,lineNumber==null&&algorithmRecord?{...algorithmRecord,position:linePosition}:{...lineRecord});
      }
    });
    return false;
  }
  if(node.type.name==='blockquote'&&node.attrs?.algorithmicSource){
    const lines=node.attrs.algorithmicSource.lines??[];
    const algorithmRecord=current?.kind==='algorithm'?current:null;
    nodeChildren(node).forEach((entry,index)=>{
      const meta=lines[index];
      if(!meta)return;
      const lineNumber=meta.labelNumber==null?null:Number(meta.labelNumber);
      const linePosition=position+1+entry.offset;
      const lineRecord=record({
        number:lineNumber==null?null:String(lineNumber),
        title:meta.kind??'',kind:'line',type:'line',position:linePosition,
        lineNumber,algorithmLine:true,
        anchor:algorithmRecord?.anchor??null,
      });
      const visit=child=>{
        const type=child?.type?.name??child?.type;
        if(type==='label'&&child.attrs?.key!=null){
          add(child.attrs.key,{...lineRecord});
          return;
        }
        if(typeof child?.forEach==='function'){
          child.forEach(nested=>visit(nested));
        }else if(Array.isArray(child?.content)){
          child.content.forEach(visit);
        }
      };
      visit(entry.node);
    });
    return false;
  }
  if(node.type.name==='label'&&position>=mutedUntil&&
     !(parent?.type?.name==='paragraph'&&parent.attrs?.algorithmLine)){
     if(node.attrs?.command==='linelabel')
       add(node.attrs.key,record({number:null,title:'',kind:'line',type:'line',position}));
     else add(node.attrs.key,current.kind==='label'?{...current,position}:current);
   }
 });
 for(const {name,position} of totals)if(Number.isInteger(counters[name]))packageValues.set(position,String(counters[name]));
 const result={profile,headings,objects,labels,footnotes,examPoints,examChoices,packageValues,printEntries};cache.set(doc,result);return result;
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
export function displayPageNumber(index, { frontmatter = false, frontStart = 0, mainStart = null, pageOffset = 0, pageReset = 0 } = {}) {
  const inMain = frontmatter && mainStart !== null && index >= mainStart;
  let reset=pageOffset>0&&index>=pageOffset?1:0;
  if(pageReset){
    for(const at of String(pageReset).split(','))
      if(Number(at)<=index)reset=Math.max(reset,Number(at));
  }
  const inFront=frontmatter && index>=frontStart && !inMain;
  const value=index+1-Math.max(reset,inMain?mainStart:inFront?frontStart:0);
  return { text: inFront ? toRoman(value) : String(value), value, odd: value % 2 === 1 };
}
