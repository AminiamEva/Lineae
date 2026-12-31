import {inside,bounds} from './model.mjs';
import {around} from './ribbon-edits.mjs';
import {continuationScope} from './parse.mjs';
import {declarations} from './declarations.mjs';
import {readGlobalColumns} from '../latex/columns.mjs';
import {skipTrivia} from '../latex/source-structure.mjs';

const open='\\begin{tabular}',close='\\end{tabular}';
const longOpen='\\begin{longtable}',longClose='\\end{longtable}';

// Only an independent, single-column grid may install a TeX output routine.
// Do not fold floats, spans, repeated footers or arbitrary wrappers into it.
function selected(m){
  const [a,b]=bounds(m.selection),{block:t,part}=inside(m.doc,a);
  if(!m.xe||!m.doc.from||t?.type!=='table'||t.container||t.caption||t.tableAttrs||t.rows.length<2||
    t.fixedGrid&&!t.continuation||t.hasCline||t.dividers.some(d=>d.length!==1)||
    !part||a<part.bodyFrom||b>part.bodyTo||!t.rows.some(row=>row.includes(part)))return;
  const s=m.source,continued=t.continuation,scoped=continued?.scoped;
  const before=continued?(scoped?continuationScope:'')+longOpen:open;
  const after=continued?longClose+(scoped?'}':''):close;
  if(!s.startsWith(before,t.from)||!s.endsWith(after,t.to)||t.from+before.length!==t.columnFrom-1||
      t.to-after.length!==t.bodyTo||/\\(?:label|caption|footnote|refstepcounter|endfirsthead|endfoot|endlastfoot)\b/.test(s.slice(t.bodyFrom,t.bodyTo)))return;
  const first=t.rowRanges[0],marker=continued?.head;
  const edge=t.dividers[1]?.[0];
  const at=edge&&(!marker||edge.to<=marker.from)?edge.to:first.to;
  if(marker){
    if(at>marker.from||s.slice(at,marker.from).trim()||/[\[*]/.test(s[skipTrivia(s,marker.to)]))return;
  }else{
    if(t.rows.some(row=>row.some(cell=>cell.runs.some(r=>r.type==='raw'))))return;
    const begin='\\begin{document}';
    if(!s.endsWith(begin,m.doc.from))return;
    const preamble=s.slice(0,m.doc.from-begin.length);
    const profile=declarations(preamble,true);
    if(!profile.parsed||profile.parsed.definitions.has('longtable')||profile.parsed.definitions.has('tabular')||
      ['longtable','endhead','LTcaptype','stepcounter'].some(name=>profile.shadowed.has(name))||
      profile.parsed.documentClasses.some(c=>['beamer','standalone'].includes(c.name))||
      readGlobalColumns(preamble,'xelatex')!==1||/\\(?:onecolumn|twocolumn)\b/.test(s.slice(m.doc.from,t.from)))return;
    const i=m.doc.blocks.indexOf(t),prev=m.doc.blocks[i-1],next=m.doc.blocks[i+1];
    const prose=p=>p?.type==='paragraph';
    const gap=(from,to)=>/\r?\n[ \t]*\r?\n|\\par\b/.test(s.slice(from,to));
    if(prose(prev)&&!gap(prev.to,t.from)||prose(next)&&!gap(t.to,next.from))return;
  }
  return {t,part,marker,at};
}

export function tableContinuation(m){
  const grid=selected(m);
  return grid?!!grid.marker:null;
}

export function tableContinuationEdit(m,value){
  const grid=selected(m);
  if(!grid||value!==undefined&&value!==!grid.marker)return;
  const {t,part,marker,at}=grid;
  // LTcaptype suppresses the table counter. Give each such grid its own
  // longtable width record, so it cannot borrow the previous grid's aux data.
  const edges=(begin,end)=>[{from:t.from,to:t.columnFrom-1,insert:begin},{from:t.bodyTo,to:t.to,insert:end}];
  if(marker){
    const trim=t.continuation.scoped&&m.source[marker.to]===' '?1:0;
    const to=marker.to+trim;
    const letter=/[a-zA-Z@]/;
    const insert=letter.test(m.source[marker.from-1])&&letter.test(m.source[to])?' ':'';
    return around(m,[...edges(open,close),{from:marker.from,to,insert}]);
  }
  const edits=edges(continuationScope+longOpen,longClose+'}');
  edits.push({from:at,insert:'\\endhead '});
  // Once repeated, header glyphs no longer identify a unique source hit.
  const pos=t.rows[1][0].bodyFrom;
  const target=t.rows[0].includes(part)?{...m,selection:{anchor:pos,head:pos}}:m;
  return around(target,edits,'longtable');
}
