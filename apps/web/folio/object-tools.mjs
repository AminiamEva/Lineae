import {bounds,caret,inside,coversRuns,fitSize,escapeText} from './model.mjs';
import {around} from './ribbon-edits.mjs';
import {parseTblr,editTblrRow,editTblrColumn,mergeTblrCells,mergeTblrRows,splitTblrCell} from '../latex/tblr.mjs';
import {mergeTableSourceCells,mergeTableSourceRows,splitTableSourceCell,splitTableSourceRowspan} from '../latex/tabularx.mjs';

import {tableStyleParts} from '../latex/table-styles.mjs';
import {insertObject} from './operations.mjs';
import {packageDeclarations} from '../latex/packages.mjs';
import {minimalChange} from '../src/editor/source-eol.mjs';
import {readImageSpacing,writeImageSpacing,IMAGE_SPACING_DEFAULTS,parseImageBlock,rasterDrawingRanges,serializeSourceFigure,serializeImage,serializeSubfigures,imageWidthPattern} from '../latex/images.mjs';
import {validKeys} from './parse.mjs';
import {labelTaken} from './prose.mjs';
import {encodeSpaces} from './spaces.mjs';

const directions={l:'raggedright',c:'centering',r:'raggedleft'};
export const columnPrefix=dir=>'>{\\'+directions[dir]+'\\arraybackslash}';
const colKeys={leftCell:'l',centerCell:'c',rightCell:'r'};

// Verify the whole source region consumed by the command. An unobserved
// neighbouring cell cannot be merged just because both endpoints exist.
function tableSelection(m,layout){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,a);
  if(block?.type!=='table'||b>block.to||layout.inputOnly)return;
  const rows=block.rows;
  const verified=new Map();
  for(const line of layout.lines){
    if(line.block!==block)continue;
    if(!verified.has(line.part))verified.set(line.part,[]);
    verified.get(line.part).push(...line.cells);
  }
  const mapped=cell=>verified.has(cell)&&coversRuns(cell,verified.get(cell),cell.bodyFrom,cell.bodyTo);
  if(a===block.from&&b===block.to)return {block,mapped};
  const last=inside(m.doc,b).part;
  const i=rows.findIndex(row=>row.includes(part)),j=rows.findIndex(row=>row.includes(last));
  if(i<0||j<i||a<part.bodyFrom||b>last.bodyTo||!mapped(part)||!mapped(last))return;
  const l=rows[i].indexOf(part),r=rows[j].indexOf(last);
  return {block,mapped,i,j,l,r,part};
}

function tblrEdit(m,{block:t,mapped,i,j,l,r,part},key){
  if(!part)return;
  const start=t.gridFrom,src=m.source.slice(start,t.gridTo),pos=m.selection.head-start;
  let edit;
  if(key==='mergeCells'){
    if(i===j&&l<r&&t.rows[i].slice(l,r+1).every(mapped))edit=mergeTblrCells(src,i,l,r);
    if(i<j&&l===r&&t.rows.slice(i,j+1).every(row=>mapped(row[l])))edit=mergeTblrRows(src,i,j,l);
  }else if(i===j&&l===r){
    if(key==='removeRow'&&!t.rows[i].every(mapped))return;
    if(key==='removeColumn'&&t.rows.some(row=>!mapped(row[l])))return;
    if(key==='splitCell'&&part.columns)edit=splitTblrCell(src,i,l,pos);
    if(key==='row'||key==='removeRow')edit=editTblrRow(src,i,key==='removeRow',pos);
    if(key==='column'||key==='removeColumn')edit=editTblrColumn(src,i,l,pos,key==='removeColumn');
  }
  if(!edit)return;
  const {from,to,insert}=edit;
  const grid=parseTblr(src.slice(0,from)+insert+src.slice(to));
  if(!grid||grid.unsupported?.length)return;
  const row=grid.rows[Math.min(i+Number(key==='row'),grid.rows.length-1)];
  const cell=row?.[Math.min(l+Number(key==='column'),row.length-1)];
  if(cell)return {edits:[{from:start+from,to:start+to,insert}],next:caret(start+cell.from)};
}

