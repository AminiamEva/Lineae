// Ranges are relative to the untouched raw node, including when captions
// repeat or a table contains multiple cells with identical text.
const caption=['题注','Caption'],sub=['子题注','Subcaption'];
export function extensionFloats(source,{env,has,owns,literal,field}){
  const outer=/^\\begin\{([a-zA-Z]+)\}(?:\[([!htbpH]+)\])?\s*(.+)\\end\{\1\}$/d.exec(source);
  if(!outer||env.commands.has('caption'))return;
  const [,name,placement='tbp',body]=outer;
  const view={kind:'float',name,placement};
  const offset=outer.indices[3][0];
  let match;
  const read=(index,label)=>{
    const span=match.indices[index];
    if(!span)return;
    span[0]+=offset;span[1]+=offset;
    return field(match,index,label);
  };
  const table=name==='table';
  if(name!=='figure'&&!table){
    const declared=env.floats?.get(name);
    if(!has('newfloat')||declared?.declaration!=='DeclareFloatingEnvironment')return;
    const spec=/^\\DeclareFloatingEnvironment(?:\[name=([a-zA-Z ]+)\])?\{[a-zA-Z]+\}$/.exec(declared.source);
    if(!spec)return;
    view.prefix=spec[1]??name[0].toUpperCase()+name.slice(1);
  }
  if((view.prefix||has('hypcap'))&&(match=/^(?:\\capstart\s+)?([^\\]+)\\caption\{([^{}]+)\}$/d.exec(body))&&
    literal(match[1])&&literal(match[2]))return {...view,text:read(1),caption:read(2,caption)};
  if(view.prefix)return;
  if((match=/^\\(subfloat|subfigure|subtable)\[([^\]]+)\](?:\[([^\]]+)\])?\{([^{}]+)\}\\caption\{([^{}]+)\}$/d.exec(body))&&
     owns(match[1],match[1]==='subfloat'?'subfig':'subfigure')&&(match[1]==='subfloat'||table===(match[1]==='subtable'))&&
     match.slice(2).every(s=>s===undefined||literal(s)))
    return {...view,subTop:table,subcaption:read(match[3]?3:2,sub),text:read(4),caption:read(5,caption)};
  if(owns('topcaption','topcapt')&&(match=/^\\topcaption(?:\[[^\]]+\])?\{([^{}]+)\}([^\\]+)$/d.exec(body))&&
     literal(match[1])&&literal(match[2]))return {...view,top:true,caption:read(1,caption),text:read(2)};
  if(owns('bicaption','bicaption')&&(match=/^([^\\]+)\\bicaption(?:\[[^\]]+\])?\{([^{}]+)\}(?:\[[^\]]+\])?\{([^{}]+)\}$/d.exec(body))&&
     match.slice(1).every(literal))return {...view,text:read(1),caption:read(2,caption),second:read(3,['第二标题','Second title'])};
  if(table&&owns('ttabbox','floatrow')&&(match=/^\\ttabbox\{\\caption\{([^{}]+)\}\}\{([^{}]+)\}$/d.exec(body))&&
     match.slice(1).every(literal))return {...view,center:true,top:true,caption:read(1,caption),text:read(2)};
  if(!table&&owns('ffigbox','floatrow')&&(match=/^\\ffigbox\{([^{}]+)\}\{\\caption\{([^{}]+)\}\}$/d.exec(body))&&
     match.slice(1).every(literal))return {...view,center:true,text:read(1),caption:read(2,caption)};
}

