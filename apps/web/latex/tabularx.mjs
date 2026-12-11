import {sourceStructure} from './source-structure.mjs';
import {group,trivia,clean,environmentEnd,delimiters,importSourceTable} from './tblr.mjs';
import {parseTableFloat} from './table-floats.mjs';
import {parseTable} from './tables.mjs';
import {wrapCell,readGroup} from './table-spans.mjs';
import {tableColorAt,colorHex,texColor} from './colors.mjs';
import {xeLengthSp} from './geometry.mjs';

const alignments={l:'left',c:'center',r:'right'};
const dimension=/^(?:\d+(?:\.\d+)?|\.\d+)(?:pt|px|cm|mm|in|em|ex)$/;
function relativeWidth(value) {
  const match=/^(\d+(?:\.\d+)?|\.\d+)?\\(?:textwidth|linewidth)$/.exec(clean(value));
  return match?Number(match[1]??1):null;
}
function widthCSS(value,total='\\textwidth') {
  const text=clean(value),fraction=relativeWidth(text),parent=relativeWidth(total);
  if(fraction!==null&&parent>0)return Number((100*fraction/parent).toFixed(6))+'%';
  return dimension.test(text)?text:null;
}
function declaration(source,unsupported,colors,weighted) {
  const result={};let known=true;
  for(let cursor=trivia(source,0);cursor<source.length;cursor=trivia(source,cursor)){
    const command=/^\\[A-Za-z]+/.exec(source.slice(cursor))?.[0];
    if(!command){known=false;break;}
    const start=cursor;
    cursor+=command.length;
    switch(command) {
      case '\\hsize': {
        const assignment=weighted&&/^\s*=\s*(\d+(?:\.\d+)?|\.\d+)\s*\\hsize\s*\\linewidth\s*=\s*\\hsize(?![A-Za-z@])/.exec(source.slice(cursor));
        if(!assignment||!(Number(assignment[1])>0))known=false;
        else {result.xWeight=Number(assignment[1]);cursor+=assignment[0].length;}
        break;
      }
      case '\\centering':result.align='center';break;
      case '\\raggedright':result.align='left';break;
      case '\\raggedleft':result.align='right';break;
      case '\\arraybackslash':break;
      case '\\bfseries':result.fontWeight='700';break;
      case '\\itshape':result.fontStyle='italic';break;
      case '\\columncolor':{
        const column=readPanel(source,start,'columncolor',colors);
        if(!column)known=false;
        else {result.columnPaint=column;cursor=column.end;}
        break;
      }
      default:known=false;
    }
    if(!known)break;
  }
  if(!known)unsupported.push('>{'+source+'}');
  return result;
}
function parseColumns(preamble,total,unsupported,{standard=false,xColumn,colors,repeats=true,columnTypes,dashlines,depth=0,expanding=[]}={}) {
  if(depth>16)return null;
  const specs=[],gaps=[],vertical=[],verticalRules=[],starts=[],ends=[];let prefix='',style={};
  for(let i=0;i<preamble.length;) {
    i=trivia(preamble,i);if(i===preamble.length)break;
    const tokenStart=i,token=preamble[i++];
    const definition=columnTypes?.get(token);
    if((token==='*'&&repeats||definition)&&!prefix){
      let copies=1,expanded;
      if(definition){
        if(expanding.includes(token))return null;
        const args=[];
        for(let parameter=0;parameter<definition.arity;parameter++){
          const arg=group(preamble,trivia(preamble,i));
          if(!arg)return null;
          args.push(arg.value);
          i=arg.end;
        }
        expanded=definition.body.replace(/#([1-9])/g,(literal,index)=>args[index-1]??literal);
      }else{
        const count=group(preamble,trivia(preamble,i));
        const body=count&&group(preamble,trivia(preamble,count.end));
        if(!body||!/^\d+$/.test(clean(count.value)))return null;
        copies=Number(clean(count.value));
        expanded=body.value;
        i=body.end;
      }
      if(copies>4096)return null;
      const repeated=parseColumns(expanded,total,unsupported,{standard,xColumn,colors,repeats,columnTypes,dashlines,depth:depth+1,
        expanding:definition?[...expanding,token]:expanding});
      if(!repeated||specs.length+copies*repeated.specs.length>4096)return null;
      for(let copy=0;copy<copies;copy++){
        const first=specs.length;
        gaps.push(...repeated.gaps.map(gap=>({...gap,column:gap.column+first})));
        vertical.push(...repeated.vertical.map(column=>column+first));
        verticalRules.push(...repeated.verticalRules.map(rule=>({...rule,column:rule.column+first})));
        for(const spec of repeated.specs){
          specs.push({...spec,source:preamble.slice(tokenStart,i),repeated:true});
          starts.push(tokenStart);
          ends.push(i);
        }
      }
      continue;
    }
    if(token==='|'||token===':'||token===';'){
      if(token==='|')vertical.push(specs.length);
      else if(!dashlines)return null;
      let pattern=token==='|'?null:dashlines.pattern;
      if(token===';'){
        const arg=group(preamble,trivia(preamble,i));
        pattern=arg&&dashPattern(arg.value);
        if(!pattern)return null;
        i=arg.end;
      }
      verticalRules.push({column:specs.length,pattern});
      continue;
    }
    if(['>','<','@','!'].includes(token)) {
      const start=trivia(preamble,i),arg=group(preamble,start);if(!arg)return null;i=arg.end;
      if(token==='>'){prefix+=preamble.slice(tokenStart,arg.end);Object.assign(style,declaration(arg.value,unsupported,colors,Boolean(xColumn)));}
      else if(token==='@'||standard&&token==='!'){
        const fill=standard&&token==='@'&&/^\\extracolsep\s*\{\s*\\fill\s*\}$/.test(clean(arg.value));
        const literal=standard&&/^\\hspace\*?\s*\{([^{}]+)\}$/.exec(clean(arg.value));
        const length=literal?xeLengthSp(literal[1]):null;
        const spacing=length!==null&&length>=0?length*96/(65536*72.27):null;
        gaps.push({column:specs.length,source:arg.value,...(standard&&{replace:token==='@'}),
          ...(fill&&{fill:true}),...(spacing!==null&&{spacing})});
        if(clean(arg.value)&&!fill&&spacing===null)unsupported.push(token+'{'+arg.value+'}');
      }else if(!(standard&&token==='<'&&/^\\arraybackslash\s*$/.test(clean(arg.value))))unsupported.push(token+'{'+arg.value+'}');
      continue;
    }
    if(!(standard?'lcrpmbwW'+(xColumn?'X':''):'Xlcrp').includes(token))return null;
    const fixedBox=token==='w'||token==='W';
    let width=null,boxAlign=null;
    if(fixedBox){
      const alignment=group(preamble,trivia(preamble,i));
      if(!alignment||!Object.hasOwn(alignments,clean(alignment.value)))return null;
      boxAlign=alignments[clean(alignment.value)];
      i=alignment.end;
    }
    if('pmb'.includes(token)||fixedBox) {
      const arg=group(preamble,trivia(preamble,i));if(!arg)return null;
      width=arg.value;i=arg.end;
    }
    const {align,xWeight,columnPaint,...css}=style;
    if(xWeight!==undefined&&token!=='X')return null;
    const absolute=standard&&width!==null?xeLengthSp(clean(width)):null;
    const layoutWidth=absolute!==null&&absolute>=0?(absolute*96/(65536*72.27)).toFixed(6)+'px':
      width===null?null:widthCSS(width,total);
    if(standard&&width!==null&&!layoutWidth)unsupported.push(preamble.slice(tokenStart,i));
    specs.push({type:token,width,widthCSS:layoutWidth,prefix,source:preamble.slice(tokenStart,i),
      ...(xColumn&&token==='X'&&{xWeight:xWeight??1,xColumn}),
      ...(columnPaint&&{columnPaint}),
      align:boxAlign??align??alignments[token]??'left',style:fixedBox?{...css,whiteSpace:'nowrap'}:css});
    starts.push(tokenStart);
    ends.push(i);
    if(specs.length>4096)return null;
    prefix='';style={};
  }
  return specs.length&&!prefix?{specs,gaps,vertical,verticalRules,starts,ends}:null;
}

export function parseTabularx(source,options) {
  return parseColumnTable(source,'tabularx',options);
}

function readMultirow(source,start,end,extended) {
  let cursor=trivia(source,start+'\\multirow'.length);
  const next=(open='{',close='}')=>{
    const result=group(source,cursor,open,close);
    if(result)cursor=trivia(source,result.end);
    return result;
  };
  const position=extended&&next('[',']');
  const rows=next();
  const struts=extended&&next('[',']');
  const width=next();
  const offset=extended&&next('[',']');
  const contentStart=cursor,content=next();
  if(!rows||!width||!content||content.end!==end)return null;
  const count=clean(rows.value),vpos=position?clean(position.value):'c';
  const strut=/^(t?)(b?)(\d+)$/.exec(struts?clean(struts.value):'0');
  if(!(extended?/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/:/^\d+$/).test(count)||
     Number(count)===0||!['t','c','b'].includes(vpos)||!strut)return null;
  const measure=clean(width.value),explicit=xeLengthSp(measure);
  const movement=offset?xeLengthSp(clean(offset.value)):0;
  if(extended&&(!['*','='].includes(measure)&&(explicit===null||explicit<0)||movement===null))return null;
  const px=96/(65536*72.27);
  return {count:Number(count),vpos,width:explicit===null?measure:explicit*px,offset:movement*px,
    struts:Number(strut[3]),topStrut:Boolean(strut[1]),bottomStrut:Boolean(strut[2]),
    value:content.value,contentStart:contentStart+1,contentEnd:content.end-1};
}

const booktabsHead=/^\\(toprule|midrule|bottomrule|cmidrule|morecmidrules|addlinespace|specialrule)(?![A-Za-z@])/;
const hhlineHead=/^\\hhline(?![A-Za-z@])/;

function hhlinePattern(source,depth=0) {
  if(depth>16)return null;
  let pattern='';
  for(let at=trivia(source,0);at<source.length;at=trivia(source,at)){
    const token=source[at++];
    if('|:#tb-~='.includes(token))pattern+=token;
    else if(token==='*'){
      const count=group(source,trivia(source,at));
      const content=count&&group(source,trivia(source,count.end));
      if(!content||!/^\d+$/.test(clean(count.value)))return null;
      const times=Number(clean(count.value));
      const expanded=hhlinePattern(content.value,depth+1);
      if(expanded===null||times>4096||pattern.length+times*expanded.length>4096)return null;
      pattern+=expanded.repeat(times);
      at=content.end;
    }else return null;
    if(pattern.length>4096)return null;
  }
  return pattern;
}

function ruleLength(text) {
  const value=clean(text),absolute=xeLengthSp(value);
  if(absolute!==null&&absolute>=0)return absolute*96/(65536*72.27);
  return /^(?:\d+(?:\.\d*)?|\.\d+)(?:em|ex)$/.test(value)?value:null;
}

function dashPattern(source){
  const fields=source.split('/');
  if(fields.length!==2)return null;
  const [dash,gap]=fields.map(ruleLength);
  return dash!==null&&gap!==null?[dash,gap]:null;
}

function readPanel(source,start,name,colors) {
  const command=tableColorAt(source,start,name,colors);
  if(!command)return null;
  let end=command.end;
  const widths=[];
  if(name!=='cellcolor'){
    for(let side=0;side<2;side++){
      const at=trivia(source,end);
      if(source[at]!=='[')break;
      const arg=group(source,at,'[',']');
      const width=arg&&ruleLength(arg.value);
      if(width==null)return null;
      widths.push(width);
      end=arg.end;
    }
  }
  return {color:command.color,end,...(widths.length&&{left:widths[0],right:widths[1]??widths[0]})};
}

function readBooktabsRule(source,start,columns) {
  const command=booktabsHead.exec(source.slice(start));
  if(!command)return null;
  const name=command[1];
  let end=start+command[0].length;
  const next=(open='{',close='}')=>{
    const part=group(source,trivia(source,end),open,close);
    if(part)end=part.end;
    return part;
  };
  const size=()=>{const value=next();return value?ruleLength(value.value):null;};
  let from=0,to=columns,left=0,right=0;
  let above=name==='toprule'?0:'.4ex',below=name==='bottomrule'?0:'.65ex';
  let thickness=name==='midrule'?'.05em':name==='cmidrule'?'.03em':'.08em';
  if(name==='specialrule'){
    thickness=size();above=size();below=size();
  }else if(name==='morecmidrules'){
    thickness=0;above=0;below=0;
  }else{
    const option=next('[',']');
    if(name==='addlinespace'){
      thickness=0;above=0;below=option?ruleLength(option.value):'.5em';
    }else if(option)thickness=ruleLength(option.value);
    if(name==='cmidrule'){
      const trim=next('(',')');
      if(trim){
        for(let i=trivia(trim.value,0);i<trim.value.length;i=trivia(trim.value,i)){
          const side=trim.value[i++];
          if(side!=='l'&&side!=='r')return null;
          const arg=group(trim.value,trivia(trim.value,i));
          const width=arg?ruleLength(arg.value):'.5em';
          if(width===null)return null;
          if(arg)i=arg.end;
          if(side==='l')left=width;
          else right=width;
        }
      }
      const range=next(),match=range&&/^(\d+)\s*-\s*(\d+)$/.exec(clean(range.value));
      if(!match)return null;
      from=Number(match[1])-1;to=Number(match[2]);
    }
  }
  if(thickness===null||above===null||below===null||from<0||to<=from||to>columns)return null;
  return {name,end,from,to,left,right,thickness,above,below};
}

function readDashRule(source) {
  const command=/^\\(dashrulefill|dashrule)(?![A-Za-z@])/.exec(source);
  if(!command)return null;
  let at=trivia(source,command[0].length);
  const next=(open='{',close='}')=>{
    const part=group(source,at,open,close);
    if(part)at=trivia(source,part.end);
    return part;
  };
  const lift=next('[',']');
  const fill=command[1]==='dashrulefill';
  const leader=fill?clean(next('[',']')?.value??''):null;
  const pattern=()=>{
    const part=next();
    if(!part)return null;
    const values=clean(part.value).split(/\s+/).map(value=>{
      const measure=/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)?value+'pt':value;
      return xeLengthSp(measure);
    });
    return values.length<=256&&values.every(value=>value!==null&&value>=0)&&values.some(value=>value>0)?values:null;
  };
  const horizontal=pattern(),vertical=pattern();
  const raise=lift?xeLengthSp(clean(lift.value)):0,px=96/(65536*72.27);
  const retained=fill&&/^\\null\s*$/.test(source.slice(at));
  if(at!==source.length&&!retained||!horizontal||!vertical||raise===null||
     (fill&&!['','c','x','s'].includes(leader)))return null;
  return {horizontal:horizontal.map(value=>value*px),vertical:vertical.map(value=>value*px),raise:raise*px,leader,retained};
}