function spanEdit(m,selected,merge){
  const {block:t,mapped,i,j,l,r,part}=selected;
  if(!part)return;
  if(t.family)return t.family==='tblr'?tblrEdit(m,selected,merge?'mergeCells':'splitCell'):undefined;
  const at=t.tableRange?.from??t.from;
  const region=m.source.slice(at,t.tableRange?.to??t.to);
  const style=t.tableAttrs&&tableStyleParts(region);
  if(t.tableAttrs&&!style)return;
  const start=at+(style?.from??0);
  const src=style?.body??region;
  let edit,vertical=false;
  if(merge){
    if(i===j&&l<r){
      if(!t.rows[i].slice(l,r+1).every(mapped))return;
      edit=mergeTableSourceCells(src,i,l,r);
    }else if(i<j&&l===r){
      if(t.rows.slice(i,j+1).some(row=>!mapped(row[l])))return;
      edit=mergeTableSourceRows(src,i,j,l);
      vertical=true;
    }
  }else if(part.columns&&i===j&&l===r){
    const at=m.selection.head-start;
    edit=splitTableSourceCell(src,i,l,at)??splitTableSourceRowspan(src,i,l,at);
  }
  if(!edit)return;
  const {from,to,insert,offset}=edit;
  const result=around(m,[{from:start+from,to:start+to,insert}],vertical?'multirow':undefined);
  if(!result)return;
  result.next=caret(start+offset+(result.edits.length>1?result.edits[0].insert.length:0));
  return result;
}

// Let TeX evaluate the available width inside the actual box, paragraph
// column or float. A fixed page width is wrong inside a minipage.
function gridEdit(m,selected,key){
  const {block:t,mapped,l,part}=selected;
  if(t.fixedGrid||t.stretch)return;
  const dir=colKeys[key];
  if(dir&&(!part||selected.r!==l||selected.i!==selected.j))return;
  if(!dir&&!t.rows.every(row=>row.every(mapped)))return;
  const count=t.align.length;
  const widths=[];
  const columns=t.columnRanges.map(({from,to})=>m.source.slice(from,to));
  for(const [index,col] of columns.entries()){
    if(dir&&index!==l)continue;
    const p=/^(?:>\{\\(?:centering|raggedright|raggedleft)\\arraybackslash\})?([pmb]\{.+\})$/.exec(col);
    if(dir){
      if(!p||t.align[index]===dir&&p[1]!==col)return;
      return around(m,[{...t.columnRanges[index],insert:columnPrefix(dir)+p[1]}],'array');
    }
    if(!p&&!/^[lcr]$/.test(col))return;
    if(key==='distribute'){
      const match=p&&/^[pmb]\{(\d+(?:\.\d+)?)pt\}$/.exec(p[1]);
      if(!match)return;
      widths.push(Number(match[1]));
    }
  }
  if(key==='distribute'){
    if(widths.every(w=>w===widths[0]))return;
    const average=widths.reduce((a,b)=>a+b,0)/count;
    if(average<1||!Number.isFinite(average))return;
    return around(m,t.columnRanges.map(({from,to},i)=>({
      from:from+columns[i].lastIndexOf('{')+1,to:to-1,insert:average.toFixed(4)+'pt'
    })));
  }
  if(key!=='fitTable')return;
  let edge=t.columnFrom;
  for(const {from,to} of t.columnRanges){
    if(/[^\s|]/.test(m.source.slice(edge,from)))return;
    edge=to;
  }
  if(/[^\s|]/.test(m.source.slice(edge,t.columnTo)))return;
  const rules=t.columns.split('|').length-1;
  const dim=fitSize(count,rules);
  const edits=t.columnRanges.map((range,i)=>({...range,insert:columnPrefix(t.align[i])+dim}));
  if(edits.every(({insert},i)=>insert===columns[i])){
    const op=around(m,t.columnRanges.map((range,i)=>({...range,insert:t.align[i]})));
    return {...op,fitted:true};
  }
  return around(m,edits,'array');
}

// Only discard a wrapper whose entire body is the selected graphic and
// optional alignment. A caption, label, comment or custom macro owns text.
function barePicture(m,node){
  if(node.subfigure||!node.commandFrom||!node.commandTo)return;
  const prefix=m.source.slice(node.from,node.commandFrom);
  const suffix=m.source.slice(node.commandTo,node.to);
  const match=/^\\begin\{(figure\*?|wrapfigure)\}([\s\S]*)$/.exec(prefix);
  if(!match||suffix.trim()!=='\\end{'+match[1]+'}')return;
  const header=match[2].trim().replace(/\\(?:centering|raggedright|raggedleft)$/,'').trim();
  if(match[1]==='wrapfigure'?!/^\{[rlioRLIO]\}\s*\{[^{}%]+\}$/.test(header):
      header&&!/^\[[htbpH!]+\]$/.test(header))return;
  return m.source.slice(node.commandFrom,node.commandTo);
}

