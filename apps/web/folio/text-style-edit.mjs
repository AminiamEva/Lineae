import {bounds,caret,guardInitial,inside} from './model.mjs';
import {keepJoins,textChange} from './operations.mjs';
import {controlPrefix,markOpen,missingProjectPackage,optionalBoundary,scopesAt,withPackages} from './prose.mjs';
import {runStyles} from './package-text.mjs';
import {declarations} from './declarations.mjs';
import {xcolorBaseColors} from '../latex/colors.mjs';

// The desktop menu, like latex-codec, chooses a TeX family, not a system
// font file. The active document class owns the actual faces.
const faces={roman:'Latin Modern Roman',sans:'Latin Modern Sans',mono:'Latin Modern Mono'};
const families=new Map([
  ...['Latin Modern Roman','Georgia','Times New Roman','Cambria','Palatino Linotype','SimSun','Songti SC'].map(v=>[v,'roman']),
  ...['Latin Modern Sans','Arial','Segoe UI','Microsoft YaHei','Helvetica Neue','Verdana','Calibri'].map(v=>[v,'sans']),
  ...['Latin Modern Mono','Consolas','Courier New','monospace'].map(v=>[v,'mono']),
]);
const family=k=>Object.hasOwn(faces,k)||k==='fontFamily:auto';
const category=k=>family(k)?'fontFamily':k.startsWith('color:')?'color':/^(?:underline(:|$)|underlineStyle:auto$)/.test(k)?'underlineStyle':
  /^(?:highlight|background):/.test(k)?'background':null;
const soul=t=>t.soul||t.mark.startsWith('highlight:');
const property=t=>t.link||t.internalLink?null:t.soul?'background':t.underlineStyle?'underlineStyle':category(t.mark);
function underlineOf(scopes){
  const t=scopes?.findLast(scope=>property(scope)==='underlineStyle');
  return t?.underlineStyle??(t?'single':'');
}
const hex=k=>{
  const v=k?.split(':')[1];
  return (Object.hasOwn(xcolorBaseColors,v)?xcolorBaseColors[v]:v?.startsWith('#')?v:'').toLowerCase();
};
function selected(part,a,b,runs){
  if(!part?.runs||a<part.bodyFrom||b>part.bodyTo||!scopesAt(part,a)||!scopesAt(part,b))return;
  if(a===b)return [runStyles(scopesAt(part,a))];
  if(!runs?.length||runs.some(r=>r.type!=='text'||r.text==='\n'))return;
  return runs.map(r=>r.marks);
}
export function textStyleState(m,pending,block,part,runs){
  const [a,b]=bounds(m.selection);
  if(m.xe)return {};
  const marks=selected(part,a,b,runs);
  const enabled=!!marks&&!block?.aligned;
  const uniform=(key,get)=>{
    if(!enabled)return '';
    const override=a===b&&pending.findLast(k=>category(k)===key);
    if(override)return get(override);
    const read=row=>get(row.findLast(k=>category(k)===key));
    const value=read(marks[0]);
    return marks.every(row=>read(row)===value)?value:'';
  };
  const scopes=enabled&&(a===b?[scopesAt(part,a)]:runs.map(r=>r.scopes??[]));
  const canSet=key=>enabled&&!scopes.some(stack=>stack.some(t=>!t.internalLink&&!t.link&&
    property(t)!==key&&t.styles?.some(k=>category(k)===key)));
  const override=a===b&&pending.findLast(k=>category(k)==='underlineStyle');
  let underlineStyle=enabled?underlineOf(scopes[0]):'';
  if(override)underlineStyle=override==='underline'?'single':override==='underlineStyle:auto'?'':override.split(':')[1];
  else if(enabled&&!scopes.every(stack=>underlineOf(stack)===underlineStyle))underlineStyle='';
  return {defaultFontFamily:faces.roman,fontFamily:uniform('fontFamily',k=>faces[k]??faces.roman),
    color:uniform('color',hex),backgroundColor:uniform('background',hex),
    underlineStyle,underline:!!underlineStyle,canSetUnderlineStyle:canSet('underlineStyle'),
    canSetFontFamily:canSet('fontFamily'),canSetColor:canSet('color'),
    canHighlight:a!==b&&canSet('background'),canSetBackground:canSet('background')};
}

