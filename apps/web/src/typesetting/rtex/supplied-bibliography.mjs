import {sourceStructure} from '../../../latex/source-structure.mjs';
import {nativeSnapshotLimits} from './project-snapshot.mjs';

const decoder=new TextDecoder();
const texDecoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const encoder=new TextEncoder();

// rtex 0.0.8 discards .bbl inputs, then runs BibTeX even on published
// manuscripts which ship the finished bibliography in place of the database.
// Only the compiler view gets a private TeX input. The authoring snapshot,
// saved bytes and the offsets used by semantic editing stay authoritative.
export function suppliedBibliography(snapshot) {
  const files=snapshot.files??[];
  const path=snapshot.bibliographyPath??snapshot.mainFile?.replace(/\.tex$/i,'.bbl');
  const supplied=files.find(file=>file.path===path);
  if(!supplied||files.some(file=>/\.bib$/i.test(file.path)))return null;
  const mainStaged=files.some(file=>file.path===snapshot.mainFile);
  if(files.length+(mainStaged?1:2)>nativeSnapshotLimits.maxFiles)return null;
  const size=files.reduce((sum,file)=>sum+file.bytes.length,mainStaged?0:encoder.encode(snapshot.source).length);
  if(size+supplied.bytes.length>nativeSnapshotLimits.maxTotalBytes)return null;
  const first=decoder.decode(Uint8Array.from(supplied.bytes.slice(0,8192)));
  if(!/^[ \t]*\\begin\{thebibliography\}/m.test(first))return null;

  const names=new Set([...files.map(file=>file.path),snapshot.mainFile].flatMap(name=>name.toLowerCase().split('/')));
  let index=0,alias;
  do {alias='lb'+(index++).toString(36)+'.ltx';} while(names.has(alias));

  function compileText(source) {
    if(!source.includes('\\bibliography'))return source;
    if(/\\(?:def|gdef|edef|xdef)\s*\\bibliography\b|\\(?:re)?newcommand\*?\s*\{?\s*\\bibliography\b/.test(source))return source;
    const argument=/[ \t]*\{[A-Za-z0-9_./,+ \t-]+\}/y;
    let copied=0,result='';
    // Empty math cells and text-mode columns inside cases* are legal TeX.
    // Locating a file command does not require pairing those math shifts.
    for(const token of sourceStructure(source,{groupMath:false})){
      if(token.kind!=='command'||token.value!=='\\bibliography')continue;
      argument.lastIndex=token.end;
      if(!argument.test(source))continue;
      const padding=argument.lastIndex-token.index-('\\input{'+alias+'}').length;
      if(padding<0)continue;
      // Preserve both UTF-8 byte and UTF-16 offsets on the same physical
      // line. TeX ignores blanks between a control word and its argument.
      result+=source.slice(copied,token.index)+'\\input'+' '.repeat(padding)+'{'+alias+'}';
      copied=argument.lastIndex;
    }
    return copied?result+source.slice(copied):source;
  }

  function compileFile(file){
    if(!/\.tex$/i.test(file.path))return file;
    let source=snapshot.source;
    if(file.path!==snapshot.mainFile){
      try {source=texDecoder.decode(Uint8Array.from(file.bytes));}
      catch{return file;}
    }
    const compiled=compileText(source);
    return source===compiled?file:{...file,bytes:Array.from(encoder.encode(compiled))};
  }
  return {compileText,files:[...files.map(compileFile),{path:alias,bytes:supplied.bytes}]};
}