export function objectState(m,layout,active){
  if(!m.xe||!layout||layout.inputOnly||layout.revision!=null&&layout.revision!==m.revision)return {};
  if(active?.type==='image'){
    const fields=imageFields(m,layout,active);
    if(!fields)return {canImageSettings:false};
    const cell=layout.objects.find(c=>c.atom===active);
    const {attrs,appearance,canFloat,frame}=fields;
    return {canImageSettings:true,picture:{
      attrs,appearance,canFloat,canUnwrap:!!barePicture(m,active),subfigure:!!frame,measure:cell.measure,viewport:cell.viewport,
      group:objectEdit(m,layout,active,'groupPictures')?frame?'ungroup':'group':'none',
      spacing:m.doc.from?readImageSpacing(m.source.slice(0,m.doc.from)):null,
    }};
  }
  const selection=tableSelection(m,layout);
  if(!selection)return {};
  const fit=gridEdit(m,selection,'fitTable');
  return {canMergeCells:!!spanEdit(m,selection,true),canSplitCell:!!spanEdit(m,selection,false),
    fitted:!!fit?.fitted,canFitTable:!!fit,canDistribute:!!gridEdit(m,selection,'distribute')};
}

export function objectEdit(m,layout,active,key,value){
  if(!m.xe||!layout||layout.inputOnly||layout.revision!=null&&layout.revision!==m.revision)return;
  if(key==='groupPictures')return active?.subfigure?ungroup(m,layout,active):groupPictures(m,layout);
  if(key==='subfigures')return insertGroup(m,layout,value?.paths);
  if(key==='addSubfigure'||key==='removeSubfigure')return editGroup(m,layout,active,key,value?.path);
  if(key==='imagePatch'){
    const fields=imageFields(m,layout,active);
    if(!fields||!value)return;
    const {attrs}=fields;
    const {centered,fixed,figure,wrap,captionEnabled,...patch}=value;
    if(wrap===false&&attrs.wrap||figure===false&&attrs.figure&&captionEnabled==null){
      const insert=barePicture(m,active);
      if(!insert)return;
      const {from,to}=active;
      return {edits:[{from,to,insert}],next:{anchor:from,head:from+insert.length}};
    }
    if(wrap&&!attrs.wrap)patch.mode='wrap';
    else if(figure&&!attrs.figure&&!attrs.wrap)patch.mode='figure';
    if(attrs.scale&&(patch.width||patch.height))patch.scale=null;
    if(fixed)patch.placement='H';
    if(captionEnabled!=null){
      if(!captionEnabled&&(attrs.caption||attrs.label))return;
      patch.caption=captionEnabled?'':null;
    }
    if('spacing' in patch){
      const before=readImageSpacing(m.source.slice(0,m.doc.from));
      patch.spacing=Object.fromEntries(Object.entries(patch.spacing).filter(([k,v])=>before[k]!==v));
    }
    return pictureEdit(m,layout,active,patch);
  }
  if(key==='imageSettings')return pictureEdit(m,layout,active,value);
  if(['row','column','removeRow','removeColumn'].includes(key)){
    const selection=tableSelection(m,layout);
    if(selection?.block.family==='tblr')return tblrEdit(m,selection,key);
    return;
  }
  if(!['mergeCells','splitCell','fitTable','distribute'].includes(key)&&!Object.hasOwn(colKeys,key))return;
  const selection=tableSelection(m,layout);
  if(!selection)return;
  if(key==='mergeCells'||key==='splitCell')return spanEdit(m,selection,key==='mergeCells');
  return gridEdit(m,selection,key);
}

const dimension=value=>imageWidthPattern.test(value)&&(!/^[.\d]/.test(value)||parseFloat(value)>0)&&
  (!value.includes('\\')||value[0]==='\\'||parseFloat(value)<=1);
const decimal=v=>/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(v);
const choices={
  captionPosition:['above','below'],align:['left','center','right'],placement:['htbp','tbp','h','t','b','p','H'],
  origin:['c','l','r','t','b','lt','lb','rt','rb'],wrapSide:['l','r','i','o'],
};
const limits={
  width:dimension,height:dimension,wrapWidth:dimension,
  scale:v=>decimal(v)&&Number(v)>=.1&&Number(v)<=2,
  angle:v=>decimal(v)&&Math.abs(Number(v))<=360,
  wrapLines:v=>/^[1-9]\d{0,2}$/.test(v),
  wrapOverhang:v=>/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:cm|mm|in|pt)$/.test(v),
};
const validPath=path=>typeof path==='string'&&/^[\p{L}\p{M}\p{N}_. -]+(?:\/[\p{L}\p{M}\p{N}_. -]+)*\.(?:png|jpe?g)$/iu.test(path)&&
  !path.split('/').some(part=>part==='.'||part==='..'||part.trim()!==part);

