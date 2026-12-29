import {parseDocument} from './document.mjs';
import {classMatch} from './columns.mjs';
import {documentOpening,sourceStructure,staticCommands} from './source-structure.mjs';
import {environmentEnd,group,trivia} from './tblr.mjs';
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
  const shortForm=key!=='date'&&AMS_CLASS.test(amsClassName(preamble));
  let result=null;
  for(const token of staticCommands(preamble)){
    if(!token.topLevel||token.kind!=='command'||token.value!=='\\'+key)continue;
    const optional=shortForm?optionalGroup(preamble,token.end):null;
    const open=trivia(preamble,optional?.end??token.end);
    const argument=group(preamble,open);
    if(argument)result={from:open+1,to:argument.end-1,value:argument.value};
  }
  return result;
}

// amsclass front matter is an ordered command stream, not three fields: the
// address family belongs to the preceding \author, and \title/\author optional
// arguments are the short forms used by \maketitle for the running heads.
const AMS_CLASS=/^(?:amsart|amsbook|amsproc)$/;
const AMS_FRONT_MATTER=new Set(['title','author','address','curraddr','email',
  'urladdr','thanks','date','dedicatory','translator','subjclass','keywords']);
const AMS_AUTHOR_FIELDS=new Set(['address','curraddr','email','urladdr']);

export function amsClassName(preamble='') {
  return classMatch(preamble)?.name.trim().toLowerCase()??'';
}

// Short arguments may contain braces; scan to the matching bracket instead of
// stopping at the first ].
function optionalGroup(source,index) {
  const at=trivia(source,index);
  if(source[at]!=='[')return null;
  let depth=0;
  for(let i=at+1;i<source.length;i++){
    const ch=source[i];
    if(ch==='\\'){i++;continue;}
    if(ch==='%'){while(i<source.length&&!/[\r\n]/.test(source[i]))i++;continue;}
    if(ch==='{')depth++;
    else if(ch==='}'&&depth>0)depth--;
    else if(ch===']'&&!depth)return {value:source.slice(at+1,i),from:at+1,end:i+1};
  }
  return null;
}

// \and splits authors inside one \author argument; braces and math keep it out.
function splitAnd(value) {
  const parts=[];
  let depth=0,start=0;
  for(let i=0;i<value.length;i++){
    const ch=value[i];
    if(ch==='\\'){
      if(ch==='\\'&&value.slice(i,i+4)==='\\and'&&!/[A-Za-z]/.test(value[i+4]??'')&&!depth){
        parts.push(value.slice(start,i).trim());
        start=i+4;
        i+=3;
        continue;
      }
      i++;
      continue;
    }
    if(ch==='{')depth++;
    else if(ch==='}'&&depth>0)depth--;
  }
  parts.push(value.slice(start).trim());
  return parts.filter(Boolean);
}

// amsclass \author@andify: "A and B", "A, B, and C".
function andifyNames(names) {
  if(names.length<=2)return names.join(' and ');
  return names.slice(0,-1).join(', ')+', and '+names.at(-1);
}

// \MakeUppercase leaves math and control sequences alone; a line break in a
// short author/title becomes a space in \leftmark/\rightmark.
function amsUppercase(text) {
  return String(text).split(/(\$[^$]*\$)/).map((part,index)=>index%2?part:
    part.replace(/\\[A-Za-z]+|\\.|[a-z]+/g,match=>match[0]==='\\'?match:match.toUpperCase()))
    .join('').replace(/\\\\/g,' ').replace(/\s+/g,' ').trim();
}

