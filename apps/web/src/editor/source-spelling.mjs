import {displayEnvironment,subequationsParts} from '../../latex/math-environments.mjs';
import {serialize} from './latex-codec.js';
import {mathSpan,withoutPlaceholders} from '../../latex/math-delimiters.mjs';
import {groupEnd} from '../../latex/source-structure.mjs';
import {ignoredInlineLayoutAt,footnoteAt,textCommandAt,cjkLineStart,inlineCommentEnd} from '../../latex/inline.mjs';

// Map only source tokens whose rendered spelling can be checked against the
// entire old paragraph. Offsets inside a rewritten TeX token have no owner.
// A comment has two source boundaries at the same visible text position.
export function proseSpelling(raw,target,children=[]) {
  if(!target)return null;
  const map=[0],comments=[],wrappers=[],protectedRanges=[];
  const atoms=children.filter(n=>n.type!=='text').map(serialize);
  if(atoms.some(a=>!a))return null;
  let normalized='', nextAtom=0,match,leading;
  const tokens=/\\(?:noindent|indent)(?![A-Za-z])(?:\{\}[ \t]*|[ \t]*(?:(?:\r\n?|\n)[ \t]*)?)|\\[A-Za-z]+|\\[\s\S]|%[^\r\n]*(?:\r\n?|\n|$)|(?:\r\n?|\n)[ \t]*|[^\\%{}$\r\n\u00a0§¶•…–—‘’“”®™©]+|[\s\S]/gu;
  while((match=tokens.exec(raw))){
    const {index}=match;
    let token=match[0],end=tokens.lastIndex;
    const textCommand=token[0]==='\\'&&textCommandAt(raw.slice(index));
    let value=token;
    // Preserve formulas, references and other unchanged inline nodes verbatim.
    // Their contents can use the same commands as prose with different meaning.
    const atom=atoms[nextAtom];
    // A scripted atom such as x_{i} can start inside a plain text token.
    // Stop at its base, then let the normal exact-source check own the atom.
    if(atom && /^[A-Za-z0-9]/.test(atom) && !/^[\\%]/.test(token)){
      const script=atom.search(/[_^]/);
      const offset=script>0 ? token.indexOf(atom.slice(0,script+1)) : -1;
      if(offset>0 && raw.startsWith(atom,index+offset)){
        token=value=token.slice(0,offset);
        end=tokens.lastIndex=index+offset;
      }
    }
    let physicalAtom=atom;
    if(atom==='\\\\\n' && /^(?:\\\\|\\newline|\\linebreak)$/.test(token)){
      physicalAtom=/^(?:\\\\(?:\[[^\]]*\])?|\\(?:newline|linebreak)(?![A-Za-z]))[ \t]*(?:\r\n?|\n)?/.exec(raw.slice(index))?.[0];
    }else if(/^\\(?:table)?footnote$/.test(token)){
      const note=footnoteAt(raw.slice(index));
      if(note && note.source.replace(/^(\\[A-Za-z]+)[ \t]*/,'$1')===atom)physicalAtom=note.source;
    }
    if(physicalAtom && raw.startsWith(physicalAtom,index)){
      token=physicalAtom;
      value=atom;
      end=tokens.lastIndex=index+token.length;
      protectedRanges.push({from:index,to:end,atom:true});
      nextAtom++;
    }else if(token[0]==='%' || /^[\r\n]/.test(token)){
      if(token[0]!=='%'){
        const start=cjkLineStart(raw,index,end);
        // Ignore only leading source trivia absent from the projection.
        // A line ending after e.g. \smallskip may itself be visible glue.
        if(start!==-1)leading??=normalized.search(/\S/)-target.search(/\S/);
        if(start===-1||target[normalized.length-leading-(index-start)]===' '){
          normalized+=' ';
          map[normalized.length]=end;
          continue;
        }
        normalized=normalized.slice(0,normalized.length-(index-start));
        map.length=normalized.length+1;
      }
      if(token[0]==='%')end=tokens.lastIndex=inlineCommentEnd(raw,index,end);
      const last=comments.at(-1);
      if(last?.offset===normalized.length)last.to=end;
      else comments.push({offset:normalized.length,from:map[normalized.length],to:end});
      map[normalized.length]=end;
      continue;
    }else if(/^\\(?:noindent|indent)(?![A-Za-z])/.test(token) &&
             !normalized.trim() && target.startsWith(token.match(/^\\[A-Za-z]+/)[0]+' ')){
      value=token.match(/^\\[A-Za-z]+/)[0]+' ';
    }else if(textCommand){
      // The importer records a textCommand mark and the codec adds {} even
      // when the author used delimiter space or punctuation. Own that
      // delimiter with the command, never with the next editable word.
      value=token+'{}';
      token=textCommand[0];
      end=tokens.lastIndex=index+token.length;
    }else if(token[0]==='\\' && ignoredInlineLayoutAt(token)){
      const ignored=ignoredInlineLayoutAt(raw.slice(index));
      if(!ignored)return null;
      end=tokens.lastIndex=index+ignored.length;
      protectedRanges.push({from:index,to:end});
      map[normalized.length]=end;
      continue;
    }else if(/^\\(?:textbf|textit|emph|textsl|sout|underline)$/.test(token)&&/^[ \t]*\{/.test(raw.slice(end))){
      value=/^\\(?:emph|textsl)$/.test(token)?'\\textit':token;
      token+=/^[ \t]*/.exec(raw.slice(end))[0];
      end=tokens.lastIndex=index+token.length;
      const close=groupEnd(raw,end);
      if(close<0)return null;
      wrappers.push({from:end+1,to:close-1,canonical:value,command:token});
    }else if(/^[\u00a0§¶•…–—‘’“”®™©]$/u.test(token))value=serialize({type:'text',text:token});
    const position=normalized.length;
    normalized+=value;
    for(let i=1;i<value.length;i++)map[position+i]=value===token?index+i:null;
    map[normalized.length]=end;
  }
  if(nextAtom!==atoms.length)return null;
  const start=normalized.indexOf(target);
  if(start<0 || normalized.slice(0,start).trim() || normalized.slice(start+target.length).trim())return null;
  return {prose:true,canonicalBody:target,map,start,comments,wrappers,protectedRanges};
}

