import {counterDeclarationAt} from './counter-declarations.mjs';
import {importedCellAttributes} from './table-spans.mjs';
import { parseInline, textCommands } from './inline.mjs';
import { parseTable } from './tables.mjs';
import { parseImageBlock, tikzLooksCircuit } from './images.mjs';
import { theoremParts, theoremNames } from './theorem.mjs';
import { CUSTOM_LIST_ENVIRONMENTS, customListDefinitionVerified } from './custom-lists.mjs';
import { listStyleForLabel, bulletMarker } from './list-numbering.mjs';
import {groupEnd,sourceStructure} from './source-structure.mjs';
import {parseDocument} from './document.mjs';
import {headingAt} from './headings.mjs';
import {parseTableFloat} from './table-floats.mjs';
import {importTblr,environmentEnd,trivia,delimiters} from './tblr.mjs';
import {importTabularx,importLongtable,importExtendedTabular} from './tabularx.mjs';
import {importNiceMatrix} from './nicematrix.mjs';
import {importTextEnvironment} from './text-environments.mjs';
import {bodyColorContext,colorHex,mixedColor,standaloneColorDeclaration} from './colors.mjs';
import {tableStyleParts} from './table-styles.mjs';
import {namedFontSizes} from './typeset-layout.mjs';
import {displayEnvironment,supportedDisplayBody,supportedMathBody} from './math-environments.mjs';
import {environmentOwner} from './environment-definitions.mjs';
import {sidecapConfiguration} from './sidecap.mjs';
import {floatrowConfiguration} from './floatrow.mjs';

// TeX skips the endline and following indentation after a control word.
export const paragraphIndentPrefix = /^\\(noindent|indent)(?![A-Za-z])[ \t]*(?:(?:\r\n?|\n)[ \t]*)?/;

let namedSizes = namedFontSizes('');
export function setNamedFontSizes(sizes) { namedSizes = sizes; }

function importedTableCells(row,specs,layout) {
  return row.cells.map((cell,index) => {
    const attrs=importedCellAttributes(row,index,specs);
    const start=row.columnIndexes?.[index]??index;
    const end=start+(row.spans?.[index]??1);
    const left=layout?.boundaries?.[start];
    const right=layout?.boundaries?.[end];
    if(left&&!left.tabcolsep)attrs.paddingLeft='0pt';
    if(right&&!right.tabcolsep)attrs.paddingRight='0pt';
    if(left?.rules)attrs.ruleLeft='true';
    if(right?.rules&&end>=specs.length)attrs.ruleRight='true';
    return attrs;
  });
}

const rawNode = source => ({type:'raw', attrs:{source}});

// These names have hard-coded structural importers below. A definition owned
// by the current document, class or style file takes precedence over that
// name-based assumption, so the construct stays Raw until its real definition
// is modelled. Unknown environments already fall through to Raw.
const BUILTIN_STRUCTURAL_ENVIRONMENTS = new Set([
  'figure', 'figure*', 'table', 'table*', 'subfigure', 'subtable', 'wrapfigure',
  'wraptable', 'wrapfloat', 'floatingfigure', 'floatingtable',
  'sidewaysfigure', 'sidewaysfigure*', 'sidewaystable', 'sidewaystable*',
  'SCfigure', 'SCfigure*', 'SCtable', 'SCtable*',
  'floatrow', 'subfloatrow', 'captionbeside', 'sidecaption',
  'longtable', 'tabular', 'tabular*', 'tabularx', 'tblr',
]);
function locallyDefinedEnvironment(source, definitions) {
  if (!definitions) return null;
  const name = /^\s*\\begin\{([^{}\r\n]+)\}/.exec(source)?.[1];
  if (!name || !BUILTIN_STRUCTURAL_ENVIRONMENTS.has(name)) return null;
  const owner = environmentOwner(name, definitions);
  return owner.owner === 'document' ? owner : null;
}

// Only literal float declarations grant a structural importer. A declaration
// whose counter, extension or placement is not a literal value stays Raw.
function declaredFloatTypes(definitions) {
  const types = new Map();
  for (const [name, entry] of definitions?.floats ?? []) {
    if (!entry?.opaque) types.set(name, {...entry, counter: name});
  }
  return types;
}

// Background/textpos commands the frontend does not model stay source-backed:
// rewriting their spelling or whitespace would lose a TeX-visible declaration.
const opaqueOverlayCommand = text => /^\\(?:backgroundsetup|SetBg[A-Za-z]*|TP[A-Za-z]*|textblock[A-Za-z]*|newpagecolor|restorepagecolor|backgroundpagecolor)(?![A-Za-z])/.test(text);