export function amsFrontmatter(preamble='') {
  const className=amsClassName(preamble);
  if(!AMS_CLASS.test(className))return null;
  const records=[],authors=[];
  let current=null;
  for(const token of staticCommands(preamble)){
    if(!token.topLevel||token.kind!=='command')continue;
    const name=token.value.slice(1);
    if(!AMS_FRONT_MATTER.has(name))continue;
    const optional=optionalGroup(preamble,token.end);
    const open=trivia(preamble,optional?.end??token.end);
    const argument=group(preamble,open);
    if(!argument)continue;
    const record={command:name,optional:optional?.value??null,value:argument.value,
      from:open+1,to:argument.end-1,start:token.index,end:argument.end};
    records.push(record);
    if(name==='author'){
      current={short:optional?.value??null,value:argument.value,record,fields:[]};
      authors.push(current);
    }else if(AMS_AUTHOR_FIELDS.has(name)&&current){
      current.fields.push(record);
    }
  }
  const title=records.find(record=>record.command==='title')??null;
  const shortTitle=title?(title.optional??title.value):null;
  // \author appends to \shortauthors only when it has a short argument; with
  // none at all \maketitle falls back to the short title.
  const names=authors.flatMap(author=>author.short===null?[]:splitAnd(author.short));
  const shortAuthors=names.length?andifyNames(names):shortTitle;
  // amsbook initializes the marks from chapter/section instead of \maketitle.
  const marks=className!=='amsbook'&&shortTitle!==null
    ? {left:shortAuthors?amsUppercase(shortAuthors):'',
      right:amsUppercase(shortTitle)}
    : null;
  return {className,records,authors,title,shortTitle,shortAuthors,marks};
}

// Running-head text: amsart/amsproc fix it in \maketitle, while amsbook's
// \chaptermark/\sectionmark keep left=chapter, right=last section.
export function amsPageMarks(className,index,headings,staticMarks){
  if(className==='amsart'||className==='amsproc')return staticMarks??{left:'',right:''};
  if(className!=='amsbook')return null;
  let chapter=null,section=null;
  for(const heading of headings){
    if(heading.page>index)break;
    if(heading.level==='H1'){chapter=heading;section=null;}
    else if(heading.level==='H2')section=heading;
  }
  const runhead=heading=>heading?(heading.number?heading.number+'. ':'')+amsUppercase(heading.text):'';
  const left=runhead(chapter);
  return {left,right:section?runhead(section):left};
}

// Preserve an existing title inside a titlepage or a group. A literal
// false branch is the one case where we know the command cannot run.
function hasPrintedTitle(body) {
  let skip=0;
  for(const token of sourceStructure(body)){
    if(token.kind!=='command')continue;
    if(skip){
      if(/^\\if/.test(token.value))skip++;
      else if(token.value==='\\fi')skip--;
      else if(token.value==='\\else'&&skip===1)skip=0;
    }else if(token.value==='\\iffalse')skip=1;
    else if(token.value==='\\maketitle')return true;
  }
  return false;
}

export function writeDocumentMetadata(source,key,value) {
  const parts=parseDocument(source);
  if(!parts||!metadataKeys.has(key))return null;
  const bodyField=bodyTitleFields(parts)?.[key];
  if(bodyField?.command){
    const {from,to}=bodyField;
    return {draft:source.slice(0,from)+value+source.slice(to),preamble:parts.start,
      addMaketitle:false,change:{from,to,insert:value},bodyField};
  }
  const current=documentMetadata(parts.start,key);
  const at=documentOpening(parts.start);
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
    !hasPrintedTitle(body);
  if(addMaketitle&&!documentMetadata(parts.start,'date')){
    const boundary=at+insert.length-(to-from);
    preamble=preamble.slice(0,boundary)+'\\date{}'+eol+preamble.slice(boundary);
  }
  // AMS collects the abstract before \maketitle; inserting the command at the
  // body start would invert that order and lose the abstract box.
  const abstract=addMaketitle&&AMS_CLASS.test(amsClassName(parts.start))
    ? [...staticCommands(body,{environments:true})].find(token=>token.value==='\\begin{abstract}') : null;
  const cut=abstract && environmentEnd(body,abstract.index,'abstract')?.end;
  if(cut){
    const maketitle='\\maketitle'+bodyEol;
    return {draft:preamble+body.slice(0,cut)+maketitle+body.slice(cut)+parts.end,
      preamble,addMaketitle,maketitleAfterAbstract:true,
      change:{from,to:parts.start.length+cut,insert:preamble.slice(from)+body.slice(0,cut)+maketitle}};
  }
  const draft=preamble+(addMaketitle?'\\maketitle'+bodyEol+bodyEol:'')+body+parts.end;
  const change=addMaketitle?{from,to:parts.start.length,insert:preamble.slice(from)+'\\maketitle'+bodyEol+bodyEol}:
    {from,to,insert};
  return {draft,preamble,addMaketitle,change};
}

