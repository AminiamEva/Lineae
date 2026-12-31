import {sourceStructure} from './source-structure.mjs';
import {parseColumnTable} from './tabularx.mjs';
import {clean,delimiters,environmentEnd,group,importSourceTable,trivia} from './tblr.mjs';
import {colorHex,texColor} from './colors.mjs';
import {xeLengthSp} from './geometry.mjs';

const niceEnvironment=/^(?:NiceTabularX?|Nice(?:Array|Matrix))$/;

function fields(source){
  const commas=delimiters(source,[',']);
  if(!commas)return null;
  let from=0;
  return [...commas,{index:source.length,end:source.length}].flatMap(token=>{
    const value=clean(source.slice(from,token.index));
    from=token.end;
    if(!value)return [];
    const match=/^([^=]+?)(?:\s*=\s*(.+))?$/.exec(value);
    return match?[[match[1].trim(),match[2]?.replace(/^\{([\s\S]*)\}$/,'$1').trim()??null]]:[['',null]];
  });
}

function resolveInk(value,colors){
  return value&&colors?colorHex(texColor(value,colors)):null;
}

function readOptions(options,colors){
  const result={horizontal:null,vertical:null,borderColor:null,borderWidth:.4*96/72.27,dotColor:null};
  for(const option of options){
    const keys=fields(option);
    if(!keys)return null;
    for(const [key,value] of keys){
      if(key==='hvlines'&&value===null)result.horizontal=result.vertical='all';
      else if(key==='hlines'||key==='vlines'){
        const list=value===null?'all':/^\d+(?:\s*,\s*\d+)*$/.test(value)?value.split(',').map(Number):null;
        if(!list)return null;
        result[key==='hlines'?'horizontal':'vertical']=list;
      }else if(key==='rules/color'){
        result.borderColor=resolveInk(value,colors);
        if(!result.borderColor)return null;
      }else if(key==='rules/width'){
        const width=value===null?null:xeLengthSp(value);
        if(width===null||width<0)return null;
        result.borderWidth=width*96/(65536*72.27);
      }else if(key==='xdots/color'){
        result.dotColor=resolveInk(value,colors);
        if(!result.dotColor)return null;
      }else return null;
    }
  }
  return result;
}

function blockCell(source,defaultAlign,colors){
  const head=/^\\Block(?![A-Za-z@])/.exec(source);
  if(!head)return null;
  let at=trivia(source,head[0].length);
  const keys=group(source,at,'[',']');
  if(keys)at=trivia(source,keys.end);
  const size=group(source,at);
  if(!size)return null;
  const extent=clean(size.value);
  const range=extent?/^(\d*|\*)\s*-\s*(\d*|\*)$/.exec(extent):['','1','1'];
  const from=trivia(source,size.end);
  const box=group(source,from);
  if(!range||!box||trivia(source,box.end)<source.length)return null;
  const options=fields(keys?.value??'');
  if(!options)return null;
  const result={rows:Number(range[1])||0,columns:Number(range[2])||0,
    align:Number(range[2])===1?defaultAlign:'center',vertical:'center',defaultVertical:true};
  if(range[1]==='*'||!range[1])result.rows=null;
  if(range[2]==='*'||!range[2])result.columns=null;
  if(result.rows===0||result.columns===0)return null;
  for(const [key,value] of options){
    if(value===null&&/^[lcr]$/.test(key))result.align={l:'left',c:'center',r:'right'}[key];
    else if(value===null&&/^[tbm]$/.test(key)){
      result.vertical={t:'top',b:'bottom',m:'center'}[key];
      result.defaultVertical=false;
    }
    else if(key==='fill'||key==='draw'||key==='color'){
      result[key]=key==='draw'&&value===null?'currentColor':resolveInk(value,colors);
      if(!result[key])return null;
    }else if(key==='line-width'){
      const width=value===null?null:xeLengthSp(value);
      if(width===null||width<=0)return null;
      result.lineWidth=width*96/(65536*72.27);
    }else return null;
  }
  const start=trivia(source,from+1);
  const text=source.slice(start,box.end-1).trimEnd();
  return {...result,start,stop:start+text.length,text};
}