function groupSource(paths,eol,columns=Math.min(2,paths.length)){
  const width=(.96/columns).toFixed(2)+'\\linewidth';
  const children=paths.map(path=>({attrs:{width,path}}));
  return serializeSubfigures({spacing:'\\hfill'},children).trimEnd().replaceAll('\n',eol);
}

function insertGroup(m,layout,paths){
  if(!Array.isArray(paths)||!paths.length||!paths.every(validPath))return;
  const {anchor,head}=m.selection,{block}=inside(m.doc,head);
  if(anchor!==head||block?.type!=='paragraph'||block.container||block.wrapper||
     !layout.lines.some(l=>l.part===block&&l.stops.some(stop=>stop.pos===head)))return;
  const src=groupSource(paths,m.eol);
  if(parseImageBlock(src)?.content?.length!==paths.length)return;
  const offset=src.indexOf('\\includegraphics');
  const inserted=insertObject(m,src,false,offset);
  if(!inserted)return;
  return withSubcaption(m,inserted);
}
function withSubcaption(m,inserted){
  const loaded=m.doc.from?new Set(packageDeclarations(m.source.slice(0,m.doc.from))
    .filter(p=>p.scope==='document').map(p=>p.name)):m.doc.inherited?.loaded;
  if(!loaded||loaded.has('subfigure')||loaded.has('subfig'))return;
  const missing=['graphicx','subcaption'].filter(pkg=>!loaded.has(pkg));
  if(missing.length&&!m.doc.from)return;
  const op=around(m,inserted.edits,missing.join(','));
  if(!op)return;
  op.next=caret(inserted.next.head+(missing.length?op.edits[0].insert.length:0));
  return op;
}

// Regroup a contiguous selection (or the current image and its neighbour).
// A child is rewritten only if the graphics serializer reproduces the exact
// original command. This excludes custom options, captions or hidden notes.
function groupPictures(m,layout){
  const [from,end]=bounds(m.selection),blocks=m.doc.blocks;
  const first=blocks.findIndex(b=>b.from===from);
  if(first<0)return;
  const last=blocks[first].to===end?first+1:blocks.findIndex(b=>b.to===end);
  if(last<=first||!blocks[last])return;
  const to=blocks[last].to,children=[];
  for(let i=first;i<=last;i++){
    const node=blocks[i];
    if(node.type!=='image'||node.container||node.subfigure||!layout.objects.some(c=>c.atom===node)||
       i>first&&m.source.slice(blocks[i-1].to,node.from).trim())return;
    const source=m.source.slice(node.from,node.to);
    const attrs=parseImageBlock(source)?.attrs;
    if(attrs?.imageSource!==source||attrs.scale||attrs.height||attrs.totalheight||
       attrs.width&&!dimension(attrs.width)||serializeImage({...attrs,imageSource:null}).trimEnd()!==source)return;
    children.push({attrs});
  }
  const insert=serializeSubfigures({spacing:'\\hfill'},children).trimEnd().replaceAll('\n',m.eol);
  const parsed=parseImageBlock(insert);
  if(parsed?.content?.length!==children.length)return;
  return withSubcaption(m,{edits:[{from,to,insert}],next:caret(from+insert.indexOf('\\includegraphics'))});
}

function ungroup(m,layout,node){
  if(!imageFields(m,layout,node))return;
  const {groupFrom:from,groupTo:to,count,index}=node.subfigure;
  const children=m.doc.blocks.filter(b=>b.subfigure?.groupFrom===from);
  if(children.length!==count)return;
  const parts=[];
  for(const [i,child] of children.entries()){
    if(!layout.objects.some(c=>c.atom===child))return;
    const sub=child.subfigure;
    const lead=m.source.slice(i?children[i-1].subfigure.to:from,sub.from);
    if(i?!/^\s*(?:\\(?:hfill|quad|qquad))?\s*$/.test(lead):
         !/^\\begin\{figure\}\s*(?:\\centering\s*)?$/.test(lead))return;
    const frame=subframe(m,child);
    if(!frame)return;
    const {attrs,subWidth}=frame;
    // Preserve absolute image sizes. The enclosing subfigure supplied the
    // previous \linewidth. Other relative factors require the original box.
    if(attrs.width?.includes('\\')&&attrs.width!=='\\linewidth')return;
    const width=attrs.width==='\\linewidth'?subWidth:attrs.width;
    const body=serializeSourceFigure({...attrs,width});
    if(!body)return;
    const graphic=parseImageBlock(body)?.attrs.imageSource;
    if(!graphic)return;
    const inside=body.slice(figureOpen.length,-figureClose.length).trim();
    const plain=inside===graphic||inside.replace(/^\\centering\s*/,'')===graphic;
    parts.push(plain?graphic:body);
  }
  // The outer caption can describe several pictures. It cannot be
  // assigned to a single child without changing the reference semantics.
  if(!/^\s*\\end\{figure\}$/.test(m.source.slice(children.at(-1).subfigure.to,to)))return;
  const gap=m.eol.repeat(2),insert=parts.join(gap);
  const anchor=from+parts.slice(0,index).reduce((n,s)=>n+s.length+gap.length,0);
  return {edits:[{from,to,insert}],next:{anchor,head:anchor+parts[index].length}};
}

