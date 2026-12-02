import {sourceStructure} from './source-structure.mjs';

function skipTrivia(source,index) {
  const trivia=/(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  trivia.lastIndex=index;trivia.exec(source);return trivia.lastIndex;
}

// Optional arguments allow brackets protected by braces; escapes and comments
// cannot close either kind of argument. Values are slices of the original text.
function argument(source,start,open='{',close='}') {
  if(source[start]!==open)return null;
  let depth=1,braces=0;
  for(let index=start+1;index<source.length;index++) {
    const char=source[index];
    if(char==='\\'){index++;continue;}
    if(char==='%') {
      while(index<source.length && source[index]!=='\r' && source[index]!=='\n')index++;
      continue;
    }
    if(open==='[') {
      if(char==='{'){braces++;continue;}
      if(char==='}'){if(!braces)return null;braces--;continue;}
      if(braces)continue;
    }
    if(char===open)depth++;
    else if(char===close && --depth===0)return {value:source.slice(start+1,index),end:index+1};
  }
  return null;
}

// A lossless description of the outer float, not a conversion of its contents.
// Complex floats remain Raw nodes; this descriptor is also used by their view.
export function parseTableFloat(source) {
  const opening=/^\s*\\begin\{(table\*?)\}/.exec(source);
  if(!opening)return null;
  const tokens=Array.from(sourceStructure(source));
  if(tokens.some(token=>token.kind==='invalid'))return null;
  let depth=0,closing;
  for(const token of tokens) {
    if(token.kind==='begin' && /^\\begin\{table\*?\}$/.test(token.value))depth++;
    if(token.kind==='end' && /^\\end\{table\*?\}$/.test(token.value) && --depth===0) {
      closing=token;break;
    }
  }
  if(!closing || source.slice(closing.end).trim())return null;
  let bodyStart=opening[0].length,placement=null,placementFrom=null,placementTo=null;
  const optionStart=skipTrivia(source,bodyStart);
  if(source[optionStart]==='[') {
    const option=argument(source,optionStart,'[',']');
    if(!option || option.end>closing.index)return null;
    placement=option.value;placementFrom=optionStart;placementTo=option.end;bodyStart=option.end;
  }
  const body=source.slice(bodyStart,closing.index);
  const result={source,environment:opening[1],open:source.slice(0,bodyStart),body,
    close:source.slice(closing.index),placement,caption:null,shortCaption:null,
    captionStarred:false,label:null,centered:false,fontSize:null,
    placementFrom,placementTo,commands:[],other:0};
  let cursor=0,inTabular=false;
  for(const token of sourceStructure(body)) {
    if(!token.topLevel)continue;
    if(/^\\begin\{(?:tabular|tabularx|tblr)\}$/.test(token.value)){inTabular=true;continue;}
    if(/^\\end\{(?:tabular|tabularx|tblr)\}$/.test(token.value)){inTabular=false;continue;}
    if(inTabular)continue;
    if(token.index<cursor)continue;
    // Only the wrapper commands above are understood; any other top-level
    // structure (stray groups, math, definitions, foreign environments)
    // keeps the float opaque so its bytes can never be normalized.
    if(token.value==='\\centering'&&token.kind==='command'){
      result.centered=true;
      const tail=/[\r\n][ \t]*/.exec(body.slice(token.end))?.[0]??'';
      result.commands.push({command:'centering',from:token.index,to:token.end+tail.length});
      continue;
    }
    // A size declaration before the tabular applies to the table only; the
    // caption keeps its own font (the caption package resets it).
    if(/^\\(?:small|footnotesize|scriptsize)$/.test(token.value)&&token.kind==='command'){
      if(result.fontSize)return null;
      result.fontSize=token.value.slice(1);
      const tail=/[\r\n][ \t]*/.exec(body.slice(token.end))?.[0]??'';
      result.commands.push({command:'size',from:token.index,to:token.end+tail.length});
      continue;
    }
    // The pt spelling sizeCommand writes must read back as the same size, or a
    // saved 10pt table would reopen as Raw.
    if(token.value==='\\fontsize'&&token.kind==='command'){
      if(result.fontSize)return null;
      const first=argument(body,skipTrivia(body,token.end));
      const second=first&&argument(body,skipTrivia(body,first.end));
      const selectfont=second?skipTrivia(body,second.end):-1;
      if(second&&/^\d+(?:\.\d+)?pt$/.test(first.value.trim())&&body.startsWith('\\selectfont',selectfont)) {
        result.fontSize=first.value.trim();
        const end=selectfont+'\\selectfont'.length;
        const tail=/[\r\n][ \t]*/.exec(body.slice(end))?.[0]??'';
        result.commands.push({command:'size',from:token.index,to:end+tail.length});
        cursor=end;
        continue;
      }
      result.other++;
      continue;
    }
    if(token.value==='\\renewcommand'||token.value==='\\setlength') {
      // \renewcommand and \setlength tokenize as 'definition' spanning their
      // arguments; plain commands (no braces) still come through as 'command'.
      const nameEnd=token.kind==='definition'?token.index+token.value.length:token.end;
      const first=argument(body,skipTrivia(body,nameEnd));
      const second=first&&argument(body,skipTrivia(body,first.end));
      if(second && first.value.trim()==='\\arraystretch') {
        const tail=/[\r\n][ \t]*/.exec(body.slice(second.end))?.[0];
        result.commands.push({command:'arraystretch',from:token.index,to:second.end+(tail?.length??0)});
        cursor=second.end;
        continue;
      }
      result.other++;
      continue;
    }
    if(token.kind!=='command') {
      if(token.kind==='group'&&token.value==='{') {
        // A group wrapping the tabular (the canonical serializeTableStyle
        // form) is transparent when it holds nothing but the tabular and an
        // arraystretch command; anything else keeps the float opaque.
        const group=argument(body,token.index,'{','}');
        if(group) {
          const inner=body.slice(token.index+1,group.end-1);
          const leftover=inner
            .replace(/\\begin\{(?:tabular|tabularx|tblr)\}[\s\S]*\\end\{(?:tabular|tabularx|tblr)\}/,'')
            .replace(/\\renewcommand\s*\{\\arraystretch\}\s*\{[^{}]*\}|\\setlength\s*\{\\arraystretch\}\s*\{[^{}]*\}/g,'')
            .replace(/[{}]/g,'').trim();
          if(!leftover) {
            // An arraystretch command inside the group is the canonical
            // serializeTableStyle spelling; record it so attr edits patch
            // it in place instead of inserting a duplicate.
            const stretchMatch=/\\(?:renewcommand|setlength)\s*\{\\arraystretch\}\s*\{[^{}]*\}/.exec(inner);
            if(stretchMatch) {
              const tail=/[\r\n][ \t]*/.exec(inner.slice(stretchMatch.index+stretchMatch[0].length))?.[0]??'';
              result.commands.push({command:'arraystretch',
                from:token.index+1+stretchMatch.index,
                to:token.index+1+stretchMatch.index+stretchMatch[0].length+tail.length});
            }
            cursor=group.end;continue;
          }
        }
      }
      if(token.kind!=='blank')result.other++;
      continue;
    }
    if(token.value!=='\\caption' && token.value!=='\\label'){result.other++;continue;}
    const caption=token.value==='\\caption';
    const starred=caption && body[token.end]==='*';
    let start=skipTrivia(body,token.end+(starred?1:0)),short=null;
    if(caption && body[start]==='[') {
      const option=argument(body,start,'[',']');
      if(!option)return null;
      short=option.value;start=skipTrivia(body,option.end);
    }
    const value=argument(body,start);
    if(!value)return null;
    const tail=/[\r\n][ \t]*/.exec(body.slice(value.end))?.[0]??'';
    result.commands.push({command:caption?'caption':'label',from:token.index,to:value.end+tail.length});
    cursor=value.end;
    if(caption && result.caption===null) {
      result.caption=value.value;result.shortCaption=short;result.captionStarred=starred;
    } else if(!caption && result.label===null)result.label=value.value;
  }
  return result;
}

// The named sizes the table view can render, plus the UI's explicit pt forms.
export function sizeCommand(value) {
  if (value == null || value === '') return null;
  if (/^(?:small|footnotesize|scriptsize)$/.test(value)) return '\\' + value;
  if (/^\d+(?:\.\d+)?pt$/.test(value)) return '\\fontsize{' + value + '}{' + (Number.parseFloat(value) * 1.2).toFixed(1) + 'pt}\\selectfont';
  return null;
}

function captionCommand(attrs) {
  const caption = attrs.caption ?? null;
  const short = attrs.shortCaption || null;
  if (caption === null && !short) return null;
  return '\\caption' + (attrs.captionStarred ? '*' : '') + (short ? '[' + short + ']' : '') +
    '{' + (caption ?? '') + '}';
}

// Rebuild the float from the wrapper bytes recorded at import, replacing only
// the command spans driven by attrs; the caller supplies the canonical
// tabular serialization. Wrapper bytes never normalize.
export function serializeSourceFloat(attrs, tabular) {
  const saved = attrs.floatSource;
  if (!saved) return null;
  const edits = [];
  const caption = captionCommand(attrs);
  const has = command => saved.commands.some(entry => entry.command === command);
  for (const command of saved.commands) {
    const raw = saved.body.slice(command.from, command.to);
    const tail = /[\r\n][ \t]*$/.exec(raw)?.[0] ?? '';
    let text = null;
    if (command.command === 'caption') text = caption === null ? '' : caption + tail;
    else if (command.command === 'label') text = attrs.label ? '\\label{' + attrs.label + '}' + tail : '';
    else if (command.command === 'centering') text = attrs.centered ? '\\centering' + tail : '';
    else if (command.command === 'arraystretch')
      text = attrs.arrayStretch == null || Number(attrs.arrayStretch) === 1
        ? '' : '\\renewcommand{\\arraystretch}{' + attrs.arrayStretch + '}' + tail;
    else if (command.command === 'size') {
      const size = sizeCommand(attrs.fontSize);
      text = size === null ? null : (attrs.fontSize ? size + tail : '');
    }
    if (text !== null && text !== raw) edits.push({from: command.from, to: command.to, text});
  }
  const additions = [];
  const size = sizeCommand(attrs.fontSize);
  if (size !== null && attrs.fontSize && !has('size')) additions.push(size + '\n');
  if (attrs.arrayStretch != null && Number(attrs.arrayStretch) !== 1 && !has('arraystretch'))
    additions.push('\\renewcommand{\\arraystretch}{' + attrs.arrayStretch + '}\n');
  if (attrs.centered && !has('centering')) additions.push('\\centering\n');
  if (caption !== null && !has('caption')) additions.push(caption + '\n');
  if (attrs.label && !has('label')) additions.push('\\label{' + attrs.label + '}\n');
  let open = saved.open;
  if (saved.placementFrom != null) {
    open = attrs.placement == null
      ? open.slice(0, saved.placementFrom) + open.slice(saved.placementTo)
      : open.slice(0, saved.placementFrom) + '[' + attrs.placement + ']' + open.slice(saved.placementTo);
  } else if (attrs.placement != null) {
    open = open.replace(/^(\\begin\{table\*?\})/, '$1[' + attrs.placement + ']');
  }
  let body = saved.body;
  let prefixEnd = saved.prefix.length;
  for (const edit of edits.reverse()) {
    body = body.slice(0, edit.from) + edit.text + body.slice(edit.to);
    if (edit.to <= prefixEnd) prefixEnd += edit.text.length - (edit.to - edit.from);
  }
  const insertion = additions.join('');
  if (insertion) {
    body = body.slice(0, prefixEnd) + insertion + body.slice(prefixEnd);
    prefixEnd += insertion.length;
  }
  body = body.slice(0, prefixEnd) + tabular + body.slice(prefixEnd + saved.tabularLength);
  return open + body + saved.close;
}