function inlineContent(text, groups=false, options={}) {
  const declaration = options.declaration ?? null;
  const parse = (source, state, end = true) => parseInline(source, 0, {
    groups, paragraphEnd: end && options.paragraphEnd, state, base: declaration, colors: options.colors,
    namedSizes, linespread: namedSizes.linespread,
    ...(options.track && {track: options.track}),
  });
  let parsed;
  if (text.includes('\\begin{math}')) {
    parsed = [];
    let cursor = 0;
    let state = declaration;
    for (const token of sourceStructure(text)) {
      if (!token.topLevel || token.kind !== 'begin' || token.value !== '\\begin{math}') continue;
      const close = environmentEnd(text, token.index, 'math');
      const prefix = parse(text.slice(cursor, token.index), state, false);
      if (!close || !prefix) return null;
      state = options.track?.end ?? state;
      parsed.push(...prefix, {math: text.slice(token.end, close.start), delimiters: ['math']});
      cursor = close.end;
    }
    const suffix = parse(text.slice(cursor), state);
    if (!suffix) return null;
    parsed.push(...suffix);
  } else parsed = parse(text, declaration);
  if (!parsed) return null;
  function convert(parts, marks = []) {
    return parts.flatMap(part => {
      if (typeof part === 'string') return part ? [{ type: 'text', text: part, marks }] : [];
      if (part.textCommand) return [{ type: 'text', text: textCommands[part.textCommand], marks: [...marks, { type: 'textCommand', attrs: { name: part.textCommand } }] }];
      if (part.dateCommand) return [{ type: 'text', text: part.dateCommand.text, marks: [...marks, { type: 'dateCommand', attrs: { source: part.dateCommand.source } }] }];
      if (part.lipsum !== undefined) return [{ type: 'lipsum', attrs: { range: part.lipsum } }];
      if (part.math !== undefined) {
        if (!supportedMathBody(part.math)) throw new Error('Unsupported math environment');
        return [{ type: 'math', attrs: { latex: part.math, display: false, delimiter: part.delimiters[0] },
          ...(marks.some(mark=>mark.type==='latexStyle')&&{marks:marks.filter(mark=>mark.type==='latexStyle')}) }];
      }
      if (part.ref !== undefined) return [{ type: 'ref', attrs: { key: part.ref, ...part.referenceAttrs, ...(part.equation && {equation:true}) } }];
      if (part.cite !== undefined) return [{ type: 'cite', attrs: { key: part.cite, ...part.referenceAttrs } }];
      if (part.footnote !== undefined) return [{ type: 'footnote', attrs: { text: part.footnote } }];
      if (part.label !== undefined) return [{ type: 'label', attrs: { key: part.label, ...part.referenceAttrs } }];
      if (part.hardBreak) return [{ type: 'hardBreak', ...(marks.some(mark=>mark.type==='latexStyle')&&{marks:marks.filter(mark=>mark.type==='latexStyle')}) }];
      if(part.latexStyle){
        const previous=marks.find(mark=>mark.type==='latexStyle');
        return convert(part.children,[...marks.filter(mark=>mark!==previous),
          {type:'latexStyle',attrs:{stack:[...(previous?.attrs.stack??[]),part.latexStyle]}}]);
      }
      const type = { strong: 'bold', em: 'italic', u: 'underline', strike: 'strike', code: 'code', sup: 'superscript', sub: 'subscript', textsc: 'smallcaps', fbox: 'boxed', circled: 'circled', breakableWord:'breakableWord' }[part.tag];
      if (type) {
        const mark = type === 'underline' && part.underlineStyle
          ? { type, attrs: { style: part.underlineStyle } } : { type };
        return convert(part.children, [...marks, mark]);
      }
      const attrs = part.points ? { fontSize: part.points + 'pt' } :
        part.attribute === 'size' ? (namedSizes[part.value] === undefined ? null : { fontSize: namedSizes[part.value] + 'pt' }) :
        part.attribute === 'color' ? { color: part.value } :
        part.attribute === 'background' ? { backgroundColor: part.value } :
        part.attribute === 'face' ? { fontFamily: part.value } : null;
      if (!attrs) throw new Error('Unsupported inline formatting');
      const current=marks.find(mark=>mark.type==='textStyle');
      const style={type:'textStyle',attrs:{...current?.attrs,...attrs}};
      return convert(part.children,current?marks.map(mark=>mark===current?style:mark):[...marks,style]);
    });
  }
  try { return convert(parsed); } catch { return null; }
}

// The paragraph-start size/series/shape/family and the paragraph-end
// baselineskip as CSS-ready strings; the paragraph carries them so the DOM,
// the Canvas measurement and the TeX line breaking read one snapshot.
// TeX takes the interline glue from the baselineskip in effect at \par.
function declarationAttrs(base, end) {
  const attrs={};
  const size=base?.size?.pt!=null?Number(base.size.pt):base?.size?.name?namedSizes[base.size.name]:namedSizes.normalsize;
  if(size!=null&&size!==namedSizes.normalsize)attrs.fontSize=size+'pt';
  if(base?.bold)attrs.fontWeight='bold';
  if(base?.italic)attrs.fontStyle='italic';
  if(base?.family==='tt')attrs.fontFamily='mono';
  const baseline=end?.baseline;
  if(baseline!=null&&namedSizes.baselines&&baseline!==namedSizes.baselines.normalsize)attrs.lineHeight=baseline+'pt';
  return Object.keys(attrs).length?attrs:null;
}

let headingBase = null;
export function setHeadingBase(name) { headingBase = name; }
const headingLevels = () => headingBase
  ? [headingBase, 'section', 'subsection', 'subsubsection']
  : ['section', 'subsection', 'subsubsection'];

function heading(name, star, short, title, label, labelSource) {
  const content = inlineContent(title);
  if (!content) return null;
  return {
    type: 'heading',
    attrs: {
      level: name === 'part' || name === 'chapter' ? 1 : headingLevels().indexOf(name) + 1,
      // Keep the source command for heading numbering.  In book/report,
      // \section has level 2 but must still be treated as a section, not a
      // subsection, when the outline builds 1.1 / A.1 numbers.
      command: name,
      numbered: !star,
      ...(short !== undefined ? { shortTitle: short } : {}),
      ...(label ? { label } : {}),
      ...(labelSource ? { labelSource } : {}),
    },
    content,
  };
}

const LIST_ENVIRONMENTS = new Set(['itemize','enumerate','description']);

// Options are split at top-level commas only, so braced values such as
// label={[a,b]} stay one option. Unknown options are kept verbatim; dropping
// an enumitem key would silently change the user's list.
function splitListOptions(raw) {
  if (raw == null) return {label:null,start:null,extra:[]};
  const commas = delimiters(raw, [','], true);
  if (!commas) return null;
  const result = {label:null,start:null,extra:[]};
  let cursor = 0;
  for (const comma of [...commas, {index:raw.length,end:raw.length}]) {
    const token = raw.slice(cursor, comma.index).trim();
    cursor = comma.end;
    if (!token) continue;
    const label = /^label\s*=\s*([\s\S]+)$/.exec(token);
    if (label) { result.label = label[1].trim(); continue; }
    const start = /^start\s*=\s*([1-9]\d*)$/.exec(token);
    if (start) { result.start = Number(start[1]); continue; }
    result.extra.push(token);
  }
  return result;
}

function splitListItems(body) {
  const items = [];
  let item;
  for (const token of sourceStructure(body)) {
    if (!token.topLevel || token.kind !== 'command' || token.value !== '\\item' || token.index < (item?.from ?? 0)) continue;
    if (!item && trivia(body) !== token.index) return null;
    if (item) items.push({...item, to:token.index});
    const start = trivia(body,token.end);
    item = {from:token.end, label:null};
    if (body[start] !== '[' || [...sourceStructure(body.slice(token.end,start))].some(t=>t.kind==='blank')) continue;
    // TeX's delimited argument ends at the first unbraced closing bracket.
    const delimiter = /%[^\r\n]*|\\[\s\S]|[{\]]/g;
    delimiter.lastIndex = start+1;
    for (let match; (match=delimiter.exec(body));) {
      if (match[0] === ']') {
        item = {from:delimiter.lastIndex,label:body.slice(start+1,match.index)};
        break;
      }
      if (match[0] === '{') {
        const end=groupEnd(body,match.index);
        if (end<0) return null;
        delimiter.lastIndex=end;
      }
    }
    if (item.label === null) return null;
  }
  if (!item) return null;
  items.push({...item,to:body.length});
  return items;
}

