import {sourceStructure,staticCommands} from '../../../latex/source-structure.mjs';

// Only adapt the Lua compiler's copy. Equal-length ASCII replacements keep
// both TeX byte offsets and editor positions valid in the original document.
export function luaCtexCompiler(snapshot) {
  const {source,files=[]}=snapshot;
  if(!source.includes('ctex')||!source.includes('xeCJK')&&!source.includes('breqn'))return null;
  const local=new Set(files.map(file=>file.path.toLowerCase()));
  function declarations(text){
    const edits=[];
    let ctex=false;
    let preamble=text;
    for(const token of sourceStructure(text,{groupMath:false})){
      if(token.kind==='begin'&&token.topLevel&&token.value==='\\begin{document}'){
        preamble=text.slice(0,token.index);
        break;
      }
    }
    for(const token of staticCommands(preamble)){
      if(token.value==='\\documentclass'){
        const cls=/^\s*(?:\[[^\]]*\]\s*)?\{(ctex(?:art|rep|book|beamer))\}/.exec(text.slice(token.end));
        ctex=Boolean(cls&&!local.has(cls[1]+'.cls'));
      }
      if(!ctex||!['\\usepackage','\\RequirePackage'].includes(token.value))continue;
      const match=/^[ \t]*\{(xeCJK|breqn)\}/.exec(text.slice(token.end));
      if(!match||local.has(match[1].toLowerCase()+'.sty'))continue;
      const end=token.end+match[0].length;
      edits.push({start:token.index,end,name:match[1]});
    }
    return edits;
  }
  const entries=declarations(source);
  if(!entries.length)return null;
  const bridge=entries.some(e=>e.name==='breqn');
  let n=0,alias;
  do {alias='lb'+(n++).toString(36).padStart(3,'0');} while(local.has(alias+'.sty'));
  function compileText(text){
    let result=text;
    for(const {start,end,name} of (text===source?entries:declarations(text)).slice().reverse()){
      const original=text.slice(start,end);
      const replacement=name==='xeCJK'?' '.repeat(original.length):original.replace('{breqn}','{'+alias+'}');
      result=result.slice(0,start)+replacement+result.slice(end);
    }
    return result;
  }
  const encoder=new TextEncoder();
  const staged=files.map(file=>file.path===snapshot.mainFile?
    {...file,bytes:Array.from(encoder.encode(compileText(source)))}:file);
  if(bridge){
    // ctex suppresses ltj-latex.sty, including its breqn compatibility hook.
    // Give breqn the primitives only during package loading.
    const shim=String.raw`\ifdefined\ltj@@orig@vadjust
\let\lineae@vadjust\vadjust \let\lineae@insert\insert
\let\vadjust\ltj@@orig@vadjust \let\insert\ltj@@orig@insert
\fi
\RequirePackage{breqn}
\ifdefined\lineae@vadjust
\let\vadjust\lineae@vadjust \let\insert\lineae@insert
\fi
`;
    staged.push({path:alias+'.sty',bytes:Array.from(encoder.encode(shim))});
  }
  return {compileText,files:staged,key:bridge?alias:''};
}

