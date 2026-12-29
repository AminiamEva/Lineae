import {applySourceRanges,minimalChange} from './source-eol.mjs';
import {packagePreview} from '../../latex/package-preview.mjs';
import {inlinePackageConfiguration} from '../../latex/packages.mjs';
import {resolveLanguageOptions} from '../typesetting/paragraph-parameters.mjs';
import {englishHyphenation} from '../typesetting/english-hyphenation.mjs';
import {lineNumberCommandAt,marginNoteCommandAt} from '../../latex/line-notes.mjs';
import {structuredChanges} from './structured-changes.mjs';
import {plainTableCells,tableCellRanges} from './native-text/table-cells.mjs';
import {mathSourceComments} from './math-align.mjs';
import {containerParagraphRanges,plainContainerParagraphs,plainParagraphText} from './native-text/containers.mjs';
import {paragraphSpelling,mathSpelling,proseSpelling} from './source-spelling.mjs';
import {includeEmptyParagraphs,ownsEditedRange,blockWhitespace,splitEditableBoundaries} from './source-boundaries.mjs';
import {bodyTitleFields} from '../../latex/document-metadata.mjs';
import { parseDocument } from '../../latex/document.mjs';
import {parseMulticolumn,isColumnBreakSource,columnHeaderEdits} from '../../latex/multicols.mjs';
import { eolAt } from '../../latex/eol.mjs';
import { importBlocks, serialize } from './latex-codec.js';
import {serializeTblr,serializeSourceTable,environmentEnd} from '../../latex/tblr.mjs';
import {serializeTabbing} from '../../latex/tabbing.mjs';
import {groupEnd,sourceStructure} from '../../latex/source-structure.mjs';
import {inlineContent,restoreDefinitionMathEnvironments,definitionMathWrapperSpans} from '../../latex/blocks.mjs';
import {headingAt} from '../../latex/headings.mjs';
import {cjkJoin,ensureMathAt,textCommands,ignoredInlineLayoutAt,expandStaticMacro} from '../../latex/inline.mjs';
import {inlineMathBody,withoutPlaceholders} from '../../latex/math-delimiters.mjs';
import {parseImageBlock,serializeSourceFigure,tikzDrawingRanges} from '../../latex/images.mjs';
import {serializeTextEnvironment} from '../../latex/text-environments.mjs';
import {serializeAlgorithm2eBlock} from '../../latex/algorithm2e.mjs';
import {serializeCustomList} from '../../latex/custom-lists.mjs';
import {parseTableFloat,sizeCommand,tableCaptionSource,labelSource} from '../../latex/table-floats.mjs';
import {markedRuns} from './native-text/prose-runs.mjs';
import {kernelPictureUnit,pictureLabelChange} from '../../latex/picture.mjs';
import {colorContext,bodyColorContext} from '../../latex/colors.mjs';
import {loadEnvironmentDefinitions,parseEnvironmentDefinitions,staticMacroCommands} from '../../latex/environment-definitions.mjs';
import {commandArguments} from '../../latex/command-signature.mjs';
import {packageCommandLabel} from '../../latex/package-commands.mjs';
import {createAcronymContext} from '../../latex/acronyms.mjs';
import {createGlossaryContext, finalizeGlossaryLists} from '../../latex/glossaries.mjs';

// This is a projection of the authoritative source, not a second document.
// A rich edit may only replace a block whose original spelling round-trips
// exactly. All other bytes (including comments, macros and separators) survive.
const typingGap = node => node.type === 'paragraph' && !node.content?.length && !serialize(node).trim();

// Enter creates an insertion point before a second Enter exits a quote.
// TeX has no corresponding paragraph until it contains something. Keep
// this gap in the editor snapshot, outside the serialized quote body.
function sourceBlock(node){
  if(node.type==='blockquote'&&!node.attrs?.environmentSource&&!node.attrs?.tabbingSource&&
     node.content?.length>1&&typingGap(node.content.at(-1)))
    return serialize({...node,content:node.content.slice(0,-1)});
  return serialize(node);
}

function displayBlockBody(node,eol){
  const raw=serialize(node).slice(0,-2);
  if(node.type!=='mathBlock'||node.attrs?.delimiter&&node.attrs.delimiter!=='\\[')return raw;
  return raw.startsWith('\\[')&&raw.endsWith('\\]')
    ?'\\['+eol+raw.slice(2,-2)+eol+'\\]' : raw;
}

function mixedBlockBody(nodes,eol){
  const meaningful=nodes.filter(node=>!typingGap(node));
  // Imported images can end at the closing brace without a paragraph separator.
  const parts=meaningful.map(node=>node.type==='mathBlock'?displayBlockBody(node,eol):sourceBlock(node).replace(/\n\n$/,''));
  let body='';
  for(let i=0;i<parts.length;i++){
    if(i){
      const previous=meaningful[i-1],current=meaningful[i];
      body+=previous.type==='mathBlock'?eol+eol:current.type==='mathBlock'?eol:eol+eol;
    }
    body+=parts[i];
  }
  return body;
}

function displayGapChange(block,nodes,text){
  if(!block.typingGap)return null;
  const meaningful=nodes.filter(node=>!typingGap(node));
  if(meaningful.length!==1||meaningful[0].type!=='mathBlock')return null;
  const eol=eolAt(text,block.from),prefix=block.emptyPrefix??'',suffix=block.emptySuffix??'';
  let from=block.from;
  const before=text.slice(0,from);
  // At the document trailer the display needs its own line, not another
  // empty paragraph on either side. Reuse the existing line ending.
  if(text.startsWith('\\end{document}',block.to)){
    const insert=(before.endsWith(eol)?'':eol)+displayBlockBody(meaningful[0],eol)+eol;
    return [{from,to:block.to,insert}];
  }
  if(!prefix&&before.endsWith(eol+eol)&&!before.slice(0,-eol.length*2).trimEnd().endsWith('\\par')){
    from-=eol.length;
  }
  return [{from,to:block.to,insert:prefix+displayBlockBody(meaningful[0],eol)+suffix}];
}

// Keep import and edit mapping on identical ranges. Split a paragraph
// only when each line independently produces a complete figure.
export function editorSourceBlocks(blocks,macroCommands){
  return blocks.flatMap(raw=>{
    const text=raw.trim();
    if(/^\\newcommand(?![A-Za-z])/.test(text)){
      const [command]=parseEnvironmentDefinitions(text).commandDeclarations;
      if(command?.from===0&&command.to===text.length&&!macroCommands?.has(command.name)&&
         /^(?:%[^\r\n]*\r?\n)?\s*\\begin\{figure\*?\}[\s\S]*\\end\{figure\*?\}\s*$/.test(command.body)){
        macroCommands=new Map(macroCommands).set(command.name,command);
        return [{raw,macroCommands,figureDefinition:true}];
      }
    }
    if(macroCommands?.size&&text.startsWith('\\')&&/\n\s*\\[A-Za-z]/.test(text)){
      const lines=raw.match(/[^\n]*\n|[^\n]+$/g);
      if(lines.length>1&&lines.every(line=>figurePreview(line,{macroCommands})))
        return lines.map(raw=>({raw,macroCommands}));
    }
    return [{raw,macroCommands}];
  });
}

function figurePreview(raw,options){
  const result=expandStaticMacro(raw.trim(),options,{requireEnd:true});
  if(!result||!/^\\begin\{figure\*?\}/.test(result.expanded.trimStart()))return null;
  const preview=parseImageBlock(result.expanded);
  return preview?.type==='subfigures'&&preview.content.every(child=>child.attrs.path&&!child.attrs.tikzSource)
    ?preview:null;
}

function attachPackagePreview(node,options){
  if(node.attrs?.environmentSource?.exerciseProvider==='tasks'&&node.content?.length===1){
    attachPackagePreview(node.content[0],{...options,taskBody:true});
    return;
  }
  if(node.type!=='raw')return;
  const preview=packagePreview(node.attrs.source,options);
  if(!preview)return;
  if(preview.subcaption){
    // A subcaptionbox defaults to its object's natural width. Carry the
    // paragraph engine's discretionary breaks only in the derived label.
    const {preamble}=options.environmentDefinitions;
    if(resolveLanguageOptions(preamble).hyphenation==='english'&&!inlinePackageConfiguration(preamble).hyphenat.none)
      preview.subcaption=preview.subcaption.replace(/[A-Za-z]+/g,word=>englishHyphenation(word).join('\u00ad'));
  }
  node.attrs.packagePreview=preview;
}

// A visible text run need not have a writable TeX range. Keep the existing
// rendering of such paragraphs, but expose the source editor from the start.
// Containers, formula atoms and tables have their own partial edit maps.
export function importEditorBlocks(raw,options={}){
  if(options.figureDefinition)return [{type:'raw',attrs:{source:raw,figureDefinition:true}}];
  if(options.macroCommands&&raw.trimStart().startsWith('\\')){
    const preview=figurePreview(raw,options);
    if(preview)return [{type:'raw',attrs:{source:raw,preview}}];
  }
  const nodes=importBlocks(raw,{...options,isolateCommands});
  if(nodes.length>1||nodes[0]?.attrs?.environmentSource?.exerciseProvider==='tasks'){
    for(const [i,child] of nodes.entries()){
      const previous=nodes[i-1]?.attrs?.environmentSource;
      const printed=previous?.exerciseProvider==='xsim'&&previous.exerciseRole==='solution';
      attachPackagePreview(child,printed?{...options,printed}:options);
    }
  }
  const [node]=nodes;
  if(nodes.length!==1 || (!raw.includes('\\')&&!raw.includes('%')))return nodes;
  if(node.type==='raw'){
    const text=raw.slice(0,paragraphEnd(raw)).trim();
    const title=headingAt(text,0,null,options.documentClass);
    if(title?.end===text.length){
      // Keep a balanced opaque command as an atom inside the title. Derive
      // numbering and labels from the same importer as ordinary headings.
      const isolated=isolateCommands(title.title,options);
      if(!isolated)return nodes;
      const shell=text.slice(0,title.titleFrom)+text.slice(title.titleFrom+title.title.length);
      const [heading]=importBlocks(shell,options);
      if(heading?.type==='heading')return [{...heading,content:isolated[0].content}];
      return nodes;
    }
    const isolated=isolateCommands(text,options);
    if(isolated)return isolated;
    attachPackagePreview(node,options);
    return nodes;
  }
  if(node.type!=='paragraph' || !node.content?.length)return nodes;
  const body=serialize(node).slice(0,-2);
  const text=raw.slice(0,paragraphEnd(raw));
  if(text.trim()===body.trim() || paragraphSpelling(text,body.trim(),nodes) ||
     proseSpelling(text,body,node.content))return nodes;
  const isolated=isolateCommands(text,options,node.attrs);
  if(isolated)return isolated;
  if(!node.content.every(child=>child.type==='text') || markedRuns(text.trim(),0,[],null,[],[],[]))return nodes;
  // Match rawSourceBlockAt. An appended paragraph can move the terminal
  // newline into the separator. Its bytes belong to the source projection.
  return [{type:'raw',attrs:{source:raw.trim(),preview:node}}];
}

// Recover the editable runs around self-contained calls. Never guess the
// extent of a declaration, an environment, or an unbalanced argument.
function isolateCommands(raw,options,attrs,depth=0){
  const text=depth?raw:raw.trim(),content=[];
  let cursor=0;
  for(const token of sourceStructure(text)){
    if(token.index<cursor || !token.topLevel)continue;
    if(['invalid','begin','end','opaque'].includes(token.kind))return null;
    // A balanced font declaration has an exact source range even when its
    // marks would serialize as different commands. Keep the existing preview.
    if(token.kind==='group'&&token.value==='{'&&text[token.end]==='\\'){
      const end=groupEnd(text,token.index);
      if(end<0)return null;
      const source=text.slice(token.index,end);
      const runs=inlineContent(source,false,options)??
        (/^\{\\(?:textbf|textit|emph)\{/.test(source)&&inlineContent(source.slice(1,-1),false,options));
      if(!runs?.length||!runs.every(n=>n.type==='text'))continue;
      const left=inlineContent(text.slice(cursor,token.index),false,options);
      if(!left)return null;
      content.push(...left,{type:'rawInline',attrs:{source,runs,label:runs.map(n=>n.text).join('')}});
      cursor=end;
      continue;
    }
    if(token.kind==='inlineMath'&&mathSourceComments(token.latex)&&!inlineContent(text.slice(token.index,token.end),false,options)){
      const left=inlineContent(text.slice(cursor,token.index),false,options);
      if(!left)return null;
      const source=text.slice(token.index,token.end);
      content.push(...left,{type:'rawInline',attrs:{source,label:source}});
      cursor=token.end;
      continue;
    }
    if(token.kind!=='command' || !/^\\[a-zA-Z]+$/.test(token.value))continue;
    let end=token.end,call;
    const command=options.macroCommands?.get(token.value.slice(1));
    if(command){
      call=commandArguments(text.slice(token.index),command,{requireEnd:false});
      if(!call?.slots.length)return null;
      end=token.index+call.end;
    }else{
      if(text[end]==='*')end++;
      // Control words may be followed by horizontal trivia. Keep it inside
      // the protected spelling, without swallowing a comment or paragraph.
      while(/[ \t]/.test(text[end]))end++;
      while(text[end]==='['){
        end=groupEnd(text,end);
        if(end<0)return null;
        while(/[ \t]/.test(text[end]))end++;
      }
      if(text[end]!=='{')continue;
      while(text[end]==='{'){
        end=groupEnd(text,end);
        if(end<0)return null;
      }
    }
    const source=text.slice(token.index,end);
    const preview=inlineContent(source,false,options);
    if(preview && !/^\\(?:mbox|hbox|textup|textmd|textnormal)$/.test(token.value))continue;
    const left=inlineContent(text.slice(cursor,token.index),false,options);
    if(!left)return null;
    // A known font group is not itself opaque. Share its existing
    // latexStyle wrapper across the editable runs and the protected call.
    const font=!command && !preview && depth<16 && /^\\(textbf|textit|emph)\{/.exec(source);
    if(font && groupEnd(source,font[0].length-1)===source.length &&
       !options.environmentDefinitions?.commands?.has(font[1]) &&
       !(font[1]==='emph'&&options.environmentDefinitions?.packages?.some(p=>p.name==='ulem'))){
      const nested=isolateCommands(source.slice(font[0].length,-1),options,null,depth+1)?.[0].content;
      if(nested){
        const bold=font[1]==='textbf',name=bold?'textbf':'textit';
        const type=bold?'bold':'italic';
        const style={id:depth+':'+token.index,requiresMark:type,command:name,before:'\\'+name+'{',after:'}'};
        content.push(...left);
        for(const child of nested){
          const stack=child.marks?.find(m=>m.type==='latexStyle')?.attrs.stack??[];
          const marks=child.marks?.filter(m=>m.type!=='latexStyle')??[];
          if(!marks.some(m=>m.type===type))marks.push({type});
          marks.push({type:'latexStyle',attrs:{stack:[style,...stack]}});
          content.push({...child,marks});
        }
        cursor=end;
        continue;
      }
    }
    const label=preview?.every(n=>n.type==='text')?preview.map(n=>n.text).join(''):'';
    const formatted=call?packageCommandLabel(command,call):null;
    content.push(...left,{type:'rawInline',attrs:{source,label:formatted||label||source}});
    cursor=end;
  }
  if(!cursor)return null;
  const tail=inlineContent(text.slice(cursor),false,{...options,paragraphEnd:depth===0});
  if(!tail)return null;
  content.push(...tail);
  if(!content.some(n=>n.type==='text'&&n.text.trim())&&!options.retainInline)return null;
  const paragraph={type:'paragraph',attrs,content};
  if(!proseSpelling(text,serialize(paragraph).slice(0,-2),content))return null;
  return [paragraph];
}

// Resolve by the model path, never by searching the document for a
// command spelling. Adjacent cells and list items often contain duplicates.
export function ownedInlineRange(block,ordinal,path,paragraph,index,options){
  let raw=block.raw,offset=0;
  const context={...options,isolateCommands};
  // The terminal caret paragraph shares the table's owner but has no bytes.
  if(block.count!==1 && !(block.tableCells && ordinal===0)){
    const spans=new Map();
    const nodes=importBlocks(raw,context,(node,from,to)=>spans.set(node,{from,to}));
    const span=spans.get(nodes[ordinal]);
    if(!span||nodes.length!==block.count)return null;
    offset=span.from;
    raw=raw.slice(span.from,span.to);
  }
  if(path.length){
    const owner=JSON.parse(block.snapshot)[ordinal];
    if(owner.type==='table'){
      const [row,column,child]=path;
      if(path.length!==3||child!==0||owner.content[row]?.content[column]?.content?.length!==1)return null;
      const cell=tableCellRanges(raw,{compact:true})?.find(c=>c.row===row&&c.column===column);
      if(!cell)return null;
      offset+=cell.offset;
      raw=cell.text;
    }else{
      const part=containerParagraphRanges(raw,0,options.environmentDefinitions,context)
        .find(p=>p.container===owner.type&&p.path.length===path.length&&p.path.every((v,i)=>v===path[i]));
      if(!part)return null;
      offset+=part.from;
      raw=part.text;
    }
  }
  const range=inlineSourceRange(raw,paragraph,index);
  return range&&{from:offset+range.from,to:offset+range.to};
}

export function inlineSourceRange(raw,paragraph,index){
  if(paragraph.type==='heading'){
    const span=headingAt(raw,raw.length-raw.trimStart().length);
    if(!span)return null;
    const range=inlineSourceRange(span.title,{type:'paragraph',content:paragraph.content},index);
    return range&&{...range,from:span.titleFrom+range.from,to:span.titleFrom+range.to};
  }
  const mapping=proseSpelling(raw,serialize(paragraph).slice(0,-2),paragraph.content);
  const ordinal=paragraph.content.slice(0,index).filter(child=>child.type!=='text').length;
  return mapping?.protectedRanges.filter(r=>r.atom)[ordinal];
}

function protectedCommands(nodes){
  return nodes.flatMap(n=>n.type==='rawInline' ? [n.attrs.source] :
    n.content?.length ? protectedCommands(n.content) : []);
}

// A single prefix/suffix diff can cross an unchanged command when both
// neighbors change together. Use the protected leaves as exact anchors.
function commandSegments(children){
  const parts=[''];
  for(const child of children){
    if(child.type==='rawInline')parts.push(child.attrs.source,'');
    else parts[parts.length-1]+=serialize(child);
  }
  return parts;
}

function paragraphEnd(raw){
  if(!/\\par\s*$/.test(raw))return raw.length;
  const at=raw.lastIndexOf('\\par');
  return [...sourceStructure(raw)].some(t=>t.topLevel&&t.index===at&&t.value==='\\par')?at:raw.length;
}

function typingSpaces(node) {
  const child=node.content?.length===1 && node.content[0];
  return node.type==='paragraph' && child?.type==='text' && /^ +$/.test(child.text) &&
    serialize(node)===child.text+'\n\n' ? child.text : '';
}

function claimSpaceLine(blocks,text,spaces,start,end,index,snapshot,knownFrom) {
  // Blank source lines normally have no rich node. Give its typed spaces
  // an owner only when they identify one otherwise unowned line verbatim.
  const matches=[...text.slice(start,end).matchAll(/^ +(?=\r?$)/gm)].filter(match=>
    match[0]===spaces && (knownFrom===undefined || start+match.index===knownFrom) &&
    (match.index>0 || text[start-1]==='\n' || !start) &&
    (start+match.index+spaces.length<end || end===text.length || text[end]==='\r' || text[end]==='\n'));
  if(matches.length!==1)return null;
  const from=start+matches[0].index,to=from+spaces.length;
  const i=blocks.findIndex(block=>!block.count && block.from<=from && block.to>=to);
  if(i<0)return null;
  const block=blocks[i];
  blocks.splice(i,1,
    {...block,to:from,raw:text.slice(block.from,from)},
    {from,to,raw:spaces,index,count:1,editable:true,eol:eolAt(text,from),snapshot},
    {...block,from:to,raw:text.slice(to,block.to)});
  return from;
}

const referenceSubtrees=new WeakMap();
function containsSourceReference(node){
  if(referenceSubtrees.has(node))return referenceSubtrees.get(node);
  const attrs=node.attrs;
  const result=Boolean(node.type.name==='rawInline'||attrs.sourceCommand || attrs.labelSource || attrs.environmentSource || attrs.algorithmicSource || attrs.algorithm2eSource || attrs.allttSource || attrs.customListSource || (attrs.provider && attrs.source) || node.marks.some(mark=>mark.type.name==='latexStyle') ||
    node.content.content.some(containsSourceReference));
  referenceSubtrees.set(node,result);
  return result;
}

export function requiresSourceProjection(doc){
  // A keystroke replaces only its ancestors in the immutable ProseMirror
  // tree. Never serialize the entire document just to choose a writeback path.
  return containsSourceReference(doc) || doc.content.content.some(node=>node.type.name==='raw' ||
    node.attrs.longtable || node.attrs.tblr || node.attrs.tabularx || node.attrs.nicematrix || node.attrs.tabbingSource || node.attrs.figureSource);
}

export function sourceProjection(text, doc, options) {
  const ordinary = projectBlocks(text,doc,options);
  if (ordinary) return ordinary;
  // Both importers emit standalone line controls. Only Unicode profiles
  // also split controls embedded in prose. Infer that split on a mismatch.
  if(!options?.engine&&doc.content.some(node=>node.type==='layoutCommand'&&
      (lineNumberCommandAt(node.attrs.command)||marginNoteCommandAt(node.attrs.command)))){
    options={...options,engine:'xelatex'};
    const split=projectBlocks(text,doc,options);
    if(split)return split;
  }
  // TeX consumes empty and space-only paragraphs as a separator. Keep their
  // source positions independent of adjacent paragraphs.
  const spaces=doc.content.map(typingSpaces);
  const indices = doc.content.map((_,i)=>i).filter(i=>!typingGap(doc.content[i]) && !spaces[i]);
  if (indices.length===doc.content.length || (!indices.length && !spaces.some(Boolean))) return null;
  const compact = projectBlocks(text,{...doc,content:indices.map(i=>doc.content[i])},options);
  if (!compact) return null;
  const blocks=[];
  for (const block of compact.blocks) {
    const index=indices[block.index]??doc.content.length;
    if (block.count && indices[block.index+block.count-1]!==index+block.count-1) return null;
    blocks.push({...block,index});
  }
  const starts=new Map(blocks.filter(block=>block.count).map(block=>{
    // Put a new first-page line after the existing blank lines that precede
    // a page break. They already separate the line from the preceding source.
    const leading = doc.content[block.index].type==='pageBreak'
      ? /^(?:[ \t]*\r?\n)*/.exec(block.raw)[0].length : 0;
    return [block.index,block.from+leading];
  }));
  const parsed=parseDocument(text,options);
  let next=text.length-parsed.end.length;
  for(let index=doc.content.length-1;index>=0;index--){
    if(!spaces[index]&&!typingGap(doc.content[index])){next=starts.get(index);continue;}
    if(next===undefined)return null;
    const snapshot=JSON.stringify([doc.content[index]]);
    if(spaces[index]){
      const before=blocks.findLast(block=>block.count && block.index<index);
      const knownFrom=options?.spaceLine?.index===index ? options.spaceLine.from : undefined;
      next=claimSpaceLine(blocks,text,spaces[index],before?.to??parsed.start.length,next,index,snapshot,knownFrom);
      if(next===null)return null;
      continue;
    }
    // Enter may already have inserted a complete extra separator. Place
    // the empty paragraph between the two breaks, not after both of them:
    // the first character then consumes no further blank lines.
    const available=/(?:\r\n|\r(?!\n)|\n){2}((?:\r\n|\r(?!\n)|\n){2})$/.exec(text.slice(0,next));
    if(available)next-=available[1].length;
    const spacing=eolAt(text,next)+eolAt(text,next);
    const emptyPrefix=/(?:\r?\n)[ \t]*(?:\r?\n)[ \t]*$/.test(text.slice(0,next))?'':spacing;
    const emptySuffix=/^[ \t]*(?:\r?\n)[ \t]*(?:\r?\n)/.test(text.slice(next))?'':spacing;
    blocks.push({emptyPrefix,emptySuffix,index,count:1,raw:'',from:next,to:next,editable:true,typingGap:true,text,eol:eolAt(text,next),snapshot});
  }
  blocks.sort((a,b)=>a.from-b.from || a.index-b.index || a.to-b.to);
  return {text,blocks,count:doc.content.length};
}

function projectBlocks(text, doc, options) {
  const parsed = parseDocument(text, options);
  if (!parsed) return null;
  // Clearing the last visible text can leave only TeX comments. The empty
  // caret owns an insertion point before them, never the comment bytes.
  if(doc.content.length===1 && typingGap(doc.content[0])){
    const raw=parsed.blocks.join(''),from=parsed.start.length;
    if(/^\s*%/.test(raw)&&raw.split(/\r\n?|\n/).every(line=>/^\s*(?:%.*)?$/.test(line))){
      return {text,count:1,blocks:[{text,index:0,count:1,raw,from,to:from+raw.length,
        emptyOffset:0,editable:false,snapshot:JSON.stringify(doc.content)}]};
    }
  }
  const styled=doc.content.some(function containsStyle(node){
    return node.attrs?.packagePreview||node.attrs?.environmentFrame||node.attrs?.environmentColor||node.attrs?.paragraphColor||node.attrs?.tblrStyle?.backgroundColor||
      node.marks?.some(mark=>mark.type==='latexStyle')||
      (node.type==='blockquote'&&node.attrs?.latexEnvironment==='appendices')||
      node.content?.some(containsStyle);
  });
  const acronymSource = /\\begin\{acronym\}|\\printacronyms(?![A-Za-z])/.test(text) ||
    /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{[^}]*\b(?:acronym|acro)\b/.test(parsed.start);
  const glossarySource = /\\(?:newglossaryentry|newacronym|printglossaries|printglossary|gls(?:pl|desc|name|add|reset|unset|resetall|addall)?|Gls(?:pl|desc|name)?|acr(?:short|long|full)(?:pl)?)(?![A-Za-z])|\\begin\{theglossary\}/.test(text) ||
    /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{[^}]*\bglossaries(?:-extra)?\b/.test(parsed.start);
  const listingSource=/\\begin\{(?:lstlisting|minted)\}|\\begin\{(?:lcode|computercode|lstcode|lstoutput)\}|\\lstset\b|\\lstdefinestyle\b|\\lstdefinelanguage\b|\\begin\{(?:Verbatim\*?|BVerbatim\*?|LVerbatim\*?)\}|\\DefineVerbatimEnvironment\b|\\RecustomVerbatimEnvironment\b|\\fvset\b|\\usepackage(?:\[[^\]]*\])?\{[^}]*\bfancyvrb\b/.test(text);
  const algorithmSource=/\\begin\{algorithm\*?\}|\\begin\{algorithmic\}|\\listofalgorithms(?![A-Za-z])|\\usepackage(?:\[[^\]]*\])?\{[^}]*\b(?:algorithmicx|algpseudocode|algorithmic)\b|\\algnewcommand(?![A-Za-z])/.test(text);
  const definitions=options?.environmentDefinitions ?? (styled||acronymSource||glossarySource||listingSource||algorithmSource?loadEnvironmentDefinitions(parsed.start,options?.readFile?{readFile:options.readFile}:undefined):null);
  const acronym=acronymSource?createAcronymContext(text,{preamble:parsed.start,environmentDefinitions:definitions}):null;
  const documentClass=options?.documentClass??/\\(?:documentclass|LoadClass)(?:\[[^\]]*\])?\{([^{}]+)\}/.exec(parsed.start)?.[1]?.trim().toLowerCase()??null;
  const glossary=glossarySource?createGlossaryContext(text,{preamble:parsed.start,environmentDefinitions:definitions,documentClass}):null;
  const macroCommands=options?.macroCommands??staticMacroCommands(parsed.start,definitions);
  const bodyTitle=options?.bodyTitle??bodyTitleFields(parsed);
  const engine=options?.engine??(definitions?'xelatex':undefined);
  let colors=options?.colors??(definitions?colorContext(parsed.start,definitions.packages):null);
  let offset = parsed.start.length, index = 0;
  // A plain importBlocks document still owns one range per TeX paragraph.
  // Only the editor projects figure calls onto separate source lines.
  const parts=doc.content.some(node=>node.type==='raw'&&(node.attrs?.preview||node.attrs?.figureDefinition))
    ? editorSourceBlocks(parsed.blocks,macroCommands)
    : parsed.blocks.map(raw=>({raw,macroCommands}));
  const blocks = parts.map(({raw,macroCommands,figureDefinition}) => {
    const count = figureDefinition?1:importBlocks(raw,{colors,bodyTitle,environmentDefinitions:definitions??undefined,documentClass,engine,macroCommands,...(acronym&&{acronym}),...(glossary&&{glossary})}).length;
    const nodes = doc.content.slice(index, index + count);
    const canonical = nodes.map(sourceBlock).join('').trim();
    // A canonical multiline block may have been checked out as CRLF.
    // Only accept a uniform conversion and retain it when replacing the block.
    const crlf=canonical.includes('\n') && !canonical.includes('\r') &&
      raw.trim()===canonical.replaceAll('\n','\r\n');
    const spelling=mathSpelling(raw,nodes)??paragraphSpelling(raw,canonical,nodes)??
      (nodes.length===1&&nodes[0].type==='table'&&plainTableCells(raw)?{plainTable:true}:null);
    const protectedInline=protectedCommands(nodes);
    const block = { spelling, from: offset, to: offset + raw.length, index, count, raw, text, colors,documentClass,engine,
      eol: eolAt(text, offset),
      ...(definitions && {environmentDefinitions: definitions}),
      ...(protectedInline.length && {protectedInline}),
      ...((protectedInline.length||nodes[0]?.attrs?.preview)&&{macroCommands}),
      crlf,editable: count > 0 && !protectedInline.length && !nodes.some(node => node.type === 'raw') && (raw.trim() === canonical || crlf || !!spelling),
      tableCells: nodes.length===1 && nodes[0].type==='table' && Boolean(tableCellRanges(raw)),
      tikz: nodes.length===1 && tikzDrawingRanges(raw,nodes[0]).length>0,
      snapshot: JSON.stringify(nodes) };
    offset += raw.length;
    index += count;
    colors=bodyColorContext(raw,colors);
    return block;
  });
  finalizeGlossaryLists(glossary);
  // A final top-level \par terminates the preceding paragraph. Keep it
  // outside the editable body, including when the next line is still empty.
  const editableBlocks=splitEditableBoundaries(blocks.flatMap(block=>{
    if(block.count!==1 || !['paragraph','heading'].includes(doc.content[block.index]?.type))return [block];
    const at=paragraphEnd(block.raw);
    if(at===block.raw.length)return [block];
    const raw=block.raw.slice(0,at),to=block.from+at;
    const placeholder=raw==='\\strut{}' && typingGap(doc.content[block.index]);
    return [{...block,raw,to,editable:placeholder || !block.protectedInline && raw.trim()===serialize(doc.content[block.index]).trim()},
      {raw:block.raw.slice(at),from:to,to:block.to,index:block.index+1,count:0,editable:false,snapshot:'[]'}];
  }),doc);
  // A split inherits the old source block metadata. Assign each protected
  // command to the smaller owner that actually contains it.
  if(blocks.some(block=>block.protectedInline)){
    for(const block of editableBlocks){
      const commands=protectedCommands(doc.content.slice(block.index,block.index+block.count));
      if(commands.length){
        block.protectedInline=commands;
        block.editable=false;
      }else delete block.protectedInline;
    }
  }
  index = includeEmptyParagraphs(editableBlocks,index,parsed,text,doc);
  if(options?.emptyPrefix!==undefined&&!text.trim()&&editableBlocks.length===1){editableBlocks[0].emptyPrefix=options.emptyPrefix;editableBlocks[0].emptySuffix=options.emptySuffix;}
  return index === doc.content.length ? { text, blocks:editableBlocks, count: index } : null;
}