function tableCellContent(text) {
  if(!text.trim())return [{type:'paragraph',content:[]}];
  const blocks=parseDocument(text,{fragment:true})?.blocks.flatMap(raw=>importBlocks(raw));
  return blocks?.every(node=>node.type==='paragraph')?blocks:null;
}

function paragraphs(text,record) {
  const nodes=[];
  let from=0;
  function append(to){
    const raw=text.slice(from,to),part=raw.trim();
    if(!part)return;
    const imported=importBlock(part);
    const node=imported?.type==='paragraph'
      ? imported
      : {type:'paragraph',content:inlineContent(part) ?? undefined};
    record?.(node,nodes.length,from,to);
    nodes.push(node);
  }
  for(const separator of text.matchAll(/(?:\r\n|\r(?!\n)|\n)\s*(?:\r\n|\r(?!\n)|\n)/g)){
    append(separator.index);
    from=separator.index+separator[0].length;
  }
  append(text.length);
  return nodes.every(node=>node.content) ? nodes : null;
}

function itemParts(content,location,customLists,definitions) {
  const parts = [];
  let cursor = 0;
  function append(from,to) {
    const nodes=paragraphs(content.slice(from,to),location&&((node,index,start,end)=>
      location.record(node,[...location.path,parts.length+index],location.offset+from+start,location.offset+from+end)));
    if(!nodes)return false;
    parts.push(...nodes);
    return true;
  }
  for (const token of sourceStructure(content)) {
    if (!token.topLevel) continue;
    if (token.kind === 'displayMath') {
      if (!append(cursor, token.index)) return null;
      const nodes = importBlocks(content.slice(token.index, token.end));
      if (nodes.length !== 1) return null;
      parts.push(nodes[0]);
      cursor = token.end;
      continue;
    }
    if (token.kind !== 'begin') continue;
    const name = /^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
    const close = name ? environmentEnd(content, token.index, name) : null;
    if (!close) return null;
    if (!LIST_ENVIRONMENTS.has(name) && !customLists?.has(name)) {
      // An unknown environment inside a list item stays one opaque child; the
      // list itself can still be edited around it.
      if (!append(cursor, token.index)) return null;
      parts.push(rawNode(content.slice(token.index, close.end)));
      cursor = close.end;
      continue;
    }
    if (!append(cursor, token.index)) return null;
    const nested = parseAnyListBlock(content.slice(token.index, close.end), location && {
      ...location, offset: location.offset + token.index, path: [...location.path, parts.length],
    }, customLists, definitions);
    if (!nested) return null;
    parts.push(nested);
    cursor = close.end;
  }
  if(!append(cursor,content.length))return null;
  return parts.length ? parts : [{ type: 'paragraph' }];
}

function parseListBlock(text,location,customLists,definitions) {
  const open = /^\\begin\{(itemize|enumerate|description)\}/.exec(text);
  if (!open) return null;
  const env = open[1];
  const close = '\\end{' + env + '}';
  const end = text.lastIndexOf(close);
  if (end < open[0].length || text.slice(end + close.length).trim()) return null;
  let header = open[0].length, option = null;
  if (text[header] === '[') {
    const optionEnd = groupEnd(text, header);
    if (optionEnd < 0) return null;
    option = text.slice(header + 1, optionEnd - 1);
    header = optionEnd;
  }
  const options = splitListOptions(option);
  if (!options) return null;
  const items = splitListItems(text.slice(header, end));
  if (!items) return null;
  const content = [];
  for (const item of items) {
    const from=header+item.from;
    const body=text.slice(from,header+item.to);
    const parts = itemParts(body,location&&{...location,offset:location.offset+from,path:[...location.path,content.length]},customLists,definitions);
    if (!parts) return null;
    if (env === 'description') content.push({ type: 'descriptionItem', attrs: { term:item.label??'' }, content: parts });
    else content.push({ type: 'listItem', ...(item.label!==null&&{attrs:{itemLabel:item.label}}), content: parts });
  }
  if (!content.length) return null;
  const attrs = {};
  const extra = [...options.extra];
  if (options.label) {
    if (env === 'enumerate') {
      const style=listStyleForLabel(options.label);
      if (style) attrs.labelStyle=style;
      else extra.unshift('label=' + options.label);
    } else if (env === 'itemize') attrs.marker = bulletMarker(options.label);
    else extra.unshift('label=' + options.label);
  }
  if (options.start) {
    if (env === 'enumerate') attrs.start = options.start;
    else extra.push('start=' + options.start);
  }
  if (extra.length) attrs.extraOptions = extra;
  if (env === 'description') return { type: 'descriptionList', ...(options.extra.length&&{attrs}), content };
  return { type: env === 'itemize' ? 'bulletList' : 'orderedList', attrs, content };
}

// The outline.tex wrappers are exactly an enumitem enumerate with options in
// their definition. Importing them as lists keeps item editing while the
// wrapper name and \item bytes stay in the source.
function parseCustomListBlock(text,location,customLists,definitions) {
  const open = /^\\begin\{([^{}]+)\}/.exec(text);
  if (!open || !customLists?.has(open[1])) return null;
  if (!customListDefinitionVerified(open[1], definitions)) return null;
  const environment = open[1];
  const close = '\\end{' + environment + '}';
  const end = text.lastIndexOf(close);
  if (end < open[0].length || text.slice(end + close.length).trim()) return null;
  const body = text.slice(open[0].length, end);
  const items = splitListItems(body);
  if (!items) return null;
  const content = [], parts = [];
  for (const item of items) {
    const from = item.from;
    const partBody = body.slice(from, item.to);
    const parts_nodes = itemParts(partBody, location && {
      ...location, offset: location.offset + open[0].length + from, path: [...location.path, content.length],
    }, customLists, definitions);
    if (!parts_nodes) return null;
    const itemNode = { type: 'listItem', ...(item.label !== null && { attrs: { itemLabel: item.label } }), content: parts_nodes };
    parts.push({from: open[0].length + from, to: open[0].length + item.to,
      index: content.length, count: 1, nodes: [compactSnapshot(itemNode)]});
    content.push(itemNode);
  }
  if (!content.length) return null;
  return {
    type: 'orderedList',
    attrs: { latexEnvironment: environment, customList: true,
      customListSource: {source: text, items: parts, count: content.length} },
    content,
  };
}