// A native hit must have one lexical owner. The general metadata reader also
// serves the source editor and deliberately accepts more TeX than this path.
export function nativeTitleSource(source,{allowBody=false}={}) {
  const parts=parseDocument(source);
  if(allowBody&&parts){
    const providers=titlePageProviders(parts.start);
    if(providers.titlepages||providers.titling)return null;
  }
  const model=titleSource(parts,allowBody);
  return model && {source,...model};
}

export function bodyTitleFields(parts) {
  if(!parts?.end)return null;
  const first=parts.blocks.find(block=>trivia(block,0)<block.length);
  if(!first||!/^\\(?:title|author|date)(?![A-Za-z@])/.test(first.slice(trivia(first,0))))return null;
  const providers=titlePageProviders(parts.start);
  if(providers.titlepages||providers.titling)return null;
  return titleSource(parts,true)?.fields??null;
}

function titleSource(parts,allowBody=false) {
  if(!parts?.end)return null;
  const open=documentOpening(parts.start);
  if(open<0)return null;
  const preamble=parts.start.slice(0,open),body=parts.blocks.join('');
  const fields={title:null,author:null,date:null};
  let make=null,article=false,bodyTitle=false;
  let bodyStart=trivia(body,0);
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
        const name=/^\s*(?:\[[^\]]*\]\s*)?\{(article|ctexart)\}/.exec(section.slice(token.end))?.[1];
        article=name==='article'||(!allowBody&&name==='ctexart');
      }
      // Imported preambles and execution hooks may own any of the fields.
      if((!offset||make===null)&&/^(?:input|include|AtBeginDocument|AddToHook|catcode|csname)$/.test(name))return null;
      if(/^(?:def|gdef|edef|xdef|let|futurelet)$/.test(name)&&
        /^\s*\\(?:title|author|date|maketitle|today|@maketitle)\b/.test(section.slice(token.end)))return null;
      if(!metadataKeys.has(name)&&name!=='maketitle')continue;
      if(depth||!token.topLevel)return null;
      if(name==='maketitle'){
        if(!offset||make!==null||(bodyTitle&&token.index!==bodyStart))return null;
        make=offset+token.index;
      }else{
        if(fields[name]||(offset&&(!allowBody||make!==null||token.index!==bodyStart)))return null;
        const at=trivia(section,token.end),arg=group(section,at);
        if(section[at]!=='{'||!arg)return null;
        const field={value:arg.value,from:offset+at+1,to:offset+arg.end-1};
        if(offset){
          if(literalTitleValue(arg.value)===null&&(name!=='date'||arg.value!=='\\today'))return null;
          field.command=section.slice(token.index,arg.end);
          field.commandFrom=offset+token.index;
          field.commandTo=offset+arg.end;
          bodyTitle=true;
          bodyStart=trivia(body,arg.end);
        }
        fields[name]=field;
      }
    }
    if(depth)return null;
  }
  if(!article||(bodyTitle&&make===null))return null;
  const bare=body.replace(/%[^\r\n]*/g,'').trim();
  return {fields,make,empty:!bare,onlyTitle:bare==='\\maketitle'};
}

export function writeNativeTitleField(model,key,value,createdBlank=false) {
  if(!model||!metadataKeys.has(key))return null;
  const {source,fields,make}=model;
  if((fields[key]?.value??(key==='date'?undefined:''))===value)return null;
  if(key==='author'&&value&&createdBlank&&make===null&&model.empty){
    // Standard article requires a title even for a genuinely author-only
    // document. Both declarations and the body command share one transaction.
    const edited=writeDocumentMetadata(source,key,value);
    if(!edited)return null;
    const at=documentOpening(edited.preamble);
    if(at<0)return null;
    const parts=parseDocument(source);
    const eol=eolAt(source,documentOpening(parts.start));
    const declarations=(fields.title?'':'\\title{}'+eol)+(fields.date?'':'\\date{}'+eol);
    const preamble=edited.preamble.slice(0,at)+declarations+edited.preamble.slice(at);
    const insert=preamble.slice(edited.change.from)+'\\maketitle'+eolAt(source,parts.start.length).repeat(2);
    const change={from:edited.change.from,to:parts.start.length,insert};
    return {draft:source.slice(0,change.from)+insert+source.slice(change.to),change,preamble,addMaketitle:true};
  }
  return writeDocumentMetadata(source,key,value);
}