const dotDirections={Ldots:[0,1],Cdots:[0,1],Vdots:[1,0],Ddots:[1,1],Iddots:[1,-1]};
function projectDots(table){
  const dots=[];
  const isDot=cell=>/^\\(Ldots|Cdots|Vdots|Ddots|Iddots)(?![A-Za-z@])/.exec(cell.text);
  const endpoints=new Set();
  for(const [row,cells] of table.rows.entries()){
    for(const cell of cells){
      const command=isDot(cell);
      if(!command)continue;
      if(cell.text!==command[0]||cell.attrs.rowspan!==1||cell.attrs.colspan!==1)return null;
      const col=cell.column,[dy,dx]=dotDirections[command[1]];
      const scan=direction=>{
        let r=row,c=col;
        while(table.sourceRows[r]?.[c]){
          r+=direction*dy;c+=direction*dx;
          const next=table.sourceRows[r]?.[c];
          if(next?.text&&!isDot(next))return [r,c];
        }
        return null;
      };
      const first=scan(-1),last=scan(1);
      if(!first||!last)return null;
      const key=command[1]+':'+first+':'+last;
      if(!endpoints.has(key)){
        dots.push({kind:command[1],first,last});
        endpoints.add(key);
      }
      cell.dash=true;
      cell.attrs.tblrStyle.niceDots=true;
    }
  }
  return dots;
}

function decorations(source,colors,tikz){
  const items=[];
  let at=trivia(source);
  const next=(open='{',end='}')=>{
    const part=group(source,at,open,end);
    if(part)at=trivia(source,part.end);
    return part;
  };
  const point=value=>{
    const match=/^(\d+)-(\d+)$/.exec(value);
    return match&&[Number(match[1])-1,Number(match[2])-1];
  };
  while(at<source.length){
    const command=/^\\(rectanglecolor|cellcolor|rowcolor|columncolor|tikz)(?![A-Za-z@])/.exec(source.slice(at));
    if(!command)return null;
    at=trivia(source,at+command[0].length);
    const kind=command[1];
    if(kind==='tikz'){
      if(!tikz||!/^\\draw(?![A-Za-z@])/.test(source.slice(at)))return null;
      at=trivia(source,at+5);
      const options=next('[',']');
      let ink=null,weight=.4*96/72.27;
      for(const [key,value] of fields(options?.value??'')??[['',null]]){
        if(key==='line width'){
          const amount=value===null?null:xeLengthSp(value);
          if(amount===null||amount<=0)return null;
          weight=amount*96/(65536*72.27);
        }else{
          ink=resolveInk(key==='draw'?value:key,colors);
          if(!ink||value!==null&&key!=='draw')return null;
        }
      }
      const draw=/^\(\s*(\d+)\s*-\|\s*(\d+)\s*\)\s*--\s*\(\s*(\d+)\s*-\|\s*(\d+)\s*\)\s*;/.exec(source.slice(at));
      if(!draw)return null;
      const [row,col,toRow,toCol]=draw.slice(1).map(value=>Number(value)-1);
      items.push({type:'line',row,col,toRow,toCol,ink,weight});
      at=trivia(source,at+draw[0].length);
      continue;
    }
    const model=next('[',']');
    const name=next(),coordinates=next();
    const color=name&&colors&&colorHex(texColor(clean(name.value),colors,model?clean(model.value):null));
    if(!color||!coordinates)return null;
    const groups=clean(coordinates.value).split(/\s*,\s*/);
    if(kind==='rectanglecolor'){
      const end=next();
      const start=point(groups[0]),stop=end&&point(clean(end.value));
      if(groups.length!==1||!start||!stop)return null;
      items.push({type:'fill',row:start[0],col:start[1],bottom:stop[0]+1,right:stop[1]+1,fill:color});
    }else for(const value of groups){
      if(kind==='cellcolor'){
        const position=point(value);
        if(!position)return null;
        const [row,col]=position;
        items.push({type:'fill',row,col,bottom:row+1,right:col+1,fill:color});
      }else{
        if(!/^\d+$/.test(value))return null;
        const index=Number(value)-1;
        items.push({type:'fill',...(kind==='rowcolor'?{row:index,bottom:index+1,col:0,right:null}:
          {row:0,bottom:null,col:index,right:index+1}),fill:color});
      }
    }
  }
  return items;
}