function opening(mark){
  if(!mark.startsWith('highlight:'))return markOpen(mark);
  const value=mark.slice(10);
  const ink=value.startsWith('#')?'\\definecolor{lineaehl}{HTML}{'+value.slice(1).toUpperCase()+'}\\sethlcolor{lineaehl}':
    '\\sethlcolor{'+value+'}';
  return '{'+ink+'\\hl{';
}
const close=mark=>mark.startsWith('highlight:')?'}}':'}';

// Cut only at visible endpoints. Retain all unmodified source between them,
// deleting delimiters of replaced properties, including internal siblings.
// A split replays the exact prefix; never duplicate a link, comment or box.
function replace(m,block,part,runs,keys,mark,typing){
  const s=m.source,[lo,hi]=bounds(m.selection);
  const a=typing?lo:Math.max(lo,runs[0].from),b=typing?hi:Math.min(hi,runs.at(-1).to);
  const left=scopesAt(part,a),right=scopesAt(part,b);
  if(!left||!right)return;
  const removing=t=>keys?keys.has(property(t)):!t.link&&!t.internalLink;
  const open=t=>s.slice(t.from,t.bodyFrom);
  let shared=0;
  while(shared<left.length&&left[shared]===right[shared]&&!removing(left[shared])&&!soul(left[shared]))shared++;
  const L=left.slice(shared),R=right.slice(shared);
  let from=a,to=b;
  for(const t of L.toReversed())if(t.bodyFrom===from)from=t.from;
  for(const t of R.toReversed())if(t.bodyTo===to)to=t.to;
  const before=L.filter(t=>t.from<from),after=R.filter(t=>t.to>to);
  if([...before,...after].some(t=>t.link||t.internalLink||/^(?:resize|width|box|raise)\b/.test(t.mark)||
    t.mark==='package'&&!t.soul&&!t.underlineStyle||open(t).includes('%')))return;
  const cuts=[];
  for(const t of new Set(runs.flatMap(r=>r.scopes??[]))){
    if(!removing(t))continue;
    if(open(t).includes('%'))return;
    if(a<=t.from&&t.bodyFrom<=b)cuts.push([t.from,t.bodyFrom]);
    if(a<=t.bodyTo&&t.to<=b)cuts.push([t.bodyTo,t.to]);
  }
  let body='',at=a;
  cuts.sort((u,v)=>u[0]-v[0]);
  for(let n=0;n<cuts.length;n++){
    let [i,j]=cuts[n];
    while(cuts[n+1]?.[0]===j)j=cuts[++n][1];
    const guard=controlPrefix(s,part,i,s.slice(j,j+2));
    if(guard===undefined)return;
    body+=s.slice(at,i)+guard;
    at=j;
  }
  body+=s.slice(at,b);
  const retain=t=>!removing(t);
  const head=L.filter(retain).map(open).join('');
  const tail='}'.repeat(R.filter(retain).length);
  const wrap=typing??(typeof mark==='string'?{open:opening(mark),close:close(mark)}:mark);
  const prefix='}'.repeat(before.length)+(wrap?.open??'')+head;
  let reopen=after.map(open).join('');
  if(/\\[a-zA-Z@]+\s*$/.test(reopen)&&/\s/.test(s[to]))reopen+='{}';
  const suffix=tail+(wrap?.close??'')+reopen;
  let content=typing?.insert??body;
  if(!prefix&&optionalBoundary(s,block,part,from))
    content=guardInitial(content,block.type!=='list'||from!==part.bodyFrom);
  const guard=controlPrefix(s,part,from,prefix+content);
  const end=suffix?'':controlPrefix(s,part,b,s.slice(to,to+2));
  if(guard===undefined||end===undefined)return;
  const insert=guard+prefix+content+suffix+end;
  const start=from+guard.length+prefix.length,last=start+content.length;
  const next=typing?caret(start+typing.offset):m.selection.anchor===lo?
    {anchor:start,head:last}:{anchor:last,head:start};
  return keepJoins(s,part,{edits:[{from,to,insert}],next});
}

// The painter validates its semantic marks and groups by link owner.
export function textStyleDelimiters(marks){
  return {open:marks.map(opening).join(''),close:marks.map(close).join('')};
}
export function replaceTextStyles(m,block,part,runs,wrap){
  return replace(m,block,part,runs,null,wrap);
}