// Keep the imported draft authoritative even when the rich view omits source
// trivia. Only the transaction's top-level paragraph may own the patch.
function standaloneTextChanges(text,projection,snapshot,before,after,index,transaction) {
  const previous=before.content[index], next=after.content[index];
  const empty=typingGap;
  if(!snapshot||!['paragraph','heading'].includes(previous?.type)||next?.type!==previous.type)return null;
  if(empty(previous) && snapshot===JSON.stringify(before) && projection?.text===text){
    const placeholder=projection.blocks.find(b=>b.index===index && b.count===1 && b.editable && b.raw==='\\strut{}');
    if(placeholder)return [{from:placeholder.from,to:placeholder.to,insert:serialize(next).slice(0,-2)}];
  }
  // Enter can change only the number of visual paragraphs. Their source
  // ownership is an insertion point, never the following paragraph's bytes.
  if(empty(previous) && index<before.content.length-1){
    const saved=JSON.parse(snapshot);
    if(JSON.stringify(saved.content.filter(node=>!empty(node)))===JSON.stringify(before.content.filter(node=>!empty(node)))){
      const base=projection?.text===text && snapshot===JSON.stringify(before)?projection:null;
      const gap=(base??sourceProjection(text,before))?.blocks.find(b=>b.typingGap&&b.index===index);
      if(gap){
        return [{from:gap.from,to:gap.to,insert:gap.emptyPrefix+serialize(next).slice(0,-2)+gap.emptySuffix}];
      }
    }
  }
  if(snapshot!==JSON.stringify(before)) {
    // Double-clicking below a terminal table can add a visual typing paragraph.
    // Accept only extra empty paragraphs after the exact imported document.
    const saved=JSON.parse(snapshot), length=saved.content.length;
    const addedEmptyTail=index>=length && before.content.slice(length).every(empty) &&
      snapshot===JSON.stringify({...before,content:before.content.slice(0,length)});
    if(!addedEmptyTail) {
      // An earlier authoring command (e.g. exiting a code block) may already
      // have changed the rich tree. Reconcile it only through verified ranges.
      if(!projection)return null;
      if(projection.text!==text) {
        const old=parseDocument(projection.text), current=parseDocument(text);
        if(!old || !current || projection.text.slice(old.start.length)!==text.slice(current.start.length))return null;
        projection=sourceProjection(text,saved);
      }
      // Exiting a nested list can leave a visual typing gap while the source
      // still contains the empty list marker created by Enter.
      const priorProjection=empty(previous)&&previous.attrs?.indentLevel>0 ? {
        ...projection,blocks:projection.blocks.map(block=>{
          if(block.editable||block.count!==1)return block;
          const [node]=JSON.parse(block.snapshot);
          const bareItems=['orderedList','bulletList'].includes(node.type)&&
            block.raw.trim()===serialize(node).trim().replace(/^(\\item) (?=\r?$)/gm,'$1');
          return bareItems?{...block,editable:true}:block;
        })
      } : projection;
      const prior=richSourceChanges(priorProjection,before);
      if(!prior?.length)return null;
      const apply=(draft,changes)=>changes.reduceRight((value,{from,to,insert})=>
        value.slice(0,from)+insert+value.slice(to),draft);
      const draft=apply(text,prior);
      // The reconciled draft must re-import to exactly the drifted tree;
      // otherwise every offset computed below would describe different bytes.
      // Edge horizontal space is compared trimmed (a TeX import cannot carry
      // it across a paragraph edge) and empty typing paragraphs have no bytes.
      const reimported=parseDocument(draft)?.blocks.flatMap(importBlocks);
      const shape=nodes=>nodes.filter(node=>!empty(node)).map(node=>serialize(node).trim()).join('\n\n');
      if(!reimported||shape(reimported)!==shape(before.content))return null;
      const changes=standaloneTextChanges(draft,null,JSON.stringify(before),before,after,index);
      return changes ? minimalChange(text,apply(draft,changes),0) : null;
    }
  }
  // Empty typing paragraphs have no bytes. Exclude those placeholders when
  // matching source indices, keeping every nonempty node in document order.
  const mapped=projection?.text===text && projection.blocks.find(b=>b.index===index && b.count===1 &&
    b.snapshot===JSON.stringify([previous]) && text.slice(b.from,b.to)===b.raw);
  if(mapped?.protectedInline){
    if(JSON.stringify(mapped.protectedInline)!==JSON.stringify(protectedCommands([next])))return null;
    if(previous.type==='heading')return headingTextChanges(mapped,[next]);
    return mappedProseChanges(mapped,previous,next);
  }
  if(mapped && transaction){
    const direct=literalTextEdit(mapped,previous,next,transaction);
    if(direct)return direct;
  }
  // Deleting the final letter can leave only the space before a comment.
  // A fresh import sees a raw comment, but the live mapping still owns that space.
  if(mapped && typingSpaces(previous)){
    const patch=beforeTrailingComment(mapped,previous,next);
    if(patch)return patch;
  }
  if(empty(previous) && Number.isInteger(mapped?.emptyOffset)) {
    const at=mapped.from+mapped.emptyOffset;
    if(at<mapped.from || at>mapped.to)return null;
    return [{from:at,to:at,insert:serialize(next).slice(0,-2)}];
  }
  if(empty(previous) && !mapped && index<before.content.length-1)return null;
  const nodes=mapped ? before.content : before.content.filter(node=>!empty(node));
  const sourceIndex=mapped ? index : before.content.slice(0,index).filter(node=>!empty(node)).length;
  if(empty(previous) && index===before.content.length-1) {
    const parsed=parseDocument(text);
    if(!parsed || parsed.blocks.flatMap(importBlocks).length!==sourceIndex)return null;
    const at=text.length-parsed.end.length;
    const eol=eolAt(text,at);
    return [{from:at,to:at,insert:eol+serialize(next).slice(0,-2)+eol}];
  }
  const base=nodes.length===before.content.length && projection?.text===text ? projection :
    sourceProjection(text,{...before,content:nodes});
  const block=base?.blocks.find(b=>sourceIndex>=b.index && sourceIndex<b.index+b.count);
  if(!block || text.slice(block.from,block.to)!==block.raw ||
      block.snapshot!==JSON.stringify(nodes.slice(block.index,block.index+block.count)) ||
      // A freshly computed projection derives snapshots from the assumed doc;
      // prove the raw bytes really import to the nodes the offsets describe
      // (edge horizontal space compared trimmed, as above).
      verifyParagraphs(block,block.raw).map(sourceNodeKey).join('\n\n')!==
        nodes.slice(block.index,block.index+block.count).map(sourceNodeKey).join('\n\n'))return null;
  const owned=anchoredProseChanges(block,previous,next,transaction,true);
  if(owned)return owned;
  // Compare content without the serializer's two-byte paragraph separator.
  // Preserve both source trivia and literal spaces typed by the user.
  if(block.count===1 && block.editable && !block.spelling) {
    const oldBody=serialize(previous).slice(0,-2),newBody=serialize(next).slice(0,-2);
    const start=block.raw.indexOf(oldBody);
    if(start>=0 && !block.raw.slice(0,start).trim() && !block.raw.slice(start+oldBody.length).trim())
      return minimalChange(oldBody,newBody,block.from+start);
  }
  if(!block.editable){
    const changes=typedProseChange(block,previous,next);
    if(changes)return changes;
  }
  const prose=mappedProseChanges(block,previous,next);
  if(prose)return prose;
  const updated=nodes.slice();
  updated[sourceIndex]=next;
  const changes=richSourceChanges(base,{...after,content:updated});
  if(!changes?.some(c=>c.insert || c.from!==c.to) || changes.some(c=>c.from<block.from || c.to<c.from || c.to>block.to))return null;
  return changes;
}

export function standaloneParagraphDraft(text,projection,snapshot,before,after,index,transaction) {
  // Rendering loses delimiter and whitespace provenance. Keep the original
  // bytes across a sequence of rich edits so deleting inserted text can
  // recover them. A source edit/re-import creates a fresh projection.
  const current=JSON.stringify(before);
  const origin=projection?.text===text && snapshot===current
    ? (projection.editOrigin?.index===index?projection.editOrigin:{text,snapshot:current,index}) : null;
  if(origin && JSON.stringify(after)===origin.snapshot) {
    return {draft:origin.text,changes:minimalChange(text,origin.text,0),
      projection:sourceProjection(origin.text,after)};
  }
  const prepared=prepareStandaloneParagraph(text,projection,snapshot,before,after,index,transaction);
  if(origin && prepared?.projection)prepared.projection={...prepared.projection,editOrigin:origin};
  return prepared;
}

function prepareStandaloneParagraph(text,projection,snapshot,before,after,index,transaction) {
  const changes=standaloneTextChanges(text,projection,snapshot,before,after,index,transaction);
  if(!changes)return null;
  const draft=applySourceRanges(text,changes);
  if(draft===null)return null;
  const [patch]=changes;
  const owner=projection?.text===text && projection.blocks.find(block=>block.index===index &&
    block.count===1 && block.editable && !block.typingGap && !block.spelling && block.snapshot===JSON.stringify([before.content[index]]));
  // Retain a proven block boundary across keystrokes, including when deleting
  // its last character. Re-parsing whitespace alone would lose that position.
  if(owner && changes.length===1 && patch.from>=owner.from && patch.to<=owner.to) {
    const delta=draft.length-text.length, ownerIndex=projection.blocks.indexOf(owner);
    const blocks=projection.blocks.map((block,i)=>{
      if(i<ownerIndex)return {...block,text:draft};
      if(i>ownerIndex)return {...block,text:draft,from:block.from+delta,to:block.to+delta};
      const to=block.to+delta;
      return {...block,text:draft,to,raw:draft.slice(block.from,to),snapshot:JSON.stringify([after.content[index]]),
        emptyOffset:!after.content[index].content?.length && !patch.insert ? patch.from-block.from : undefined};
    });
    return {draft,changes,projection:{...projection,text:draft,blocks}};
  }
  const spaces=typingGap(before.content[index]) && typingSpaces(after.content[index]);
  const whitespace=spaces && changes.length===1 && patch.from===patch.to && /^([\r\n]*)( +)[\r\n]*$/.exec(patch.insert);
  const spaceLine=whitespace && whitespace[2]===spaces ? {index,from:patch.from+whitespace[1].length} : undefined;
  return {draft,changes,projection:sourceProjection(draft,after,{spaceLine})};
}

// Match an imported paragraph after ProseMirror has joined adjacent leaves
// with the same marks. Never discard an atom, formatting, or interior space
// when proving a candidate. Parsed TeX omits space at a paragraph edge.
function paragraphKey(node){
  if(node.type!=='paragraph')return null;
  const content=[];
  for(const leaf of node.content??[]){
    const prev=content.at(-1);
    if(leaf.type==='text'&&prev?.type==='text'&&JSON.stringify(prev.marks??[])===JSON.stringify(leaf.marks??[])){
      content[content.length-1]={...prev,text:prev.text+leaf.text};
    }else content.push(leaf);
  }
  return serialize({...node,content}).trim();
}

function sourceNodeKey(node){
  return paragraphKey(node)??serialize(node).trim();
}