function readLongtableCaption(source,start) {
  const command=/^\\caption(?![A-Za-z@])(\*)?/.exec(source.slice(start));
  if(!command)return null;
  const starred=Boolean(command[1]);
  let at=trivia(source,start+command[0].length);
  const short=group(source,at,'[',']');
  if(short){
    if(starred)return null;
    at=trivia(source,short.end);
  }
  const title=group(source,at);
  if(!title)return null;
  const from=at+1,to=title.end-1;
  at=trivia(source,title.end);
  let label=null;
  if(/^\\label(?![A-Za-z@])/.test(source.slice(at))){
    const key=group(source,trivia(source,at+'\\label'.length));
    if(!key||!clean(key.value))return null;
    label=clean(key.value);
    at=trivia(source,key.end);
  }
  return at===source.length?{title:title.value,from,to,short:short?.value??null,label,starred}:null;
}

function readCellBox(source,{makecell,rotating,rotationWidth},depth=0) {
  if(!makecell||depth>8)return null;
  const command=/^\\(makecell|thead|rothead|gape|Gape)(?![A-Za-z@])(\*)?/.exec(source);
  if(!command)return null;
  const name=command[1],starred=Boolean(command[2]);
  let at=trivia(source,command[0].length);
  const next=(open='{',close='}')=>{
    const result=group(source,at,open,close);
    if(result)at=trivia(source,result.end);
    return result;
  };
  const option=next('[',']');
  const second=name==='Gape'&&next('[',']');
  const from=at+1,body=next();
  if(!body||at!==source.length)return null;
  const jot=3*96/72.27;
  const box={vertical:'c',align:'center',width:null,font:null,top:0,bottom:0,angle:0,rows:[]};
  if(name==='gape'||name==='Gape'){
    if(starred)return null;
    const sides=option?clean(option.value):'tb';
    const top=name==='Gape'?option?ruleLength(option.value):jot:'t'.includes(sides[0])?jot:0;
    const bottom=name==='Gape'?second?ruleLength(second.value):top:sides.includes('b')?jot:0;
    if(name==='gape'&&!/^(?:t|b|tb)$/.test(sides)||typeof top!=='number'||typeof bottom!=='number')return null;
    const nested=readCellBox(body.value,{makecell,rotating,rotationWidth},depth+1);
    if(nested)return {...nested,top:nested.top+top,bottom:nested.bottom+bottom,
      rows:nested.rows.map(row=>({...row,from:row.from+from,to:row.to+from}))};
    return {...box,vertical:'t',top,bottom,rows:[{from,to:body.end-1,text:body.value}]};
  }
  const layout=clean(option?.value??'');
  const simple=/^([tbc])?([lcr])?$/.exec(layout);
  const fixed=/^([tbc])?\{\s*p\s*\{([^{}]+)\}\s*\}$/.exec(layout);
  if(!simple&&!fixed)return null;
  box.vertical=(simple??fixed)[1]??'c';
  box.align=fixed?'left':alignments[simple[2]]??'center';
  if(fixed){
    const width=ruleLength(fixed[2]);
    if(typeof width!=='number'||width<=0)return null;
    box.width=width;
  }
  if(name!=='makecell')box.font='footnotesize';
  if(starred||name==='thead'||name==='rothead'&&!rotating)box.top=box.bottom=jot;
  if(name==='rothead'&&rotating){
    if(starred||!option&&!(rotationWidth>0))return null;
    box.angle=90;
    box.trailingAt=Boolean(option);
    if(!option){box.width=rotationWidth;box.align='left';}
  }
  const rows=delimiters(body.value,['\\\\']);
  if(!rows)return null;
  let start=0;
  for(const item of [...rows,{index:body.value.length,end:body.value.length}]){
    if(start>item.index)return null;
    if(item.index===body.value.length&&start===item.index&&box.rows.length)break;
    const first=trivia(body.value,start);
    const text=body.value.slice(Math.min(first,item.index),item.index).trimEnd();
    const row={from:from+Math.min(first,item.index),to:from+Math.min(first,item.index)+text.length,text};
    start=trivia(body.value,item.end);
    if(body.value[start]==='['){
      const offset=group(body.value,start,'[',']'),space=offset&&ruleLength(offset.value);
      if(typeof space!=='number')return null;
      row.after=space;
      start=offset.end;
    }
    box.rows.push(row);
  }
  return box;
}

