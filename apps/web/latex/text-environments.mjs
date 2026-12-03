import {sourceStructure} from './source-structure.mjs';
import {group,trivia,environmentEnd} from './tblr.mjs';
import {applyDeclaration,declarationEnvironments,neutralDeclaration} from './inline.mjs';
import {canonicalLanguage} from '../src/typesetting/paragraph-parameters.mjs';

// Only the class files that define an environment may import it: article,
// report and the extsizes extarticle have abstract; the five non-minimal
// classes have titlepage. ctexbook/ctexrep arrive already mapped to book/report
// by documentClassFromSource, so the sets name the canonical classes only.
// A classless call keeps the legacy abstract import (existing callers and
// fragments have no class context) and rejects titlepage, which stays Raw.
const ABSTRACT_CLASSES=new Set(['article','report','extarticle','ctexart']);
const TITLEPAGE_CLASSES=new Set(['article','report','book','extarticle','extbook','ctexart']);

function environmentAllowed(name,documentClass) {
  if(name!=='abstract'&&name!=='titlepage')return true;
  if(!documentClass)return name==='abstract';
  const allowed=name==='abstract'?ABSTRACT_CLASSES:TITLEPAGE_CLASSES;
  return allowed.has(String(documentClass).toLowerCase());
}

// quote plus the environment forms LaTeX defines for font declarations and the
// babel language scope. otherlanguage must name a known language, otherwise it
// stays Raw like any unsupported environment.
function textEnvironmentAt(source,start,includeQuote,documentClass) {
  const open=/^\\begin\{(abstract|center|quote|titlepage|english|otherlanguage|small|footnotesize|scriptsize|large|sl|itshape|bfseries|ttfamily|em)\}/.exec(source.slice(start));
  if(!open||open[1]==='quote'&&!includeQuote||!environmentAllowed(open[1],documentClass))return null;
  let language=null,bodyStart=start+open[0].length;
  if(open[1]==='english')language='english';
  else if(open[1]==='otherlanguage'){
    let cursor=bodyStart;
    if(source[cursor]==='['){const close=source.indexOf(']',cursor);if(close<0)return null;cursor=close+1;}
    const argument=group(source,cursor);
    language=argument?canonicalLanguage(argument.value):null;
    if(!language)return null;
    bodyStart=argument.end;
  }
  const close=environmentEnd(source,start,open[1]);
  return close?{name:open[1],language,bodyStart,bodyEnd:close.start,end:close.end}:null;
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

export function importTextEnvironment(source,importChildren,{includeQuote=false,documentClass=null,declaration=null}={}) {
  const start=source.length-source.trimStart().length,env=textEnvironmentAt(source,start,includeQuote,documentClass);
  if(!env || source.slice(env.end).trim() || [...sourceStructure(source)].some(t=>t.kind==='invalid'))return null;
  const step=declarationEnvironments.get(env.name);
  const childDeclaration=step?applyDeclaration(declaration??neutralDeclaration(),step):declaration;
  const content=[],parts=[];
  const append=(from,to,layout=true)=>{
    let partDeclaration=childDeclaration,parameters=null;
    if(layout){const stripped=contentStart(source,from,to);from=stripped.start;
      partDeclaration=stripped.steps.reduce((state,delta)=>applyDeclaration(state,delta),childDeclaration);
      if(Object.keys(stripped.parameters).length)parameters=stripped.parameters;}
    if(!source.slice(from,to).trim())return;
    const nodes=importChildren(source.slice(from,to),partDeclaration);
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
  return {type:'blockquote',attrs:{latexEnvironment:env.name,environmentSource:{source,name:env.name,...(env.language&&{language:env.language}),parts,count:content.length}},content};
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