// Text in one PM leaf can come from several authored groups, physical
// lines or visible islands separated by comments. A common-prefix diff
// loses the editing position when a letter repeats across those islands.
// Resolve every replace step in the original document coordinates first.
function textOperations(transaction,index){
  const edits=[];
  for(const [i,step] of transaction.steps.entries()){
    if(!step.slice||step.gapFrom!==undefined||step.slice.openStart||step.slice.openEnd||step.structure||
       step.slice.content.content.some(n=>!n.isText))return null;
    let {from,to}=step;
    // Closed text replacements preserve the top-level owner. Do not invert
    // all of another paragraph's operations for each disjoint edit.
    if(transaction.docs[i].resolve(from).index(0)!==index)continue;
    for(let j=i-1;j>=0;j--){
      const inverse=transaction.mapping.maps[j].invert();
      const a=inverse.mapResult(from,1),b=inverse.mapResult(to,-1);
      if(a.deletedAcross||b.deletedAcross)return null;
      from=a.pos;to=b.pos;
    }
    const left=transaction.before.resolve(from),right=transaction.before.resolve(to);
    if(left.depth!==1||!left.sameParent(right))return null;
    if(left.index(0)!==index)return null;
    const inserted=step.slice.content.content;
    if(inserted.length>1)return null;
    edits.push({from:left.parentOffset,to:right.parentOffset,leaf:inserted[0]});
  }
  edits.sort((a,b)=>a.from-b.from);
  if(!edits.length||edits.some((e,i)=>i&&(e.from<edits[i-1].to||e.from===edits[i-1].from)))return null;
  return edits;
}

// In a literal run PM and TeX offsets are identical (UTF-16). Use the
// actual step, including for repeated text. Wrappers, escapes and atoms
// fall through to the token-aware routines below.
function literalTextEdit(block,before,after,tr){
  if(!block.editable||block.spelling||block.typingGap||tr.steps.length!==1||
     before.type!==after.type||JSON.stringify(before.attrs)!==JSON.stringify(after.attrs))return null;
  const plain=node=>!node.content?.length?'':node.content.length===1&&node.content[0].type==='text'&&
    !node.content[0].marks?.length ? node.content[0].text : null;
  const old=plain(before),next=plain(after);
  if(!old||next===null||serialize(before.content[0])!==old)return null;
  const [op]=textOperations(tr,block.index)??[];
  if(!op)return null;
  let start;
  if(before.type==='heading'){
    const heading=headingAt(block.raw,block.raw.length-block.raw.trimStart().length);
    if(heading?.title!==old)return null;
    start=heading.titleFrom;
  }else{
    start=block.raw.indexOf(old);
    if(start<0||block.raw.slice(0,start).trim()||block.raw.slice(start+old.length).trim())return null;
  }
  const insert=op.leaf?.text??'';
  if(old.slice(0,op.from)+insert+old.slice(op.to)!==next||
     (next && serialize({type:'text',text:next})!==next))return null;
  return [{from:block.from+start+op.from,to:block.from+start+op.to,insert}];
}

function anchoredProseChanges(block,before,after,tr,verified=false){
  if(!tr||block.count!==1||before?.type!=='paragraph'||after?.type!=='paragraph'||
    !before.content?.length||tr.before.childCount!==tr.doc.childCount||
    JSON.stringify(before.attrs)!==JSON.stringify(after.attrs)||
    block.index>=tr.before.childCount||(!/[\\%\r\n]/.test(block.raw.trim())&&tr.steps.length===1))return null;
  if(JSON.stringify(tr.before.child(block.index).toJSON())!==JSON.stringify(before)||
     JSON.stringify(tr.doc.child(block.index).toJSON())!==JSON.stringify(after))return null;
  const edits=textOperations(tr,block.index);
  if(!edits)return null;
  if(!verified){
    const original=importBlocks(block.raw,{colors:block.colors});
    if(original.length!==1||paragraphKey(original[0])!==paragraphKey(before))return null;
  }
  const raw=block.raw,leading=raw.length-raw.trimStart().length;
  const inline=new Map(inlineMathTokens(raw).map(t=>[t.index,t]));
  const runs=markedRuns(raw.trim(),leading,[],inline,[],null,[]);
  if(!runs||runs.some(run=>run.type==='dateCommand'))return null;
  let offset=0;
  const spans=runs.map(run=>{
    const from=offset;
    offset+=run.kind==='text'?run.text.length:run.width??1;
    return {run,from,to:offset};
  });
  if(offset!==tr.before.child(block.index).content.size)return null;
  const changes=[];
  for(const edit of edits){
    const candidates=spans.filter(s=>edit.from===edit.to?s.from<=edit.from&&edit.from<=s.to:
      s.from<edit.to&&s.to>edit.from);
    if(!candidates.length||edit.from!==edit.to&&candidates.some(s=>s.run.kind!=='text'))return null;
    const marks=edit.leaf?.marks.map(m=>m.type.name)??[];
    const accepts=s=>s.run.kind==='text'&&marks.length===s.run.marks.length&&marks.every(m=>s.run.marks.includes(m));
    const target=edit.leaf&&candidates.findLast(s=>s.from<=edit.from&&accepts(s));
    if(edit.leaf&&!target)return null;
    for(const span of candidates){
      if(span!==target&&edit.from===edit.to)continue;
      const {run}=span;
      const point=pos=>run.from16+(run.offsets?.[pos-span.from]??pos-span.from);
      const from=point(Math.max(edit.from,span.from)),to=point(Math.min(edit.to,span.to));
      let insert=span===target?serialize({type:'text',text:edit.leaf.text}):'';
      if(needsDelimiter(raw,from,insert||raw.slice(to)))insert='{}'+insert;
      changes.push({from:block.from+from,to:block.from+to,insert});
    }
  }
  // The ranges above exclude the gaps themselves. Re-import the entire
  // owner to reject swallowed text, newly joined commands or lost marks.
  const draft=changes.reduceRight((s,c)=>s.slice(0,c.from-block.from)+c.insert+s.slice(c.to-block.from),raw);
  const parsed=importBlocks(draft,{colors:block.colors});
  if(parsed.length!==1||paragraphKey(parsed[0])!==paragraphKey(after))return null;
  return changes;
}

// A formatting command can change a single text run without changing a
// single character. Keep the original argument spelling and validate the
// complete paragraph, including every untouched mark, after the patch.
function scopedMarkChange(block,before,after,runs,groups){
  let start=0,end=0,from=null,to=null,prior,next;
  for(let i=0,j=0;i<before.content.length&&j<after.content.length;){
    const old=before.content[i],current=after.content[j];
    if(!start)start=old.text.length;
    if(!end)end=current.text.length;
    const length=Math.min(start,end);
    const a=old.marks??[],b=current.marks??[];
    if(JSON.stringify(a)!==JSON.stringify(b)){
      if(from!==null)return null;
      from=before.content.slice(0,i).reduce((n,c)=>n+c.text.length,0)+old.text.length-start;
      to=from+length;
      prior=a;next=b;
    }
    start-=length;end-=length;
    if(!start)i++;
    if(!end)j++;
  }
  if(from===null||prior.some(m=>m.type==='code'))return null;
  let offset=0;
  const run=runs.find(r=>{
    if(offset<=from&&to<=offset+r.text.length)return true;
    offset+=r.text.length;return false;
  });
  if(!run)return null;
  const point=pos=>run.from16+(run.offsets?.[pos-offset]??pos-offset);
  let left=point(from),right=point(to);
  const original=block.raw.slice(left,right);
  const added=next.filter(m=>!prior.some(p=>p.type===m.type));
  const removed=prior.filter(m=>!next.some(p=>p.type===m.type));
  let insert;
  if(added.length===1&&!removed.length){
    const command={bold:'textbf',italic:'textit',underline:'underline',strike:'sout',
      smallcaps:'textsc',superscript:'textsuperscript',subscript:'textsubscript'}[added[0].type];
    if(command)insert='\\'+command+'{'+original+'}';
    else if(added[0].type==='textStyle'&&original===run.text.slice(from-offset,to-offset))
      insert=serialize({type:'text',text:original,marks:added});
    else return null;
  }else if(!added.length&&removed.length){
    const scopes=groups.filter(g=>g.from<=left&&g.to>=right);
    if(!scopes.length||scopes.some(g=>g.close))return null;
    const names={textbf:'bold',textit:'italic',emph:'italic',textsl:'italic',underline:'underline',
      sout:'strike',textsc:'smallcaps',textsuperscript:'superscript',textsubscript:'subscript'};
    const drop=g=>!next.length||removed.some(m=>m.type===names[/^\\([A-Za-z]+)/.exec(g.open)?.[1]]);
    const first=scopes.findIndex(drop);
    if(first<0)return null;
    let close='',open='';
    insert=original;
    for(const group of scopes.slice(first).reverse()){
      if(group.from===left)left-=group.open.length;
      else close+='}';
      if(group.to===right)right++;
      else open=group.open+open;
      if(!drop(group))insert=group.open+insert+'}';
    }
    insert=close+insert+open;
  }else return null;
  const draft=block.raw.slice(0,left)+insert+block.raw.slice(right);
  const [parsed,...rest]=verifyParagraphs(block,draft);
  if(!parsed||rest.length||paragraphKey(parsed)!==paragraphKey(after))return null;
  return [{from:block.from+left,to:block.from+right,insert}];
}

// Nested scopes do not necessarily serialize as one wrapper per text leaf.
// Resolve both ends against the original marked runs, keeping the common
// outer scopes open unless the user inserted a paragraph boundary.
function scopedProseChange(block,before,parts){
  if(parts.length>2||[before,...parts].some(n=>n.type!=='paragraph'||
    !n.content?.length||n.content.some(child=>child.type!=='text')))return null;
  const leading=block.raw.length-block.raw.trimStart().length,groups=[],hidden=[];
  const runs=markedRuns(block.raw.trim(),leading,[],null,[],groups,hidden);
  if(!runs||!groups.length||runs.some(run=>run.kind!=='text'))return null;
  const visible=node=>node.content.map(c=>c.text).join('');
  const old=visible(before),next=parts.map(visible).join('\n\n');
  if(runs.map(run=>run.text).join('')!==old)return null;
  if(old===next)return parts.length===1?scopedMarkChange(block,before,parts[0],runs,groups):null;
  const [edit]=minimalChange(old,next,0);
  if(parts.length>1&&edit.insert!=='\n\n')return null;
  // An endpoint on a run boundary belongs to the retained half. This
  // includes a brace only when the mark it delimits actually disappears.
  const position=(target,left)=>{
    let at=0;
    if(left&&target===0)return leading;
    if(!left&&target===old.length)return block.raw.trimEnd().length;
    for(const run of runs){
      const offset=target-at;
      if(offset<run.text.length||left&&offset===run.text.length)
        return run.from16+(run.offsets?.[offset]??offset);
      at+=run.text.length;
    }
  };
  let from=position(edit.from,true);
  const to=position(edit.to,false);
  if(!Number.isInteger(from)||!Number.isInteger(to)||from>to)return null;
  // At a split the invisible island precedes the reopened group. Never
  // let a lexical diff own a comment or unrelated layout instruction.
  for(const range of hidden){
    if(edit.from===edit.to&&range.from===from&&range.to<=to)from=range.to;
    else if(from<range.to&&to>range.from)return null;
  }
  const scopes=at=>groups.filter(g=>g.from<=at&&at<=g.to);
  const left=scopes(from),right=scopes(to);
  let common=0;
  if(parts.length===1)while(common<left.length&&left[common]===right[common])common++;
  const close=left.slice(common).reverse().map(g=>g.close??'}').join(''),open=right.slice(common).map(g=>g.open).join('');
  const replacement=parts.length===2?eolAt(block.text??block.raw,block.text?block.from+from:from).repeat(2)
    :edit.insert?serialize({type:'text',text:edit.insert}):'';
  const insert=close+replacement+open;
  const draft=block.raw.slice(0,from)+insert+block.raw.slice(to);
  const parsed=parseDocument(draft,{fragment:true})?.blocks.flatMap(raw=>importBlocks(raw,{colors:block.colors}));
  if(!parsed||parsed.length!==parts.length||parsed.some((n,i)=>paragraphKey(n)!==paragraphKey(parts[i])))return null;
  return [{from:block.from+from,to:block.from+to,insert}];
}

// The space before a final comment can be the entire remaining text run.
// Require a literal prefix and verify the new run with the comment intact.
function beforeTrailingComment(block,before,after){
  if(!block.raw.includes('%'))return null;
  const old=serialize(before).slice(0,-2);
  if(!old || old.includes('%') || !block.raw.startsWith(old))return null;
  const suffix=block.raw.slice(old.length);
  if(!/^%[^\r\n]*\s*$/.test(suffix))return null;
  const body=serialize(after).slice(0,-2);
  const [verified,...rest]=importBlocks(body+suffix,{colors:block.colors});
  if(rest.length||verified?.type!=='paragraph'||serialize(verified)!==serialize(after))return null;
  return minimalChange(old,body,block.from);
}

// Aligned inline leaves are independent edit owners. In particular a formula,
// a line wrap or an aliased command between two edits must not be regenerated
// by one common-prefix/suffix diff. A change in the run structure instead
// owns the minimal changed interval and is checked against the importer.
function mappedProseChanges(block,before,after){
  if(block.count!==1||before?.type!=='paragraph'||after?.type!=='paragraph'||
     !before.content?.length)return null;
  const old=serialize(before).slice(0,-2),next=serialize(after).slice(0,-2);
  if(old===next)return null;
  if(JSON.stringify(before.attrs)!==JSON.stringify(after.attrs)){
    // Indentation toggles own the leading directive, never the text runs.
    const body=s=>s.replace(/^\\(?:noindent|indent) /,'');
    if(body(old)!==body(next)||JSON.stringify(before.content)!==JSON.stringify(after.content))return null;
    const spelling=proseSpelling(block.raw,old,before.content);
    if(!spelling)return null;
    const edits=patchSpelling({...block,from:0},next,spelling);
    const draft=edits&&applySourceRanges(block.raw,edits);
    const [node,...rest]=draft?verifyParagraphs(block,draft):[];
    if(!node||rest.length||paragraphKey(node)!==paragraphKey(after))return null;
    return edits.map(e=>({...e,from:block.from+e.from,to:block.from+e.to}));
  }
  if(before.content.every(c=>c.type==='text') && after.content?.every(c=>c.type==='text')){
    const comment=beforeTrailingComment(block,before,after);
    if(comment)return comment;
  }
  const spelling=proseSpelling(block.raw,old,before.content);
  if(!spelling)return scopedProseChange(block,before,[after]);
  // A mark can split one PM leaf into three. Diff its spelling as one
  // interval first: aligning the two outer runs independently can swallow
  // an unrelated comment or a physical CJK line boundary.
  if(spelling.comments.length && before.content.every(node=>node.type==='hardBreak'||node.type==='text'&&!node.marks?.length)){
    const edits=patchSpelling({...block,from:0},next,spelling);
    if(edits?.length===1){
      const draft=applySourceRanges(block.raw,edits);
      const [parsed,...rest]=draft?verifyParagraphs(block,draft):[];
      if(parsed&&!rest.length&&paragraphKey(parsed)===paragraphKey(after))
        return edits.map(e=>({...e,from:e.from+block.from,to:e.to+block.from}));
    }
  }
  const prior=block.protectedInline?commandSegments(before.content):before.content.map(serialize);
  const current=block.protectedInline?commandSegments(after.content??[]):(after.content??[]).map(serialize);
  const changes=[];
  if(prior.join('')===old&&current.join('')===next){
    // The ends of a selection can be inside distinct formatting commands.
    // Keep both surviving wrappers as anchors even when intervening runs
    // disappear or a paste adds new ones.
    const aligned=(i,j)=>block.protectedInline||prior[i]===current[j]||
      (before.content[i].type==='text'&&after.content[j].type==='text'&&
       JSON.stringify(before.content[i].marks??[])===JSON.stringify(after.content[j].marks??[]));
    let first=0,left=prior.length,right=current.length;
    while(first<left&&first<right&&aligned(first,first))first++;
    while(left>first&&right>first&&aligned(left-1,right-1)){left--;right--;}
    prior.splice(first,left-first,prior.slice(first,left).join(''));
    current.splice(first,right-first,current.slice(first,right).join(''));
    let cursor=0;
    for(const [index,value] of prior.entries()){
      if(value!==current[index]){
        const [hunk]=minimalChange(value,current[index],cursor);
        const patch=patchSpelling(block,next,spelling,false,hunk);
        if(!patch||changes.at(-1)?.to>patch[0].from)return null;
        changes.push(...patch);
      }
      cursor+=value.length;
    }
  }else{
    const patch=patchSpelling(block,next,spelling);
    if(!patch)return null;
    changes.push(...patch);
  }
  for(const change of changes)if(change.insert.includes('\n')){
    change.insert=change.insert.replace(/\r?\n/g,eolAt(block.text??block.raw,block.text?change.from:change.from-block.from));
  }
  const draft=changes.reduceRight((raw,{from,to,insert})=>
    raw.slice(0,from-block.from)+insert+raw.slice(to-block.from),block.raw);
  const parsed=verifyParagraphs(block,draft);
  if(typingGap(after)&&!draft.trim())return changes;
  return parsed.length===1&&paragraphKey(parsed[0])===paragraphKey(after)?changes:null;
}

// After deleting the last surrounding word the same command would normally
// open as a standalone block. Keep its inline identity while still editing it.
function blockOptions({colors,environmentDefinitions,documentClass,engine,macroCommands}){
  return {colors,environmentDefinitions,documentClass,engine,macroCommands};
}
function verifyParagraphs(block,raw){
  const options=blockOptions(block);
  return block.protectedInline?importEditorBlocks(raw,{...options,retainInline:true}):importBlocks(raw,options);
}

// Structural prose edits own only their changed canonical interval. Map its
// endpoints back to author bytes; never serialize untouched top-level blocks.
export function structuralProseDraft(text,before,after,options,base) {
  if([...sourceStructure(text)].some(token=>token.kind==='invalid'))return null;
  const old=before.content,next=after.content,same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  let first=0,left=old.length,right=next.length;
  while(first<left&&first<right&&same(old[first],next[first]))first++;
  while(left>first&&right>first&&same(old[left-1],next[right-1])){left--;right--;}
  if(first===left&&first===right)return null;
  const projection=base??sourceProjection(text,before,options);
  if(!projection)return null;
  // Enter at the end has no right-hand text yet. Anchor it to the
  // actual split, even when adjacent paragraphs are identical.
  const step=options?.transaction?.steps[0];
  if(step?.structure && step.from===step.to && next.length===old.length+1){
    const pos=options.transaction.before.resolve(step.from),i=pos.index(0);
    if(pos.depth===1 && ['paragraph','heading'].includes(old[i]?.type) && next[i]?.type===old[i].type &&
       typingGap(next[i+1]) && pos.parentOffset===pos.parent.content.size &&
       same(old.slice(0,i),next.slice(0,i)) && same(old.slice(i+1),next.slice(i+2)) &&
       (same(old[i],next[i]) || (typingGap(old[i]) && next[i].attrs?.blankLine===true && !next[i].content?.length))){
      const owner=projection.blocks.find(b=>b.index===i&&b.count===1);
      if(owner && (owner.editable||owner.typingGap) && !owner.raw.includes('%')){
        const at=owner.from+owner.raw.trimEnd().length;
        const eol=eolAt(text,at);
        // TeX collapses consecutive \par commands. Give the new line its
        // own strut until the first character replaces it.
        const leftBlank=typingGap(old[i]) && !owner.raw.trim();
        const rightBlank=/^\\par(?=\s|$)/.test(text.slice(at));
        const insert=(leftBlank?'\\strut{}':'')+'\\par'+eol+eol+(rightBlank?'\\strut{}':'');
        const draft=text.slice(0,at)+insert+text.slice(at);
        const projected=sourceProjection(draft,after,options);
        if(projected)return {draft,changes:[{from:at,to:at,insert}],projection:projected};
      }
    }
  }
  // A split and an unrelated edit can share a transaction. Use unique,
  // ordered unchanged blocks as anchors so even an opaque intervening owner
  // never has to participate in the edit. All offsets refer to this source.
  const anchors=[];
  if(left!==right&&left-first>1&&right-first>1){
    const positions=(nodes,end)=>{
      const seen=new Map();
      for(let i=first;i<end;i++){
        const key=JSON.stringify(nodes[i]);
        seen.set(key,seen.has(key)?null:i);
      }
      return seen;
    };
    const prior=positions(old,left),current=positions(next,right);
    for(const [key,i] of prior){
      const j=current.get(key);
      if(i===null||j==null)continue;
      if(anchors.length&&anchors.at(-1)[1]>=j)return null;
      anchors.push([i,j]);
    }
  }
  const changes=[];
  let a=first,b=first;
  for(const [i,j] of [...anchors,[left,right]]){
    if(i!==a||j!==b){
      const edits=proseRangeChanges(projection,old,a,i,next.slice(b,j),options,same);
      if(!edits||(edits.length&&changes.at(-1)?.to>edits[0].from))return null;
      changes.push(...edits);
    }
    a=i+1;b=j+1;
  }
  // A count-compatible projection alone is not evidence of a valid edit:
  // e.g. a misplaced EOL can comment out text and still leave one paragraph.
  const draft=applySourceRanges(text,changes);
  if(draft===null||[...sourceStructure(draft)].some(token=>token.kind==='invalid'))return null;
  const projected=sourceProjection(draft,after,options);
  if(!projected)return null;
  for(const owner of projected.blocks){
    if(!owner.count||owner.index>=right||owner.index+owner.count<=first)continue;
    const expected=next.slice(owner.index,owner.index+owner.count).filter(n=>!typingGap(n));
    if(!expected.length&&owner.emptyOffset===0)continue;
    if(expected.some(n=>n.type!=='paragraph'))continue;
    const imported=verifyParagraphs(owner,owner.raw);
    if(!same(expected.map(paragraphKey),imported.map(paragraphKey)))return null;
  }
  return {draft,changes,projection:projected};
}

