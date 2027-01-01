import {bounds,coversRuns,escapeText,hasLabel,inside} from './model.mjs';
import {markOpen,scopesAt,withPackages} from './prose.mjs';
import {insertStyledText} from './operations.mjs';
import {characterWrapper,paintCharacters} from './character-tools.mjs';
import {encodeSpaces} from './spaces.mjs';
import {namedColors} from './package-text.mjs';
import {declarations} from './declarations.mjs';

const emphasis=new Set(['bold','italic','underline','strike']);
const colour=value=>namedColors.has(value)||/^#[a-f0-9]{6}$/i.test(value);

// Capture visual attributes, never a link destination, user macro, label,
// package call or other source belonging to the original selection.
function typography(m,run){
  const marks=new Set();
  let foreground,background;
  for(const key of run.marks??[]){
    if(key.startsWith('color:')){
      if(colour(key.slice(6)))foreground=key;
    }else if(key.startsWith('background:')){
      if(colour(key.slice(11)))background='highlight:'+key.slice(11);
    }else if(key==='underline'){
      const t=run.scopes?.findLast(s=>s.mark==='underline'&&!s.link&&!s.internalLink);
      if(t)marks.add(m.source.startsWith('\\uwave',t.from)?'underline:wavy':
        m.source.startsWith('\\uuline',t.from)?'underline:double':'underline');
    }else if(markOpen(key)&&!/^(width|raise|resize):/.test(key))marks.add(key);
  }
  if(foreground)marks.add(foreground);
  if(background)marks.add(background);
  return [...marks];
}

function selectionRuns(m,layout,allowMath=false){
  const [a,b]=bounds(m.selection),{part}=inside(m.doc,a);
  if(!part?.runs||!scopesAt(part,a)||!scopesAt(part,b)||layout.inputOnly)return;
  const cells=layout.lines.filter(l=>l.part===part).flatMap(l=>l.cells);
  if(!coversRuns(part,cells,a,b))return;
  const runs=part.runs.filter(r=>a===b?r.from<=a&&r.to>=a:r.to>a&&r.from<b);
  for(const run of runs){
    if(run.type==='text'&&run.text!=='\n')continue;
    if(!allowMath||run.type!=='math'||run.display||run.from<a||run.to>b||
       hasLabel(m.source.slice(run.from,run.to)))return;
  }
  if(runs.length)return runs;
}

export function capturePaint(m,layout){
  const runs=selectionRuns(m,layout);
  if(!runs)return;
  const marks=runs.map(r=>typography(m,r));
  return marks[0].filter(key=>marks.every(group=>group.includes(key)));
}

export function applyPaint(m,layout,marks){
  if(selectionRuns(m,layout))return paintCharacters(m,marks);
}

export function copyTypography(m,layout,text){
  const runs=selectionRuns(m,layout,true);
  if(!runs)return;
  const [a,b]=bounds(m.selection);
  const chunks=[];
  for(const run of runs){
    if(run.type==='math'){
      chunks.push({math:true,text:m.source.slice(run.from,run.to),marks:typography(m,run)});
      continue;
    }
    const text=run.offsets?run.text:run.text.slice(Math.max(a-run.from,0),b-run.from);
    const marks=typography(m,run),prior=chunks.at(-1);
    if(prior&&!prior.math&&marks.length===prior.marks.length&&marks.every((k,i)=>prior.marks[i]===k))prior.text+=text;
    else chunks.push({text,marks});
  }
  if(chunks.some(c=>c.math||c.marks.length)&&chunks.map(c=>c.text).join('')===text)return chunks;
}

export function pasteTypography(m,layout,chunks,mode){
  const [a,b]=bounds(m.selection),{part}=inside(m.doc,a);
  if(a!==b&&!selectionRuns(m,layout,true))return;
  if(scopesAt(part,a)?.some(t=>t.mark.startsWith('highlight:')))return;
  const all=new Set();
  let body='';
  for(const [i,chunk] of chunks.entries()){
    const {text,marks,math}=chunk;
    const kept=mode==='merge'?marks.filter(k=>emphasis.has(k.split(':')[0])):marks;
    const [open,close]=characterWrapper(kept);
    for(const key of kept)all.add(key);
    // A separator next to math is not a leading or trailing blank.
    const left=!open&&chunks[i-1]?.math?body:'';
    const right=!close&&chunks[i+1]?.math?chunks[i+1].text:'';
    let value=math?text:encodeSpaces(escapeText(text),left,right);
    // Adjacent dollar delimiters would start display math. Change only
    // the touching formula, never the surrounding text or later formulas.
    const adjacent=i===0&&m.source[a-1]==='$'||i===chunks.length-1&&m.source[b]==='$';
    if(math&&!open&&value.startsWith('$')&&adjacent)
      value='\\('+value.slice(1,-1)+'\\)';
    body+=open+value+close;
  }
  if(!all.size&&!chunks.some(c=>c.math))return;
  const profile=m.doc.inherited??declarations(m.source.slice(0,m.doc.from),m.xe);
  if([...body.matchAll(/\\([a-zA-Z]+)/g)].some(([,name])=>profile.shadowed?.has(name)))return;
  return withPackages(m,insertStyledText(m,layout,body),[...all]);
}
