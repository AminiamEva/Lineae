import {bounds,inside} from './model.mjs';
import {clearStyle,markOpen,missingProjectPackage,scopesAt,withPackages} from './prose.mjs';
import {namedColors,runStyles} from './package-text.mjs';
import {declarations} from './declarations.mjs';
import {keepJoins} from './operations.mjs';

// Match the JS writer's document families. Never turn an arbitrary menu
// string into a fontspec command or require a platform-specific font.
const families=new Map();
for(const [face,names] of [
  ['roman',['Latin Modern Roman','Georgia','Times New Roman','Cambria','Palatino Linotype','SimSun','Songti SC']],
  ['sans',['Latin Modern Sans','Arial','Segoe UI','Microsoft YaHei','Helvetica Neue','Verdana','Calibri']],
  ['mono',['Latin Modern Mono','Consolas','Courier New','monospace']],
])for(const name of names)families.set(name,face);
const familyNames={roman:'Latin Modern Roman',sans:'Latin Modern Sans',mono:'Latin Modern Mono'};
const properties={fontFamily:'font',textColor:'color',highlight:'highlight',underlineStyle:'underline'};

function property(mark){
  if(mark==='font')return 'declaration';
  if(Object.hasOwn(familyNames,mark))return 'font';
  return mark.split(':',1)[0];
}
function choice(key,value){
  if(value==null||value===''||value==='auto')return '';
  if(key==='fontFamily')return families.get(value);
  if(key==='underlineStyle')return value==='single'?'underline':
    value==='double'||value==='wavy'?'underline:'+value:undefined;
  if(typeof value!=='string')return;
  if(/^#[0-9a-f]{3}$/i.test(value))value=value.replace(/[0-9a-f]/gi,c=>c+c);
  if(/^#[0-9a-f]{6}$/i.test(value))value=value.toUpperCase();
  else if(!namedColors.has(value))return;
  return properties[key]+':'+value;
}
export function characterWrapper(mark){
  if(Array.isArray(mark)){
    let open='',close='';
    for(const key of mark){
      const [prefix,suffix]=characterWrapper(key);
      open+=prefix;
      close=suffix+close;
    }
    return [open,close];
  }
  if(!mark)return ['',''];
  if(!mark.startsWith('highlight:'))return [markOpen(mark),'}'];
  const value=mark.slice(10),custom=value.startsWith('#');
  const define=custom?'\\definecolor{lineaehl}{HTML}{'+value.slice(1)+'}':'';
  return ['{'+define+'\\sethlcolor{'+(custom?'lineaehl':value)+'}\\hl{','}}'];
}
function eligible(part,a,b,runs){
  return !!(scopesAt(part,a)&&scopesAt(part,b)&&(a===b||
    runs?.length&&runs.every(r=>r.type==='text'&&r.text!=='\n')));
}
export function characterState(m,pending,part,runs){
  const [a,b]=bounds(m.selection);
  if(!eligible(part,a,b,runs))return {fontFamily:'',textColor:'',highlight:'',canSetCharacter:false,canHighlight:false};
  const all=a===b?[[...runStyles(scopesAt(part,a)),...pending]]:runs.map(r=>r.marks);
  const common=(prop,fallback='')=>{
    const pick=marks=>marks.findLast(k=>property(k)===prop)??fallback;
    const first=pick(all[0]);
    return all.every(marks=>pick(marks)===first)?first:'';
  };
  return {fontFamily:familyNames[common('font','roman')]??'',textColor:common('color').slice(6),
    highlight:common('background').slice(11),canSetCharacter:true,canHighlight:a!==b};
}

// Keep decorations inside their own immutable argument boundary. For
// example, colour over a bold word and an italic word needs two local
// splices, not an unbalanced brace across their style commands.
function decorate(m,part,runs,family,mark){
  const [a,b]=bounds(m.selection),s=m.source,spans=[];
  for(const run of runs){
    const last=spans.at(-1);
    if(last&&last.to===run.from&&last.scopes===run.scopes)last.to=Math.min(run.to,b);
    else spans.push({from:Math.max(a,run.from),to:Math.min(b,run.to),scopes:run.scopes});
  }
  const match=t=>!t.link&&!t.internalLink&&(family==='paint'
    ?/^(bold|italic|underline|strike|smallcaps|mono|sans|roman|superscript|subscript|box|font|color|size|highlight)(:|$)/.test(t.mark)
    :property(t.mark)===family);
  const edits=[];
  let start,end,delta=0;
  for(const span of spans){
    const {from,to,scopes=[]}=span;
    // Rebuild just the affected suffix of the stack. Retain the exact
    // bytes of inner wrappers, without ever giving soul a colour command
    // to parse or reversing the order when reopening a nested range.
    const cut=scopes.findIndex(t=>match(t)||property(t.mark)==='highlight'&&mark);
    const layers=cut<0?[]:scopes.slice(cut);
    let left=from,right=to,finish='',resume='',head='',tail='';
    for(const t of layers.toReversed()){
      const before=s.slice(t.from,t.bodyFrom),after=s.slice(t.bodyTo,t.to);
      if(before.includes('%')||after.includes('%'))return;
      if(!match(t)){
        if((left!==t.bodyFrom||right!==t.bodyTo)&&
           (t.link||t.internalLink||/^(width:|resize:|package|box)/.test(t.mark)))return;
        head=before+head;
        tail+=after;
      }
      if(left===t.bodyFrom)left=t.from;
      else finish+=after;
      if(right===t.bodyTo)right=t.to;
      else resume=before+resume;
    }
    if(left<(edits.at(-1)?.to??0)||!mark&&!head)return;
    // A control word at the end of the reopened declaration consumes
    // separator blanks. A terminator preserves the next visible space.
    if(/\\[a-zA-Z@]+\s*$/.test(resume)&&/\s/.test(s[right]))resume+='{}';
    const [prefix,suffix]=characterWrapper(mark);
    const open=finish+prefix+head,close=tail+suffix+resume;
    const insert=open+s.slice(from,to)+close;
    start??=left+delta+open.length;
    end=left+delta+insert.length-close.length;
    delta+=insert.length-(right-left);
    edits.push({from:left,to:right,insert});
  }
  const next=m.selection.anchor===a?{anchor:start,head:end}:{anchor:end,head:start};
  return keepJoins(s,part,{edits,next});
}

// Reuse the exact same range guards and package checks for format
// painter. Only the known visual attributes can cross a selection.
export function paintCharacters(m,marks){
  const [a,b]=bounds(m.selection),{part}=inside(m.doc,a);
  const runs=part?.runs?.filter(r=>r.from<b&&r.to>a);
  if(a===b||!eligible(part,a,b,runs))return;
  if(!marks.length){
    if(runs.some(r=>r.scopes?.some(t=>/^(width:|resize:|package)/.test(t.mark))))return;
    return clearStyle(m);
  }
  const profile=m.doc.inherited??declarations(m.source.slice(0,m.doc.from),m.xe);
  const [open]=characterWrapper(marks);
  if([...open.matchAll(/\\([a-zA-Z]+)/g)].some(([,name])=>profile.shadowed?.has(name)))return;
  return withPackages(m,decorate(m,part,runs,'paint',marks),marks);
}

export function characterEdit(m,key,value,pending=[]){
  if(!Object.hasOwn(properties,key))return;
  const family=properties[key],mark=choice(key,value);
  if(mark===undefined)return;
  const [a,b]=bounds(m.selection),{part}=inside(m.doc,a);
  const runs=a===b?null:part?.runs?.filter(r=>r.from<b&&r.to>a);
  if(!eligible(part,a,b,runs)||a===b&&family==='highlight')return;
  if(mark){
    const missing=missingProjectPackage(m,[mark]);
    if(missing)return {missing};
    const profile=m.doc.inherited??declarations(m.source.slice(0,m.doc.from),m.xe);
    const [open]=characterWrapper(mark);
    if([...open.matchAll(/\\([a-zA-Z]+)/g)].some(([,name])=>profile.shadowed?.has(name)))return;
  }
  if(a===b){
    const next=pending.filter(k=>property(k)!==family);
    if(mark)next.push(mark);
    return {pending:next};
  }
  if(!mark)return clearStyle(m,family)??decorate(m,part,runs,family,mark);
  return withPackages(m,decorate(m,part,runs,family,mark),[mark]);
}