function proseRangeChanges(projection,old,first,left,added,options,same){
  const {text}=projection;
  // A replacement may keep the heading or turn it into a paragraph.
  // Verify that change and the deletion of the following prose independently.
  if(left>first+1 && added.length===1 && old[first].type==='heading'){
    const owner=projection.blocks.find(b=>b.index===first && b.count===1);
    if(!owner)return null;
    const heading=headingAt(owner.raw.trim());
    const title=added[0].type==='heading' ? headingTextChanges(owner,added) :
      added[0].type==='paragraph' && heading && !heading.label && heading.short===undefined &&
      owner.raw.trim()===serialize(old[first]).trim() && patchBlock(owner,added);
    const removed=title && proseRangeChanges(projection,old,first+1,left,[],options,same);
    return removed ? [...title,...removed] : null;
  }
  // Enter on the last empty item lifts a paragraph out of the list. Remove
  // only the bare item now, before the next key needs the new insertion point.
  if(left===first+1 && added.length===2 && typingGap(added[1]) &&
     ['orderedList','bulletList'].includes(old[first].type) &&
     old[first].type===added[0].type){
    const owner=projection.blocks.find(b=>b.index===first && b.count===1);
    const edits=owner && structuredChanges(owner,[old[first]],[added[0]]);
    if(edits?.length===1 && !edits[0].insert && text.slice(edits[0].from,edits[0].to).trim()==='\\item')return edits;
  }
  if(left-first===added.length){
    const atoms=n=>(n.content??[]).filter(c=>c.type!=='text'&&c.type!=='hardBreak');
    const marks=n=>new Set((n.content??[]).flatMap(c=>(c.marks??[]).map(mark=>mark.type)));
    const changes=[];
    for(let i=first;i<left;i++){
      const node=added[i-first];
      if(same(old[i],node))continue;
      // Creating formulas and package-dependent styles still goes through
      // their authoring commands, not this local text writeback.
      if(old[i].type!=='paragraph'||node.type!=='paragraph')return null;
      if(!same(atoms(old[i]),atoms(node)))return null;
      const existing=marks(old[i]);
      if([...marks(node)].some(mark=>!existing.has(mark)&&!['bold','italic','underline','code'].includes(mark)))return null;
      const block=projection.blocks.find(b=>b.index===i&&b.count===1);
      if(!block)return null;
      const patch=anchoredProseChanges(block,old[i],node,options?.transaction)??
        mappedProseChanges(block,old[i],node)??markedInlineProseChanges(block,[node]);
      if(!patch)return null;
      changes.push(...patch);
    }
    return changes;
  }
  // Select All + Cut leaves one empty insertion point in ProseMirror.
  if(!added.length || (first===0 && left===old.length && added.length===1 &&
     typingGap(added[0]) && (old.some(n=>n.type==='pageBreak')||
       (old.every(n=>n.type==='paragraph') && projection.blocks.some(b=>b.raw.includes('%')))))){
    const changes=[];
    for(let index=first;index<left;index++){
      const block=projection.blocks.find(b=>b.index===index&&b.count===1);
      if(!block)return null;
      // A cut can span several sheets. Only consume the exact page-break
      // command, never adjacent comments, aliases or unowned source.
      if(old[index].type==='pageBreak' && block.editable && block.raw.trim()===serialize(old[index]).trim()){
        const from=block.from+block.raw.length-block.raw.trimStart().length;
        changes.push({from,to:from+block.raw.trim().length,insert:''});
        continue;
      }
      if(old[index].type!=='paragraph')return null;
      if(old[index].content?.length){
        const body=serialize(old[index]).slice(0,-2);
        const spelling=proseSpelling(block.raw,body,old[index].content);
        if(!spelling||spelling.protectedRanges.some(r=>!r.atom))return null;
        // Leave the previous separator alone. A following blank separator
        // belongs to this deletion; retain comments with their physical EOL.
        const gap=projection.blocks.find(b=>!b.count&&b.from===block.to&&/^(?:\\par)?\s+$/.test(b.raw));
        const to=gap?.to??block.from+block.raw.trimEnd().length;
        changes.push(...preserveComments(text,block.from,to,'',spelling.comments,block.from));
        continue;
      }
      // An empty paragraph may own an indentation directive, but never the
      // comments or surrounding list bytes. Inspect tokens outside comments.
      const local=[...sourceStructure(block.raw)].filter(t=>t.kind==='command'&&
        t.topLevel&&/^\\(?:noindent|indent)$/.test(t.value));
      const blankLine=old[index].attrs?.blankLine;
      const marker=blankLine===true?'\\strut{}':blankLine?'\\vspace{'+blankLine+'\\baselineskip}':'';
      if(marker){
        const from=block.raw.indexOf(marker);
        if(from<0)return null;
        local.push({index:from,end:from+marker.length});
        local.sort((a,b)=>a.index-b.index);
      }
      const remainder=local.reduceRight((s,t)=>s.slice(0,t.index)+s.slice(t.end),block.raw);
      if(remainder.replace(/%[^\r\n]*/g,'').trim())return null;
      changes.push(...local.map(t=>({from:block.from+t.index,to:block.from+t.end,insert:''})));
      const terminator=projection.blocks.find(b=>!b.count && b.from===block.to && /^\\par\s*$/.test(b.raw));
      if(marker && terminator)changes.push({from:terminator.from,to:terminator.to,insert:''});
    }
    return changes;
  }
  if([...old.slice(first,left),...added].some(n=>n.type!=='paragraph'))return null;
  if(first===left){
    // A newly inserted paragraph owns an insertion point, never a neighbor's
    // source spelling or comments. Keep the existing bytes on both sides.
    const following=projection.blocks.find(b=>b.index===first&&b.count===1);
    const at=following?.from??(first===old.length?text.length-parseDocument(text,options).end.length:null);
    if(!Number.isInteger(at))return null;
    const eol=eolAt(text,at),prefix=text.slice(0,at);
    const separator=projection.blocks.find(b=>!b.count&&b.to===at&&/^\\par\s+$/.test(b.raw));
    const gap=prefix.endsWith(eol+eol)?'':prefix.endsWith(eol)?eol:eol+eol;
    const insert=separator?added.map(n=>serialize(n).slice(0,-2)+separator.raw).join(''):
      gap+added.map(serialize).join('').replace(/\r?\n/g,eol);
    return [{from:at,to:at,insert}];
  }
  if(left===first+1){
    const owner=projection.blocks.find(b=>b.index===first&&b.count===1);
    const split=owner&&paragraphSplitChange(projection,owner,old[first],added,options?.transaction?.steps[0]?.structure);
    if(split)return split;
  }
  let canonical='',map=[],protectedRanges=[],comments=[];
  for(let i=first;i<left;i++){
    const block=projection.blocks.find(b=>b.index===i&&b.count===1);
    if(!block)return null;
    const body=serialize(old[i]).slice(0,-2),spelling=proseSpelling(block.raw,body,old[i].content);
    if(!spelling)return null;
    const offsets=Array.from({length:body.length+1},(_,j)=>{
      const offset=spelling.map[spelling.start+j];
      return Number.isInteger(offset)?block.from+offset:null;
    });
    if(i>first){canonical+='\n\n';map.push(null,offsets[0]);}
    for(let j=0;j<offsets.length;j++)map[canonical.length+j]=offsets[j];
    canonical+=body;
    protectedRanges.push(...spelling.protectedRanges.map(r=>({...r,from:block.from+r.from,to:block.from+r.to})));
    comments.push(...spelling.comments.map(r=>({from:block.from+r.from,to:block.from+r.to})));
  }
  const replacement=added.map(n=>serialize(n).slice(0,-2)).join('\n\n');
  const [edit]=minimalChange(canonical,replacement,0),from=map[edit.from],to=map[edit.to];
  if(!Number.isInteger(from)||!Number.isInteger(to)||from>to)return null;
  if(protectedRanges.some(r=>from<r.to&&to>r.from && !(r.atom&&from<=r.from&&to>=r.to)))return null;
  let insert=edit.insert.replace(/\r?\n/g,eolAt(text,from));
  if(needsDelimiter(text,from,insert||text.slice(to)))insert='{}'+insert;
  return preserveComments(text,from,to,insert,comments);
}

// TeX comments consume the line terminator even when the block splitter
// assigns it to the following blank line. Leave those bytes outside edits.
function preserveComments(text,from,to,insert,comments,offset=0){
  const changes=[];
  for(const comment of comments){
    const start=offset+comment.from;
    let end=offset+comment.to;
    if(!/[\r\n]/.test(text[end-1]))end+=/^(?:\r\n?|\n)/.exec(text.slice(end))?.[0].length??0;
    if(start>=to||end<=from)continue;
    if(from>start){from=Math.min(end,to);continue;}
    if(start>from||insert)changes.push({from,to:start,insert});
    insert='';
    from=Math.min(to,end);
  }
  if(from<to||insert)changes.push({from,to,insert});
  return changes;
}

// A structural operation (for example wrapping two paragraphs in a list)
// can have several old owners and a different number of new ones. Fall back
// to replacing just that interval only when *both* directions are provable.
function ownedBlockChange(projection,doc){
  const {text,blocks}=projection;
  if([...sourceStructure(text)].some(token=>token.kind==='invalid'))return null;
  const old=blocks.flatMap(block=>JSON.parse(block.snapshot)),next=doc.content;
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  let start=0,end=old.length,until=next.length;
  while(start<end&&start<until&&same(old[start],next[start]))start++;
  while(start<end&&start<until&&same(old[end-1],next[until-1])){end--;until--;}
  // For pure insertion inside a shared range, both endpoints address the
  // same owner. An insertion between owners has no bytes to replace.
  const owners=blocks.filter(b=>b.count&&b.index<end&&b.index+b.count>start);
  if(!owners.length)return null;
  const first=owners[0],last=owners.at(-1);
  // A trailing caret paragraph can share a source range with its container.
  // Keep the unchanged part of that range in the inverse check.
  const nodes=next.slice(first.index,until+last.index+last.count-end);
  const opaque=n=>n.type==='raw'||n.type==='rawInline'||n.attrs?.environmentSource||
    n.attrs?.customListSource||n.content?.some(opaque);
  const normalized=s=>s.replace(/\r\n?/g,'\n').trim();
  // Wrapping existing paragraphs only adds syntax. Carry the actual item
  // bodies through so that e.g. \emph, comments and CRLF survive the wrap.
  const list=nodes.length===1&&['orderedList','bulletList'].includes(nodes[0].type)?nodes[0]:null;
  const wrap=list?.content?.length===owners.length && owners.every((b,i)=>{
    const item=list.content[i],paragraph=old[b.index];
    return b.count===1 && paragraph.type==='paragraph' && item.content?.length===1 &&
      same(paragraph,item.content[0]) && !typingGap(paragraph);
  });
  let cursor=first.from;
  for(const owner of owners){
    const original=old.slice(owner.index,owner.index+owner.count);
    const canonical=normalized(original.map(sourceBlock).join(''));
    const quote=original.length===1 && original[0].type==='blockquote' &&
      !original[0].attrs?.environmentSource &&
      canonical.replace(/\n\n\\end\{quote\}$/,'\n\\end{quote}')===normalized(owner.raw);
    if((!wrap&&(owner.protectedInline||original.some(opaque)||
        (!quote&&(!owner.editable||normalized(owner.raw)!==canonical))))||
       !/^(?:\s|\\par(?![a-zA-Z]))*$/.test(text.slice(cursor,owner.from)))return null;
    cursor=owner.to;
  }
  if(!wrap&&nodes.some(opaque))return null;
  const eol=eolAt(text,first.from);
  const env=list?.type==='orderedList'?'enumerate':'itemize';
  const body=wrap ? ['\\begin{'+env+'}',...owners.map(b=>'\\item '+b.raw.trim()),'\\end{'+env+'}'].join(eol)
    : nodes.some(node=>node.type==='mathBlock') ? mixedBlockBody(nodes,eol).trim()
    : serialize({type:'doc',content:nodes},{explicitParagraphs:true}).trim().replace(/\r?\n/g,eol);
  const parsed=parseDocument(body,{fragment:true});
  if(!parsed)return null;
  const imported=parsed.blocks.flatMap(raw=>importEditorBlocks(raw,blockOptions(first)));
  const keys=list=>list.filter(n=>!typingGap(n)).map(n=>[n.type,normalized(sourceBlock(n))]);
  if(!same(keys(imported),keys(nodes)))return null;
  const [leading]=blockWhitespace(first.raw),[,trailing]=blockWhitespace(last.raw);
  const replacement=(first.emptyPrefix??leading)+body+(last.emptySuffix??trailing);
  return minimalChange(text.slice(first.from,last.to),replacement,first.from);
}

// A transaction publishes the source and its next set of owners together.
// Project regions supply their own fragment boundaries, including the empty
// insertion points on either side of an \input command.
export function prepareSourceTransaction(projection,doc,{transaction,fragment=false,project,paragraph=-1,snapshot}={}){
  if(!projection)return null;
  const {text}=projection;
  if(paragraph>=0){
    const direct=standaloneParagraphDraft(text,projection,snapshot,transaction.before.toJSON(),doc,paragraph,transaction);
    if(direct?.projection)return direct;
  }
  const changes=richSourceChanges(projection,doc,{editProse:true,transaction});
  if(changes){
    if(!changes.length && projection.count===doc.content.length &&
        projection.blocks.every(b=>JSON.stringify(doc.content.slice(b.index,b.index+b.count))===b.snapshot))
      return {draft:text,changes,projection};
    const ordered=changes.slice().sort((a,b)=>a.from-b.from);
    if(transaction?.getMeta?.('lineae-insert-image')){
      for(const change of ordered)change.insert=change.insert.replace(/\r?\n/g,eolAt(text,change.from));
    }
    const result=publish(ordered);
    if(result)return result;
  }
  const replacement=ownedBlockChange(projection,doc);
  return replacement && publish(replacement);

  function publish(changes){
    const draft=applySourceRanges(text,changes);
    if(draft===null)return null;
    const next=project ? project(draft,doc) : sourceProjection(draft,doc,{fragment});
    return next ? {draft,changes,projection:next} : null;
  }
}

// A column break can own comments while TeX scans for its optional
// priority. Keep them and terminate the final comment before joining text.
function columnBreakComments(source,eol){
  return (source.match(/%[^\r\n]*(?:\r\n?|\n|$)/g)??[])
    .map(c=>/[\r\n]$/.test(c)?c:c+eol).join('');
}

function inlineColumnEdit(source,part,paragraph,index){
  const atom=paragraph.content?.[index];
  if(atom?.type!=='rawInline'||!isColumnBreakSource(atom.attrs.source))return null;
  const raw=source.slice(part.from,part.to);
  const span=inlineSourceRange(raw,paragraph,index);
  if(!span||raw.slice(span.from,span.to)!==atom.attrs.source)return null;
  const from=part.from+span.from,to=part.from+span.to;
  const insert=columnBreakComments(atom.attrs.source,eolAt(source,from));
  return {from,to,insert};
}

// Keep the original spelling of unrelated objects when a paragraph is
// split inside a section. Offsets here belong to the current source, not
// the possibly older multicolumnSource attached to the editor node.
function columnBodyChanges(block,prev,next){
  if(!prev || prev.type!=='multiColumn'||next?.type!==prev.type||block.count!==1)return null;
  const parsed=parseMulticolumn(block.raw);
  if(!parsed)return null;
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  if(same(prev.content,next.content)){
    return columnHeaderEdits(parsed,next.attrs).map(({from,to,value})=>
      ({from:block.from+from,to:block.from+to,insert:value}));
  }
  if(!same(prev.attrs,next.attrs))return null;
  const data=importBlocks(block.raw)[0]?.attrs?.multicolumnSource;
  if(!data||data.nodeCount!==prev.content.length)return null;
  let i=0,end=prev.content.length,until=next.content.length;
  while(i<end&&i<until&&same(prev.content[i],next.content[i]))i++;
  while(end>i&&until>i&&same(prev.content[end-1],next.content[until-1])){end--;until--;}
  // Splitting or joining at a boundary leaves a whole paragraph intact.
  // Include that neighbour so the separator is inserted or removed once.
  if(i===end || i===until){
    if(prev.content[i-1]?.type==='paragraph')i--;
    else if(prev.content[end]?.type==='paragraph'){end++;until++;}
    else return null;
  }
  const first=data.parts.find(p=>p.index===i);
  const last=data.parts.find(p=>p.index+p.count===end);
  if(!first||!last)return null;
  const old=prev.content.slice(i,end),added=next.content.slice(i,until);
  const raw=block.raw.slice(first.from,last.to);
  const from=block.from+first.from;
  const eol=eolAt(block.raw,first.from);
  const spell=nodes=>nodes.map(n=>serialize(n).trim()).join(eol+eol);
  if(!same(protectedCommands(old),protectedCommands(added)))return null;
  const insert=spell(added);
  let edit;
  if(spell(old)===raw.trim()){
    [edit]=minimalChange(raw.trim(),insert,from+blockWhitespace(raw)[0].length);
  }else if(old.length===3 && added.length===1 && old[1].type==='raw' &&
      isColumnBreakSource(old[1].attrs.source) && first.count===1 && last.count===1){
    // Joining across a break owns the separator, not the source spelling
    // of either neighbour (which may include a macro or a comment).
    edit={from:block.from+first.to,to:block.from+last.from,
      insert:columnBreakComments(old[1].attrs.source,eol)};
  }else if(old.length===1 && old[0].type==='paragraph'){
    // Use the ordinary paragraph source map for comments and TeX line
    // joins. Replacing the entire paragraph would discard hidden bytes.
    const previous=serialize(old[0]).slice(0,-2);
    const mapping=proseSpelling(raw,previous,old[0].content);
    // A space before a trailing comment belongs to the paragraph.
    const replacement=added.map(n=>n.type==='paragraph'?serialize(n).slice(0,-2):serialize(n).trim()).join(eol+eol);
    if(mapping && previous!==replacement)edit=patchSpelling({raw,from},replacement,mapping,added.length>1)?.[0];
  }
  if(!edit)return null;
  const check=importBlocks(block.raw.slice(0,edit.from-block.from)+edit.insert+block.raw.slice(edit.to-block.from))[0];
  if(check?.type!=='multiColumn'||check.content.length!==next.content.length||
      spell(check.content.slice(i,until))!==insert)return null;
  return [edit];
}

// A column command changes section boundaries only. Splice the original
// block ranges, including comments and table/figure spellings, verbatim.
function columnChanges(projection,doc,command){
  const {blocks,text}=projection;
  const before=blocks.flatMap(block=>JSON.parse(block.snapshot));
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const changes=[];
  let index=0;
  for(let i=0;i<doc.content.length;i++){
    const node=doc.content[i];
    const prev=before[index];
    if(!prev)return null;
    if(same(node,prev)){index++;continue;}
    if(node.type!=='multiColumn' && prev?.type!=='multiColumn')return null;
    const first=blocks.find(b=>b.index===index && b.count);
    if(!first)return null;
    const eol=eolAt(text,first.from);
    const name=node.attrs?.starred?'multicols*':'multicols';
    if(prev.type==='multiColumn'){
      const parsed=parseMulticolumn(first.raw);
      if(!parsed||first.count!==1)return null;
      if(node.type==='multiColumn'){
        if(command?.section===index){
          const {paragraph,inline}=command;
          const owner=importBlocks(first.raw)[0]?.attrs?.multicolumnSource?.parts
            .find(part=>part.index===paragraph&&part.count===1);
          const edit=owner&&inlineColumnEdit(first.raw,owner,prev.content[paragraph],inline);
          if(!edit)return null;
          const updated=importBlocks(applySourceRanges(first.raw,[edit]))[0];
          if(updated?.type!=='multiColumn'||!updated.content[paragraph]||!node.content[paragraph]||
              serialize(updated.content[paragraph])!==serialize(node.content[paragraph]))return null;
          changes.push({...edit,from:first.from+edit.from,to:first.from+edit.to});
          index++;continue;
        }
        if(!same(prev.content,node.content))return null;
        changes.push(...columnBodyChanges(first,prev,node));
        index++;continue;
      }
      if(parsed.preface!==null)return null;
      // Inline breaks own the following TeX delimiter. Remove exactly those
      // atoms, even if adjacent text runs coalesce when the section is lifted.
      const content=prev.content.filter(n=>n.type!=='raw'||!isColumnBreakSource(n.attrs.source));
      if(!content.length)return null;
      let inner=parsed.body;
      const markers=protectedCommands(content).filter(isColumnBreakSource);
      if(markers.length){
        const data=importBlocks(first.raw)[0]?.attrs?.multicolumnSource;
        if(!data)return null;
        let removed=0;
        for(const part of data.parts.slice().reverse()){
          const [p]=part.nodes;
          if(part.count!==1||p?.type!=='paragraph')continue;
          for(let j=(p.content?.length??0)-1;j>=0;j--){
            const atom=p.content[j];
            if(atom.type!=='rawInline'||!isColumnBreakSource(atom.attrs.source))continue;
            const edit=inlineColumnEdit(first.raw,part,p,j);
            if(!edit)return null;
            inner=inner.slice(0,edit.from-parsed.openTo)+edit.insert+inner.slice(edit.to-parsed.openTo);
            removed++;
          }
        }
        if(removed!==markers.length)return null;
      }
      const body=parseDocument(inner,{fragment:true});
      if(!body)return null;
      const insert=body.blocks.map((b,j)=>{
        if(isColumnBreakSource(b))return columnBreakComments(b,eol);
        return !b.trim() && isColumnBreakSource(body.blocks[j-1])?'':b;
      }).join('').trim();
      const after=doc.content.slice(i,i+content.length);
      if(markers.length){
        const restored=parseDocument(insert,{fragment:true})?.blocks.flatMap(raw=>raw.trim()?importBlocks(raw):[])??[];
        if(restored.length!==after.length||!same(restored.map(n=>serialize(n)),after.map(n=>serialize(n))))return null;
      }else if(!same(content,after))return null;
      changes.push({from:first.from+parsed.openFrom,to:first.from+parsed.closeTo,insert});
      index++;i+=content.length-1;
      continue;
    }
    const count=node.content?.length;
    if(!count||!same(node.content,before.slice(index,index+count)))return null;
    const last=blocks.find(b=>b.count && b.index+b.count===index+count);
    if(!last)return null;
    const from=first.from+blockWhitespace(first.raw)[0].length;
    const to=last.to-blockWhitespace(last.raw)[1].length;
    if(to<=from)return null;
    const body=text.slice(from,to);
    const insert='\\begin{'+name+'}{'+node.attrs.count+'}'+eol+body+eol+'\\end{'+name+'}';
    const [wrapped]=importBlocks(insert);
    if(wrapped?.type!=='multiColumn'||wrapped.content.length!==count)return null;
    changes.push({from,to,insert});
    index+=count;
  }
  return index===before.length && changes.length ? changes:null;
}