// The unchanged-item proof compares serialized snapshots, not raw bytes, so
// indentation and comments around an untouched item cannot trigger a rewrite.
function compactSnapshot(node) {
  if (node.attrs?.environmentSource) return {type: 'raw', attrs: {source: node.attrs.environmentSource.source}};
  if (node.attrs?.customListSource) return {
    type: 'orderedList',
    attrs: {latexEnvironment: node.attrs.latexEnvironment, customList: true,
      customListSource: {source: node.attrs.customListSource.source, items: [], count: 0}},
    content: [],
  };
  return {
    type: node.type,
    ...(node.attrs && {attrs: structuredClone(node.attrs)}),
    ...(node.content && {content: node.content.map(compactSnapshot)}),
    ...(node.text !== undefined && {text: node.text}),
  };
}

function parseAnyListBlock(text,location,customLists,definitions) {
  return parseListBlock(text,location,customLists,definitions) ?? parseCustomListBlock(text,location,customLists,definitions);
}

export function listParagraphRanges(source) {
  const ranges=[];
  const list=parseListBlock(source.trim(),{offset:source.length-source.trimStart().length,path:[],
    record:(node,path,from,to)=>ranges.push({node,path,from,to})});
  return list?ranges.map(range=>({...range,container:list.type})):[];
}

function bracedGroup(text,start) {
  if (text[start] !== '{') return null;
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === '{') depth++;
    else if (text[index] === '}') {
      depth--;
      if (!depth) return {inner:text.slice(start + 1,index),end:index + 1};
    }
  }
  return null;
}

function unwrapParagraphBorder(text) {
  if (!text.startsWith('{\\fbox{')) return null;
  const fbox = bracedGroup(text,6);
  if (!fbox || fbox.end !== text.length - 1) return null;
  const prefix = '\\parbox{\\linewidth}{';
  if (!fbox.inner.startsWith(prefix)) return null;
  const body = bracedGroup(fbox.inner,prefix.length - 1);
  if (!body || body.end !== fbox.inner.length) return null;
  return {inner:body.inner,from:7+prefix.length,attrs:{border:true}};
}

function unwrapParagraphShading(text) {
  if (!text.startsWith('{\\colorbox{')) return null;
  const color = bracedGroup(text,10);
  if (!color) return null;
  const parbox = bracedGroup(text,color.end);
  if (!parbox || parbox.end !== text.length - 1) return null;
  const prefix = '\\parbox{\\linewidth}{';
  if (!parbox.inner.startsWith(prefix)) return null;
  const body = bracedGroup(parbox.inner,prefix.length - 1);
  if (!body || body.end !== parbox.inner.length) return null;
  return {inner:body.inner,from:color.end+1+prefix.length,attrs:{shading:color.inner.trim()}};
}

function unwrapParagraphSpacing(text) {
  if (!text.startsWith('{\\vspace*{')) return null;
  const before = bracedGroup(text,9);
  if (!before) return null;
  const marker = '\\par\\vspace*{';
  const at = text.lastIndexOf(marker);
  if (at < before.end) return null;
  const after = bracedGroup(text,at + marker.length - 1);
  if (!after || after.end !== text.length - 1) return null;
  const normalize = value => value.trim() === '0pt' ? null : value.trim();
  return {
    inner:text.slice(before.end,at),
    from:before.end,
    attrs:{spaceBefore:normalize(before.inner),spaceAfter:normalize(after.inner)},
  };
}

function unwrapParagraphLineSpacing(text) {
  const match = /^\{\\linespread\{([0-9.]+)\}\\selectfont ([\s\S]*)\\par\}$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  return {inner:match[2],from:'{\\linespread{}\\selectfont '.length+match[1].length,attrs:{lineSpacing:value}};
}

function unwrapParagraphAlignment(text) {
  const match = /^\{\\(raggedright|raggedleft|centering|justifying) ([\s\S]*)\\par\}$/.exec(text);
  if (!match) return null;
  const align = {raggedright:'left',raggedleft:'right',centering:'center',justifying:'justify'}[match[1]];
  return {inner:match[2],from:match[1].length+3,attrs:{align}};
}

export function unwrapParagraphWrappers(block) {
  let text = block.trim();
  let attrs = {};
  let from=block.length-block.trimStart().length;
  for (;;) {
    const wrapper = unwrapParagraphBorder(text) ?? unwrapParagraphShading(text) ??
      unwrapParagraphSpacing(text) ?? unwrapParagraphLineSpacing(text) ?? unwrapParagraphAlignment(text);
    if (!wrapper) break;
    attrs = {...attrs,...wrapper.attrs};
    from+=wrapper.from+wrapper.inner.length-wrapper.inner.trimStart().length;
    text = wrapper.inner.trim();
  }
  return {text,attrs,from};
}
export function multicolParts(source){
  const text=source.trim();
  const match=/^\\begin\{(multicols\*?)\}\{(\d+)\}([\s\S]*?)\\end\{\1\}$/.exec(text);
  if(!match||Number(match[2])<2||Number(match[2])>20)return null;
  const [,environment,count,body]=match;
  return {count:Number(count),starred:environment.endsWith('*'),body,
    bodyFrom:source.indexOf(text)+text.length-body.length-environment.length-6};
}