function projectBlocks(table,colors){
  const rows=table.rows.length,columns=table.metadata.specs.length;
  const occupied=Array.from({length:rows},()=>Array(columns).fill(false)),blocks=[];
  for(const [row,cells] of table.rows.entries()){
    for(const cell of cells){
      const col=cell.column;
      if(occupied[row][col])continue;
      if(!/^\\Block(?![A-Za-z@])/.test(cell.text))continue;
      const box=blockCell(cell.text,cell.attrs.align,colors);
      if(!box||cell.attrs.colspan!==1)return null;
      const {start,stop,text,rows:count,columns:span,...style}=box;
      const bottom=row+(count??rows-row),right=col+(span??columns-col);
      if(bottom>rows||right>columns)return null;
      for(let r=row;r<bottom;r++)for(let c=col;c<right;c++){
        if(r===row&&c===col)continue;
        const slot=table.sourceRows[r][c];
        if(occupied[r][c]||slot?.text||slot?.attrs.colspan!==1)return null;
        occupied[r][c]=true;
      }
      cell.to=cell.from+stop;cell.from+=start;cell.text=text;
      Object.assign(cell.attrs,{rowspan:bottom-row,colspan:right-col,align:style.align});
      cell.attrs.tblrStyle.niceBlock={vertical:style.vertical,overlay:bottom-row>1&&right-col>1,color:style.color};
      blocks.push({row,col,bottom,right,defaultVertical:style.defaultVertical,
        fill:style.fill,draw:style.draw??style.color,lineWidth:style.lineWidth});
    }
  }
  table.rows=table.rows.map((cells,row)=>cells.filter(cell=>!occupied[row][cell.column]));
  return blocks;
}

