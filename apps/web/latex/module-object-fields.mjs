import {sourceStructure} from './source-structure.mjs';
import {delimiters,group,trivia} from './tblr.mjs';

const options=['选项','Options'];
const field=(source,from,to,label,extra={})=>({kind:'fragment',from,to,label,value:source.slice(from,to),...extra});
const contents=['内容','Content'];

function span(source,start,end){
  const value=source.slice(start,end);
  const from=start+value.length-value.trimStart().length;
  return {from,to:Math.max(from,start+value.trimEnd().length)};
}

function optionField(source,from,label=options){
  const start=trivia(source,from);
  if(source[start]!=='[')return {kind:'optional',label,from,to:from,value:'',missing:true};
  const parsed=group(source,start,'[',']');
  return parsed?{...field(source,start+1,parsed.end-1,label),kind:'optional'}:null;
}

const number='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const point=new RegExp('\\(\\s*('+number+')\\s*,\\s*('+number+')\\s*\\)','dy');
export function coordinateEntries(source){
  const points=[];
  let at=trivia(source,0);
  while(at<source.length){
    point.lastIndex=at;
    const pair=point.exec(source);
    if(!pair)return null;
    const coordinates=pair.slice(1).map(Number);
    if(!coordinates.every(Number.isFinite))return null;
    points.push({from:at,to:point.lastIndex,values:pair.slice(1),ranges:pair.indices.slice(1)});
    at=trivia(source,point.lastIndex);
  }
  return points;
}
export function plotCoordinates(source){
  return coordinateEntries(source)?.map(point=>point.values.map(Number))??null;
}

function plotFields(source,from,to){
  const fields=[];
  for(const token of sourceStructure(source.slice(from,to))){
    if(!token.topLevel||!/^\\addplot(?:3)?$/.test(token.value))continue;
    const start=from+token.end+(source[from+token.end]==='+'?1:0);
    const config=optionField(source,start,['曲线选项','Series options']);
    if(!config)continue;
    let at=trivia(source,config.missing?start:config.to+1);
    const type=/^(coordinates|table)(?![A-Za-z])/.exec(source.slice(at,to))?.[0];
    if(type)at=trivia(source,at+type.length);
    const input=group(source,at);
    if(!input||input.end>to)continue;
    const data=type==='coordinates'&&plotCoordinates(input.value);
    fields.push(config,field(source,at+1,input.end-1,
      type==='coordinates'?['数据点 (x, y)','Data points (x, y)']:type==='table'?['数据表或文件','Data table or file']:['表达式','Expression'],
      {kind:'required',long:true,...(data&&{coordinates:true})}));
  }
  return fields;
}

export function diagramGrid(source){
  return delimiters(source,['&','\\\\'],true);
}
function diagramFields(source,from,to){
  const separators=diagramGrid(source.slice(from,to));
  if(!separators)return [];
  let row=1,column=1,start=from;
  const fields=[];
  for(const separator of [...separators,{index:to-from,end:to-from,value:null}]){
    const stop=from+separator.index;
    const grid={row,column};
    const first=[...sourceStructure(source.slice(start,stop))].find(token=>token.topLevel&&
      /^\\(?:arrow|ar)$/.test(token.value));
    const label=['节点 '+row+', '+column,'Node '+row+', '+column];
    const node=span(source,start,first?start+first.index:stop);
    fields.push(field(source,node.from,node.to,label,{grid,allowEmpty:true,diagramNode:true}));
    if(first){
      for(const arrow of sourceStructure(source.slice(start+first.index,stop))){
        if(!arrow.topLevel||!/^\\(?:arrow|ar)$/.test(arrow.value))continue;
        const at=start+first.index+arrow.end;
        const option=optionField(source,at,['箭头选项','Arrow options']);
        if(option)fields.push({...option,grid,diagramArrow:true});
      }
    }else fields.push(field(source,node.to,node.to,['新箭头选项','New arrow options'],{kind:'new-arrow',grid,allowEmpty:true,diagramArrow:true}));
    if(separator.value==='\\\\'){row++;column=1;}
    else column++;
    start=from+separator.end;
  }
  return fields;
}

const algorithmArguments={
  caption:['标题','Caption'],KwData:['输入','Input'],KwResult:['输出','Output'],
  KwIn:['输入','Input'],KwOut:['输出','Output'],Require:['前置条件','Precondition'],Ensure:['后置条件','Postcondition'],
  If:['条件','Condition'],uIf:['条件','Condition'],eIf:['条件','Condition'],ElsIf:['条件','Condition'],
  ElseIf:['条件','Condition'],While:['循环条件','Loop condition'],For:['迭代条件','Iteration'],
  ForEach:['迭代条件','Iteration'],ForAll:['迭代条件','Iteration'],Until:['结束条件','End condition'],
  Function:['函数名','Function name'],Procedure:['过程名','Procedure name'],Call:['函数名','Function name'],
};
const lineCommands=new Map([['State',['语句','Statement']],['Statex',['无编号语句','Unnumbered statement']],
  ['Return',['返回值','Return value']],['Require',algorithmArguments.Require],['Ensure',algorithmArguments.Ensure]]);