export function richSourceChanges(projection, doc, {editProse=false,transaction}={}) {
  if (!projection) return null;
  const command=transaction?.getMeta?.('lineae-columns');
  const columns=command || !transaction && (doc.content.some(n=>n.type==='multiColumn') ||
    projection.blocks.some(b=>b.raw.includes('\\begin{multicols')));
  // Only a verified column operation may remove a column marker. Never
  // bypass protection for another command, including during a lift.
  if(projection.blocks.some(b=>b.protectedInline)){
    const before=projection.blocks.flatMap(b=>b.protectedInline??[]);
    const after=protectedCommands(doc.content);
    if(JSON.stringify(before)!==JSON.stringify(after)){
      const other=items=>JSON.stringify(items.filter(source=>!isColumnBreakSource(source)));
      return columns&&other(before)===other(after)?columnChanges(projection,doc,command):null;
    }
  }
  if(projection.editOrigin?.snapshot===JSON.stringify(doc))
    return minimalChange(projection.text,projection.editOrigin.text,0);
  if(columns){
    const changes=columnChanges(projection,doc,command);
    if(changes)return changes;
  }
  if (doc.content.length !== projection.count) {
    const before = projection.blocks.flatMap(block => JSON.parse(block.snapshot));
    if(editProse){
      const structural=structuralProseDraft(projection.text,{type:'doc',content:before},doc,{fragment:true,transaction},projection);
      if(structural)return structural.changes;
    }
    const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
    let first=0, oldEnd=before.length, newEnd=doc.content.length;
    while(first<oldEnd && first<newEnd && same(before[first],doc.content[first])) first++;
    while(oldEnd>first && newEnd>first && same(before[oldEnd-1],doc.content[newEnd-1])) {oldEnd--;newEnd--;}
    if(editProse&&oldEnd===first+1&&newEnd>first+1){
      const owner=projection.blocks.find(b=>b.count>1&&b.index<=first&&first<b.index+b.count);
      if(owner){
        const delta=newEnd-oldEnd;
        const split=groupedProseChanges(owner,before.slice(owner.index,owner.index+owner.count),
          doc.content.slice(owner.index,owner.index+owner.count+delta),first-owner.index);
        if(split)return split;
      }
    }
    const inserted=doc.content.slice(first,newEnd).filter(node=>!typingGap(node));
    if(inserted.length && before.slice(first,oldEnd).every(typingGap) &&
       inserted.every(node=>node.type==='paragraph' && !node.content?.length && node.attrs?.blankLine)){
      const following=projection.blocks.find(block=>block.index===first && block.count===1);
      const {text}=projection;
      const at=following?.from??(first===before.length?text.length-parseDocument(text,{fragment:true}).end.length:null);
      if(at===null)return null;
      const eol=eolAt(text,at);
      const prefix=following?.emptyPrefix??(/(?:\r?\n)[ \t]*(?:\r?\n)[ \t]*$/.test(text.slice(0,at))?'':eol+eol);
      return [{from:at,to:at,insert:prefix+inserted.map(serialize).join('').replaceAll('\n',eol)}];
    }
    // Removing a display with a trailing source comment collapses its empty
    // afterDisplay node into the paragraph retaining the formula comments.
    // Only the formula-owned bytes change; the trailing comment stays put.
    if(oldEnd===first+2 && newEnd===first+1 && before[first]?.type==='mathBlock' &&
       ((before[first+1]?.attrs?.afterDisplay && typingGap(before[first+1])) ||
        (before[first+1]?.type==='raw' && /^(?:\s*%[^\r\n]*)+\s*$/.test(before[first+1].attrs.source))) &&
       typingGap(doc.content[first])) {
      const owner=projection.blocks.find(block=>block.index===first && block.count===1);
      const preserved=owner && mathBodyChanges(owner,[doc.content[first]]);
      if(preserved)return preserved;
    }
    if(oldEnd===first && before[first]?.type==='paragraph' && doc.content.slice(first,newEnd).every(typingGap)){
      const next=projection.blocks.find(b=>b.index===first && b.count===1);
      if(next){
        const eol=eolAt(projection.text,next.from);
        return [{from:next.from,to:next.from,insert:(eol+eol).repeat(newEnd-first)}];
      }
    }
    const mathOwner=projection.blocks.find(block=>first>=block.index && oldEnd<=block.index+block.count);
    if(mathOwner) {
      const nodes=doc.content.slice(mathOwner.index,mathOwner.index+mathOwner.count+doc.content.length-before.length);
      const preserved=mathBodyChanges(mathOwner,nodes);
      if(preserved)return preserved;
    }
    const block=projection.blocks.find(block=>ownsEditedRange(block,first,oldEnd));
    if (!block) {
      // Grouping owns the selected images and whitespace between them.
      // Never swallow a comment, a protected block or a neighboring image.
      const group=doc.content[first];
      if(newEnd===first+1 && group?.type==='subfigures' && group.content.length===oldEnd-first &&
          group.content.every((image,i)=>before[first+i].type==='documentImage' &&
            image.attrs.path===before[first+i].attrs.path)){
        const owners=projection.blocks.filter(b=>b.count && b.index>=first && b.index<oldEnd);
        if(owners.length!==group.content.length || owners.some((b,i)=>!b.editable || b.count!==1 ||
            /(^|[^\\])%/.test(b.raw) || (i && projection.text.slice(owners[i-1].to,b.from).trim())))return null;
        const {from}=owners[0],{to}=owners.at(-1);
        const raw=projection.text.slice(from,to);
        return patchBlock({from,to,raw,count:owners.length,snapshot:JSON.stringify(before.slice(first,oldEnd)),
          crlf:eolAt(projection.text,from)==='\r\n'},[group]);
      }
      if(oldEnd>=first+2 && newEnd===first+1)return plainParagraphJoin(projection,before.slice(first,oldEnd),doc.content[first],first);
      const owner=oldEnd===first+1 && projection.blocks.find(b=>b.index===first && b.count===1);
      return owner?paragraphSplitChange(projection,owner,before[first],doc.content.slice(first,newEnd)):null;
    }
    const nodes=doc.content.slice(block.index,block.index+block.count+doc.content.length-before.length);
    const gap=displayGapChange(block,nodes,projection.text);
    if(gap)return gap;
    const split=paragraphSplitChange(projection,block,before[block.index],nodes);
    if(split)return split;
    return patchBlock(block,nodes);
  }
  const changes = [];
  for (const block of projection.blocks) {
    const nodes = doc.content.slice(block.index, block.index + block.count);
    if (JSON.stringify(nodes) === block.snapshot) continue;
    const previous=JSON.parse(block.snapshot);
    const [spacing]=previous;
    const [nextSpacing]=nodes;
    const section=columnBodyChanges(block,spacing,nextSpacing);
    if(section){changes.push(...section);continue;}
    if(spacing?.type==='paragraph'&&!spacing.content?.length&&typeof spacing.attrs?.blankLine==='number'&&
        nextSpacing?.type==='paragraph'&&!nextSpacing.content?.length&&typeof nextSpacing.attrs?.blankLine==='number'&&
        JSON.stringify(previous)===JSON.stringify([
          {...nextSpacing,attrs:{...nextSpacing.attrs,blankLine:spacing.attrs.blankLine}},...nodes.slice(1)])){
      const from=block.raw.indexOf('\\vspace{'+spacing.attrs.blankLine+'\\baselineskip}');
      if(from<0)return null;
      const digit=block.from+from+'\\vspace{'.length;
      changes.push({from:digit,to:digit+String(spacing.attrs.blankLine).length,insert:String(nextSpacing.attrs.blankLine)});
      continue;
    }
    if(nodes.length===1&&nodes[0].type==='raw'&&/^\s*\\begin\{picture\}/.test(block.raw)){
      const original=JSON.parse(block.snapshot)[0]?.attrs?.source;
      const unit=kernelPictureUnit(projection.text);
      const offset=block.raw.indexOf(original);
      const change=unit!==null&&offset>=0&&pictureLabelChange(original,nodes[0].attrs.source,unit);
      if(!change)return null;
      changes.push({...change,from:block.from+offset+change.from,to:block.from+offset+change.to});
      continue;
    }
    const gap=displayGapChange(block,nodes,projection.text);
    if(gap){changes.push(...gap);continue;}
    const anchored=editProse&&nodes.length===1?anchoredProseChanges(block,previous[0],nodes[0],transaction):null;
    if(anchored){changes.push(...anchored);continue;}
    const typed=editProse && !block.editable && nodes.length===1
      ?typedProseChange(block,JSON.parse(block.snapshot)[0],nodes[0]):null;
    const prose=!typed&&editProse&&nodes.length===1?mappedProseChanges(block,previous[0],nodes[0]):null;
    const style=nodes.length===1&&previous[0]&&previous[0].type!==nodes[0].type
      ?paragraphWrapperChanges(block,previous[0],nodes[0]):null;
    const grouped=editProse&&nodes.length>1
      ? groupedProseChanges(block,previous,nodes) : null;
    const labelRemoval=previous.some((node,i)=>node.type==='heading'&&node.attrs.label&&
      node.attrs.labelSource?.includes('%')&&nodes[i]?.type==='heading'&&!nodes[i].attrs.label);
    const patch = typed ?? prose ?? grouped ?? style ?? (labelRemoval?headingTextChanges(block,nodes):null) ?? structuredChanges(block,previous,nodes) ?? inlineMathRemovalChanges(block,nodes) ?? mathBodyChanges(block,nodes) ?? plainTableChanges(block,nodes) ?? patchPlainTabular(block,nodes) ?? (block.editable ? patchBlock(block,nodes) :
      headingTextChanges(block,nodes)??commentProseChanges(block,nodes)??inlineMathChanges(block,nodes)??markedInlineProseChanges(block,nodes)??tableFloatAttrChanges(block,nodes)??tikzFigureChanges(block,nodes)??
      theoremParagraphChanges(block,nodes)??containerProseChanges(block,nodes)??patchIsolatedTables(block,nodes));
    if (!patch) return null;
    changes.push(...patch);
  }
  return changes;
}

// A page-break alias, comment, or unknown environment can protect a whole
// source block. Its parsed top-level title arguments still have exact bounds.
// Changing a paragraph's style changes its wrapper, not the title's TeX.
function paragraphWrapperChanges(block,before,after) {
  if(block.count!==1||!before.content?.length)return null;
  const raw=block.raw,canonical=serialize(after).trim();
  const start=raw.length-raw.trimStart().length;
  let edits;
  // A single-item list changes the wrapper only. Preserve the original
  // spelling of the item, including aliases such as \emph and \textsl.
  const list=before.type==='paragraph'?after:before;
  if(['orderedList','bulletList'].includes(list.type)){
    const para=list===after?before:after;
    const item=list.content?.[0];
    if(para.type!=='paragraph'||list.content?.length!==1||item.content?.length!==1||
       paragraphKey(item.content[0])!==paragraphKey(para))return null;
    const name=list.type==='orderedList'?'enumerate':'itemize';
    const end=raw.trimEnd().length;
    if(list===after){
      if(!proseSpelling(raw,serialize(para).slice(0,-2),para.content))return null;
      const eol=eolAt(block.text??raw,block.text?block.from:start);
      edits=[{from:start,to:start,insert:'\\begin{'+name+'}'+eol+'\\item '},
        {from:end,to:end,insert:eol+'\\end{'+name+'}'}];
    }else{
      const open=/^\\begin\{(enumerate|itemize)\}\s*\\item(?![a-zA-Z])\s*/.exec(raw.trim());
      const close=/\s*\\end\{(enumerate|itemize)\}$/.exec(raw.trim());
      if(open?.[1]!==name||close?.[1]!==name||open[0].length>=close.index)return null;
      edits=[{from:start,to:start+open[0].length,insert:''},{from:start+close.index,to:end,insert:''}];
    }
  }else if(JSON.stringify(before.content)!==JSON.stringify(after.content))return null;
  else if(before.type==='paragraph'&&after.type==='heading'){
    const title=(before.content??[]).map(serialize).join('');
    if(title!==serialize(before).slice(0,-2))return null;
    const heading=headingAt(canonical),spelling=proseSpelling(raw,title,before.content);
    if(!heading||heading.label||heading.title!==title||!spelling)return null;
    const from=spelling.map[spelling.start],end=spelling.start+title.length;
    const comment=spelling.comments.find(c=>c.offset===end);
    const to=comment?.to??spelling.map[end];
    if(!Number.isInteger(from)||!Number.isInteger(to)||from>=to)return null;
    // Keep a final comment inside the group. Its line terminator must
    // precede the closing brace, even if the next block owns the EOL.
    const close=comment&&!/[\r\n]/.test(raw[to-1])?eolAt(block.text,block.from+to)+'}':'}';
    edits=[{from,to:from,insert:canonical.slice(0,heading.titleFrom)},{from:to,to,insert:close}];
  }else if(before.type==='heading'&&after.type==='paragraph'){
    const heading=headingAt(raw,start);
    if(!heading||heading.label||heading.short!==undefined||raw.slice(start,heading.titleFrom).includes('%'))return null;
    const close=heading.titleFrom+heading.title.length;
    edits=[{from:start,to:heading.titleFrom,insert:''},{from:close,to:close+1,insert:''}];
  }else return null;
  const candidate=applySourceRanges(raw,edits);
  if(candidate===null)return null;
  const [verified,...rest]=importEditorBlocks(candidate,{colors:block.colors,macroCommands:block.macroCommands});
  if(rest.length||verified?.type!==after.type||serialize(verified).trim()!==canonical)return null;
  return edits.map(({from,to,insert})=>({from:block.from+from,to:block.from+to,insert}));
}

function headingTextChanges(block,nodes){
  if(!nodes.some(node=>node.type==='heading'))return null;
  const before=JSON.parse(block.snapshot);
  if(before.length!==nodes.length)return null;
  const headings=[];
  for(const token of sourceStructure(block.raw)){
    if(!token.topLevel||token.kind!=='command')continue;
    const span=headingAt(block.raw,token.index);
    if(!span)continue;
    const command=block.raw.slice(token.index,span.end),[imported]=importEditorBlocks(command,{macroCommands:block.macroCommands});
    if(imported?.type==='heading')headings.push({span,command,start:token.index,imported});
  }
  const changes=[];
  let ordinal=0;
  for(const [i,old] of before.entries()){
    const node=nodes[i],changed=JSON.stringify(old)!==JSON.stringify(node);
    if(old.type!=='heading'){
      if(changed)return null;
      continue;
    }
    const owner=headings[ordinal++];
    if(!owner||serialize(owner.imported)!==serialize(old))return null;
    if(!changed)continue;
    if(node.type!=='heading')return null;
    if(JSON.stringify(node.attrs)!==JSON.stringify(old.attrs)){
      const {shortTitle,label,numbered}=node.attrs;
      const clear=old.attrs.label&&!label&&node.attrs.labelSource===null;
      if(JSON.stringify({...old.attrs,shortTitle,label,numbered,...(clear?{labelSource:null}:{})})!==JSON.stringify(node.attrs)||
         JSON.stringify(old.content)!==JSON.stringify(node.content))return null;
      // Prove the exact shell, independently of how inline content was
      // projected. Never reserialize an unrelated long title to change a key.
      const {span,start,command}=owner;
      const offset=span.titleFrom-start;
      const raw=command.slice(0,offset)+command.slice(offset+span.title.length);
      if(serialize({...old,content:[]}).trim()!==raw)return null;
      const shell=serialize({...node,content:[]}).trim(),parsed=headingAt(shell);
      if(!parsed||parsed.title||parsed.end!==shell.length)return null;
      const updated=shell.slice(0,parsed.titleFrom)+span.title+shell.slice(parsed.titleFrom);
      const verified=importEditorBlocks(updated,{macroCommands:block.macroCommands});
      if(verified.length!==1||serialize(verified[0])!==serialize(node))return null;
      // A removed label no longer has a PM owner, but its source comments
      // remain in place, outside the re-imported command.
      const comments=old.attrs.label&&!label&&span.labelSource?.includes('%')
        ? mathSourceComments(span.labelSource).trimEnd() : '';
      changes.push(...minimalChange(command,updated+comments,block.from+start));
      continue;
    }
    const previous=(old.content??[]).map(serialize).join(''),next=(node.content??[]).map(serialize).join('');
    const {span}=owner,[edit]=minimalChange(previous,next,0);
    let offset=edit.from;
    if(span.title!==previous){
      const suffix=previous.slice(edit.from);
      if(!span.title.endsWith(suffix))return null;
      offset=span.title.length-suffix.length;
    }
    const from=span.titleFrom+offset,to=from+(edit.to-edit.from);
    let insert=edit.insert;
    // An imported control word can omit its delimiter at the end of a title.
    // Terminate that word before adding letters, including CJK letters under
    // Unicode TeX, without rewriting the preceding logo or any other markup.
    const control=offset===span.title.length && span.title.match(/(?:^|[^\\])(?:\\\\)*\\([A-Za-z]+)$/);
    if(control && /^\p{L}/u.test(insert) && Object.hasOwn(textCommands,control[1]))insert='{}'+insert;
    const updated=block.raw.slice(owner.start,from)+insert+block.raw.slice(to,span.end);
    const verified=importEditorBlocks(updated,{macroCommands:block.macroCommands});
    if(verified.length!==1||serialize(verified[0])!==serialize(node))return null;
    changes.push({from:block.from+from,to:block.from+to,insert});
  }
  return ordinal===headings.length&&changes.length?changes:null;
}

// Comments are invisible to the AST but must survive edits of the visible
// text. Patch the comment-stripped source and re-map offsets; the final
// re-import check refuses anything that does not round-trip exactly.
function commentProseChanges(block,nodes){
  const [before]=JSON.parse(block.snapshot),[after]=nodes;
  if(block.count!==1||nodes.length!==1||before?.type!=='paragraph'||after?.type!=='paragraph'||
     JSON.stringify(before.attrs)!==JSON.stringify(after.attrs)||
     before.content?.length!==after.content?.length||!before.content?.length||
     !block.raw.includes('%'))return null;
  let index=-1;
  for(let i=0;i<before.content.length;i++){
    if(JSON.stringify(before.content[i])===JSON.stringify(after.content[i]))continue;
    if(index>=0||before.content[i].type!=='text'||after.content[i].type!=='text'||
       JSON.stringify(before.content[i].marks??[])!==JSON.stringify(after.content[i].marks??[]))return null;
    index=i;
  }
  if(index<0)return null;
  const oldText=before.content[index].text,nextText=after.content[index].text;
  let prefix=0,suffix=0;
  while(prefix<oldText.length&&prefix<nextText.length&&oldText[prefix]===nextText[prefix])prefix++;
  while(suffix<oldText.length-prefix&&suffix<nextText.length-prefix&&
        oldText[oldText.length-1-suffix]===nextText[nextText.length-1-suffix])suffix++;
  const oldSeg=oldText.slice(prefix,oldText.length-suffix);
  const newSeg=nextText.slice(prefix,nextText.length-suffix);
  // Trailing spaces before a comment are separators, not content: keep the
  // original run in place and diff only the core. A pure insertion (empty
  // oldSeg) is a valid typing edit at the anchored position.
  const core=oldSeg.replace(/[ \t]+$/,'');
  const replace=newSeg.replace(/[ \t]+$/,'');
  if(!core && !replace)return null;
  // The unchanged prefix anchors the (possibly single-character) core so a
  // word edit cannot match the wrong occurrence.
  const needle=oldText.slice(0,oldText.length-suffix);
  // An empty string also matches after the last source byte, so it cannot
  // serve as an anchor for the repeated-occurrence search below.
  if(!needle)return null;
  const leading=block.raw.length-block.raw.trimStart().length;
  const trimmed=block.raw.trim();
  const commentPattern=/%[^\r\n]*(?:\r\n|\r|\n)?[ \t]*/g;
  const stripped=trimmed.replace(commentPattern,'');
  const [restoredBefore]=importBlocks(stripped);
  if(!restoredBefore||serialize(restoredBefore).trim()!==serialize(before).trim())return null;
  let at=-1,count=0,pos=stripped.indexOf(needle);
  while(pos>=0){count++;at=pos;pos=stripped.indexOf(needle,pos+1);}
  if(count!==1)return null;
  const coreAt=at+prefix;
  const comments=[],commentRe=/%[^\r\n]*(?:\r\n|\r|\n)?[ \t]*/g;
  let comment;
  while((comment=commentRe.exec(trimmed)))comments.push([comment.index,comment.index+comment[0].length]);
  const map=new Array(stripped.length+1);
  { let si=0,ci=0;
    for(let ti=0;ti<trimmed.length&&si<stripped.length;){
      if(ci<comments.length&&ti===comments[ci][0]){ti=comments[ci][1];ci++;}
      else map[si++]=ti++;
    }
    // The tail of trimmed may be pure comments: the boundary right after the
    // last visible character must map to the comment start, not its end.
    map.fill(si>0?map[si-1]+1:0,si);
  }
  const rawChanges=minimalChange(core,replace,coreAt).map(change=>({
    from:leading+map[change.from],to:leading+map[change.to],insert:change.insert}));
  // A deletion spanning comment bytes would silently erase them: the AST
  // cannot see the loss, so refuse before applying.
  if(rawChanges.some(change=>change.from<change.to &&
      comments.some(([c0,c1])=>change.from<c1+leading && change.to>c0+leading)))return null;
  const draft=rawChanges.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),block.raw);
  const [restoredAfter]=importBlocks(draft);
  return restoredAfter&&serialize(restoredAfter).trim()===serialize(after).trim()
    ? rawChanges.map(change=>({...change,from:change.from+block.from,to:change.to+block.from})) : null;
}