export function importBlock(block, options={}) {
  if((options.environmentDepth??0)>32)return rawNode(block);
  const importChildren=(source,declaration,colors)=>importBlocks(source,{groups:true,documentClass:options.documentClass,environmentDepth:(options.environmentDepth??0)+1,declaration,colors,
    ...(options.engine==='xelatex'&&{engine:options.engine,environmentDefinitions:options.environmentDefinitions})});
  const textEnvironment=importTextEnvironment(block,importChildren,options);
  if(textEnvironment)return textEnvironment;
  const knownTheorems=options.engine==='xelatex'&&options.environmentDefinitions?.theorems?.size
    ? new Set([...Object.keys(theoremNames),...options.environmentDefinitions.theorems.keys()])
    : null;
  const theorem=theoremParts(block,knownTheorems?{kinds:knownTheorems}:undefined);
  if(theorem) {
    const content=parseDocument(theorem.body,{fragment:true}).blocks.flatMap(importBlocks);
    if (!content.some(node => node.type === 'raw'))
      return {type:'theoremBlock',attrs:{kind:theorem.kind,title:theorem.title},content:content.length?content:[{type:'paragraph'}]};
  }
  if(options.engine==='xelatex'&&locallyDefinedEnvironment(block,options.environmentDefinitions))return rawNode(block);
  const wrapped = unwrapParagraphWrappers(block);
  const text = wrapped.text;
  if (!text) return null;
  if(standaloneColorDeclaration(text,options.colors))return {type:'layoutCommand',attrs:{command:text}};
  const floatTypes=options.engine==='xelatex'?declaredFloatTypes(options.environmentDefinitions):null;
  if(options.engine==='xelatex'&&/\\begin\{(?:[pBbVv]?Nice(?:Array|Matrix)|NiceTabularX?)\}/.test(text)){
    const imported=importNiceMatrix(block,value=>inlineContent(value,false,{colors:options.colors}),
      options.environmentDefinitions,options.colors,floatTypes);
    if(imported)return imported;
  }
  const rotating=Boolean((options.environmentDefinitions?.packages??[]).some(entry=>entry.name==='rotating'));
  const sidecap=options.engine==='xelatex'
    ? sidecapConfiguration('',{packages:options.environmentDefinitions?.packages??null}) : {loaded:false};
  const floatrow=options.engine==='xelatex'
    ? floatrowConfiguration('',{packages:options.environmentDefinitions?.packages??null,
      source:options.environmentDefinitions?.preamble??null}) : {loaded:false};
  // SCfigure/SCtable exist only while sidecap is loaded. A local definition of
  // the same name was already kept Raw above.
  if(/^\s*\\begin\{SCfigure\*?\}/.test(block)&&!sidecap.loaded)return rawNode(block);
  const image = parseImageBlock(block,true,{types:floatTypes,rotating,floatrow});
  if (image) return image;
  const title = headingAt(text,0,headingBase);
  if (title && title.end===text.length) return heading(title.name,title.star,title.short,title.title,title.label,title.labelSource) ?? rawNode(block);
  const declaration=counterDeclarationAt(text,0);
  if(declaration?.to===text.length)return {type:'counterDirective',attrs:{latex:declaration.latex}};
  if (text === '\\appendix') return {type:'appendixStart'};
  const matter = /^\\(frontmatter|mainmatter|backmatter)$/.exec(text);
  if (matter) return {type:'matterStart',attrs:{matter:matter[1].replace('matter','')||'main'}};
  if (text === '\\tableofcontents') return { type: 'tableOfContents' };
  if (text === '\\listoffigures') return { type: 'listOfFigures' };
  if (text === '\\listoftables') return { type: 'listOfTables' };
  if (/^\\(?:newpage|clearpage|pagebreak)(?:\[[^\]]*\])?$/.test(text)) return { type: 'pageBreak' };
  if (text === '\\hrule') return { type: 'horizontalRule' };
  const multicol = multicolParts(block);
  if (multicol) {
    const {count,starred,body}=multicol;
    const content=parseDocument(body,{fragment:true})?.blocks.flatMap(raw=>importBlocks(raw))??[];
    return {type:'multiColumn',attrs:{count,starred},content:content.length?content:[{type:'paragraph'}]};
  }
  const wrappedMath = /^\\begin\{(equation\*?|displaymath)\}/.exec(text);
  const wrappedEnd = wrappedMath && environmentEnd(text, 0, wrappedMath[1]);
  const math = text.match(/^\\\[([\s\S]*?)\\\]$/) ?? text.match(/^\$\$([\s\S]*?)\$\$$/) ??
    (wrappedEnd?.end === text.length && [null, text.slice(wrappedMath[0].length, wrappedEnd.start)]);
  if (math) {
    const delimiter = text.startsWith('$$') ? '$$' : wrappedMath?.[1] ?? '\\[';
    if (!supportedMathBody(math[1])) return rawNode(block);
    const candidate = delimiter === 'equation' ? /(?<!\\)\\label\{([^{}\s]+)\}(\s*)$/.exec(math[1]) : null;
    const sameLine = candidate ? math[1].slice(math[1].lastIndexOf('\n',candidate.index-1)+1,candidate.index) : '';
    const trailing = /(^|[^\\])(?:\\\\)*%/.test(sameLine) ? null : candidate;
    const leading = delimiter === 'equation' && !trailing ? /^(\s*)\\label\{([^{}\s]+)\}[ \t]*(?:\r?\n)?/.exec(math[1]) : null;
    // The label run (separator whitespace included) is kept verbatim so an
    // unedited equation serializes byte-identically.
    const latex = trailing ? math[1].slice(0,trailing.index).trimEnd()
      : leading ? math[1].slice(leading.index + leading[0].length) : math[1];
    const label = trailing?.[1] ?? leading?.[2];
    const labelSource = trailing ? math[1].slice(latex.length)
      : leading ? math[1].slice(0, leading.index + leading[0].length) : null;
    return { type: 'mathBlock', attrs: { latex, display: true, delimiter,
      ...(label && {label}), ...(labelSource && {labelSource}), ...(leading && {labelBefore:true}) } };
  }
  const environment = displayEnvironment(text);
  if (environment) {
    const close = environmentEnd(text, 0, environment);
    return close?.end === text.length && supportedDisplayBody(environment, text.slice(environment.length + 8, close.start))
      ? { type: 'mathBlock', attrs: { latex: text, display: true } } : rawNode(block);
  }
  const quote = text.match(/^\\begin\{quote\}([\s\S]*?)\\end\{quote\}$/);
  if (quote) {
    // A quote that nests a font-declaration environment keeps its bytes through
    // the source-backed container; a plain quote keeps the canonical form.
    if (/\\begin\{(?:small|footnotesize|scriptsize|large|sl|itshape|bfseries|ttfamily|em)\}/.test(quote[1])) {
      const backed=importTextEnvironment(block,importChildren,{includeQuote:true,documentClass:options.documentClass,declaration:options.declaration??null,environmentDefinitions:options.environmentDefinitions,colors:options.colors});
      if(backed)return backed;
    }
    const content = paragraphs(quote[1]);
    if (!content) return rawNode(block);
    return { type: 'blockquote', content: content.length ? content : [{ type: 'paragraph' }] };
  }
  const customLists=options.engine==='xelatex'&&options.environmentDefinitions?CUSTOM_LIST_ENVIRONMENTS:null;
  const list = parseAnyListBlock(text,null,customLists,options.environmentDefinitions?.definitions);
  if (list) return list;
  if (/^\\begin\{longtable\}/.test(text))
    return importLongtable(block,inlineContent,options.engine,options.environmentDefinitions,
      options.engine==='xelatex'?options.colors:undefined) ?? rawNode(block);
  const tblr=importTblr(block,inlineContent,floatTypes);
  if(tblr)return tblr;
  const tabularx=importTabularx(block,inlineContent,options.engine,
    options.engine==='xelatex'?options.environmentDefinitions:undefined,
    options.engine==='xelatex'?options.colors:undefined,0,floatTypes);
  if(tabularx)return tabularx;
  if(options.engine!=='lualatex'&&options.engine!=='pdflatex'){
    const extended=importExtendedTabular(block,text=>inlineContent(text,false,{colors:options.colors}),options.colors,
      options.engine==='xelatex'?options.environmentDefinitions:undefined,options.engine==='xelatex',floatTypes);
    if(extended)return extended;
  }
  if(/^\\begin\{SCtable\*?\}/.test(text)&&!sidecap.loaded)return rawNode(block);
  // Table floatrow composition needs the same box grammar as the figure path;
  // leaving it Raw is safer than silently treating a row as one table.
  if(floatrow.loaded&&/^\\begin\{(?:table\*?)\}/.test(text)&&/\\begin\{(?:floatrow|subfloatrow)\}/.test(text))
    return rawNode(block);
  const tableFloat = parseTableFloat(text,{types:floatTypes,sideways:rotating,floatrow});
  if (tableFloat) {
    if (tableFloat.other) return rawNode(block);
    if (tableFloat.caption != null && !inlineContent(tableFloat.caption)) return rawNode(block);
    if (tableFloat.shortCaption != null && !inlineContent(tableFloat.shortCaption)) return rawNode(block);
    const inner = tableFloat.body;
    const start = inner.indexOf('\\begin{tabular}');
    const end = inner.lastIndexOf('\\end{tabular}');
    const tabular = start >= 0 && end > start ? parseTable(inner.slice(start, end + '\\end{tabular}'.length)) : null;
    if (tabular) {
      const stretch = /\\renewcommand\s*\{\\arraystretch\}\s*\{([^{}]+)\}/.exec(inner) ??
        /\\setlength\s*\{\\arraystretch\}\s*\{([^{}]+)\}/.exec(inner);
      const arrayStretch = stretch ? Number.parseFloat(stretch[1]) : null;
      if (tabular.rows.some(row => row.cells.some(cell => !tableCellContent(cell)))) return rawNode(block);
      const booktabs = tabular.rows.some(row => row.rules.some(rule => /toprule|midrule|bottomrule/.test(rule))) ||
        tabular.trailing.some(rule => /toprule|midrule|bottomrule/.test(rule));
      const ends = tabular.rows[0].rules.includes('\\hline') && tabular.trailing.includes('\\hline');
      const all = ends && tabular.rows.every(row=>row.rules.includes('\\hline'));
      const vertical = tabular.columns.startsWith('|') && tabular.columns.endsWith('|');
      const borderMode = all && vertical ? 'grid' : all ? 'horizontal'
        : ends && vertical ? 'outer' : ends ? 'ends' : null;
      return {
        type: 'table',
        attrs: {
          columns: tabular.columns, booktabs, borderMode,
          trailingRules: tabular.trailing,
          columnLayout: JSON.stringify(tabular.columnLayout?.boundaries??[]),
          columnRules: tabular.columnLayout?.boundaries?.some(boundary=>boundary.rules>0||boundary.at) || false,
          // An authored `\arraystretch{1}` is the default the serializer omits;
          // folding it to null keeps canonical re-imports node-identical.
          arrayStretch: Number.isFinite(arrayStretch) && arrayStretch !== 1 ? arrayStretch : null,
          fontSize: tableFloat.fontSize,
          caption: tableFloat.caption,
          shortCaption: tableFloat.shortCaption,
          captionStarred: tableFloat.captionStarred,
          captionCommand: tableFloat.captionCommand,
          captionPosition: tableFloat.captionPosition,
          label: tableFloat.label,
          placement: tableFloat.placement,
          centered: tableFloat.centered,
          ...(tableFloat.sideways&&{
            sideways:true,
            floatEnvironment:tableFloat.environment,
            floatStarred:tableFloat.floatStarred,
          }),
          ...(tableFloat.sidecap&&{
            sidecap:true,
            sidecapEnvironment:tableFloat.sidecapEnvironment,
            sidecapRelWidth:tableFloat.sidecapRelWidth,
            sidecapVpos:tableFloat.sidecapVpos,
            floatEnvironment:tableFloat.environment,
            floatStarred:tableFloat.floatStarred,
          }),
          ...(tableFloat.floatType!=='table'&&{
            floatType: tableFloat.floatType,
            floatEnvironment: tableFloat.environment,
            counter: tableFloat.counter,
            listExtension: tableFloat.listExtension,
            defaultPlacement: tableFloat.defaultPlacement,
            fixed: tableFloat.fixed,
            deferred: tableFloat.deferred,
          }),
          floatSource: {
            open: tableFloat.open,
            body: tableFloat.body,
            close: tableFloat.close,
            prefix: inner.slice(0, start),
            suffix: inner.slice(end + '\\end{tabular}'.length),
            tabularLength: end + '\\end{tabular}'.length - start,
            commands: tableFloat.commands,
            placementFrom: tableFloat.placementFrom,
            placementTo: tableFloat.placementTo,
          },
        },
          content: tabular.rows.map(row => ({
            type: 'tableRow',
            attrs: { rules: row.rules ?? [] },
            content: row.cells.map((cell, index) => ({
              type: 'tableCell',
              attrs: importedTableCells(row, tabular.specs, tabular.columnLayout)[index],
              content: tableCellContent(cell),
            })),
          })),
      };
    }
  }
  const table = parseTable(text);
  if (table) {
    if (table.rows.some(row => row.cells.some(cell => !tableCellContent(cell)))) return rawNode(block);
    const booktabs = table.rows.some(row => row.rules.some(rule => /toprule|midrule|bottomrule/.test(rule))) ||
      table.trailing.some(rule => /toprule|midrule|bottomrule/.test(rule));
    const ends = table.rows[0].rules.includes('\\hline') && table.trailing.includes('\\hline');
    const all = ends && table.rows.every(row=>row.rules.includes('\\hline'));
    const vertical = table.columns.startsWith('|') && table.columns.endsWith('|');
    const borderMode = all && vertical ? 'grid' : all ? 'horizontal'
      : ends && vertical ? 'outer' : ends ? 'ends' : null;
    return {
      type: 'table',
      attrs: { atomicTabular:true, columns: table.columns, booktabs, borderMode,
        trailingRules: table.trailing,
        columnLayout: JSON.stringify(table.columnLayout?.boundaries??[]),
        columnRules: table.columnLayout?.boundaries?.some(boundary=>boundary.rules>0||boundary.at) || false },
      content: table.rows.map(row => ({
        type: 'tableRow',
        attrs: { rules: row.rules ?? [] },
        content: row.cells.map((cell, index) => ({
          type: 'tableCell',
          attrs: importedTableCells(row, table.specs, table.columnLayout)[index],
          content: tableCellContent(cell),
        })),
      })),
    };
  }
  const indentation = paragraphIndentPrefix.exec(text);
  const inline = indentation ? text.slice(indentation[0].length) : text;
  const baselineSpace = /^\\vspace\{([1-9]\d{0,3})\\baselineskip\}$/.exec(inline);
  const blankLine = inline === '\\strut{}' || (baselineSpace && Number(baselineSpace[1]));
  const track = {};
  const content = blankLine ? [] : inlineContent(inline,options.groups,{paragraphEnd:true,declaration:options.declaration??null,track,colors:options.colors});
  // A block whose only bytes are comments has no AST content. Keep it Raw so
  // canonical regeneration preserves the comment instead of dropping it.
  if (content && !content.length) {
    if (/%/.test(text)) return rawNode(block);
    // Declaration-only lines produce no output in TeX. Keep their bytes as an
    // invisible layout command instead of an empty paragraph. \noindent still
    // needs its editable paragraph: it is the paragraph switch, not a declaration.
    // Unmodelled textpos/background commands stay Raw and byte-exact.
    if (opaqueOverlayCommand(text.trim())) return rawNode(block);
    if (!blankLine && text.trim() && !/^\\(?:no)?indent(?![A-Za-z])/.test(text.trim())) return {type:'layoutCommand', attrs:{command:text.trim()}};
  }
  if (content) {
    const declaration=declarationAttrs(options.declaration??null,track.end);
    const attrs = {
      ...wrapped.attrs,
      ...(blankLine && {blankLine}),
      ...(declaration && {texDeclaration: declaration}),
      ...(options.colors?.explicit&&{paragraphColor:colorHex(mixedColor(options.colors.current,options.colors))}),
      ...(indentation && {
        indent: indentation[1] === 'indent',
        ...(indentation[1] === 'indent' && {explicitIndent:true}),
      }),
    };
    return { type: 'paragraph', ...(Object.keys(attrs).length && { attrs }), content };
  }
  const tikzSource=block.trim();
  const tikzBlock=/^\\resizebox\{[^{}]*\}\{!\}\{/.test(tikzSource)?tikzSource.replace(/^\\resizebox\{[^{}]*\}\{!\}\{%?\s*/,'').replace(/%?\s*\}$/,''):tikzSource;
  if(/^\\begin\{(?:tikzpicture|circuitikz)\}[\s\S]*\\end\{(?:tikzpicture|circuitikz)\}$/.test(tikzBlock)) {
    return {type:'documentImage',attrs:{tikzSource:block.trim(),tikzEditor:tikzLooksCircuit(tikzBlock)?'circuit':'general',centered:true,align:'center'}};
  }
  return { type: 'raw', attrs: { source: block } };
}

