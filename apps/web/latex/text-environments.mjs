import {sourceStructure,staticCommands} from './source-structure.mjs';
import {group,trivia,environmentEnd} from './tblr.mjs';
import {applyDeclaration,declarationEnvironments,neutralDeclaration} from './inline.mjs';
import {canonicalLanguage} from '../src/typesetting/paragraph-parameters.mjs';
import {environmentOwner} from './environment-definitions.mjs';
import {fullwidthOptions} from './fullwidth.mjs';
import {supportedMathBody} from './math-environments.mjs';
import {bodyColorContext,colorHex,mixedColor,texColor} from './colors.mjs';

// Only the class files that define an environment may import it: article,
// report and the extsizes extarticle have abstract; the five non-minimal
// classes have titlepage. ctexbook/ctexrep arrive already mapped to book/report
// by documentClassFromSource, so the sets name the canonical classes only.
// A classless call keeps the legacy abstract import (existing callers and
// fragments have no class context) and rejects titlepage, which stays Raw.
//
// Every entry shares the source-backed container in this file. Steps that add
// an environment add one entry here and their own semantics elsewhere; they
// must not introduce a second patch format.
const TEXT_ENVIRONMENTS=new Map([
  ['abstract',{classes:new Set(['article','report','extarticle','ctexart','amsart','amsbook','amsproc']),classless:true}],
  ['center',{}],
  ['quote',{blocksByDefault:false}],
  ['quotation',{}],
  ['verse',{}],
  ['altverse',{}],
  ['patverse',{}],
  ['titlepage',{classes:new Set(['article','report','book','extarticle','extbook','ctexart']),classless:false}],
  // \list has two mandatory arguments; trivlist has none. Both keep their
  // source and only the body becomes editable, never a guessed <ul>.
  ['list',{arguments:2}],
  ['trivlist',{}],
  ['flushleft',{}],
  ['flushright',{}],
  ['centering',{}],
  ['raggedleft',{}],
  ['raggedright',{}],
  ['sloppypar',{}],
  ['samepage',{}],
  // minipage/varwidth take [outer-pos][height][inner-pos]{width}. The
  // arguments stay outside the editable body and the box never splits.
  ['minipage',{optional:3,arguments:1,atomic:true}],
  ['varwidth',{optional:3,arguments:1,atomic:true,provider:'varwidth'}],
  ['spacing',{arguments:1,provider:'setspace'}],
  ['doublespace',{provider:'setspace'}],
  ['fullwidth',{optional:1,provider:'fullwidth'}],
  ['center*',{definition:'center'}],
  ['tightcenter',{definition:'tightcenter'}],
  ['color',{optional:1,arguments:1,color:true}],
  ['colormixin',{arguments:1,color:true}],
  // babel language scopes: otherlanguage must name a known language, otherwise
  // it stays Raw like any unsupported environment.
  ['english',{}],
  ['otherlanguage',{optional:1,arguments:1,language:true}],
]);
// \begin{small}, \begin{em}, ... are groups around the same font declaration
// the inline parser already understands.
for(const name of declarationEnvironments.keys())TEXT_ENVIRONMENTS.set(name,{});

function environmentAllowed(name,documentClass) {
  const config=TEXT_ENVIRONMENTS.get(name);
  if(!config?.classes)return true;
  if(!documentClass)return Boolean(config.classless);
  return config.classes.has(String(documentClass).toLowerCase());
}

