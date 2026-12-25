import {readGroup} from '../../../latex/table-spans.mjs';
import {fontFamilies,footnoteAt,highlightAt,ignoredInlineLayoutAt,lipsumAt,textCommandAt,textCommands} from '../../../latex/inline.mjs';
import {referenceAt} from '../../../latex/reference-commands.mjs';
import {dateTimeCommandAt} from '../../../latex/date-time.mjs';

const plainTokens=/^(?:\\(?:[%&_#${}]|[A-Za-z]+\{\})|[^\\{}$%&#_^])+/u;
const sourceTokens=/^(?:\\[%&_#${}]|[^\\{}$%&#_^\r\n])+/u;
const namedLiteral=/^\\([A-Za-z]+)\{\}/;
const textMarks={textbf:'bold',textit:'italic',emph:'italic',textsl:'italic',texttt:'code',
  underline:'underline',uline:'underline',uuline:'underline',uwave:'underline',sout:'strike',
  textsuperscript:'superscript',textsubscript:'subscript',textsc:'smallcaps',fbox:'boxed',
  textcircled:'circled',textsf:'textStyle',textrm:'textStyle'};
const htmlColor=/^\\(textcolor|colorbox)\[HTML\]\{[0-9a-f]{6}\}(?=\{)/i;
const familyCommands=new Set(Object.values(fontFamilies));

export function decodeProse(raw) {
  if(!/[\\~]/.test(raw))return {text:raw};
  const offsets=[0];
  let text='';
  for(let index=0;index<raw.length;index++){
    if(raw[index]==='\\'){
      const command=namedLiteral.exec(raw.slice(index));
      if(command){
        const value=Object.hasOwn(textCommands,command[1])&&textCommands[command[1]];
        if(!value||value.length!==1)return null;
        index+=command[0].length-1;
        text+=value;
        offsets.push(index+1);
        continue;
      }
      index++;
      text+=raw[index];
    }else text+=raw[index]==='~'?'\u00A0':raw[index];
    offsets.push(index+1);
  }
  return {text,offsets};
}

export function markedRuns(text,offset=0,marks=[],inline,styles=[],groups,sourceOnly) {
  const runs=[];
  let cursor=0;
  while(cursor<text.length){
    const start=offset+cursor;
    // Writeback alone can skip invisible ranges. Keep native geometry on
    // its existing stricter path: a source position is not a glyph location.
    if(sourceOnly){
      const rest=text.slice(cursor);
      const hidden=/^%[^\r\n]*(?:\r\n?|\n|$)/.exec(rest)?.[0]??ignoredInlineLayoutAt(rest);
      if(hidden){sourceOnly.push({from:start,to:start+hidden.length});cursor+=hidden.length;continue;}
      const literal=textCommandAt(rest);
      if(literal){
        const width=textCommands[literal[1]].length;
        runs.push({kind:'literal',from16:start,to16:start+literal[0].length,width});
        cursor+=literal[0].length;
        continue;
      }
      const wrap=/^(?:\r\n?|\n)[ \t]*/.exec(rest)?.[0];
      if(wrap){
        runs.push({kind:'text',from16:start,to16:start+wrap.length,text:' ',offsets:[0,wrap.length],marks});
        cursor+=wrap.length;
        continue;
      }
    }
    const math=inline?.get(start);
    if(math&&math.end<=offset+text.length){
      runs.push({kind:'math',from16:start,to16:math.end,latex:math.latex,insideMark:marks.length>0});
      cursor=math.end-offset;
      continue;
    }
    const reference=!marks.length&&text[cursor]==='\\'&&referenceAt(text,cursor);
    if(reference&&['ref','cite','label'].includes(reference.kind)){
      runs.push({kind:'reference',type:reference.kind,key:reference.key,source:reference.sourceCommand,from16:start,to16:offset+reference.end});
      cursor=reference.end;
      continue;
    }
    const footnote=!marks.length&&text[cursor]==='\\'&&footnoteAt(text.slice(cursor));
    if(footnote){
      runs.push({kind:'atom',type:'footnote',source:footnote.source,from16:start,to16:start+footnote.end});
      cursor+=footnote.end;
      continue;
    }
    const generated=!marks.length&&text[cursor]==='\\'&&lipsumAt(text.slice(cursor));
    if(generated){
      const source=generated[0];
      runs.push({kind:'atom',type:'lipsum',source,from16:start,to16:start+source.length});
      cursor+=source.length;
      continue;
    }
    const dateTime=!marks.length&&text[cursor]==='\\'&&dateTimeCommandAt(text.slice(cursor));
    if(dateTime){
      runs.push({kind:'atom',type:'dateCommand',source:dateTime.raw,from16:start,to16:start+dateTime.end});
      cursor+=dateTime.end;
      continue;
    }
    const lineBreak=!marks.length&&/^(?:\\\\(?:\[[^\]\r\n]*\])?|\\(?:newline|linebreak)(?![A-Za-z]))[ \t]*(?:\r?\n)?/.exec(text.slice(cursor));
    if(lineBreak){
      runs.push({kind:'break',from16:start,to16:start+lineBreak[0].length});
      cursor+=lineBreak[0].length;
      continue;
    }
    const raw=(sourceOnly?sourceTokens:plainTokens).exec(text.slice(cursor))?.[0];
    if(raw){
      const decoded=decodeProse(raw);
      if(!decoded)return null;
      runs.push({kind:'text',from16:start,to16:start+raw.length,...decoded,marks});
      cursor+=raw.length;
      continue;
    }
    const rest=text.slice(cursor);
    const highlight=highlightAt(rest);
    if(highlight){
      if(styles.length+marks.length>=8)return null;
      const mark='textStyle',style=highlight.command==='soul-bare'?'highlight-bare':'highlight';
      const nextMarks=marks.includes(mark)?marks:[...marks,mark];
      groups?.push({from:offset+highlight.bodyStart,to:offset+highlight.bodyEnd,
        open:rest.slice(0,highlight.bodyStart),close:highlight.close});
      const nested=markedRuns(rest.slice(highlight.bodyStart,highlight.bodyEnd),
        offset+highlight.bodyStart,nextMarks,inline,[...styles,style],groups,sourceOnly);
      if(!nested)return null;
      runs.push(...nested);
      cursor+=highlight.end;
      continue;
    }
    const color=htmlColor.exec(rest);
    const size=/^\{\\fontsize\{\d{1,3}(?:\.\d+)?\}\{\d{1,3}(?:\.\d+)?\}\\selectfont /.exec(rest);
    const declaration=/^\{(\\[A-Za-z]+) /.exec(rest);
    const groupedStyle=size?'size':
      familyCommands.has(declaration?.[1])?'family':null;
    const command=/^\\([a-z]+)(?=\{)/.exec(rest)??/^\\(textbf|textit|textsl|emph|underline|sout)[ \t]+(?=\{)/.exec(rest);
    const mark=color||groupedStyle?'textStyle':command&&Object.hasOwn(textMarks,command[1])&&textMarks[command[1]];
    const style=color?.[1].toLowerCase()??groupedStyle??(mark==='textStyle'?'family':null);
    if(!mark||styles.length+marks.length>=8||(!style&&marks.includes(mark)))return null;
    const argument=groupedStyle?cursor:cursor+(color??command)[0].length;
    const valueFrom=groupedStyle?cursor+(size??declaration)[0].length:argument+1;
    const group=readGroup(text,argument);
    if(!group||valueFrom>group.end-1)return null;
    // Source writeback may need to close/reopen the exact lexical scopes
    // on a paragraph split. Hit testing only needs the leaves.
    groups?.push({from:offset+valueFrom,to:offset+group.end-1,open:text.slice(cursor,valueFrom)});
    const nested=markedRuns(text.slice(valueFrom,group.end-1),offset+valueFrom,
      marks.includes(mark)?marks:[...marks,mark],inline,style?[...styles,style]:styles,groups,sourceOnly);
    if(!nested)return null;
    runs.push(...nested);
    cursor=group.end;
  }
  return runs;
}