function readDiagonal(source,diagonal,colors) {
  const command=/^\\(diagbox|slashbox|backslashbox)(?![A-Za-z@])/.exec(source);
  if(!command||!diagonal?.[command[1]])return null;
  const legacy=diagonal[command[1]]==='legacy';
  const slash=command[1]!=='diagbox';
  const box={legacy,dir:command[1]==='slashbox'?'SW':'NW',left:null,right:null,
    outerLeft:null,outerRight:null,width:null,height:null,ink:null};
  const length=value=>{
    const sp=xeLengthSp(value);
    if(sp!==null)return sp*96/(65536*72.27);
    return /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:em|ex)$/.test(value)?value:null;
  };
  let at=trivia(source,command[0].length);
  const next=(open='{',close='}')=>{
    const value=group(source,at,open,close);
    if(value)at=trivia(source,value.end);
    return value;
  };
  const option=next('[',']');
  const trim=value=>{
    if(!/^(?:l|r|lr|rl)?$/.test(value))return false;
    if(value.includes('l')){box.outerLeft=0;if(!legacy)box.left=0;}
    if(value.includes('r')){box.outerRight=0;if(!legacy)box.right=0;}
    return true;
  };
  if(slash&&option){
    box.width=length(clean(option.value));
    if(box.width===null)return null;
    const sides=next('[',']');
    if(sides&&!trim(clean(sides.value)))return null;
  }else if(option){
    const items=delimiters(option.value,[',']);
    if(!items)return null;
    let start=0;
    for(const item of [...items,{index:option.value.length,end:option.value.length}]){
      const field=clean(option.value.slice(start,item.index));
      start=item.end;
      if(!field)continue;
      const match=/^([a-z]+)\s*=\s*(.+)$/.exec(field);
      if(!match)return null;
      const [,key,raw]=match,value=clean(raw.replace(/^\{([^{}]*)\}$/,'$1'));
      if(key==='dir'){
        if(!/^(?:NW|NE|SW|SE)$/.test(value))return null;
        box.dir=value;
      }else if(key==='trim'){
        if(!trim(value))return null;
      }else if(key==='linecolor'){
        box.ink=colors&&colorHex(texColor(value,colors));
        if(!box.ink)return null;
      }else{
        const lines=key==='height'&&/^(\d+(?:\.\d+)?|\.\d+)?\\line$/.exec(value);
        const size=lines?Number(lines[1]??1)+'line':length(value);
        if(size===null)return null;
        const negative=value=>typeof value==='number'?-value:value.startsWith('-')?value.slice(1):'-'+value;
        switch(key){
          case 'width':box.width=size;delete box.widthInsets;break;
          case 'innerwidth':box.width=size;box.widthInsets=[box.left,box.right];break;
          case 'height':box.height=size;break;
          case 'linewidth':box.stroke=size;break;
          case 'leftsep':box.left=size;box.outerLeft=negative(size);break;
          case 'rightsep':box.right=size;box.outerRight=negative(size);break;
          case 'innerleftsep':box.left=size;break;
          case 'innerrightsep':box.right=size;break;
          case 'outerleftsep':box.outerLeft=size;break;
          case 'outerrightsep':box.outerRight=size;break;
          default:return null;
        }
      }
    }
  }
  const rows=[],counts=[];
  for(let part=0;part<(slash?2:3);part++){
    const from=at+1,body=next();
    if(!body){if(part<2)return null;break;}
    const breaks=delimiters(body.value,['\\\\']);
    if(!breaks)return null;
    let start=0,count=0;
    for(const item of [...breaks,{index:body.value.length,end:body.value.length}]){
      if(start>item.index)return null;
      if(item.index===body.value.length&&start===item.index&&count)break;
      const first=Math.min(item.index,trivia(body.value,start));
      const text=body.value.slice(first,item.index).trimEnd();
      start=trivia(body.value,item.end);
      let after=0;
      if(item.index<body.value.length&&body.value[start]==='['){
        const omit=group(body.value,start,'[',']');
        after=omit&&length(clean(omit.value));
        if(after===null||after===false)return null;
        start=trivia(body.value,omit.end);
      }
      rows.push({from:from+first,to:from+first+text.length,text,after});
      count++;
    }
    counts.push(count);
  }
  return at===source.length?{rows,diagonal:{...box,counts}}:null;
}