function textEnvironmentAt(source,start,includeQuote,documentClass,environmentDefinitions) {
  const names=[...TEXT_ENVIRONMENTS].filter(([,config])=>includeQuote||config.blocksByDefault!==false)
    .map(([name])=>name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
  const open=new RegExp('^\\\\begin\\{('+names+')\\}').exec(source.slice(start));
  if(!open||!environmentAllowed(open[1],documentClass))return null;
  const config=TEXT_ENVIRONMENTS.get(open[1]);
  const owner=(config.provider||config.definition)&&environmentOwner(open[1],environmentDefinitions);
  if(config.provider&&environmentDefinitions&&owner.package!==config.provider)return null;
  if(config.definition){
    const definition=owner?.definition;
    if(!definition)return null;
    const canonical=code=>code.replace(/%[^\r\n]*|\s+/g,'');
    const expected=config.definition==='center'
      ? ['\\bgroup\\centering','\\egroup']
      : ['\\topsep=0.25\\onelineskip\\trivlist\\centering\\item\\relax','\\endtrivlist'];
    if(canonical(definition.begin)!==expected[0]||canonical(definition.end)!==expected[1])return null;
  }
  let bodyStart=start+open[0].length;
  const parameters=[];
  for(let i=0;i<(config.optional??0);i++){
    const at=trivia(source,bodyStart);
    if(source[at]!=='[')break;
    const option=group(source,at,'[',']');
    if(!option)return null;
    parameters.push(option.value);
    bodyStart=option.end;
  }
  for(let i=0;i<(config.arguments??0);i++){
    const argument=group(source,trivia(source,bodyStart));
    if(!argument)return null;
    parameters.push(argument.value);
    bodyStart=argument.end;
  }
  const close=environmentEnd(source,start,open[1]);
  const language=open[1]==='english'?'english':config.language?canonicalLanguage(parameters.at(-1)??''):null;
  if(config.language&&!language)return null;
  return close?{name:open[1],language,bodyStart,bodyEnd:close.start,end:close.end,atomic:Boolean(config.atomic),
    ...((config.provider||config.atomic||config.color)&&{parameters})}:null;
}

export function savedBoxRegisters(preamble){
  const registers=new Set();
  for(const token of staticCommands(preamble)){
    if(token.value!=='\\newsavebox')continue;
    const name=group(preamble,trivia(preamble,token.index+token.value.length))?.value.trim();
    if(name&&/^\\[A-Za-z]+$/.test(name))registers.add(name);
  }
  return registers;
}

export function savedBoxCommand(source){
  const text=source.trim();
  const register=/^\\newsavebox\s*\{\s*(\\[A-Za-z]+)\s*\}$/.exec(text);
  if(register)return {name:register[1],register:true};
  const use=/^\\usebox\s*\{\s*(\\[A-Za-z]+)\s*\}$/.exec(text);
  if(use)return {name:use[1]};
  const open=/^\\begin\{lrbox\}\s*\{\s*(\\[A-Za-z]+)\s*\}/.exec(text);
  if(!open||!text.endsWith('\\end{lrbox}'))return null;
  const body=text.slice(open[0].length,-'\\end{lrbox}'.length).trim(),parts=[];
  let end=0;
  const append=value=>{
    if(/[\\{}%$&#_^~]|(?:\r\n|\r|\n)[ \t]*(?:\r\n|\r|\n)/.test(value))return false;
    if(value)parts.push({text:value.replace(/\s+/g,' ')});
    return true;
  };
  for(const token of sourceStructure(body)){
    if(token.kind!=='inlineMath'||!supportedMathBody(token.latex)||!append(body.slice(end,token.index)))return {name:open[1],unsupported:true};
    parts.push({math:token.latex});
    end=token.end;
  }
  return append(body.slice(end))?{name:open[1],parts}:{name:open[1],unsupported:true};
}

export function textEnvironmentNames() {
  return [...TEXT_ENVIRONMENTS.keys()];
}

// These declarations are retained in the source, not approximated as CSS.
// Only leading declarations are separated from a paragraph. A declaration in
// the middle of unsupported text keeps that entire fragment Raw. The size
// declarations among them are reported as steps so the paragraph can carry
// their effect; the rest (\zihao, lengths, vspace) stay layout-only bytes.
const strippedDeclaration=/^\\(zihao\*?|setlength|addtolength|fontsize|selectfont|vspace\*?|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)(?![A-Za-z])/;
const sizeName=/^(tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)$/;
// Leading numeric line-breaking assignments take effect for this part only; the
// names match paragraphParameters keys so the layout can overlay them.
const lineBreakingDeclaration=/^\\(pretolerance|tolerance|linepenalty|hyphenpenalty|adjdemerits|doublehyphendemerits|finalhyphendemerits|lefthyphenmin|righthyphenmin)(?![A-Za-z])\s*(?:=\s*)?(-?\d+)/;
const PARAMETER_KEYS={pretolerance:'pretolerance',tolerance:'tolerance',linepenalty:'linePenalty',hyphenpenalty:'hyphenPenalty',adjdemerits:'adjDemerits',doublehyphendemerits:'doubleHyphenDemerits',finalhyphendemerits:'finalHyphenDemerits',lefthyphenmin:'leftHyphenMin',righthyphenmin:'rightHyphenMin'};
function contentStart(source,start,end) {
  let cursor=trivia(source,start);
  const steps=[],parameters={};
  while(cursor<end) {
    const parameter=lineBreakingDeclaration.exec(source.slice(cursor));
    if(parameter){
      parameters[PARAMETER_KEYS[parameter[1]]]=Number(parameter[2]);
      cursor=trivia(source,cursor+parameter[0].length);
      continue;
    }
    const command=strippedDeclaration.exec(source.slice(cursor));
    if(!command)break;
    let next=trivia(source,cursor+command[0].length);
    const count=/^(setlength|addtolength|fontsize)$/.test(command[1])?2:/^(zihao|vspace)/.test(command[1])?1:0;
    let valid=true;
    for(let i=0;i<count;i++){const arg=group(source,next);if(!arg||arg.end>end){valid=false;break;}next=trivia(source,arg.end);}
    if(!valid)break;
    if(sizeName.test(command[1]))steps.push({size:{name:command[1]}});
    else if(command[1]==='selectfont')steps.push({selectfont:true});
    else if(command[1]==='fontsize'){
      // \fontsize alone selects nothing; only a following \selectfont does.
      const sizeArg=group(source,trivia(source,cursor+command[0].length));
      const baselineArg=sizeArg&&group(source,trivia(source,sizeArg.end));
      const select=/^\\selectfont(?![A-Za-z])/.exec(source.slice(next));
      if(baselineArg&&select&&next+select[0].length<=end) {
        steps.push({size:{pt:Number.parseFloat(sizeArg.value),baseline:Number.parseFloat(baselineArg.value)}});
        next=trivia(source,next+select[0].length);
      }
    }
    cursor=next;
  }
  return {start:Math.min(cursor,end),steps,parameters};
}

export function importTextEnvironment(source,importChildren,{includeQuote=false,documentClass=null,declaration=null,environmentDefinitions,colors}={}) {
  const start=source.length-source.trimStart().length,env=textEnvironmentAt(source,start,includeQuote,documentClass,environmentDefinitions);
  if(!env || source.slice(env.end).trim() || [...sourceStructure(source)].some(t=>t.kind==='invalid'))return null;
  if(env.name==='spacing'&&!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(env.parameters[0]?.trim()))return null;
  if(env.name==='fullwidth'&&fullwidthOptions(env.parameters[0])===null)return null;
  const step=declarationEnvironments.get(env.name);
  const childDeclaration=step?applyDeclaration(declaration??neutralDeclaration(),step):declaration;
  let ink=null,scope=colors;
  if(env.name==='color'||env.name==='colormixin'){
    if(!scope||env.name==='colormixin'&&!scope.xxcolor||environmentDefinitions?.definitions.has(env.name))return null;
    if(env.name==='colormixin')scope={...scope,alternateExtension:'!'+env.parameters[0]+scope.alternateExtension};
    else {
      const color=texColor(env.parameters.at(-1),scope,env.parameters.length===2?env.parameters[0]:null);
      if(!color)return null;
      scope={...scope,current:color};
    }
    ink=colorHex(mixedColor(scope.current,scope));
    if(!ink)return null;
  }
  const content=[],parts=[];
  const append=(from,to,layout=true)=>{
    let partDeclaration=childDeclaration,parameters=null;
    if(layout){const stripped=contentStart(source,from,to);from=stripped.start;
      partDeclaration=stripped.steps.reduce((state,delta)=>applyDeclaration(state,delta),childDeclaration);
      if(Object.keys(stripped.parameters).length)parameters=stripped.parameters;}
    if(!source.slice(from,to).trim())return;
    const raw=source.slice(from,to);
    const nodes=importChildren(raw,partDeclaration??undefined,scope??undefined);
    scope=bodyColorContext(raw,scope);
    if(!nodes.length)return;
    // Snapshot values, never aliases into the editable AST. A nested container
    // already owns its source; storing its full snapshot again grows exponentially.
    const original=nodes.map(n=>n.attrs?.environmentSource?{type:'raw',attrs:{source:n.attrs.environmentSource.source}}:structuredClone(n));
    parts.push({from,to,index:content.length,count:nodes.length,nodes:original,protected:nodes.some(n=>n.type==='raw'),...(parameters&&{parameters})});content.push(...nodes);
  };
  const body=source.slice(env.bodyStart,env.bodyEnd);
  let cursor=env.bodyStart;
  for(const token of sourceStructure(body)) {
    const from=env.bodyStart+token.index,to=env.bodyStart+token.end;
    if(!token.topLevel || from<cursor)continue;
    if(token.kind==='blank' || token.value==='\\par') {
      append(cursor,from);cursor=to;
    } else if(token.kind==='displayMath') {
      append(cursor,from);append(from,to,false);cursor=to;
    } else if(token.kind==='begin') {
      const name=/^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
      const close=name?environmentEnd(source,from,name):null;
      // Literal environments have no emitted close token; conservatively keep
      // that remainder as one opaque child instead of guessing its boundary.
      if(!close || close.end>env.bodyEnd)break;
      append(cursor,from);append(from,close.end,false);cursor=close.end;
    }
  }
  append(cursor,env.bodyEnd);
  if(!content.length)content.push({type:'paragraph'});
  return {type:'blockquote',attrs:{latexEnvironment:env.name,
    ...(env.atomic&&{atomicBox:true}),
    ...(env.parameters&&{environmentParameters:env.parameters}),...(ink&&{environmentColor:ink}),
    environmentSource:{source,name:env.name,...(env.language&&{language:env.language}),parts,count:content.length}},content};
}

export function serializeTextEnvironment(node,serialize) {
  const saved=node.attrs?.environmentSource;
  if(!saved || node.type!=='blockquote' || node.attrs.latexEnvironment!==saved.name || node.content?.length!==saved.count)return null;
  if(!saved.parts.length)return node.content.every(n=>n.type==='paragraph'&&!n.content?.length)?saved.source:null;
  const edits=[];
  for(const part of saved.parts) {
    const current=node.content.slice(part.index,part.index+part.count);
    const before=part.nodes.map(serialize).join('').trim(),after=current.map(serialize).join('').trim();
    if(before===after)continue;
    if(part.protected || current.some(n=>n.type==='raw'))return null;
    const raw=saved.source.slice(part.from,part.to);
    // A noncanonical spelling is still displayed and exported losslessly, but
    // must be edited in Source mode until a safe mapping is available.
    if(raw.trim()!==before)return null;
    const leading=raw.match(/^\s*/)[0],trailing=raw.slice(leading.length).match(/\s*$/)[0];
    edits.push({from:part.from,to:part.to,value:leading+after+trailing});
  }
  return edits.reverse().reduce((s,e)=>s.slice(0,e.from)+e.value+s.slice(e.to),saved.source);
}