function splitParagraphs(block) {
  const parts = [];
  let start = 0;
  for (const token of sourceStructure(block)) {
    if (token.value === '\\par' && token.topLevel) {
      parts.push(block.slice(start, token.index));
      start = token.end;
    }
  }
  parts.push(block.slice(start));
  return parts;
}

export function structuralCommandAt(source,token,engine){
  if(token.kind!=='command')return null;
  const list=/^\\(tableofcontents|listoffigures|listoftables)$/.exec(token.value);
  const toc=Boolean(list);
  const title=toc?null:headingAt(source,token.index,headingBase);
  const structural=/^\\(?:appendix|frontmatter|mainmatter|backmatter|newpage|clearpage|cleardoublepage|pagebreak|hrule)$/.test(token.value);
  const layout=/^\\(?:pagestyle|thispagestyle)\{[^{}]*\}|^\\(?:maketitle\b|mbox\{\})/.exec(source.slice(token.index));
  // Page-object state changes (pagecolor and background.sty's this-page
  // markers) are block-level like \thispagestyle, not ordinary text.
  const overlay=engine==='lualatex'?null:
    /^(?:\\pagecolor\{[^{}]*\}|\\nopagecolor(?![A-Za-z])|\\BgThispage(?![A-Za-z])|\\NoBgThispage(?![A-Za-z]))/.exec(source.slice(token.index));
  if(!toc&&!title&&!structural&&!layout&&!overlay)return null;
  return {toc,list:list?.[1]??null,title,structural,layout:layout??overlay,
    end:title?.end??(layout?token.index+layout[0].length:overlay?token.index+overlay[0].length:token.end)};
}