export function parseColumnTable(source,environment,{allowMultirow=false,trackRowSpans=environment==='tabularx',
  standard=false,xColumn,colors,repeats=true,columnTypes,tabcolsep,bigstrut=false,longtableCaptionWidth,
  makecell=false,rotating=false,rotationWidth,bigstrutJot=2*96/72.27,cellGapes,tabls,diagonal,dashlines}={}) {
  const opening=/^\s*\\begin\{(tabularx|tabular\*?|longtable)\}/.exec(source);
  if(opening?.[1]!==environment)return null;
  if(standard&&(cellGapes===null||tabls===null))return null;
  if([...sourceStructure(source)].some(t=>t.kind==='invalid'))return null;
  const close=environmentEnd(source,opening[0].indexOf('\\begin'),environment);
  if(!close||source.slice(close.end).trim())return null;
  const width=environment==='tabularx'||environment==='tabular*'?group(source,trivia(source,opening[0].length))
    :{end:opening[0].length,value:'\\textwidth'};
  if(!width)return null;
  let at=trivia(source,width.end),position=null;
  if(source[at]==='['){const pos=group(source,at,'[',']');if(!pos)return null;position=pos.value;at=trivia(source,pos.end);}
  if(standard&&position!==null&&!(environment==='longtable'?/^[lcr]$/:/^[tcb]$/).test(position.trim()))return null;
  const preamble=group(source,at);if(!preamble||preamble.end>close.start)return null;
  const longtable=environment==='longtable'&&standard;
  if(environment==='longtable'&&(!standard&&!/^(?:[lcr|\s]|p\{\d+(?:\.\d+)?(?:mm|cm|pt|in)\})+$/.test(preamble.value)||
     (longtable?/\\noalign\b/:/\\(?:caption|kill|noalign)\b/).test(source.slice(preamble.end,close.start))))return null;
  const unsupported=[],columns=parseColumns(preamble.value,width.value,unsupported,{standard,xColumn,colors,repeats,columnTypes,dashlines});if(!columns)return null;
  const {specs,gaps,vertical,verticalRules}=columns;
  const absoluteTarget=xColumn?xeLengthSp(clean(width.value)):null;
  const target=xColumn&&(absoluteTarget!==null?{px:absoluteTarget*96/(65536*72.27)}:
    relativeWidth(width.value)!==null?{fraction:relativeWidth(width.value),register:/\\textwidth$/.test(clean(width.value))?'textwidth':'linewidth'}:null);
  const flexible=specs.filter(spec=>spec.type==='X');
  if(xColumn&&(!target||(target.px??target.fraction)<=0||gaps.some(gap=>gap.fill)||
     Math.abs(flexible.reduce((sum,spec)=>sum+spec.xWeight,0)-flexible.length)>1e-6))return null;
  if(environment==='tabular'&&(specs.some(spec=>spec.type==='X')||
    /\\cline(?![A-Za-z])/.test(source)||!standard&&/\\cmidrule(?![A-Za-z])/.test(source)||
    !allowMultirow&&/\\multirow(?![A-Za-z])/.test(source)))return null;
  const body=source.slice(preamble.end,close.start);
  const tokens=delimiters(body,longtable?['&','\\\\','\\kill']:['&','\\\\']);
  if(!tokens)return null;
  let from=0,cells=[],sectionStart=0;
  let ruleColor=colors?.arrayRuleColor,gapColor=colors?.doubleRuleGapColor,dashColor=colors?.dashGapColor,stripes=true;
  const rawRows=[],rowEnds=[],rowDirectives={},rules=[],sections={},rowColors=[],ruleColors=[],dashColors=[],verticalRows=[];
  let caption=null;
  for(const token of [...tokens,{index:body.length,end:body.length,value:'end'}]) {
    if(token.index<from)continue;
    let begin=from;
    if(!cells.length) {
      begin=trivia(body,begin);
      // Section markers and booktabs rules may alternate freely at a row
      // boundary: \midrule\endfirsthead and \bottomrule\endlastfoot are both
      // standard longtable idiom.
      for(;;) {
        const paint=readPanel(body,begin,'rowcolor',colors);
        if(paint){
          begin=trivia(body,paint.end);
          if(body[begin]==='[')return null;
          rowColors[rawRows.length]=paint;
          continue;
        }
        const coloring=standard&&colors?.table&&/^\\(arrayrulecolor|doublerulesepcolor|dashgapcolor|nodashgapcolor|showrowcolors|hiderowcolors)(?![A-Za-z@])/.exec(body.slice(begin));
        if(coloring){
          const name=coloring[1];
          if(name==='showrowcolors'||name==='hiderowcolors'){
            stripes=name==='showrowcolors';
            begin=trivia(body,begin+coloring[0].length);
          }else if(name==='nodashgapcolor'&&dashlines){
            dashColor=undefined;
            begin=trivia(body,begin+coloring[0].length);
          }else{
            if(name==='dashgapcolor'&&!dashlines)return null;
            const command=tableColorAt(body,begin,name,colors);
            if(!command)return null;
            if(name==='arrayrulecolor')ruleColor=command.color;
            else if(name==='dashgapcolor')dashColor=command.color;
            else gapColor=command.color;
            begin=trivia(body,command.end);
          }
          continue;
        }
        if(environment==='longtable'){
          const marker=/^\\end(firsthead|head|foot|lastfoot)(?![a-zA-Z])/.exec(body.slice(begin));
          if(marker){
            const kind=marker[1];
            if(Object.hasOwn(sections,kind))return null;
            for(let index=rules.length-1;index>=0&&rules[index].boundary===rawRows.length;index--){
              if(rules[index].sectionEnd)break;
              rules[index].sectionEnd=kind;
            }
            sections[kind]=[sectionStart,rawRows.length];
            sectionStart=rawRows.length;
            begin=trivia(body,begin+marker[0].length);
            continue;
          }
        }
        const rich=standard&&booktabsHead.test(body.slice(begin));
        if(rich){
          const rule=readBooktabsRule(body,begin,specs.length);
          if(!rule)return null;
          rules.push({...rule,boundary:rawRows.length,color:ruleColor,sourceFrom:preamble.end+begin,sourceTo:preamble.end+rule.end});
          begin=trivia(body,rule.end);
          continue;
        }
        const hhline=standard&&hhlineHead.exec(body.slice(begin));
        if(hhline){
          const arg=group(body,trivia(body,begin+hhline[0].length));
          const pattern=arg&&hhlinePattern(arg.value);
          if(!pattern||[...pattern].filter(token=>'-~='.includes(token)).length!==specs.length)return null;
          rules.push({name:'hhline',pattern,boundary:rawRows.length,color:ruleColor,gapColor,sourceFrom:preamble.end+begin,sourceTo:preamble.end+arg.end});
          begin=trivia(body,arg.end);
          continue;
        }
        const dashed=standard&&/^\\(hdashline|cdashline)(?![A-Za-z@])/.exec(body.slice(begin));
        if(dashed){
          if(!dashlines)return null;
          const sourceFrom=preamble.end+begin;
          begin=trivia(body,begin+dashed[0].length);
          let first=0,last=specs.length;
          if(dashed[1]==='cdashline'){
            const arg=group(body,begin),range=arg&&/^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(arg.value);
            if(!range)return null;
            first=Number(range[1])-1;last=Number(range[2]);
            if(first<0||first>=last||last>specs.length)return null;
            begin=trivia(body,arg.end);
          }
          const option=group(body,begin,'[',']');
          const pattern=option?dashPattern(option.value):dashlines.pattern;
          if(!pattern)return null;
          if(option)begin=trivia(body,option.end);
          rules.push({name:dashed[1],boundary:rawRows.length,from:first,to:last,above:0,below:0,left:0,right:0,
            thickness:dashlines.weight,patternDash:pattern,color:ruleColor,dashColor,
            gapColor,sourceFrom,sourceTo:preamble.end+begin});
          continue;
        }
        const rule=/^\\(toprule|midrule|bottomrule|hline|firsthline|lasthline)(?![A-Za-z])/.exec(body.slice(begin));
        if(!rule||rule[1]==='hline'&&!longtable&&!dashlines&&environment!=='tabular'&&environment!=='tabular*')break;
        if(/^(?:first|last)hline$/.test(rule[1])&&!standard)return null;
        const ruleStart=begin;begin=trivia(body,begin+rule[0].length);
        let weight=rule[1].endsWith('hline')?'0.3985pt':rule[1]==='midrule'?'0.5pt':'0.8pt';
        let below=0;
        if(rule[1]==='firsthline'&&rawRows.length||rule[1]==='lasthline'&&begin!==body.length)return null;
        if(body[begin]==='[') {
          const arg=group(body,begin,'[',']');if(!arg)return null;
          if(tabls&&rule[1]==='hline'){
            const extra=xeLengthSp(clean(arg.value));
            if(extra===null)return null;
            below=extra*96/(65536*72.27);
          }else if(dimension.test(clean(arg.value)))weight=clean(arg.value);
          else unsupported.push(body.slice(ruleStart,arg.end));
          begin=trivia(body,arg.end);
        }
        rules.push(rule[1]==='hline'&&(longtable||tabls||dashlines)?
          {name:'hline',boundary:rawRows.length,color:ruleColor,gapColor,from:0,to:specs.length,left:0,right:0,
            thickness:dashlines?.weight??.4*96/72.27,above:0,below,sourceFrom:preamble.end+ruleStart,sourceTo:preamble.end+begin}:
          {boundary:rawRows.length,name:rule[1],css:weight+' solid currentColor'});
      }
      const stripe=colors?.rowColors;
      if(stripes&&!rowColors[rawRows.length]&&stripe&&rawRows.length+1>=stripe.start){
        const color=stripe.fills[(rawRows.length+1)%2];
        if(color)rowColors[rawRows.length]={color};
      }
      ruleColors[rawRows.length]=ruleColor;
      dashColors[rawRows.length]=dashColor;
    }
    if(begin>token.index)return null;
    cells.push({from:preamble.end+begin,to:preamble.end+token.index,raw:body.slice(begin,token.index)});
    from=token.end;
    if(token.value==='&')continue;
    const directive={};
    if(token.value==='\\\\') {
      let next=trivia(body,from);
      if(body[next]==='*'){from=++next;next=trivia(body,next);if(longtable)directive.noBreak=true;}
      if(body[next]==='['){
        const spacing=group(body,next,'[',']');if(!spacing)return null;
        if(longtable){
          const length=xeLengthSp(clean(spacing.value));
          if(length===null||length<0)return null;
          directive.spacing=length*96/(65536*72.27);
        }
        from=spacing.end;
      }
    }
    if(token.value==='\\kill')directive.kill=true;
    if(longtable&&Object.keys(directive).length)rowDirectives[rawRows.length]=directive;
    if(token.value!=='end'||cells.length>1||clean(cells[0].raw)){
      rawRows.push(cells);
      rowEnds.push({start:cells[0].from,from:preamble.end+(token.value==='end'?body.trimEnd().length:from),
        terminated:token.value!=='end'});
    }
    cells=[];
  }
  if(rawRows.length<=sectionStart)return null;
  const preciseVertical=rules.some(rule=>rule.name==='hhline');
  const rows=[],sourceRows=[],spanning=[];
  for(let r=0;r<rawRows.length;r++) {
    let column=0;const row=[],slots=[];
    const verticalRow=new Map();
    if(longtable&&rawRows[r].length===1){
      const raw=rawRows[r][0],part=readLongtableCaption(raw.raw,trivia(raw.raw));
      if(part){
        if(longtableCaptionWidth===null||rowDirectives[r]?.kill)return null;
        const prefix=part.starred?false:true;
        rowDirectives[r]={...rowDirectives[r],caption:prefix};
        if(!caption||caption.starred&&!part.starred)caption=part;
        const cell={text:part.title,from:raw.from+part.from,to:raw.from+part.to,column:0,
          sourceStart:raw.from,sourceEnd:raw.to,sourceDelimiter:raw.to,
          attrs:{colspan:specs.length,rowspan:1,align:'center',tblrStyle:{}}};
        rows.push([cell]);
        sourceRows.push(Array(specs.length).fill(cell));
        continue;
      }
    }
    for(const raw of rawRows[r]) {
      if(column>=specs.length)return null;
      const trimmed=raw.raw.trimEnd().length,sourceEnd=raw.from+trimmed;
      let begin=trivia(raw.raw),end=Math.max(begin,trimmed),span=1,rowspan=1,spec=specs[column],override=null,spanRange,rowspanRange;
      let multirow=null;
      let cellPaint=tableColorAt(raw.raw,begin,'cellcolor',colors);
      if(cellPaint)begin=Math.min(end,trivia(raw.raw,cellPaint.end));
      const command=/^\\multicolumn(?![A-Za-z])/.exec(raw.raw.slice(begin));
      if(command) {
        const count=group(raw.raw,trivia(raw.raw,begin+command[0].length));
        const format=count&&group(raw.raw,trivia(raw.raw,count.end));
        const text=format&&group(raw.raw,trivia(raw.raw,format.end));
        if(!text||clean(raw.raw.slice(text.end))||!/^\s*\d+\s*$/.test(count.value))return null;
        span=Number(count.value);override=parseColumns(format.value,width.value,unsupported,{standard,colors,repeats,columnTypes,dashlines});
        if(!override||override.specs.length!==1)return null;spec=override.specs[0];
        // Patch only the third argument; keep the multicolumn wrapper intact.
        begin=trivia(raw.raw,trivia(raw.raw,format.end)+1);end=begin+raw.raw.slice(begin,text.end-1).trimEnd().length;
        spanRange={from:raw.from+count.end-1-count.value.length,to:raw.from+count.end-1};
        const inside=tableColorAt(raw.raw,begin,'cellcolor',colors);
        if(inside){cellPaint=inside;begin=trivia(raw.raw,inside.end);}
      }
      if(trackRowSpans&&/^\\multirow(?![A-Za-z@])/.test(raw.raw.slice(begin))){
        multirow=readMultirow(raw.raw,begin,end,standard);
        if(!multirow||(multirow.width==='='&&!spec.widthCSS&&spec.type!=='X'))return null;
        rowspan=Math.ceil(Math.abs(multirow.count));
        rowspanRange={from:raw.from+begin,to:raw.from+end,value:multirow.value,contentFrom:raw.from+multirow.contentStart};
        begin=trivia(raw.raw,multirow.contentStart);
        end=begin+raw.raw.slice(begin,multirow.contentEnd).trimEnd().length;
      }
      const anchor=multirow?.count<0?r-rowspan+1:r;
      if(span<1||column+span>specs.length||anchor<0||anchor+rowspan>rawRows.length)return null;
      const top=rules.findLast(rule=>rule.boundary===anchor&&rule.name!=='firsthline'),
        bottom=rules.findLast(rule=>rule.boundary===anchor+rowspan&&rule.name!=='lasthline');
      const css={verticalAlign:({m:'middle',b:'bottom'})[spec.xColumn??spec.type]??'top',...spec.style,
        borderTop:top?.css??'0px solid currentColor',borderBottom:bottom?.css??'0px solid currentColor',
        borderLeft:(override?override.vertical.includes(0):vertical.includes(column))?'0.4pt solid currentColor':'0px solid currentColor',
        borderRight:(override?override.vertical.includes(1):vertical.includes(column+span))?'0.4pt solid currentColor':'0px solid currentColor'};
      const rowPaint=rowColors[r],columnPaint=spec.columnPaint;
      const color=cellPaint?.color??rowPaint?.color??columnPaint?.color;
      if(color){
        css.backgroundColor=color;
        if(standard)css.colorPanel={left:rowPaint?.left??columnPaint?.left??null,
          right:rowPaint?.right??columnPaint?.right??null};
      }
      if(spec.widthCSS)css.width=spec.widthCSS;
      if(spec.xWeight!==undefined)css.xWeight=spec.xWeight;
      if(multirow&&standard){
        const {count,vpos,width,offset,struts,topStrut,bottomStrut}=multirow;
        if(bigstrut&&bigstrutJot===null)return null;
        css.multirow={count,vpos,width,offset,struts,topStrut,bottomStrut,jot:bigstrut?bigstrutJot:3*96/72.27};
      }
      const materials=override?.gaps??gaps;
      for(const [side,boundary,consume] of [
        ['paddingLeft',override?0:column,true],
        ['paddingRight',override?1:column+span,Boolean(override)||column+span===specs.length],
      ]){
        const at=materials.filter(gap=>gap.column===boundary);
        const suppress=at.some(gap=>gap.replace!==false&&(!clean(gap.source)||gap.fill||gap.spacing!==undefined));
        const spacing=consume?at.reduce((width,gap)=>width+(gap.spacing??0),0):0;
        if(suppress)css[side]=spacing+'px';
        else if(spacing)css[side]='calc(var(--tabcolsep) + '+spacing+'px)';
      }
      if(dashlines){
        const first=override?0:column,last=override?1:column+span;
        const candidates=override?.verticalRules??verticalRules;
        const left=candidates.filter(rule=>rule.column===first);
        const right=override||column+span===specs.length?candidates.filter(rule=>rule.column===last):[];
        const width=count=>count?count*dashlines.weight+(count-1)*dashlines.separation:0;
        css.borderLeft=css.borderRight='0px solid currentColor';
        if(left.length||right.length)css.arrayEdges={left:width(left.length),right:width(right.length),paint:false};
        if(left.length||override)verticalRow.set(column,{attachment:'left',rules:left});
        if(right.length||override)verticalRow.set(column+span,{attachment:'right',rules:right});
      }else if(preciseVertical||ruleColors[r]){
        const left=override?override.vertical.includes(0):vertical.includes(column);
        const right=column+span===specs.length&&(override?override.vertical.includes(1):vertical.includes(column+span));
        css.borderLeft='0px solid currentColor';
        css.borderRight='0px solid currentColor';
        if(left||right)css.arrayEdges={left,right,color:ruleColors[r]};
      }
      let nested=false;
      if(xColumn&&raw.raw[begin]==='{'){
        const inner=group(raw.raw,begin);
        if(inner&&inner.end===end&&/^\s*\\begin\{tabularx\}/.test(inner.value)){
          nested=true;
          begin=trivia(raw.raw,begin+1);
          end=begin+raw.raw.slice(begin,inner.end-1).trimEnd().length;
        }
      }
      let strut=null;
      if(standard&&bigstrut){
        const leading=/^\\bigstrut(?![A-Za-z@])(?:\s*\[([tb])\])?/.exec(raw.raw.slice(begin,end));
        const trailing=!leading&&/\\bigstrut(?![A-Za-z@])(?:\s*\[([tb])\])?$/.exec(raw.raw.slice(begin,end));
        const command=leading||trailing;
        if(command){
          if(bigstrutJot===null)return null;
          if(leading)begin=Math.min(end,trivia(raw.raw,begin+command[0].length));
          else end=begin+raw.raw.slice(begin,begin+trailing.index).trimEnd().length;
          strut={top:command[1]==='b'?0:bigstrutJot,bottom:command[1]==='t'?0:bigstrutJot};
          css.bigstrut=strut;
        }
      }
      if(standard&&cellGapes)css.bigstrut={top:(strut?.top??0)+cellGapes.top,bottom:(strut?.bottom??0)+cellGapes.bottom};
      const text=raw.raw.slice(begin,end);
      const box=standard&&(readCellBox(text,{makecell,rotating,rotationWidth})||readDiagonal(text,diagonal,colors));
      if(standard&&!box&&/^\\(?:diagbox|slashbox|backslashbox)(?![A-Za-z@])/.test(text))return null;
      if(box){
        const {rows:parts,...presentation}=box;
        css.cellBox={...presentation,gaps:parts.map(part=>part.after??0)};
      }
      const dash=standard&&readDashRule(text);
      if(dash&&dash.leader!==null&&!(spec.widthCSS||spec.xWeight))return null;
      if(dash)css.dashRule=dash;
      const cell={text,from:raw.from+begin,to:raw.from+end,column,nested,dash,
        ...(box&&{parts:box.rows.map(part=>({...part,from:raw.from+begin+part.from,to:raw.from+begin+part.to}))}),
        sourceStart:raw.from,sourceEnd,sourceDelimiter:raw.to,spanRange,rowspanRange,
        attrs:{colspan:span,rowspan,align:spec.align,tblrStyle:css}};
      row.push(cell);
      if(rowspan>1)spanning.push({cell,r,anchor});
      for(let i=0;i<span;i++)slots.push(cell);
      column+=span;
    }
    if(column!==specs.length)return null;
    rows.push(row);
    sourceRows.push(slots);
    verticalRows.push([...verticalRow].map(([column,{attachment,rules}])=>({column,attachment,rules,
      color:ruleColors[r],dashColor:dashColors[r]})));
  }
  const covered=sourceRows.map(()=>Array(specs.length).fill(false)),upward=new Map();
  for(const {cell,r,anchor} of spanning){
    const {column,attrs:{colspan,rowspan}}=cell;
    const panels=[];
    const remember=(slot,index)=>{
      const css=slot.attrs.tblrStyle;
      if(css.colorPanel)panels.push({row:index,column:slot.column,span:slot.attrs.colspan,
        color:css.backgroundColor,...css.colorPanel,paddingLeft:css.paddingLeft,paddingRight:css.paddingRight});
    };
    remember(cell,r);
    if(Object.values(sections).some(([from,to])=>anchor<to&&anchor+rowspan>from&&
      (anchor<from||anchor+rowspan>to)))return null;
    for(let index=anchor;index<anchor+rowspan;index++){
      if(index===r)continue;
      for(let logical=column;logical<column+colspan;logical++){
        const slot=sourceRows[index][logical];
        if(covered[index][logical]||slot.spanRange||slot.rowspanRange||clean(slot.text))return null;
        remember(slot,index);
        covered[index][logical]=true;
        const {sourceStart,sourceEnd,sourceDelimiter}=slot;
        sourceRows[index][logical]={column:logical,sourceStart,sourceEnd,sourceDelimiter};
      }
    }
    if(panels.length){
      cell.attrs.tblrStyle.spanPanels={column,columns:specs.length,panels};
      delete cell.attrs.tblrStyle.colorPanel;
    }
    if(r!==anchor){
      rows[anchor].push(cell);
      upward.set(cell,anchor);
    }
  }
  for(let r=0;r<rows.length;r++){
    rows[r]=rows[r].filter(cell=>upward.has(cell)?upward.get(cell)===r:!covered[r][cell.column]).sort((a,b)=>a.column-b.column);
  }
  return {source,columns:specs.map(s=>alignments[s.type]?s.type:'pmb'.includes(s.type)?s.type+'{'+s.width+'}':'l').join(''),
    booktabs:rules.some(rule=>!rule.name.endsWith('hline')&&!rule.patternDash),rows,sourceRows,rowEnds,unsupported,
    columnStarts:columns.starts.map(start=>preamble.end-preamble.value.length-1+start),
    columnEnds:columns.ends.map(end=>preamble.end-preamble.value.length-1+end),
    metadata:{...(Object.keys(sections).length?{sections}:{}),width:width.value,
      ...(longtable&&{rowDirectives,caption,longtableCaptionWidth}),
      ...(standard&&tabls&&{tabls}),
      ...(dashlines&&{dashlines:{...dashlines,verticalRows}}),
      widthCSS:standard&&!(environment==='tabular*'&&gaps.some(gap=>gap.fill))?null:widthCSS(width.value),
      ...(xColumn?{target,tabcolsep}:standard?{environment,boxWidth:environment==='tabular*'?widthCSS(width.value):null}:{}),
      position,preamble:preamble.value,specs,gaps,rules}};

}