function algorithmFields(source,from,to,environment){
  const body=source.slice(from,to);
  const tokens=[...sourceStructure(body)].filter(token=>token.topLevel&&token.kind==='command');
  const result=[];
  for(const [index,token] of tokens.entries()){
    const command=token.value.slice(1),label=algorithmArguments[command];
    const at=from+token.end;
    if(label){
      let start=trivia(source,at);
      if(command==='caption'&&source[start]==='['){
        const shorthand=optionField(source,at,['短标题','Short caption']);
        if(!shorthand)continue;
        result.push(shorthand);
        start=trivia(source,shorthand.to+1);
      }
      const param=group(source,start);
      if(param&&param.end<=to){
        result.push(field(source,start+1,param.end-1,label,{kind:'required',long:true,allowEmpty:true,statement:command}));
        if(['Function','Procedure','Call'].includes(command)){
          const next=trivia(source,param.end),args=group(source,next);
          if(args&&args.end<=to)result.push(field(source,next+1,args.end-1,['参数','Arguments'],{kind:'required',allowEmpty:true}));
        }
        if(environment==='algorithmic'||['caption','KwData','KwResult','KwIn','KwOut'].includes(command))continue;
        const after=trivia(source,param.end),code=group(source,after);
        if(code&&code.end<=to)result.push(field(source,after+1,code.end-1,['语句块','Statements'],{kind:'required',long:true,allowEmpty:true}));
        continue;
      }
    }
    if(!lineCommands.has(command))continue;
    const next=from+(tokens.slice(index+1).find(item=>
      /^(?:\\(?:Statex?|End\w+|If|ElsIf|Else|While|For|ForAll|Until|Repeat|Return|Require|Ensure|Function|Procedure))$/.test(item.value))?.index??body.length);
    const newline=/\r|\n/.exec(source.slice(at,next));
    const range=span(source,at,newline?at+newline.index:next);
    if(range.from<range.to)result.push(field(source,range.from,range.to,lineCommands.get(command),{algorithmLine:true,statement:command}));
  }
  if(environment==='algorithmic')return result;
  const bounds=delimiters(body,['\\;'],true)??[];
  let cursor=trivia(source,from);
  for(const ending of bounds){
    // Declarations and commands own their groups. Only a literal statement
    // which starts after those declarations gets a plain step control.
    for(const known of result.filter(item=>item.to<from+ending.index)){
      const newline=source.slice(known.to,from+ending.index).search(/[\r\n]/);
      if(newline>=0)cursor=Math.max(cursor,trivia(source,known.to+newline));
    }
    const range=span(source,cursor,from+ending.index);
    if(range.from<range.to&&!/^[\\%]/.test(source.slice(range.from,range.to)))
      result.push(field(source,range.from,range.to,['语句','Statement'],{algorithmLine:true}));
    cursor=trivia(source,from+ending.end);
  }
  return result.sort((a,b)=>a.from-b.from);
}

export function moleculeFields(source,from,to){
  // Simple chains and branches have independently editable atom labels and
  // bonds. Rings, hooks and macro-generated structures keep the original field.
  const fields=[], parents=[];
  let at=from,parent=null,pending=null,nextIndex=0,rejoined=false;
  while(at<to){
    const char=source[at];
    if(char==='('&&parent!==null&&!pending){
      parents.push(parent);at++;continue;
    }
    if(char===')'&&parents.length&&!pending){
      parent=parents.pop();at++;rejoined=true;continue;
    }
    if(/[-=~]/.test(char)&&parent!==null&&!pending){
      pending={from:at,to:at+1};
      at++;
      if(source[at]==='['){
        const config=optionField(source,at,['键属性','Bond options']);
        if(!config||config.to>=to)return null;
        pending.config=config;
        at=config.to+1;
      }
      continue;
    }
    const match=/^(?:[A-Za-z][A-Za-z0-9]*)(?:[_^](?:\{[A-Za-z0-9+-]+\}|[A-Za-z0-9+]))*/.exec(source.slice(at,to));
    if(!match||parent!==null&&!pending)return null;
    const atom=nextIndex++,node={atom,parent,rejoined};
    fields.push(field(source,at,at+match[0].length,['原子 '+(atom+1),'Atom '+(atom+1)],{molecule:node}));
    if(pending){
      const index=fields.length-1;
      fields.splice(index,0,field(source,pending.from,pending.to,['键级','Bond order'],{bond:atom}));
      if(pending.config)fields.splice(index+1,0,pending.config);
    }
    at+=match[0].length;
    parent=atom;
    pending=null;
    rejoined=false;
  }
  return fields.length&&!parents.length&&!pending?fields.sort((a,b)=>a.from-b.from):null;
}

export function environmentFields(source,name,from,to){
  const config=optionField(source,from,
    name==='algorithmic'?['行号间隔','Line numbering interval']:options);
  const unparsed=()=>[field(source,from,to,contents,{kind:'environment',long:true,allowEmpty:true})];
  if(!config)return unparsed();
  const body=config.missing?from:config.to+1;
  const structured=name==='tikzcd'?diagramFields(source,body,to):
    /^(?:axis|semilogxaxis|semilogyaxis|loglogaxis)$/.test(name)?plotFields(source,body,to):
    /^(?:algorithm|algorithm\*|algorithmic)$/.test(name)?algorithmFields(source,body,to,name):null;
  if(structured)return [config,...(structured.length?structured:[field(source,body,to,contents,{kind:'environment',long:true,allowEmpty:true})])];
  if(name==='tcolorbox'||name==='mdframed')return [config,field(source,body,to,contents,{kind:'environment',long:true,allowEmpty:true})];
  return unparsed();
}

export function validateObjectField(field,value){
  if(field.molecule)return /^(?:[A-Za-z][A-Za-z0-9]*)(?:[_^](?:\{[A-Za-z0-9+-]+\}|[A-Za-z0-9+]))*$/.test(value);
  if(field.bond!==undefined)return /^[-=~]$/.test(value);
  if(field.coordinates)return Boolean(plotCoordinates(value));
  if(field.diagramNode)return diagramGrid(value)?.length===0;
  if(field.algorithmLine)return !/[\r\n]/.test(value)&&delimiters(value,['\\;'],true)?.length===0;
  return true;
}