function importSegment(block,options) {
  const nodes = [];
  let cursor = 0, displayEnd = null;
  function append(node, mathEnd = null) {
    if (node?.type === 'paragraph' && displayEnd !== null) {
      const start = trivia(block,displayEnd);
      const blank = Array.from(sourceStructure(block.slice(displayEnd,start))).some(token => token.kind === 'blank');
      if (!blank) node = {...node,attrs:{...node.attrs,afterDisplay:true}};
    }
    if (node) nodes.push(node);
    displayEnd = mathEnd;
  }
  for (const token of sourceStructure(block)) {
    if (!token.topLevel || token.index<cursor) continue;
    if (token.kind==='opaque') {
      const prefix=block.slice(cursor,token.index);
      if (prefix.trim()) append(trivia(prefix)===prefix.length?rawNode(prefix):importBlock(prefix,options));
      const end=token.end+(block.slice(token.end).match(/^\s*/)?.[0].length??0);
      append(rawNode(block.slice(prefix.trim()?token.index:cursor,end)));
      cursor=end;
      continue;
    }
    // The scanner keeps nested environments and literal content opaque. Split
    // any top-level environment from the surrounding text, even without a
    // preceding blank line (TeX does not require one). Unknown environments
    // stay Raw, but the prefix/suffix still render as paragraphs.
    const environment=token.kind==='begin'?
      (/^\\begin\{([^{}\r\n]+)\}$/.exec(token.value)?.[1]??null):null;
    const closing=environment&&environmentEnd(block,token.index,environment);
    if(environment==='math'&&closing&&supportedMathBody(block.slice(token.end,closing.start)))continue;
    if(closing) {
      const prefix=block.slice(cursor,token.index);
      const start=prefix.trim()?token.index:cursor;
      if(prefix.trim()) {
        const before=trivia(prefix)===prefix.length?rawNode(prefix):importBlock(prefix,options);
        append(before);
        const colors=bodyColorContext(prefix,options.colors);
        if(colors!==options.colors)options={...options,colors};
      }
      // Whitespace remains owned by the original environment source. Comments
      // between environments stay opaque rather than being discarded as text.
      const end=closing.end+(block.slice(closing.end).match(/^\s*/)?.[0].length??0);
      const imported=importBlock(block.slice(start,end),options);
      append(imported,imported?.type==='mathBlock'?closing.end:null);
      cursor=trivia(block,end);
      if(cursor>end)nodes.push(rawNode(block.slice(end,cursor)));
      continue;
    }
    if (token.kind==='inlineMath' && !supportedMathBody(token.latex)) {
      append(importBlock(block.slice(cursor,token.index),options));
      append(rawNode(block.slice(token.index,token.end)));
      cursor=token.end;
      continue;
    }
    if (token.kind==='displayMath') {
      const before=importBlock(block.slice(cursor,token.index),options);
      append(before);
      if (supportedMathBody(token.latex))
        append({type:'mathBlock',attrs:{latex:token.latex,display:true,delimiter:token.delimiter}},token.end);
      else {
        const source=block.slice(token.index,token.end);
        const imported=options.engine==='xelatex'&&importNiceMatrix(source,inlineContent,
          options.environmentDefinitions,options.colors);
        append(imported||rawNode(source),imported?token.end:null);
      }
      cursor=token.end;
      continue;
    }
    const declaration=counterDeclarationAt(block,token.index);
    if(declaration){append(importBlock(block.slice(cursor,token.index),options));append({type:'counterDirective',attrs:{latex:declaration.latex}});cursor=declaration.to;continue;}
    const command=structuralCommandAt(block,token,options.engine);
    if(!command)continue;
    const {toc,title,structural,layout,end}=command;
    append(importBlock(block.slice(cursor, token.index),options));
    if (toc) append(importBlock(token.value,options));
    else if(structural)append(importBlock(token.value,options));
    else if(layout)append({type:'layoutCommand',attrs:{command:layout[0]}});
    else append(heading(title.name,title.star,title.short,title.title,title.label,title.labelSource) ?? rawNode(block.slice(token.index,title.end)));
    cursor = end;
    // The line ending after a structural command belongs to the separator the
    // canonical serializer re-creates; leaving it on the remainder would
    // double it (and drift one byte) on full regeneration.
    if(block[cursor]==='\r'&&block[cursor+1]==='\n')cursor+=2;
    else if(block[cursor]==='\n'||block[cursor]==='\r')cursor+=1;
  }
  append(importBlock(block.slice(cursor),options));
  return nodes;
}