function tableCellPackages(definitions){
  const declared=name=>definitions?.packages?.some(pkg=>pkg.name===name);
  const read=(register,fallback)=>{
    const value=definitions?.tableRegisters?.[register];
    if(value===undefined)return fallback*96/72.27;
    const size=typeof value==='string'?xeLengthSp(value):null;
    return size===null?null:size*96/(65536*72.27);
  };
  const makecell=declared('makecell')&&!definitions?.cellBoxRedefined&&!definitions?.commands?.has('makecell');
  let cellGapes,tabls;
  if(makecell&&definitions?.gapedCells){
    const {sides,size}=definitions.cellGapes??{};
    const width=typeof size==='string'?ruleLength(size):null;
    cellGapes=!/^(?:t|b|tb)$/.test(sides)||typeof width!=='number'?null:
      {top:sides.includes('t')?width:0,bottom:sides.includes('b')?width:0};
  }
  if(declared('tabls')){
    const lines=read('tablinesep',1),array=read('arraylinesep',1),rules=read('extrarulesep',3);
    tabls=[lines,array,rules].includes(null)?null:{lines:Math.max(0,lines),array:Math.max(0,array),rules};
  }
  const diagonal=Object.fromEntries(['diagbox','slashbox','backslashbox'].map(name=>[name,
    !definitions?.commands?.has(name)&&(declared('diagbox')?'diagbox':name!=='diagbox'&&declared('slashbox')?'legacy':null)]));
  const packages=definitions?.packages??[];
  const index=packages.findIndex(pkg=>pkg.name==='arydshln');
  let dashlines;
  if(index>=0){
    const invalidOrder=packages.slice(index+1).some(pkg=>['array','longtable','colortbl','tabularx'].includes(pkg.name)||
      pkg.name==='xcolor'&&pkg.options.some(option=>option.split(',').map(value=>value.trim()).includes('table')));
    const pattern=[read('dashlinedash',4),read('dashlinegap',4)];
    const weight=read('arrayrulewidth',.4),separation=read('doublerulesep',2);
    const mode=definitions.tableRegisters?.ADLdrawingmode;
    dashlines=invalidOrder||mode!==undefined&&!/^[01]$/.test(mode??'')||
      [...pattern,weight,separation].some(value=>value===null||value<0)?null:{pattern,weight,separation};
  }
  return {makecell,cellGapes,tabls,diagonal,dashlines,rotating:declared('rotating'),rotationWidth:read('rotheadsize',0),
    bigstrut:declared('bigstrut')&&!definitions?.commands?.has('bigstrut'),bigstrutJot:read('bigstrutjot',2)};
}

