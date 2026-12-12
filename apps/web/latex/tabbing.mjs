import {environmentEnd,delimiters,trivia,group,clean} from './tblr.mjs';
import {xeLengthSp} from './geometry.mjs';

const commands=['\\=','\\>','\\<','\\+','\\-',"\\'",'\\'+ '\x60',
  '\\pushtabs','\\poptabs','\\kill','\\\\','\\hspace','\\quad','\\qquad'];
const right=commands[6];

function spacing(value){
  const raw=clean(value);
  const sp=xeLengthSp(raw);
  if(sp!==null)return {px:sp*96/(65536*72.27)};
  const dimension=/^(-?(?:\d+(?:\.\d+)?|\.\d+))?(em|\\linewidth)$/.exec(raw);
  return dimension?{[dimension[2]==='em'?'em':'line']:Number(dimension[1]??1)}:null;
}

export function importTabbing(source,inline,definitions){
  const open=/^\s*\\begin\{tabbing\}/.exec(source);
  const close=open&&environmentEnd(source,open[0].indexOf('\\begin'), 'tabbing');
  if(!close||trivia(source,close.end)!==source.length)return null;
  const declared=definitions?.tableRegisters?.tabbingsep;
  const labelSep=declared===undefined?null:typeof declared==='string'?spacing(declared):null;
  if(declared!==undefined&&!labelSep)return null;
  const start=open[0].length,body=source.slice(start,close.start);
  const tokens=delimiters(body,commands);
  if(!tokens)return null;
  let at=0,nextMargin=0,startMargin=0,margin=0,tab=0,highest=0,used=false;
  const stack=[],rows=[],content=[];
  let operations=[],parts=[],fields=[];
  for(const token of [...tokens,{index:body.length,end:body.length,value:'end'}]){
    if(token.index<at)continue;
    const from=Math.min(trivia(body,at),token.index);
    const raw=body.slice(from,token.index).trimEnd();
    // Tabbing provides accent escapes because the usual accents are commands.
    const accents={"'":'\u0301','\x60':'\u0300','=':'\u0304'};
    const text=raw.replace(/\\a(['\x60=])(?:\{([A-Za-z])\}|([A-Za-z]))/g,
      (_command,accent,braced,letter)=>((braced??letter)+accents[accent]).normalize('NFC'));
    const children=inline(text);
    if(!children||/\\(?:hspace|vspace|smallskip|medskip|bigskip|newpage|pagebreak|clearpage)\b/.test(text))return null;
    const value=token.value;
    at=token.end;
    const changed=text!==raw;
    if(raw||value==="\\'"||value===right){
      fields.push({type:'paragraph',...(children.length&&{content:children})});
      parts.push({from:start+from,to:start+from+raw.length,content:structuredClone(children),
        protected:changed||raw.includes('%')});
      operations.push({field:fields.length-1});
      used=used||Boolean(raw);
    }
    switch(value){
      case '\\=':
        if(++tab>13)return null;
        highest=Math.max(highest,tab);operations.push({command:'set'});break;
      case '\\>':
        if(++tab>highest)return null;
        operations.push({command:'next'});break;
      case '\\<':
        if(used||margin===0)return null;
        tab--;margin--;
        operations.push({command:'left'});break;
      case '\\+':
        if(++nextMargin>highest)return null;
        break;
      case '\\-':
        if(--nextMargin<0)return null;
        break;
      case '\\pushtabs':
        stack.push(highest);operations.push({command:'push'});break;
      case '\\poptabs':
        if(!stack.length)return null;
        highest=stack.pop();
        if(tab>highest)return null;
        operations.push({command:'pop'});break;
      case "\\'":operations.push({command:'leftLabel'});break;
      case right:operations.push({command:'rightLabel'});break;
      case '\\quad':
      case '\\qquad':
        operations.push({command:'space',length:{em:value==='\\quad'?1:2}});break;
      case '\\hspace':{
        const optional=body[at]==='*'?at+1:at;
        const arg=group(body,trivia(body,optional)),length=arg&&spacing(arg.value);
        if(!length)return null;
        operations.push({command:'space',length});at=arg.end;
        break;
      }
      default:{
        const hidden=value==='\\kill';
        let noBreak=false,after=0;
        if(value==='\\\\'){
          at=trivia(body,at);
          if(body[at]==='*'){noBreak=true;at=trivia(body,at+1);}
          const arg=group(body,at,'[',']');
          if(arg){
            const length=spacing(arg.value);
            if(!length)return null;
            after=length;at=arg.end;
          }
        }
        rows.push({hidden,noBreak,after,operations,parts,margin:startMargin});
        content.push({type:'blockquote',attrs:{tabbingRow:{hidden}},content:fields.length?fields:[{type:'paragraph'}]});
        if(nextMargin>highest)return null;
        operations=[];parts=[];fields=[];startMargin=margin=tab=nextMargin;used=false;
        continue;
      }
    }
  }
  if(stack.length||!rows.some(row=>!row.hidden)||body.includes('&')&&delimiters(body,['&'])?.length)return null;
  return {type:'blockquote',attrs:{latexEnvironment:'tabbing',tabbingSource:{source,rows,labelSep}},content};
}

export function serializeTabbing(node,serialize){
  const {source,rows}=node.attrs.tabbingSource,changes=[];
  if(node.content?.length!==rows.length)return null;
  for(const [index,row] of rows.entries()){
    const current=node.content[index];
    if(current?.type!=='blockquote'||current.attrs?.tabbingRow?.hidden!==row.hidden||
      current.content?.length!==Math.max(1,row.parts.length))return null;
    for(const [i,part] of row.parts.entries()){
      const paragraph=current.content[i];
      if(paragraph.type!=='paragraph')return null;
      const before=part.content.map(serialize).join(''),after=(paragraph.content??[]).map(serialize).join('');
      if(before===after)continue;
      if(row.hidden||part.protected||source.slice(part.from,part.to)!==before||
        delimiters(after,[...commands,'&'])?.length!==0||/[\r\n]/.test(after))return null;
      changes.push({from:part.from,to:part.to,after});
    }
    if(!row.parts.length&&current.content[0].content?.length)return null;
  }
  return changes.reverse().reduce((draft,change)=>draft.slice(0,change.from)+change.after+draft.slice(change.to),source);
}