// Only canonical, balanced rows are projected. Every field points into the
// original block. Editing a field re-runs this grammar before committing.
export function extensionDisplay(source,{has,env,field,literal}){
  let m;
  const stock=name=>has(name)&&env.packages.some(p=>p.name===name&&!p.options.length);
  const equation=(latex,numbers=1,framed=false)=>({kind:'equation',latex,numbered:numbers>0,numbers,framed});
  if(stock('amscd')&&!env.definitions.has('CD')&&
    (m=/^\\\[\s*\\begin\{CD\}\s*([A-Za-z0-9]+)\s*@>>>\s*([A-Za-z0-9]+)(?:\s*\\\\\s*@VVV\s+@VVV\s*\\\\\s*([A-Za-z0-9]+)\s*@>>>\s*([A-Za-z0-9]+))?\s*\\end\{CD\}\s*\\\]$/d.exec(source))){
    let cells=field(m,1)+'&\\longrightarrow&'+field(m,2);
    if(m[3])cells+='\\\\\\downarrow&&\\downarrow\\\\'+field(m,3)+'&\\longrightarrow&'+field(m,4);
    return equation('\\begin{matrix}'+cells+'\\end{matrix}',0);
  }
  if(stock('autobreak')&&!env.definitions.has('autobreak')&&
    (m=/^\\begin\{align(\*?)\}\s*\\begin\{autobreak\}\s*((?:\\sum_\{[a-z]=\d+\}\^\{[a-z0-9]+\} *)?[A-Za-z0-9][a-zA-Z0-9 +.=_^\-]*)\s*\\end\{autobreak\}\s*\\end\{align\1\}$/d.exec(source))){
    if(/[_^](?![a-zA-Z0-9])/.test(m[2].replace(/^\\sum_\{[^}]+\}\^\{[^}]+\}/,'')))return;
    return equation(field(m,2),m[1]?0:1);
  }
  if(stock('mathenv')&&(m=/^\\begin\{spliteqn\}\s*(.+?)\s*\\end\{spliteqn\}$/ds.exec(source))||
     stock('empheq')&&(m=/^\\begin\{empheq\}(?:\[box=\\fbox\])?\{align\*?\}\s*(.+?)\s*\\end\{empheq\}$/ds.exec(source))){
    const aligned=source.startsWith('\\begin{empheq}');
    const [from,to]=m.indices[1],rows=[];
    const row=/\s*([A-Za-z0-9+ .()=,&-]+?)\s*(?:\\\\|(?=\\end\{))/dy;
    row.lastIndex=from;
    while(row.lastIndex<to){
      const entry=row.exec(source);
      if(!entry||rows.length>=30||entry[1].split('&').length!==(aligned?2:1))return;
      rows.push(field(entry,1,['公式行','Equation row']));
    }
    if(!rows.length)return;
    const name=aligned?'aligned':'gathered';
    const count=aligned?(source.includes('{align*}')?0:rows.length):1;
    return equation('\\begin{'+name+'}'+rows.join('\\\\')+'\\end{'+name+'}',count,source.includes('[box=\\fbox]'));
  }
  if(stock('xltabular')&&(m=/^\\begin\{xltabular\}\{(1|0?\.\d+)?\\linewidth\}\{([Xlcr]{1,12})\}\s*([\s\S]+?)\s*\\end\{xltabular\}$/d.exec(source))){
    const width=Number(m[1]||1),columns=m[2];
    if(!columns.includes('X')||width<=0||width>1)return;
    const rows=[],cell=/\s*([^\\&]+?)\s*(&|\\\\|(?=\\end\{))/dy;
    const [from,to]=m.indices[3];
    let head=false;
    cell.lastIndex=from;
    while(cell.lastIndex<to){
      if(rows.length>=50)return;
      const row=[];
      for(let i=0;i<columns.length;i++){
        const part=cell.exec(source);
        if(!part||!literal(part[1])||(part[2]==='&')!==(i<columns.length-1))return;
        row.push(field(part,1,['单元格','Cell']));
      }
      rows.push(row);
      const header=/^\s*\\endhead\b/.exec(source.slice(cell.lastIndex));
      if(header){
        if(head||rows.length!==1)return;
        head=true;
        cell.lastIndex+=header[0].length;
      }
    }
    if(rows.length&&(!head||rows.length>1))return {kind:'grid',columns,rows,width};
  }
  if(stock('contract')&&
    (m=/^\\begin\{contract\}\s*\\Clause\[title=\{([^{}]+)\},number=(\d+)\]\s*([^\\]+?)(?:\s*\\SubClause\[title=\{([^{}]+)\}\]\s*([^\\]+?))?\s*\\end\{contract\}$/d.exec(source))){
    if(!literal(m[1])||!literal(m[3])||m[4]&&(!literal(m[4])||!literal(m[5])))return;
    const rows=[['§ '+m[2]+' '+field(m,1)], [field(m,3)]];
    if(m[4])rows.push(['§ '+m[2]+'a '+field(m,4)],[field(m,5)]);
    return {kind:'grid',columns:'l',rows};
  }
}

export function extensionGrid(source,{has,field,literal,taskBody}){
  let m;
  if(taskBody&&has('tasks')&&(m=/^(?:\[label=([^\]]+)\])?(?:\(([1-9])\))?(\\task\b.+)$/d.exec(source))){
    if(m[1]&&!literal(m[1]))return;
    const items=[];
    for(const item of source.matchAll(/\\task\b\s*([^\\]+)/dg)){
      if(!literal(item[1])||items.length>=26)return;
      items.push(field(item,1,['任务','Task']));
    }
    if(items.length&&m[3].split('\\task').length===items.length+1&&!m[3].replace(/\\task\b\s*([^\\]+)/g,''))
      return {kind:'tasks',label:m[1],columns:+m[2]||1,items};
    return;
  }
  let columns,brackets=false,range;
  if(has('supertabular')&&(m=/^\\tablehead\{(.+)\}$/d.exec(source)))range=m.indices[1];
  else if(has('supertabular')&&(m=/^\\begin\{supertabular\}\{([clr]{1,20})\}(.+)\\end\{supertabular\}$/d.exec(source))){
    columns=m[1];range=m.indices[2];
  }else if(has('blkarray')&&(m=/^\\begin\{blockarray\}\{([clr]{1,20})\}(?:\\begin\{block\}\{\(\1\)\}(.+)\\end\{block\}|(.+))\\end\{blockarray\}$/d.exec(source))){
    columns=m[1];brackets=Boolean(m[2]);range=m.indices[2]??m.indices[3];
  }else return;
  const rows=[],cell=/([^&\\]+)(&|\\\\|$)/dy;
  let i=range[0],row=[];
  while(i<range[1]){
    cell.lastIndex=i;
    const entry=cell.exec(source);
    if(!entry||!literal(entry[1])||row.length>=20||rows.length>=50)return;
    row.push(field(entry,1,['单元格','Cell']));
    i=cell.lastIndex;
    if(entry[2]!=='&'){
      columns??='l'.repeat(row.length);
      if(row.length!==columns.length)return;
      rows.push(row);
      row=[];
    }
  }
  if(rows.length&&!row.length&&i===range[1])return {kind:'grid',rows,columns,brackets};
}

