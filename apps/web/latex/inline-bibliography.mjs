import {groupEnd,skipTrivia,sourceStructure} from './source-structure.mjs';
import {eolAt} from './eol.mjs';

function bibliographyBodyEnd(source) {
  let end = source.length;
  for (;;) {
    while (end > 0 && /\s/.test(source[end - 1])) end--;
    if (!end) return 0;
    const lineStart = Math.max(source.lastIndexOf('\n', end - 1), source.lastIndexOf('\r', end - 1)) + 1;
    if (/^[ \t]*%/.test(source.slice(lineStart, end))) { end = lineStart; continue; }
    return end;
  }
}

// Both the list importer and Modules must agree on the TeX-owned item boundaries.
export function bibliographyParts(text){
  const open = '\\begin{thebibliography}';
  const close = '\\end{thebibliography}';
  if (!text.startsWith(open) || !text.endsWith(close)) return null;
  const tokens = [...sourceStructure(text)];
  if (tokens.some(token => token.kind === 'invalid')) return null;
  let cursor = skipTrivia(text, open.length);
  if (text[cursor] !== '{') return null;
  const argEnd = groupEnd(text, cursor);
  if (argEnd < 0) return null;
  const widest = text.slice(cursor + 1, argEnd - 1);
  if (!widest.trim()) return null;
  const bodyEnd = text.length - close.length;
  if (bodyEnd < argEnd) return null;
  const body = text.slice(argEnd, bodyEnd);
  const bodyTokens = [...sourceStructure(body)];
  if (bodyTokens.some(token => token.kind === 'invalid')) return null;
  const items = [];
  for (const token of bodyTokens) {
    if (!token.topLevel || token.kind !== 'command' || token.value !== '\\bibitem') continue;
    const labelStart=skipTrivia(body,token.end);
    let p=labelStart,label=null;
    if (body[p] === '[') {
      const optionEnd = groupEnd(body, p);
      if (optionEnd < 0) return null;
      label = body.slice(p + 1, optionEnd - 1);
      p = optionEnd;
    }
    p = skipTrivia(body, p);
    if (body[p] !== '{') return null;
    const keyEnd = groupEnd(body, p);
    if (keyEnd < 0) return null;
    const key = body.slice(p + 1, keyEnd - 1);
    if (!/^[^{}\\%,#\s]+$/.test(key)) return null;
    items.push({start:token.index, headerEnd:keyEnd, key, label, labelStart, keyStart:p+1});
  }
  for(const [index,item] of items.entries()){
    const end=items[index+1]?.start??body.length;
    item.to=item.headerEnd+bibliographyBodyEnd(body.slice(item.headerEnd,end));
  }
  return {body,items,argEnd,widest};
}

// Use the kernel's literal environment boundaries. The generated .bib is
// never registered as an attachment, even when its name matches a real file.
export function embeddedBibFiles(source) {
  const files=[];
  if(!source.includes('\\begin{filecontents'))return files;
  for(const token of sourceStructure(source)){
    if(token.kind!=='opaque'||!token.topLevel||token.unbounded||!token.name.startsWith('filecontents'))continue;
    const raw=source.slice(token.index,token.end);
    const header=/^\\begin\{filecontents\*?\}[ \t]*(?:\[[^\]\r\n]*\][ \t]*)?\{([^{}\\%\r\n]+\.bib)\}[ \t]*(?:%[^\r\n]*)?(?:\r\n|\r|\n)/i.exec(raw);
    if(!header)continue;
    const from=token.index+header[0].length;
    const to=token.index+raw.indexOf('\\end{'+token.name+'}',header[0].length);
    if(to>=from)files.push({path:header[1],from,to,sourceText:source.slice(from,to),
      overwrite:/\[[^\]]*\boverwrite\b/.test(header[0])});
  }
  return files;
}

export function documentBibliographies(source,parsed){
  const start=parsed?.start.length??0;
  const files=embeddedBibFiles(source.slice(0,start));
  const body=source.slice(start,source.length-(parsed?.end.length??0));
  if(!body.includes('\\begin{thebibliography}'))return files;
  let open;
  for(const token of sourceStructure(body)){
    if(token.topLevel&&token.value==='\\begin{thebibliography}')open=token.index;
    if(open===undefined||token.value!=='\\end{thebibliography}')continue;
    const raw=body.slice(open,token.end);
    const parts=bibliographyParts(raw);
    if(parts){
      const {argEnd,items}=parts;
      const offset=start+open+argEnd;
      const entries=items.map((item,sourceIndex)=>{
        const from=Math.min(item.to,skipTrivia(parts.body,item.headerEnd));
        return {sourceIndex,key:item.key,label:item.label,title:parts.body.slice(from,item.to),
          from:offset+from,to:offset+item.to,start:offset+item.start,keyStart:offset+item.keyStart,
          labelStart:offset+item.labelStart};
      });
      files.push({from:start+open,to:start+token.end,entries,insert:offset+parts.body.length});
    }
    open=undefined;
  }
  return files;
}

export function editBibitem(source,scope,index,fields){
  const record=scope.entries[index];
  const line=eolAt(source,scope.from);
  if(!fields){
    if(!record)return null;
    return source.slice(0,record.start)+source.slice(record.to);
  }
  const {key,label,title}=fields;
  if(!/^[^{}\\%,#\s]+$/.test(key)||!title.trim()||
      scope.entries.some(entry=>entry!==record&&entry.key===key))return null;
  const option=label?'['+label+']':'';
  if(option&&groupEnd(option,0)!==option.length)return null;
  const body=title.replace(/\r\n?|\n/g,line);
  const changes=[];
  if(record){
    if(record.key!==key)changes.push([record.keyStart,record.key.length,key]);
    if((record.label??'')!==label)changes.push([record.labelStart,record.label===null?0:record.label.length+2,option]);
    if(record.title.replace(/\r\n?/g,'\n')!==title)changes.push([record.from,record.to-record.from,body]);
  }else{
    const prefix=/[\r\n]$/.test(source.slice(0,scope.insert))?'':line;
    changes.push([scope.insert,0,prefix+'\\bibitem'+option+'{'+key+'} '+body+line]);
  }
  let draft=source;
  for(const [at,count,value] of changes.sort((a,b)=>b[0]-a[0]))
    draft=draft.slice(0,at)+value+draft.slice(at+count);
  const next=bibliographyParts(draft.slice(scope.from,scope.to+draft.length-source.length));
  return next?.items.length===scope.entries.length+(record?0:1)?draft:null;
}
