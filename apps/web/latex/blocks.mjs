import {printEnd} from './package-print.mjs';
import {bibliographyParts} from './inline-bibliography.mjs';
import {literalGeometryScope} from './geometry.mjs';
import {BIBTEX_STYLES} from '../bib/tex-citations.mjs';
import {isUnicodeLatex} from './packages.mjs';
import {codeListing,mintedLayout} from './code-listing.mjs';
import {counterDeclarationAt} from './counter-declarations.mjs';
import {importedCellAttributes} from './table-spans.mjs';
import { escapeText, parseInline, textCommands } from './inline.mjs';
import { parseTable } from './tables.mjs';
import { parseImageBlock, tikzLooksCircuit } from './images.mjs';
import { theoremParts, replayParts, theoremNames } from './theorem.mjs';
import { CUSTOM_LIST_ENVIRONMENTS, customListDefinitionVerified } from './custom-lists.mjs';
import {
  listStyleForLabel, listLabel, bulletLabel, bulletMarker, parseEnumitemOptions,
  enumitemModel, parseEnumitemDeclarations, enumitemHierarchy, enumitemShortLabel,
  parseEnumerateTemplate, listConfiguration, mathBulletMarker, pifontSymbolCode,
  parseListCounter, parseListLengthDeclarations,
} from './list-numbering.mjs';
import {groupEnd,skipTrivia,sourceStructure,staticCommands,algorithmEnd,BLOCK_3E_BLOCK_ENVIRONMENTS,BLOCK_3E_ENVIRONMENT_INFO,BLOCK_3E_UNRESOLVED_ENVIRONMENTS,literalEnvironmentOpening,literalEnvironmentClose} from './source-structure.mjs';
import {mathSpan} from './math-delimiters.mjs';
import {isMagazineFragment,parseDocument} from './document.mjs';
import {headingAt} from './headings.mjs';
import {parseTableFloat,floatTypeConfiguration} from './table-floats.mjs';
import {captionCommandAt,labelCommandAt} from './caption-model.mjs';
import {importTblr,environmentEnd,trivia,group} from './tblr.mjs';
import {importTabularx,importLongtable,importXtabular,importExtendedTabular,importDelarrayArray,importThreeparttable} from './tabularx.mjs';
import {importTabu} from './tabu.mjs';
import {xtabDeclaration,xtabSourceAt} from './xtab-source.mjs';
import {importNiceMatrix} from './nicematrix.mjs';
import {importTabbing} from './tabbing.mjs';
import {importDesctabular} from './desctabular.mjs';
import {importTextEnvironment} from './text-environments.mjs';
import {bodyColorContext,colorHex,mixedColor,standaloneColorDeclaration,colorContext} from './colors.mjs';
import {tableStyleParts} from './table-styles.mjs';
import {namedFontSizes} from './typeset-layout.mjs';
import {displayEnvironment,scientificMathSourceOnly,subequationsParts,supportedDisplayBody,supportedMathBody} from './math-environments.mjs';
import {environmentOwner,environmentWrapper,environmentListDefinition,literalEnvironmentSafety,algorithmEnvironmentDescriptor,fancyvrbEnvironmentDescriptor,directWrapperEnvironmentDescriptor,BLOCK_3E_DIRECT_WRAPPER_ENVIRONMENTS,literalEnvironmentRecord,mintedRawDiagnostics,block3DExecutionBoundary,definitionEnvironmentDescriptor,block3ESideEffectProfile,exerciseClassProfile} from './environment-definitions.mjs';
import {FANCYVRB_ENVIRONMENTS} from './fancyvrb.mjs';
import {importTcolorboxRaster} from './tcolorbox-raster.mjs';
import {sidecapConfiguration} from './sidecap.mjs';
import {lineNumberCommandAt,marginNoteCommandAt} from './line-notes.mjs';
import {floatrowConfiguration} from './floatrow.mjs';
import {isColumnBreakSource,parseMulticolumn} from './multicols.mjs';
import {acronymListPrefix,isAcronymEnvironmentSource,isAcroPrintSource} from './acronyms.mjs';
import {isGlossaryPrintSource} from './glossaries.mjs';
import {importAlgorithmicBlock} from './algorithmic.mjs';
import {importAlgorithm2eBlock} from './algorithm2e.mjs';

// TeX skips the endline and following indentation after a control word.
export const paragraphIndentPrefix = /^\\(noindent|indent)(?![A-Za-z])[ \t]*(?:(?:\r\n?|\n)[ \t]*)?/;

let namedSizes = namedFontSizes('');
export function setNamedFontSizes(sizes) { namedSizes = sizes; }

// A preset rewrites the preamble on save. Use it only when all the
// authored vertical boundaries match, including interior and double rules.
function importedBorderMode({rows,trailing,partialRules,columnLayout}){
  if(partialRules||!rows[0].rules.includes('\\hline')||!trailing.includes('\\hline'))return null;
  if(trailing.length>1||rows.some(row=>row.rules.length>1))return null;
  const edges=columnLayout.boundaries;
  if(rows.every(row=>row.rules.includes('\\hline')))
    return edges.every(edge=>edge.rules===1)?'grid':'horizontal';
  return edges.every((edge,i)=>edge.rules===(i===0||i===edges.length-1?1:0))?'outer':'ends';
}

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
    if(row.ruleTop?.[index])attrs.ruleTop=true;
    if(right?.rules&&end>=specs.length)attrs.ruleRight='true';
    return attrs;
  });
}

const rawNode = (source, metadata) => ({type:'raw', attrs:{source, ...(metadata ?? {})}});

function block3eLiteralName(source) {
  return /^\s*\\begin\{([^{}\r\n]+)\}/.exec(source)?.[1] ?? null;
}

function literalCodeBlockAllowed(name, options) {
  const definitions = options.environmentDefinitions;
  if (!definitions) {
    if (!isUnicodeLatex(options.engine)) return true;
    return name === 'verbatim' || name === 'verbatim*' || name === 'lstlisting';
  }
  if (!isUnicodeLatex(options.engine)) {
    return name === 'verbatim' || name === 'verbatim*' || name === 'lstlisting';
  }
  const owner = environmentOwner(name, definitions);
  if (name === 'verbatim' || name === 'verbatim*') {
    return owner.owner === 'kernel' ||
      (owner.owner === 'package' && owner.package === 'verbatim');
  }
  if (name === 'lstlisting') {
    return owner.owner === 'package' && owner.package === 'listings';
  }
  const descriptor = fancyvrbEnvironmentDescriptor(name, definitions);
  if (descriptor) return descriptor.kind === 'fancyvrb';
  if (BLOCK_3E_DIRECT_WRAPPER_ENVIRONMENTS.has(name)) {
    const wrapper = directWrapperEnvironmentDescriptor(name, definitions);
    return wrapper?.kind === 'verbatim-wrapper' || wrapper?.kind === 'listings-wrapper';
  }
  return false;
}

function allttBlockAllowed(options) {
  if (options.engine && !isUnicodeLatex(options.engine)) return false;
  if (!options.environmentDefinitions) return true;
  const owner = environmentOwner('alltt', options.environmentDefinitions);
  return owner.owner === 'package' && owner.package === 'alltt';
}

function literalBodySpan(source, name) {
  const open = /^\s*\\begin\{([^{}\r\n]+)\}[ \t]*/.exec(source);
  if (!open || open[1] !== name) return null;
  const headerEnd = open[0].length;
  const lineEnd = /^[ \t]*(\r\n|\r|\n)/.exec(source.slice(headerEnd));
  if (!lineEnd) return null;
  const from = headerEnd + lineEnd[0].length;
  const close = literalEnvironmentClose(source, name, from);
  if (close.unbounded || source.slice(close.end).trim()) return null;
  const compact = close.index === from;
  const to = compact ? from : close.index - (source[close.index - 2] === '\r' ? 2 : 1);
  return {from, to, compact, eol: lineEnd[1]};
}

const ALGORITHM_LITERAL_ENVIRONMENTS = new Map([
  ...BLOCK_3E_ENVIRONMENT_INFO,
  ['algorithm*', {capture: 'opaque', packages: ['algorithm'], required: 0, optional: 1}],
]);

function algorithmSkipTrivia(source, index) {
  const trivia = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  trivia.lastIndex = index;
  trivia.exec(source);
  return trivia.lastIndex;
}

function algorithmHeader(source, start, name) {
  const marker = '\\begin{' + name + '}';
  if (!source.startsWith(marker, start)) return null;
  let cursor = start + marker.length;
  const at = algorithmSkipTrivia(source, cursor);
  let placement = null, placementFrom = null, placementTo = null;
  if (source[at] === '[') {
    const end = groupEnd(source, at);
    if (end < 0) return null;
    placement = source.slice(at + 1, end - 1);
    placementFrom = at;
    placementTo = end;
    cursor = end;
  }
  return {marker, placement, placementFrom, placementTo,
    bodyStart: cursor, open: source.slice(start, cursor)};
}

function algorithmCloseSpan(source, start, name) {
  const marker = '\\begin{' + name + '}';
  if (!source.startsWith(marker, start)) return null;
  let cursor = start + marker.length;
  const at = algorithmSkipTrivia(source, cursor);
  if (source[at] === '[') {
    const end = groupEnd(source, at);
    if (end < 0) return null;
    cursor = end;
  }
  const literal = literalEnvironmentClose(source, name, cursor, false, ALGORITHM_LITERAL_ENVIRONMENTS);
  const close = literal && !literal.unbounded ? literal : algorithmEnd(source, name, cursor);
  return close ? {start: close.index, end: close.end} : null;
}

function algorithmSnapshot(node) {
  if (node?.attrs?.environmentSource)
    return {type: 'raw', attrs: {source: node.attrs.environmentSource.source}};
  if (node?.attrs?.algorithmicSource)
    return {type: 'raw', attrs: {source: node.attrs.algorithmicSource.source}};
  if (node?.attrs?.algorithm2eSource)
    return {type: 'raw', attrs: {source: node.attrs.algorithm2eSource.source}};
  return structuredClone(node);
}

function algorithmEnvironmentInfo(name, options) {
  const definitions = options.environmentDefinitions;
  if (options.engine && !isUnicodeLatex(options.engine)) return null;
  if (isUnicodeLatex(options.engine) && !definitions) return null;
  let descriptor = null;
  if (definitions) {
    descriptor = algorithmEnvironmentDescriptor(name, definitions);
    if (!descriptor?.structured) return null;
  } else {
    descriptor = {
      kind: 'algorithm', structured: true, safety: 'safe-subset',
      provider: {kind: 'package', package: 'algorithm', name: 'algorithm'},
      package: 'algorithm', counter: 'algorithm', extension: 'loa',
      placement: 'htbp', defaultPlacement: 'htbp', style: 'ruled', within: null,
      displayName: 'Algorithm', listName: 'List of Algorithms',
      captionPosition: 'above', options: [],
    };
  }
  const preamble = options.preamble ?? definitions?.preamble ?? '';
  const config = floatTypeConfiguration(preamble);
  let entry = config.types.get('algorithm') ?? null;
  if (entry?.opaque) entry = null;
  const provider = descriptor.provider?.kind === 'package'
    ? descriptor.package
    : (entry?.provider ?? descriptor.provider?.declaration ?? 'document');
  const style = entry?.style ?? descriptor.style ?? 'ruled';
  const within = entry?.within ?? descriptor.within ?? null;
  const counter = entry?.counter ?? descriptor.counter ?? 'algorithm';
  const defaultPlacement = entry?.placement ?? descriptor.defaultPlacement ?? 'htbp';
  const displayName = entry?.displayName ?? descriptor.displayName ?? 'Algorithm';
  const listName = entry?.listName ?? descriptor.listName ?? 'List of Algorithms';
  const captionPosition = ['ruled', 'plaintop', 'algoruled', 'tworuled', 'boxruled'].includes(style)
    ? 'above' : 'below';
  const algorithm2eProfile = descriptor.algorithm2e ?? entry?.algorithm2e ?? null;
  const algorithm2eOptions = descriptor.options ?? algorithm2eProfile?.options ?? entry?.options ?? [];
  return {
    provider, style, within, counter, defaultPlacement, displayName, listName,
    extension: entry?.extension ?? descriptor.extension ?? 'loa',
    captionPosition, algorithm2eProfile, algorithm2eOptions,
  };
}

function importAlgorithmBlock(block, options = {}) {
  if ((options.environmentDepth ?? 0) > 32) return null;
  const source = block;
  const start = source.length - source.trimStart().length;
  const open = /^\\begin\{(algorithm\*?)\}/.exec(source.slice(start));
  if (!open) return null;
  const name = open[1];
  const info = algorithmEnvironmentInfo(name, options);
  if (!info) return options.engine && !isUnicodeLatex(options.engine) ? null : rawNode(block);
  const header = algorithmHeader(source, start, name);
  const close = algorithmCloseSpan(source, start, name);
  if (!header || !close) return null;
  if (source.slice(close.end).trim()) return null;
  const bodyStart = header.bodyStart, bodyEnd = close.start;
  const body = source.slice(bodyStart, bodyEnd);
  const excluded = [];
  let caption = null, continued = false;
  const labels = [];
  for (const token of sourceStructure(body)) {
    if (!token.topLevel) continue;
    if (token.kind === 'command' && (token.value === '\\caption' || token.value === '\\topcaption')) {
      if (caption) return rawNode(block);
      const parsed = captionCommandAt(body, token.index);
      if (!parsed) return rawNode(block);
      caption = parsed;
      excluded.push([bodyStart + token.index, bodyStart + parsed.to]);
      continue;
    }
    if (token.kind === 'command' && token.value === '\\label') {
      const parsed = labelCommandAt(body, token.index);
      if (!parsed) return rawNode(block);
      labels.push({value: parsed.value, from: bodyStart + token.index, to: bodyStart + parsed.to});
      excluded.push([bodyStart + token.index, bodyStart + parsed.to]);
      continue;
    }
    if (token.kind === 'command' && token.value === '\\ContinuedFloat') {
      continued = true;
      excluded.push([bodyStart + token.index, bodyStart + token.end]);
    }
  }
  const captionFullFrom = caption ? bodyStart + caption.from : null;
  for (const label of labels) label.beforeCaption = !caption || label.from < captionFullFrom;
  let captionEntry = null;
  if (caption) {
    const inner = source.slice(bodyStart + caption.bodyRange.from, bodyStart + caption.bodyRange.to);
    const inline = inner.trim()
      ? inlineContent(inner, false, {colors: options.colors, declaration: options.declaration,
        acronym: options.acronym, glossary: options.glossary})
      : [];
    if (!inline) return rawNode(block);
    const paragraph = {type: 'paragraph', attrs: {algorithmCaption: true},
      ...(inline.length ? {content: inline} : {})};
    captionEntry = {from: bodyStart + caption.bodyRange.from,
      to: bodyStart + caption.bodyRange.to, nodes: [paragraph]};
  }
  const entries = [];
  if (captionEntry) entries.push(captionEntry);
  excluded.sort((left, right) => left[0] - right[0]);
  let algorithm2eParsed = null;
  if (info.provider === 'algorithm2e') {
    const ranges = [];
    let rangeCursor = bodyStart;
    for (const [from, to] of excluded) {
      if (from > rangeCursor) ranges.push([rangeCursor, Math.min(from, bodyEnd)]);
      rangeCursor = Math.max(rangeCursor, to);
    }
    if (rangeCursor < bodyEnd) ranges.push([rangeCursor, bodyEnd]);
    const nonEmpty = ranges.filter(([from, to]) => source.slice(from, to).trim());
    if (nonEmpty.length > 1) return rawNode(block);
    if (nonEmpty.length === 1) {
      const [rangeFrom, rangeTo] = nonEmpty[0];
      const slice = source.slice(rangeFrom, rangeTo);
      const lead = slice.length - slice.trimStart().length;
      const trail = slice.length - slice.trimEnd().length;
      const contentStart = rangeFrom + lead;
      const contentEnd = rangeTo - trail;
      const contentSource = source.slice(contentStart, contentEnd);
      algorithm2eParsed = importAlgorithm2eBlock(contentSource, {
        engine: options.engine,
        preamble: options.preamble ?? options.environmentDefinitions?.preamble ?? '',
        environmentDefinitions: options.environmentDefinitions,
        algorithm2eProfile: info.algorithm2eProfile,
        algorithm2eOptions: info.algorithm2eOptions,
        colors: options.colors, declaration: options.declaration,
        acronym: options.acronym, glossary: options.glossary,
      }, (text, groups, extra) => inlineContent(text, groups, extra));
      if (!algorithm2eParsed) return rawNode(block);
      entries.push({from: contentStart, to: contentEnd, nodes: [algorithm2eParsed]});
    }
  }
  const childOptions = {...options, groups: true,
    environmentDepth: (options.environmentDepth ?? 0) + 1};
  const addSegment = (from, to) => {
    if (to <= from || !source.slice(from, to).trim()) return;
    const raw = source.slice(from, to);
    const nodes = importBlocks(raw, childOptions);
    if (!nodes.length) return;
    entries.push({from, to, nodes});
  };
  const addRange = (rangeStart, rangeEnd) => {
    if (rangeEnd <= rangeStart || !source.slice(rangeStart, rangeEnd).trim()) return;
    const slice = source.slice(rangeStart, rangeEnd);
    let segmentStart = rangeStart;
    for (const token of sourceStructure(slice)) {
      if (!token.topLevel) continue;
      const from = rangeStart + token.index, to = rangeStart + token.end;
      if (from < segmentStart) continue;
      if (token.kind === 'blank' || token.value === '\\par') {
        addSegment(segmentStart, from);
        segmentStart = to;
        continue;
      }
      if (token.kind === 'displayMath') {
        addSegment(segmentStart, from);
        addSegment(from, to);
        segmentStart = to;
        continue;
      }
      if (token.kind === 'begin') {
        const nested = /^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
        if (!nested) continue;
        const literal = literalEnvironmentClose(source, nested, to, false, ALGORITHM_LITERAL_ENVIRONMENTS);
        let closeEnd = literal && !literal.unbounded ? literal.end : null;
        if (closeEnd === null) closeEnd = environmentEnd(source, from, nested)?.end ?? null;
        if (closeEnd === null || closeEnd > rangeEnd) break;
        addSegment(segmentStart, from);
        addSegment(from, closeEnd);
        segmentStart = closeEnd;
      }
    }
    addSegment(segmentStart, rangeEnd);
  };
  if (info.provider !== 'algorithm2e') {
    let cursor = bodyStart;
    for (const [from, to] of excluded) {
      if (from < cursor) { cursor = Math.max(cursor, to); continue; }
      addRange(cursor, from);
      cursor = Math.max(cursor, to);
    }
    addRange(cursor, bodyEnd);
  }
  entries.sort((left, right) => left.from - right.from);
  const content = [], parts = [];
  for (const entry of entries) {
    const index = content.length;
    content.push(...entry.nodes);
    parts.push({from: entry.from, to: entry.to, index, count: entry.nodes.length,
      nodes: entry.nodes.map(algorithmSnapshot),
      protected: entry.nodes.some(node => node.type === 'raw')});
  }
  if (!content.length) content.push({type: 'paragraph'});
  const explicitPlacement = header.placement;
  const effectivePlacement = explicitPlacement ?? info.defaultPlacement;
  const fixed = effectivePlacement != null && effectivePlacement.includes('H');
  const captionSource = caption
    ? source.slice(bodyStart + caption.bodyRange.from, bodyStart + caption.bodyRange.to)
    : null;
  const parsedAlgorithm2e = algorithm2eParsed?.attrs?.algorithm2eSource ?? null;
  const attrs = {
    latexEnvironment: name,
    environmentSource: {source, name, parts, count: content.length},
    placement: explicitPlacement,
    caption: captionSource,
    shortCaption: caption?.short ?? null,
    captionStarred: caption ? !caption.numbered : false,
    captionCommand: caption?.command ?? null,
    captionPosition: parsedAlgorithm2e?.caption?.position ?? info.captionPosition,
    ...(info.algorithm2eProfile && {algorithm2e: info.algorithm2eProfile}),
    ...(parsedAlgorithm2e && {
      algorithmBlockStyle: parsedAlgorithm2e.profile.finalBlockStyle,
      algorithmEndStyle: parsedAlgorithm2e.profile.finalEndStyle,
      algorithmLinesNumbered: parsedAlgorithm2e.profile.finalLinesNumbered,
      algorithmSemicolon: parsedAlgorithm2e.profile.finalPrintSemicolon,
      algorithmCaptionRules: parsedAlgorithm2e.caption.rules,
    }),
    label: labels[0]?.value ?? null,
    labelBeforeCaption: labels[0]?.beforeCaption ?? false,
    ...(labels.length ? {labels: labels.map(label => ({key: label.value, beforeCaption: label.beforeCaption}))} : {}),
    continuedFloat: continued,
    floatType: 'algorithm',
    floatEnvironment: name,
    floatStarred: name.endsWith('*'),
    counter: info.counter,
    listExtension: info.extension,
    defaultPlacement: info.defaultPlacement,
    fixed,
    deferred: !fixed,
    floatProvider: info.provider,
    algorithmStyle: parsedAlgorithm2e?.style ?? info.style,
    captionName: info.displayName,
    listName: info.listName,
  };
  return {type: 'blockquote', attrs, content};
}