function editGroup(m,layout,node,key,path){
  const sub=node?.subfigure;
  if(!sub||!imageFields(m,layout,node))return;
  const {from,to,groupFrom,groupTo,index,count}=sub;
  const source=m.source.slice(groupFrom,groupTo);
  const parsed=parseImageBlock(source);
  if(parsed?.content?.length!==count)return;
  let edit;
  if(key==='addSubfigure'){
    if(!validPath(path))return;
    const generated=groupSource([path],m.eol,2);
    const child=generated.slice(generated.indexOf('\\begin{subfigure}'),generated.indexOf('\\end{subfigure}')+'\\end{subfigure}'.length);
    const insert='\\hfill'+m.eol+child;
    edit={from:to,to,insert};
  }else{
    // Delete a separator only when its extent is unambiguous. A manual
    // annotation or reference stays with the author in Source.
    if(count<2||/(?:%|\\label(?![A-Za-z@]))/.test(m.source.slice(from,to)))return;
    const before=index===count-1;
    const gap=parsed.attrs.separators?.[before?index-1:index]??'';
    if(!/^\s*(?:\\(?:hfill|quad|qquad))?\s*$/.test(gap))return;
    const at=before?from-gap.length:to;
    if(m.source.slice(at,at+gap.length)!==gap)return;
    edit={from:before?at:from,to:before?to:to+gap.length,insert:''};
  }
  const next=m.source.slice(groupFrom,edit.from)+edit.insert+m.source.slice(edit.to,groupTo);
  const restored=parseImageBlock(next);
  const adding=key==='addSubfigure';
  if(restored?.content?.length!==count+(adding?1:-1))return;
  const target=adding?index+1:Math.min(index,count-2);
  const range=rasterDrawingRanges(next,restored)[target];
  if(!range)return;
  return {edits:[edit],next:{anchor:groupFrom+range.from,head:groupFrom+range.to},preserveSourcePosition:true};
}

// The contents of a single subfigure have the same graphic, caption and
// label syntax as a figure. Reuse the source-preserving figure patcher
// on that inner body. The subfigure frame and sibling bytes stay local.
const figureOpen='\\begin{figure}',figureClose='\\end{figure}';
function subframe(m,node){
  const sub=node.subfigure;
  if(!sub)return;
  const raw=m.source.slice(sub.from,sub.to);
  const header=/^\\begin\{subfigure\}(\s*)(?:\[([tcb])\](\s*))?\{([^{}]+)\}/.exec(raw);
  if(!header||!imageWidthPattern.test(header[4]))return;
  const inner=raw.slice(header[0].length,-'\\end{subfigure}'.length);
  const source=figureOpen+inner+figureClose;
  const attrs=parseImageBlock(source)?.attrs;
  if(!attrs?.figureSource||attrs.path!==node.path||attrs.imageSource!==m.source.slice(node.from,node.to))return;
  const caption=m.doc.blocks.find(b=>b.type==='caption'&&b.from>=sub.from&&b.to<=sub.to);
  return {source,attrs,caption,header,subWidth:header[4],pos:header[2]??'c'};
}
function frameEdit(m,sub,frame,text,subWidth,pos){
  if(!text.startsWith(figureOpen)||!text.endsWith(figureClose))return;
  const {header}=frame;
  const opening=pos?'\\begin{subfigure}'+header[1]+'['+pos+']'+(header[3]??''):header[0].slice(0,header[0].lastIndexOf('{'));
  const insert=opening+'{'+(subWidth??frame.subWidth)+'}'+text.slice(figureOpen.length,-figureClose.length)+'\\end{subfigure}';
  const next=m.source.slice(sub.groupFrom,sub.from)+insert+m.source.slice(sub.to,sub.groupTo);
  const parsed=parseImageBlock(next);
  if(parsed?.content?.length!==sub.count)return;
  const range=rasterDrawingRanges(next,parsed)[sub.index];
  if(!range)return;
  return {edits:[{from:sub.from,to:sub.to,insert}],next:{anchor:sub.groupFrom+range.from,head:sub.groupFrom+range.to}};
}
function imageFields(m,layout,node){
  if(node?.type!=='image'||!layout.objects?.some(c=>c.atom===node))return;
  const [a,b]=bounds(m.selection);
  if(node.from!==a||node.to!==b)return;
  const frame=subframe(m,node);
  const source=frame?.source??m.source.slice(a,b);
  const attrs=frame?.attrs??parseImageBlock(source)?.attrs;
  if(!attrs||attrs.path!==node.path)return;
  const plain=source===attrs.imageSource;
  if(!plain&&!attrs.figureSource)return;
  const canFloat=plain&&!node.subfigure&&m.doc.blocks.includes(node)&&!node.container;
  const text=(frame?.caption??node.caption)?.runs.map(r=>r.text).join('')??'';
  // Never pass an already-escaped TeX caption back through escapeText.
  const caption=attrs.caption==null||attrs.caption===encodeSpaces(escapeText(text))?text:undefined;
  const appearance=canFloat&&serializeImage({...attrs,imageSource:null}).trimEnd()===source;
  return {source,attrs,canFloat:canFloat&&!node.decorated,caption,frame,appearance};
}