export function importBlocks(block, options={}) {
  if (Array.from(sourceStructure(block)).some(token => token.kind === 'invalid')) return [rawNode(block)];
  if((options.environmentDepth??0)>32)return [rawNode(block)];
  const importChildren=(source,declaration,colors)=>importBlocks(source,{groups:true,documentClass:options.documentClass,environmentDepth:(options.environmentDepth??0)+1,declaration,colors,
    ...(options.engine==='xelatex'&&{engine:options.engine,environmentDefinitions:options.environmentDefinitions})});
  if(options.engine!=='lualatex'&&options.engine!=='pdflatex'&&/^\s*\\noindent(?![A-Za-z])/.test(block)){
    const floatTypes=options.engine==='xelatex'?declaredFloatTypes(options.environmentDefinitions):null;
    const table=importExtendedTabular(block,text=>inlineContent(text,false,{colors:options.colors}),options.colors,
      options.engine==='xelatex'?options.environmentDefinitions:undefined,options.engine==='xelatex',floatTypes);
    if(table)return [table];
  }
  const textEnvironment=importTextEnvironment(block,importChildren,options);
  if(textEnvironment)return [textEnvironment];
  const knownTheorems=options.engine==='xelatex'&&options.environmentDefinitions?.theorems?.size
    ? new Set([...Object.keys(theoremNames),...options.environmentDefinitions.theorems.keys()])
    : null;
  const theorem=theoremParts(block,knownTheorems?{kinds:knownTheorems}:undefined);
  if(theorem) {
    const content=parseDocument(theorem.body,{fragment:true}).blocks.flatMap(importBlocks);
    if (content.some(node => node.type === 'raw')) return [rawNode(block)];
    return [{type:'theoremBlock',attrs:{kind:theorem.kind,title:theorem.title},content:content.length?content:[{type:'paragraph'}]}];
  }
  const styled=tableStyleParts(block);
  if(styled&&Object.keys(styled.attrs).length){
    const node=importBlock(styled.body);
    if(node?.type==='table')return [{...node,attrs:{...node.attrs,...styled.attrs}}];
  }
  const listingSource=block.trim();
  const listing = /^\\begin\{lstlisting\}(?:\[language=([A-Za-z0-9+_-]+)\])?\r?\n([\s\S]*?)\r?\n\\end\{lstlisting\}$/.exec(listingSource);
  if (listing) return [{type:'codeBlock',attrs:{language:listing[1]??null,listingSource},content:listing[2]?[{type:'text',text:listing[2]}]:[]}];
  return splitParagraphs(block).flatMap(part=>importSegment(part,options));
}