// MathLive normalizes a field's outer whitespace on the first edit. Retain
// that spelling separately from the editable formula, just as for paragraphs.
export function mathSpelling(raw,nodes){
  if(nodes.length!==1||nodes[0].type!=='mathBlock')return null;
  const node=nodes[0],source=raw.trim(),open=node.attrs.delimiter??'\\[';
  const latex=withoutPlaceholders(node.attrs.latex);
  // A source-backed alignment owns its complete environment. Patch only
  // those bytes, including alignat's row separators, comments and arguments.
  if (!node.attrs.delimiter && (displayEnvironment(source)||subequationsParts(source)) && source === latex.trim()) {
    return {math:true,latex:source,start:raw.length-raw.trimStart().length};
  }
  if(open==='equation'||open==='equation*'){
    const {labelBefore}=node.attrs;
    const labelSource=node.attrs.labelSource??'';
    const prefix='\\begin{'+open+'}'+(labelBefore?labelSource:'');
    const suffix=(labelBefore?'':labelSource)+'\\end{'+open+'}';
    if(source===prefix+latex+suffix)
      return {math:true,latex,start:raw.length-raw.trimStart().length+prefix.length};
  }
  if(!['\\[','$$'].includes(open)||!source.startsWith(open))return null;
  const span=mathSpan(source,0,open);
  if(!span||span.end!==source.length||span.latex.trim()!==latex.trim())return null;
  return {math:true,latex:span.latex,start:raw.length-raw.trimStart().length+open.length};
}
// TeX paragraph commands can end at a non-ASCII character or an empty group.
// Keep the user's exact prefix when editing text; do not relax unknown macros.
export function paragraphSpelling(raw,canonical,nodes){
  if(nodes.length!==1||nodes[0].type!=='paragraph')return null;
  const source=raw.trim();
  const match=source.match(/^\\(indent|noindent)(?![a-zA-Z])(?:\{\}[ \t]*|[ \t]*(?:(?:\r\n?|\n)[ \t]*)?)/);
  if(match) {
    const prefix='\\'+match[1]+' ';
    return canonical===prefix+source.slice(match[0].length)
      ? {canonical:prefix,original:match[0]} : null;
  }
  // Normalize only known literal Unicode spellings; retain an exact source map.
  const target=serialize(nodes[0]).slice(0,-2),map=[0];let normalized='';
  for(let offset=0;offset<raw.length;){const char=String.fromCodePoint(raw.codePointAt(offset));const value=/[\u00a0§¶•…–—‘’“”®™©]/u.test(char)?serialize({type:'text',text:char}):char;const start=normalized.length;normalized+=value;for(let n=1;n<value.length;n++)map[start+n]=null;offset+=char.length;map[normalized.length]=offset;}
  const at=normalized.indexOf(target);
  if(target&&at>=0&&normalized!==raw&&!normalized.slice(0,at).trim()&&!normalized.slice(at+target.length).trim())return {unicode:true,canonicalBody:target,map,start:at};
  // Paragraph spacing/shading/border/alignment are emitted as nested groups.
  // Allow text edits inside the wrapper while keeping the importer's canonical
  // projection; the wrapper prefix is retained up to the first changed byte.
  if(!/^\{(?:\\(?:fbox|colorbox|vspace\*?|linespread|raggedright|raggedleft|centering|justifying)\b)/.test(source))return null;
  let index=0;
  const limit=Math.min(source.length,canonical.length);
  while(index<limit&&source[index]===canonical[index])index++;
  if(!index)return null;
  return {canonical:canonical.slice(0,index),original:source.slice(0,index)};
}