function pictureEdit(m,layout,node,values){
  if(!values)return;
  const {spacing,...changes}=values;
  if(!spacing)return editImage(m,layout,node,changes);
  if(!m.doc.from||!imageFields(m,layout,node))return;
  const before=m.source.slice(0,m.doc.from);
  const updated={};
  for(const [name,value] of Object.entries(spacing)){
    if(!Object.hasOwn(IMAGE_SPACING_DEFAULTS,name))return;
    if(value==null)updated[name]=IMAGE_SPACING_DEFAULTS[name];
    else if(/^(?:\d+(?:\.\d+)?|\.\d+)(?:pt|bp|cm|mm|em|in)$/.test(value))updated[name]=value;
    else return;
  }
  const op=Object.keys(changes).length?editImage(m,layout,node,changes):{edits:[],next:m.selection};
  if(!op)return;
  const [change]=minimalChange(before,writeImageSpacing(before,updated));
  if(change){
    const delta=change.insert.length-change.to+change.from;
    op.next={anchor:op.next.anchor+delta,head:op.next.head+delta};
    op.edits.unshift(change);
  }
  if(op.edits.length)return op;
}

function editImage(m,layout,node,values){
  const fields=imageFields(m,layout,node);
  if(!fields||!values)return;
  const {source,canFloat}=fields;
  let attrs=fields.attrs;
  const {mode,pos,subWidth,...changes}=values;
  if(pos!==undefined&&(!fields.frame||!['t','c','b'].includes(pos)))return;
  if(subWidth!==undefined&&(!fields.frame||typeof subWidth!=='string'||!dimension(subWidth)))return;
  if(fields.frame&&'placement' in changes)return;
  if(mode){
    if(!canFloat||!['figure','wrap'].includes(mode))return;
    const wrapper=mode==='wrap'?'wrapfigure':'figure';
    const args=mode==='wrap'?'{r}{0.4\\textwidth}':choices.placement.includes(changes.placement)?'['+changes.placement+']':'';
    const raw=['\\begin{'+wrapper+'}'+args,source,'\\end{'+wrapper+'}'].join(m.eol);
    attrs=parseImageBlock(raw)?.attrs;
    if(!attrs?.figureSource)return;
  }
  const floating=attrs.figure||attrs.wrap;
  for(const [key,value] of Object.entries(changes)){
    if(key.startsWith('wrap')&&!attrs.wrap||key==='placement'&&!attrs.figure||
       ['align','caption','label'].includes(key)&&!floating)return;
    if(key==='captionNumbered'){
      if(!attrs.captionEnabled||typeof value!=='boolean')return;
    }else if(Object.hasOwn(choices,key)||Object.hasOwn(limits,key)){
      if(value!==null&&(typeof value!=='string'||!(choices[key]?.includes(value)??limits[key](value))))return;
      if(value===null&&['wrapWidth','wrapSide'].includes(key))return;
    }else if(fields.appearance&&['flipH','flipV','border'].includes(key)){
      if(typeof value!=='boolean'||mode)return;
    }else if(fields.appearance&&(key==='borderColor'||key==='background')){
      if(mode||value!==null&&!/^#[a-f\d]{6}$/i.test(value))return;
      if(value)changes[key]=value.toUpperCase();
    }else if(fields.appearance&&key==='borderWidth'){
      if(mode||value!==null&&!/^\d+(?:\.\d+)?pt$/.test(value))return;
    }else if(key==='keepAspect'){
      if(typeof value!=='boolean')return;
    }else if(key==='trim'){
      if(!Array.isArray(value)||value.length!==4||!value.every(v=>/^(?:\d+(?:\.\d+)?|\.\d+)(?:pt|bp|in|mm|cm)$/.test(v)))return;
    }else if(key==='label'){
      if(value!==null&&(!validKeys(value,false)||value!==value.trim()||value!==attrs.label&&labelTaken(m,value)))return;
    }else if(key==='caption'){
      if(fields.caption===undefined||typeof value!=='string'||/[\r\n]/.test(value))return;
      changes.caption=encodeSpaces(escapeText(value));
    }else return;
  }
  const target={...attrs,...changes};
  if('align' in changes)target.centered=target.align==='center';
  if('placement' in changes)target.fixed=target.placement==='H';
  if('trim' in changes)target.clip=true;
  if('caption' in changes)target.captionEnabled=changes.caption!=null;
  if(target.label&&(!target.captionEnabled||target.captionNumbered===false))return;
  const style=fields.appearance&&(node.decorated||['flipH','flipV','border','background','borderColor','borderWidth'].some(k=>k in changes));
  const text=floating?serializeSourceFigure(target):style?serializeImage({...target,imageSource:null}).trimEnd():serializeImage(target);
  if(!text||source===text&&pos===undefined&&subWidth===undefined)return;
  // The source-preserving serializer may decline an unsupported key.
  // Reject the whole transaction if any of its requested changes was lost.
  const check=parseImageBlock(text)?.attrs;
  if(!check||check.path!==attrs.path)return;
  for(const [key,value] of Object.entries(changes)){
    const actual=check[key]??(['keepAspect','flipH','flipV','border'].includes(key)?false:
      key==='borderWidth'&&check.border?'0.4pt':key==='borderColor'&&check.border?'#000000':null);
    if(key==='trim'?value.join(' ')!==actual?.join(' '):actual!==value)return;
  }
  if(fields.frame)return frameEdit(m,node.subfigure,fields.frame,text,subWidth,pos);
  const pkg=changes.captionNumbered===false?'caption':style&&(target.background||target.borderColor)?'xcolor':mode==='wrap'?'wrapfig':changes.placement==='H'?'float':undefined;
  const op=around(m,[{from:node.from,to:node.to,insert:text}],pkg);
  if(!op)return;
  const start=node.from+(op.edits.length>1?op.edits[0].insert.length:0);
  op.next={anchor:start,head:start+text.length};
  return op;
}

export function imageSettings({m,layout,active,t,transact,focusPaper,protectedText,addSubfigure}){
  const fields=imageFields(m,layout,active);
  if(!fields)return protectedText();
  const {attrs,canFloat,frame}=fields,{revision}=m;
  const el=tag=>document.createElement(tag);
  const dialog=el('dialog'),form=el('form'),title=el('h2'),grid=el('section'),error=el('p');
  title.textContent=t('Picture','图片');
  dialog.className='insert-dialog picture-settings';
  dialog.setAttribute('aria-label',title.textContent);
  const names={
    figure:t('Float','浮动图'),wrap:t('Wrap text','文字环绕'),
    left:t('Left','左对齐'),center:t('Center','居中'),right:t('Right','右对齐')
  };
  const vertical={t:t('Top','顶部'),c:t('Center','居中'),b:t('Bottom','底部')};
  const inputs=[];
  function field(key,en,zh,group,values=choices[key],initial=attrs[key]){
    const label=el('label'),input=el(values?'select':'input');
    label.textContent=t(en,zh);
    input.name=key;
    if(values){
      for(const choice of key==='pos'?values:['',...values]){
        const option=el('option');
        option.value=choice;
        option.textContent=(key==='pos'?vertical[choice]:names[choice])||choice||(key==='mode'?t('In line','嵌入'):t('Default','默认'));
        input.append(option);
      }
      if(initial&&!values.includes(initial))input.add(new Option(initial,initial));
    }
    const toggle=['keepAspect','flipH','flipV','border'].includes(key);
    if(toggle){
      input.type='checkbox';
      input.checked=!!initial;
    }else input.value=initial??'';
    label.append(input);
    grid.append(label);
    const read=()=>toggle?input.checked:input.value.trim();
    inputs.push({label,group,key,read,initial:read()});
    return input;
  }
  if(frame){
    field('subWidth','Frame width','子图宽度',null,null,frame.subWidth);
    field('pos','Vertical align','垂直对齐',null,['t','c','b'],frame.pos);
  }
  field('width','Width','宽度').placeholder='0.5\\linewidth';
  field('height','Height','高度').placeholder='3cm';
  field('angle','Angle (°)','旋转 (°)');
  field('origin','Origin','旋转原点');
  field('scale','Scale (×)','缩放倍数');
  field('keepAspect','Lock aspect ratio','锁定比例');
  field('trim','Trim (L B R T)','裁切（左下右上）',null,null,attrs.trim?.join(' ')).placeholder='0pt 2pt 1pt 0pt';
  const mode=canFloat&&field('mode','Layout','布局',null,['figure','wrap']);
  if(canFloat||attrs.figure||attrs.wrap){
    field('align','Alignment','对齐','float');
    if(!frame)field('placement','Placement','位置','figure');
    field('wrapSide','Wrap side','环绕方向','wrap');
    field('wrapWidth','Wrap width','环绕宽度','wrap');
    field('wrapLines','Wrap lines','环绕行数','wrap');
    field('wrapOverhang','Overhang','伸出边距','wrap');
    const caption=field('caption','Caption','题注','float',null,fields.caption??attrs.caption);
    caption.readOnly=fields.caption===undefined;
    field('label','Label','标签','float');
  }
  const border=fields.appearance&&field('border','Border','边框');
  if(fields.appearance){
    field('background','Fill color','填充色（十六进制）').placeholder='#FFFFFF';
    field('borderWidth','Line width','边框宽度','border').placeholder='0.4pt';
    field('borderColor','Line color','边框颜色','border').placeholder='#000000';
    field('flipH','Flip horizontal','水平翻转');
    field('flipV','Flip vertical','垂直翻转');
  }
  if(m.doc.from){
    const spacing=readImageSpacing(m.source.slice(0,m.doc.from));
    const details=el('details'),summary=el('summary'),section=el('section');
    summary.textContent=t('Document spacing','全局图片间距');
    for(const [key,en,zh] of [['textfloatsep','Text to float','正文到浮动图'],['intextsep','In text','正文内间距'],
      ['floatsep','Between floats','浮动图之间'],['columnsep','Column gap','栏间距']]){
      const control=field(key,en,zh,null,null,spacing[key]);
      section.append(control.parentElement);
    }
    details.append(summary,section);
    details.style.gridColumn='1 / -1';
    grid.append(details);
  }
  if(border)border.onchange=visibility;
  function visibility(){
    const selected=mode?mode.value:attrs.figure?'figure':attrs.wrap?'wrap':'';
    for(const {label,group} of inputs)if(group)label.hidden=group==='border'?!border.checked:group==='float'?!selected:group!==selected;
  }
  if(mode)mode.onchange=visibility;
  visibility();
  const buttons=el('div'),cancel=el('button'),apply=el('button');
  cancel.type='button';cancel.textContent=t('Cancel','取消');
  cancel.onclick=()=>dialog.close();
  apply.textContent=t('Apply','应用');
  if(active.subfigure){
    const remove=el('button'),add=el('button');
    add.type=remove.type='button';
    add.textContent=t('Add picture…','添加子图…');
    remove.textContent=t('Remove picture','移除子图');
    remove.disabled=!editGroup(m,layout,active,'removeSubfigure');
    add.onclick=()=>{
      dialog.close();
      if(m.revision===revision)addSubfigure();
    };
    remove.onclick=()=>{
      dialog.close();
      if(m.revision===revision)transact(editGroup(m,layout,active,'removeSubfigure'));
    };
    if(addSubfigure)buttons.append(add);
    buttons.append(remove);
  }
  buttons.append(cancel,apply);
  error.setAttribute('role','alert');
  form.append(title,grid,error,buttons);
  form.onsubmit=e=>{
    e.preventDefault();
    if(m.revision!==revision){dialog.close();return;}
    const values={};
    for(const {label,key,read,initial} of inputs){
      const value=read();
      if(value!==initial&&Object.hasOwn(IMAGE_SPACING_DEFAULTS,key)){
        (values.spacing??={})[key]=value||null;
      }else if(!label.hidden&&value!==initial)
        values[key]=key==='trim'?value.split(/\s+/):value===''&&key!=='caption'?null:value;
    }
    if(!Object.keys(values).length){dialog.close();return;}
    const op=objectEdit(m,layout,active,'imageSettings',values);
    if(!op){error.textContent=t('Check the dimensions and caption. Complex options require Source.',
      '请检查尺寸和题注。复杂选项请在源码中编辑。');return;}
    dialog.close();
    transact(op);
  };
  dialog.onclose=()=>{dialog.remove();focusPaper();};
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();
}