function listingContext(options) {
  const definitions = options.environmentDefinitions ?? null;
  const preamble = options.preamble ?? definitions?.preamble ?? '';
  let colors = options.colors ?? null;
  if (!colors && preamble) colors = colorContext(preamble, definitions?.packages ?? []);
  let fontSizes = options.fontSizes ?? null;
  if (!fontSizes) {
    try { fontSizes = namedFontSizes(preamble); } catch { fontSizes = null; }
  }
  const upquote = options.upquote ?? Boolean(definitions?.packages?.some(entry => entry.name === 'upquote'));
  return {preamble, environmentDefinitions: definitions, colors, fontSizes, upquote,
    configuration: options.listingConfiguration,
    ...(options.fancyvrbConfiguration && {fancyvrbConfiguration: options.fancyvrbConfiguration})};
}
function literalCodeBlockNode(block, options) {
  const source = block.trim();
  const strict = isUnicodeLatex(options.engine) ||
    (options.engine !== 'pdflatex' &&
      Boolean(options.environmentDefinitions?.preamble));
  const listing = codeListing(source, strict ? listingContext(options) : {});
  if (!listing) return rawNode(block);
  if (listing.profile?.kind === 'verbatim') {
    const body = source.slice(listing.from, listing.to);
    return {type: 'codeBlock', attrs: {
      language: null, listingSource: source,
      ...(listing.profile.wrapper && {listingProfile: listing.profile}),
    }, content: body ? [{type: 'text', text: body}] : []};
  }
  if (strict) {
    if (!listing.structured) return rawNode(block);
    const body = source.slice(listing.from, listing.to);
    return {type: 'codeBlock', attrs: {
      language: listing.profile.language ?? listing.language ?? null,
      dialect: listing.profile.dialect ?? listing.dialect ?? null,
      listingSource: source,
      caption: listing.profile.caption ?? null,
      shortCaption: listing.profile.shortCaption ?? null,
      label: listing.profile.label ?? null,
      listingProfile: listing.profile,
    }, content: body ? [{type: 'text', text: body}] : []};
  }
  if (!listing.legacyValid) return rawNode(block);
  const body = source.slice(listing.from, listing.to);
  return {type: 'codeBlock', attrs: {language: listing.legacyLanguage ?? listing.language, listingSource: source},
    content: body ? [{type: 'text', text: body}] : []};
}
export function definitionMathWrapperSpans(latex, wrappers) {
  if (!Array.isArray(wrappers) || !wrappers.length) return [];
  const spans = [];
  let cursor = 0;
  for (const wrapper of wrappers) {
    let open = -1, openEnd = -1, search = cursor;
    while (search < latex.length) {
      open = latex.indexOf('\\begin{array}', search);
      if (open < 0) return null;
      let at = open + '\\begin{array}'.length;
      const option = /^\s*(?:\[[tcb]\]\s*)?/.exec(latex.slice(at));
      at += option ? option[0].length : 0;
      if (latex[at] !== '{') return null;
      const specEnd = groupEnd(latex, at);
      if (specEnd < 0) return null;
      const spec = latex.slice(at, specEnd);
      if (spec.replace(/\s+/g, '') === String(wrapper.columnsRaw ?? '').replace(/\s+/g, '')) {
        openEnd = specEnd;
        break;
      }
      search = open + '\\begin{array}'.length;
    }
    if (open < 0 || openEnd < 0) return null;
    const close = environmentEnd(latex, open, 'array');
    if (!close || close.start < openEnd) return null;
    spans.push({openStart: open, openEnd, closeStart: close.start, closeEnd: close.end});
    cursor = close.end;
  }
  return spans;
}

export function restoreDefinitionMathEnvironments(latex, wrappers) {
  if (!Array.isArray(wrappers) || !wrappers.length) return latex;
  const spans = definitionMathWrapperSpans(latex, wrappers);
  if (!spans || spans.length !== wrappers.length) return null;
  let output = '', cursor = 0;
  for (let index = 0; index < wrappers.length; index++) {
    const span = spans[index], wrapper = wrappers[index];
    output += latex.slice(cursor, span.openStart) + wrapper.sourceBegin +
      latex.slice(span.openEnd, span.closeStart) + wrapper.sourceEnd;
    cursor = span.closeEnd;
  }
  return output + latex.slice(cursor);
}

export function projectDefinitionMathEnvironments(source, definitions) {
  if (!definitions) return null;
  let output = '', cursor = 0;
  const wrappers = [];
  for (const token of sourceStructure(source)) {
    if (token.index < cursor || token.kind !== 'begin') continue;
    const name = /^\\begin\{([^{}\r\n]+)\}$/.exec(token.value)?.[1];
    if (!name) continue;
    const descriptor = definitionEnvironmentDescriptor(name, definitions);
    if (descriptor?.definitionType !== 'math-array') continue;
    const marker = '\\begin{' + name + '}';
    if (!source.startsWith(marker, token.index)) continue;
    const at = skipTrivia(source, token.index + marker.length);
    if (source[at] !== '{') return null;
    const argEnd = groupEnd(source, at);
    if (argEnd < 0) return null;
    const specRaw = source.slice(at, argEnd);
    if (!/^\{[lcr|]+\}$/.test(specRaw.replace(/\s+/g, ''))) return null;
    const close = environmentEnd(source, token.index, name);
    if (!close || close.start < argEnd) return null;
    const position = descriptor.mathArray?.position ?? 't';
    const wrapper = {
      name, definitionType: 'math-array', position,
      arraycolsep: descriptor.mathArray?.arraycolsep ?? null,
      columnsRaw: specRaw, sourceBegin: source.slice(token.index, argEnd),
      sourceEnd: source.slice(close.start, close.end), provider: descriptor.provider,
    };
    const arrayOpen = '\\begin{array}' + (position ? '[' + position + ']' : '') + specRaw;
    output += source.slice(cursor, token.index) + arrayOpen +
      source.slice(argEnd, close.start) + '\\end{array}';
    wrappers.push(wrapper);
    cursor = close.end;
  }
  if (!wrappers.length) return null;
  return {latex: output + source.slice(cursor), wrappers};
}

function importDefinitionMathArray(block, options) {
  if (!isUnicodeLatex(options.engine) || !options.environmentDefinitions) return null;
  const source = block.trim();
  const open = /^\s*\\begin\{([^{}\r\n]+)\}/.exec(source);
  if (!open) return null;
  const descriptor = definitionEnvironmentDescriptor(open[1], options.environmentDefinitions);
  if (descriptor?.definitionType !== 'math-array') return null;
  const close = environmentEnd(source, 0, open[1]);
  if (!close || source.slice(close.end).trim()) return null;
  const projected = projectDefinitionMathEnvironments(source, options.environmentDefinitions);
  if (!projected || projected.wrappers.length !== 1) return null;
  const span = definitionMathWrapperSpans(projected.latex, projected.wrappers)?.[0];
  if (!span || span.openStart !== 0 || span.closeEnd !== projected.latex.length) return null;
  if (!supportedMathBody(projected.latex) || scientificMathSourceOnly(projected.latex, options)) return null;
  return {type: 'mathBlock', attrs: {
    latex: projected.latex, display: true, delimiter: null,
    mathWrapperRoot: open[1], mathWrappers: projected.wrappers,
    ...(descriptor.mathArray?.arraycolsep && {mathArrayColumnSep: descriptor.mathArray.arraycolsep}),
  }};
}

function block3eUnresolvedMetadata(block, options) {
  const record = literalEnvironmentRecord(block, {
    environmentDefinitions: options.environmentDefinitions,
  });
  if (!record) return null;
  const metadata = {
    ...(record.provider && {provider: record.provider}),
    ...(record.reason && {reason: record.reason}),
    ...(record.dependencyFailures?.length && {
      dependencyFailures: record.dependencyFailures,
    }),
    ...(record.diagnostics?.length && {diagnostics: record.diagnostics}),
  };
  return Object.keys(metadata).length ? metadata : null;
}

function block3eLiteralDispatch(block, options) {
  const name = block3eLiteralName(block);
  if (!name) return null;
  const definedVerbatim = options.environmentDefinitions?.definitions?.get(name)?.kind === 'verbatim-environment';
  if (!BLOCK_3E_BLOCK_ENVIRONMENTS.has(name) && !definedVerbatim) return null;
  const sideEffectProfile = block3ESideEffectProfile(name, options.environmentDefinitions);
  if (sideEffectProfile) {
    const info = BLOCK_3E_ENVIRONMENT_INFO.get(name);
    if (sideEffectProfile.provider.kind !== 'unresolved' || sideEffectProfile.verified ||
        info?.fallback === true) return rawNode(block);
    return null;
  }
  // Step 13 unresolved audit names only become structured through an actually
  // loaded standard provider (fancyvrb for LVerbatim); everything else keeps
  // complete source plus its explicit unresolved/conflict metadata.
  if (BLOCK_3E_UNRESOLVED_ENVIRONMENTS.has(name)) {
    if (name === 'LVerbatim' && options.environmentDefinitions &&
        literalCodeBlockAllowed(name, options)) {
      return literalCodeBlockNode(block, options);
    }
    return rawNode(block, block3eUnresolvedMetadata(block, options));
  }
  if (name === 'alltt') return importAllttBlock(block, options) ?? rawNode(block);
  if (name === 'verbatim' || name === 'verbatim*' || name === 'lstlisting') {
    if (!literalCodeBlockAllowed(name, options)) return rawNode(block);
    return literalCodeBlockNode(block, options);
  }
  if (BLOCK_3E_DIRECT_WRAPPER_ENVIRONMENTS.has(name)) {
    if (!literalCodeBlockAllowed(name, options)) return rawNode(block);
    return literalCodeBlockNode(block, options);
  }
  if (name === 'minted') {
    const record = literalEnvironmentRecord(block, {environmentDefinitions: options.environmentDefinitions});
    // The body is literal text even when final typesetting needs an external lexer.
    // Only a single resolved provider owns its language and option fields.
    const provider = record?.provider;
    if (provider?.kind === 'package' && !provider.conflict && record.closed && !record.minted.missingLanguage) {
      const listing = listingNode(block);
      if (listing) {
        const layout = mintedLayout(options.preamble ?? options.environmentDefinitions?.preamble ?? '', record.minted);
        listing.attrs.listingProfile = {kind: 'minted', provider, minted: record.minted, layout};
        return listing;
      }
    }
    const diagnostics = mintedRawDiagnostics(record);
    const metadata = {
      ...(record?.provider && {provider: record.provider}),
      ...(record?.minted && {minted: record.minted}),
      ...(diagnostics.length && {diagnostics}),
    };
    return rawNode(block, Object.keys(metadata).length ? metadata : null);
  }
  const fancy = FANCYVRB_ENVIRONMENTS.has(name) || definedVerbatim;
  if (fancy) {
    if (!literalCodeBlockAllowed(name, options)) return rawNode(block);
    return literalCodeBlockNode(block, options);
  }
  if (isUnicodeLatex(options.engine) && options.environmentDefinitions) {
    const definition = definitionEnvironmentDescriptor(name, options.environmentDefinitions);
    if (definition?.definitionType === 'math-array') {
      return importDefinitionMathArray(block, options) ?? rawNode(block);
    }
    if (definition && ['minipage', 'paragraph', 'box'].includes(definition.definitionType)) {
      return null;
    }
  }
  return rawNode(block);
}

const ALLTT_SAFE_TEXT_COMMANDS = new Set([
  'textbf', 'textit', 'emph', 'textsl', 'texttt', 'textrm', 'textsf', 'textsc',
  'textup', 'textmd', 'textnormal',
]);

const ALLTT_DECLARATIONS = new Set([
  'bfseries', 'mdseries', 'itshape', 'slshape', 'sl', 'upshape', 'em',
  'rmfamily', 'sffamily', 'ttfamily', 'normalfont',
  'tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge',
]);

function allttEscapedText(text) {
  return String(text).replace(/[\\{}]/g, char => char === '\\' ? '\\textbackslash{}' : '\\' + char);
}

function allttTextMarks(state) {
  const marks = [];
  if (state.bold) marks.push({type: 'bold'});
  if (state.italic) marks.push({type: 'italic'});
  if (state.smallcaps) marks.push({type: 'smallcaps'});
  const style = {};
  if (state.family === 'rm') style.fontFamily = 'Latin Modern Roman';
  else if (state.family === 'sf') style.fontFamily = 'Latin Modern Sans';
  const size = state.size?.pt ?? (state.size?.name ? namedSizes[state.size.name] : null);
  if (size != null) style.fontSize = size + 'pt';
  if (Object.keys(style).length) marks.push({type: 'textStyle', attrs: style});
  return marks;
}

function sameMarks(left, right) {
  return JSON.stringify(left ?? []) === JSON.stringify(right ?? []);
}

function allttDisplayNode(latex) {
  return {type: 'mathBlock', attrs: {latex, display: true, delimiter: '\\['}};
}

function allttInlineNode(latex) {
  return {type: 'math', attrs: {latex, display: false, delimiter: '\\('}};
}

function parseAllttBody(source, bodyStart, bodyEnd, options) {
  const body = source.slice(bodyStart, bodyEnd);
  const content = [], parts = [];
  const baseState = {bold: false, italic: false, family: 'tt', size: null, smallcaps: false};
  let state = {...baseState};
  const stack = [];
  let current = null;
  let displayLine = false, afterDisplay = false;
  let pos = 0, lineStart = 0;

  const startCurrent = from => {
    if (!current) current = {from, children: [], ranges: []};
  };
  const marksNow = () => allttTextMarks(state);
  const fail = () => { throw new Error('alltt-unsupported'); };
  const emitText = (text, from, to) => {
    if (!text) return;
    const marks = marksNow();
    const last = current.children.at(-1), lastRange = current.ranges.at(-1);
    if (last?.type === 'text' && sameMarks(last.marks, marks) &&
        lastRange?.kind === 'text' && lastRange.to === from) {
      last.text += text;
      lastRange.to = to;
    } else {
      current.children.push({type: 'text', text, ...(marks.length ? {marks} : {})});
      current.ranges.push({kind: 'text', from, to});
    }
  };
  const flushCurrent = (to, from = current?.from ?? bodyStart + lineStart) => {
    if (!current) current = {from, children: [], ranges: []};
    const index = content.length;
    const node = {type: 'paragraph', ...(current.children.length ? {content: current.children} : {})};
    const children = structuredClone(current.children);
    content.push(node);
    parts.push({kind: 'paragraph', index, from: current.from ?? from, to, node: structuredClone(node),
      children, ranges: current.ranges});
    current = null;
  };
  const pushDisplay = (latex, from, to) => {
    const index = content.length;
    const node = allttDisplayNode(latex);
    content.push(node);
    parts.push({kind: 'mathBlock', index, from, to, innerFrom: from + 2, innerTo: to - 2,
      node: structuredClone(node)});
  };
  const handleNewline = length => {
    const newlineStart = bodyStart + pos;
    if (displayLine) {
      displayLine = false;
      afterDisplay = false;
    } else {
      flushCurrent(newlineStart);
    }
    pos += length;
    lineStart = pos;
  };
  try {
    while (pos < body.length) {
      const char = body[pos];
      if (char === '\r' || char === '\n') {
        handleNewline(char === '\r' && body[pos + 1] === '\n' ? 2 : 1);
        continue;
      }
      if (char === '{') {
        stack.push({state: {...state}});
        pos++;
        continue;
      }
      if (char === '}') {
        if (!stack.length) fail();
        state = stack.pop().state;
        pos++;
        continue;
      }
      if (char !== '\\') {
        let end = pos;
        while (end < body.length && !'\\{}\r\n'.includes(body[end])) end++;
        const text = body.slice(pos, end);
        if (afterDisplay && !current) {
          const trimmed = text.replace(/^[ \t]+/, '');
          if (!trimmed) { pos = end; continue; }
          const skip = text.length - trimmed.length;
          afterDisplay = false;
          startCurrent(bodyStart + pos + skip);
          emitText(trimmed, bodyStart + pos + skip, bodyStart + end);
        } else {
          afterDisplay = false;
          startCurrent(bodyStart + pos);
          emitText(text, bodyStart + pos, bodyStart + end);
        }
        pos = end;
        continue;
      }
      const rest = body.slice(pos);
      if (rest.startsWith('\\)') || rest.startsWith('\\]')) fail();
      if (rest.startsWith('\\(') || rest.startsWith('\\[')) {
        const opener = rest[1] === '(' ? '\\(' : '\\[';
        const span = mathSpan(body, pos, opener);
        if (!span || !supportedMathBody(span.latex)) fail();
        if (opener === '\\(') {
          afterDisplay = false;
          startCurrent(bodyStart + pos);
          current.children.push(allttInlineNode(span.latex));
          current.ranges.push({kind: 'math', from: bodyStart + pos + 2, to: bodyStart + span.end - 2});
        } else {
          if (stack.length) fail();
          if (current) flushCurrent(bodyStart + pos);
          pushDisplay(span.latex, bodyStart + pos, bodyStart + span.end);
          displayLine = true;
          afterDisplay = true;
        }
        pos = span.end;
        continue;
      }
      if (rest.startsWith('\\\\')) {
        if (rest[2] === '*' || rest[2] === '[') fail();
        afterDisplay = false;
        startCurrent(bodyStart + pos);
        current.children.push({type: 'hardBreak'});
        current.ranges.push({kind: 'break', from: bodyStart + pos, to: bodyStart + pos + 2});
        pos += 2;
        continue;
      }
      if (rest.length >= 2 && '\\{}[]$%&#_^~'.includes(rest[1])) {
        const char = rest[1];
        if (char === '{' || char === '}' || char === '$' || char === '%' || char === '&' ||
            char === '#' || char === '_' || char === '^' || char === '~') {
          afterDisplay = false;
          startCurrent(bodyStart + pos);
          emitText(char, bodyStart + pos, bodyStart + pos + 2);
          pos += 2;
          continue;
        }
        fail();
      }
      if (rest.startsWith('\\ ')) {
        afterDisplay = false;
        startCurrent(bodyStart + pos);
        emitText(' ', bodyStart + pos, bodyStart + pos + 2);
        pos += 2;
        continue;
      }
      const fontsize = /^\\fontsize\s*\{([\d.]+)\}\s*\{([\d.]+)\}\s*\\selectfont[ \t]*/.exec(rest);
      if (fontsize) {
        state = {...state, size: {pt: Number(fontsize[1])}};
        pos += fontsize[0].length;
        continue;
      }
      const command = /^\\([A-Za-z]+)([ \t]*)/.exec(rest);
      if (!command) fail();
      const name = command[1];
      if (ALLTT_SAFE_TEXT_COMMANDS.has(name)) {
        let cursor = pos + command[0].length;
        if (body[cursor] !== '{') fail();
        const previous = {...state};
        if (name === 'textbf') state = {...state, bold: true};
        else if (name === 'textit' || name === 'textsl') state = {...state, italic: true};
        else if (name === 'emph') state = {...state, italic: !state.italic};
        else if (name === 'texttt') state = {...state, family: 'tt'};
        else if (name === 'textrm') state = {...state, family: 'rm'};
        else if (name === 'textsf') state = {...state, family: 'sf'};
        else if (name === 'textsc') state = {...state, smallcaps: true};
        else if (name === 'textup') state = {...state, italic: false};
        else if (name === 'textmd') state = {...state, bold: false};
        else if (name === 'textnormal') state = {...baseState};
        // underline has no mark in the schema; keep its group scope only.
        stack.push({state: previous});
        pos = cursor + 1;
        continue;
      }
      if (ALLTT_DECLARATIONS.has(name)) {
        if (['tiny', 'scriptsize', 'footnotesize', 'small', 'large', 'Large', 'LARGE', 'huge', 'Huge'].includes(name)) {
          if (namedSizes[name] == null) fail();
          state = {...state, size: {name}};
        } else if (name === 'normalsize') state = {...state, size: null};
        else if (name === 'normalfont') state = {...baseState};
        else if (name === 'bfseries') state = {...state, bold: true};
        else if (name === 'mdseries') state = {...state, bold: false};
        else if (name === 'itshape' || name === 'slshape' || name === 'sl') state = {...state, italic: true};
        else if (name === 'upshape') state = {...state, italic: false};
        else if (name === 'em') state = {...state, italic: !state.italic};
        else if (name === 'rmfamily') state = {...state, family: 'rm'};
        else if (name === 'sffamily') state = {...state, family: 'sf'};
        else if (name === 'ttfamily') state = {...state, family: 'tt'};
        pos += command[0].length;
        continue;
      }
      if (Object.hasOwn(textCommands, name)) {
        let cursor = pos + command[0].length;
        if (body.startsWith('{}', cursor)) cursor += 2;
        afterDisplay = false;
        startCurrent(bodyStart + pos);
        emitText(textCommands[name], bodyStart + pos, bodyStart + cursor);
        pos = cursor;
        continue;
      }
      fail();
    }
    if (stack.length) fail();
    if (displayLine) {
      // A display math at the end of the body leaves no trailing paragraph.
    } else if (current) {
      flushCurrent(bodyEnd);
    } else if (!content.length) {
      const index = content.length;
      const node = {type: 'paragraph'};
      content.push(node);
      parts.push({kind: 'paragraph', index, from: bodyStart, to: bodyEnd,
        node: structuredClone(node), children: [], ranges: []});
    }
    return {content, parts};
  } catch {
    return null;
  }
}

function importAllttBlock(block, options) {
  if (!allttBlockAllowed(options)) return null;
  const source = block.trim();
  const span = literalBodySpan(source, 'alltt');
  if (!span) return null;
  const parsed = parseAllttBody(source, span.from, span.to, options);
  if (!parsed) return null;
  return {
    type: 'blockquote',
    attrs: {
      latexEnvironment: 'alltt',
      allttSource: {
        source, bodyFrom: span.from, bodyTo: span.to, eol: span.eol,
        parts: parsed.parts, count: parsed.content.length,
      },
    },
    content: parsed.content,
  };
}

function allttSerializeMarks(node) {
  let value = allttEscapedText(node.text ?? '');
  const marks = [...(node.marks ?? [])].sort((a, b) => a.type.localeCompare(b.type));
  for (const mark of marks) {
    if (mark.type === 'bold') value = '\\textbf{' + value + '}';
    else if (mark.type === 'italic') value = '\\textit{' + value + '}';
    else if (mark.type === 'code') value = '\\texttt{' + value + '}';
    else if (mark.type === 'smallcaps') value = '\\textsc{' + value + '}';
    else if (mark.type === 'underline') value = '\\underline{' + value + '}';
    else if (mark.type === 'superscript') value = '\\textsuperscript{' + value + '}';
    else if (mark.type === 'subscript') value = '\\textsubscript{' + value + '}';
    else if (mark.type === 'textStyle') {
      const attrs = mark.attrs ?? {};
      const family = { 'Latin Modern Roman': 'rmfamily', 'Latin Modern Sans': 'sffamily',
        'Latin Modern Mono': 'ttfamily', monospace: 'ttfamily' }[attrs.fontFamily];
      const size = Number.parseFloat(attrs.fontSize);
      if (family) value = '{' + '\\' + family + ' ' + value + '}';
      if (Number.isFinite(size) && size >= 4 && size <= 72)
        value = '{\\fontsize{' + size + '}{' + Math.ceil(size * 1.2) + '}\\selectfont ' + value + '}';
    }
  }
  return value;
}

function serializeAllttInline(node) {
  if (node.type === 'text') return allttSerializeMarks(node);
  if (node.type === 'math') return '\\(' + (node.attrs?.latex ?? '') + '\\)';
  if (node.type === 'hardBreak') return '\\\\';
  return '';
}

function serializeAllttParagraphInline(node) {
  return (node.content ?? []).map(serializeAllttInline).join('');
}

function serializeAllttBlockNode(node) {
  const latex = node.attrs?.latex ?? '';
  if (node.type === 'mathBlock') return '\\[' + latex + '\\]';
  if (node.type === 'paragraph') return serializeAllttParagraphInline(node);
  return '';
}

function allttMinimalTextPatch(original, next, range, source) {
  if (source.slice(range.from, range.to) === original) {
    if (/[\\{}]/.test(next)) return [{from: range.from, to: range.to, insert: allttEscapedText(next)}];
    let a = 0, b = original.length, c = next.length;
    while (a < b && a < c && original[a] === next[a]) a++;
    while (b > a && c > a && original[b - 1] === next[c - 1]) { b--; c--; }
    if (a === b && a === c) return [];
    return [{from: range.from + a, to: range.from + b, insert: next.slice(a, c)}];
  }
  return [{from: range.from, to: range.to, insert: allttEscapedText(next)}];
}

