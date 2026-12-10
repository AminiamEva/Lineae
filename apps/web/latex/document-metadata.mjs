import {parseDocument} from './document.mjs';
import {sourceStructure} from './source-structure.mjs';
import {group,trivia} from './tblr.mjs';
import {eolAt} from './eol.mjs';
import {titlePageProviders} from './packages.mjs';
import {textCommands} from './inline.mjs';

const metadataKeys=new Set(['title','author','date']);

// Decode only literal spellings which the text serializer can represent.
export function literalTitleValue(raw=''){
  let value='',end=0;
  for(const match of raw.matchAll(/\\([a-zA-Z]+)\{\}|\\([{}%$&#_])|([^\\{}%$&#_^\r\n]+)/g)){
    if(match.index!==end)return null;
    if(match[1]&&!Object.hasOwn(textCommands,match[1]))return null;
    value+=match[1]?textCommands[match[1]]:match[2]??match[3].replace(/~/g,'\u00a0');
    end=match.index+match[0].length;
  }
  return end===raw.length?value:null;
}

export function documentMetadata(preamble,key) {
  if(!metadataKeys.has(key))return null;
  let result=null;
  for(const token of sourceStructure(preamble)){
    if(!token.topLevel||token.kind!=='command'||token.value!=='\\'+key)continue;
    const open=trivia(preamble,token.end);
    const argument=group(preamble,open);
    if(argument)result={from:open+1,to:argument.end-1,value:argument.value};
  }
  return result;
}

export function writeDocumentMetadata(source,key,value) {
  const parts=parseDocument(source);
  if(!parts||!metadataKeys.has(key))return null;
  const current=documentMetadata(parts.start,key);
  const at=parts.start.lastIndexOf('\\begin{document}');
  if(at<0)return null;
  // Both insertions sit at the preamble/body junction; use local EOLs, not
  // the document-wide default, so mixed-EOL bodies keep their line endings.
  const eol=eolAt(source,at);
  const bodyEol=eolAt(source,parts.start.length);
  const from=current?.from??at,to=current?.to??at;
  const insert=current?value:'\\'+key+'{'+value+'}'+eol;
  let preamble=parts.start.slice(0,from)+insert+parts.start.slice(to);
  const body=parts.blocks.join('');
  // titlepages supplies example title commands, not a generic \maketitle.
  // Editing metadata in such a document must not insert one.
  const addMaketitle=key==='title'&&Boolean(value)&&!titlePageProviders(parts.start).titlepages&&
    ![...sourceStructure(body)].some(token=>
      token.kind==='command'&&token.value==='\\maketitle');
  if(addMaketitle&&!documentMetadata(parts.start,'date')){
    const boundary=preamble.lastIndexOf('\\begin{document}');
    preamble=preamble.slice(0,boundary)+'\\date{}'+eol+preamble.slice(boundary);
  }
  const draft=preamble+(addMaketitle?'\\maketitle'+bodyEol+bodyEol:'')+body+parts.end;
  const change=addMaketitle?{from,to:parts.start.length,insert:preamble.slice(from)+'\\maketitle'+bodyEol+bodyEol}:
    {from,to,insert};
  return {draft,preamble,addMaketitle,change};
}

// A native hit must have one lexical owner. The general metadata reader also
// serves the source editor and deliberately accepts more TeX than this path.
export function nativeTitleSource(source) {
  const parts=parseDocument(source);
  if(!parts?.end)return null;
  const open=parts.start.lastIndexOf('\\begin{document}');
  const preamble=parts.start.slice(0,open),body=parts.blocks.join('');
  const fields={title:null,author:null,date:null};
  let make=null,article=false;
  for(const [section,offset] of [[preamble,0],[body,parts.start.length]]){
    let depth=0;
    for(const token of sourceStructure(section)){
      const name=token.value?.slice(1);
      if(token.kind==='invalid')return null;
      if(token.kind==='definition'){
        if(/\\(?:title|author|date|maketitle|today|@maketitle)\b/.test(section.slice(token.index,token.end)))return null;
        continue;
      }
      if(token.kind!=='command')continue;
      if(/^if/.test(name)){depth++;continue;}
      if(name==='fi'){if(--depth<0)return null;continue;}
      if(!offset && name==='documentclass' && token.topLevel && !depth){
        article=/^\s*(?:\[[^\]]*\]\s*)?\{(?:article|ctexart)\}/.test(section.slice(token.end));
      }
      // Imported preambles and execution hooks may own any of the fields.
      if((!offset||make===null)&&/^(?:input|include|AtBeginDocument|AddToHook|catcode|csname)$/.test(name))return null;
      if(/^(?:def|gdef|edef|xdef|let|futurelet)$/.test(name)&&
        /^\s*\\(?:title|author|date|maketitle|today|@maketitle)\b/.test(section.slice(token.end)))return null;
      if(!metadataKeys.has(name)&&name!=='maketitle')continue;
      if(depth||!token.topLevel)return null;
      if(name==='maketitle'){
        if(!offset||make!==null)return null;
        make=offset+token.index;
      }else{
        if(offset||fields[name])return null;
        const at=trivia(section,token.end),arg=group(section,at);
        if(section[at]!=='{'||!arg)return null;
        fields[name]={value:arg.value,from:at+1,to:arg.end-1};
      }
    }
    if(depth)return null;
  }
  if(!article)return null;
  const bare=body.replace(/%[^\r\n]*/g,'').trim();
  return {source,fields,make,empty:!bare,onlyTitle:bare==='\\maketitle'};
}

export function writeNativeTitleField(model,key,value,createdBlank=false) {
  if(!model||!metadataKeys.has(key))return null;
  const {source,fields,make}=model;
  if((fields[key]?.value??(key==='date'?undefined:''))===value)return null;
  if(key==='author'&&value&&createdBlank&&make===null&&model.empty){
    // Standard article requires a title even for a genuinely author-only
    // document. Both declarations and the body command share one transaction.
    const edited=writeDocumentMetadata(source,key,value);
    const at=edited.preamble.lastIndexOf('\\begin{document}');
    const parts=parseDocument(source);
    const eol=eolAt(source,parts.start.lastIndexOf('\\begin{document}'));
    const declarations=(fields.title?'':'\\title{}'+eol)+(fields.date?'':'\\date{}'+eol);
    const preamble=edited.preamble.slice(0,at)+declarations+edited.preamble.slice(at);
    const insert=preamble.slice(edited.change.from)+'\\maketitle'+eolAt(source,parts.start.length).repeat(2);
    const change={from:edited.change.from,to:parts.start.length,insert};
    return {draft:source.slice(0,change.from)+insert+source.slice(change.to),change,preamble,addMaketitle:true};
  }
  return writeDocumentMetadata(source,key,value);
}
