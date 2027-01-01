import {packageDeclarations} from '../latex/packages.mjs';
import {documentOpening} from '../latex/source-structure.mjs';
import {minimalChange,sourceEndings,updateEndings,serializeSource} from '../src/editor/source-eol.mjs';
import {inside,caret} from './model.mjs';
import {insertObject} from './operations.mjs';

// Studio textareas expose LF. Keep untouched lines and their native EOLs,
// even in an imported file that mixes CRLF and LF.
function authored(source,code){
  const original=source.replace(/\r\n?/g,'\n'),next=code.replace(/\r\n?/g,'\n');
  if(original===next)return source;
  const [{from,to,insert}]=minimalChange(original,next);
  const start=sourceEndings(original.slice(0,from)).length;
  const endings=updateEndings(sourceEndings(source),[{from:start,
    to:start+sourceEndings(original.slice(from,to)).length,inserted:sourceEndings(insert).length}]);
  return serializeSource(next,endings);
}

export function drawingEditTarget(m,parent,{from,to,drawing},current,transact){
  const {revision,source,eol}=m;
  const valid=()=>current(m)&&m.revision===revision&&m.selection.anchor===from&&m.selection.head===to;
  if(!drawing||!valid())return;
  const root=m.doc.from?source:parent;
  const begin=root?documentOpening(root):-1;
  if(begin<0)return;
  const body=source.slice(from,to);
  return {body,before:root.slice(0,begin),replace(code,addition=''){
    if(!valid()||!code.trim()||addition&&!m.doc.from)return false;
    const next=authored(body,code);
    const edits=body===next?[]:minimalChange(body,next,from);
    const insert=addition?addition.trim().replace(/\r\n?|\n/g,eol)+eol:'';
    if(insert)edits.unshift({from:begin,to:begin,insert});
    const anchor=from+insert.length;
    if(edits.length)transact({edits,next:{anchor,head:anchor+next.length}});
    return true;
  }};
}

// Studio belongs to the host window. The insertion point and both parts of
// its single history step belong to the manuscript that launched it.
export function drawingTarget(m,parent,current,transact){
  const {revision,selection,source,eol}=m;
  const at=selection.head;
  const {block,part}=inside(m.doc,at);
  if(at!==selection.anchor||block?.type!=='paragraph'||part!==block||part.argument||block.wrapper)return;
  const root=m.doc.from?source:parent;
  const begin=root?documentOpening(root):-1;
  if(begin<0)return;
  const before=root.slice(0,begin);
  return {before,insert(body,addition,circuit=false){
    if(!current(m)||m.revision!==revision||m.selection.anchor!==at||m.selection.head!==at)return false;
    const normalize=text=>text.trim().replace(/\r\n?|\n/g,eol);
    const code=normalize(body);
    let staged=normalize(addition);
    if(!code&&!staged)return false;
    if(code){
      const loaded=new Set(packageDeclarations(before+eol+staged).filter(p=>p.scope==='document').map(p=>p.name));
      const needsCircuit=circuit||/\\begin\{circuitikz\}|\\ctikzset\b/.test(code);
      if(!loaded.has('circuitikz')&&(needsCircuit||!loaded.has('tikz')&&!loaded.has('pgfplots'))){
        const name=needsCircuit?'circuitikz':'tikz';
        staged='\\usepackage{'+name+'}'+(staged?eol+staged:'');
      }
    }
    // Never emit preamble commands inside an included chapter.
    if(staged&&!m.doc.from)return false;
    const edits=[];
    let head=at;
    if(staged){
      const insert=staged+eol;
      edits.push({from:begin,to:begin,insert});
      head+=insert.length;
    }
    if(code){
      // Resume in the trailing paragraph. At the end of a paragraph use
      // the same editable empty line as Enter, outside the opaque picture.
      const gap=eol.repeat(2);
      const body=at===part.bodyTo||part.emptyTo?code+gap+'\\strut{}':code;
      const op=insertObject(m,body,false,code.length+gap.length);
      if(!op)return false;
      edits.push(...op.edits);
      head+=op.next.head-at;
    }
    transact({edits,next:caret(head)});
    return true;
  }};
}