function allttParagraphEdits(part, current, source) {
  const previous = part.children ?? [];
  const next = current.content ?? [];
  const ranges = part.ranges ?? [];
  if (previous.length === next.length) {
    const edits = [];
    let changed = false;
    for (let index = 0; index < previous.length; index++) {
      const before = previous[index], after = next[index], range = ranges[index];
      if (JSON.stringify(before) === JSON.stringify(after)) continue;
      if (!range) return null;
      if (before.type === 'text' && after.type === 'text' && sameMarks(before.marks, after.marks)) {
        const patch = allttMinimalTextPatch(before.text ?? '', after.text ?? '', range, source);
        edits.push(...patch);
        changed = true;
        continue;
      }
      if (before.type === 'math' && after.type === 'math' &&
          (before.attrs?.delimiter ?? null) === (after.attrs?.delimiter ?? null) &&
          JSON.stringify({...before.attrs, latex: null}) === JSON.stringify({...after.attrs, latex: null})) {
        const oldLatex = before.attrs?.latex ?? '', newLatex = after.attrs?.latex ?? '';
        if (source.slice(range.from, range.to) === oldLatex) {
          let a = 0, b = oldLatex.length, c = newLatex.length;
          while (a < b && a < c && oldLatex[a] === newLatex[a]) a++;
          while (b > a && c > a && oldLatex[b - 1] === newLatex[c - 1]) { b--; c--; }
          if (a !== b || a !== c) edits.push({from: range.from + a, to: range.from + b, insert: newLatex.slice(a, c)});
        } else if (oldLatex !== newLatex) {
          edits.push({from: range.from, to: range.to, insert: newLatex});
        }
        changed = true;
        continue;
      }
      if (before.type === 'hardBreak' && after.type === 'hardBreak') { changed = true; continue; }
      return null;
    }
    return changed ? edits : [];
  }
  if (!previous.length && !next.length) return [];
  return null;
}

export function serializeAllttBlock(node) {
  const saved = node.attrs?.allttSource;
  if (!saved || typeof saved.source !== 'string' || !Array.isArray(saved.parts)) return null;
  if (node.type !== 'blockquote' || node.attrs?.latexEnvironment !== 'alltt') return null;
  const current = node.content ?? [];
  if (current.length !== saved.count) {
    const body = current.map(serializeAllttBlockNode).join(saved.eol ?? '\n');
    return saved.source.slice(0, saved.bodyFrom) + body + saved.source.slice(saved.bodyTo);
  }
  const edits = [];
  for (const part of saved.parts) {
    const block = current[part.index];
    if (!block) return null;
    if (JSON.stringify(block) === JSON.stringify(part.node)) continue;
    if (part.kind === 'paragraph' && block.type === 'paragraph') {
      const inline = allttParagraphEdits(part, block, saved.source);
      if (inline) {
        edits.push(...inline);
        continue;
      }
      edits.push({from: part.from, to: part.to, insert: serializeAllttParagraphInline(block)});
      continue;
    }
    if (part.kind === 'mathBlock' && block.type === 'mathBlock') {
      const before = part.node?.attrs?.latex ?? '', after = block.attrs?.latex ?? '';
      if ((part.node?.attrs?.delimiter ?? null) === (block.attrs?.delimiter ?? null) &&
          saved.source.slice(part.innerFrom, part.innerTo) === before) {
        let a = 0, b = before.length, c = after.length;
        while (a < b && a < c && before[a] === after[a]) a++;
        while (b > a && c > a && before[b - 1] === after[c - 1]) { b--; c--; }
        if (a !== b || a !== c) edits.push({from: part.innerFrom + a, to: part.innerFrom + b, insert: after.slice(a, c)});
      } else if (before !== after) {
        edits.push({from: part.innerFrom, to: part.innerTo, insert: after});
      }
      continue;
    }
    return null;
  }
  return edits.reverse().reduce((source, edit) =>
    source.slice(0, edit.from) + edit.insert + source.slice(edit.to), saved.source);
}

// delarray's array form is still a math alignment, but its delimiters change
// the box's baseline. Keep the display-math source and render the array as a
// source table whose cells stay math nodes. Only the documented
// \begin{array}[pos]<delim>{preamble}<delim> shape is accepted.
function delarrayMathNode(source,options){
  if(!isUnicodeLatex(options.engine)||!source.includes('\\begin{array}'))return null;
  const definitions=options.environmentDefinitions;
  if(!(definitions?.packages??[]).some(pkg=>pkg.name==='delarray'))return null;
  const text=source.trim();
  const wrapped=/^\\\[([\s\S]*)\\\]$/.exec(text)??/^\$\$([\s\S]*)\$\$$/.exec(text);
  if(!wrapped)return null;
  const body=wrapped[1],open=/^\s*\\begin\{array\}/.exec(body);
  if(!open)return null;
  const after=body.slice(open[0].length);
  if(!/^\s*(?:\[[^\]]*\]\s*)?[^{]/.test(after))return null;
  const end=environmentEnd(body,open.index+open[0].indexOf('\\begin'),'array');
  if(!end||body.slice(end.end).trim())return null;
  const arraySource=body.slice(open.index,end.end);
  const node=importDelarrayArray(arraySource,value=>inlineContent(value,false,{colors:options.colors,acronym:options.acronym,glossary:options.glossary}),
    definitions,options.colors);
  if(!node)return null;
  const prefix=source.indexOf(arraySource);
  if(prefix<0)return null;
  node.attrs.tabularx.source=source;
  for(const cell of node.attrs.tabularx.cells){
    cell.from+=prefix;cell.to+=prefix;
    for(const part of cell.parts??[]){part.from+=prefix;part.to+=prefix;}
  }
  for(const rule of node.attrs.tabularx.rules??[]){
    if(rule.sourceFrom!==undefined)rule.sourceFrom+=prefix;
    if(rule.sourceTo!==undefined)rule.sourceTo+=prefix;
  }
  return node;
}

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
  'longtable', 'tabular', 'tabular*', 'tabularx', 'tblr', 'threeparttable',
  'tabu', 'longtabu',
]);
function locallyDefinedEnvironment(source, definitions) {
  if (!definitions) return null;
  const name = /^\s*\\begin\{([^{}\r\n]+)\}/.exec(source)?.[1];
  if (!name || !BUILTIN_STRUCTURAL_ENVIRONMENTS.has(name)) return null;
  const owner = environmentOwner(name, definitions);
  return owner.owner === 'document' ? owner : null;
}

// Block 3A environments that have no verified structured importer yet stay
// whole-block Raw. Each step removes only the environment it models; a
// malformed body or an undocumented local meaning is rejected by that
// importer and falls back here.
const SOURCE_ONLY_REFERENCE_ENVIRONMENTS = new Set([
  'refsection', 'bibexample', 'bibsample',
  'citations', 'refsegment', 'theglossary',
  'theindex', 'bibitemlist',
]);
// Block 3D environments that keep their complete source: floats owned by
// floatrow/KOMA, memoir verbatim declarations, ascmac itembox, thmtools
// shadethm/thmbox declarations and the project-local quote/source examples.
// These names must not be taken over by the theorem/float importers.
const BLOCK_3D_RAW_ENVIRONMENTS = new Set([
  'remarkbox', 'shadefigure', 'textbox', 'textbox*', 'itembox', 'shadetable',
  'boxedverbatim', 'BoxI', 'BoxII', 'boxtheorem L', 'boxtheorem M',
  'boxtheorem S', 'shadecode', 'fboxverbatim', 'QuellcodeRahmen', 'shadequote',
]);
function rawBlock3DEnvironment(source) {
  const name = /^\s*\\begin\{([^{}\r\n]+)\}/.exec(source)?.[1];
  return Boolean(name && BLOCK_3D_RAW_ENVIRONMENTS.has(name));
}
function sourceOnlyReferenceEnvironment(source) {
  const name = /^\s*\\begin\{([^{}\r\n]+)\}/.exec(source)?.[1];
  return Boolean(name && SOURCE_ONLY_REFERENCE_ENVIRONMENTS.has(name));
}

function sourceOnlyAcronym(source) {
  return /^\s*\\begin\{acronym\}/.test(source) ||
    /^\s*\\printacronyms(?![A-Za-z])/.test(source);
}

function importAcronymList(source, options) {
  if (options.engine && !isUnicodeLatex(options.engine)) return null;
  const environment = isAcronymEnvironmentSource(source, options);
  if (environment) return environment;
  return isAcroPrintSource(source, options);
}

function sourceOnlyGlossary(source) {
  return /^\s*\\(?:printglossaries|printglossary)(?![A-Za-z])/.test(source);
}

function importGlossaryList(source, options) {
  if (options.engine && !isUnicodeLatex(options.engine)) return null;
  const list = isGlossaryPrintSource(source, options);
  if (list) options.glossary?.listNodes?.push(list);
  return list;
}