export function importLongtable(source,inline,engine,definitions,colors) {
  const standard=engine==='xelatex';
  const width=definitions?.longtableCaptionWidth;
  const widthPx=width===undefined?4*96:typeof width==='string'?ruleLength(width):null;
  return importSourceTable(source,inline,text=>{
    const table=parseColumnTable(text,'longtable',{standard,trackRowSpans:standard,colors,
      columnTypes:standard?definitions?.columnTypes:undefined,longtableCaptionWidth:typeof widthPx==='number'?widthPx:null,
      ...tableCellPackages(definitions)});
    return standard&&table?.unsupported.length?null:table;
  },'longtable');
}

function columnTableSource(source,options){
  const parse=raw=>parseTabularx(raw)??parseColumnTable(raw,'tabular',options);
  let table=parse(source),start=0;
  if(!table){
    const float=parseTableFloat(source);
    const [open,...rest]=float?[...sourceStructure(float.body)].filter(token=>token.topLevel&&token.kind==='begin'):[];
    const name=open&&/^\\begin\{(tabularx|tabular)\}$/.exec(open.value)?.[1];
    if(!name||rest.length)return null;
    const close=environmentEnd(float.body,open.index,name);
    if(!close)return null;
    table=parse(float.body.slice(open.index,close.end));
    start=float.open.length+open.index;
  }
  return table?{table,start,parse}:null;
}