export function extensionTree(source,{has,owns,field,literal}){
  let m;
  if(has('forest')&&(m=/^\\begin\{forest\}(for tree=\{draw\})?(\[.+\])\\end\{forest\}$/d.exec(source))){
    const stack=[],node=/\[([^\[\]]+)|\]/dy;
    let root,count=0,i=m.indices[2][0];
    while(i<m.indices[2][1]){
      node.lastIndex=i;
      const token=node.exec(source);
      if(!token)return;
      if(token[1]){
        if(!literal(token[1])||/[,=]/.test(token[1])||++count>64||stack.length>=12)return;
        const item={text:field(token,1,['节点','Node']),children:[]};
        if(stack.length)stack.at(-1).children.push(item);
        else if(!root)root=item;
        else return;
        stack.push(item);
      }else if(!stack.pop())return;
      i=node.lastIndex;
    }
    if(root&&!stack.length)return {kind:'tree',root,draw:Boolean(m[1])};
  }
  if(owns('dirtree','dirtree')&&(m=/^\\dirtree\{(.+)\}$/d.exec(source))){
    const rows=[],node=/\s*\.(\d)\s+(.+?)\.(?:\s+|(?=\}))/dy;
    let i=m.indices[1][0];
    while(i<m.indices[1][1]){
      node.lastIndex=i;
      const token=node.exec(source);
      if(!token||!literal(token[2])||rows.length>=100||+token[1]<1||+token[1]>(rows.at(-1)?.level??0)+1)return;
      rows.push({level:+token[1],text:field(token,2,['节点','Node'])});
      i=node.lastIndex;
    }
    if(rows.length)return {kind:'directoryTree',rows};
  }
  if(has('bussproofs')&&(m=/^\\begin\{prooftree\}(.+)\\end\{prooftree\}$/d.exec(source))){
    const stack=[],rule=/\\(AxiomC|UnaryInfC|BinaryInfC|TrinaryInfC)\{([^{}]+)\}\s*/dy;
    let i=m.indices[1][0],count=0;
    while(i<m.indices[1][1]){
      rule.lastIndex=i;
      const token=rule.exec(source);
      if(!token||!owns(token[1],'bussproofs')||!literal(token[2])||++count>48)return;
      const n=['AxiomC','UnaryInfC','BinaryInfC','TrinaryInfC'].indexOf(token[1]);
      if(n>stack.length)return;
      stack.push({text:field(token,2),children:stack.splice(stack.length-n,n)});
      i=rule.lastIndex;
    }
    if(stack.length===1)return {kind:'proof',root:stack[0]};
  }
}