function typedProseChange(block,before,after) {
  if(block.count!==1 || before?.type!=='paragraph' || after?.type!=='paragraph' ||
      JSON.stringify(before.attrs)!==JSON.stringify(after.attrs) || !before.content?.length)return null;
  const old=before.content,next=after.content??[];
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  let first=0,left=old.length,right=next.length;
  while(first<left && first<right && same(old[first],next[first]))first++;
  while(first<left && first<right && same(old[left-1],next[right-1])){left--;right--;}
  const changed=[...old.slice(first,left),...next.slice(first,right)];
  if(!changed.length)return null;
  // Keeping a typed space in its own run can split a text node in two.
  // Verify that all affected text still has the same author formatting.
  const formatting=node=>(node.marks??[]).filter(mark=>mark.type!=='typedSpace');
  const marks=formatting(changed[0]);
  if(changed.some(node=>node.type!=='text'||!same(formatting(node),marks)))return null;
  const previous=serialize(before).slice(0,-2);
  // The importer trims outer source trivia before interpreting comments.
  // A tab between two comments is real rich content. An identical indent
  // before the first comment is source trivia and must not own its edit.
  const trimmed=!previous.trim() && block.raw.includes('%');
  const raw=trimmed?block.raw.trim():block.raw;
  const from=trimmed?block.from+block.raw.length-block.raw.trimStart().length:block.from;
  const spelling=proseSpelling(raw,previous,before.content);
  return spelling?patchSpelling({raw,from},serialize(after).slice(0,-2),spelling):null;
}

// Enter is an authored separator. A TeX import discards horizontal space at
// paragraph edges, so re-importing the joined result cannot prove this edit.
// Verify the original bytes and both inline halves before inserting the break.
function paragraphSplitChange(projection,block,original,parts,explicit=false) {
  if(block.count!==1 || parts.length<2 || original?.type!=='paragraph' ||
      block.snapshot!==JSON.stringify([original]))return null;
  const splitByDisplay=parts.length===3 && parts[0].type==='paragraph' &&
    parts[1].type==='mathBlock' && parts[2].type==='paragraph';
  if(!splitByDisplay && parts.some(node=>node.type!=='paragraph'))return null;
  const joined=[];
  for(const part of parts.filter(node=>node.type==='paragraph'))for(const child of part.content??[]){
    const last=joined.at(-1);
    if(child.type==='text' && last?.type==='text' && JSON.stringify(last.marks)===JSON.stringify(child.marks)){
      joined[joined.length-1]={...last,text:last.text+child.text};
    }else joined.push(child);
  }
  if(JSON.stringify(original.content??[])!==JSON.stringify(joined))return null;
  let previous=serialize(original).slice(0,-2);
  if(!previous.trim())return null;
  const eol=eolAt(projection.text,block.from);
  let replacement;
  if(splitByDisplay){
    const [before,display,after]=parts;
    const body=displayBlockBody(display,eol);
    const head=serialize(before).slice(0,-2),tail=serialize(after).slice(0,-2);
    replacement=(head?head+eol:'')+body+(tail?eol+eol+tail:'');
  }else{
    replacement=parts.map(node=>serialize(node).slice(0,-2)).join((!explicit?'':'\\par')+eol+eol);
  }
  const spelling=block.spelling;
  if(spelling?.unicode && spelling.canonicalBody===previous)return patchSpelling(block,replacement,spelling);
  if(spelling?.canonical && previous.startsWith(spelling.canonical) && replacement.startsWith(spelling.canonical)){
    previous=spelling.original+previous.slice(spelling.canonical.length);
    replacement=spelling.original+replacement.slice(spelling.canonical.length);
  }
  const at=block.raw.indexOf(previous);
  if(at>=0 && !block.raw.slice(0,at).trim() && !block.raw.slice(at+previous.length).trim())
    return minimalChange(previous,replacement,block.from+at);
  const mapped=proseSpelling(block.raw,previous,original.content);
  return mapped?patchSpelling(block,replacement,mapped,true):scopedProseChange(block,original,parts);
}

// Imported tabular rows may have extra space before their terminators.
// Map the serializer's single edit to original offsets, retaining row trivia
// and line endings. Decline any spelling whose ownership we cannot prove.
function patchPlainTabular(block, nodes) {
  if (nodes.length !== 1 || !nodes[0].attrs?.atomicTabular) return null;
  const [before] = JSON.parse(block.snapshot);
  if (!before?.attrs?.atomicTabular) return null;
  const oldBody = serialize(before).trim();
  const newBody = serialize(nodes[0]).trim();
  const raw = block.raw.trim();
  const [change] = minimalChange(oldBody, newBody, 0);
  // A replacement spanning multiple rows has multiple owners. Leave that
  // operation to the existing structural writeback.
  if (change.insert && oldBody.slice(change.from,change.to).includes('\n')) return null;
  const offsets = [0];
  let i = 0;
  for (const token of raw.matchAll(/[ \t]+(?=\\\\[ \t]*(?:\r?\n|$))|\r\n|[\s\S]/g)) {
    const value = token[0];
    const canonical = /^[ \t]+$/.test(value) && raw.startsWith('\\\\', token.index + value.length)
      ? /^[ \t]+(?=\\\\)/.exec(oldBody.slice(i))?.[0]
      : value === '\r\n' ? '\n' : value;
    if (!canonical || !oldBody.startsWith(canonical, i)) return null;
    i += canonical.length;
    offsets[i] = token.index + value.length;
  }
  const from = offsets[change.from], to = offsets[change.to];
  if (i !== oldBody.length || from === undefined || to === undefined) return null;
  const start = block.from + block.raw.indexOf(raw);
  const eol = eolAt(block.text ?? raw, start + from);
  const insert = change.insert.replaceAll('\n', eol);
  const updated = raw.slice(0, from) + insert + raw.slice(to);
  const imported = importBlocks(updated);
  if (imported.length !== 1 || serialize(imported[0]).trim() !== newBody) return null;
  return [{from:start+from, to:start+to, insert}];
}

export function matchesParagraphGap(source,nodes) {
  if(!nodes.length)return /^[ \t]*\r?\n[ \t]*\r?\n\s*$/.test(source);
  if(source.includes('%')||nodes.some(node=>node.type!=='mathBlock'))return false;
  const parsed=parseDocument(source,{fragment:true})?.blocks.flatMap(raw=>importBlocks(raw));
  return parsed?.length===nodes.length&&parsed.every((node,index)=>node.type==='mathBlock'&&
    serialize(node)===serialize(nodes[index]));
}

function plainParagraphJoin(projection,selected,joined,index) {
  const left=selected[0],right=selected.at(-1);
  const nodes=[left,right,joined];
  if(nodes.some(node=>node?.type!=='paragraph'||node.content?.length!==1||
    node.content[0].type!=='text'||node.content[0].marks?.length))return null;
  const a=left.content[0].text,b=right.content[0].text;
  if(JSON.stringify({...joined,content:left.content})!==JSON.stringify(left))return null;
  const owners=[0,selected.length-1].map(offset=>projection.blocks.find(block=>
    block.index===index+offset&&block.count===1&&block.editable));
  const [first,last]=owners;
  if(first?.raw.trim()!==a||last?.raw.trim()!==b)return null;
  const from=first.from+first.raw.trimEnd().length,to=last.to-last.raw.trimStart().length;
  const gap=projection.text.slice(from,to),replacement=serialize(joined).slice(0,-2);
  if(!matchesParagraphGap(gap,selected.slice(1,-1))||
     importBlocks(replacement).map(serialize).join('')!==serialize(joined))return null;
  return minimalChange(a+gap+b,replacement,from-a.length);
}

// Preserve the author's surrounding source when the only edit is one appended
// or inserted inline math atom. Serialize the atom itself so live MathLive
// placeholders never acquire a spelling in the saved document.
export function standaloneInlineInsertionSource(projection,before,after) {
  if(!projection || before.content.length!==after.content.length ||
      JSON.stringify(before.attrs)!==JSON.stringify(after.attrs))return null;
  const index=after.content.findIndex((node,i)=>JSON.stringify(node)!==JSON.stringify(before.content[i]));
  const original=before.content[index], edited=after.content[index];
  if(original?.type!=='paragraph' || edited?.type!=='paragraph')return null;
  const oldCount=original.content?.filter(node=>node.type==='math').length??0;
  const fields=edited.content?.filter(node=>node.type==='math')??[];
  if(fields.length!==oldCount+1)return null;
  const patches=richSourceChanges(projection,after);
  if(patches?.length!==1)return null;
  const [{from,to,insert}]=patches;
  if(from!==to || !fields.some(node=>serialize(node)===insert))return null;
  return projection.text.slice(0,from)+insert+projection.text.slice(to);
}

// The plain rich view normally serializes structural changes. A formula-only
// edit has a verified source range, so it must not reformat neighboring text.
export function standaloneMathChanges(projection,doc) {
  if(!projection||doc.content.length!==projection.count)return null;
  const changes=[];
  for(const block of projection.blocks){
    const nodes=doc.content.slice(block.index,block.index+block.count);
    if(JSON.stringify(nodes)===block.snapshot)continue;
    const patch=mathBodyChanges(block,nodes)??inlineMathChanges(block,nodes)??markedInlineProseChanges(block,nodes)??plainTableChanges(block,nodes)??tableFloatAttrChanges(block,nodes)??
      tikzFigureChanges(block,nodes)??containerProseChanges(block,nodes);
    if(!patch)return null;
    changes.push(...patch);
  }
  return changes;
}

function tikzFigureChanges(block,nodes) {
  if(!block.tikz)return null;
  const before=JSON.parse(block.snapshot),original=before[0];
  if(nodes.length!==before.length||nodes[0]?.type!==original.type)return null;
  const restored=structuredClone(nodes),[updated]=restored,patches=[];
  for(const range of tikzDrawingRanges(block.raw,original)){
    const child=range.child===null?updated:updated.content?.[range.child];
    const drawing=block.raw.slice(range.from,range.to),next=child?.attrs?.tikzSource;
    if(drawing===next)continue;
    if(typeof next!=='string')return null;
    const [newRange]=tikzDrawingRanges(next);
    if(newRange?.from!==0||newRange.to!==next.length||newRange.child!==null)return null;
    patches.push(...minimalChange(drawing,next,block.from+range.from));
    child.attrs.tikzSource=drawing;
  }
  return patches.length&&JSON.stringify(restored)===block.snapshot?patches:null;
}