function changeTableSourceRows({table,start,parse},index,remove,edit,offset){
  const edits=[];
  for(const [row,cells] of table.rows.slice(0,index+1).entries()){
    for(const {attrs,column,rowspanRange,sourceStart,sourceEnd} of cells){
      if(attrs.rowspan<2||index>=row+attrs.rowspan-(remove?0:1))continue;
      if(!rowspanRange)return null;
      const from=rowspanRange.from+'\\multirow{'.length;
      const count=/^\d+(?=\})/.exec(table.source.slice(from,rowspanRange.contentFrom));
      if(!count||Number(count[0])!==attrs.rowspan)return null;
      const to=from+count[0].length,insert=String(attrs.rowspan+(remove?-1:1));
      if(remove&&row===index){
        const covered=table.sourceRows[row+1].slice(column,column+attrs.colspan);
        const start=covered[0].sourceStart,end=covered.at(-1).sourceDelimiter;
        if(covered.some(cell=>cell.attrs)||table.source.slice(start,end).includes('%'))return null;
        const trailing=table.source.slice(covered.at(-1).sourceEnd,end);
        const anchor=table.source.slice(sourceStart,from)+insert+table.source.slice(to,sourceEnd);
        edits.push({from:start,to:end,insert:anchor+trailing});
      }else edits.push({from,to,insert});
    }
  }
  edits.push(edit);
  edits.sort((left,right)=>left.from-right.from);
  const from=edits[0].from,to=edits.at(-1).to;
  const insert=edits.toReversed().reduce((value,change)=>
    value.slice(0,change.from-from)+change.insert+value.slice(change.to-from),table.source.slice(from,to));
  const updated=parse(table.source.slice(0,from)+insert+table.source.slice(to));
  if(updated?.rows.length!==table.rows.length+(remove?-1:1)||
    !remove&&updated.rows[index+1].some(cell=>cell.text))return null;
  const patch={from:start+from,to:start+to,insert};
  if(offset!==undefined)patch.offset=offset+edits.filter(change=>start+change.from<offset)
    .reduce((delta,change)=>delta+change.insert.length-(change.to-change.from),0);
  return patch;
}

export function insertTableSourceRow(source,index,offset) {
  const location=columnTableSource(source,{allowMultirow:true,trackRowSpans:true});
  if(!location)return null;
  const {table}=location,edge=table.rowEnds[index],columns=table.metadata.specs.length;
  if(!edge)return null;
  const eol=table.source.includes('\r\n')?'\r\n':'\n';
  const row=' & '.repeat(columns-1)+'\\\\';
  const {from}=edge,insert=(edge.terminated?'':' \\\\')+eol+row;
  return changeTableSourceRows(location,index,false,{from,to:from,insert},offset);
}

export function insertTableSourceColumn(source,row,column,offset){
  const location=columnTableSource(source,{allowMultirow:true,trackRowSpans:true});
  if(!location)return null;
  const {table}=location,target=table.rows[row]?.[column];
  if(!target||table.metadata.specs.some(spec=>spec.repeated))return null;
  const boundary=target.column+target.attrs.colspan;
  const from=table.columnEnds[boundary-1],edits=[{from,to:from,insert:'l'}];
  for(const slots of table.sourceRows){
    const cell=slots[boundary-1];
    if(cell===slots[boundary]){
      if(!cell.spanRange)return null;
      const old=table.source.slice(cell.spanRange.from,cell.spanRange.to);
      edits.push({...cell.spanRange,insert:old.replace(/\d+/,String(cell.attrs.colspan+1))});
    }else{
      if(!cell.attrs&&table.source.slice(cell.sourceStart,cell.sourceEnd).includes('%'))return null;
      edits.push({from:cell.sourceEnd,to:cell.sourceEnd,insert:' & '});
    }
  }
  return changeTableSourceColumns(location,edits,1,offset);
}

function changeTableSourceColumns({table,start,parse},edits,count,offset){
  const from=edits[0].from,to=edits.at(-1).to;
  const insert=edits.toReversed().reduce((value,change)=>
    value.slice(0,change.from-from)+change.insert+value.slice(change.to-from),table.source.slice(from,to));
  const draft=table.source.slice(0,from)+insert+table.source.slice(to);
  const updated=parse(draft);
  if(updated?.rows.length!==table.rows.length||updated.metadata.specs.length!==table.metadata.specs.length+count)return null;
  let nextOffset=offset;
  for(const change of edits)if(start+change.from<offset)nextOffset+=change.insert.length-(change.to-change.from);
  return {from:start+from,to:start+to,insert,offset:nextOffset};
}

export function removeTableSourceColumn(source,row,column){
  const location=columnTableSource(source,{allowMultirow:true,trackRowSpans:true});
  if(!location)return null;
  const {table}=location,target=table.rows[row]?.[column];
  if(!target||table.metadata.specs.length<2||table.metadata.specs.some(spec=>spec.repeated))return null;
  const logical=target.column;
  if(table.metadata.specs[logical].prefix||table.metadata.preamble.includes('<'))return null;
  const edits=[{from:table.columnStarts[logical],to:table.columnEnds[logical],insert:''}];
  for(const slots of table.sourceRows){
    const cell=slots[logical],attrs=cell.attrs;
    if(attrs?.colspan>1&&cell.spanRange){
      const old=table.source.slice(cell.spanRange.from,cell.spanRange.to);
      edits.push({...cell.spanRange,insert:old.replace(/\d+/,String(attrs.colspan-1))});
    }else{
      const from=logical?cell.sourceStart-1:cell.sourceStart;
      const to=logical?cell.sourceEnd:cell.sourceDelimiter+1;
      if(table.source[logical?from:to-1]!=='&'||!attrs&&table.source.slice(from,to).includes('%'))return null;
      edits.push({from,to,insert:''});
    }
  }
  return changeTableSourceColumns(location,edits,-1);
}

export function removeTableSourceRow(source,index){
  const location=columnTableSource(source,{allowMultirow:true,trackRowSpans:true});
  if(!location)return null;
  const {table}=location,edge=table.rowEnds[index];
  if(!edge||table.rows.length===1)return null;
  const raw=table.source,lineStart=Math.max(raw.lastIndexOf('\n',edge.start-1),raw.lastIndexOf('\r',edge.start-1))+1;
  const newline=/^[ \t]*(?:\r\n|\r|\n)/.exec(raw.slice(edge.from));
  const wholeLine=newline&&!raw.slice(lineStart,edge.start).trim();
  const from=wholeLine?lineStart:edge.start,to=edge.from+(wholeLine?newline[0].length:0);
  return changeTableSourceRows(location,index,true,{from,to,insert:''});
}

export function splitTableSourceCell(source,row,column,offset){
  const location=columnTableSource(source);
  if(!location)return null;
  const {table,start,parse}=location;
  const cell=table.rows[row]?.[column];
  if(!cell?.spanRange||cell.attrs.colspan<=1||cell.attrs.rowspan>1&&!cell.rowspanRange)return null;
  const {from,to}=cell.spanRange;
  const count=table.source.slice(from,to);
  const single=count.replace(/\d+/,'1');
  const rowspan=cell.rowspanRange;
  const contents=rowspan
    ?table.source.slice(to,rowspan.from)+rowspan.value+table.source.slice(rowspan.to,cell.sourceEnd)
    :table.source.slice(to,cell.sourceEnd);
  const insert=single+contents+' & '.repeat(cell.attrs.colspan-1);
  const draft=table.source.slice(0,from)+insert+table.source.slice(cell.sourceEnd);
  const next=parse(draft);
  const restored=next?.rows[row]?.[column];
  if(next?.rows.length!==table.rows.length||next.rows[row].length!==table.rows[row].length+cell.attrs.colspan-1||
     restored?.text!==cell.text||restored.attrs.rowspan!==1||restored.attrs.colspan!==1)return null;
  const shift=single.length-count.length-(rowspan?rowspan.contentFrom-rowspan.from:0);
  return {from:start+from,to:start+cell.sourceEnd,insert,offset:offset+shift};
}

export function mergeTableSourceCells(source,row,first,last){
  const location=columnTableSource(source);
  if(!location||first>=last)return null;
  const {table,start,parse}=location;
  const selected=table.rows[row]?.slice(first,last+1);
  if(!selected||selected.length!==last-first+1||selected.some(cell=>cell.attrs.colspan!==1||cell.attrs.rowspan!==1||cell.spanRange))return null;
  const from=selected[0].sourceStart,to=selected.at(-1).sourceEnd;
  if(table.source.slice(from,to).includes('%'))return null;
  const format={left:'l',center:'c',right:'r'}[selected[0].attrs.align]??'l';
  const body=selected.map(cell=>cell.text).filter(Boolean).join(' ');
  const insert='\\multicolumn{'+selected.length+'}{'+format+'}{'+body+'}';
  const draft=table.source.slice(0,from)+insert+table.source.slice(to);
  const next=parse(draft);
  const merged=next?.rows[row]?.[first];
  if(next?.rows.length!==table.rows.length||merged?.attrs.colspan!==selected.length||merged.text!==body)return null;
  return {from:start+from,to:start+to,insert,offset:start+from+insert.length-1};
}