// A theindex environment is structured only when a standard class or an
// executable index/imakeidx package supplies the environment and every entry
// is a provable \item whose body parses through the normal inline path. Any
// generated macro, custom class, local redefinition or unprovable entry stays
// byte-faithful Raw; no page numbers or sort order are invented here.
function importTheIndex(source, options) {
  if (!isUnicodeLatex(options.engine) || !options.environmentDefinitions) return null;
  const start = source.length - source.trimStart().length;
  const open = /^\\begin\{theindex\}/.exec(source.slice(start));
  if (!open) return null;
  const owner = environmentOwner('theindex', options.environmentDefinitions);
  const provable = owner.owner === 'class' ||
    (owner.owner === 'package' && (owner.package === 'index' || owner.package === 'imakeidx'));
  if (!provable) return null;
  if ([...sourceStructure(source)].some(token => token.kind === 'invalid')) return null;
  const close = environmentEnd(source, start, 'theindex');
  if (!close || source.slice(close.end).trim()) return null;
  const openEnd = start + open[0].length;
  if (openEnd > close.start) return null;
  const body = source.slice(openEnd, close.start);
  const tokens = [...sourceStructure(body)];
  if (tokens.some(token => token.kind === 'invalid')) return null;
  const triviaOnly = value => /^(?:\s|%[^\r\n]*(?:\r\n|\r|\n|$))*$/.test(value);
  const items = tokens.filter(token => token.topLevel && token.kind === 'command' && token.value === '\\item');
  if (!items.length) return null;
  const events = tokens
    .filter(token => token.topLevel && token.kind === 'command' &&
      (token.value === '\\item' || token.value === '\\indexspace'))
    .sort((left, right) => left.index - right.index);
  if (!triviaOnly(body.slice(0, events[0].index))) return null;
  for (let index = 0; index < events.length; index += 1) {
    if (events[index].value !== '\\indexspace') continue;
    const next = events[index + 1]?.index ?? body.length;
    if (!triviaOnly(body.slice(events[index].end, next))) return null;
  }
  const content = [], records = [];
  for (let index = 0; index < items.length; index += 1) {
    const token = items[index];
    const eventIndex = events.findIndex(event => event.index === token.index);
    const next = events.slice(eventIndex + 1).find(event => event.index > token.end);
    const rawEnd = next?.index ?? body.length;
    const raw = body.slice(token.end, rawEnd);
    if (raw.startsWith('*') || /^\s*\[/.test(raw)) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = inlineContent(trimmed, false, options);
    if (!parsed) return null;
    const leading = raw.match(/^\s*/)[0].length;
    const trailing = raw.slice(leading).match(/\s*$/)[0].length;
    const paragraph = {type: 'paragraph', content: parsed};
    const item = {type: 'listItem', content: [paragraph]};
    records.push({
      from: openEnd + token.end + leading,
      to: openEnd + token.end + raw.length - trailing,
      index: content.length, count: 1, nodes: [structuredClone(item)], entry: trimmed,
    });
    content.push(item);
  }
  return {
    type: 'orderedList',
    attrs: {
      latexEnvironment: 'theindex',
      listVariant: {kind: 'theindex'},
      customListSource: {source, items: records, count: content.length},
    },
    content,
  };
}

// biblatex refsection/refsegment are citation scopes, not list markup. The
// source-backed container keeps the begin/end bytes and records the scope so
// no citation label, bibliography entry or scope boundary is guessed here.
// Only an executable biblatex package (or a project definition outside the
// scope names) can grant these environments; everything else stays Raw.
const BIBLATEX_SCOPE_ENVIRONMENTS = new Set(['refsection', 'refsegment']);
function importBiblatexScope(source, options, importChildren) {
  if (!isUnicodeLatex(options.engine) || !options.environmentDefinitions) return null;
  const start = source.length - source.trimStart().length;
  const open = /^\\begin\{([^{}\r\n]+)\}/.exec(source.slice(start));
  if (!open || !BIBLATEX_SCOPE_ENVIRONMENTS.has(open[1])) return null;
  const name = open[1];
  const owner = environmentOwner(name, options.environmentDefinitions);
  if (owner.owner !== 'package' || owner.package !== 'biblatex') return null;
  if ([...sourceStructure(source)].some(token => token.kind === 'invalid')) return null;
  let cursor = start + open[0].length;
  const at = trivia(source, cursor);
  let optionRaw = null, bodyStart = cursor;
  if (source[at] === '[') {
    if (name === 'refsegment') return null;
    const option = group(source, at, '[', ']');
    if (!option) return null;
    optionRaw = option.value;
    bodyStart = option.end;
  }
  const close = environmentEnd(source, start, name);
  if (!close || source.slice(close.end).trim()) return null;
  if (bodyStart > close.start) return null;
  const content = [], parts = [];
  const append = (from, to, layout = true) => {
    if (!source.slice(from, to).trim()) return;
    const raw = source.slice(from, to);
    const nodes = importChildren(raw, options.declaration ?? undefined, options.colors ?? undefined);
    if (!nodes.length) return;
    const original = nodes.map(node => node.attrs?.environmentSource
      ? {type: 'raw', attrs: {source: node.attrs.environmentSource.source}}
      : structuredClone(node));
    parts.push({from, to, index: content.length, count: nodes.length, nodes: original,
      protected: nodes.some(node => node.type === 'raw')});
    content.push(...nodes);
  };
  const body = source.slice(bodyStart, close.start);
  cursor = bodyStart;
  for (const token of sourceStructure(body)) {
    const from = bodyStart + token.index, to = bodyStart + token.end;
    if (!token.topLevel || from < cursor) continue;
    if (token.kind === 'blank' || token.value === '\\par') {
      append(cursor, from); cursor = to;
    } else if (token.kind === 'displayMath') {
      append(cursor, from); append(from, to, false); cursor = to;
    } else if (token.kind === 'begin') {
      const nestedName = /^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
      const nestedClose = nestedName ? environmentEnd(source, from, nestedName) : null;
      if (!nestedClose || nestedClose.end > close.start) break;
      append(cursor, from); append(from, nestedClose.end, false); cursor = nestedClose.end;
    }
  }
  append(cursor, close.start);
  if (!content.length) content.push({type: 'paragraph'});
  const optionResources = optionRaw === null ? []
    : optionRaw.split(',').map(value => value.trim()).filter(Boolean);
  const scope = {
    kind: name,
    localBibliography: name === 'refsection',
    citationLabels: name === 'refsection' ? 'local' : 'global',
    optionRaw,
    resources: optionResources,
    depth: options.environmentDepth ?? 0,
  };
  return {type: 'blockquote', attrs: {latexEnvironment: name,
    environmentSource: {source, name, scope, parts, count: content.length}}, content};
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

function fixedAmericanQuotes(definitions){
  const packages=definitions?.packages;
  const providers=packages?.filter(({name})=>name==='csquotes');
  return providers?.length===1&&!providers[0].opaque&&providers[0].options?.length===0&&
    !packages.some(({name,opaque,options})=>name==='polyglossia'||name==='babel'&&
      (opaque||options?.length!==1||options[0]!=='english'))&&
    !definitions.commands?.has('enquote')&&
    !/\\(?:setquotestyle|DeclareQuoteStyle|DeclareQuoteAlias|ExecuteQuoteOptions|MakeAutoQuote|MakeOuterQuote|MakeInnerQuote)(?![A-Za-z@])/
      .test(definitions.preamble);
}

export function inlineContent(text, groups=false, options={}) {
  const declaration = options.declaration ?? null;
  const fixedQuotes=options.fixedAmericanQuotes??(text.includes('\\enquote')&&fixedAmericanQuotes(options.environmentDefinitions));
  const acronym = options.acronym ?? null;
  const glossary = options.glossary ?? null;
  const acronymSnapshot = acronym?.snapshot?.();
  const glossarySnapshot = glossary?.snapshot?.();
  const rollback = () => {
    acronym?.restore?.(acronymSnapshot);
    glossary?.restore?.(glossarySnapshot);
  };
  const parse = (source, state, end = true) => parseInline(source, 0, {
    groups, paragraphEnd: end && options.paragraphEnd, state, base: declaration, colors: options.colors,
    namedSizes, linespread: namedSizes.linespread, preserveBreakSource: options.preserveBreakSource,
    columnBreaks:options.columnBreaks,fixedAmericanQuotes:fixedQuotes,previewBareMath:true,
    cjkLineJoin:/^ctex/.test(options.documentClass??'') ||
      options.environmentDefinitions?.packages?.some(pkg=>['ctex','xeCJK','luatexja','luatexja-fontspec'].includes(pkg.name)),
    // Without a preamble, a_b can be literal text from the underscore package.
    previewSubscripts:text.includes('_') && (options.documentClass || options.environmentDefinitions || text.includes('_{')) &&
      !options.environmentDefinitions?.packages?.some(pkg=>pkg.name==='underscore'),
    definedCommands:options.environmentDefinitions?.commands??options.macroCommands,
    macroCommands:options.macroCommands,
    ...(acronym && {acronym}),
    ...(glossary && {glossary}),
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
      if (!close || !prefix) { rollback(); return null; }
      state = options.track?.end ?? state;
      parsed.push(...prefix, {math: text.slice(token.end, close.start), delimiters: ['math']});
      cursor = close.end;
    }
    const suffix = parse(text.slice(cursor), state);
    if (!suffix) { rollback(); return null; }
    parsed.push(...suffix);
  } else parsed = parse(text, declaration);
  if (!parsed) { rollback(); return null; }
  function convert(parts, marks = []) {
    // Canonically escaped glyphs inside a formatted run belong to the
    // same wrapper. Keep aliases and multi-character commands distinct.
    if(marks.length && parts.some(part=>part.textCommand)){
      const runs=[];
      for(const part of parts){
        const glyph=textCommands[part.textCommand];
        const value=glyph?.length===1 && escapeText(glyph)==='\\'+part.textCommand+'{}' ? glyph : part;
        if(typeof value==='string'&&typeof runs.at(-1)==='string')runs[runs.length-1]+=value;
        else runs.push(value);
      }
      parts=runs;
    }
    return parts.flatMap(part => {
      if (typeof part === 'string') return part ? [{ type: 'text', text: part, marks }] : [];
      if (part.textCommand) return [{ type: 'text', text: textCommands[part.textCommand], marks: [...marks, { type: 'textCommand', attrs: { name: part.textCommand } }] }];
      if (part.macroSource) {
        const runs=convert(part.children,marks);
        if(!runs.length||runs.some(run=>run.type!=='text'))throw new Error('Unsupported macro preview');
        const label=runs.map(run=>run.text).join('');
        return [{type:'rawInline',attrs:{source:part.macroSource,label,
          ...(runs.some(run=>run.marks.length)&&{runs})}}];
      }
      if (part.rawInline) return [{type:'rawInline',attrs:part.rawInline}];
      if (part.dateCommand) return [{ type: 'text', text: part.dateCommand.text, marks: [...marks, { type: 'dateCommand', attrs: { source: part.dateCommand.source } }] }];
      if (part.lipsum !== undefined) return [{ type: 'lipsum', attrs: { range: part.lipsum } }];
      if (part.math !== undefined) {
        const sourceOnly = scientificMathSourceOnly(part.math, options, true);
        if (sourceOnly || options.protectedInline?.length) {
          const [open, close] = part.delimiters[0] === 'math'
            ? ['\\begin{math}', '\\end{math}'] : part.delimiters;
          const source = open + part.math + close;
          if (sourceOnly || options.protectedInline?.includes(source))
            return [{type: 'rawInline', attrs: {source, label: source}}];
        }
        if (!supportedMathBody(part.math)) throw new Error('Unsupported math environment');
        return [{ type: 'math', attrs: { latex: part.math, display: false, delimiter: part.delimiters[0] },
          ...(marks.some(mark=>mark.type==='latexStyle')&&{marks:marks.filter(mark=>mark.type==='latexStyle')}) }];
      }
      if (part.ref !== undefined) return [{ type: 'ref', attrs: { key: part.ref, ...part.referenceAttrs, ...(part.equation && {equation:true}) } }];
      if (part.acronym) return [{ type: 'acronym', attrs: part.acronym }];
      if (part.glossary) return [{ type: 'glossary', attrs: part.glossary }];
      if (part.cite !== undefined) return [{ type: 'cite', attrs: { key: part.cite, ...part.referenceAttrs } }];
      if (part.footnote !== undefined) return [{ type: 'footnote', attrs: {
        text: part.footnote, sourceCommand:part.footnoteSource,
        ...(part.footnoteNumber !== undefined && {number: part.footnoteNumber}),
        ...(part.footnoteCommand && part.footnoteCommand !== 'footnote' &&
          {command: part.footnoteCommand}),
      } }];
      if (part.marginNote) {
        const note = part.marginNote;
        return [{ type: 'marginnote', attrs: {
          text: note.text,
          command: note.command,
          ...(note.left != null && {left: note.left}),
          ...(note.offset != null && {offset: note.offset}),
          source: note.source,
        } }];
      }
      if (part.label !== undefined) return [{ type: 'label', attrs: { key: part.label, ...part.referenceAttrs } }];
      if (part.index !== undefined) return [{ type: 'index', attrs: { key: part.index, ...part.referenceAttrs } }];
      if (part.hardBreak) return [{type:'hardBreak', ...(part.breakSource&&{attrs:{source:part.breakSource}}),
        ...(marks.some(mark=>mark.type==='latexStyle')&&{marks:marks.filter(mark=>mark.type==='latexStyle')})}];
      if(part.latexStyle){
        const previous=marks.find(mark=>mark.type==='latexStyle');
        return convert(part.children,[...marks.filter(mark=>mark!==previous),
          {type:'latexStyle',attrs:{stack:[...(previous?.attrs.stack??[]),part.latexStyle]}}]);
      }
      if(part.highlight){
        const current=marks.find(mark=>mark.type==='textStyle');
        const style={type:'textStyle',attrs:{...current?.attrs,
          backgroundColor:part.highlight.color,
          backgroundColorName:part.highlight.name??null,
          backgroundColorCommand:part.highlight.command,
          backgroundColorDefinedName:part.highlight.definedName??null}};
        return convert(part.children,current?marks.map(mark=>mark===current?style:mark):[...marks,style]);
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
  try { return convert(parsed); } catch { rollback(); return null; }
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

function heading(name, star, short, title, label, labelSource, headingTrivia) {
  const content = inlineContent(title);
  if (!content) return null;
  return {
    type: 'heading',
    attrs: {
      level: name === 'part' || name === 'chapter' || name === 'book' ? 1 : headingLevels().indexOf(name) + 1,
      // Keep the source command for heading numbering.  In book/report,
      // \section has level 2 but must still be treated as a section, not a
      // subsection, when the outline builds 1.1 / A.1 numbers.
      command: name,
      numbered: !star,
      ...(short !== undefined ? { shortTitle: short } : {}),
      ...(headingTrivia ? {headingTrivia} : {}),
      ...(label ? { label } : {}),
      ...(labelSource ? { labelSource } : {}),
    },
    content,
  };
}

const LIST_ENVIRONMENTS = new Set(['itemize','enumerate','description']);
const INLINE_LIST_ENVIRONMENTS = new Set(['itemize*','enumerate*','description*']);

// paralist and mdwlist define ordinary list environments rather than enumitem
// keys. Their package/option semantics are carried in `listVariant` so the
// source grammar (label templates, \pl... lengths, \suspend) stays untouched.
const PARALIST_LIST_ENVIRONMENTS = new Map([
  ['compactitem', {type: 'bulletList', base: 'itemize', compact: true}],
  ['compactenum', {type: 'orderedList', base: 'enumerate', compact: true}],
  ['asparaenum', {type: 'orderedList', base: 'enumerate', aspara: true}],
  ['inparaenum', {type: 'orderedList', base: 'enumerate', inpara: true}],
]);
const MDWLIST_LIST_ENVIRONMENTS = new Map([
  ['itemize*', {type: 'bulletList', base: 'itemize'}],
  ['enumerate*', {type: 'orderedList', base: 'enumerate'}],
  ['description*', {type: 'descriptionList', base: 'description'}],
]);

// Bare enumitem keys are not short-label shorthands even when the token happens
// to contain `a`, `i` or `1`; enumitem itself checks the known key table first.
const BARE_ENUMITEM_KEYS = new Set([
  'label','label*','ref','font','format','align','start','resume','resume*','series',
  'before','before*','after','after*','first','first*','widest','widest*',
  'itemjoin','itemjoin*','afterlabel','mode',
  ...['labelindent','labelindent*','labelwidth','labelsep','labelsep*','leftmargin',
    'itemindent','rightmargin','listparindent','topsep','partopsep','itemsep','parsep',
    'parskip','nosep','noitemsep','nolistsep','wide'],
]);

// Bracket/brace/environment aware lexical split. Unknown keys stay in the
// ordered model instead of being dropped or reordered by a key whitelist. When
// the enumerate package owns the optional argument the whole list is a template
// instead; enumitem[shortlabels] turns a bare shorthand into `label=`.
function splitListOptions(raw, environment = 'enumerate', config = {}) {
  if ((config.grammar === 'enumerate' || config.grammar === 'paralist') &&
      environment === 'enumerate') {
    const parsed = raw == null ? null : parseEnumerateTemplate(raw);
    if (raw != null && !parsed) return null;
    return {
      label: parsed?.label ?? null, start: null, extra: [], options: parsed?.counters
        ? [{key: 'label', value: parsed.label, raw}] : [], source: raw ?? null,
      labelStyle: parsed?.style ?? null, template: parsed ?? null,
      ...(parsed?.ref && {refTemplate: parsed.ref, refStyle: parsed.refStyle}),
    };
  }
  if (environment === 'itemize' && config.itemGrammar === 'paralist') {
    if (raw == null) return {label:null,start:null,extra:[],options:[],source:null};
    return {label: raw, marker: bulletMarker(raw), extra: [], options: [],
      source: raw, paralistLabel: true, itemLabel: raw};
  }
  const parsed = parseEnumitemOptions(raw);
  if (!parsed) return null;
  const result = {label:null,start:null,extra:[],options:[...parsed.options],source:raw ?? null};
  for (const option of parsed.options) {
    if (option.key === 'label' && environment === 'enumerate') {
      const style = listStyleForLabel(option.value);
      if (style) { result.label = option.value; result.labelStyle = style; continue; }
    } else if (option.key === 'label' && environment === 'itemize') {
      const marker = bulletMarker(option.value);
      if (marker != null) { result.label = option.value; result.marker = marker; continue; }
    } else if (option.key === 'start' && environment === 'enumerate' &&
        parseListCounter(option.value).kind === 'literal') {
      result.start = parseListCounter(option.value).value;
      continue;
    } else if (option.value === null && environment === 'enumerate' &&
        config.shortlabels && !BARE_ENUMITEM_KEYS.has(option.key)) {
      const short = enumitemShortLabel(option.key);
      if (short) {
        result.label = short.template;
        result.labelStyle = short.style;
        result.shortLabel = short;
        result.refTemplate = short.ref;
        result.refStyle = short.refStyle;
        // Mirror enumitem's default ref=<label> in the model without touching
        // the source bytes; the list stays source-backed.
        result.options.push({key: 'ref', value: short.ref, raw: ''});
        continue;
      }
    }
    if (option.key === 'label') result.extra.unshift(option.raw);
    else result.extra.push(option.raw);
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
    const end = groupEnd(body, start);
    if (end < 0) return null;
    item = {from:end,label:body.slice(start+1,end-1)};
  }
  if (!item) return null;
  items.push({...item,to:body.length});
  return items;
}

function tableCellContent(text,options) {
  // Only accept the short stack emitted for editable paragraph cells.
  // Nested braces (including matrix rows) never split the cell.
  const stack='\\shortstack{';
  if(text.startsWith(stack)&&groupEnd(text,stack.length-1)===text.length){
    const body=text.slice(stack.length,-1),rows=[];
    let start=0;
    for(const token of sourceStructure(body)){
      if(token.topLevel&&token.value==='\\\\'){
        rows.push(body.slice(start,token.index));
        start=token.end;
      }
    }
    rows.push(body.slice(start));
    if(rows.length>1&&rows.every(row=>row.startsWith('\\strut{}'))){
      const content=rows.map(row=>inlineContent(row.slice(8)));
      if(content.every(Boolean))return content.map(line=>({type:'paragraph',content:line}));
    }
  }
  if(!text.trim())return [{type:'paragraph',content:[]}];
  const blocks=parseDocument(text,{fragment:true})?.blocks.flatMap(raw=>{
    const nodes=importBlocks(raw);
    if(nodes.length===1 && nodes[0].type==='raw')
      return options.isolateCommands?.(raw,{...options,retainInline:true})??nodes;
    return nodes;
  });
  return blocks?.every(({type,attrs})=>type==='paragraph'||(
    type==='documentImage'&&(attrs?.tikzSource||(attrs?.path&&attrs.width))&&!attrs.figure&&!attrs.wrap&&
    !attrs.captionEnabled&&!attrs.caption&&!attrs.label))?blocks:null;
}

function paragraphs(text,record,{listItem=false,...options}={}) {
  const nodes=[];
  let from=0;
  function append(to){
    const raw=text.slice(from,to),part=raw.trim();
    if(!part)return;
    const imported=importBlock(part,options);
    const isolated=imported?.type==='raw' && options.isolateCommands?.(part,options)?.[0];
    // A list item starts with a paragraph, but wrapping a mixed selection
    // can leave subsequent headings in the same item.
    const node=imported?.type==='paragraph'||(listItem&&nodes.length&&imported?.type==='heading')
      ? imported
      : isolated || {type:'paragraph',content:inlineContent(part,false,options) ?? undefined};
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

// A document-defined wrapper around the kernel enumerate is a list, but its
// wrapper name is not a global alias: environmentWrapper follows the actual
// definition and rejects an inline base unless enumitem[inline] is loaded.
function definitionListWrapper(name, customLists, definitions) {
  const wrapper = environmentWrapper(name, definitions);
  const map = definitions instanceof Map ? definitions : definitions?.definitions;
  if (wrapper?.base === 'enumerate') return wrapper;
  // A \newlist over itemize/description is a list (todolist); a plain
  // \newenvironment wrapper around \begin{itemize} still has no counter or
  // label semantics and stays Raw, as step 2 requires.
  if (wrapper && ['itemize','description'].includes(wrapper.base) &&
      wrapper.chain?.some(step => map?.get(step)?.kind === 'list')) return wrapper;
  if (wrapper && INLINE_LIST_ENVIRONMENTS.has(wrapper.base) &&
      listConfiguration(definitions).inline) return wrapper;
  if (customLists?.has(name) && customListDefinitionVerified(name, map)) {
    return {base: 'enumerate', options: []};
  }
  return null;
}

// enumitem[inline] and mdwlist both define itemize*/enumerate*/description*.
// The package loaded last owns the environment; a document definition always
// wins and stays with the definition-driven paths.
function enumitemInlineOwnsStarList(definitions) {
  const config = listConfiguration(definitions);
  if (!config.inline) return false;
  if (!config.mdwlist?.loaded) return true;
  const order = config.order ?? [];
  const enumIndex = config.enumitem?.order ?? order.lastIndexOf('enumitem');
  const mdwIndex = config.mdwlist.order ?? order.lastIndexOf('mdwlist');
  return enumIndex > mdwIndex;
}

function packageListDefinition(name, definitions) {
  if (!definitions || definitions.definitions?.has(name)) return null;
  const config = listConfiguration(definitions);
  if (config.paralist?.loaded && PARALIST_LIST_ENVIRONMENTS.has(name)) {
    return {kind: 'paralist', ...PARALIST_LIST_ENVIRONMENTS.get(name)};
  }
  if (config.mdwlist?.loaded && MDWLIST_LIST_ENVIRONMENTS.has(name) &&
      !enumitemInlineOwnsStarList(definitions)) {
    return {kind: 'mdwlist', ...MDWLIST_LIST_ENVIRONMENTS.get(name)};
  }
  return null;
}

function paralistVariant(environment, base, config, extra = {}) {
  return {
    kind: 'paralist', environment, base,
    compact: false, aspara: false, inpara: false,
    align: config.flushleft ? 'left' : 'right',
    alwaysadjust: Boolean(config.alwaysadjust),
    pointlessenum: Boolean(config.pointlessenum),
    pointedenum: Boolean(config.pointedenum),
    enumLabels: config.enumLabels ?? null,
    itemLabels: config.itemLabels ?? null,
    lengths: config.lengths ?? null,
    leftMargins: config.leftMargins ?? null,
    ...extra,
  };
}

function inlineListEnvironment(name, definitions) {
  const model = environmentListDefinition(name, definitions);
  if (model) return model.kind === 'inline-list';
  if (definitions?.definitions?.has(name)) return false;
  if (name === 'inparaenum') return Boolean(listConfiguration(definitions).paralist?.loaded);
  if (!INLINE_LIST_ENVIRONMENTS.has(name)) return false;
  return enumitemInlineOwnsStarList(definitions);
}

function isListEnvironment(name, customLists, definitions) {
  if (examEnvironmentAllowed(name, definitions)) return true;
  if (examChoiceAllowed(name, definitions)) return true;
  const model = environmentListDefinition(name, definitions);
  if (model) return model.kind === 'list' || model.kind === 'inline-list';
  if (LIST_ENVIRONMENTS.has(name)) return true;
  if (packageListDefinition(name, definitions)) return true;
  if (PIFONT_LIST_ENVIRONMENTS.has(name) &&
      listConfiguration(definitions).pifont?.loaded &&
      !definitions?.definitions?.has(name)) return true;
  if (inlineListEnvironment(name, definitions)) return true;
  return Boolean(definitionListWrapper(name, customLists, definitions));
}

function itemParts(content,location,customLists,definitions,depth=1,options={}) {
  const parts = [];
  let cursor = 0;
  function append(from,to) {
    const nodes=paragraphs(content.slice(from,to),location&&((node,index,start,end)=>
      location.record(node,[...location.path,parts.length+index],location.offset+from+start,location.offset+from+end)),{...options,listItem:true,environmentDefinitions:definitions??undefined});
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
    if (!isListEnvironment(name, customLists, definitions)) {
      // An unknown environment inside a list item stays one opaque child; the
      // list itself can still be edited around it.
      if (!append(cursor, token.index)) return null;
      const raw=rawNode(content.slice(token.index,close.end));
      location?.recordRaw?.(raw,[...location.path,parts.length],location.offset+token.index,location.offset+close.end);
      parts.push(raw);
      cursor = close.end;
      continue;
    }
    if (!append(cursor, token.index)) return null;
    const nested = parseAnyListBlock(content.slice(token.index, close.end), location && {
      ...location, offset: location.offset + token.index, path: [...location.path, parts.length],
    }, customLists, definitions, depth + 1);
    if (!nested) return null;
    parts.push(nested);
    cursor = close.end;
  }
  if(!append(cursor,content.length))return null;
  return parts.length ? parts : [{ type: 'paragraph' }];
}

function listNeedsSourceBacking(environment, options, inline = false) {
  // Inline lists keep before/after/itemjoin and their horizontal source order;
  // the enumerate package, short labels and paralist's itemize template
  // likewise have no canonical enumitem spelling.
  if (inline || options.template || options.shortLabel || options.paralistLabel) return true;
  if (environment === 'description' && options.options.length) return true;
  for (const option of options.options) {
    if (option.key === 'label') {
      if (environment === 'enumerate' && listStyleForLabel(option.value)) continue;
      if (environment === 'itemize' && bulletMarker(option.value) != null) continue;
      return true;
    }
    if (option.key === 'start' && environment === 'enumerate' &&
        /^[+-]?\d+$/.test(option.value ?? '')) continue;
    return true;
  }
  return false;
}

function canonicalListOptions(environment, options) {
  const parts = [];
  if (environment === 'enumerate') {
    const label = options.labelStyle ? listLabel(options.labelStyle) : null;
    if (label) parts.push('label=' + label);
    if (options.start != null && options.start !== 1) parts.push('start=' + options.start);
  } else if (environment === 'itemize') {
    const marker = options.marker != null ? bulletLabel(options.marker) : null;
    if (marker) parts.push('label=' + marker);
  }
  parts.push(...options.extra);
  return parts.join(',');
}

const enumitemDeclarationCache = new WeakMap();
function enumitemDeclarationsFor(definitions) {
  if (!definitions || typeof definitions !== 'object') return parseEnumitemDeclarations('');
  if (!enumitemDeclarationCache.has(definitions)) {
    enumitemDeclarationCache.set(definitions,
      definitions.enumitem ?? parseEnumitemDeclarations(definitions.preamble ?? ''));
  }
  return enumitemDeclarationCache.get(definitions);
}

function listOptionAttrs(environment, options, definitions, depth, forceModel = false, inline = false,
    hierarchyName = environment, lengthDeclarations = []) {
  const attrs = {};
  const localOptions = [...options.options, ...lengthDeclarations];
  const extra = [...options.extra];
  if (inline) attrs.inline = true;
  if (options.labelStyle) attrs.labelStyle = options.labelStyle;
  else if (options.marker != null) attrs.marker = options.marker;
  if (options.start != null) attrs.start = options.start;
  if (options.template) {
    attrs.enumerate = {
      source: options.source, label: options.template.label, ref: options.template.ref,
      style: options.template.style, refStyle: options.template.refStyle,
      counters: options.template.counters,
    };
  } else if (options.shortLabel) {
    attrs.shortLabel = {source: options.shortLabel.source, template: options.shortLabel.template,
      ref: options.shortLabel.ref, refStyle: options.shortLabel.refStyle};
  }
  if (extra.length) attrs.extraOptions = extra;
  const declarations = enumitemDeclarationsFor(definitions);
  const hierarchy = enumitemHierarchy(declarations, hierarchyName, depth);
  const sourceNeeded = options.source != null &&
    options.source.trim() !== canonicalListOptions(environment, options);
  if (sourceNeeded || forceModel || hierarchy.length) {
    attrs.enumitem = enumitemModel([...hierarchy, ...localOptions]);
    attrs.enumitemLocal = enumitemModel(localOptions);
    if (sourceNeeded || forceModel) {
      attrs.listOptions = options.options;
      if (options.source != null) attrs.listOptionsSource = options.source;
    }
  }
  return attrs;
}

function parseListBlock(text,location,customLists,definitions,depth=1,context={}) {
  const open = /^\\begin\{(itemize|enumerate|description)(\*?)\}/.exec(text);
  if (!open) return null;
  const env = open[1];
  const inline = open[2] === '*';
  const listEnvironment = env + open[2];
  const config = listConfiguration(definitions);
  // A starred list belongs to enumitem[inline] only when enumitem owns the
  // definition; mdwlist's same-named compact environments and document
  // redefinitions take the other paths.
  if (inline && !inlineListEnvironment(listEnvironment, definitions)) return null;
  // enumitem's inline environment still takes enumitem keys; the enumerate
  // package never touches the starred names.
  const grammar = !inline && env === 'enumerate' &&
    (config.grammar === 'enumerate' || config.grammar === 'paralist')
    ? config.grammar : 'enumitem';
  const optionConfig = {...config, grammar,
    shortlabels: grammar === 'enumitem' && config.shortlabels};
  const close = '\\end{' + listEnvironment + '}';
  const end = text.lastIndexOf(close);
  if (end < open[0].length || text.slice(end + close.length).trim()) return null;
  let header = open[0].length, option = null, widest = null;
  if (text[header] === '[') {
    const optionEnd = groupEnd(text, header);
    if (optionEnd < 0) return null;
    option = text.slice(header + 1, optionEnd - 1);
    header = optionEnd;
    if (grammar === 'paralist' && text[header] === '[') {
      const widestEnd = groupEnd(text, header);
      if (widestEnd < 0) return null;
      widest = text.slice(header + 1, widestEnd - 1);
      header = widestEnd;
    }
  }
  const options = splitListOptions(option, env, optionConfig);
  if (!options) return null;
  const declarations = parseListLengthDeclarations(text.slice(header, end));
  header += declarations.end;
  const items = splitListItems(text.slice(header, end));
  if (!items) return null;
  const sourceBacked = inline || declarations.options.length > 0 || listNeedsSourceBacking(env, options, inline);
  const content = [], records = [];
  for (const item of items) {
    const from=header+item.from;
    const body=text.slice(from,header+item.to);
    const parts = itemParts(body,location&&{...location,offset:location.offset+from,path:[...location.path,content.length]},customLists,definitions,depth,context);
    if (!parts) return null;
    const node = env === 'description'
      ? { type: 'descriptionItem', attrs: { term:item.label??'' }, content: parts }
      : { type: 'listItem', ...(item.label!==null&&{attrs:{itemLabel:item.label}}), content: parts };
    if (sourceBacked) records.push({from, to:header+item.to, index:content.length, count:1, nodes:[compactSnapshot(node)]});
    content.push(node);
  }
  if (!content.length) return null;
  const attrs = listOptionAttrs(env, options, definitions, depth, sourceBacked, inline,
    env, declarations.options);
  if (inline) attrs.listEnvironment = listEnvironment;
  // paralist redefines the plain enumerate/itemize environments unless
  // oldenum/olditem was requested. Its global label, alignment and length
  // declarations therefore apply to an ordinary list in the same project.
  const paralistRedefines = config.paralist?.loaded &&
    (env === 'enumerate' ? config.paralist.newenum
      : env === 'itemize' ? config.paralist.newitem : false);
  if (!inline && (env === 'enumerate' || env === 'itemize') && paralistRedefines) {
    const ownerIsParalist = env === 'enumerate'
      ? config.grammar === 'paralist' : config.itemGrammar === 'paralist';
    // flushleft and alwaysadjust change paralist's own environment definition;
    // when enumitem/enumerate was loaded later they do not reach the plain
    // environment, although the global label defaults still can.
    const variantConfig = ownerIsParalist ? config.paralist
      : {...config.paralist, flushleft: false, alwaysadjust: false};
    // paralist adjusts the label box for an explicit optional label unless
    // neveradjust was requested; alwaysadjust extends that to every label.
    const adjustOnLabel = ownerIsParalist && options.source != null &&
      !config.paralist.neveradjust;
    attrs.listVariant = paralistVariant(env, env, {
      ...variantConfig,
      alwaysadjust: variantConfig.alwaysadjust || adjustOnLabel,
    }, {
      ...(options.labelStyle && {labelStyle: options.labelStyle}),
      ...(options.template && {labelTemplate: options.template.template}),
      ...(widest != null && {widestLabel: widest}),
      ...(env === 'itemize' && options.itemLabel && {itemLabel: options.itemLabel}),
    });
  }
  if (sourceBacked) {
    attrs.customListSource = {source:text.slice(0,end+close.length), items:records, count:content.length};
  }
  if (env === 'description') return { type: 'descriptionList', ...(Object.keys(attrs).length&&{attrs}), content };
  return { type: env === 'itemize' ? 'bulletList' : 'orderedList', attrs, content };
}

// paralist's compact/aspara/inpara environments and mdwlist's compact
// itemize*/enumerate*/description* are ordinary lists with different glue or
// paragraph structure. Keep the wrapper and every option byte; expose the
// package semantics through listVariant instead of enumitem keys.
function parsePackageListBlock(text,location,customLists,definitions,depth=1) {
  const open = /^\\begin\{([^{}]+)\}/.exec(text);
  if (!open) return null;
  const environment = open[1];
  const meta = packageListDefinition(environment, definitions);
  if (!meta) return null;
  // \suspend splits one list into non-contiguous pieces. A single source-backed
  // list cannot represent that safely, so keep the entire environment Raw.
  if (/\\(?:suspend|resume)(?![A-Za-z@])/.test(text)) return null;
  const close = '\\end{' + environment + '}';
  const end = text.lastIndexOf(close);
  if (end < open[0].length || text.slice(end + close.length).trim()) return null;
  let header = open[0].length, option = null, widest = null;
  if (text[header] === '[') {
    const optionEnd = groupEnd(text, header);
    if (optionEnd < 0) return null;
    option = text.slice(header + 1, optionEnd - 1);
    header = optionEnd;
    if (meta.type === 'orderedList' && meta.kind === 'paralist' && text[header] === '[') {
      const widestEnd = groupEnd(text, header);
      if (widestEnd < 0) return null;
      widest = text.slice(header + 1, widestEnd - 1);
      header = widestEnd;
    }
  }
  const body = text.slice(header, end);
  const items = splitListItems(body);
  if (!items) return null;
  const config = listConfiguration(definitions);
  const template = meta.type === 'orderedList' && meta.kind === 'paralist' && option != null
    ? parseEnumerateTemplate(option) : null;
  if (meta.type === 'orderedList' && meta.kind === 'paralist' && option != null && !template) return null;
  const content = [], records = [];
  for (const item of items) {
    const from = header + item.from;
    const bodyText = text.slice(from, header + item.to);
    const parts = itemParts(bodyText, location && {
      ...location, offset: location.offset + from, path: [...location.path, content.length],
    }, customLists, definitions, depth);
    if (!parts) return null;
    const node = meta.type === 'descriptionList'
      ? {type: 'descriptionItem', attrs: {term: item.label ?? ''}, content: parts}
      : {type: 'listItem', ...(item.label !== null && {attrs: {itemLabel: item.label}}), content: parts};
    records.push({from, to: header + item.to, index: content.length, count: 1,
      nodes: [compactSnapshot(node)]});
    content.push(node);
  }
  if (!content.length) return null;
  const autoAdjust = config.paralist.alwaysadjust ||
    (meta.compact && option != null && !config.paralist.neveradjust);
  const variant = meta.kind === 'paralist'
    ? paralistVariant(environment, meta.base, config.paralist, {
      compact: Boolean(meta.compact), aspara: Boolean(meta.aspara), inpara: Boolean(meta.inpara),
      alwaysadjust: autoAdjust,
      ...(option != null && meta.type === 'bulletList' && {itemLabel: option}),
      ...(template && {labelTemplate: template.template, labelStyle: template.style}),
      ...(widest != null && {widestLabel: widest}),
    })
    : {
      kind: 'mdwlist', environment, base: meta.base,
      compact: true, aspara: false, inpara: false, align: 'right',
      ...(option != null && {baseOption: option}),
    };
  if (meta.aspara || meta.inpara) variant.align = 'left';
  const attrs = {
    latexEnvironment: environment,
    listVariant: variant,
    ...(meta.inpara && {inline: true, listEnvironment: environment}),
    customListSource: {source: text.slice(0, end + close.length), items: records, count: content.length},
  };
  if (template) {
    attrs.enumerate = {
      source: option, label: template.label, ref: template.ref,
      style: template.style, refStyle: template.refStyle, counters: template.counters,
    };
    if (template.style) attrs.labelStyle = template.style;
  }
  return {type: meta.type, attrs, content};
}

// The outline.tex wrappers are exactly an enumitem enumerate with options in
// their definition. Importing them as lists keeps item editing while the
// wrapper name and \item bytes stay in the source.
function parseCustomListBlock(text,location,customLists,definitions,depth=1) {
  const open = /^\\begin\{([^{}]+)\}/.exec(text);
  if (!open) return null;
  const environment = open[1];
  const wrapper = definitionListWrapper(environment, customLists, definitions);
  if (!wrapper) return null;
  const config = listConfiguration(definitions);
  const inline = INLINE_LIST_ENVIRONMENTS.has(wrapper.base) && config.inline;
  if (INLINE_LIST_ENVIRONMENTS.has(wrapper.base) && !inline) return null;
  const base = wrapper.base.replace(/\*$/, '');
  const type = base === 'itemize' ? 'bulletList'
    : base === 'description' ? 'descriptionList' : 'orderedList';
  const close = '\\end{' + environment + '}';
  const end = text.lastIndexOf(close);
  if (end < open[0].length || text.slice(end + close.length).trim()) return null;
  // A \newlist wrapper always takes enumitem keys, independent of which package
  // owns the plain enumerate environment.
  const options = splitListOptions(wrapper.options?.length ? wrapper.options.join(',') : null,
    base, {...config, grammar: 'enumitem', itemGrammar: 'kernel',
      shortlabels: config.shortlabels});
  if (!options) return null;
  const body = text.slice(open[0].length, end);
  const declarations = parseListLengthDeclarations(body);
  const header = declarations.end;
  const items = splitListItems(body.slice(header));
  if (!items) return null;
  const content = [], parts = [];
  for (const item of items) {
    const from = header + item.from;
    const partBody = body.slice(from, header + item.to);
    const parts_nodes = itemParts(partBody, location && {
      ...location, offset: location.offset + open[0].length + from, path: [...location.path, content.length],
    }, customLists, definitions, depth);
    if (!parts_nodes) return null;
    const itemNode = base === 'description'
      ? { type: 'descriptionItem', attrs: { term: item.label ?? '' }, content: parts_nodes }
      : { type: 'listItem', ...(item.label !== null && { attrs: { itemLabel: item.label } }), content: parts_nodes };
    parts.push({from: open[0].length + from, to: open[0].length + header + item.to,
      index: content.length, count: 1, nodes: [compactSnapshot(itemNode)]});
    content.push(itemNode);
  }
  if (!content.length) return null;
  const optionAttrs = listOptionAttrs(base, options, definitions, depth, true, inline, environment,
    declarations.options);
  // A \newlist over itemize has no counter of its own: its label is the
  // bullet. Expose the real math glyph (todolist's $\square$) so the label
  // box is measured instead of falling back to the kernel bullet.
  if (type === 'bulletList') {
    const template = optionAttrs.enumitem?.label?.template ?? null;
    const marker = mathBulletMarker(template) ?? bulletMarker(template);
    if (marker != null) optionAttrs.marker = marker;
    optionAttrs.listVariant = {kind: 'newlist', environment, base: 'itemize',
      labelTemplate: template};
  }
  const attrs = { latexEnvironment: environment, customList: true,
    ...(inline && {inline: true, inlineEnvironment: wrapper.base}),
    customListSource: {source: text.slice(0,end+close.length), items: parts, count: content.length},
    ...optionAttrs };
  return { type, attrs, content };
}

// The unchanged-item proof compares serialized snapshots, not raw bytes, so
// indentation and comments around an untouched item cannot trigger a rewrite.
function compactSnapshot(node) {
  if (node.attrs?.environmentSource) return {type: 'raw', attrs: {source: node.attrs.environmentSource.source}};
  if (node.attrs?.customListSource) return {
    type: node.type,
    attrs: {latexEnvironment: node.attrs.latexEnvironment, customList: node.attrs.customList,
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

// pifont's four list environments take their symbol as a mandatory argument,
// not as an option. Pilist/Piautolist name the font first; dinglist and
// dingautolist always use pzd. The character code is kept with the font so the
// label never becomes a guessed Unicode Dingbat.
const PIFONT_LIST_ENVIRONMENTS = new Map([
  ['dinglist', {type: 'bulletList', base: 'itemize', font: 'pzd', args: 1, auto: false}],
  ['Pilist', {type: 'bulletList', base: 'itemize', font: null, args: 2, auto: false}],
  ['dingautolist', {type: 'orderedList', base: 'enumerate', font: 'pzd', args: 1, auto: true}],
  ['Piautolist', {type: 'orderedList', base: 'enumerate', font: null, args: 2, auto: true}],
]);

function bracedArgument(source, index) {
  const start = trivia(source, index);
  if (source[start] !== '{') return null;
  const end = groupEnd(source, start);
  return end < 0 ? null : {value: source.slice(start + 1, end - 1), end};
}

function parsePifontListBlock(text, location, customLists, definitions, depth = 1) {
  const open = /^\\begin\{([^{}]+)\}/.exec(text);
  if (!open) return null;
  const environment = open[1];
  const meta = PIFONT_LIST_ENVIRONMENTS.get(environment);
  if (!meta) return null;
  // A local definition of the same name owns the meaning, and the package
  // must actually be loaded.
  if (definitions?.definitions?.has(environment)) return null;
  if (!listConfiguration(definitions).pifont?.loaded) return null;
  let cursor = open[0].length;
  const args = [];
  for (let index = 0; index < meta.args; index++) {
    const argument = bracedArgument(text, cursor);
    if (!argument) return null;
    args.push(argument.value);
    cursor = argument.end;
  }
  const font = meta.args === 2 ? args[0].trim() : meta.font;
  const symbol = meta.args === 2 ? args[1] : args[0];
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(font ?? '')) return null;
  const code = pifontSymbolCode(symbol);
  if (!code) return null;
  const close = '\\end{' + environment + '}';
  const end = text.lastIndexOf(close);
  if (end < cursor || text.slice(end + close.length).trim()) return null;
  const body = text.slice(cursor, end);
  const items = splitListItems(body);
  if (!items) return null;
  const content = [], records = [];
  for (const item of items) {
    const from = cursor + item.from;
    const partBody = text.slice(from, cursor + item.to);
    const parts = itemParts(partBody, location && {
      ...location, offset: location.offset + from, path: [...location.path, content.length],
    }, customLists, definitions, depth);
    if (!parts) return null;
    const node = {type: 'listItem',
      ...(item.label !== null && {attrs: {itemLabel: item.label}}), content: parts};
    records.push({from, to: cursor + item.to, index: content.length, count: 1,
      nodes: [compactSnapshot(node)]});
    content.push(node);
  }
  if (!content.length) return null;
  const variant = {
    kind: 'pifont', environment, base: meta.base, auto: Boolean(meta.auto),
    font, symbol: code.raw, symbolCode: code.code, startCode: code.code,
    args: [...args],
  };
  const attrs = {
    latexEnvironment: environment,
    listVariant: variant,
    customListSource: {source: text.slice(0, end + close.length), items: records, count: content.length},
  };
  return {type: meta.type, attrs, content};
}

// A real \list{}{...}\endlist definition, memsty's inline lineitems, probsoln's
// textenum and a definition that emits \item[] by itself are parsed from their
// begin/end code. Only the exact definition grants this shape; a same-named
// environment defined differently stays on the ordinary Raw path.
function splitFootnoteItems(body) {
  const items = [];
  let cursor = 0, current = null;
  for (const token of sourceStructure(body)) {
    if (!token.topLevel || token.kind !== 'command') continue;
    if (token.value !== '\\footnote' && token.value !== '\\footcite') continue;
    if (token.index < cursor) continue;
    // The source between two items must be trivia only.
    if (body.slice(cursor, token.index).trim()) return null;
    // \footcite expands to \Cite, which is not modelled; keep the whole list Raw.
    if (token.value === '\\footcite') return null;
    const open = trivia(body, token.end);
    if (body[open] !== '{') return null;
    const end = groupEnd(body, open);
    if (end < 0) return null;
    if (current) items.push(current);
    current = {from: token.index, to: end,
      prefix: body.slice(token.index, open + 1), suffix: body.slice(end - 1, end),
      content: body.slice(open + 1, end - 1)};
    cursor = end;
  }
  if (!current) return null;
  if (body.slice(cursor).trim()) return null;
  items.push(current);
  return items;
}

// memsty's lineitems starts with the first item text and uses \item only as a
// separator for the following items. Split on that separator instead of
// requiring an \item before the first item.
function splitSeparatorItems(body) {
  const items = [];
  let cursor = 0, current = null;
  for (const token of sourceStructure(body)) {
    if (!token.topLevel || token.kind !== 'command' || token.value !== '\\item') continue;
    if (token.index < cursor) continue;
    if (!current) {
      if (trivia(body, 0) < token.index) items.push({from: 0, to: token.index, label: null});
      current = {from: token.end, label: null};
    } else {
      items.push({...current, to: token.index});
      current = {from: token.end, label: null};
    }
    cursor = token.end;
  }
  if (!current) {
    if (!body.trim()) return null;
    return [{from: 0, to: body.length, label: null}];
  }
  items.push({...current, to: body.length});
  return items.filter(item => item.to > item.from || body.slice(item.from, item.to).trim());
}

function parseDefinitionListBlock(text,location,customLists,definitions,depth=1) {
  const open = /^\\begin\{([^{}]+)\}/.exec(text);
  if (!open) return null;
  const environment = open[1];
  const model = environmentListDefinition(environment, definitions);
  if (!model || model.kind === 'raw') return null;
  const close = '\\end{' + environment + '}';
  const end = text.lastIndexOf(close);
  if (end < open[0].length || text.slice(end + close.length).trim()) return null;
  let header = open[0].length;
  const parameters = [];
  const variant = {...model.variant,
    ...(model.variant?.lengths && {lengths: {...model.variant.lengths}})};
  if (model.autoItem) {
    const argument = bracedArgument(text, header);
    if (!argument) return null;
    // A width that cannot be resolved to a TeX length keeps the construct Raw
    // instead of silently using the class default.
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:pt|bp|mm|cm|in|pc|em|ex|px|sp)?$|^\\(?:parindent|leftmargin|linewidth|textwidth|columnwidth|onelineskip)$/.test(argument.value.trim())) return null;
    parameters.push(argument.value);
    header = argument.end;
    if (variant.lengths?.leftmargin === '#1') variant.lengths.leftmargin = argument.value;
  }
  const body = text.slice(header, end);
  const records = [], content = [];
  const partsAt = (source, offset) => itemParts(source, location && {
    ...location, offset: location.offset + offset, path: [...location.path, content.length],
  }, customLists, definitions, depth);

  if (variant.itemAlias === '\\footnote') {
    const items = splitFootnoteItems(body);
    if (!items) return null;
    for (const item of items) {
      const parts = partsAt(item.content, header + item.from);
      if (!parts) return null;
      const node = {type: 'listItem', content: parts};
      records.push({from: header + item.from, to: header + item.to, index: content.length,
        count: 1, nodes: [compactSnapshot(node)], prefix: item.prefix, suffix: item.suffix});
      content.push(node);
    }
  } else if (model.autoItem) {
    const parts = partsAt(body, header);
    if (!parts) return null;
    const node = {type: 'listItem', content: parts};
    records.push({from: header, to: end, index: 0, count: 1, nodes: [compactSnapshot(node)]});
    content.push(node);
  } else {
    const items = variant.kind === 'lineitems' ? splitSeparatorItems(body) : splitListItems(body);
    if (!items) return null;
    for (const item of items) {
      const from = header + item.from;
      const parts = partsAt(text.slice(from, header + item.to), from);
      if (!parts) return null;
      const node = model.type === 'descriptionList'
        ? {type: 'descriptionItem', attrs: {term: item.label ?? ''}, content: parts}
        : {type: 'listItem', ...(item.label !== null && {attrs: {itemLabel: item.label}}), content: parts};
      records.push({from, to: header + item.to, index: content.length, count: 1,
        nodes: [compactSnapshot(node)]});
      content.push(node);
    }
  }
  if (!content.length) return null;
  const attrs = {
    latexEnvironment: environment,
    listVariant: variant,
    customListSource: {source: text.slice(0, end + close.length), items: records, count: content.length},
    ...(model.inline && {inline: true, listEnvironment: environment}),
    ...((variant.suppressMarker || model.autoItem) && {marker: ''}),
    ...(parameters.length && {environmentParameters: parameters}),
  };
  return {type: model.type, attrs, content};
}

const EXAM_LEVELS = new Map([
  ['questions', {level: 0, itemCommand: '\\question', counter: 'question'}],
  ['parts', {level: 1, itemCommand: '\\part', counter: 'partno'}],
  ['subparts', {level: 2, itemCommand: '\\subpart', counter: 'subpart'}],
  ['subsubparts', {level: 3, itemCommand: '\\subsubpart', counter: 'subsubpart'}],
]);

function examEnvironmentAllowed(name, definitions) {
  if (!EXAM_LEVELS.has(name)) return null;
  if (!definitions || definitions.definitions?.has(name)) return null;
  const profile = exerciseClassProfile(definitions);
  if (!profile || !['exam', 'examjh'].includes(profile.baseClassName)) return null;
  // A relative class is only admitted after its actual file was read.
  if (profile.relativeClassName && !profile.classFileRead) return null;
  return profile;
}

// exam.cls questions/parts/subparts/subsubparts are list scopes with their
// own item command. Each item body reuses the ordinary paragraph/math importer;
// nested exam scopes are parsed recursively through parseAnyListBlock.
function parseExamListBlock(text, location, definitions, depth = 1) {
  const open = /^\\begin\{([^{}\r\n]+)\}/.exec(text);
  if (!open) return null;
  const environment = open[1];
  const meta = EXAM_LEVELS.get(environment);
  if (!meta) return null;
  const profile = examEnvironmentAllowed(environment, definitions);
  if (!profile) return null;
  const close = '\\end{' + environment + '}';
  const end = text.lastIndexOf(close);
  if (end < open[0].length || text.slice(end + close.length).trim()) return null;
  const body = text.slice(open[0].length, end);
  const items = [];
  let current = null;
  for (const token of sourceStructure(body)) {
    if (!token.topLevel || token.kind !== 'command' || token.value !== meta.itemCommand) continue;
    if (!current && body.slice(0, token.index).trim()) return null;
    if (current) { items.push({...current, to: token.index}); current = null; }
    let cursor = token.end;
    let points = null;
    const at = trivia(body, cursor);
    if (body[at] === '[') {
      const optionEnd = groupEnd(body, at);
      if (optionEnd < 0) return null;
      points = body.slice(at + 1, optionEnd - 1);
      cursor = optionEnd;
    }
    current = {from: cursor, commandEnd: token.end, points};
  }
  if (!current) return null;
  items.push({...current, to: body.length});
  if (!items.length) return null;
  const content = [], records = [];
  for (const item of items) {
    const from = open[0].length + item.from;
    const to = open[0].length + item.to;
    const bodyText = text.slice(from, to);
    const parts = itemParts(bodyText, location && {
      ...location, offset: location.offset + from,
      path: [...location.path, content.length],
    }, null, definitions, depth);
    if (!parts) return null;
    const node = {type: 'listItem',
      attrs: {itemCommand: meta.itemCommand, ...(item.points != null && {itemPoints: item.points})},
      content: parts};
    records.push({from, to, index: content.length, count: 1, nodes: [compactSnapshot(node)]});
    content.push(node);
  }
  if (!content.length) return null;
  return {
    type: 'orderedList',
    attrs: {
      latexEnvironment: environment,
      examProvider: profile.baseClassName,
      listVariant: {kind: 'exam', level: meta.level, environment, itemCommand: meta.itemCommand,
        counter: meta.counter},
      customListSource: {source: text, items: records, count: content.length},
    },
    content,
  };
}

const EXAM_CHOICES = new Map([
  ['choices', {mode: 'choices'}],
  ['checkboxes', {mode: 'checkboxes'}],
  ['oneparchoices', {mode: 'oneparchoices'}],
  ['oneparcheckboxes', {mode: 'oneparcheckboxes'}],
]);
const EXAM_CHOICE_COMMANDS = new Set(['\\choice', '\\CorrectChoice', '\\correctchoice']);

function examChoiceAllowed(name, definitions) {
  if (!EXAM_CHOICES.has(name)) return null;
  if (!definitions || definitions.definitions?.has(name)) return null;
  const profile = exerciseClassProfile(definitions);
  if (!profile || !['exam', 'examjh'].includes(profile.baseClassName)) return null;
  if (profile.relativeClassName && !profile.classFileRead) return null;
  return profile;
}

function parseExamChoiceBlock(text, location, definitions, depth = 1) {
  const open = /^\\begin\{([^{}\r\n]+)\}/.exec(text);
  if (!open) return null;
  const environment = open[1];
  const meta = EXAM_CHOICES.get(environment);
  if (!meta || !examChoiceAllowed(environment, definitions)) return null;
  const close = '\\end{' + environment + '}';
  const end = text.lastIndexOf(close);
  if (end < open[0].length || text.slice(end + close.length).trim()) return null;
  const body = text.slice(open[0].length, end);
  const items = [];
  let current = null;
  for (const token of sourceStructure(body)) {
    if (!token.topLevel || token.kind !== 'command' || !EXAM_CHOICE_COMMANDS.has(token.value)) continue;
    if (!current && body.slice(0, token.index).trim()) return null;
    if (current) { items.push({...current, to: token.index}); current = null; }
    const at = trivia(body, token.end);
    let label = null, cursor = token.end;
    if (body[at] === '[') {
      const labelEnd = groupEnd(body, at);
      if (labelEnd < 0) return null;
      label = body.slice(at + 1, labelEnd - 1);
      cursor = labelEnd;
    }
    current = {from: cursor, command: token.value, label,
      correct: token.value === '\\CorrectChoice' || token.value === '\\correctchoice'};
  }
  if (!current) return null;
  items.push({...current, to: body.length});
  if (!items.length) return null;
  const content = [], records = [];
  for (const item of items) {
    const from = open[0].length + item.from;
    const to = open[0].length + item.to;
    const parts = itemParts(text.slice(from, to), location && {
      ...location, offset: location.offset + from, path: [...location.path, content.length],
    }, null, definitions, depth);
    if (!parts) return null;
    const node = {type: 'listItem', attrs: {
      itemCommand: item.command,
      ...(item.label != null && {itemLabel: item.label}),
      ...(item.correct && {choiceCorrect: true}),
    }, content: parts};
    records.push({from, to, index: content.length, count: 1, nodes: [compactSnapshot(node)]});
    content.push(node);
  }
  if (!content.length) return null;
  return {
    type: 'orderedList',
    attrs: {
      latexEnvironment: environment,
      examProvider: 'exam',
      listVariant: {kind: 'exam-choices', mode: meta.mode, environment,
        inline: meta.mode.startsWith('onepar')},
      customListSource: {source: text, items: records, count: content.length},
    },
    content,
  };
}

function parseAnyListBlock(text,location,customLists,definitions,depth=1,options={}) {
  return parseExamListBlock(text, location, definitions, depth) ??
    parseExamChoiceBlock(text, location, definitions, depth) ??
    parseListBlock(text,location,customLists,definitions,depth,options) ??
    parsePackageListBlock(text,location,customLists,definitions,depth) ??
    parsePifontListBlock(text,location,customLists,definitions,depth) ??
    parseDefinitionListBlock(text,location,customLists,definitions,depth) ??
    parseCustomListBlock(text,location,customLists,definitions,depth);
}

// Only the standard classes' thebibliography form is imported: a literal
// environment, a mandatory braced widest-label argument and top-level \bibitem
// entries. The body keeps its exact source; only edited item bodies are spliced
// back. Anything else (including a local/class redefinition) stays Raw.
function bibliographyInlineSource(source) {
  let out = '', math = null;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '\\') {
      const next = source[i + 1];
      if (next === '(' && !math) math = 'paren';
      else if (next === ')' && math === 'paren') math = null;
      else if (next === ' ' && !math) { out += '\\space '; i++; continue; }
      out += char + (next ?? '');
      i++;
      continue;
    }
    if (char === '$' && source[i + 1] !== '$') math = math === 'dollar' ? null : !math ? 'dollar' : math;
    out += char;
  }
  return out;
}

// amsrefs direct data: \bib entries are keyval blocks whose values remain
// source-backed. Unknown keys/types, malformed fields, placeholders and
// executable TeX the inline model cannot own stay whole-block Raw.
const AMSREFS_FIELDS = new Set([
  'author', 'editor', 'translator', 'contribution', 'isbn', 'issn', 'review', 'partial',
  'accessdate', 'address', 'book', 'booktitle', 'conference', 'copula', 'date', 'doi',
  'edition', 'eprint', 'fulljournal', 'hyphenation', 'institution', 'journal', 'label',
  'language', 'name', 'note', 'number', 'organization', 'pages', 'part', 'place',
  'publisher', 'reprint', 'school', 'series', 'setup', 'status', 'subtitle', 'title',
  'translation', 'type', 'url', 'volume', 'xref', 'year',
]);
const AMSREFS_ENTRY_TYPES = new Set([
  'article', 'partial', 'contribution', 'book', 'collection.article', 'conference',
  'innerbook', 'report', 'thesis', 'webpage', 'periodical', 'collection', 'proceedings',
  'manual', 'miscellaneous', 'misc', 'unpublished', 'proceedings.article', 'techreport',
  'incollection', 'inproceedings',
]);

function amsrefsExecutable(definitions) {
  const owner = environmentOwner('biblist', definitions);
  return owner.owner === 'package' && owner.package === 'amsrefs';
}

function amsrefsTrivia(source, index) {
  const pattern = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  pattern.lastIndex = index;
  pattern.exec(source);
  return pattern.lastIndex;
}

function amsrefsUnescapedPercent(source) {
  for (let index = 0; index < source.length; index++) {
    if (source[index] === '\\') { index++; continue; }
    if (source[index] === '%') return true;
  }
  return false;
}

function parseAmsrefsFields(source, offset, colors) {
  const fields = [];
  let cursor = 0;
  for (;;) {
    cursor = amsrefsTrivia(source, cursor);
    if (cursor >= source.length) break;
    if (source[cursor] === ',') { cursor++; continue; }
    const rawName = /^[A-Za-z]+/.exec(source.slice(cursor))?.[0];
    const name = rawName?.toLowerCase();
    if (!name || !AMSREFS_FIELDS.has(name)) return null;
    const fieldFrom = cursor;
    cursor = amsrefsTrivia(source, cursor + rawName.length);
    if (source[cursor] !== '=') return null;
    cursor = amsrefsTrivia(source, cursor + 1);
    if (source[cursor] !== '{') return null;
    const end = groupEnd(source, cursor);
    if (end < 0) return null;
    const valueFrom = cursor + 1, valueTo = end - 1;
    const value = source.slice(valueFrom, valueTo);
    if (amsrefsUnescapedPercent(value)) return null;
    if (source[amsrefsTrivia(source, end)] === '*') return null;
    const normalized = value.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim();
    let content;
    try { content = inlineContent(normalized, true, {colors}); } catch { return null; }
    if (!content) return null;
    const node = {type: 'paragraph', content};
    fields.push({name, from: offset + fieldFrom, to: offset + end,
      valueFrom: offset + valueFrom, valueTo: offset + valueTo,
      rawValue: value, index: fields.length, count: 1, nodes: [structuredClone(node)], node});
    cursor = end;
  }
  return fields;
}

function parseAmsrefsList(text, customLists, definitions, depth = 1, colors = null) {
  const open = /^\\begin\{(biblist\*?|thebibliography)}/.exec(text);
  if (!open) return null;
  const environment = open[1];
  if (environment === 'thebibliography') {
    if (!amsrefsExecutable(definitions)) return null;
  } else {
    const owner = environmentOwner('biblist', definitions);
    if (owner.owner !== 'package' || owner.package !== 'amsrefs') return null;
  }
  if ([...sourceStructure(text)].some(token => token.kind === 'invalid')) return null;
  const close = environmentEnd(text, 0, environment);
  if (!close || close.end !== text.length) return null;
  let cursor = open[0].length;
  let optionRaw = null, setupRaw = null, widest = null;
  if (environment === 'thebibliography') {
    cursor = amsrefsTrivia(text, cursor);
    if (text[cursor] !== '{') return null;
    const end = groupEnd(text, cursor);
    if (end < 0) return null;
    widest = text.slice(cursor + 1, end - 1);
    if (!widest.trim()) return null;
    cursor = end;
  } else {
    cursor = amsrefsTrivia(text, cursor);
    if (text[cursor] === '[') {
      const option = group(text, cursor, '[', ']');
      if (!option) return null;
      optionRaw = option.value;
      cursor = amsrefsTrivia(text, option.end);
    }
    if (text[cursor] === '*') {
      cursor = amsrefsTrivia(text, cursor + 1);
      if (text[cursor] !== '{') return null;
      const setupEnd = groupEnd(text, cursor);
      if (setupEnd < 0) return null;
      setupRaw = text.slice(cursor + 1, setupEnd - 1);
      cursor = setupEnd;
    }
  }
  if (cursor > close.start) return null;
  const body = text.slice(cursor, close.start);
  const bodyOffset = cursor;
  const entries = [];
  let entryCursor = 0;
  for (const token of sourceStructure(body)) {
    if (!token.topLevel || token.kind !== 'command' || token.value !== '\\bib') continue;
    if (amsrefsTrivia(body, entryCursor) !== token.index) return null;
    let p = token.index + token.value.length;
    if (body[p] === '*') return null;
    p = amsrefsTrivia(body, p);
    if (body[p] !== '{') return null;
    const keyEnd = groupEnd(body, p);
    if (keyEnd < 0) return null;
    const key = body.slice(p + 1, keyEnd - 1);
    if (!key || /[{}\\%,\s]/.test(key)) return null;
    p = amsrefsTrivia(body, keyEnd);
    if (body[p] !== '{') return null;
    const typeEnd = groupEnd(body, p);
    if (typeEnd < 0) return null;
    const type = body.slice(p + 1, typeEnd - 1).trim();
    if (!AMSREFS_ENTRY_TYPES.has(type)) return null;
    p = amsrefsTrivia(body, typeEnd);
    if (body[p] !== '{') return null;
    const fieldsEnd = groupEnd(body, p);
    if (fieldsEnd < 0) return null;
    const fieldsStart = p + 1;
    const fields = parseAmsrefsFields(body.slice(fieldsStart, fieldsEnd - 1),
      bodyOffset + fieldsStart, colors);
    if (!fields) return null;
    entries.push({key, type, tokenFrom: token.index, entryTo: fieldsEnd,
      fields, label: fields.find(field => field.name === 'label')?.rawValue ?? null});
    entryCursor = fieldsEnd;
  }
  if (!entries.length) return null;
  if (amsrefsTrivia(body, entryCursor) !== body.length) return null;
  const content = [], records = [];
  for (const entry of entries) {
    const item = {type: 'listItem', content: entry.fields.length
      ? entry.fields.map(field => field.node)
      : [{type: 'paragraph', content: []}]};
    const fields = entry.fields.map((field, index) => ({
      name: field.name, from: field.from, to: field.to,
      valueFrom: field.valueFrom, valueTo: field.valueTo,
      index, count: 1, nodes: [structuredClone(field.node)],
    }));
    records.push({
      from: bodyOffset + entry.tokenFrom, to: bodyOffset + entry.entryTo,
      index: content.length, count: 1, nodes: [structuredClone(item)],
      key: entry.key, type: entry.type, label: entry.label, fields,
    });
    content.push(item);
  }
  const variant = {kind: 'amsrefs', environment, starred: environment === 'biblist*',
    ...(widest !== null && {widestLabel: widest}),
    ...(optionRaw !== null && {optionRaw}),
    ...(setupRaw !== null && {setupRaw})};
  return {type: 'orderedList', attrs: {
    latexEnvironment: environment,
    ...(widest !== null && {environmentParameters: [widest]}),
    listVariant: variant,
    customListSource: {source: text, items: records, count: content.length},
  }, content};
}

function importAmsrefsDiv(source, options, importChildren) {
  if (!isUnicodeLatex(options.engine) || !options.environmentDefinitions) return null;
  const start = source.length - source.trimStart().length;
  const open = /^\\begin\{bibdiv}/.exec(source.slice(start));
  if (!open) return null;
  const owner = environmentOwner('bibdiv', options.environmentDefinitions);
  if (owner.owner !== 'package' || owner.package !== 'amsrefs') return null;
  if ([...sourceStructure(source)].some(token => token.kind === 'invalid')) return null;
  let bodyStart = trivia(source, start + open[0].length);
  const close = environmentEnd(source, start, 'bibdiv');
  if (!close || source.slice(close.end).trim() || bodyStart > close.start) return null;
  const content = [], parts = [];
  const append = (from, to) => {
    if (!source.slice(from, to).trim()) return;
    const raw = source.slice(from, to);
    const nodes = importChildren(raw, options.declaration ?? undefined, options.colors ?? undefined);
    if (!nodes.length) return;
    parts.push({from, to, index: content.length, count: nodes.length,
      nodes: nodes.map(compactSnapshot), protected: nodes.some(node => node.type === 'raw')});
    content.push(...nodes);
  };
  let cursor = bodyStart;
  const body = source.slice(bodyStart, close.start);
  for (const token of sourceStructure(body)) {
    const from = bodyStart + token.index, to = bodyStart + token.end;
    if (!token.topLevel || from < cursor) continue;
    if (token.kind === 'blank' || token.value === '\\par') {
      append(cursor, from); cursor = to;
    } else if (token.kind === 'displayMath') {
      append(cursor, from); append(from, to); cursor = to;
    } else if (token.kind === 'begin') {
      const nestedName = /^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
      const nestedClose = nestedName ? environmentEnd(source, from, nestedName) : null;
      if (!nestedClose || nestedClose.end > close.start) break;
      append(cursor, from); append(from, nestedClose.end); cursor = nestedClose.end;
    }
  }
  append(cursor, close.start);
  if (!content.length) content.push({type: 'paragraph'});
  return {type: 'blockquote', attrs: {latexEnvironment: 'bibdiv',
    environmentSource: {source, name: 'bibdiv',
      scope: {kind: 'bibdiv', depth: options.environmentDepth ?? 0},
      parts, count: content.length}}, content};
}

function parseBibliographyBlock(text, location, customLists, definitions, depth = 1) {
  if (definitions && environmentOwner('thebibliography', definitions).owner !== 'kernel') return null;
  const parsed=bibliographyParts(text);
  if(!parsed?.items.length)return null;
  const {body,items,argEnd,widest}=parsed;
  const content = [], records = [];
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const trimmedEnd = item.to;
    const itemBody = body.slice(item.headerEnd, trimmedEnd);
    let parts = itemParts(bibliographyInlineSource(itemBody), location && {
      ...location, offset: location.offset + argEnd + item.headerEnd,
      path: [...location.path, content.length],
    }, customLists, definitions, depth + 1);
    if (!parts) parts = [rawNode(itemBody.trim())];
    const node = {type: 'listItem', ...(item.label !== null && {attrs: {itemLabel: item.label}}), content: parts};
    records.push({
      from: argEnd + item.headerEnd, to: argEnd + trimmedEnd, index: content.length, count: 1,
      nodes: [structuredClone(node)], key: item.key, label: item.label,
    });
    content.push(node);
  }
  return {
    type: 'orderedList',
    attrs: {
      latexEnvironment: 'thebibliography',
      environmentParameters: [widest],
      listVariant: {kind: 'thebibliography', widestLabel: widest, labelTemplate: '[\\arabic*]'},
      customListSource: {source: text, items: records, count: content.length},
    },
    content,
  };
}

// An inline list shares its paragraph with the surrounding text. The block AST
// cannot nest a list inside a paragraph, so the whole paragraph becomes one
// source-backed container: each list item stays an editable list node and the
// text before/between/after stays editable paragraphs. Serialization splices
// edits into the saved paragraph, keeping the inline joins byte-exact.
function importInlineListParagraph(block, options, config) {
  if (!options.environmentDefinitions) return null;
  const text = block.trim();
  if (!text || !text.includes('\\begin{')) return null;
  const ranges = [];
  for (const token of sourceStructure(text)) {
    if (!token.topLevel || token.kind !== 'begin') continue;
    const name = /^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
    if (!inlineListEnvironment(name, options.environmentDefinitions)) continue;
    const close = environmentEnd(text, token.index, name);
    if (!close) return null;
    ranges.push({start: token.index, end: close.end, name});
  }
  if (!ranges.length) return null;
  // A block that is only the inline list is handled as a normal list node.
  if (ranges.length === 1 && !text.slice(0, ranges[0].start).trim() &&
      !text.slice(ranges[0].end).trim()) return null;
  const content = [], parts = [];
  let cursor = 0;
  const appendText = (from, to) => {
    if (from >= to) return true;
    const raw = text.slice(from, to);
    if (!raw.trim()) return true;
    const nodes = importBlocks(raw, options);
    if (!nodes.length || nodes.some(node => node.type === 'raw')) return false;
    parts.push({from, to, index: content.length, count: nodes.length,
      nodes: nodes.map(compactSnapshot), protected: false});
    content.push(...nodes);
    return true;
  };
  for (const range of ranges) {
    if (!appendText(cursor, range.start)) return null;
    const source = text.slice(range.start, range.end);
    const node = parseListBlock(source, null, null, options.environmentDefinitions, 1) ??
      parsePackageListBlock(source, null, null, options.environmentDefinitions, 1) ??
      parseDefinitionListBlock(source, null, null, options.environmentDefinitions, 1);
    if (!node) return null;
    parts.push({from: range.start, to: range.end, index: content.length, count: 1,
      nodes: [compactSnapshot(node)]});
    content.push(node);
    cursor = range.end;
  }
  if (!appendText(cursor, text.length)) return null;
  return {type: 'blockquote', attrs: {latexEnvironment: 'inline-list',
    inlineListParagraph: true,
    environmentSource: {source: text, name: 'inline-list', parts, count: content.length}},
    content};
}

export function listRawRange(source,path,definitions) {
  let range=null;
  const location={offset:source.length-source.trimStart().length,path:[],record:()=>{},
    recordRaw(node,indices,from,to){
      if(indices.length===path.length&&indices.every((value,i)=>value===path[i]))range={from,to};
    }};
  const list=parseAnyListBlock(source.trim(),location,definitions?CUSTOM_LIST_ENVIRONMENTS:null,definitions);
  return list&&range;
}

export function listParagraphRanges(source,options={}) {
  const ranges=[];
  const list=parseListBlock(source.trim(),{offset:source.length-source.trimStart().length,path:[],
    record:(node,path,from,to)=>ranges.push({node,path,from,to})},null,options.environmentDefinitions,1,options);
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
  const parsed=parseMulticolumn(source);
  return parsed ? {...parsed,bodyFrom:parsed.bodyFrom} : null;
}

function snapshotMulticolumnNode(node){
  return node.attrs?.environmentSource
    ? {type:'raw',attrs:{source:node.attrs.environmentSource.source}}
    : structuredClone(node);
}

// Explicitly sized groups of \par-terminated paragraphs, as used by
// hand-formatted bibliographies. Preserve declarations and paragraph endings.
function sizedColumnGroups(raw,options){
  if(!raw.includes('\\fontsize')||!raw.includes('\\par'))return null;
  const groups=[];
  let cursor=0;
  while(cursor<raw.length){
    const prefix=/^\s*(?:\\vspace\{(-?\d+(?:\.\d+)?(?:pt|em|ex))\}\s*)?/.exec(raw.slice(cursor));
    const start=cursor;
    cursor+=prefix[0].length;
    const group=bracedGroup(raw,cursor);
    if(!group)return null;
    const style=/^(?:\\normalfont)?(\\bfseries)?\\fontsize\{(\d+(?:\.\d+)?)pt\}\{(\d+(?:\.\d+)?)pt\}\\selectfont\s*(?:(?:\\noindent|\\parindent\s*0pt)\s*)?/.exec(group.inner);
    if(!style||+style[2]<=0||+style[3]<=0)return null;
    const content=[],parts=[];
    let from=style[0].length;
    for(const token of sourceStructure(group.inner)){
      if(!token.topLevel||token.value!=='\\par')continue;
      const text=group.inner.slice(from,token.index);
      const nodes=importBlocks(text.trim(),options);
      if(nodes.length!==1||nodes[0].type!=='paragraph')return null;
      parts.push({index:content.length,count:1,from:cursor+1+from-start,
        to:cursor+1+token.index-start,nodes:structuredClone(nodes)});
      content.push(...nodes);
      from=token.end;
    }
    if(!content.length||group.inner.slice(from).trim())return null;
    const name='sized-paragraphs';
    const saved={name,source:raw.slice(start,group.end),parts,count:content.length,
      size:+style[2],baseline:+style[3],bold:!!style[1],before:prefix[1]??'0'};
    groups.push({type:'blockquote',attrs:{latexEnvironment:name,environmentSource:saved},content});
    cursor=group.end;
    if(!raw.slice(cursor).trim())break;
  }
  return groups;
}

function importMulticolumn(source,options){
  const parsed=parseMulticolumn(source);
  if(!parsed)return null;
  if(isUnicodeLatex(options.engine)&&options.environmentDefinitions){
    const packages=options.environmentDefinitions.packages??[];
    const definitions=options.environmentDefinitions.definitions;
    if(!packages.some(pkg=>pkg.name==='multicol')&&!definitions?.has(parsed.name))return null;
  }
  // A nested section needs a separate boxed column output routine.
  if(/\\begin\{multicols\*?\}/.test(parsed.body))return null;
  const childOptions={
    groups:true,
    documentClass:options.documentClass,
    environmentDepth:(options.environmentDepth??0)+1,
    declaration:options.declaration,
    colors:options.colors,
    ...(isUnicodeLatex(options.engine)&&{engine:options.engine,
      environmentDefinitions:options.environmentDefinitions}),
  };
  const importChild=raw=>isColumnBreakSource(raw)?[rawNode(raw)]:importBlocks(raw,{...childOptions,columnBreaks:true});
  const prefaceNodes=[];
  if(parsed.preface!=null&&parsed.preface.trim()){
    const preface=parseDocument(parsed.preface,{fragment:true})?.blocks.flatMap(importChild)??[];
    if(!preface.length||preface.some(node=>node.type==='raw'))return null;
    prefaceNodes.push({type:'blockquote',attrs:{latexEnvironment:'multicol-preface'},
      content:preface});
  }
  const content=[...prefaceNodes];
  const parts=[];
  const parsedBody=parseDocument(parsed.body,{fragment:true});
  let cursor=0;
  for(const raw of parsedBody?.blocks??[]){
    if(!raw.trim())continue;
    const at=parsed.body.indexOf(raw,cursor);
    if(at>=0)cursor=at+raw.length;
    const children=importChild(raw);
    const imported=children.length===1&&children[0].type==='raw'
      ? sizedColumnGroups(raw,childOptions)??children:children;
    if(!imported.length)continue;
    // Keep unsupported children at their own source ranges.
    const index=content.length;
    content.push(...imported);
    if(at>=0)parts.push({from:parsed.bodyFrom+at,to:parsed.bodyFrom+at+raw.length,
      index,count:imported.length,nodes:imported.map(snapshotMulticolumnNode)});
  }
  if(content.length&&content.every(n=>n.type==='raw'&&!isColumnBreakSource(n.attrs.source)))return null;
  if(!content.length)content.push({type:'paragraph'});
  return {type:'multiColumn',attrs:{count:parsed.count,starred:parsed.starred,
    multicolumnSource:{source:parsed.source,name:parsed.name,count:parsed.count,
      starred:parsed.starred,preface:parsed.preface,
      prefaceFrom:parsed.prefaceFrom,prefaceTo:parsed.prefaceTo,
      premulticolsOverride:parsed.premulticolsOverride,
      bodyFrom:parsed.bodyFrom,bodyTo:parsed.closeFrom,
      prefaceCount:prefaceNodes.length,parts,nodeCount:content.length}},content};
}

// A theorem body can contain an opaque environment between editable blocks.
// Record fragment boundaries, not a search for each child's spelling: two
// identical Raw children must still select different source ranges.
function importTheorem(block,options) {
  const known=options.environmentDefinitions?.theorems?.size
    ? new Set([...Object.keys(theoremNames),...options.environmentDefinitions.theorems.keys()])
    : null;
  const theorem=theoremParts(block,known?{kinds:known}:undefined);
  if(!theorem)return null;
  const {kind,title,begin,end,body,bodyFrom}=theorem;
  const content=[],parts=[];
  let from=bodyFrom;
  for(const raw of parseDocument(body,{fragment:true}).blocks){
    const nodes=importBlocks(raw,{...options,groups:true,environmentDepth:(options.environmentDepth??0)+1});
    if(nodes.length)parts.push({from,to:from+raw.length,index:content.length,count:nodes.length});
    content.push(...nodes);
    from+=raw.length;
  }
  const attrs={kind,title,begin,end,
    ...(theorem.restatable&&{restatable:theorem.restatable,restatableStar:theorem.restatableStar})};
  if(content.some(n=>n.type==='raw')){
    if(content.every(n=>n.type==='raw'))return rawNode(block);
    for(const part of parts){
      const nodes=content.slice(part.index,part.index+part.count);
      part.nodes=nodes.map(compactSnapshot);
      part.protected=nodes.some(n=>n.type==='raw');
    }
    attrs.environmentSource={source:block,name:kind,begin,parts,count:content.length};
  }
  return {type:'theoremBlock',attrs,content:content.length?content:[{type:'paragraph'}]};
}

export function pageBreakAt(source){
  const head=/^\\pagebreak(?![A-Za-z@*])/.exec(source);
  if(!head)return null;
  const suffix=source.slice(head[0].length);
  const option=/^\s*\[\s*([0-4])\s*\]/.exec(suffix);
  if(!option&&/^\s*\[/.test(suffix))return null;
  const command=head[0]+(option?.[0]??'');
  return {command,forced:!option||option[1]==='4'};
}

export function importBlock(block, options={}) {
  if((options.environmentDepth??0)>32)return rawNode(block);
  const algorithm=importAlgorithmBlock(block,options);
  if(algorithm)return algorithm;
  if(isUnicodeLatex(options.engine)){
    const algorithmic=importAlgorithmicBlock(block,options,
      (text,groups,extra)=>inlineContent(text,groups,extra));
    if(algorithmic)return algorithmic;
  }
  const literal3e=block3eLiteralDispatch(block,options);
  if(literal3e)return literal3e;
  // Block 3D execution boundaries: listing capture, file output, external
  // compilation and fitting remain exact Raw source. No browser edit or
  // preview may start an external command.
  if(isUnicodeLatex(options.engine)){
    const executionName=/^\\begin\{([^{}]+)\}/.exec(block)?.[1];
    if(executionName&&block3DExecutionBoundary(executionName))return rawNode(block);
  }
  const importChildren=(source,declaration,colors)=>importBlocks(source,{groups:true,
    isolateCommands:options.isolateCommands,macroCommands:options.macroCommands,documentClass:options.documentClass,environmentDepth:(options.environmentDepth??0)+1,declaration,colors,
    engine:options.engine,environmentDefinitions:options.environmentDefinitions,
    ...(options.acronym&&{acronym:options.acronym}),...(options.glossary&&{glossary:options.glossary})});
  const biblatexScope=importBiblatexScope(block,options,importChildren);
  if(biblatexScope)return biblatexScope;
  const amsrefsDiv=importAmsrefsDiv(block,options,importChildren);
  if(amsrefsDiv)return amsrefsDiv;
  const theIndex=importTheIndex(block,options);
  if(theIndex)return theIndex;
  const acronymList=importAcronymList(block,options);
  if(acronymList)return acronymList;
  const glossaryList=importGlossaryList(block,options);
  if(glossaryList)return glossaryList;
  if(isUnicodeLatex(options.engine)&&sourceOnlyReferenceEnvironment(block))return rawNode(block);
  if((isUnicodeLatex(options.engine)||!options.engine)&&sourceOnlyAcronym(block))return rawNode(block);
  if((isUnicodeLatex(options.engine)||!options.engine)&&sourceOnlyGlossary(block))return rawNode(block);
  if(isUnicodeLatex(options.engine)&&/^\s*\\begin\{tcbraster\}/.test(block)){
    return importTcolorboxRaster(block,importChildren,options)??rawNode(block);
  }
  if(isUnicodeLatex(options.engine)){
    const examList=parseExamListBlock(block.trim(),null,options.environmentDefinitions,1) ??
      parseExamChoiceBlock(block.trim(),null,options.environmentDefinitions,1);
    if(examList)return examList;
  }
  const textEnvironment=importTextEnvironment(block,importChildren,options);
  if(textEnvironment)return textEnvironment;
  if(isUnicodeLatex(options.engine)&&options.environmentDefinitions){
    const definitionName=block3eLiteralName(block);
    const definition=definitionName&&definitionEnvironmentDescriptor(definitionName,options.environmentDefinitions);
    if(definition&&['minipage','paragraph','box'].includes(definition.definitionType))return rawNode(block);
  }
  if(isUnicodeLatex(options.engine)&&rawBlock3DEnvironment(block))return rawNode(block);
  const theorem=importTheorem(block,options);
  if(theorem)return theorem;
  if(isUnicodeLatex(options.engine)&&locallyDefinedEnvironment(block,options.environmentDefinitions))return rawNode(block);
  if(isUnicodeLatex(options.engine)&&/^\s*\\begin\{tabbing\}/.test(block))
    return options.environmentDefinitions?.definitions?.has('tabbing')?rawNode(block):
      importTabbing(block,text=>inlineContent(text,false,{colors:options.colors,acronym:options.acronym,glossary:options.glossary}),options.environmentDefinitions)??rawNode(block);
  const replay=replayParts(block);
  if(replay)return {type:'theoremReplay',attrs:replay};
  const wrapped = unwrapParagraphWrappers(block);
  const text = wrapped.text;
  if (!text) return null;
  if (isUnicodeLatex(options.engine) && (text.startsWith('\\begin{biblist}') || text.startsWith('\\begin{biblist*}'))) {
    if (!amsrefsExecutable(options.environmentDefinitions)) return rawNode(block);
    return parseAmsrefsList(text, null, options.environmentDefinitions, 1, options.colors) ?? rawNode(block);
  }
  if (options.engine && text.startsWith('\\begin{thebibliography}')) {
    if (amsrefsExecutable(options.environmentDefinitions)) {
      return parseAmsrefsList(text, null, options.environmentDefinitions, 1, options.colors) ?? rawNode(block);
    }
    const customLists = options.environmentDefinitions ? CUSTOM_LIST_ENVIRONMENTS : null;
    return parseBibliographyBlock(text, null, customLists, options.environmentDefinitions, 1) ?? rawNode(block);
  }
  if(standaloneColorDeclaration(text,options.colors))return {type:'layoutCommand',attrs:{command:text}};
  const floatTypes=isUnicodeLatex(options.engine)?declaredFloatTypes(options.environmentDefinitions):null;
  if(isUnicodeLatex(options.engine)&&/\\begin\{desctabular\}/.test(text)){
    const table=importDesctabular(block,value=>inlineContent(value,false,{colors:options.colors,acronym:options.acronym,glossary:options.glossary}),
      options.environmentDefinitions,options.colors,floatTypes);
    if(table)return table;
  }
  if(isUnicodeLatex(options.engine)&&/\\begin\{(?:[pBbVv]?Nice(?:Array|Matrix)|NiceTabularX?)\}/.test(text)){
    const imported=importNiceMatrix(block,value=>inlineContent(value,false,{colors:options.colors,acronym:options.acronym,glossary:options.glossary}),
      options.environmentDefinitions,options.colors,floatTypes);
    if(imported)return imported;
  }
  const rotating=Boolean((options.environmentDefinitions?.packages??[]).some(entry=>entry.name==='rotating'));
  const sidecap=isUnicodeLatex(options.engine)
    ? sidecapConfiguration('',{packages:options.environmentDefinitions?.packages??null}) : {loaded:false};
  const floatrow=isUnicodeLatex(options.engine)
    ? floatrowConfiguration('',{packages:options.environmentDefinitions?.packages??null,
      source:options.environmentDefinitions?.preamble??null}) : {loaded:false};
  // SCfigure/SCtable exist only while sidecap is loaded. A local definition of
  // the same name was already kept Raw above.
  if(/^\s*\\begin\{SCfigure\*?\}/.test(block)&&!sidecap.loaded)return rawNode(block);
  const image = parseImageBlock(block,true,{types:floatTypes,rotating,floatrow});
  if (image) return image;
  const title = headingAt(text,0,headingBase,options.documentClass);
  if (title && title.end===text.length) return heading(title.name,title.star,title.short,title.title,title.label,title.labelSource,title.trivia) ?? rawNode(block);
  const declaration=counterDeclarationAt(text,0);
  if(declaration?.to===text.length)return {type:'counterDirective',attrs:{latex:declaration.latex}};
  if (text === '\\appendix') return {type:'appendixStart'};
  // \backmatter takes no star (memoir.cls:2761); only front/main matter do.
  const matter = /^\\(frontmatter|mainmatter|backmatter)(\*?)$/.exec(text);
  if (matter && !(matter[2] && matter[1] === 'backmatter')) {
    const local = isUnicodeLatex(options.engine) ? options.environmentDefinitions?.commands?.get(matter[1]) : null;
    const body = local?.body.trim() ?? '';
    const localDeclaration = body ? counterDeclarationAt(body, 0) : null;
    if (localDeclaration?.to === body.length)
      return {type:'counterDirective',attrs:{latex:text,expanded:body}};
    return {type:'matterStart',attrs:{matter:matter[1].replace('matter','')||'main', ...(matter[2] && {starred:true})}};
  }
  if (text === '\\tableofcontents') return { type: 'tableOfContents' };
  if (text === '\\listoffigures') return { type: 'listOfFigures' };
  if (text === '\\listoftables') return { type: 'listOfTables' };
  if (text === '\\listofalgorithms') return { type: 'listOfAlgorithms' };
  const pageBreak=pageBreakAt(text);
  if(pageBreak?.command===text)return pageBreak.forced
    ?{type:'pageBreak',attrs:{sourceCommand:text}}:{type:'layoutCommand',attrs:{command:text}};
  if (text==='\\newpage') return {type:'pageBreak'};
  if (/^\\(?:newpage|clearpage)(?:\[[^\]]*\])?$/.test(text))
    return {type:'pageBreak',attrs:{sourceCommand:text}};
  if (text === '\\hrule') return { type: 'horizontalRule' };
  if (lineNumberCommandAt(text) || marginNoteCommandAt(text))
    return {type: 'layoutCommand', attrs: {command: text}};
  const multicol = importMulticolumn(block, options);
  if (multicol) return multicol;
  const delarray=delarrayMathNode(block,options);
  if(delarray)return delarray;
  const wrappedMath = /^\\begin\{(equation\*?|displaymath)\}/.exec(text);
  const wrappedEnd = wrappedMath && environmentEnd(text, 0, wrappedMath[1]);
  const math = text.match(/^\\\[([\s\S]*?)\\\]$/) ?? text.match(/^\$\$([\s\S]*?)\$\$$/) ??
    (wrappedEnd?.end === text.length && [null, text.slice(wrappedMath[0].length, wrappedEnd.start)]);
  if (math) {
    const delimiter = text.startsWith('$$') ? '$$' : wrappedMath?.[1] ?? '\\[';
    const candidate = delimiter === 'equation' ? /(?<!\\)\\label[ \t]*\{([^{}\s]+)\}(\s*)$/.exec(math[1]) : null;
    const sameLine = candidate ? math[1].slice(math[1].lastIndexOf('\n',candidate.index-1)+1,candidate.index) : '';
    const trailing = /(^|[^\\])(?:\\\\)*%/.test(sameLine) ? null : candidate;
    const leading = delimiter === 'equation' && !trailing ? /^(\s*)\\label[ \t]*\{([^{}\s]+)\}[ \t]*(?:\r?\n)?/.exec(math[1]) : null;
    // The label run (separator whitespace included) is kept verbatim so an
    // unedited equation serializes byte-identically.
    const sourceLatex = trailing ? math[1].slice(0,trailing.index).trimEnd()
      : leading ? math[1].slice(leading.index + leading[0].length) : math[1];
    const projected = isUnicodeLatex(options.engine)
      ? projectDefinitionMathEnvironments(sourceLatex, options.environmentDefinitions) : null;
    const latex = projected?.latex ?? sourceLatex;
    if (!supportedMathBody(latex) || scientificMathSourceOnly(latex, options)) return rawNode(block);
    const label = trailing?.[1] ?? leading?.[2];
    const labelSource = trailing ? math[1].slice(sourceLatex.length)
      : leading ? math[1].slice(0, leading.index + leading[0].length) : null;
    return { type: 'mathBlock', attrs: { latex, display: true, delimiter,
      ...(projected && {mathWrappers: projected.wrappers}),
      ...(label && {label}), ...(labelSource && {labelSource}), ...(leading && {labelBefore:true}) } };
  }
  const subequations=subequationsParts(text);
  if(subequations)return {type:'mathBlock',attrs:{latex:text,display:true}};
  const environment = displayEnvironment(text);
  if (environment) {
    const close = environmentEnd(text, 0, environment);
    const body = close?.end === text.length ? text.slice(environment.length + 8, close.start) : null;
    return body !== null && supportedDisplayBody(environment, body) && !scientificMathSourceOnly(body, options)
      ? {type: 'mathBlock', attrs: {latex: text, display: true}} : rawNode(block);
  }
  const quote = text.match(/^\\begin\{quote\}([\s\S]*?)\\end\{quote\}$/);
  if (quote) {
    // A quote that nests a font-declaration environment keeps its bytes through
    // the source-backed container; a plain quote keeps the canonical form.
    if (/\\begin\{(?:small|footnotesize|scriptsize|large|sl|itshape|bfseries|ttfamily|em)\}/.test(quote[1])) {
      const backed=importTextEnvironment(block,importChildren,{includeQuote:true,documentClass:options.documentClass,declaration:options.declaration??null,environmentDefinitions:options.environmentDefinitions,colors:options.colors,acronym:options.acronym,glossary:options.glossary});
      if(backed)return backed;
    }
    const content = paragraphs(quote[1],undefined,options);
    if(!content&&/\\begin\{(?:itemize|enumerate)\}/.test(quote[1])){
      const children=importChildren(quote[1]);
      if(children.length&&children.every(n=>['paragraph','bulletList','orderedList'].includes(n.type)))
        return {type:'blockquote',content:children};
    }
    if (!content) {
      const backed=importTextEnvironment(block,importChildren,{...options,includeQuote:true});
      return backed?.content.some(child=>child.type==='raw')&&backed.content.some(child=>child.type!=='raw')
        ?backed:rawNode(block);
    }
    return { type: 'blockquote', content: content.length ? content : [{ type: 'paragraph' }] };
  }
  const inlineParagraph = isUnicodeLatex(options.engine)
    ? importInlineListParagraph(block, options, listConfiguration(options.environmentDefinitions))
    : null;
  if (inlineParagraph) return inlineParagraph;
  const customLists=isUnicodeLatex(options.engine)&&options.environmentDefinitions?CUSTOM_LIST_ENVIRONMENTS:null;
  const list = parseAnyListBlock(text,null,customLists,options.environmentDefinitions,1,options);
  if (list) return list;
  if (/^\\begin\{longtable\}/.test(text))
    return importLongtable(block,inlineContent,options.engine,options.environmentDefinitions,
      options.colors) ?? rawNode(block);
  if(isUnicodeLatex(options.engine)&&/^\s*\\begin\{(?:tabu|longtabu)\}/.test(block)){
    const tabu=importTabu(block,inlineContent,options.engine,options.environmentDefinitions,
      options.colors,floatTypes);
    return tabu??rawNode(block);
  }
  const tblr=importTblr(block,inlineContent,floatTypes);
  if(tblr)return tblr;
  const isUnicodeEngine=isUnicodeLatex(options.engine);
  const tabularx=importTabularx(block,inlineContent,options.engine,
    isUnicodeEngine?options.environmentDefinitions:undefined,options.colors,0,floatTypes);
  if(tabularx)return tabularx;
  if(options.engine!=='pdflatex'){
    const extended=importExtendedTabular(block,text=>inlineContent(text,false,{colors:options.colors,acronym:options.acronym,glossary:options.glossary}),options.colors,
      isUnicodeEngine?options.environmentDefinitions:undefined,isUnicodeEngine,floatTypes);
    if(extended)return extended;
  }
  // threeparttable keeps its caption, measured body and notes as one source
  // projection. An unrecognised structure, or a missing/redefined package,
  // keeps the whole container Raw instead of exposing only the inner tabular.
  if(isUnicodeLatex(options.engine)&&/\\begin\{threeparttable\}/.test(text)){
    const threeparttable=importThreeparttable(block,inlineContent,options.engine,
      options.environmentDefinitions,options.colors,floatTypes);
    return threeparttable??rawNode(block);
  }
  if(/^\\begin\{SCtable\*?\}/.test(text)&&!sidecap.loaded)return rawNode(block);
  // Table floatrow composition needs the same box grammar as the figure path;
  // leaving it Raw is safer than silently treating a row as one table.
  if(floatrow.loaded&&/^\\begin\{(?:table\*?)\}/.test(text)&&/\\begin\{(?:floatrow|subfloatrow)\}/.test(text))
    return rawNode(block);
  const tableFloat = parseTableFloat(text,{types:floatTypes,sideways:rotating,floatrow,withNote:true});
  if (tableFloat) {
    if (tableFloat.other) return rawNode(block);
    if (tableFloat.caption != null && !inlineContent(tableFloat.caption)) return rawNode(block);
    if (tableFloat.shortCaption != null && !inlineContent(tableFloat.shortCaption)) return rawNode(block);
    if (tableFloat.note && !inlineContent(tableFloat.note.text)) return rawNode(block);
    const inner = tableFloat.body;
    const start = inner.indexOf('\\begin{tabular}');
    const end = inner.lastIndexOf('\\end{tabular}');
    const tabular = start >= 0 && end > start ? parseTable(inner.slice(start, end + '\\end{tabular}'.length)) : null;
    if (tabular) {
      const styleStart=tableFloat.tableStyle?.from??start;
      const styleEnd=tableFloat.tableStyle?.to??(end+'\\end{tabular}'.length);
      const stretch = /\\renewcommand\s*\{\\arraystretch\}\s*\{([^{}]+)\}/.exec(inner) ??
        /\\setlength\s*\{\\arraystretch\}\s*\{([^{}]+)\}/.exec(inner);
      const arrayStretch = stretch ? Number.parseFloat(stretch[1]) : null;
      if (tabular.rows.some(row => row.cells.some(cell => !tableCellContent(cell,options)))) return rawNode(block);
      const booktabs = tabular.rows.some(row => row.rules.some(rule => /toprule|midrule|bottomrule/.test(rule))) ||
        tabular.trailing.some(rule => /toprule|midrule|bottomrule/.test(rule));
      const borderMode = importedBorderMode(tabular);
      return {
        type: 'table',
        attrs: {
          columns: tabular.columns, booktabs, borderMode,
          ...(tabular.partialRules && {atomicTabular:true}),
          ...(tabular.rows[0].omitVertical&&{verticalFirstRow:false}),
          trailingRules: tabular.trailing,
          columnLayout: JSON.stringify(tabular.columnLayout?.boundaries??[]),
          columnRules: tabular.columnLayout?.boundaries?.some(boundary=>boundary.rules>0||boundary.at) || false,
          // An authored `\arraystretch{1}` is the default the serializer omits;
          // folding it to null keeps canonical re-imports node-identical.
          arrayStretch: Number.isFinite(arrayStretch) && arrayStretch !== 1 ? arrayStretch : null,
          ...tableFloat.tableStyle?.attrs,
          fontSize: tableFloat.fontSize,
          caption: tableFloat.caption,
          captionEnabled: tableFloat.caption != null,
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
            ...(tableFloat.tabcolsep!=null&&{tabcolsep:tableFloat.tabcolsep}),
            open: tableFloat.open,
            body: tableFloat.body,
            close: tableFloat.close,
            prefix: inner.slice(0, styleStart),
            suffix: inner.slice(styleEnd),
            ...(tableFloat.note && {note:tableFloat.note}),
            tabularLength: styleEnd - styleStart,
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
              content: tableCellContent(cell,options),
            })),
          })),
      };
    }
  }
  const table = parseTable(text);
  if (table) {
    if (table.rows.some(row => row.cells.some(cell => !tableCellContent(cell,options)))) return rawNode(block);
    const booktabs = table.rows.some(row => row.rules.some(rule => /toprule|midrule|bottomrule/.test(rule))) ||
      table.trailing.some(rule => /toprule|midrule|bottomrule/.test(rule));
    const borderMode = importedBorderMode(table);
    return {
      type: 'table',
      attrs: { atomicTabular:true, columns: table.columns, booktabs, borderMode,
        ...(table.rows[0].omitVertical&&{verticalFirstRow:false}),
        trailingRules: table.trailing,
        columnLayout: JSON.stringify(table.columnLayout?.boundaries??[]),
        columnRules: table.columnLayout?.boundaries?.some(boundary=>boundary.rules>0||boundary.at) || false },
      content: table.rows.map(row => ({
        type: 'tableRow',
        attrs: { rules: row.rules ?? [] },
        content: row.cells.map((cell, index) => ({
          type: 'tableCell',
          attrs: importedTableCells(row, table.specs, table.columnLayout)[index],
          content: tableCellContent(cell,options),
        })),
      })),
    };
  }
  const indentation = paragraphIndentPrefix.exec(text);
  const inline = indentation ? text.slice(indentation[0].length) : text;
  const baselineSpace = /^\\vspace\{([1-9]\d{0,3})\\baselineskip\}$/.exec(inline);
  const blankLine = inline === '\\strut{}' || (baselineSpace && Number(baselineSpace[1]));
  const track = {};
  const content = blankLine ? [] : inlineContent(inline, options.groups, {...options, paragraphEnd:true, declaration:options.declaration??null, colors:options.colors, acronym:options.acronym, glossary:options.glossary, columnBreaks:options.columnBreaks, track});
  // A block whose only output is source whitespace has no typeset box. Keep
  // indented comment-only blocks Raw instead of creating an empty paragraph.
  if (content && (!content.length || isUnicodeLatex(options.engine) && content.every(node => node.type === 'text' && /^[\t\n\r ]*$/.test(node.text ?? '')))) {
    if (/%/.test(text)) return rawNode(block);
    // Declaration-only lines produce no output in TeX. Keep their bytes as an
    // invisible layout command instead of an empty paragraph. \noindent still
    // needs its editable paragraph: it is the paragraph switch, not a declaration.
    // Unmodelled textpos/background commands stay Raw and byte-exact.
    if (opaqueOverlayCommand(text.trim())) return rawNode(block);
    if (!blankLine && text.trim() && !/^\\(?:no)?indent(?![A-Za-z])/.test(text.trim())) return {type:'layoutCommand', attrs:{command:text.trim()}};
  }
  // Keep a paragraph directive outside the opaque inline call. Parsing it
  // as part of the left text run would silently lose the indentation.
  const isolated=!content && indentation && options.isolateCommands?.(inline,options);
  if (content || isolated) {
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
    return { type: 'paragraph', ...(Object.keys(attrs).length && { attrs }), content:content??isolated[0].content };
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

function headingModeUnchanged(preamble) {
  const modeCommands=/\\(?:leavevmode|subsubsection|@startsection|@afterheading|everypar)\b/;
  if(!modeCommands.test(preamble))return true;
  let checked=0;
  for(const token of staticCommands(preamble)){
    if(token.value!=='\\patchcmd')continue;
    const args=[];
    let end=token.end;
    while(args.length<5){
      const from=skipTrivia(preamble,end);
      const next=preamble[from]==='{'?groupEnd(preamble,from):-1;
      if(next<0)break;
      args.push(preamble.slice(from+1,next-1).trim());
      end=next;
    }
    const [target,search,replacement,success,failure]=args;
    if(target!=='\\@afterheading'||success!==''||failure!=='')continue;
    // These two literal patches change only page-break penalties at paragraph start.
    const penaltyOnly=/^\\clubpenalty\s*\\@M$/.test(search) && /^\\clubpenalties\s*2\s*\\@M\s*\\@M$/.test(replacement) ||
      /^\\clubpenalty\s*\\@clubpenalty$/.test(search) && /^\\clubpenalties\s*1\s*\\@clubpenalty$/.test(replacement);
    if(!penaltyOnly)continue;
    if(modeCommands.test(preamble.slice(checked,token.index)))return false;
    checked=end;
  }
  return !modeCommands.test(preamble.slice(checked));
}

export function structuralCommandAt(source,token,engine,documentClass,bodyTitle){
  if(token.kind!=='command')return null;
  const metadata=bodyTitle?.[token.value.slice(1)]?.command;
  if(metadata&&source.startsWith(metadata,token.index))
    return {layout:[metadata],end:token.index+metadata.length};
  if(token.value==='\\pagebreak'){
    const request=pageBreakAt(source.slice(token.index));
    return request?.forced?{structural:true,value:request.command,end:token.index+request.command.length}:null;
  }
  // The tokenizer stops at the command name; front-/mainmatter take a star.
  const star=source[token.end]==='*'?'*':'';
  const list=/^\\(tableofcontents|listoffigures|listoftables|listofalgorithms)$/.exec(token.value);
  const toc=Boolean(list);
  const title=toc?null:headingAt(source,token.index,headingBase,documentClass);
  const structural=/^\\(?:appendix|frontmatter\*?|mainmatter\*?|backmatter|newpage|clearpage|cleardoublepage|hrule)$/.test(token.value+star);
  const layout=/^\\(?:pagestyle|thispagestyle)\{[^{}]*\}|^\\(?:maketitle\b|mbox\{\})/.exec(source.slice(token.index));
  // Page-object state changes (pagecolor and background.sty's this-page
  // markers) are block-level like \thispagestyle, not ordinary text.
  const overlay=/^(?:\\pagecolor\{[^{}]*\}|\\nopagecolor(?![A-Za-z])|\\BgThispage(?![A-Za-z])|\\NoBgThispage(?![A-Za-z]))/.exec(source.slice(token.index));
  const lineControl=isUnicodeLatex(engine)?/^\\(?:linenumbers|nolinenumbers|runninglinenumbers|pagewiselinenumbers|leftlinenumbers|rightlinenumbers|switchlinenumbers|runningpagewiselinenumbers|realpagewiselinenumbers|linenumberdisplaymath|nolinenumberdisplaymath)(?![A-Za-z])\s*\*?(?:\s*\[[^\]]*\])?|^\\(?:resetlinenumber|firstlinenumber|modulolinenumbers)(?![A-Za-z])\s*\*?(?:\s*(?:\[[^\]]*\]|\{[^{}]*\}))?|^\\(?:reversemarginpar|normalmarginpar|marginnotevadjust)(?![A-Za-z])\s*(?:\{[^{}]*\})?/.exec(source.slice(token.index)):null;
  if(lineControl){
    const command=lineControl[0].trim();
    if(lineNumberCommandAt(command)||marginNoteCommandAt(command))
      return {toc:false,list:null,title:null,structural:false,layout:[command],
        end:token.index+lineControl[0].length};
  }
  if(!toc&&!title&&!structural&&!layout&&!overlay)return null;
  return {toc,list:list?.[1]??null,title,structural,layout:layout??overlay,value:token.value+star,
    end:title?.end??(layout?token.index+layout[0].length:overlay?token.index+overlay[0].length:token.end+star.length)};
}

function listingNode(raw){
  const source=raw.trim(), listing=codeListing(source);
  if(!listing)return null;
  const text=source.slice(listing.from,listing.to);
  return {type:'codeBlock',attrs:{language:listing.language,listingSource:source},
    content:text?[{type:'text',text}]:[]};
}

// In horizontal mode a float is queued without ending the line. Give the
// paragraph one continuous text stream while retaining each original anchor.
function importSegment(block,options,recordRange){
  if(!/\\begin\{(?:figure|table)\*?\}/.test(block))return segmentNodes(block,options,recordRange);
  const ranges=new Map();
  const nodes=segmentNodes(block,options,(node,from,to)=>ranges.set(node,{from,to}));
  const result=[];
  for(let i=0;i<nodes.length;i++){
    const first=nodes[i],range=ranges.get(first);
    if(first.type!=='paragraph'||!range){result.push(first);continue;}
    const floats=[];
    let last=i;
    for(let j=i+1;j<nodes.length;j++){
      const node=nodes[j],span=ranges.get(node);
      if(!span)break;
      if(node.type==='paragraph'&&floats.length){
        last=j;
        continue;
      }
      if(!['table','documentImage'].includes(node.type))break;
      const raw=block.slice(span.from,span.to).trimEnd();
      if(!/^\\begin\{(?:figure|table)\*?\}(?!\s*\[\s*H\s*\])/.test(raw))break;
      floats.push({node,index:j,from:span.from-range.from,to:span.from-range.from+raw.length});
    }
    if(last===i){result.push(first);continue;}
    const end=ranges.get(nodes[last]).to;
    while(floats.at(-1).index>last)floats.pop();
    let body='',cursor=range.from;
    for(const item of floats){
      const span=ranges.get(item.node);
      body+=block.slice(cursor,span.from);
      // \@esphack ignores following spaces if glue already preceded the float.
      cursor=/\s$/.test(body)?span.to:range.from+item.to;
      item.offset=body.length;
      item.skip=cursor-span.from;
    }
    body+=block.slice(cursor,end);
    const joined=importBlock(body,options);
    if(joined?.type!=='paragraph'){result.push(first);continue;}
    const paragraph={...first,content:joined.content};
    ranges.set(paragraph,{from:range.from,to:end,projection:{body,floats}});
    result.push(paragraph,...floats.map(item=>item.node));
    i=last;
  }
  if(recordRange)for(const node of result){
    const span=ranges.get(node);
    if(span)recordRange(node,span.from,span.to,span.projection);
  }
  return result;
}

function importBibtexStyle(block,options,recordRange) {
  const style=(!options.engine||isUnicodeLatex(options.engine))
    ?/^\s*(\\bibliographystyle[ \t]*\{([A-Za-z]+)\}[ \t]*(?:%[^\r\n]*)?)(?=[\r\n]|$)/.exec(block):null;
  if(style&&Object.hasOwn(BIBTEX_STYLES,style[2])&&
      !options.environmentDefinitions?.commands?.has('bibliographystyle')&&
      !options.macroCommands?.has('bibliographystyle')&&
      !options.environmentDefinitions?.packages?.some(({name})=>name==='biblatex'||name==='biblatex-chicago')){
    // The kernel writes the style to the aux file without adding a box.
    // Keep a following bibliography as its own source-backed block.
    const following=block.slice(style[0].length).trimStart();
    if(!following||/^\\bibliography[ \t]*\{[^{}\\\r\n]+\}[ \t]*(?:%[^\r\n]*)?\s*$/.test(following)){
      const node={type:'layoutCommand',attrs:{command:style[1]}};
      recordRange?.(node,style[0].length-style[1].length,style[0].length);
      if(!following)return [node];
      const bibliography=rawNode(following);
      recordRange?.(bibliography,block.length-following.length,block.length);
      return [node,bibliography];
    }
  }
}

function segmentNodes(block,options,recordRange) {
  if(block.includes('\\pagebreak')){
    for(const token of sourceStructure(block)){
      if(!token.topLevel||token.kind!=='command'||token.value!=='\\pagebreak')continue;
      const request=pageBreakAt(block.slice(token.index));
      if(request?.forced)continue;
      if(request?.command===block.trim())return [importBlock(block,options)];
      // Inside a paragraph TeX attaches an optional page break to the current line.
      const node=rawNode(block);
      recordRange?.(node,0,block.length);
      return [node];
    }
  }
  const inlineParagraph = isUnicodeLatex(options.engine)
    ? importInlineListParagraph(block, options, listConfiguration(options.environmentDefinitions))
    : null;
  if (inlineParagraph) {
    recordRange?.(inlineParagraph,0,block.length);
    return [inlineParagraph];
  }
  const nodes = [];
  let cursor = 0, displayEnd = null, listEnd = null;
  function append(node, mathEnd = null, from = cursor) {
    if (node?.type === 'paragraph' && listEnd !== null && !node.attrs?.explicitIndent) {
      // latex.ltx \@endparenv suppresses indentation until a blank line.
      const gap = block.slice(listEnd, trivia(block,listEnd));
      if (!Array.from(sourceStructure(gap)).some(token => token.kind === 'blank'))
        node = {...node,attrs:{...node.attrs,afterTrivlist:true}};
    }
    listEnd = null;
    if (node?.type === 'paragraph' && displayEnd !== null) {
      const start = trivia(block,displayEnd);
      const blank = Array.from(sourceStructure(block.slice(displayEnd,start))).some(token => token.kind === 'blank');
      if (!blank) node = {...node,attrs:{...node.attrs,afterDisplay:true}};
    }
    if (node) nodes.push(node);
    const source=node?.type==='raw'?node.attrs.source:node?.attrs?.environmentSource?.source;
    if (recordRange && source && block.startsWith(source,from)) recordRange(node,from,from+source.length);
    displayEnd = mathEnd;
  }
  function appendText(from,to,isolate=false) {
    const raw=block.slice(from,to);
    let node=importBlock(raw,options);
    if(node?.type==='raw' && (isolate || options.groups || options.isolateSegments))
      node=options.isolateCommands?.(raw,options)?.[0]??node;
    append(node,null,from);
    if(node?.type==='paragraph')recordRange?.(nodes.at(-1),from,to);
  }
  for (const token of sourceStructure(block)) {
    if (!token.topLevel || token.index<cursor) continue;
    if (token.kind==='opaque') {
      const prefix=block.slice(cursor,token.index);
      if (prefix.trim()) append(trivia(prefix)===prefix.length?rawNode(prefix):importBlock(prefix,options));
      const end=token.end+(block.slice(token.end).match(/^\s*/)?.[0].length??0);
      const start=prefix.trim()?token.index:cursor;
      append(rawNode(block.slice(start,end)),null,start);
      cursor=end;
      continue;
    }
    if(token.kind==='begin' && /^\\begin\{(?:verbatim|lstlisting|minted)\}$/.test(token.value)){
      const name=token.value.slice(7,-1);
      // A multiline option or label may itself contain a closing marker.
      const opening=name==='minted'?literalEnvironmentOpening(block,token.index,name):null;
      const close=literalEnvironmentClose(block,name,opening?.bodyStart??token.end);
      // After the stock article subsubsection, listings consumes this mode
      // switch without a separate line. Away from the heading it can add one.
      const definitions=options.environmentDefinitions;
      const prior=nodes.at(-1);
      if(name==='lstlisting'&&close&&!close.unbounded&&options.documentClass==='article'&&
         prior?.type==='heading'&&prior.attrs.command==='subsubsection'&&
         block.slice(cursor,token.index).trim()==='\\leavevmode'&&
         definitions&&!definitions.packages.some(pkg=>['titlesec','sectsty'].includes(pkg.name))&&
         headingModeUnchanged(definitions.preamble)&&
         environmentOwner(name,definitions).package==='listings'){
        const listing=literalCodeBlockNode(block.slice(token.index,close.end),options);
        if(listing.type==='codeBlock'){
          append({type:'layoutCommand',attrs:{command:'\\leavevmode'}},null,cursor);
          append(listing,null,token.index);
          recordRange?.(listing,token.index,close.end);
          cursor=close.end;
          continue;
        }
      }
      if(name==='minted' && close && !close.unbounded){
        const source=block.slice(token.index,close.end);
        const listing=options.environmentDefinitions&&isUnicodeLatex(options.engine)
          ? block3eLiteralDispatch(source,options) : listingNode(source);
        if(!listing)continue;
        appendText(cursor,token.index);
        append(listing,null,token.index);
        recordRange?.(listing,token.index,close.end);
        cursor=close.end;
        continue;
      }
    }
    // The scanner keeps nested environments and literal content opaque. Split
    // any top-level environment from the surrounding text, even without a
    // preceding blank line (TeX does not require one). Unknown environments
    // stay Raw, but the prefix/suffix still render as paragraphs.
    const environment=token.kind==='begin'?
      (/^\\begin\{([^{}\r\n]+)\}$/.exec(token.value)?.[1]??null):null;
    let closing=environment&&environmentEnd(block,token.index,environment);
    if(!closing&&(environment==='algorithm'||environment==='algorithm*'))
      closing=algorithmCloseSpan(block,token.index,environment);
    if(environment==='math'&&closing&&supportedMathBody(block.slice(token.end,closing.start)))continue;
    if(closing) {
      const prefix=block.slice(cursor,token.index);
      const start=prefix.trim()?token.index:cursor;
      if(prefix.trim()) {
        const before=trivia(prefix)===prefix.length?rawNode(prefix):importBlock(prefix,options);
        append(before);
        if(before?.type==='paragraph')recordRange?.(nodes.at(-1),cursor,token.index);
        const colors=bodyColorContext(prefix,options.colors);
        if(colors!==options.colors)options={...options,colors};
      }
      // Whitespace remains owned by the original environment source. Comments
      // between environments stay opaque rather than being discarded as text.
      const end=closing.end+(block.slice(closing.end).match(/^\s*/)?.[0].length??0);
      const imported=importBlock(block.slice(start,end),options);
      append(imported,imported?.type==='mathBlock'?closing.end:null,start);
      if(isUnicodeLatex(options.engine)&&imported?.type==='blockquote'&&/^(quote|quotation|verse)$/.test(environment))
        listEnd=closing.end;
      if(imported&&!imported.attrs?.environmentSource&&imported.type!=='raw')recordRange?.(imported,start,end);
      cursor=trivia(block,end);
      if(cursor>end)append(rawNode(block.slice(end,cursor)),displayEnd,end);
      continue;
    }
    if (token.kind==='inlineMath' && !supportedMathBody(token.latex)) {
      appendText(cursor,token.index);
      append(rawNode(block.slice(token.index,token.end)),null,token.index);
      cursor=token.end;
      continue;
    }
    if (token.kind==='displayMath') {
      appendText(cursor,token.index);
      const projected=isUnicodeLatex(options.engine)
        ?projectDefinitionMathEnvironments(token.latex,options.environmentDefinitions):null;
      const checked=projected?.latex??token.latex;
      if (scientificMathSourceOnly(checked, options)) {
        append(rawNode(block.slice(token.index,token.end)),null,token.index);
        cursor=token.end;
        continue;
      }
      const array=delarrayMathNode(block.slice(token.index,token.end),options);
      if(array){append(array);cursor=token.end;continue;}
      if (supportedMathBody(checked,options.environmentDefinitions))
        append({type:'mathBlock',attrs:{latex:checked,display:true,delimiter:token.delimiter,
          ...(projected&&{mathWrappers:projected.wrappers})}},token.end);
      else {
        const source=block.slice(token.index,token.end);
        const imported=isUnicodeLatex(options.engine)&&importNiceMatrix(source,inlineContent,
          options.environmentDefinitions,options.colors);
        append(imported||rawNode(source),imported?token.end:null,token.index);
      }
      cursor=token.end;
      continue;
    }
    if(token.kind==='command' && token.value==='\\bibliographystyle' && token.index>cursor){
      const prefix=block.slice(cursor,token.index);
      const separator=/(?:\r\n?|\n)[ \t]*$/.exec(prefix);
      if(separator){
        const paragraph=importBlock(prefix.slice(0,separator.index),options);
        if(paragraph?.type==='paragraph'){
          const tail=importBibtexStyle(block.slice(token.index),options,recordRange &&
            ((node,from,to)=>recordRange(node,token.index+from,token.index+to)));
          if(tail){
            append(paragraph);
            recordRange?.(nodes.at(-1),cursor,cursor+separator.index);
            return [...nodes,...tail];
          }
        }
      }
    }
    const printed=printEnd(block,token,options,cursor);
    if(printed){
      appendText(cursor,token.index,true);
      const source=block.slice(token.index,printed);
      const list=importGlossaryList(source,options);
      append(list??rawNode(source),null,token.index);
      if(list)recordRange?.(list,token.index,printed);
      cursor=printed;
      continue;
    }
    const declaration=counterDeclarationAt(block,token.index);
    if(declaration){appendText(cursor,token.index);append({type:'counterDirective',attrs:{latex:declaration.latex}});cursor=declaration.to;continue;}
    const command=structuralCommandAt(block,token,options.engine,options.documentClass,options.bodyTitle);
    if(!command)continue;
    const {toc,title,structural,layout,value,end}=command;
    appendText(cursor,token.index);
    if (toc) append(importBlock(token.value,options));
    else if(structural)append(importBlock(value,options));
    else if(layout)append({type:'layoutCommand',attrs:{command:layout[0]}});
    else append(heading(title.name,title.star,title.short,title.title,title.label,title.labelSource,title.trivia) ?? rawNode(block.slice(token.index,title.end)),null,token.index);
    // A trailing comment after a heading belongs to the source, not to
    // an extra page block (e.g. after the adjoining label was removed).
    cursor = title && skipTrivia(block,end)===block.length ? block.length : end;
    // The line ending after a structural command belongs to the separator the
    // canonical serializer re-creates; leaving it on the remainder would
    // double it (and drift one byte) on full regeneration.
    if(block[cursor]==='\r'&&block[cursor+1]==='\n')cursor+=2;
    else if(block[cursor]==='\n'||block[cursor]==='\r')cursor+=1;
  }
  appendText(cursor,block.length);
  return nodes;
}

export function importBlocks(block, options={}, recordRange) {
  if (isMagazineFragment(block)) return [rawNode(block)];
  if((options.environmentDepth??0)>32)return [rawNode(block)];
  if(/^\s*\\newgeometry\b/.test(block)&&isUnicodeLatex(options.engine)){
    const scope=literalGeometryScope(block,options.environmentDefinitions);
    if(scope?.following){
      const paragraph=importBlock(scope.following,options);
      if(paragraph?.type==='paragraph'){
        const region=rawNode(scope.source),start=block.indexOf(scope.source);
        const after=block.indexOf(scope.following,start+scope.source.length);
        recordRange?.(region,start,start+scope.source.length);
        recordRange?.(paragraph,after,after+scope.following.length);
        return [region,paragraph];
      }
    }
  }
  const bibliography=importBibtexStyle(block,options,recordRange);
  if(bibliography)return bibliography;
  if(/^\s*\\begin\{algorithm\*?\}/.test(block)){
    const algorithm=importAlgorithmBlock(block,options);
    if(algorithm)return [algorithm];
    const start=block.length-block.trimStart().length;
    const name=/^\\begin\{(algorithm\*?)\}/.exec(block.slice(start))?.[1];
    const close=name?algorithmCloseSpan(block,start,name):null;
    if(close){
      const tail=/^\s*/.exec(block.slice(close.end))?.[0].length??0;
      const firstSource=block.slice(0,close.end+tail);
      const first=importAlgorithmBlock(firstSource,options);
      if(first){
        const rest=block.slice(close.end+tail);
        const nodes=rest.trim()?importBlocks(rest,options):[];
        return [first,...nodes];
      }
    }
  }
  const leadingControl = /^\s*(\\[A-Za-z]+\*?(?:\[[^\]]*\])?(?:\{[^{}]*\})?)(?:[ \t]*(?:\r\n|\r|\n)[ \t]*|[ \t]+)([\s\S]+)$/.exec(block);
  if (leadingControl &&
      (lineNumberCommandAt(leadingControl[1]) || marginNoteCommandAt(leadingControl[1]))) {
    return [{type: 'layoutCommand', attrs: {command: leadingControl[1]}},
      ...importBlocks(leadingControl[2], options)];
  }
  if(isUnicodeLatex(options.engine)&&/^\s*\\begin\{(?:tabu|longtabu)\}/.test(block)){
    const tabu=importBlock(block,options);
    if(tabu?.type==='table')return [tabu];
  }
  if (Array.from(sourceStructure(block)).some(token => token.kind === 'invalid')) return [rawNode(block)];
  if(xtabDeclaration.test(block.trimStart())&&xtabSourceAt(block)){
    const rendered=isUnicodeLatex(options.engine)&&importXtabular(block,text=>inlineContent(text,false,{colors:options.colors,acronym:options.acronym,glossary:options.glossary}),
      options.environmentDefinitions,options.colors);
    return [rendered||rawNode(block)];
  }
  if(/^\s*\\noindent\s*\\begin\{desctabular\}/.test(block)){
    const rendered=isUnicodeLatex(options.engine)&&importDesctabular(block,text=>inlineContent(text,false,{colors:options.colors,acronym:options.acronym,glossary:options.glossary}),
      options.environmentDefinitions,options.colors);
    return [rendered||rawNode(block)];
  }
  const importChildren=(source,declaration,colors)=>importBlocks(source,{groups:true,
    isolateCommands:options.isolateCommands,macroCommands:options.macroCommands,documentClass:options.documentClass,environmentDepth:(options.environmentDepth??0)+1,declaration,colors,
    engine:options.engine,environmentDefinitions:options.environmentDefinitions,
    ...(options.acronym&&{acronym:options.acronym}),...(options.glossary&&{glossary:options.glossary})});
  const biblatexScope=importBiblatexScope(block,options,importChildren);
  if(biblatexScope)return [biblatexScope];
  const amsrefsDiv=importAmsrefsDiv(block,options,importChildren);
  if(amsrefsDiv)return [amsrefsDiv];
  const theIndex=importTheIndex(block,options);
  if(theIndex)return [theIndex];
  const list=acronymListPrefix(block,options);
  if(list){
    const rest=block.slice(list.end).trimStart();
    if(!rest)return [list.node];
    const paragraph=importBlock(rest,options);
    if(paragraph?.type==='paragraph'){
      recordRange?.(list.node,list.start,list.end);
      recordRange?.(paragraph,block.length-rest.length,block.length);
      return [list.node,paragraph];
    }
    return [rawNode(block)];
  }
  const acronymList=isAcroPrintSource(block,options);
  if(acronymList)return [acronymList];
  const glossaryList=importGlossaryList(block,options);
  if(glossaryList)return [glossaryList];
  if(isUnicodeLatex(options.engine)&&sourceOnlyReferenceEnvironment(block))return [rawNode(block)];
  if((isUnicodeLatex(options.engine)||!options.engine)&&sourceOnlyAcronym(block))return [rawNode(block)];
  if((isUnicodeLatex(options.engine)||!options.engine)&&sourceOnlyGlossary(block))return [rawNode(block)];
  if(options.engine!=='pdflatex'&&/^\s*\\noindent(?![A-Za-z])/.test(block)){
    const floatTypes=isUnicodeLatex(options.engine)?declaredFloatTypes(options.environmentDefinitions):null;
    const table=importExtendedTabular(block,text=>inlineContent(text,false,{colors:options.colors,acronym:options.acronym,glossary:options.glossary}),options.colors,
      isUnicodeLatex(options.engine)?options.environmentDefinitions:undefined,isUnicodeLatex(options.engine),floatTypes);
    if(table)return [table];
  }
  if(isUnicodeLatex(options.engine)&&/^\s*\\begin\{tcbraster\}/.test(block)){
    return [importTcolorboxRaster(block,importChildren,options)??rawNode(block)];
  }
  if(isUnicodeLatex(options.engine)){
    const examList=parseExamListBlock(block.trim(),null,options.environmentDefinitions,1) ??
      parseExamChoiceBlock(block.trim(),null,options.environmentDefinitions,1);
    if(examList)return [examList];
  }
  const textEnvironment=importTextEnvironment(block,importChildren,options);
  if(textEnvironment)return [textEnvironment];
  if(isUnicodeLatex(options.engine)&&rawBlock3DEnvironment(block))return [rawNode(block)];
  const theorem=importTheorem(block,options);
  if(theorem)return [theorem];
  const styled=tableStyleParts(block);
  if(styled&&Object.keys(styled.attrs).length){
    const node=importBlock(styled.body);
    if(node?.type==='table')return [{...node,attrs:{...node.attrs,...styled.attrs}}];
  }
  const literalSource=block.trim();
  const literalName=/^\\begin\{(lstlisting|verbatim\*?|alltt|lcode|computercode|lstcode|lstoutput)\}/.exec(literalSource)?.[1]??null;
  if (literalName === 'alltt') {
    const node=importAllttBlock(block,options);
    return [node??rawNode(block)];
  }
  if (literalName && BLOCK_3E_DIRECT_WRAPPER_ENVIRONMENTS.has(literalName)) {
    if (!literalCodeBlockAllowed(literalName, options)) return [rawNode(block)];
    const node = literalCodeBlockNode(block, options);
    return [node.type === 'codeBlock' ? node : rawNode(block)];
  }
  if (literalName && literalCodeBlockAllowed(literalName, options) &&
      (literalName === 'lstlisting' || literalName === 'verbatim' || literalName === 'verbatim*')) {
    const node = literalCodeBlockNode(block, options);
    if (node.type === 'codeBlock') return [node];
  }
  if (!literalName && (!options.environmentDefinitions || !isUnicodeLatex(options.engine))) {
    const listing=listingNode(block);
    if(listing)return [listing];
  }
  let offset=0;
  const parts=splitParagraphs(block);
  if(parts.length>1 && options.isolateCommands)options={...options,isolateSegments:true};
  return parts.flatMap(part=>{
    const start=offset;
    offset+=part.length+'\\par'.length;
    return importSegment(part,options,typeof recordRange==='function'
      ?(node,from,to,projection)=>recordRange(node,start+from,start+to,projection):null);
  });
}