// soul must never receive a colour command or a link as its argument.
// Split at changes of enclosing text commands, keeping one undo step.
function highlight(m,block,part,runs,keys,mark){
  const groups=[];
  let outer;
  for(const run of runs){
    const scope=run.scopes?.findLast(t=>property(t)!=='background');
    if(!groups.length||scope!==outer)groups.push([]);
    groups.at(-1).push(run);
    outer=scope;
  }
  let start,end,delta=0;
  const edits=[];
  for(const group of groups){
    const op=replace(m,block,part,group,keys,mark);
    if(!op||op.edits.length!==1)return;
    const [edit]=op.edits;
    if(edit.from<edits.at(-1)?.to)return;
    const [a,b]=bounds(op.next);
    start??=a;
    end=b+delta;
    delta+=edit.insert.length-(edit.to-edit.from);
    edits.push(edit);
  }
  const next=m.selection.anchor<m.selection.head?{anchor:start,head:end}:{anchor:end,head:start};
  return {edits,next};
}

export function textStyleEdit(m,key,value,pending=[]){
  if(m.xe||!['fontFamily','color','highlight','background','underlineStyle'].includes(key))return;
  const [a,b]=bounds(m.selection),{part,block}=inside(m.doc,a);
  const runs=a===b?null:part?.runs?.filter(r=>r.to>a&&r.from<b);
  const state=textStyleState(m,[],block,part,runs);
  if(!state[({fontFamily:'canSetFontFamily',color:'canSetColor',highlight:'canHighlight',background:'canSetBackground',underlineStyle:'canSetUnderlineStyle'})[key]])return;
  const prop=key==='highlight'?'background':key;
  const clear=value==null||value===''||value==='auto'||key==='fontFamily'&&value===state.defaultFontFamily;
  let mark;
  if(!clear){
    if(key==='underlineStyle'){
      if(!['single','double','wavy'].includes(value))return;
      mark=value==='single'?'underline':'underline:'+value;
    }else if(key==='fontFamily'){
      mark=families.get(value);
      if(!mark)return;
    }else{
      if(typeof value!=='string'||!Object.hasOwn(xcolorBaseColors,value)&&!/^#[\da-f]{6}$/i.test(value))return;
      mark=key+':'+value.toLowerCase();
    }
    if(!m.doc.from&&!m.doc.inherited&&(/^(?:highlight|underline):/.test(mark)||mark.includes(':#')))return;
    const shadowed=(m.doc.inherited??declarations(m.doc.declarationPreamble??'')).shadowed;
    if([...opening(mark).matchAll(/\\([a-zA-Z]+)/g)].some(match=>shadowed?.has(match[1])))return;
    const missing=missingProjectPackage(m,[mark]);
    if(missing)return {missing};
  }
  const matches=k=>category(k)===prop;
  if(a===b){
    const next=pending.filter(k=>!matches(k));
    const current=key==='underlineStyle'?(state.underlineStyle==='single'?'underline':
      state.underlineStyle?'underline:'+state.underlineStyle:undefined):runStyles(scopesAt(part,a)).findLast(matches);
    if(current!==mark)next.push(mark??prop+':auto');
    return {pending:next};
  }
  if(!mark&&!runs.some(r=>r.scopes?.some(t=>property(t)===prop)))return {next:m.selection};
  if(mark&&key==='underlineStyle'&&state.underlineStyle===value)return {next:m.selection};
  if(mark&&key!=='underlineStyle'&&runs.every(r=>{
    const scope=r.scopes?.findLast(t=>property(t)===prop);
    return scope?.mark===mark&&!scope.soul;
  }))return {next:m.selection};
  const edit=mark&&key==='highlight'?highlight:replace;
  const op=edit(m,block,part,runs,new Set([prop]),mark);
  if(op)return mark?withPackages(m,op,[mark]):op;
}

export function styledTextChange(m,layout,text,pending=[]){
  if(m.xe||!pending.length||m.selection.anchor!==m.selection.head)return textChange(m,layout,text,pending);
  const at=m.selection.head,{block,part}=inside(m.doc,at);
  const keys=new Set(pending.map(category).filter(Boolean));
  const scopes=scopesAt(part,at);
  const marks=pending.filter(k=>!k.endsWith(':auto'));
  if(!keys.size||!scopes?.some(t=>keys.has(property(t))||soul(t)))return textChange(m,layout,text,marks);
  if(marks.some(k=>!markOpen(k)))return;
  const op=textChange(m,layout,text);
  const edit=op?.edits?.[0];
  if(op?.edits?.length!==1||edit.from!==at||edit.to!==at)return;
  return replace(m,block,part,[],keys,null,{insert:edit.insert,offset:op.next.head-at,
    open:marks.map(markOpen).join(''),close:'}'.repeat(marks.length)});
}
