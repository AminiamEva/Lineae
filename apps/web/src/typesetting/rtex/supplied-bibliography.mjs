import {sourceStructure,skipTrivia,groupEnd} from '../../../latex/source-structure.mjs';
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
  // A licence banner can precede the records. The snapshot bounds the file size.
  const bibliography=decoder.decode(Uint8Array.from(supplied.bytes));
  let hasRecords=false;
  for(const token of sourceStructure(bibliography,{groupMath:false})){
    if(token.value==='\\endinput')break;
    if(token.kind==='begin'&&token.value==='\\begin{thebibliography}'){hasRecords=true;break;}
  }
  if(!hasRecords)return null;

  const names=new Set([...files.map(file=>file.path),snapshot.mainFile].flatMap(name=>name.toLowerCase().split('/')));
  let index=0,alias;
  do {alias='lb'+(index++).toString(36)+'.ltx';} while(names.has(alias));

  function compileText(source) {
    if(!source.includes('\\bibliography'))return source;
    const argument=/\{[A-Za-z0-9_./,+ \t-]+\}/y;
    const target=/\\bibliography(?![A-Za-z@])/y;
    let quoted=-1,definition=false,skip=0;
    let copied=0,result='';
    // Empty math cells and text-mode columns inside cases* are legal TeX.
    // Locating a file command does not require pairing those math shifts.
    for(const token of sourceStructure(source,{groupMath:false})){
      if(token.index<skip||token.index===quoted)continue;
      if(definition){
        if(token.kind==='group'&&token.value==='{'){
          skip=groupEnd(source,token.index);
          if(skip<0)return source;
          definition=false;
        }
        continue;
      }
      if(token.value==='\\endinput'||token.value==='\\end{document}')break;
      if(token.value==='\\string'){quoted=skipTrivia(source,token.end);continue;}
      if(token.kind==='definition'||/^\\(?:[gex]?def|let)$/.test(token.value)){
        let start=token.index+token.value.length;
        if(source[start]==='*')start++;
        start=skipTrivia(source,start);
        target.lastIndex=source[start]==='{'?skipTrivia(source,start+1):start;
        if(target.test(source))return source;
        definition=/^\\[gex]?def$/.test(token.value);
      }
      if(token.kind!=='command'||token.value!=='\\bibliography')continue;
      const start=skipTrivia(source,token.end);
      argument.lastIndex=start;
      if(!argument.test(source))continue;
      // Do not move following text, even when the argument is on a new
      // line. Keep intervening comments and line endings byte for byte.
      const gap=source.slice(token.end,start);
      const input='\\input',file='{'+alias+'}';
      const split=/[%\r\n]/.test(gap);
      const padding=argument.lastIndex-(split?start:token.index+input.length)-file.length;
      if(padding<0)continue;
      const command=split?input.padEnd(token.value.length)+gap:input;
      result+=source.slice(copied,token.index)+command+' '.repeat(padding)+file;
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