export function mergeTableSourceRows(source,first,last,column){
  const location=columnTableSource(source);
  if(!location||first>=last)return null;
  const {table,start}=location;
  const structured=table.source.trimStart().startsWith('\\begin{tabularx}');
  if(last>=table.rows.length||table.rows.some(row=>row.some(cell=>cell.attrs.colspan!==1||cell.attrs.rowspan!==1))||
     table.metadata.rules.some(({boundary})=>boundary>first&&boundary<=last))return null;
  const cells=table.rows.slice(first,last+1).map(row=>row[column]);
  if(cells.some(cell=>!cell||cell.text.includes('%')))return null;
  const from=cells[0].sourceStart,to=cells.at(-1).sourceEnd;
  const body=cells.map(cell=>cell.text).filter(Boolean).join(' ');
  const wrapper=wrapCell(body,1,cells.length);
  let insert=table.source.slice(from,to);
  for(const [index,cell] of [...cells.entries()].reverse()){
    insert=insert.slice(0,cell.sourceStart-from)+(index?'':wrapper)+insert.slice(cell.sourceEnd-from);
  }
  const draft=table.source.slice(0,from)+insert+table.source.slice(to);
  const next=structured?parseTabularx(draft):parseTable(draft.trim());
  const merged=next?.rows[first];
  const actual=structured?merged?.[column]:merged&&{attrs:{rowspan:merged.rowspans[column]},text:merged.cells[column]};
  if(next?.rows.length!==table.rows.length||actual?.attrs.rowspan!==cells.length||actual.text!==body)return null;
  return {from:start+from,to:start+to,insert,offset:start+from+wrapper.length-1};
}

export function splitTableSourceRowspan(source,row,column,offset){
  const location=columnTableSource(source,{allowMultirow:true});
  if(!location)return null;
  const {table,start}=location;
  if(table.source.trimStart().startsWith('\\begin{tabularx}')){
    const cell=table.rows[row]?.[column],span=cell?.rowspanRange;
    if(!span||cell.attrs.rowspan<2||cell.attrs.colspan!==1)return null;
    const {from,to,value:insert,contentFrom}=span;
    const draft=table.source.slice(0,from)+insert+table.source.slice(to);
    const next=parseTabularx(draft);
    if(next?.rows.length!==table.rows.length||next.rows[row]?.[column]?.text!==cell.text||
       next.rows[row][column].attrs.rowspan!==1)return null;
    return {from:start+from,to:start+to,insert,offset:Math.max(start+from,offset+from-contentFrom)};
  }
  const imported=parseTable(table.source.trim());
  const layout=imported?.rows[row];
  const logical=layout?.columnIndexes[column];
  const cell=table.rows[row]?.[logical];
  if(!cell||layout.rowspans[column]<2||layout.spans[column]!==1||cell.spanRange||
     table.rows.some(row=>row.some(entry=>entry.attrs.colspan!==1))||!cell.text.startsWith('\\multirow{'))return null;
  const count=readGroup(cell.text,'\\multirow'.length);
  const width=count&&readGroup(cell.text,count.end);
  const body=width&&readGroup(cell.text,width.end);
  if(!body||body.end!==cell.text.length)return null;
  const draft=table.source.slice(0,cell.from)+body.value+table.source.slice(cell.to);
  const next=parseTable(draft.trim());
  const restored=next?.rows.slice(row+1,row+layout.rowspans[column]);
  if(next?.rows.length!==imported.rows.length||next.rows[row].rowspans[column]!==1||
     restored.length!==layout.rowspans[column]-1||
     !restored.every(covered=>covered.cells[covered.columnIndexes.indexOf(logical)]===''))return null;
  return {from:start+cell.from,to:start+cell.to,insert:body.value,offset:Math.max(start+cell.from,offset-width.end-1)};
}

export function importTabularx(source,inline,engine,definitions={},colors,depth=0,floatTypes=null) {
  if(depth>16)return null;
  const {columnTypes,tabcolsep,tabularxColumn}=definitions;
  return importSourceTable(source,inline,text=>{
    const standard=engine==='xelatex';
    const xColumn=standard?(tabularxColumn===undefined?'p':/^([pmb])\s*\{\s*#1\s*\}$/.exec(clean(tabularxColumn??''))?.[1]):undefined;
    const separation=tabcolsep===undefined?undefined:typeof tabcolsep==='string'?xeLengthSp(tabcolsep):null;
    if(standard&&(!xColumn||separation===null||separation<0))return null;
    const table=parseTabularx(text,{standard,xColumn,colors,repeats:engine!=='lualatex'&&engine!=='pdflatex',columnTypes,
      ...tableCellPackages(definitions),
      tabcolsep:separation===undefined?undefined:separation*96/(65536*72.27)});
    if(standard&&table&&(table.unsupported.length||depth&&!Object.hasOwn(table.metadata.target,'px')))return null;
    if(table?.metadata.specs.some(spec=>spec.repeated)&&table.unsupported.length)return null;
    return table;
  },'tabularx','tabularx',text=>importTabularx(text,inline,engine,definitions,colors,depth+1,floatTypes),floatTypes);
}

export function importExtendedTabular(source,inline,colors,definitions={},xe=false,floatTypes=null) {
  const {columnTypes,tabcolsep,extrarowheight}=definitions;
  const float=parseTableFloat(source,{types:floatTypes});
  if(float?.other)return null;
  const opening=float&&[...sourceStructure(float.body)].find(t=>t.topLevel&&t.kind==='begin');
  const noindent=!float&&/^\s*\\noindent(?![A-Za-z])\s*/.exec(source)?.[0].length||0;
  const candidate=opening?float.body.slice(opening.index):source.slice(noindent);
  const environment=/^\s*\\begin\{(tabular\*?)\}/.exec(candidate)?.[1];
  const allowMultirow=xe&&/\\multirow(?![A-Za-z@])/.test(candidate);
  const cellPackages=tableCellPackages(definitions);
  const tableStart=/^\s*\\begin\{tabular\}\s*(?:\[[^\]]*\]\s*)?/.exec(candidate);
  const preamble=tableStart&&group(candidate,tableStart[0].length);
  const dashSyntax=preamble&&/[:;]/.test(preamble.value)&&
    (cellPackages.dashlines!==undefined||/[:;]\s*(?:[lcrpmb]|$|\{[^{}]+\/)/.test(preamble.value));
  const richRules=xe&&(dashSyntax||cellPackages.tabls!==undefined||cellPackages.cellGapes!==undefined||
    /\\(?:hdashline|cdashline|dashgapcolor|nodashgapcolor)(?![A-Za-z@])/.test(candidate)||
    /\\(?:toprule|midrule|bottomrule|cmidrule|morecmidrules|addlinespace|specialrule|hhline|dashrule|dashrulefill|makecell|thead|rothead|gape|Gape|bigstrut|diagbox|slashbox|backslashbox)(?![A-Za-z@])/.test(candidate));
  if(!environment||environment==='tabular'&&!colors?.table&&!columnTypes?.size&&tabcolsep===undefined&&extrarowheight===undefined&&
      !/^\s*\\begin\{tabular\}\s*(?:\[|\{[^\r\n]*[>!@<mbwW*]\{)/.test(candidate)&&!/\\(?:first|last)hline\b/.test(candidate)&&!allowMultirow&&!richRules)return null;
  let unsupportedDeclaration=false;
  const imported=importSourceTable(source.slice(noindent),inline,text=>{
    const table=parseColumnTable(text,environment,{standard:true,colors,columnTypes,allowMultirow,trackRowSpans:allowMultirow,
      ...cellPackages});
    unsupportedDeclaration=Boolean(table?.unsupported.some(value=>/^[<>]\{/.test(value)));
    return table?.unsupported.length===0?table:null;
  },'tabularx',environment,null,floatTypes);
  if(unsupportedDeclaration||(allowMultirow||richRules)&&!imported)return {type:'raw',attrs:{source}};
  if(imported){
    for(const [setting,value] of Object.entries({tabcolsep,extrarowheight})){
      if(value===undefined)continue;
      const length=typeof value==='string'?xeLengthSp(value):null;
      if(length===null||length<0)return {type:'raw',attrs:{source}};
      imported.attrs.tabularx[setting]=length*96/(65536*72.27);
    }
  }
  if(imported&&noindent){
    const saved=imported.attrs.tabularx;
    saved.source=source;
    saved.noindent=true;
    for(const cell of saved.cells){cell.from+=noindent;cell.to+=noindent;}
  }
  return imported;
}