export function niceTable(source,definitions,colors){
  const wrapped=/^\s*(\\\[|\$\$)/.exec(source);
  const from=trivia(source,wrapped?.[0].length??0);
  const begin=/^\\begin\{([^{}]+)\}/.exec(source.slice(from));
  const name=begin?.[1];
  if(!niceEnvironment.test(name)||definitions?.definitions?.has(name))return null;
  const text=name.startsWith('NiceTabular'),matrix=name.endsWith('Matrix'),wide=name==='NiceTabularX';
  if(text===Boolean(wrapped))return null;
  const close=environmentEnd(source.slice(from),0,name);
  if(!close||clean(source.slice(from+close.end))!==(wrapped?.[1]==='\\['?'\\]':wrapped?'$$':''))return null;
  let cursor=trivia(source,from+begin[0].length);
  const next=(open='{',end='}')=>{
    const part=group(source,cursor,open,end);
    if(part)cursor=trivia(source,part.end);
    return part;
  };
  const width=wide?next():null;
  if(wide&&!width)return null;
  const first=next('[',']');
  const columns=matrix?null:next();
  if(!matrix&&!columns)return null;
  const second=matrix?null:next('[',']');
  const options=readOptions([first,second].filter(Boolean).map(part=>part.value),colors);
  if(!options)return null;
  const end=from+close.start;
  let body=source.slice(cursor,end);
  const tikz=definitions.packages.some(pkg=>pkg.name==='tikz');
  let before=[],after=[];
  const codeBefore=/^\\CodeBefore(?![A-Za-z@])/.exec(body);
  if(codeBefore){
    const marker=[...sourceStructure(body)].find(token=>token.topLevel&&token.value==='\\Body');
    if(!marker)return null;
    before=decorations(body.slice(codeBefore[0].length,marker.index),colors,tikz);
    if(!before)return null;
    cursor+=trivia(body,marker.end);
    body=source.slice(cursor,end);
  }
  const codeAfter=[...sourceStructure(body)].find(token=>token.topLevel&&token.value==='\\CodeAfter');
  if(codeAfter){
    after=decorations(body.slice(codeAfter.end),colors,tikz);
    if(!after)return null;
    body=body.slice(0,codeAfter.index);
  }
  let columnsText=columns?.value;
  if(matrix){
    const tokens=delimiters(body,['&','\\\\']);
    if(!tokens)return null;
    let count=1,max=1;
    for(const token of tokens){
      if(token.value==='&')max=Math.max(max,++count);
      else count=1;
    }
    columnsText='c'.repeat(max);
  }
  const env=wide?'tabularx':'tabular';
  const prefix='\\begin{'+env+'}'+(width?'{'+width.value+'}':'')+'{'+columnsText+'}';
  const tabcolsep=text?undefined:5*96/72.27;
  const table=parseColumnTable(prefix+body+'\\end{'+env+'}',env,{standard:true,colors,
    columnTypes:definitions?.columnTypes,tabcolsep,...(wide&&{xColumn:'p'})});
  if(!table||table.unsupported.length)return null;
  const blocks=projectBlocks(table,colors);
  const dots=blocks&&projectDots(table);
  if(!dots)return null;
  const rowCount=table.rows.length,colCount=table.metadata.specs.length;
  for(const item of [...before,...after]){
    if(item.row<0||item.col<0)return null;
    if(item.type==='fill'){
      item.bottom??=rowCount;item.right??=colCount;
      if(item.row>=item.bottom||item.col>=item.right||item.bottom>rowCount||item.right>colCount)return null;
    }else if(item.row>rowCount||item.toRow<0||item.toRow>rowCount||
      item.col>colCount||item.toCol<0||item.toCol>colCount)return null;
  }
  const layouts=axis=>Array.from({length:axis==='horizontal'?table.rows.length+1:table.metadata.specs.length+1},
    (_,i)=>options[axis]==='all'||options[axis]?.includes(i+1));
  const hlines=layouts('horizontal'),vlines=layouts('vertical');
  const adl=definitions?.packages?.findIndex(pkg=>pkg.name==='arydshln')??-1;
  const colortbl=definitions?.packages?.findIndex(pkg=>pkg.name==='colortbl'||pkg.name==='xcolor'&&
    pkg.options.some(option=>option.split(',').some(value=>value.trim()==='table')))??-1;
  const colorDashNodes=name==='NiceTabular'&&colortbl>=0&&adl>colortbl;
  if(table.metadata.rules.length&&hlines.some(Boolean))return null;
  for(const [boundary,rule] of hlines.entries()){
    if(rule)table.metadata.rules.push({name:'nicehline',boundary,from:0,to:table.metadata.specs.length,
      left:0,right:0,thickness:options.borderWidth,above:0,below:0,paint:false});
  }
  if(colorDashNodes&&hlines.at(-1)&&/\\\\$/.test(clean(body)))
    table.metadata.rules.at(-1).thickness+=options.borderWidth;
  const delta=cursor-prefix.length;
  for(const row of table.rows)for(const cell of row){
    cell.from+=delta;cell.to+=delta;
    const spec=table.metadata.specs[cell.column];
    if(!text&&spec&&'lcr'.includes(spec.type)&&cell.text)cell.math=true;
    const last=cell.column+cell.attrs.colspan,style=cell.attrs.tblrStyle;
    const left=vlines[cell.column]?options.borderWidth:0;
    const right=last===vlines.length-1&&vlines[last]?options.borderWidth:0;
    if(left||right)style.arrayEdges={left,right,paint:false};
  }
  return {...table,metadata:{...table.metadata,name,display:Boolean(wrapped),niceBlocks:blocks,niceOptions:options,colorDashNodes,
    niceBefore:before,niceAfter:after,hlines,vlines,dots,...(tabcolsep!==undefined&&{tabcolsep})}};
}

export function importNiceMatrix(source,inline,definitions,colors,floatTypes){
  if(!definitions?.packages?.some(pkg=>pkg.name==='nicematrix'))return null;
  const start=[...sourceStructure(source)].find(token=>token.kind==='begin'&&niceEnvironment.test(token.value.slice(7,-1)));
  const name=start?.value.slice(7,-1)??'NiceTabular';
  const node=importSourceTable(source,inline,raw=>niceTable(raw,definitions,colors),'nicematrix',name,null,floatTypes);
  if(node)node.attrs.atomicTabular=true;
  return node;
}