function plainTableChanges(block,nodes) {
  if(nodes[0]?.type!=='table')return null;
  const previous=JSON.parse(block.snapshot);
  const [before]=previous,[after]=nodes;
  if(before?.type!=='table'||after?.type!=='table'||nodes.length!==previous.length)return null;
  const cells=tableCellRanges(block.raw,{compact:true});
  if(!cells)return null;
  // A shortstack and a merged cell can have identical paragraph nodes.
  // A column-only change owns the preamble, never that cell's spelling.
  const columns=before.attrs.columns,next=after.attrs.columns;
  if(columns&&next&&columns!==next&&cells.some(cell=>cell.text.startsWith('\\shortstack{'))&&
      JSON.stringify(previous.slice(1))===JSON.stringify(nodes.slice(1))){
    const start=/\\begin\{tabular\}\s*\{/.exec(block.raw);
    const from=start&&start.index+start[0].length;
    if(start&&block.raw.startsWith(columns+'}',from)){
      const candidate=block.raw.slice(0,from)+next+block.raw.slice(from+columns.length);
      const [parsed,...rest]=importEditorBlocks(candidate,blockOptions(block));
      if(!rest.length&&parsed?.type==='table'&&parsed.attrs.columns===next&&serialize(parsed)===serialize(after))
        return minimalChange(columns,next,block.from+from);
    }
  }
  const restored=structuredClone(nodes);
  const patches=[];
  function read(cell) {
    const [paragraph]=cell?.content??[];
    if(cell?.content?.length!==1||paragraph.type!=='paragraph')return null;
    const content=paragraph.content??[];
    if(content.some(node=>node.type!=='text'||node.marks?.length))return null;
    return content.map(node=>node.text).join('');
  }
  function patchInlineMath(text,oldCell,nextCell,offset) {
    const [token]=[...sourceStructure(text)];
    const old=oldCell?.content?.[0]?.content;
    const next=nextCell?.content?.[0]?.content;
    if(token?.kind!=='inlineMath'||token.index!==0||token.end!==text.length||
      oldCell?.content?.length!==1||nextCell?.content?.length!==1||old?.length!==1||next?.length!==1||
      old[0].type!=='math'||next[0].type!=='math'||inlineMathBody(old[0].attrs.latex,token.delimiter)!==token.latex||typeof next[0].attrs.latex!=='string')return null;
    const previous={...next[0],attrs:{...next[0].attrs,latex:old[0].attrs.latex}};
    if(JSON.stringify(previous)!==JSON.stringify(old[0]))return null;
    return minimalChange(token.latex,inlineMathBody(next[0].attrs.latex,token.delimiter),offset+token.delimiter.length);
  }
  for(const {row,column,text,offset} of cells){
    const oldCell=before.content[row]?.content?.[column];
    const nextCell=after.content[row]?.content?.[column];
    if(JSON.stringify(oldCell)===JSON.stringify(nextCell))continue;
    const next=read(nextCell), at=block.from+offset;
    const paragraph=oldCell?.content?.length===1&&nextCell?.content?.length===1&&oldCell.content[0];
    const updated=paragraph?[nextCell.content[0]]:null;
    const region=paragraph?{...blockOptions(block),raw:text,from:at,count:1,snapshot:JSON.stringify([paragraph]),
      protectedInline:protectedCommands([paragraph]).length>0}:null;
    // Only plain tabular (bare or floated) owns all the inline source.
    // Package-specific cells may have a separately protected prefix/ending.
    const tabular=before.attrs.atomicTabular||before.attrs.floatSource?.tabularLength;
    if(tabular && (oldCell?.content?.length>1||nextCell?.content?.length>1) &&
       oldCell?.content?.every(n=>n.type==='paragraph')&&nextCell?.content?.every(n=>n.type==='paragraph')&&
       serialize(oldCell,{stackCell:text.startsWith('\\shortstack{')})===text){
      // A local split owns only this cell. Preserve the physical paragraphs
      // of an existing merge when editing its text or splitting the span.
      const options={stackCell:text.startsWith('\\shortstack{')||nextCell.content.length>oldCell.content.length};
      const replacement=serialize(nextCell,options);
      const candidate=block.raw.slice(0,offset)+replacement+block.raw.slice(offset+text.length);
      const [table]=importEditorBlocks(candidate,blockOptions(block));
      const cell=table?.content?.[row]?.content?.[column];
      if(!cell||cell.content?.length!==nextCell.content.length||serialize(cell,options)!==replacement)return null;
      patches.push(...minimalChange(text,replacement,at));
      restored[0].content[row].content[column].content=oldCell.content;
      continue;
    }
    const patch=read(oldCell)===text&&next!==null&&!/[\\{}$%&#_^~\r\n]/.test(next)&&next===next.trim()
      ?minimalChange(text,next,at):patchInlineMath(text,oldCell,nextCell,at)??(region&&
        ((tabular?mappedProseChanges(region,paragraph,updated[0]):null)??
          inlineMathChanges(region,updated)??markedInlineProseChanges(region,updated)));
    if(!patch)return null;
    const target=restored[0].content[row].content[column].content[0];
    if(oldCell.content[0].content)target.content=oldCell.content[0].content;
    else delete target.content;
    patches.push(...patch);
  }
  if(!patches.length||JSON.stringify(restored)!==block.snapshot)return null;
  return patches;
}

// Wrapper attribute edits (caption, label, placement, centering, stretch) on a
// float table patch only the wrapper command spans. Regenerating the float from
// the canonical serializer would also reorder wrapper commands and rewrite
// their spelling; and a float whose wrapper cannot be proven safe is refused.
const floatAttrKeys = ['caption','captionEnabled','shortCaption','captionStarred','captionCommand','captionPosition','label','placement','centered','arrayStretch','fontSize'];
function tableFloatAttrChanges(block,nodes) {
  const [before,...previousTail]=JSON.parse(block.snapshot),[after,...nextTail]=nodes;
  // The editor may attach its empty typing paragraph to the terminal table's
  // projection. Caption edits own only the float and leave that tail intact.
  if(!previousTail.every(typingGap)||JSON.stringify(previousTail)!==JSON.stringify(nextTail)||
    before?.type!=='table'||after?.type!=='table'||
    JSON.stringify(before.content)!==JSON.stringify(after.content))return null;
  const float=parseTableFloat(block.raw,{withNote:true});
  if(!float||float.other)return null;
  const changed=floatAttrKeys.filter(key=>before.attrs[key]!==after.attrs[key]);
  if(!changed.length)return null;
  for(const key of Object.keys(before.attrs)) {
    if(floatAttrKeys.includes(key))continue;
    if(JSON.stringify(before.attrs[key])!==JSON.stringify(after.attrs[key]))return null;
  }
  const base=block.from;
  const spans=new Map(float.commands.map(entry=>[entry.command,entry]));
  const edits=[];
  const bodyStart=float.open.length;
  const eolAtHere=offset=>eolAt(block.text??block.raw,base+offset);
  const rawCommand=name=>{
    const span=spans.get(name);
    return span?float.body.slice(span.from,span.to).trimEnd():'';
  };
  const eol=eolAtHere(Math.max(bodyStart-1,0));
  const caption=tableCaptionSource(after.attrs,rawCommand('caption'));
  const label=after.attrs.label!=null?labelSource(rawCommand('label'),after.attrs.label):null;
  const centering=after.attrs.centered?'\\centering'+eolAtHere(Math.max(bodyStart-1,0)):null;
  const stretch=Number.isFinite(after.attrs.arrayStretch)&&after.attrs.arrayStretch!==1
    ?'\\renewcommand{\\arraystretch}{'+after.attrs.arrayStretch+'}'+eolAtHere(Math.max(bodyStart-1,0)):null;
  const sizeText=sizeCommand(after.attrs.fontSize);
  const size=sizeText!=null?sizeText+eolAtHere(Math.max(bodyStart-1,0)):null;
  const bodyLead=/^(?:\r\n|\r|\n)[ \t]*/.exec(float.body)?.[0].length??0;
  const anchor=()=>bodyStart+(spans.get('centering')?.to??bodyLead);
  const inserts=new Map();
  const replace=(command,next,at=anchor())=>{
    const span=spans.get(command);
    if(span){
      const existing=block.raw.slice(bodyStart+span.from,bodyStart+span.to);
      // Keep the author's trailing EOL spelling. A caption immediately followed
      // by \label on the same line must not gain a newline just because the
      // canonical replacement spells its own separator. A removed command also
      // removes its own line ending.
      if(next==null){
        if(existing)edits.push({from:bodyStart+span.from,to:bodyStart+span.to,insert:''});
      }else{
        const core=value=>String(value??'').replace(/[ \t]*(?:\r\n|\r|\n)?$/,'');
        const existingCore=core(existing),tail=existing.slice(existingCore.length);
        const adjusted=core(next)+tail;
        if(existing!==adjusted)edits.push({from:bodyStart+span.from,to:bodyStart+span.to,insert:adjusted});
      }
    }else if(next){
      inserts.set(at,[...(inserts.get(at)??[]),next]);
    }
  };
  // Canonical wrapper order: \centering, size, stretch, \caption, \label.
  replace('centering',centering);
  // A new size declaration goes immediately before the tabular so the caption
  // keeps its own font, matching the imported spelling.
  replace('size',size,bodyStart+float.body.indexOf('\\begin{tabular}'));
  if(changed.includes('arrayStretch'))replace('arraystretch',stretch);
  replace('caption',caption==null?null:caption+eol);
  const afterCaption=caption!=null&&spans.get('caption');
  replace('label',label==null?null:label+eol,afterCaption?bodyStart+afterCaption.to:anchor());
  for(const [at,list] of inserts)edits.push({from:at,to:at,insert:list.join('')});
  if(float.placementFrom!=null){
    if(after.attrs.placement!=null){
      if(after.attrs.placement!==float.placement)edits.push({from:float.placementFrom,to:float.placementTo,insert:'['+after.attrs.placement+']'});
    }else edits.push({from:float.placementFrom,to:float.placementTo,insert:''});
  }else if(after.attrs.placement!=null){
    const at=float.open.indexOf('}')+1;
    edits.push({from:at,to:at,insert:'['+after.attrs.placement+']'});
  }
  if(!edits.length)return null;
  edits.sort((a,b)=>a.from-b.from);
  if(edits.some((edit,i)=>i&&edit.from<edits[i-1].to))return null;
  const draft=[...edits].sort((a,b)=>b.from-a.from)
    .reduce((value,edit)=>value.slice(0,edit.from)+edit.insert+value.slice(edit.to),block.raw);
  const imported=importBlocks(draft);
  // Import reads an empty caption argument as '' while the editor may spell
  // the same state as null; compare against the spelling the draft produces.
  const emitCaption=caption!==null;
  const afterNorm=emitCaption&&after.attrs.caption==null
    ?{...after,attrs:{...after.attrs,caption:''}}:after;
  // Serialization preserves the saved wrapper's command order, so an
  // insertion (e.g. \centering) makes the draft serialize differently from
  // the edited node. Compare both under the draft's own wrapper instead.
  if(imported.length!==1||imported[0].type!=='table'||!imported[0].attrs?.floatSource)return null;
  const reparented={...afterNorm,attrs:{...afterNorm.attrs,floatSource:imported[0].attrs.floatSource}};
  if(serialize(imported[0])!==serialize(reparented))return null;
  return edits.map(edit=>({from:base+edit.from,to:base+edit.to,insert:edit.insert}));
}

function algorithmicNodeChanges(blockFrom, before, after,
  sourceKey = 'algorithmicSource', environment = 'algorithmic') {
  const saved = before?.attrs?.[sourceKey];
  if (!saved || before?.type !== 'blockquote' || after?.type !== 'blockquote' ||
      after.attrs?.latexEnvironment !== environment) return null;
  if (JSON.stringify(before.attrs) !== JSON.stringify(after.attrs)) return null;
  if (!saved.lines?.length) return null;
  if ((before.content ?? []).length !== saved.lines.length ||
      (after.content ?? []).length !== saved.lines.length) return null;
  const changes = [];
  for (let index = 0; index < saved.lines.length; index++) {
    const line = saved.lines[index];
    const beforeLine = before.content[index], afterLine = after.content[index];
    if (JSON.stringify(beforeLine) === JSON.stringify(afterLine)) continue;
    if (beforeLine?.type !== 'paragraph' || afterLine?.type !== 'paragraph' ||
        JSON.stringify(beforeLine.attrs) !== JSON.stringify(afterLine.attrs)) return null;
    const beforeNodes = beforeLine.content ?? [];
    const afterNodes = afterLine.content ?? [];
    const originalCount = line.parts.reduce((count, part) =>
      count + (Number.isInteger(part.nodeFrom) && Number.isInteger(part.nodeTo)
        ? part.nodeTo - part.nodeFrom : 0), 0);
    if (beforeNodes.length !== originalCount || afterNodes.length !== originalCount) return null;
    let partOffset = line.from;
    for (const part of line.parts) {
      const partLength = part.raw.length;
      if (part.kind === 'source') {
        partOffset += partLength;
        continue;
      }
      const oldNodes = beforeNodes.slice(part.nodeFrom, part.nodeTo);
      const newNodes = afterNodes.slice(part.nodeFrom, part.nodeTo);
      const oldSerialized = oldNodes.map(node => serialize(node)).join('');
      const newSerialized = newNodes.map(node => serialize(node)).join('');
      if (part.kind === 'literal') {
        if (oldSerialized !== newSerialized) return null;
        partOffset += partLength;
        continue;
      }
      if (oldSerialized !== newSerialized) {
        const partBlock = {raw: part.raw, from: blockFrom + partOffset, count: 1,
          snapshot: JSON.stringify([{type: 'paragraph', attrs: {}, content: oldNodes}])};
        const mathEdits = inlineMathChanges(partBlock,
          [{type: 'paragraph', attrs: {}, content: newNodes}]);
        if (mathEdits?.length) {
          changes.push(...mathEdits);
          partOffset += partLength;
          continue;
        }
        const spelling = proseSpelling(part.raw, oldSerialized, oldNodes);
        if (!spelling) return null;
        const edits = patchSpelling({raw: part.raw, from: blockFrom + partOffset}, newSerialized, spelling);
        if (!edits?.length) return null;
        changes.push(...edits);
      }
      partOffset += partLength;
    }
    if (partOffset !== line.to) return null;
  }
  return changes.length ? changes : null;
}

// Explicit TeX paragraph breaks and adjacent layout commands can share one
// source block. Use the importer's exact paragraph spans to protect inline
// atoms while editing the text next to them.
function groupedProseChanges(block,before,after,splitAt=-1) {
  const options={...blockOptions(block),isolateCommands};
  const ranges=new Map();
  const read=()=>importBlocks(block.raw,options,(node,from,to,projection)=>ranges.set(node,{from,to,projection}));
  const matches=(actual,expected)=>actual.length===expected.length &&
    actual.every((node,i)=>node.type===expected[i].type && sourceNodeKey(node)===sourceNodeKey(expected[i]));
  let original=read();
  // Fragment and template consumers can import blocks without class defaults.
  // Infer the original mode only from an exact match of the entire group,
  // then require the edited group to match in that same mode.
  if(!matches(original,before)){
    if(!/^ctex/.test(options.documentClass))return null;
    options.documentClass=undefined;
    ranges.clear();
    original=read();
    if(!matches(original,before))return null;
  }
  const changes=[];
  for(const [i,node] of original.entries()){
    if(splitAt>=0 && i!==splitAt || JSON.stringify(before[i])===JSON.stringify(after[i]))continue;
    const range=ranges.get(node);
    if(!range)return null;
    const region={raw:range.projection?.body??block.raw.slice(range.from,range.to),text:block.text,from:block.from+range.from,count:1,
      ...options,protectedInline:protectedCommands([before[i]]).length>0};
    // A mid-paragraph float is a sibling of the paragraph in Document.
    // Wrapping the text must not turn the float into a list item.
    const list=after[i],floats=range.projection?.floats;
    if(floats?.length && ['orderedList','bulletList'].includes(list?.type)){
      const items=list.content;
      if(items?.length!==1||items[0].content?.length!==1||
         !matches(items[0].content,[before[i]])||!matches(before.slice(i+1),after.slice(i+1)))return null;
      const env=list.type==='orderedList'?'enumerate':'itemize',eol=eolAt(block.text??block.raw,region.from);
      const body=['\\begin{'+env+'}','\\item '+region.raw.trimEnd(),'\\end{'+env+'}',
        ...floats.map(f=>block.raw.slice(range.from+f.from,range.from+f.to))].join(eol);
      const raw=block.raw.slice(range.from,range.to);
      changes.push(...minimalChange(raw,body+blockWhitespace(raw)[1],region.from));
      continue;
    }
    let edits;
    if(i===splitAt){
      region.snapshot=JSON.stringify([before[i]]);
      edits=paragraphSplitChange({text:block.text??block.raw},region,before[i],
        after.slice(i,i+1+after.length-before.length),true);
    }else if(node.type==='paragraph'){
      edits=typedProseChange(region,before[i],after[i])??mappedProseChanges(region,before[i],after[i]);
    }else if(node.type==='table'||node.type==='documentImage'){
      region.snapshot=JSON.stringify([before[i]]);
      edits=plainTableChanges(region,[after[i]])??tableFloatAttrChanges(region,[after[i]])??tikzFigureChanges(region,[after[i]]);
    }
    if(!edits)return null;
    for(const edit of edits){
      // Changes are in the continuous paragraph. Never replace a float's
      // source bytes when the edited range straddles its anchor.
      let from=edit.from,to=edit.to,insert=edit.insert;
      for(const {offset,skip,from:anchor,to:end} of range.projection?.floats??[]){
        if(edit.to<=region.from+offset && edit.from<region.from+offset)break;
        if(edit.from<region.from+offset){
          changes.push({from,to:region.from+anchor,insert});
          from=region.from+end;
          insert='';
        }else from+=skip;
        to+=skip;
      }
      changes.push({from,to,insert});
    }
  }
  const draft=applySourceRanges(block.raw,changes.map(({from,to,insert})=>
    ({from:from-block.from,to:to-block.from,insert})));
  if(draft===null)return null;
  const parsed=splitAt<0&&after.every((n,i)=>n.type===before[i]?.type)?importBlocks(draft,options):
    parseDocument(draft,{fragment:true})?.blocks.flatMap(raw=>importBlocks(raw,options));
  return parsed&&matches(parsed,after)?changes:null;
}

// The structure changes on a join, so the paragraph paths used for
// ordinary text edits no longer match. Require an adjacent pair of plain
// items and prove the resulting list before replacing their separator.
function joinedListItems(block,previous,current){
  const items=previous.content,updated=current.content;
  const ranges=containerParagraphRanges(block.raw,0,block.environmentDefinitions,blockOptions(block));
  const bodies=new Map();
  for(const {from,text,container,path} of ranges){
    if(container===previous.type&&path.length===2&&path[1]===0)bodies.set(path[0],{from,text});
  }
  const index=updated.findIndex((item,i)=>JSON.stringify(item)!==JSON.stringify(items[i]));
  // If the first item survived byte-for-byte, the join may be immediately
  // before the first differing item. Check at most these two boundaries.
  const boundary=index<0?updated.length:index;
  for(const i of [boundary,boundary-1]){
    if(i<0||i>=updated.length)continue;
    const left=bodies.get(i),right=bodies.get(i+1);
    if(!left||!right||items[i].content?.length!==1||items[i+1].content?.length!==1)continue;
    if(plainParagraphText(items[i].content[0])!==left.text||
       plainParagraphText(items[i+1].content[0])!==right.text)continue;
    const gap=block.raw.slice(left.from+left.text.length,right.from);
    if(!/^\s*\\item\s+$/.test(gap))continue;
    const merged=updated[i].content?.map(plainParagraphText);
    if(!merged?.length||merged.length>2||merged.some(text=>!text||/[\\{}$%&#_^~\r\n]/.test(text)))continue;
    const end=right.from+right.text.length;
    const replacement=merged.join(eolAt(block.raw,left.from).repeat(2));
    const draft=block.raw.slice(0,left.from)+replacement+block.raw.slice(end);
    const [parsed,...rest]=verifyParagraphs(block,draft);
    if(!rest.length&&parsed?.type===current.type&&serialize(parsed)===serialize(current))
      return minimalChange(block.raw.slice(left.from,end),replacement,block.from+left.from);
  }
  return null;
}

function containerProseChanges(block,nodes) {
  const [previous]=JSON.parse(block.snapshot);
  const [current]=nodes;
  if(nodes.length!==1||block.count!==1||
     !['theoremBlock','blockquote','orderedList','bulletList','descriptionList','multiColumn'].includes(previous?.type)||
     current?.type!==previous.type)return null;
  if(['orderedList','bulletList'].includes(previous.type)&&
      previous.content?.length===current.content?.length+1)return joinedListItems(block,previous,current);
  const restored=structuredClone(current),changes=[];
  const staleAlgorithmSource=previous?.type==='blockquote'
    ? (previous.attrs?.algorithmicSource?.source ?? previous.attrs?.algorithm2eSource?.source ??
      (String(previous.attrs?.latexEnvironment??'').startsWith('algorithm') ?
        previous.attrs?.environmentSource?.source : null))
    : null;
  if(staleAlgorithmSource&&!block.raw.includes(staleAlgorithmSource)&&
     !block.raw.includes(staleAlgorithmSource.trim())){
    const target=current?.attrs?.algorithmicSource?.source??current?.attrs?.algorithm2eSource?.source??
      (String(current?.attrs?.latexEnvironment??'').startsWith('algorithm') ?
        current?.attrs?.environmentSource?.source : null);
    if(typeof target!=='string'||!target)return null;
    const rawCore=block.raw.trim(),targetCore=target.trim();
    if(!rawCore||!targetCore)return null;
    const at=block.raw.indexOf(rawCore);
    if(at<0)return null;
    const edits=minimalChange(rawCore,targetCore,block.from+at);
    if(edits.some(edit=>edit.from<block.from||edit.to<edit.from||edit.to>block.to))return null;
    return edits;
  }
  for(const [key,environment] of [['algorithmicSource','algorithmic'],['algorithm2eSource','algorithm2e']]){
    if(previous?.type!=='blockquote'||!previous.attrs?.[key])continue;
    const source=previous.attrs[key].source;
    const offset=block.raw.indexOf(source);
    if(offset<0)return null;
    const edits=algorithmicNodeChanges(block.from+offset,previous,current,key,environment);
    if(!edits)return null;
    restored.content=structuredClone(previous.content);
    if(JSON.stringify(restored)!==JSON.stringify(previous))return null;
    return edits;
  }
  if(previous?.type==='blockquote'&&String(previous.attrs?.latexEnvironment??'').startsWith('algorithm')&&
     previous.attrs?.environmentSource){
    const parts=previous.attrs.environmentSource.parts??[];
    for(let index=0;index<previous.content.length;index++){
      const beforeChild=previous.content[index],afterChild=current.content?.[index];
      if(!beforeChild||!afterChild||JSON.stringify(beforeChild)===JSON.stringify(afterChild))continue;
      if(beforeChild.type!=='blockquote'||
         (!beforeChild.attrs?.algorithmicSource&&!beforeChild.attrs?.algorithm2eSource))continue;
      const part=parts.find(entry=>entry.index===index&&entry.count===1);
      if(!part)return null;
      const sourceKey=beforeChild.attrs?.algorithm2eSource?'algorithm2eSource':'algorithmicSource';
      const environment=sourceKey==='algorithm2eSource'?'algorithm2e':'algorithmic';
      const edits=algorithmicNodeChanges(block.from+part.from,beforeChild,afterChild,
        sourceKey,environment);
      if(!edits)return null;
      changes.push(...edits);
      restored.content[index]=structuredClone(beforeChild);
    }
  }
  const at=(node,path)=>path.reduce((parent,index)=>parent?.content?.[index],node);
  for(const {from,text,container,path} of containerParagraphRanges(block.raw,0,block.environmentDefinitions,{...blockOptions(block),isolateCommands})){
    if(container!==previous.type)continue;
    const before=at(previous,path),after=at(current,path);
    if(JSON.stringify(before)===JSON.stringify(after))continue;
    const next=plainParagraphText(after);
    const start=block.from+from;
    const region={...blockOptions(block),raw:text,from:start,count:1,snapshot:JSON.stringify([before]),
      protectedInline:before&&protectedCommands([before]).length>0};
    const edits=plainParagraphText(before)===text&&next&&next===next.trim()&&!/[\\{}$%&#_^~\r\n]/.test(next)
      ?minimalChange(text,next,start)
      :inlineMathChanges(region,[after])??markedInlineProseChanges(region,[after])??typedProseChange(region,before,after)??mappedProseChanges(region,before,after);
    if(!edits)return null;
    at(restored,path).content=before.content;
    changes.push(...edits);
  }
  if(previous?.type==='blockquote'&&String(previous.attrs?.latexEnvironment??'').startsWith('algorithm')){
    const parts=previous.attrs?.environmentSource?.parts??[];
    for(const part of parts){
      if(part.count!==1||part.protected)continue;
      const before=previous.content?.[part.index],after=current.content?.[part.index];
      if(!before||!after||JSON.stringify(before)===JSON.stringify(after))continue;
      if(before.type!=='mathBlock'||after.type!=='mathBlock'){
        if(before.attrs?.algorithmicSource||after.attrs?.algorithmicSource||
           before.attrs?.algorithm2eSource||after.attrs?.algorithm2eSource)continue;
        return null;
      }
      if(JSON.stringify({...after,attrs:{...after.attrs,latex:before.attrs.latex}})!==JSON.stringify(before))return null;
      const raw=block.raw.slice(part.from,part.to);
      if(raw.trim()!==serialize(before).trim())return null;
      const leading=raw.length-raw.trimStart().length;
      changes.push(...minimalChange(raw.trim(),serialize(after).trim(),block.from+part.from+leading));
      restored.content[part.index]=structuredClone(before);
    }
  }
  if(!changes.length||JSON.stringify(restored)!==JSON.stringify(previous))return null;
  return changes;
}

function theoremParagraphChanges(block,nodes) {
  const [before]=JSON.parse(block.snapshot),[after]=nodes;
  if(block.count!==1||nodes.length!==1||before?.type!=='theoremBlock'||after?.type!=='theoremBlock')return null;
  const delta=after.content?.length-before.content?.length;
  if(Math.abs(delta)!==1)return null;
  const removed=delta>0?1:2,added=delta>0?2:1;
  const paragraphs=plainContainerParagraphs(block.raw,block.environmentDefinitions).filter(({path})=>path.length===1);
  for(const {from,text,container,path:[index]} of paragraphs){
    if(container!=='theoremBlock')continue;
    const last=paragraphs.find(part=>part.path[0]===index+removed-1);
    if(!last)continue;
    const end=last.from+last.text.length;
    const replacementNodes=after.content.slice(index,index+added);
    if(replacementNodes.length!==added||replacementNodes.some(node=>{
      const text=plainParagraphText(node);
      return !text||text!==text.trim();
    }))continue;
    const restored=structuredClone(after);
    restored.content.splice(index,added,...before.content.slice(index,index+removed));
    if(JSON.stringify(restored)!==JSON.stringify(before))continue;
    if(delta<0&&!/^[ \t]*\r?\n[ \t]*\r?\n\s*$/.test(block.raw.slice(from+text.length,last.from)))return null;
    const eol=eolAt(block.text??block.raw,block.from+from);
    const replacement=replacementNodes.map(node=>serialize(node).slice(0,-2)).join(eol+eol);
    const draft=block.raw.slice(0,from)+replacement+block.raw.slice(end);
    if(importBlocks(draft).map(serialize).join('')!==serialize(after))return null;
    return minimalChange(block.raw.slice(from,end),replacement,block.from+from);
  }
  return null;
}


function definitionMathBodyChanges(block,before,after){
  const wrappers=before.attrs?.mathWrappers;
  if(!Array.isArray(wrappers)||!wrappers.length)return null;
  if(JSON.stringify(wrappers)!==JSON.stringify(after.attrs?.mathWrappers)||
     (before.attrs.mathWrapperRoot??null)!==(after.attrs.mathWrapperRoot??null)||
     (before.attrs.delimiter??null)!==(after.attrs.delimiter??null)||
     (before.attrs.label??null)!==(after.attrs.label??null)||
     JSON.stringify(before.attrs.environmentParameters)!==JSON.stringify(after.attrs.environmentParameters))
    return null;
  const oldLatex=withoutPlaceholders(before.attrs.latex);
  const newLatex=withoutPlaceholders(after.attrs.latex);
  if(oldLatex===newLatex)return null;
  const restored=restoreDefinitionMathEnvironments(oldLatex,wrappers);
  if(restored===null)return null;
  const raw=block.raw, source=raw.trim();
  const delimiter=before.attrs.delimiter??null;
  const lead=raw.length-raw.trimStart().length;
  let styleBase=lead, formulaSource=null;
  if(before.attrs.mathWrapperRoot){
    if(source!==restored)return null;
    formulaSource=restored;
  }else if(delimiter==='equation'||delimiter==='equation*'){
    const labelSource=before.attrs.labelSource??'';
    const prefix='\\begin{'+delimiter+'}'+(before.attrs.labelBefore?labelSource:'');
    const suffix=(before.attrs.labelBefore?'':labelSource)+'\\end{'+delimiter+'}';
    if(source!==prefix+restored+suffix)return null;
    styleBase=lead+prefix.length;
    formulaSource=restored;
  }else if(delimiter==='\\['||delimiter==='$$'){
    const close=delimiter==='\\['?'\\]':'$$';
    if(!source.startsWith(delimiter)||!source.endsWith(close))return null;
    if(source.slice(delimiter.length,source.length-close.length)!==restored)return null;
    styleBase=lead+delimiter.length;
    formulaSource=restored;
  }else return null;
  const spans=definitionMathWrapperSpans(oldLatex,wrappers);
  if(!spans||spans.length!==wrappers.length)return null;
  const map=new Array(oldLatex.length+1).fill(null);
  const forbidden=[];
  let transformed=0, sourceCursor=0;
  const rawBase=block.from+styleBase;
  const mapRun=(from,to)=>{
    const length=to-from;
    if(formulaSource.slice(sourceCursor,sourceCursor+length)!==oldLatex.slice(from,to))return false;
    for(let i=0;i<=length;i++)map[from+i]=rawBase+sourceCursor+i;
    sourceCursor+=length;
    return true;
  };
  for(let index=0;index<spans.length;index++){
    const span=spans[index],wrapper=wrappers[index];
    if(!mapRun(transformed,span.openStart))return null;
    const sourceBegin=wrapper.sourceBegin??'';
    if(formulaSource.slice(sourceCursor,sourceCursor+sourceBegin.length)!==sourceBegin)return null;
    map[span.openStart]=rawBase+sourceCursor;
    sourceCursor+=sourceBegin.length;
    map[span.openEnd]=rawBase+sourceCursor;
    forbidden.push({from:span.openStart,to:span.openEnd});
    if(!mapRun(span.openEnd,span.closeStart))return null;
    const sourceEnd=wrapper.sourceEnd??'';
    if(formulaSource.slice(sourceCursor,sourceCursor+sourceEnd.length)!==sourceEnd)return null;
    map[span.closeStart]=rawBase+sourceCursor;
    sourceCursor+=sourceEnd.length;
    map[span.closeEnd]=rawBase+sourceCursor;
    forbidden.push({from:span.closeStart,to:span.closeEnd});
    transformed=span.closeEnd;
  }
  if(!mapRun(transformed,oldLatex.length))return null;
  if(sourceCursor!==formulaSource.length)return null;
  const edits=minimalChange(oldLatex,newLatex,0);
  const changes=[];
  for(const edit of edits){
    const from=map[edit.from],to=map[edit.to];
    if(!Number.isInteger(from)||!Number.isInteger(to))return null;
    if(forbidden.some(range=>edit.from<range.to&&edit.to>range.from)||
       (edit.from===edit.to&&forbidden.some(range=>edit.from>range.from&&edit.from<range.to)))
      return null;
    changes.push({from,to,insert:edit.insert});
  }
  return changes.length?changes:null;
}

function mathBodyChanges(block,nodes) {
  const previous=JSON.parse(block.snapshot);
  if(previous[0]?.type==='mathBlock' && previous.slice(1).every(typingGap) && nodes.every(typingGap)) {
    const span=[...sourceStructure(block.raw)].find(token=>token.kind==='displayMath');
    if(span)return minimalChange(block.raw,block.raw.slice(0,span.index)+
      mathSourceComments(span.latex)+block.raw.slice(span.end),block.from);
  }
  if(!block.editable||!nodes.length||nodes.length!==previous.length||
      nodes[0].type!=='mathBlock'||previous[0].type!=='mathBlock')return null;
  // The editor may append an empty paragraph for typing after the final atom.
  // It has no source bytes and cannot invalidate an otherwise exact math edit.
  if(!nodes.slice(1).every((node,index)=>node.type==='paragraph'&&!node.content?.length&&
      JSON.stringify(node)===JSON.stringify(previous[index+1])))return null;
  const before=previous[0],current=nodes[0];
  // Editing provenance travels in the same history step as the LaTeX.
  // It has no bytes of its own and cannot authorize a change to other attrs.
  const after=before.attrs.splitDisplay===current.attrs.splitDisplay ? current :
    {...current,attrs:{...current.attrs,splitDisplay:before.attrs.splitDisplay}};
  if(before.attrs?.mathWrappers?.length){
    if(JSON.stringify({...after,attrs:{...after.attrs,latex:before.attrs.latex}})!==JSON.stringify(before))return null;
    return definitionMathBodyChanges(block,before,after);
  }
  if(JSON.stringify({...after,attrs:{...after.attrs,latex:before.attrs.latex}})!==JSON.stringify(before)){
    // The label editor can reparse the owning equation, which updates both
    // the label and its physical spelling. Prove that only those attributes
    // and the body changed, and that this block owns the full written math.
    const {label,labelRow,labelSource,labelBefore,latex,...beforeAttrs}=before.attrs;
    const {label:_label,labelRow:_row,labelSource:_source,labelBefore:_first,latex:_body,...afterAttrs}=after.attrs;
    const raw=serialize(before).trim(),revised=serialize(after).trim();
    if(JSON.stringify(beforeAttrs)!==JSON.stringify(afterAttrs)||raw!==block.raw.trim()||raw===revised)return null;
    return minimalChange(raw,revised,block.from+block.raw.length-block.raw.trimStart().length);
  }
  const spelling=mathSpelling(block.raw,[before]);
  if(!spelling)return null;
  let [leading,trailing]=blockWhitespace(spelling.latex);
  if(!spelling.latex.trim()&&/[\r\n]/.test(spelling.latex)){
    const last=[...spelling.latex.matchAll(/\r\n|\r(?!\n)|\n/g)].at(-1);
    leading=spelling.latex.slice(0,last.index);
    trailing=spelling.latex.slice(last.index);
  }
  const body=spelling.latex.slice(leading.length,spelling.latex.length-trailing.length);
  const clean=withoutPlaceholders(after.attrs.latex);
  const latex=mathSourceComments(clean)?clean:clean.trim();
  return minimalChange(body,latex,block.from+spelling.start+leading.length);
}

function inlineMathTokens(raw) {
  const tokens=[];
  for(const token of sourceStructure(raw)){
    if(tokens.length&&token.index<tokens.at(-1).end)continue;
    if(token.kind==='inlineMath')tokens.push(token);
    else if(token.value==='\\ensuremath'){
      const math=ensureMathAt(raw.slice(token.index));
      if(math)tokens.push({...math,index:token.index,end:token.index+math.end});
    }
  }
  return tokens;
}

function editableInlineMathTokens(block, paragraph) {
  const tokens=inlineMathTokens(block.raw);
  if (!block.protectedInline) return tokens;
  const spelling = proseSpelling(block.raw, serialize(paragraph).slice(0, -2), paragraph.content);
  if (!spelling) return [];
  const atoms = paragraph.content.filter(node => node.type !== 'text');
  const rawRanges = spelling.protectedRanges.filter(range => range.atom)
    .filter((_, index) => atoms[index].type === 'rawInline');
  return tokens.filter(token => !rawRanges.some(range => range.from <= token.index && token.end <= range.to));
}

function inlineMathRemovalChanges(block,nodes) {
  const [before]=JSON.parse(block.snapshot),[after]=nodes;
  if(block.count!==1||nodes.length!==1||before?.type!=='paragraph'||after?.type!=='paragraph')return null;
  const tokens=editableInlineMathTokens(block,before);
  const indices=(before.content??[]).flatMap((node,index)=>node.type==='math'?[index]:[]);
  if(tokens.length!==indices.length)return null;
  for(const [ordinal,index] of indices.entries()){
    const restored=structuredClone(before),content=[];
    restored.content.splice(index,1);
    for(const node of restored.content){
      const last=content.at(-1);
      if(node.type==='text'&&last?.type==='text'&&JSON.stringify(node.marks)===JSON.stringify(last.marks))last.text+=node.text;
      else content.push(node);
    }
    restored.content=content;
    if(!content.length)delete restored.content;
    const normalized=structuredClone(after);
    if(!normalized.content?.length)delete normalized.content;
    if(JSON.stringify(restored)!==JSON.stringify(normalized))continue;
    const token=tokens[ordinal];
    return [{from:block.from+token.index,to:block.from+token.end,insert:mathSourceComments(token.latex)}];
  }
  return null;
}

function inlineMathChanges(block,nodes) {
  const [before]=JSON.parse(block.snapshot),[after]=nodes;
  if(block.count!==1||nodes.length!==1||before?.type!=='paragraph'||after?.type!=='paragraph'||
    before.content?.length!==after.content?.length)return null;
  const math=(before.content??[]).flatMap((node,index)=>node.type==='math'?[index]:[]);
  if(!math.length)return null;
  const tokens=editableInlineMathTokens(block,before);
  if(tokens.length!==math.length)return null;
  const restored=structuredClone(after),patches=[];
  for(const [ordinal,index] of math.entries()){
    const original=before.content[index],updated=after.content[index],token=tokens[ordinal];
    if(inlineMathBody(original.attrs.latex,token.delimiter)!==token.latex||(original.attrs.delimiter??'$')!==token.delimiter||
      updated?.type!=='math'||typeof updated.attrs.latex!=='string')return null;
    restored.content[index].attrs.latex=original.attrs.latex;
    const revised=inlineMathBody(updated.attrs.latex,token.delimiter);
    if(token.latex!==revised)patches.push(...minimalChange(token.latex,revised,block.from+token.index+token.delimiter.length));
  }
  return patches.length&&JSON.stringify([restored])===block.snapshot?patches:null;
}

function markedInlineProseChanges(block,nodes) {
  const [before]=JSON.parse(block.snapshot),[after]=nodes;
  if(block.count!==1||nodes.length!==1||before?.type!=='paragraph'||after?.type!=='paragraph'||
    !before.content?.length||before.content.length!==after.content?.length)return null;
  const inline=new Map(inlineMathTokens(block.raw).map(token=>[token.index,token]));
  const leading=block.raw.length-block.raw.trimStart().length;
  const parts=markedRuns(block.raw.trim(),leading,[],inline);
  if(parts?.length!==before.content.length||!parts.some(part=>part.kind!=='text'||part.marks?.length))return null;
  const restored=structuredClone(after),patches=[];
  for(const [index,part] of parts.entries()){
    const old=before.content[index],next=after.content[index];
    if(part.kind==='math'){
      if(old.type!=='math'||inlineMathBody(old.attrs.latex,old.attrs.delimiter)!==part.latex||JSON.stringify(old)!==JSON.stringify(next))return null;
      continue;
    }
    if(part.kind==='break'){
      if(old.type!=='hardBreak'||JSON.stringify(old)!==JSON.stringify(next))return null;
      continue;
    }
    if(part.kind==='atom'&&part.type==='dateCommand'){
      if(old.type!=='text'||!old.marks?.some(mark=>mark.type==='dateCommand')||
        serialize(old)!==part.source||JSON.stringify(old)!==JSON.stringify(next))return null;
      continue;
    }
    if(part.kind==='reference'||part.kind==='atom'){
      if(old.type!==part.type||serialize(old)!==part.source||JSON.stringify(old)!==JSON.stringify(next))return null;
      continue;
    }
    if(old.type!=='text'||old.text!==part.text||next.type!=='text'||typeof next.text!=='string'||
      (old.marks??[]).length!==part.marks.length||
      (old.marks??[]).some(mark=>!part.marks.includes(mark.type)))return null;
    if(old.text===next.text)continue;
    const from=part.from16;
    const spelling=block.raw.slice(from,part.to16);
    restored.content[index].text=old.text;
    patches.push(...minimalChange(spelling,serialize({type:'text',text:next.text}),block.from+from));
  }
  return patches.length&&JSON.stringify([restored])===block.snapshot?patches:null;
}

// A protected neighbor must stay untouched, but need not block a source-backed
// table's cell edit. Locate only real outer environments, never quoted examples
// in comments, macro definitions or Raw containers. Equal tables map by order.
function patchIsolatedTables(block,nodes) {
  const before=JSON.parse(block.snapshot);
  if(nodes.length!==before.length)return null;
  const sources=before.map(node=>node.attrs?.atomicTabular ? serialize(node).trim() : node.attrs?.longtable ? serializeSourceTable(node,serialize,'longtable') : node.type==='table'&&node.attrs?.tblr ? serializeTblr(node,serialize) : null);
  const starts=[...sourceStructure(block.raw)].filter(token=>token.kind==='begin'&&token.topLevel);
  const changes=[];
  for(let i=0;i<nodes.length;i++) {
    if(JSON.stringify(before[i])===JSON.stringify(nodes[i]))continue;
    const source=sources[i],node=nodes[i];
    if(!source||node.type!=='table'||JSON.stringify(node.attrs)!==JSON.stringify(before[i].attrs))return null;
    const leading=source.length-source.trimStart().length,body=source.trim();
    const ranges=starts.flatMap(token=>{
      const name=/^\\begin\{(table\*?|tblr|longtable|tabular)\}$/.exec(token.value)?.[1];
      if(!name)return [];
      const end=environmentEnd(block.raw,token.index,name);
      return end&&block.raw.slice(token.index,end.end)===body ? [token.index] : [];
    });
    const peers=sources.flatMap((value,index)=>value?.trim()===body?[index]:[]);
    if(ranges.length!==peers.length)return null;
    const start=ranges[peers.indexOf(i)]-leading;
    if(start<0||block.raw.slice(start,start+source.length)!==source)return null;
    const from=block.from+start;
    const patch=patchBlock({...block,from,to:from+source.length,raw:source,count:1,snapshot:JSON.stringify([before[i]])},[node]);
    if(!patch)return null;
    changes.push(...patch);
  }
  changes.sort((a,b)=>a.from-b.from);
  if(changes.some((change,i)=>i&&change.from<changes[i-1].to))return null;
  return changes;
}

function needsDelimiter(raw,at,value){
  if(!/^[\p{L} \t]/u.test(value))return false;
  const word=raw.slice(0,at).match(/(?:^|[^\\])(?:\\\\)*\\([A-Za-z]+)$/);
  return word&&(Object.hasOwn(textCommands,word[1])||!!ignoredInlineLayoutAt('\\'+word[1]));
}

function patchSpelling(block,body,spelling,split=false,hunk){
  const {canonicalBody:old,map,start,comments=[],wrappers=[],protectedRanges=[]}=spelling;
  const patch=hunk??minimalChange(old,body,0)[0];
  let {from,to}=patch;
  while(from>0 && map[start+from]===null)from--;
  while(to<old.length && map[start+to]===null)to++;
  const trailing=from===to && comments.find(c=>c.offset===start+from && !/[\r\n][ \t]*$/.test(block.raw.slice(c.from,c.to)));
  // When the source block ends inside a comment, appending after it would
  // comment out the newly typed text. Keep that insertion on its left edge.
  const a=trailing?trailing.from:map[start+from];
  const b=from===to?a:comments.find(c=>c.offset===start+to)?.from??map[start+to];
  if(!Number.isInteger(a)||!Number.isInteger(b))return null;
  if(comments.some(c=>a<c.to && b>c.from))return null;
  if(protectedRanges.some(atom=>a<atom.to && b>atom.from &&
      !(atom.hardBreak && a<=atom.from && b>=atom.to)))return null;
  let insert=patch.insert;
  if(needsDelimiter(block.raw,a,insert||block.raw.slice(b)))insert='{}'+insert;
  if(from===to&&from===old.length&&a===block.raw.length&&old.endsWith('\n')&&
      /(?:\r\n?|\n)$/.test(block.raw)&&insert&&!/[\r\n]$/.test(insert))insert+=eolAt(block.raw,block.raw.length);
  if(split)for(const mark of wrappers){
    if(mark.from<=a&&a<=mark.to)insert=insert.replaceAll(mark.canonical+'{',mark.command+'{');
  }
  insert=old.slice(from,patch.from)+insert+old.slice(patch.to,to);
  // A physical CJK join is invisible only while both neighbours are CJK.
  // Keep the original line end inert if an edit puts a command (including
  // \space{}), Latin text or punctuation on either side of it.
  let left=a;
  for(const gap of comments){
    if(gap.to!==a && gap.from!==b)continue;
    const trivia=block.raw.slice(gap.from,gap.to);
    if(!/^[ \t]*(?:\r\n?|\n)[ \t]*$/.test(trivia))continue;
    const before=block.raw.slice(Math.max(0,gap.from-2),gap.from);
    const after=block.raw.slice(gap.to,gap.to+2);
    const lhs=gap.from===b?(block.raw.slice(Math.max(0,a-2),a)+insert).slice(-2):before;
    const rhs=gap.to===a?(insert+block.raw.slice(b,b+2)).slice(0,2):after;
    if(cjkJoin(lhs,rhs))continue;
    if(gap.to===a){
      left=gap.from;
      insert='%'+trivia+insert;
    }else insert+='%';
  }
  return [{from:block.from+left,to:block.from+b,insert}];
}

function patchBlock(block,nodes) {
    const math=mathBodyChanges(block,nodes)??inlineMathChanges(block,nodes)??markedInlineProseChanges(block,nodes)??plainTableChanges(block,nodes)??tableFloatAttrChanges(block,nodes)??
      tikzFigureChanges(block,nodes)??theoremParagraphChanges(block,nodes)??containerProseChanges(block,nodes);
    if(math)return math;
    if (nodes.some(node => node.type === 'raw')) return null;
    // A plain-cell map proves the text ranges, not the surrounding span
    // commands. A failed local merge must not regenerate the whole table
    // and drop an unrepresented format or its adjacent source trivia.
    if(block.spelling?.plainTable&&nodes[0]?.type==='table'){
      const [table]=JSON.parse(block.snapshot),next=nodes[0];
      if(table.attrs.columns===next.attrs.columns&&table.content.length===next.content.length&&
         table.content.some((row,i)=>row.content?.length!==next.content[i].content?.length)&&
         serialize(table).trim()!==block.raw.trim())return null;
    }
    const environments=list=>list.flatMap(node=>[
      ...(node.attrs?.environmentSource?[node.attrs.environmentSource.source]:[]),
      ...(node.attrs?.algorithm2eSource?[node.attrs.algorithm2eSource.source]:[]),
      ...(node.attrs?.allttSource?[node.attrs.allttSource.source]:[]),...environments(node.content??[])]);
    if(JSON.stringify(environments(JSON.parse(block.snapshot)).sort())!==JSON.stringify(environments(nodes).sort()))return null;
    const unsafe=node=>Boolean(node.attrs?.environmentSource&&serializeTextEnvironment(node,serialize)===null)||
      Boolean(node.attrs?.algorithm2eSource&&serializeAlgorithm2eBlock(node,serialize)===null)||
      Boolean(node.attrs?.allttSource&&serialize(node)===null)||
      Boolean(node.attrs?.tabbingSource&&serializeTabbing(node,serialize)===null)||
      Boolean(node.attrs?.customListSource&&serializeCustomList(node,serialize)===null)||
      Boolean(node.type==='documentImage'&&node.attrs?.figureSource&&serializeSourceFigure(node.attrs)===null)||
      Boolean(node.type==='table'&&node.attrs?.tblr&&serializeTblr(node,serialize)===null)||
      Boolean(node.type==='table'&&node.attrs?.longtable&&serializeSourceTable(node,serialize,'longtable')===null)||
      Boolean(node.type==='table'&&node.attrs?.tabularx&&serializeSourceTable(node,serialize,'tabularx')===null)||
      Boolean(node.type==='table'&&node.attrs?.nicematrix&&serializeSourceTable(node,serialize,'nicematrix')===null)||
      (node.content??[]).some(unsafe);
    if(nodes.some(unsafe))return null;
    if(block.spelling?.unicode){
      if(nodes.length!==1||nodes[0].type!=='paragraph')return null;
      return patchSpelling(block,serialize(nodes[0]).slice(0,-2),block.spelling);
    }
    let [leading,trailing] = block.emptyPrefix!==undefined&&!block.raw.trim()?[block.emptyPrefix,block.emptySuffix??'']:blockWhitespace(block.raw);
    const editEol=block.crlf?'\r\n':(block.eol??(leading.includes('\r\n')||trailing.includes('\r\n')?'\r\n':'\n'));
    const mixed=nodes.some(node=>node.type==='mathBlock');
    // Imported graphics can end at the closing brace. After ungrouping
    // each image must import as its own block, just like a new image.
    const body = nodes.length>1 && nodes.every(node=>node.type==='documentImage')
      ? nodes.map(node=>sourceBlock(node).trim()).join('\n\n')
      : mixed ? mixedBlockBody(nodes,editEol)
      : nodes.map(sourceBlock).join('').trim();
    if(block.raw===''&&body&&!trailing&&block.emptyPrefix===undefined&&!block.emptySuffix&&!body.endsWith(editEol))trailing=editEol;
    // Prove the new block also round-trips through the existing importer.
    const parsed = parseDocument('\\begin{document}\n' + body + '\n\\end{document}\n');
    const expected=mixed
      ? nodes.filter(node=>!typingGap(node)).map(node=>node.type==='mathBlock'?displayBlockBody(node,editEol)+'\n\n':sourceBlock(node)).join('').trim()
      : nodes.filter(node=>!node.attrs?.indentLevel||!typingGap(node)).map(sourceBlock).join('').trim();
    if(!parsed)return null;
    const imported=parsed.blocks.flatMap(raw=>importBlocks(raw,blockOptions(block)));
    if(imported.map(serialize).join('').trim()!==expected){
      // Imported graphics retain their original spelling without the paragraph
      // separator emitted by a new image. Verify each block independently.
      if(!nodes.some(node=>node.type==='documentImage'&&node.attrs.path))return null;
      // Compare the imported display with the multiline spelling actually
      // written above, independently of the image's paragraph separator.
      const keys=(list,writing)=>list.filter(node=>!typingGap(node)).map(node=>[node.type,
        writing&&node.type==='mathBlock'?displayBlockBody(node,editEol):sourceNodeKey(node)]);
      if(JSON.stringify(keys(imported,false))!==JSON.stringify(keys(nodes,true)))return null;
    }
    const originalBody=block.spelling&&body.startsWith(block.spelling.canonical)
      ? block.spelling.original+body.slice(block.spelling.canonical.length) : body;
    // Keep authored edge spaces separate from the surrounding source trivia.
    let typedLeading='',typedTrailing='';
    const [previous]=JSON.parse(block.snapshot);
    if(block.count===1&&nodes.length===1&&previous?.type==='paragraph'&&nodes[0].type==='paragraph'){
      const previousBody=serialize(previous).slice(0,-2);
      const previousLeading=previousBody.match(/^[ \t]+/)?.[0]??'';
      const previousTrailing=previousBody.match(/[ \t]+$/)?.[0]??'';
      if(previousLeading && leading.endsWith(previousLeading))leading=leading.slice(0,-previousLeading.length);
      if(previousTrailing && trailing.startsWith(previousTrailing))trailing=trailing.slice(previousTrailing.length);
    }
    if(nodes.length===1&&nodes[0].type==='paragraph'){
      const nextBody=serialize(nodes[0]).slice(0,-2);
      typedLeading=nextBody.match(/^[ \t]+/)?.[0]??'';
      if(body)typedTrailing=nextBody.match(/[ \t]+$/)?.[0]??'';
    }
    const next = leading + typedLeading + (block.crlf?originalBody.replace(/\r?\n/g,'\r\n'):originalBody) + typedTrailing + trailing;
    return minimalChange(block.raw,next,block.from);
}
