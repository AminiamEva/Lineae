import {footnoteDisplayText} from '../../latex/inline.mjs';
import {layoutFootnoteMath} from './footnote-math.js';
import {compiledLayoutKey,installCompiledLayout} from './compiled-layout.js';
import {layoutScale,lineBoxAscent} from '../typesetting/layout-geometry.js';
import {articleAppendicesBoxes} from '../../latex/opaque-layout.mjs';
import {kernelPictureUnit} from '../../latex/picture.mjs';
import {updateKernelPictures} from './picture-view.mjs';
import {cellBoxRules,dashColumnPaint,dashColumnRules,dashContinuationPaint,dashRuleLayers,decimalRules,delimiterRules,diagonalWidthRules,measureDiagonalCells,tableRuleLayers,fitTabularx,fitLongtable,fitTabu,fitDescriptionTable,tabuRowRules,multirowRules,spanPanelRules} from './tabularx-extension.js';
import {niceMatrixLayers} from './nicematrix-extension.js';
import {mixedParagraphRules} from './table-columns.mjs';
import {plainTabularCss} from './plain-tabular-rules.js';
import {tabbingRules} from './tabbing-extension.js';
import {installMathFieldStyle,setFormulaProfile} from './math-field-style.js';
import {localEnvironmentRules,fullwidthBoundary,updateSavedBoxes} from './environment-layout.mjs';
import {sourceStructure,standardOpaquePresentation} from '../../latex/source-structure.mjs';
import {counterProfile, isChapteredClass} from '../../latex/counter-profile.mjs';
import {appendLiteralMath,listingMeasure,hasInlineMath,inkMetrics,installParagraphLayout,layoutListingLineBoxes,layoutLiteralLineBoxes,literalBoxProfile,literalLineBoxFor,xeWrapInterruptionLines} from '../typesetting/paragraph-layout.js';
import {texDimension,xeDisplayParameters,xeMathOptions} from '../typesetting/paragraph-parameters.mjs';
import {displayEnvironment} from '../../latex/math-environments.mjs';
import {isUnicodeLatex,packageDeclarations} from '../../latex/packages.mjs';
import {getTypesettingProfile} from '../typesetting/engine-profile.mjs';
import {documentLayoutBlocks} from '../project/fold-layout.mjs';
import {t} from '../ui/i18n.mjs';
import {appendPageRegionGuides} from '../ui/page-region-guides.mjs';
import { kernelFloatParameters, floatPageStyleFromSource, planFloatColumn, planPagination, planPageProperties, planTableRows, namedFontSizes, namedTableFontMetrics, listGeometryFor, resolveListLayout, listItemLabelBox, listItemFirstIndent, listLabelText, setspaceBaseline } from '../../latex/typeset-layout.mjs';
import { footnotePackageConfiguration, assignFootnoteMarks, footnoteAreaLayout, splitFootnoteArea } from '../../latex/footnotes.mjs';
import { lineNumberPackageConfiguration, marginNotePackageConfiguration, cloneLineState, applyLineNumberEvent, applyMarginNoteEvent, lineNumberCommandAt, marginNoteCommandAt, assignLineNumbers, planMarginNotes, marginNoteSide, marginNoteText, publishLineLabels, readTexLength } from '../../latex/line-notes.mjs';
import { columnBreakAt, multicolumnLengthPx, planMulticolumn, readMulticolumnConfiguration } from '../../latex/multicols.mjs';
import { ancestorListOrdinals, orderedListSettings, enumitemHierarchy, enumitemModel, listVariantLabel, listVariantMarker, parseEnumitemDeclarations, parseEnumitemOptions, parseListLengthDeclarations, pifontLabelCode } from '../../latex/list-numbering.mjs';
import { readPageSetup } from '../../latex/geometry.mjs';
import { setSerializationClass } from './latex-codec.js';
import { pageBreakAt, setHeadingBase, setNamedFontSizes } from '../../latex/blocks.mjs';
import { readPageFurniture, pageFurnitureText, furnitureSlots, furnitureTextKey, titlepsPageMarks, explicitMarks, scrHeadingMarks, LEFTMARK_FIELD, RIGHTMARK_FIELD } from '../../latex/page-furniture.mjs';
import { amsFrontmatter, amsPageMarks, literalTitleValue, nativeTitleSource } from '../../latex/document-metadata.mjs';
import { displayPageNumber, documentNumbers } from '../../latex/document-numbering.mjs';
import { readOverlayProfile,textblockMetrics,overlayEvent,resolvePageOverlays } from '../../latex/page-overlays.mjs';
import { changedTextblocks } from './changed-textblocks.mjs';
import { partitionPlan,replanSegment } from './pagination-segments.mjs';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const lineBreakKey = new PluginKey('lineaePaginationLineBreaks');
const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity:'grapheme' }) : null;

// Project the physical page plan into screen coordinates. Print and layout
// measurements still use the full geometry.
const displayLength = (full, compact) =>
  Math.abs(full - compact) < .01 ? `${full.toFixed(3)}px` :
    `calc(${full.toFixed(3)}px + var(--compact-page-space, 0) * ${(compact-full).toFixed(3)}px)`;

function lineBreakDecorations(doc, entries) {
  return DecorationSet.create(doc, entries.map(({ position, height, compactHeight, to, shift }) => shift
    ? Decoration.inline(position,to,{class:'pagination-line-shift',style:'position:relative;left:'+shift.x+'px;top:'+displayLength(shift.y,shift.compact)})
    : Decoration.widget(position, () => {
    const gap = document.createElement('span');
    gap.className = 'pagination-line-break';
    gap.contentEditable = 'false';
    gap.setAttribute('aria-hidden', 'true');
    gap.style.height = displayLength(height, compactHeight);
    return gap;
  }, { side:-1, key:`lineae-page-${position}-${height.toFixed(2)}-${compactHeight.toFixed(2)}`, ignoreSelection:true })));
}

function installLineBreaks(editor) {
  editor.registerPlugin(new Plugin({
    key: lineBreakKey,
    state: {
      init: () => DecorationSet.empty,
      apply(transaction, decorations) {
        const entries = transaction.getMeta(lineBreakKey);
        return entries ? lineBreakDecorations(transaction.doc, entries) : decorations.map(transaction.mapping, transaction.doc);
      },
    },
    props: { decorations: state => compiledLayoutKey.getState(state)?null:lineBreakKey.getState(state) },
  }));
}

function nextLinePosition(editor, position) {
  let point;
  try { point = editor.view.domAtPos(position); }
  catch { return position; }
  if (point.node.nodeType !== Node.TEXT_NODE) return position;
  const text = point.node.data;
  // TeX consumes the entire space run before a visual break. A zero-size
  // character rect inside it can already sit on the following baseline.
  const glue=point.node.parentElement;
  if(point.offset>0 && glue?.classList.contains('tex-word-glue') &&
     glue.nextElementSibling?.classList.contains('tex-paragraph-break') && /^\s+$/.test(text))
    return editor.view.posAtDOM(point.node,text.length);
  if (graphemeSegmenter) {
    for (const segment of graphemeSegmenter.segment(text)) {
      const end = segment.index + segment.segment.length;
      if (point.offset > segment.index && point.offset < end) {
        return editor.view.posAtDOM(point.node, end);
      }
    }
    return position;
  }
  const before = text.charCodeAt(point.offset - 1);
  const after = text.charCodeAt(point.offset);
  return before >= 0xD800 && before <= 0xDBFF && after >= 0xDC00 && after <= 0xDFFF
    ? editor.view.posAtDOM(point.node, point.offset + 1) : position;
}

function unscaledRect(element, pageRect, zoom) {
  const rect = element.getBoundingClientRect();
  return {
    top: (rect.top - pageRect.top) / zoom,
    height: rect.height / zoom,
  };
}

function blockNodeAtElement(editor, element) {
  if (!editor || !element) return null;
  let pos;
  try { pos = editor.view.posAtDOM(element, 0); } catch { return null; }
  let fallback = null;
  for (const candidate of [pos, pos - 1, pos + 1]) {
    if (!Number.isInteger(candidate) || candidate < 0 ||
        candidate >= editor.state.doc.content.size) continue;
    const node = editor.state.doc.nodeAt(candidate);
    if (!node) continue;
    let dom = null;
    try { dom = editor.view.nodeDOM(candidate); } catch {}
    if (dom === element) return {node, position: candidate, contentPosition: pos};
    if (!fallback && dom?.nodeType === 1 &&
        (dom.contains(element) || element.contains(dom)))
      fallback = {node, position: candidate, contentPosition: pos};
  }
  return fallback;
}

function elementChildSelector(element, root) {
  const parts = [];
  for (let node = element; node && node !== root; node = node.parentElement) {
    const parent = node.parentElement;
    if (!parent) return null;
    const tag = node.tagName ? node.tagName.toLowerCase() : '*';
    parts.unshift(tag + ':nth-child(' + (Array.prototype.indexOf.call(parent.children, node) + 1) + ')');
  }
  return parts.length ? '.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > ' + parts.join(' > ') : null;
}

// TeX's page builder breaks at \postdisplaypenalty, which precedes
// \belowdisplayskip, so the last display's depth hangs below the text block
// instead of counting against \vsize. Text lines are covered by the planner's
// fixed tolerance; displays (braces, subscripts) descend by the glyph depth.
function glyphDepth(element, zoom, engine) {
  if(engine==='xelatex'){
    const content=element.querySelector('math-field')?.shadowRoot;
    const upper=content?.querySelector('.ML__strut');
    const lower=content?.querySelector('.ML__strut--bottom');
    if(upper&&lower){
      const baseline=upper.getBoundingClientRect().bottom;
      return Math.max(0,(lower.getBoundingClientRect().bottom-baseline)/zoom);
    }
  }
  return textGlyphDepth(getComputedStyle(element));
}

function textGlyphDepth(style) {
  const context = document.createElement('canvas').getContext('2d');
  context.font = '1000px ' + style.fontFamily;
  const metrics = context.measureText('gjpqy');
  const units = metrics.fontBoundingBoxDescent ?? metrics.actualBoundingBoxDescent ?? 0;
  return units * parseFloat(style.fontSize) / 1000;
}

function finalLineRight(element) {
  const range=document.createRange();
  range.selectNodeContents(element);
  const lastBreak=Array.from(element.querySelectorAll('.tex-paragraph-break, br:not(.ProseMirror-trailingBreak)')).at(-1);
  if(lastBreak)range.setStartAfter(lastBreak);
  const boxes=Array.from(range.getClientRects()).filter(rect=>rect.width>0&&rect.height>0);
  const last=boxes.at(-1);
  if(!last)return null;
  const mid=(last.top+last.bottom)/2;
  return Math.max(...boxes.filter(rect=>rect.top<mid&&rect.bottom>mid).map(rect=>rect.right));
}

function headingLabelWidth(element,context){
  const label=getComputedStyle(element,'::before');
  if(!label.content.startsWith('"'))return 0;
  context.font=label.fontStyle+' '+label.fontWeight+' '+label.fontSize+' '+label.fontFamily;
  return context.measureText(label.content.slice(1,-1)).width;
}

function paragraphLines(editor, element, block, pageRect, zoom, measureAscent = true) {
  const lineHeight = parseFloat(getComputedStyle(element).lineHeight) || 0;
  if (!element.textContent || block.height < lineHeight * 1.5) return null;
  let from, to;
  try {
    from = editor.view.posAtDOM(element, 0);
    to = editor.view.posAtDOM(element, element.childNodes.length);
  } catch {
    return null;
  }
  if (!Number.isInteger(from) || !Number.isInteger(to) || to <= from) return null;
  const topAt = position => {
    // ProseMirror's coordsAtPos clamps positions that are scrolled out of the
    // viewport to the visible edge, which made line detection depend on the
    // scroll position and produced different plans for the same document.
    // Measure a one-character range instead: layout rectangles are available
    // for every position regardless of scrolling.
    try {
      const { node, offset } = editor.view.domAtPos(position);
      const range = document.createRange();
      if (node.nodeType === Node.TEXT_NODE) {
        const length = node.data.length;
        if (!length) {
          const parent = node.parentElement;
          return parent ? (parent.getBoundingClientRect().top - pageRect.top) / zoom : Number.NaN;
        }
        const start = Math.max(0, Math.min(offset, length - 1));
        range.setStart(node, start);
        range.setEnd(node, Math.min(length, start + 1));
      } else if (offset < node.childNodes.length) {
        range.setStart(node, offset);
        range.setEnd(node, offset + 1);
      } else if (node.childNodes.length) {
        range.selectNodeContents(node);
      } else {
        return (node.getBoundingClientRect().top - pageRect.top) / zoom;
      }
      const rects = range.getClientRects();
      const rect = rects.length ? rects[0] : range.getBoundingClientRect();
      if (!rect || (!rect.width && !rect.height)) {
        const fallback = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        return fallback ? (fallback.getBoundingClientRect().top - pageRect.top) / zoom : Number.NaN;
      }
      return (rect.top - pageRect.top) / zoom;
    } catch { return Number.NaN; }
  };
  // Character rectangles report glyph ink boxes, so glyphs on the same line can
  // differ by a couple of pixels.  Require a real advance before treating a
  // position as a new visual line.
  const advance = Math.max(1, lineHeight * .4);
  const bottom = block.top + block.height;
  const firstTop = topAt(from);
  if (!Number.isFinite(firstTop) || firstTop > bottom + 1) return null;
  const lastPosition = Math.max(from, to - 1);
  const starts = [{ position:from, top:firstTop }];
  let cursor = from;
  while (cursor < lastPosition) {
    const currentTop = starts.at(-1).top;
    let high = Math.min(lastPosition, cursor + 16);
    while (high < lastPosition && topAt(high) <= currentTop + advance) {
      high = Math.min(lastPosition, cursor + (high - cursor) * 2);
    }
    if (topAt(high) <= currentTop + advance) break;
    let low = cursor + 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (topAt(middle) > currentTop + advance) high = middle;
      else low = middle + 1;
    }
    const position = nextLinePosition(editor, low);
    const top = topAt(position);
    if (!Number.isFinite(top) || top <= currentTop + advance || top > bottom + 1) break;
    starts.push({ position, top });
    cursor = position;
  }
  if (starts.length < 2) return null;
  const ascent = measureAscent ? lineBoxAscent(element) : null;
  return starts.map((line, index) => ({
    ...line,
    ascent,
    height: Math.max(1, (starts[index + 1]?.top ?? bottom) - line.top),
  }));
}

const LIST_NODE_ENVIRONMENTS = {
  orderedList: 'enumerate', bulletList: 'itemize', descriptionList: 'description',
};
const LIST_DEFAULT_STYLES = ['decimal', 'lower-alpha-parens', 'lower-roman', 'upper-alpha'];
const LIST_DEFAULT_BULLETS = ['•', '–', '∗', '·'];

function nodeListDepth(doc, position) {
  const resolved = doc.resolve(position);
  let depth = 0;
  for (let level = 1; level <= resolved.depth; level++) {
    if (LIST_NODE_ENVIRONMENTS[resolved.node(level).type.name]) depth++;
  }
  return depth + 1;
}

function listDomSelector(root, top, target) {
  if (!target || target === top) return root;
  const parts = [];
  let current = target;
  while (current && current !== top) {
    const parent = current.parentElement;
    if (!parent) break;
    parts.unshift(':nth-child(' + (Array.from(parent.children).indexOf(current) + 1) + ')');
    current = parent;
  }
  return root + parts.map(part => ' > ' + part).join('');
}

// The editor schema keeps the complex declaration as source but does not carry
// every imported attribute. Recover the local enumitem keys from that source so
// label boxes and glue follow the declaration rather than the class default.
function listOptionsFromSource(source) {
  const text = String(source ?? '');
  const begin = /^\\begin\{[^{}]+\}/.exec(text);
  if (!begin) return [];
  let cursor = begin[0].length, options = [];
  if (text[cursor] === '[') {
    let depth = 0;
    for (let index = cursor; index < text.length; index++) {
      if (text[index] === '[') depth++;
      else if (text[index] === ']' && --depth === 0) {
        options = parseEnumitemOptions(text.slice(cursor + 1, index))?.options ?? [];
        cursor = index + 1;
        break;
      }
    }
    if (depth !== 0) return [];
  }
  const declarations = parseListLengthDeclarations(text.slice(cursor));
  return [...options, ...declarations.options];
}

const enumitemDeclarationCache = new Map();
function enumitemDeclarationsFor(preamble) {
  const source = String(preamble ?? '');
  if (!enumitemDeclarationCache.has(source)) {
    if (enumitemDeclarationCache.size > 8) enumitemDeclarationCache.clear();
    enumitemDeclarationCache.set(source, parseEnumitemDeclarations(source));
  }
  return enumitemDeclarationCache.get(source);
}

function widestOrdinal(template) {
  const text = String(template ?? '').trim();
  if (/^\d+$/.test(text)) return Number(text);
  if (/^[A-Za-z]+$/.test(text)) {
    const upper = text.toUpperCase();
    if (/^[IVXLCDM]+$/.test(upper)) {
      const values = {I:1,V:5,X:10,L:50,C:100,D:500,M:1000};
      return [...upper].reduce((sum, character, index) =>
        sum + values[character] * (values[character] < values[upper[index + 1]] ? -1 : 1), 0);
    }
    return [...upper].reduce((sum, character) => sum * 26 + character.charCodeAt(0) - 64, 0);
  }
  return 1;
}

// TeX adds \partopsep only when \begin sees vertical mode (blank line or a
// completed block before it). The parsed document no longer carries that byte,
// so read the corresponding source occurrence in order and keep a per-name
// queue. Lists that cannot be matched fall back to the DOM position.
function listSourceModes(body) {
  const queues = new Map();
  for (const match of String(body ?? '').matchAll(/\\(?:begin)\{([A-Za-z@][A-Za-z0-9@*._-]*)\}/g)) {
    const name = match[1];
    const before = String(body).slice(0, match.index);
    const uncommented = before.replace(/%[^\r\n]*/g, '');
    const blank = /^\s*$/.test(before) ||
      /(?:\r\n|\r|\n)[ \t]*(?:\r\n|\r|\n)[ \t]*$/.test(uncommented);
    const tail=uncommented.slice(uncommented.lastIndexOf('\\pagebreak')).trimEnd();
    const request=pageBreakAt(tail);
    const completed=request?.command===tail?request.forced:
      /\\(?:par|newpage|clearpage|cleardoublepage|begin\{[^{}]+\}|end\{[^{}]+\}|\]|\$\$|(?:section|subsection|subsubsection|chapter|part|paragraph)\*?(?:\[[^\]]*\])?\{[^{}]*\})\s*$/.test(uncommented);
    const queue = queues.get(name) ?? {values: [], index: 0};
    queue.values.push(blank || completed);
    queues.set(name, queue);
  }
  return queues;
}

// Reconstruct TeX's \list label box for every rendered list. Item bodies are
// measured from the same DOM the breaker uses; explicit and description labels
// use their rendered width, automatic markers the counter text from step 3.
function buildListPaginationLayouts({editor, children, blockSelectors, page, base, zoom, body, preamble}) {
  const layouts = new Map();
  const rules = [];
  if (!base) return {layouts, rules};
  const entries = [];
  editor.state.doc.descendants((node, position) => {
    if (!LIST_NODE_ENVIRONMENTS[node.type.name]) return;
    let dom = null;
    try { dom = editor.view.nodeDOM(position); } catch {}
    if (!dom?.matches?.('ol,ul,dl')) return;
    entries.push({node, position, dom, depth: nodeListDepth(editor.state.doc, position)});
  });
  const sourceModes = listSourceModes(body);
  const measurer = document.createElement('span');
  measurer.setAttribute('aria-hidden', 'true');
  measurer.dataset.lineaeLabelMeasure = '';
  measurer.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;white-space:pre;pointer-events:none;';
  page.append(measurer);
  const measure = (text, style) => {
    if (style) measurer.style.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    measurer.textContent = text;
    return measurer.getBoundingClientRect().width / zoom;
  };
  const px = value => Number.isFinite(value) ? value.toFixed(4) + 'px' : '0px';
  try {
    for (const entry of entries) {
      const {node, dom, depth} = entry;
      const environment = LIST_NODE_ENVIRONMENTS[node.type.name];
      const top = children.find(element => element === dom || element.contains(dom));
      const blockIndex = top ? children.indexOf(top) : -1;
      if (blockIndex < 0) continue;
      const selector = listDomSelector('.document-page .ProseMirror > ' + blockSelectors[blockIndex], top, dom);
      const sourceName = node.attrs?.latexEnvironment || environment;
      const variant = node.attrs?.listVariant ?? null;
      const ancestors = ancestorListOrdinals(editor.state.doc, entry.position, node.type.name);
      const hierarchy = enumitemHierarchy(enumitemDeclarationsFor(preamble), sourceName, depth);
      const model = node.attrs?.enumitem ??
        enumitemModel([...hierarchy, ...listOptionsFromSource(node.attrs?.customListSource?.source)]);
      const sourceQueue = sourceModes.get(sourceName);
      const vertical = sourceQueue && sourceQueue.index < sourceQueue.values.length
        ? sourceQueue.values[sourceQueue.index++]
        : dom.parentElement === editor.view.dom;
      const items = [];
      const labels = [];
      const settings = environment === 'enumerate' && !variant
        ? orderedListSettings(node,depth,enumitemDeclarationsFor(preamble)) : null;
      let ordinal = settings?.ordinal ?? node.attrs?.start ?? 1;
      // Fragment.forEach passes (node, offset, index); the DOM child index is
      // the third argument, not the byte offset.
      node.content?.forEach((item, _offset, index) => {
        const itemDom = dom.children[index];
        const explicit = environment === 'description' ? item.attrs?.term : item.attrs?.itemLabel;
        const itemStyle = itemDom && getComputedStyle(itemDom);
        if (explicit != null) {
          const widget = itemDom?.querySelector?.('.tex-item-label,.tex-description-term');
          const width = widget ? widget.getBoundingClientRect().width / zoom
            : measure(String(explicit).replace(/\\[A-Za-z]+|[{}]/g, ''), itemStyle);
          labels.push({width, style: itemStyle});
        } else if (variant?.kind === 'pifont') {
          // The symbol lives in a PS Type1 face the browser does not embed.
          // Keep the label box from the font/code pair instead of measuring a
          // TeX command string; the Symbol faces advance one em per glyph.
          const size = itemStyle ? Number.parseFloat(itemStyle.fontSize) : 0;
          labels.push({width: Number.isFinite(size) && size > 0 ? size : 10, style: itemStyle});
          if (environment === 'enumerate') ordinal++;
        } else if (environment === 'itemize') {
          const marker = listVariantMarker(variant, depth) ??
            node.attrs?.marker ?? LIST_DEFAULT_BULLETS[Math.min(depth, 4) - 1];
          labels.push({width: measure(marker, itemStyle), style: itemStyle});
        } else {
          const explicitLabel = node.attrs?.labelStyle ?? model?.label?.style ?? null;
          const style = node.attrs?.labelStyle ?? model?.label?.style ?? LIST_DEFAULT_STYLES[Math.min(depth, 4) - 1];
          const template = (settings ?? model)?.label?.template ?? null;
          const variantText = variant?.labelTemplate || !explicitLabel
            ? listVariantLabel({variant, depth, ordinal, ancestors}) : null;
          const text = variantText ?? listLabelText({style, template, ordinal});
          labels.push({width: text ? measure(text, itemStyle) : 0, style: itemStyle});
          ordinal++;
        }
      });
      let widest = Math.max(0, ...labels.map(label => label.width));
      const widestTemplate = model?.widest?.template?.trim();
      if (widestTemplate && widestTemplate !== '!' && widestTemplate !== '*') {
        const template = model?.label?.template ?? widestTemplate;
        const text = listLabelText({style: model?.label?.style ?? node.attrs?.labelStyle,
          template, ordinal: widestOrdinal(widestTemplate)});
        if (text) widest = measure(text, labels[0]?.style);
      }
      const level = base.depths?.[Math.min(depth, base.depths.length) - 1];
      const emPx = labels[0]?.style ? parseFloat(labels[0].style.fontSize) : (level?.labelsep ?? 4.9813 * 96 / 72.27) * 2;
      const layout = resolveListLayout(base, {
        environment, depth, model, emPx, widestPx: widest, labelPx: widest,
        verticalMode: vertical, variant,
      });
      if (!layout) continue;
      const baseFirst = environment === 'description' ? 0 : layout.itemindent;
      for (let index = 0; index < labels.length; index++) {
        const box = listItemLabelBox(layout, labels[index].width);
        items.push({
          width: labels[index].width,
          first: listItemFirstIndent(layout, labels[index].width),
          shift: box.shift,
          overflows: box.overflows,
        });
      }
      const partopsep = vertical ? layout.partopsep : 0;
      // The editor can retain deeper lists than LaTeX's six-level kernel.
      // Keep those levels editable without changing supported TeX margins.
      const inset = depth > base.depths.length
        ? 'clamp(0px,100% - 10em,var(--list-leftmargin))' : px(layout.leftmargin);
      const listRule = selector + '{' +
        '--list-leftmargin:' + px(layout.leftmargin) + ';' +
        '--list-labelwidth:' + px(layout.labelwidth) + ';' +
        '--list-labelsep:' + px(layout.labelsep) + ';' +
        '--list-itemindent:' + px(layout.itemindent) + ';' +
        '--list-rightmargin:' + px(layout.rightmargin) + ';' +
        '--list-listparindent:' + px(layout.listparindent) + ';' +
        '--list-topsep:' + px(layout.topsep) + ';' +
        '--list-partopsep:' + px(partopsep) + ';' +
        '--list-itemsep:' + px(layout.itemsep) + ';' +
        '--list-parsep:' + px(layout.parsep) + ';' +
        '--list-first-indent:' + px(baseFirst) + ';' +
        'padding-inline-start:' + inset + ';' +
        'padding-inline-end:' + px(layout.rightmargin) + '}';
      rules.push(listRule);
      items.forEach((item, index) => {
        const itemSelector = selector + ' > :nth-child(' + (index + 1) + ')';
        const declarations = [];
        if (environment === 'description' || Math.abs(item.first - baseFirst) > .005)
          declarations.push('--list-first-indent:' + px(item.first));
        if (Math.abs(item.shift) > .005) declarations.push('--list-label-shift:' + px(item.shift));
        if (declarations.length) rules.push(itemSelector + '{' + declarations.join(';') + '}');
      });
      layouts.set(dom, {layout, items, environment, depth, node, vertical});
    }
  } finally {
    measurer.remove();
  }
  return {layouts, rules};
}

// Every list item paragraph contributes its real line boxes. Item boundaries
// remain in the plan so \@beginparpenalty, \@itempenalty and \@endparpenalty
// can tie the same lines TeX would. Display children carry their own depth.
function measureListLines(editor, element, pageRect, zoom) {
  const lines = [];
  for (const item of element.querySelectorAll(':scope > li, :scope > dd')) {
    const itemLines = [];
    const nested = [];
    for (const child of item.children) {
      if (child.matches('ul,ol,dl')) {
        const children = measureListLines(editor, child, pageRect, zoom);
        if (children) nested.push(...children);
        continue;
      }
      if (child.matches('.math-display')) {
        const rect = unscaledRect(child, pageRect, zoom);
        let position = rect.top;
        try { position = editor.view.posAtDOM(child, 0); } catch {}
        itemLines.push({position, top: rect.top, height: Math.max(1, rect.height),
          listDisplay: true, keepWithPrevious: true, hang: glyphDepth(child, zoom, 'xelatex')});
        continue;
      }
      if (child.tagName === 'P') {
        if (!child.textContent && !child.querySelector('math-field,img,br')) continue;
        const rect = unscaledRect(child, pageRect, zoom);
        let measured = null;
        try { measured = paragraphLines(editor, child, {top: rect.top, height: rect.height}, pageRect, zoom); }
        catch {}
        if (measured?.length) {
          measured.forEach((line, index) => {
            itemLines.push({...line,
              height: index === measured.length - 1 ? Math.max(1, rect.top + rect.height - line.top) : line.height,
              keepWithNext: index === 0 && measured.length > 1,
              keepWithPrevious: index === 1 && measured.length > 1});
          });
        } else {
          let position = rect.top;
          try { position = editor.view.posAtDOM(child, 0); } catch {}
          itemLines.push({position, top: rect.top, height: Math.max(1, rect.height),
            ascent: lineBoxAscent(child)});
        }
        continue;
      }
      // Tables, raw/source-backed children and other blocks still occupy a
      // line box; keep them atomic instead of dropping them from the plan.
      if (!child.getClientRects().length) continue;
      const rect = unscaledRect(child, pageRect, zoom);
      let position = rect.top;
      try { position = editor.view.posAtDOM(child, 0); } catch {}
      itemLines.push({position, top: rect.top, height: Math.max(1, rect.height)});
    }
    itemLines.sort((a, b) => a.top - b.top);
    for (const [index, line] of itemLines.entries()) {
      lines.push({...line, listLine: true,
        itemStart: index === 0, itemEnd: index === itemLines.length - 1});
    }
    lines.push(...nested);
  }
  lines.sort((a, b) => a.top - b.top);
  return lines.length ? lines : null;
}

// multicols paragraphs are measured in the narrow column measure.  The helper
// returns the real line boxes plus the commands that force a column break, so
// the output routine never has to guess from a DOM rectangle.
function multicolumnBreakSource(element) {
  if (!element?.matches?.('[data-raw]')) return null;
  let source = element.dataset.rawSource ?? element.textContent;
  try { source = JSON.parse(source); } catch {}
  return columnBreakAt(String(source).trim());
}

function measureMulticolumnContent(editor, element, pageRect, zoom) {
  const preface = element.firstElementChild?.matches(
    '[data-latex-environment="multicol-preface"]') ? element.firstElementChild : null;
  const prefaceRect = preface ? unscaledRect(preface, pageRect, zoom) : null;
  const lines = [];
  let pendingBreak = false;
  const children = [...element.children];
  const startIndex = preface ? 1 : 0;
  const pushLine = (line, childIndex, blockLevel = false, inkOffset = 0) => {
    // Preserve the measured space between blocks, including collapsed list
    // and display margins. TeX discards this glue at the head of a column.
    const prev=lines.at(-1);
    let gap=prev && prev.childIndex!==childIndex
      ? Math.max(0,line.top-prev.top-prev.height) : 0;
    if(gap && line.listLine && !element.hasAttribute('data-multicol-starred')){
      // A balanced split can consume the shrink of the standard first-level
      // list's topsep + partopsep (size10/11/12.clo). Leave custom skips alone.
      const pt=96/72.27;
      const size=Math.round(parseFloat(getComputedStyle(element).fontSize)/pt);
      const skip=({10:[10,5],11:[12,6],12:[13,8]})[size];
      const margin=parseFloat(getComputedStyle(children[childIndex]).marginTop);
      if(skip && Math.abs(margin-skip[0]*pt)<.1)gap=Math.max(0,gap-skip[1]*pt);
    }
    const child=children[childIndex];
    const caption=child.matches('.table-caption-widget');
    const owner=caption?child.nextElementSibling:child;
    const fullWidth=blockLevel&&Boolean(owner?.matches('[data-float-environment$="*"],[data-float-starred="true"],.tableWrapper:has(table[data-float-environment$="*"])'));
    lines.push({...line, gap, fullWidth,keepWithNext:caption||line.keepWithNext,breakBefore: pendingBreak, childIndex,
      blockLevel, inkOffset, position: line.position ?? null});
    pendingBreak = false;
  };
  for (let index = startIndex; index < children.length; index++) {
    const child = children[index];
    const columnBreak=multicolumnBreakSource(child);
    if (columnBreak) { pendingBreak ||= columnBreak.priority===4; continue; }
    if (!child.getClientRects().length) continue;
    if (child.matches('.math-display')) {
      const rect = unscaledRect(child, pageRect, zoom);
      let position = rect.top;
      try { position = editor.view.posAtDOM(child, 0); } catch {}
      pushLine({position, top: rect.top, height: Math.max(1, rect.height)}, index, true);
      continue;
    }
    if (child.tagName === 'P') {
      const rect = unscaledRect(child, pageRect, zoom);
      if(!child.textContent && child.querySelector('br.ProseMirror-trailingBreak:only-child')){
        // An empty paragraph has no inline span to carry a line shift.
        pushLine({position:editor.view.posAtDOM(child,0),top:rect.top,height:rect.height},index,true);
        continue;
      }
      const breakPositions=[...child.querySelectorAll('[data-column-break="4"]')].flatMap(marker=>{
        try{return [editor.view.posAtDOM(marker,0)];}catch{return [];}
      });
      let measured = null;
      try { measured = paragraphLines(editor, child,
        {top: rect.top, height: rect.height}, pageRect, zoom); } catch {}
      if (measured?.length) {
        const inkOffset = Math.max(0, measured[0].top - rect.top);
        for (const [lineIndex, line] of measured.entries()) {
          pushLine({...line,
            height: lineIndex === measured.length - 1
              ? Math.max(1, rect.top + rect.height - line.top) : line.height}, index,
            false, inkOffset);
          const next=measured[lineIndex+1]?.position??Infinity;
          if(breakPositions.some(position=>position>=line.position&&position<next))pendingBreak=true;
        }
      } else {
        let position = rect.top;
        try { position = editor.view.posAtDOM(child, 0); } catch {}
        pushLine({position, top: rect.top, height: Math.max(1, rect.height)}, index);
        if(breakPositions.length)pendingBreak=true;
      }
      continue;
    }
    if (child.matches('ul,ol,dl')) {
      const measured = measureListLines(editor, child, pageRect, zoom);
      if (measured?.length) {
        for (const line of measured) pushLine(line, index);
      } else {
        const rect = unscaledRect(child, pageRect, zoom);
        let position = rect.top;
        try { position = editor.view.posAtDOM(child, 0); } catch {}
        pushLine({position, top: rect.top, height: Math.max(1, rect.height)}, index, true);
      }
      continue;
    }
    const rect = unscaledRect(child, pageRect, zoom);
    let position = rect.top;
    try { position = editor.view.posAtDOM(child, 0); } catch {}
    pushLine({position, top: rect.top, height: Math.max(1, rect.height)}, index, true);
  }
  return {
    lines,
    prefaceHeight: prefaceRect?.height ?? 0,
    hasPreface: Boolean(preface),
  };
}

// wrapfig/floatflt narrow a fixed number of the following text lines. Publish
// each paragraph line's remaining width so pagination, hit-testing and the
// inline layout all read the same TeX band instead of guessing from CSS floats.
function publishWrapLineWidths(children, blockItems, virtual, editable, zoom, engine, movableWrap) {
  const textWidth=editable.getBoundingClientRect().width/zoom;
  for(const line of virtual) if((line.text||line.lineIndex!==undefined)&&line.availableWidth===undefined)line.availableWidth=textWidth;
  for(const [index,element] of children.entries()) {
    if(!element.matches('.document-image[data-wrap="true"]'))continue;
    const anchor=element===movableWrap?.figure?children.indexOf(movableWrap.anchor):index+1;
    if(anchor<0)continue;
    const lines=Number(element.dataset.wrapLines??element.dataset.wrapLineCount??0);
    if(!(lines>0))continue;
    const style=getComputedStyle(element);
    const em=parseFloat(style.fontSize)||16,ex=em*.430556;
    const widthValue=element.dataset.wrapWidth??'';
    let width=/^\s*0*(?:\.0*)?\s*(?:pt|bp|cm|mm|in|px)\s*$/.test(widthValue)
      ?element.getBoundingClientRect().width/zoom
      :texDimension(widthValue,em);
    if(!width||width<=0)width=element.getBoundingClientRect().width/zoom;
    const overhang=parseFloat(style.getPropertyValue('--image-wrap-overhang'))||0;
    const side=element.dataset.wrapResolvedSide==='left'?'left':'right';
    const columnsep=parseFloat(side==='left'?style.marginInlineEnd:style.marginInlineStart)||0;
    const reduction=Math.max(0,width+columnsep-overhang);
    let remaining=lines;
    const wrapfig=isUnicodeLatex(engine)&&/^wrap(?:figure|table|float)$/.test(element.dataset.wrapKind??'');
    for(let childIndex=anchor;childIndex<children.length&&remaining>0;childIndex++) {
      const interrupted=wrapfig?xeWrapInterruptionLines(children[childIndex]):0;
      if(interrupted){
        remaining-=interrupted;
        continue;
      }
      for(const itemIndex of blockItems[childIndex]??[]) {
        if(remaining<=0)break;
        const line=virtual[itemIndex];
        if(!line||line.lineIndex===undefined)continue;
        line.availableWidth=Math.max(0,(line.availableWidth??textWidth)-reduction);
        line.wrapSide=side;
        line.wrapBand=true;
        remaining--;
      }
    }
  }
}

function tableBoxAscent(position,height,rowBaseline,fontSize){
  if(position==='t')return .7*rowBaseline;
  if(position==='b')return height-.3*rowBaseline;
  return height/2+fontSize/4;
}

function captionedTableBox(caption,wrapper,table,zoom){
  if(caption.dataset.captionStyle!=='single'||table.hasAttribute('data-booktabs')||
      table.hasAttribute('data-horizontal-rule-mode')||Number(table.dataset.tableScale??1)!==1)return null;
  const first=table.rows[0]?.cells[0]?.firstElementChild;
  if(!first)return null;
  const rowBaseline=parseFloat(getComputedStyle(first).lineHeight);
  const rows=[...table.rows];
  if(!rowBaseline||!rows.every(row=>[...row.cells].every(cell=>cell.rowSpan===1&&
      cell.firstElementChild?.matches('p')&&!cell.querySelector('math-field,br,sup,sub')&&
      Math.abs(cell.firstElementChild.getBoundingClientRect().height/zoom-rowBaseline)<.4)))return null;
  const style=getComputedStyle(caption),ink=inkMetrics('Table 1: '+caption.textContent,style);
  if(!ink)return null;
  const capBaseline=parseFloat(style.lineHeight),skip=parseFloat(style.marginBottom)||0;
  const tableHeight=rows.length*rowBaseline,rowAscent=.7*rowBaseline;
  const position=table.lineaeStandardTable?.position?.trim();
  const ascent=tableBoxAscent(position,tableHeight,rowBaseline,parseFloat(getComputedStyle(first).fontSize));
  const baselineGlue=capBaseline-ink.d-ascent;
  const tableTop=skip+ink.a+ink.d+(baselineGlue<0?96/72.27:baselineGlue);
  const cellBaseline=(first.getBoundingClientRect().top-wrapper.getBoundingClientRect().top)/zoom+lineBoxAscent(first);
  return {height:tableTop+tableHeight,caption:skip+ink.a-lineBoxAscent(caption),table:tableTop+rowAscent-cellBaseline};
}

export function installTypesetPagination(page, paper, meta, editor, engineProfile, reportCjkPrecision) {
  const editable = paper.querySelector('.ProseMirror');
  const paragraphLayout=installParagraphLayout(editor,engineProfile);
  let paragraphPreamble='';
  let listBaseGeometry=null;
  const sheets = document.createElement('div');
  sheets.className = 'document-sheets';
  page.prepend(sheets);

  const paginationStyle = document.createElement('style');
  paginationStyle.dataset.lineaePagination = '';
  const environmentStyle = document.createElement('style');
  const headingStyle = document.createElement('style');
  document.head.append(paginationStyle,environmentStyle,headingStyle);
  let appliedRules='';
  function setPaginationRules(rules){
    if(rules===appliedRules)return;
    paginationStyle.textContent=rules;
    appliedRules=rules;
  }

  let frame = 0;
  let profile = engineProfile.documentStyle();
  let displayFrame = null;
  let shipoutPaper = null;
  let furniture = readPageFurniture();
  let overlayProfile = readOverlayProfile('');
  let layoutBody = '';
  let amsStaticMarks = null;
  let myHeadMarks = null;
  let pictureUnit = null;
  let maketitle = false;
  let lineBreaks = [];
  let lineBreaksDoc = null;
  let lastLayoutDoc = null;
  let singleSheet = null;
  let layoutPass = 0;
  let settled = false;
  installLineBreaks(editor);
  const compiledLayout=installCompiledLayout({page,sheets,editor,repaginate});

  function setLineBreaks(entries) {
    const same = lineBreaksDoc === editor.state.doc && entries.length === lineBreaks.length && entries.every((entry, index) =>
      entry.position === lineBreaks[index].position && (entry.shift
        ? entry.to===lineBreaks[index].to&&JSON.stringify(entry.shift)===JSON.stringify(lineBreaks[index].shift)
        : Math.abs(entry.height - lineBreaks[index].height) < .01 &&
          Math.abs(entry.compactHeight - lineBreaks[index].compactHeight) < .01));
    if (same) return;
    lineBreaks = entries;
    lineBreaksDoc = editor.state.doc;
    editor.view.dispatch(editor.state.tr.setMeta(lineBreakKey, entries));
  }
  let translations = [];
  let sheetCount = 0;
  let chapterPages = new Set(),blankPages = new Set(),titlePagePages = new Set(),bookPages = new Set();
  let memoirShowTrims = false;
  let mode = 'pages';
  let continuedTables = true;
  let compactPageSpace = false;
  let compactFont='',lineDepth=0;
  let headerClones = [];
  let pageContexts=[];
  let pageProperties=new Map();
  let floatPageSet=new Set(),floatPageStyles={};
  const mountedSheets=new Set();
  let sheetFrame=0,furnitureStyle='';
  const printMedia=window.matchMedia('print');
  let work = null;
  let blockMeasurements=new WeakMap(),natural=null,
    incremental=null,dirty=[],layoutEvidence=null,fallbackReason=null;
  let committedProse=false;
  let docRevision=0,layoutEpoch=0,working=null;
  const viewport=page.closest('.tex-preview,main')??document.scrollingElement;
  let editedPage=null,editedViewport=null,pendingPages=null,quietTimer=0,lastScroll=0,projection=null;
  const viewportElement=()=>page.closest('.tex-preview,main')??viewport;
  const longReport=()=>engineProfile.engine==='xelatex'&&mode==='pages'&&sheetCount>5&&
    !document.body.classList.contains('native-tex-hybrid')&&!page.hasAttribute('data-project-folding');

  function paperIndex(top){
    const first=sheets.firstElementChild?.getBoundingClientRect();
    const pitch=first&&sheets.children[1]?.getBoundingClientRect().top-first.top;
    return pitch>0?Math.max(0,Math.min(sheetCount-1,Math.floor((top-first.top)/pitch))):0;
  }

  const plainParagraph=node=>['paragraph','heading'].includes(node.type.name)&&node.childCount>0&&
    node.content.content.every(child=>child.isText&&!child.marks.length);
  const mixedParagraph=node=>node.type.name==='paragraph'&&node.childCount>0&&
    node.content.content.every(child=>child.isText||child.type.name==='math');
  function editedParagraph(doc,previous){
    if(doc===previous||doc.childCount!==previous.childCount||!doc.sameMarkup(previous))return null;
    let edit=null,valid=true;
    doc.forEach((node,position,index)=>{
      const old=previous.child(index);
      if(node===old)return;
      if(edit||!mixedParagraph(node)||!mixedParagraph(old)||!node.sameMarkup(old)||
          !node.textContent.trim()||!old.textContent.trim()){
        valid=false;
        return;
      }
      const math=node.content.content.filter(child=>!child.isText);
      const oldMath=old.content.content.filter(child=>!child.isText);
      if(math.length!==oldMath.length||math.some((child,index)=>child!==oldMath[index]))valid=false;
      edit={position,old};
    });
    return valid?edit:null;
  }
  editor.on('transaction',({transaction})=>{
    if(typingPosition!==null){
      const {$from,$to}=editor.state.selection;
      if($from.depth!==1||!$from.sameParent($to)||$from.before()!==typingPosition||
          $from.parent.type.name!=='paragraph'||transaction.docChanged&&
          !transaction.steps.every(step=>step.from>typingPosition&&
            step.to<typingPosition+transaction.before.nodeAt(typingPosition)?.nodeSize))finishTyping();
    }
    if(transaction.selectionSet)scheduleSheetWindow();
    if(!transaction.docChanged)return;
    if(shipoutPaper){
      shipoutPaper=null;
      applyFrame();
      repaginate();
    }
    docRevision++;
    const interrupted=projection?.waiting;
    const unpublished=pendingPages?.position;
    if(longReport()&&transaction.steps.every(step=>Number.isInteger(step.from)&&step.from>0&&step.to<transaction.before.content.size)){
      if(editedPage===null){
        const bounds=viewportElement().getBoundingClientRect();
        editedViewport={visibleFrom:paperIndex(bounds.top),visibleTo:paperIndex(bounds.bottom-.01)};
      }
      const point=transaction.mapping.map(transaction.steps[0].from,-1);
      const index=paperIndex(editor.view.coordsAtPos(point).top);
      editedPage=editedPage===null?index:Math.min(editedPage,index);
    }else{
      editedPage=null;
      editedViewport=null;
      pendingPages=null;
      scheduleSheetWindow();
    }
    if(interrupted){
      if(editedPage===null)pendingPages={from:0,through:-1,position:0};
      else if(pendingPages?.through!==undefined){
        pendingPages.through=Math.min(pendingPages.through,editedPage);
        pendingPages.position=transaction.mapping.map(unpublished,-1);
      }
      scheduleSheetWindow();
      schedule();
    }
    if(!incremental)return;
    const {before,doc}=transaction;
    const changes=changedTextblocks(transaction);
    const [position,node]=changes.entries().next().value??[];
    // Changed textblocks use positions in the updated document. A replacement
    // can put its first textblock beyond the end of the previous document.
    const original=position!==undefined&&position<before.content.size?before.nodeAt(position):null;
    const adjacentTitle=node?.type.name==='paragraph'&&profile?.titleStyles&&
      [doc.resolve(position).nodeBefore,doc.nodeAt(position+node.nodeSize)].some(neighbor=>
        neighbor?.type.name==='heading'&&['display','block','hang'].includes(profile.titleStyles.styles[neighbor.attrs.command]?.shape));
    const prior=dirty.find(entry=>entry.node===original);
    const measurement=prior?.measurement??(original&&blockMeasurements.get(original));
    const sameMath=()=>{
      const beforeMath=original.content.content.filter(child=>!child.isText);
      const afterMath=node.content.content.filter(child=>!child.isText);
      return beforeMath.length===afterMath.length&&beforeMath.every((child,index)=>child===afterMath[index]);
    };
    if(changes.size!==1||!original||adjacentTitle||node?.type.name==='heading'&&profile?.titleStyles||
        !(measurement?.mixed?mixedParagraph(node)&&sameMath():plainParagraph(node))||!node.sameMarkup(original)||!doc.sameMarkup(before)||
        before.childCount!==doc.childCount||doc.resolve(position).depth!==0||
        !transaction.steps.every(step=>
          Number.isInteger(step.from)&&step.from>position&&step.to<position+original.nodeSize)){
      incremental=null;
      dirty=[];
      return;
    }
    dirty=dirty.filter(entry=>entry!==prior).map(entry=>({...entry,position:transaction.mapping.map(entry.position,-1)}));
    dirty.push({position,node,measurement});
  });

  function probe(detail){
    if(work&&detail)page.dispatchEvent(new CustomEvent('lineae-pagination-probe',{detail:{...detail,work}}));
    work=null;
  }

  const furnitureSnapshot=()=>[...sheets.children].map(sheet=>[sheet.dataset.parity,sheet.dataset.plainPage,[...sheet.children]
    .filter(element=>element.matches('.document-page-header,.document-page-footer,.document-page-number'))
    .map(element=>[element.className,element.textContent])]);

  function labelPageGap(gap) {
    const name = compactPageSpace ? t('显示页间空白','Show page margins') : t('隐藏页间空白','Hide page margins');
    gap.setAttribute('aria-label',name);
    gap.title = compactPageSpace ? t('双击显示页间空白','Double-click to show page margins') :
      t('双击隐藏页间空白','Double-click to hide page margins');
  }

  function setCompactPageSpace(value) {
    if(compactPageSpace===value)return;
    compactPageSpace=value;
    page.toggleAttribute('data-compact-page-space',value);
    incremental=null;
    dirty=[];
    for(const button of sheets.querySelectorAll('.document-page-gap'))labelPageGap(button);
    scheduleSheetWindow();
  }

  function togglePageSpace(event) {
    const gap = event.target.closest('.document-page-gap');
    if (!gap || mode !== 'pages' || event.type === 'click' && event.detail !== 0) return;
    const viewport = page.closest('.tex-preview,main') ?? document.scrollingElement;
    const top = gap.getBoundingClientRect().top;
    setCompactPageSpace(!compactPageSpace);
    page.dispatchEvent(new CustomEvent('lineae-page-space-change',{bubbles:true,detail:compactPageSpace}));
    viewport.scrollTop += gap.getBoundingClientRect().top - top;
  }

  sheets.addEventListener('click',togglePageSpace);
  sheets.addEventListener('dblclick',togglePageSpace);
  sheets.addEventListener('mousedown',event=>{
    if (event.target.closest('.document-page-gap')) event.preventDefault();
  });

  function clearHeaderClones() {
    for (const clone of headerClones) clone.remove();
    headerClones = [];
  }

  function tableMeta(wrapper, pageRect, zoom, sections) {
    const table = wrapper.querySelector('table');
    if (!table?.rows.length) return null;
    const wrapperRect = wrapper.getBoundingClientRect();
    const tableRect = table.getBoundingClientRect();
    const rowRect = row => row.getBoundingClientRect();
    const dashColumns=Boolean(table.lineaeLongtable?.dashlines);
    const xtab=table.lineaeLongtable?.xtab;
    const width=xtab?.minipage?editor.view.dom.getBoundingClientRect().width/zoom:0;
    const footnoteStyle=xtab?.minipage?getComputedStyle(table):null;
    const footnotePx=name=>parseFloat(footnoteStyle.getPropertyValue('--tex-table-footnotesize-'+name));
    const breakRules=new Map((table.lineaeLongtable?.rules??[])
      .filter(rule=>/^(?:hline|hdashline)$/.test(rule.name)&&!rule.sectionEnd).map(rule=>[rule.boundary,rule]));
    return {
      longtable:table.hasAttribute("data-longtable"),
      xtab:xtab&&{...xtab,baseline:parseFloat(getComputedStyle(table).lineHeight),width,
        ...(footnoteStyle&&{noteBaseline:footnotePx('line-height')})},
      ruleRows:table.hasAttribute('data-tex-rule-rows'),
      dashColumns,
      tabcolsep:getComputedStyle(table).getPropertyValue('--tabcolsep'),
      captionWidth:table.style.getPropertyValue('--tex-longtable-caption-width'),
      ...(table.lineaeLongtable?.xtab&&{columnWidths:[...table.querySelectorAll(':scope > colgroup > col')].map(col=>
        col.getBoundingClientRect().width/zoom)}),
      sections,
      dataStart:sections ? Math.max(...Object.values(sections).map(s=>s.end)) : 0,
      rows: [...table.rows].filter(row=>getComputedStyle(row).display!=='none').map(row => {
        const rect = rowRect(row);
        return {
          top: (rect.top - tableRect.top) / zoom,
          height: rect.height / zoom,
          sourceIndex:row.rowIndex,
          noBreak:row.hasAttribute('data-longtable-keep-next'),
          breakRule:breakRules.get(row.rowIndex),
          ...(xtab?.minipage&&{notes:[...row.querySelectorAll('.footnote-node[data-footnote]')].map(element=>
            ({element,text:footnoteDisplayText(element.dataset.footnote)}))}),
        };
      }),
      headerHeight: table.hasAttribute('data-longtable') ? 0 : rowRect(table.rows[0]).height / zoom,
      header: [...table.rows[0].cells].map(cell => ({
        text: cell.textContent,
        width: cell.getBoundingClientRect().width / zoom,
        align: getComputedStyle(cell).textAlign,
        weight: getComputedStyle(cell).fontWeight,
      })),
      left: (tableRect.left - pageRect.left) / zoom,
      width: tableRect.width / zoom,
      tableTop: (tableRect.top - wrapperRect.top) / zoom,
    };
  }

  function renderTableHeaders(plans, blocks, children, compactOffset) {
    clearHeaderClones();
    for (const [index, plan] of plans) {
      const block = blocks[index];
      const source=block.table.dashColumns?children[index].querySelector(':scope > table[data-longtable]'):null;
      const sectionRows=[];
      const drawing=plan.lastFootDrawing;
      const detachedStart=drawing?drawing.top-(block.table.sections.head?.height??0)-block.table.sections.lastfoot.height:Infinity;
      for(const rule of plan.ruleCopies??[]){
        const layer=document.createElement('div');
        layer.className='table-continuation-header longtable-section';
        layer.setAttribute('aria-hidden','true');
        layer.style.left=block.table.left+'px';
        layer.style.top=displayLength(rule.top,rule.top-compactOffset(rule.top));
        layer.style.width=block.table.width+'px';
        layer.style.height=rule.thickness+'px';
        if(rule.patternDash)layer.style.background=dashContinuationPaint(rule,block.table.width,
          parseFloat(getComputedStyle(source??page).fontSize));
        else layer.style.backgroundColor=rule.color??'currentColor';
        page.append(layer);
        headerClones.push(layer);
      }
      for(const copy of plan.copies??[]){
        const section=block.table.sections[copy.section];
        const layer=document.createElement('div');
        layer.className='table-continuation-header longtable-section';
        layer.dataset.section=copy.section;
        layer.setAttribute('aria-hidden','true');
        layer.style.left = block.table.left + 'px';
        layer.style.top = displayLength(copy.top,copy.top-compactOffset(copy.top));
        layer.style.width = block.table.width + 'px';
        const profileOwner=page.querySelector('.ProseMirror[data-paragraph-profile]');
        if(profileOwner)layer.dataset.paragraphProfile=profileOwner.dataset.paragraphProfile;
        const table=document.createElement('table'),body=document.createElement('tbody');
        table.toggleAttribute('data-tex-rule-rows',block.table.ruleRows);
        table.toggleAttribute('data-xtabular',Boolean(block.table.xtab));
        if(block.table.xtab){
          const columns=document.createElement('colgroup');
          for(const width of block.table.columnWidths){
            const column=document.createElement('col');
            column.style.width=width+'px';
            columns.append(column);
          }
          table.append(columns);
        }
        table.style.setProperty('--tabcolsep',block.table.tabcolsep);
        table.style.setProperty('--tex-longtable-caption-width',block.table.captionWidth);
        layer.style.setProperty('--section-baseline-adjust',section.baselineAdjust+'px');
        for(const [index,row] of section.rows.entries()){
          const clone=row.cloneNode(true);
          if(block.table.xtab&&row.hasAttribute('data-longtable-caption')){
            const style=getComputedStyle(row);
            for(const property of ['--xtab-caption-height','--xtab-caption-shift'])
              clone.style.setProperty(property,style.getPropertyValue(property));
          }
          for(const field of clone.querySelectorAll('math-field')){
            field.setAttribute('read-only','');
            field.addEventListener('mount',()=>installMathFieldStyle(field,{matchLineHeight:true,profileOwner}),{once:true});
          }
          if(block.table.ruleRows){
            const style=getComputedStyle(row);
            for(const side of ['top','bottom'])for(const suffix of ['','-paint']){
              const name='--tex-table-rule-'+side+suffix;
              clone.style.setProperty(name,style.getPropertyValue(name));
            }
          }
          if(source&&copy.top<detachedStart-.01)sectionRows.push({row:clone,sourceIndex:row.rowIndex});
          Array.from(clone.cells).forEach((cell,i)=>{
            cell.style.width=section.widths[index][i]+'px';
            if(source||block.table.xtab||cell.style.getPropertyValue('--tex-panel-fill')){
              const style=getComputedStyle(row.cells[i]);
              cell.style.boxSizing='border-box';
              cell.style.paddingInlineStart=style.paddingInlineStart;
              cell.style.paddingInlineEnd=style.paddingInlineEnd;
            }
          });
          body.append(clone);
        }
        table.append(body);layer.append(table);page.append(layer);headerClones.push(layer);
      }
      if(source){
        const zoom=layoutScale(page),origin=page.getBoundingClientRect();
        const sourceRows=block.table.rows.map(({sourceIndex,height})=>({row:source.rows[sourceIndex],sourceIndex,height}));
        const rows=[...sourceRows,...sectionRows].map(({row,sourceIndex,height})=>{
          const rect=row.getBoundingClientRect();
          const bottom=rect.bottom/zoom;
          return {sourceIndex,top:height===undefined?rect.top/zoom:bottom-height,bottom};
        }).sort((a,b)=>a.top-b.top);
        const paint=dashColumnPaint(source,zoom,source.lineaeLongtable,rows,origin.left/zoom+block.table.left,rows[0].top);
        if(paint){
          const layer=document.createElement('div');
          layer.className='longtable-dash-paint';
          layer.setAttribute('aria-hidden','true');
          layer.style.left=block.table.left+'px';
          layer.style.top=rows[0].top-origin.top/zoom+'px';
          layer.style.width=block.table.width+'px';
          layer.style.height=rows.at(-1).bottom-rows[0].top+'px';
          layer.style.background=paint;
          page.append(layer);
          headerClones.push(layer);
        }
        if(drawing){
          let height=0;
          const segments=drawing.rows.map(row=>{
            const top=height;
            height+=row.height;
            return {sourceIndex:row.sourceIndex,top,bottom:height};
          });
          let top=drawing.top;
          for(const side of ['left','right']){
            const depth=drawing.depth[side];
            if(!depth)continue;
            const layer=document.createElement('div');
            layer.className='longtable-dash-paint';
            layer.dataset.dashFooterSide=side;
            layer.setAttribute('aria-hidden','true');
            layer.style.left=block.table.left+'px';
            layer.style.top=displayLength(top,top-compactOffset(top));
            layer.style.width=block.table.width+'px';
            layer.style.height=depth+'px';
            layer.style.background=dashColumnPaint(source,zoom,source.lineaeLongtable,segments,
              origin.left/zoom+block.table.left,0,side);
            page.append(layer);
            headerClones.push(layer);
            top+=depth;
          }
        }
      }
      for(const {top,notes} of plan.footnotes??[]){
        const layer=document.createElement('div');
        layer.className='xtab-footnotes';
        layer.style.left=block.table.left+'px';
        layer.style.top=displayLength(top,top-compactOffset(top));
        layer.style.width=block.table.xtab.width+'px';
        for(const [index,note] of notes.entries()){
          const line=document.createElement('div'),mark=document.createElement('sup');
          const letter=String.fromCharCode(97+index);
          note.element.dataset.minipageMark=letter;
          mark.textContent=letter;
          line.append(mark,document.createTextNode(note.text));
          layer.append(line);
        }
        page.append(layer);
        headerClones.push(layer);
      }
      for (const entry of plan.breaks) {
        if (!entry.headerTop || !block.table.headerHeight) continue;
        const clone = document.createElement('div');
        clone.className = 'table-continuation-header';
        clone.setAttribute('aria-hidden', 'true');
        clone.style.left = block.table.left + 'px';
        clone.style.top = displayLength(entry.headerTop,entry.headerTop-compactOffset(entry.headerTop));
        clone.style.width = block.table.width + 'px';
        const table = document.createElement('table');
        table.style.width = '100%';
        const body = document.createElement('tbody');
        const row = document.createElement('tr');
        for (const cell of block.table.header) {
          const item = document.createElement('td');
          item.textContent = cell.text;
          item.style.width = cell.width + 'px';
          item.style.textAlign = cell.align;
          item.style.fontWeight = cell.weight;
          row.append(item);
        }
        body.append(row);
        table.append(body);
        clone.append(table);
        page.append(clone);
        headerClones.push(clone);
      }
    }
  }

  function furnitureElement(kind, slots, pageNumber, force = false, marks = {}) {
    if (!force && (!slots || !Object.values(slots).some(Boolean))) return null;
    const container = document.createElement('div');
    container.className = `document-page-${kind}`;
    container.setAttribute('aria-hidden','true');
    if(furniture.titlepsFont){
      const {size,baseline,sans,oblique,bold}=furniture.titlepsFont;
      if(size)container.style.fontSize=size*96/72.27+'px';
      if(baseline)container.style.lineHeight=baseline*96/72.27+'px';
      if(sans){
        const family=!bold&&size>=8.5&&size<9.5?'Latin Modern Sans 9':'Latin Modern Sans';
        container.style.fontFamily='"'+family+'",var(--tex-cjk-heading-font-family),FandolHei,sans-serif';
      }
      if(oblique)container.style.fontStyle='oblique';
      if(bold)container.style.fontWeight='700';
    }
    for (const slot of ['left', 'center', 'right']) {
      const item = document.createElement('span');
      item.className = `document-page-${kind}-${slot}`;
      item.textContent = pageFurnitureText(slots[slot], pageNumber,
        {...marks, dateTime: furniture.dateTime, clock: furniture.clock});
      container.append(item);
    }
    return container;
  }

  function ensureSheets(count){
    while(sheets.children.length>count){
      mountedSheets.delete(sheets.children.length-1);
      sheets.lastElementChild.remove();
    }
    while(sheets.children.length<count){
      const sheet=document.createElement('div');
      sheet.className='document-sheet-placeholder';
      sheet.dataset.physicalPage=String(sheets.children.length+1);
      sheets.append(sheet);
    }
    sheetCount=count;
  }

  const paintedFurniture=new WeakMap();
  function sheetHeading(element,page){
    // A source-backed custom environment (e.g. subsect) still carries a real
    // heading title from its two arguments; use that instead of body text.
    let outline=null;
    try{outline=JSON.parse(element.dataset.environmentOutline??'null');}catch{}
    if(outline)return {text:outline.title??'',shortTitle:outline.title??'',
      command:outline.command??'subsection',number:'',page};
    return furniture.style==='titleps'||furniture.scrMarks
      ? {text:element.dataset.shortTitle??element.textContent,command:element.dataset.headingCommand,
        number:element.dataset.sectionNumber,page}
      : {text:element.dataset.markText??element.textContent,level:element.tagName,
        number:element.dataset.sectionNumber??'',page};
  }
  function geometryFrame(context,geometry){
    const {paperWidth,paperHeight,textWidth,textHeight,headHeight,headSep,footSkip,top,marginparWidth,marginparSep}=geometry;
    const even=geometry.twoside&&context.parity==='even';
    const left=even?geometry.evenLeft:geometry.left;
    const right=left+textWidth,bottom=top+textHeight;
    const headBottom=top-headSep;
    const path=[
      `M${left} ${top}H${right}V${bottom}H${left}Z`,
      ...[headBottom-headHeight,headBottom,bottom+footSkip].map(y=>`M${left} ${y}H${right}`),
    ];
    if(marginparWidth&&marginparSep!==null){
      const near=even?left-marginparSep:right+marginparSep;
      const far=near+(even?-marginparWidth:marginparWidth);
      path.push(`M${near} ${top}V${bottom} M${far} ${top}V${bottom}`);
    }
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.classList.add('document-geometry-frame');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('viewBox',`0 0 ${paperWidth} ${paperHeight}`);
    const lines=document.createElementNS(svg.namespaceURI,'path');
    lines.setAttribute('d',path.join(' '));
    lines.setAttribute('fill','none');
    lines.setAttribute('stroke','currentColor');
    lines.setAttribute('stroke-width',String(.2*65536));
    svg.append(lines);
    return svg;
  }
  // memoir \showtrims: \trimmark draws a cross centred on each trim corner
  // (memoir.cls:10246-10254). The modelled stock equals the trim, so the
  // outside arms are clipped and only the 2cm inward arms are visible.
  // shortcut: stock->trim offsets (\settrimmedsize) are not modelled yet;
  // upgrade when a fixture separates stock from trimmed size.
  function trimMarks(geometry){
    const {paperWidth,paperHeight}=geometry;
    const arm=2*72.27/2.54*65536;
    const path=[
      `M0 0H${arm}M0 0V${arm}`,
      `M${paperWidth} 0H${paperWidth-arm}M${paperWidth} 0V${arm}`,
      `M0 ${paperHeight}H${arm}M0 ${paperHeight}V${paperHeight-arm}`,
      `M${paperWidth} ${paperHeight}H${paperWidth-arm}M${paperWidth} ${paperHeight}V${paperHeight-arm}`,
    ].join(' ');
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.classList.add('document-trim-marks');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('viewBox',`0 0 ${paperWidth} ${paperHeight}`);
    const lines=document.createElementNS(svg.namespaceURI,'path');
    lines.setAttribute('d',path);
    lines.setAttribute('fill','none');
    lines.setAttribute('stroke','currentColor');
    lines.setAttribute('stroke-width',String(.4*65536));
    svg.append(lines);
    return svg;
  }
  function applySheetBackgrounds(){
    for(let index=0;index<sheets.children.length;index++){
      const sheet=sheets.children[index],overlay=pageContexts[index]?.overlay;
      if(overlay?.color)sheet.style.backgroundColor=overlay.color;
      else sheet.style.removeProperty('background-color');
      sheet.toggleAttribute('data-page-background',Boolean(overlay?.background));
    }
  }
  function backgroundMaterialElement(){
    const setup=overlayProfile.background?.setup;
    if(!setup)return null;
    const element=document.createElement('div');
    element.className='document-page-background-material';
    element.setAttribute('aria-hidden','true');
    const contents=String(setup.contents??'')
      .replace(/\\[A-Za-z@]+\*?(\[[^\]]*\])?/g,'').replace(/[{}]/g,'').trim();
    if(contents)element.textContent=contents;
    const opacity=Number.parseFloat(setup.opacity);
    if(Number.isFinite(opacity))element.style.opacity=String(opacity);
    const angle=Number.parseFloat(setup.angle);
    const scale=Number.parseFloat(setup.scale);
    const transforms=[];
    if(Number.isFinite(angle)&&angle)transforms.push('rotate('+(-angle)+'deg)');
    if(Number.isFinite(scale)&&scale&&scale!==1)transforms.push('scale('+scale+')');
    if(transforms.length)element.style.transform=transforms.join(' ');
    if(overlayProfile.background.color)element.style.color=overlayProfile.background.color;
    const position=String(setup.position??'');
    if(/north/.test(position))element.style.alignItems='start';
    else if(/south/.test(position))element.style.alignItems='end';
    return element;
  }
  function draftWatermarkElement(mark){
    const layer=document.createElement('div');
    layer.className='document-page-background-material';
    layer.dataset.draftWatermark='';
    layer.setAttribute('aria-hidden','true');
    const text=document.createElement('span');
    text.textContent=mark.text;
    text.style.fontSize=mark.fontSize===null ? 'calc(var(--page-width, 8.5in) * '+mark.scale/4+')' :
      (mark.fontSize/65536*96/72.27*mark.scale)+'px';
    text.style.fontVariantCaps=mark.smallCaps?'small-caps':'normal';
    text.style.color=mark.color;
    text.style.whiteSpace='nowrap';
    text.style.lineHeight='1';
    text.style.transform='rotate('+(-mark.angle)+'deg)';
    layer.append(text);
    return layer;
  }
  function renderSheets(count,geometry,plannedHeadings){
    if(count!==sheetCount)ensureSheets(count);
    const pageRect=page.getBoundingClientRect(),zoom=layoutScale(page);
    const pitch=geometry?geometry.pageHeight+geometry.pageGap:
      sheets.firstElementChild.getBoundingClientRect().height/zoom+(parseFloat(getComputedStyle(page).getPropertyValue('--page-gap'))||0);
    const ams=/^(?:amsart|amsbook|amsproc)$/.test(profile.baseClassName);
    const usesMarks=furniture.style==='titleps'||Boolean(furniture.scrMarks)||furniture.style==='fancy'&&[furniture.header,furniture.footer].some(region=>
      Object.values(region).some(slot=>Object.values(slot).some(value=>
        typeof value==='string'&&(value.includes(LEFTMARK_FIELD)||value.includes(RIGHTMARK_FIELD)))));
    const headings=plannedHeadings??(usesMarks||ams?[...editable.querySelectorAll(furniture.style==='titleps'||furniture.scrMarks?'h1,h2,h3,h4,[data-environment-outline]':'h1,h2,h3,[data-environment-outline]')].map(element=>
      sheetHeading(element,Math.max(0,Math.floor(unscaledRect(element,pageRect,zoom).top/pitch)))):[]);
    const frontmatter=page.dataset.frontmatter==='true';
    const frontStart=Number(page.dataset.frontStart||0);
    const mainStart=page.dataset.mainStart?Number(page.dataset.mainStart):null;
    const backStart=page.dataset.backStart?Number(page.dataset.backStart):null;
    const pageOffset=Number(page.dataset.pageOffset||0);
    const pageReset=page.dataset.pageReset;
    const pageNumber=index=>displayPageNumber(index,{frontmatter,frontStart,mainStart,pageOffset,pageReset});
    const titleMarks=furniture.titlepsMarks?titlepsPageMarks(headings,count,furniture.titlepsMarks,profile.twoside,
      index=>pageNumber(index).value%2?'odd':'even',furniture.titlepsLevels):null;
    const scrMarks=furniture.scrMarks?scrHeadingMarks(headings,count,profile.twoside,furniture.scrMarks.autooneside,
      index=>pageNumber(index).value%2?'odd':'even',furniture.scrMarks.levels,furniture.scrMarks.upper):null;
    // Only a leading pair can be placed without a source-offset-to-page map.
    const manualMarks=usesMarks&&furniture.style==='fancy'&&/^(?:\s|%[^\r\n]*)*\\mark(?:both|right)\b/.test(layoutBody)
      ?explicitMarks(layoutBody):null;
    let cursor=0;
    pageContexts=Array.from({length:count},(_,index)=>{
      const start=cursor;
      while(cursor<headings.length&&headings[cursor].page<=index)cursor++;
      const current=headings[cursor-1],first=start<cursor?headings[start]:current;
      const display=pageNumber(index);
      return {index,display,parity:display.value%2?'odd':'even',
        landscape:pageProperties.get(index)??null,
        matter:backStart!==null&&index>=backStart?'back':frontmatter&&index>=frontStart&&(mainStart===null||index<mainStart)?'front':'main',
        plainChapter:chapterPages.has(index),
        bookPage:bookPages.has(index),
        plainTitlePage:titlePagePages.has(index)||maketitle&&index===0&&
          (!isUnicodeLatex(engineProfile.engine)||/^(?:article|extarticle|ctexart|report|extreport|book|extbook)$/.test(profile.rawClassName)),
        emptyFirst:index===0&&furniture.firstPage==='empty',
        // Stock book keeps its running style on a verso inserted by
        // \cleardoublepage. The emptypage package explicitly suppresses it.
        emptyPage:furniture.emptyPage&&blankPages.has(index),
        blank:profile.baseClassName!=='book'&&blankPages.has(index),
        amsTitle:ams&&profile.baseClassName==='amsbook'&&maketitle&&index===0,
        marks:ams?(myHeadMarks??amsPageMarks(profile.baseClassName,index,headings,amsStaticMarks)??{left:'',right:''}):
          {left:current?.text??manualMarks?.left??'',right:first?.text??manualMarks?.right??'',titleps:titleMarks?.[index],
          headmark:scrMarks?.[index]??'',total:pageNumber(count-1).text},pageStyle:''};
    });
    const pageStyles={},overlayEvents=[];
    const markerPage=element=>{
      let next=element.nextElementSibling;
      while(next&&getComputedStyle(next).display==='none')next=next.nextElementSibling;
      const target=next??element.previousElementSibling;
      if(!target)return null;
      return Math.min(count-1,Math.max(0,Math.floor(unscaledRect(target,pageRect,zoom).top/pitch)));
    };
    for(const element of editable.querySelectorAll('[data-layout-command]')){
      const command=element.dataset.layoutCommand??'';
      const name=command==='\\maketitle'&&pageContexts[0]?.plainTitlePage&&!titlePagePages.has(0)
        ?'plain':/^\\thispagestyle\{([^{}]+)\}$/.exec(command)?.[1]?.trim();
      const event=overlayEvent(command,overlayProfile.colorContext);
      if(!name&&!event)continue;
      const index=markerPage(element);
      if(index===null)continue;
      if(name)pageStyles[index]=name;
      if(event)overlayEvents.push({...event,page:index});
    }
    const pageOverlays=resolvePageOverlays(overlayProfile,overlayEvents,count);
    pageContexts=pageContexts.map(context=>({...context,
      emptyFirst:context.emptyFirst&&!pageStyles[context.index],
      pageStyle:pageStyles[context.index]??(floatPageSet.has(context.index)?floatPageStyles[context.index]??'':
        context.index===0&&!context.plainTitlePage&&!context.plainChapter?furniture.firstPage:''),
      floatPage:floatPageSet.has(context.index),
      overlay:pageOverlays[context.index]}));
    applySheetBackgrounds();
    furnitureStyle=JSON.stringify([furniture,profile.geometry?.showFrame?profile.geometry:null]);
    renderSheetWindow(true);
  }

  function renderSheetWindow(refresh=false,printAll=false){
    if(compiledLayout.active())return;
    if(!sheetCount||pageContexts.length!==sheetCount||!sheets.getClientRects().length)return;
    const ams=/^(?:amsart|amsbook|amsproc)$/.test(profile.baseClassName);
    let from=0,to=sheetCount-1,pinFrom=1,pinTo=0;
    if(engineProfile.engine==='xelatex'&&mode==='pages'&&sheetCount>1&&!printAll&&!printMedia.matches&&
        !document.body.classList.contains('native-tex-hybrid')&&!editable.querySelector('[data-project-region]')){
      const first=sheets.firstElementChild.getBoundingClientRect();
      const pitch=sheets.children[1].getBoundingClientRect().top-first.top;
      if(pitch>0){
        const bounds=viewportElement().getBoundingClientRect();
        const indexAt=y=>Math.max(0,Math.min(sheetCount-1,Math.floor((y-first.top)/pitch)));
        const overscan=longReport()?1:2;
        from=Math.max(0,indexAt(bounds.top+pitch-first.height)-overscan);
        to=Math.min(sheetCount-1,indexAt(bounds.bottom-.01)+overscan);
        const {from:anchor,to:head}=editor.state.selection;
        pinFrom=indexAt(editor.view.coordsAtPos(anchor).top);
        pinTo=indexAt(editor.view.coordsAtPos(head).top);
        if(pinFrom>pinTo)[pinFrom,pinTo]=[pinTo,pinFrom];
      }
    }
    const wanted=new Set();
    for(let i=from;i<=to;i++)wanted.add(i);
    for(let i=pinFrom;i<=pinTo;i++)wanted.add(i);
    for(const index of mountedSheets){
      if(wanted.has(index))continue;
      const sheet=sheets.children[index];
      sheet.className='document-sheet-placeholder';
      sheet.replaceChildren();
      sheet.removeAttribute('aria-busy');
      paintedFurniture.delete(sheet);
      mountedSheets.delete(index);
    }
    for(const index of wanted){
      const sheet=sheets.children[index];
      const pending=!printAll&&!printMedia.matches&&pendingPages&&(pendingPages.through!==undefined
        ?index>pendingPages.through:index>pendingPages.from&&
          (index<pendingPages.visibleFrom||index>pendingPages.visibleTo));
      const indicator=sheet.querySelector(':scope > .document-page-rendering');
      if(pending&&!indicator){
        const label=document.createElement('div');
        label.className='document-page-rendering';
        label.setAttribute('role','status');
        label.textContent=t('正在排版…','Rendering…');
        label.addEventListener('mousedown',event=>event.preventDefault());
        sheet.append(label);
        sheet.setAttribute('aria-busy','true');
      }else if(!pending&&indicator){
        indicator.remove();
        sheet.removeAttribute('aria-busy');
      }
      if(!mountedSheets.has(index)){
        if(work)work.sheets++;
        sheet.className='document-sheet';
        appendPageRegionGuides(sheet);
        mountedSheets.add(index);
      }else if(!refresh)continue;
      const gap=sheet.querySelector(':scope > .document-page-gap');
      if(index+1===sheetCount)gap?.remove();
      else if(!gap){
        const button=document.createElement('button');
        button.type='button';
        button.className='document-page-gap';
        labelPageGap(button);
        sheet.append(button);
      }
      const context=pageContexts[index],{display,parity,plainChapter,plainTitlePage,emptyFirst,emptyPage,blank,amsTitle,marks,pageStyle,bookPage}=context;
      const signature=furnitureStyle+JSON.stringify(context);
      if(paintedFurniture.get(sheet)===signature)continue;
      paintedFurniture.set(sheet,signature);
      if(work)work.furniture++;
      sheet.dataset.parity=parity;
      // Standard inline titles and chapter openings select plain. A later
      // explicit style still wins, including a named redefinition of plain.
      const selectedStyle=pageStyle||((plainTitlePage||plainChapter)?'plain':'');
      sheet.dataset.plainPage=String(selectedStyle==='plain');
      sheet.dataset.floatPage=String(Boolean(context.floatPage));
      sheet.dataset.pageOrientation=context.landscape?.orientation??'portrait';
      sheet.toggleAttribute('data-landscape-page',Boolean(context.landscape));
      if(Number.isFinite(context.landscape?.pageRotate))sheet.dataset.pageRotate=String(context.landscape.pageRotate);
      else delete sheet.dataset.pageRotate;
      const pageNumber=display.value,nodes=[];
      // scrlayer keeps a paired plain style that chapter openings select;
      // other furniture prints KOMA plain pages' number centred here
      // (upgrade when the page-number span gains parity rules).
      const pairedPlain=selectedStyle==='plain'&&furniture.plainSlots;
      const named=furniture.namedStyles?.[selectedStyle];
      const styleFurniture=pairedPlain?{...furniture,...furniture.plainSlots,scrMarks:null,
        headerEnabled:Object.values(furniture.plainSlots.header).some(pair=>pair.odd||pair.even),
        footerEnabled:Object.values(furniture.plainSlots.footer).some(pair=>pair.odd||pair.even)}:
        named??(selectedStyle==='plain'||selectedStyle==='headings'
          ?{...furniture,style:selectedStyle,headerEnabled:false,footerEnabled:false,scrMarks:null}:furniture);
      sheet.dataset.pageStyle=styleFurniture.style;
      const suppress=pageStyle==='empty'||emptyPage||blank||amsTitle||bookPage||emptyFirst;
      // amsclass headings keep the plain page number and add the centred mark.
      const amsHead=ams&&!suppress&&(styleFurniture.style==='headings'||styleFurniture.style==='myheadings');
      for(const previous of sheet.querySelectorAll(':scope > :is(.document-page-header,.document-page-footer,.document-page-number,.document-geometry-frame,.document-trim-marks,.document-page-background-material)'))previous.remove();
      if(context.overlay?.background){const material=backgroundMaterialElement();if(material)nodes.push(material);}
      if(context.overlay?.draftWatermark)nodes.push(draftWatermarkElement(context.overlay.draftWatermark));
      if(profile.geometry?.showFrame&&!profile.geometry.diagnostics.length)nodes.push(geometryFrame(context,profile.geometry));
      // memoir certifies its sheet in pageLayout (memoirRegisters merge), not
      // in profile.geometry; the marks work in sp like the frame viewBox.
      if(memoirShowTrims&&Number.isFinite(profile.pageLayout?.paperWidth)&&Number.isFinite(profile.pageLayout?.paperHeight))
        nodes.push(trimMarks({paperWidth:profile.pageLayout.paperWidth*65536,
          paperHeight:profile.pageLayout.paperHeight*65536}));
      // One-sided fancyhdr always selects odd slots, even on page 2.
      const slotPage = styleFurniture.style==='fancy'&&!profile.twoside ? 1 : pageNumber;
      const headerSlots = suppress ? {} : furnitureSlots(styleFurniture, 'header', slotPage);
      const footerSlots = suppress ? {} : furnitureSlots(styleFurniture, 'footer', slotPage);
      const header = furnitureElement('header', headerSlots, display.text,
        Object.values(headerSlots).some(Boolean) || (styleFurniture.headerEnabled && !suppress && styleFurniture.rules.headWidth !== '0pt'), marks);
      const footer = furnitureElement('footer', footerSlots, display.text,
        Object.values(footerSlots).some(Boolean) || (styleFurniture.footerEnabled && !suppress && styleFurniture.rules.footWidth !== '0pt'), marks);
      if(named){
        header?.style.setProperty('--page-head-rule-width',styleFurniture.rules.headWidth);
        footer?.style.setProperty('--page-foot-rule-width',styleFurniture.rules.footWidth);
      }
      // titlepage/titlingpage execute \thispagestyle{empty}; the class
      // titlepage branch does the same, and amsbook blank versos stay
      // numberless. Keep the sheet truly numberless rather than merely
      // marking it as a plain page.
      if (!titlePagePages.has(index) && !emptyFirst && !emptyPage && !blank && !amsTitle && pageStyle!=='empty' && !bookPage) {
        if ((['fancy','titleps','scrheadings'].includes(styleFurniture.style) || styleFurniture.scrMarks || amsHead) && !suppress) {
          if (header) nodes.push(header);
          if (footer) nodes.push(footer);
        }
        if (!['fancy','titleps'].includes(styleFurniture.style)) {
          const number = document.createElement('span');
          number.className = 'document-page-number';
          number.setAttribute('aria-hidden','true');
          number.textContent = display.text;
          nodes.push(number);
        }
      }
      sheet.prepend(...nodes);
    }
  }

  function scheduleSheetWindow(){
    // Only Xe windows the paper surfaces. A mounted Lua stack is independent
    // of scroll and selection; renderSheets still publishes every new plan.
    if(engineProfile.engine==='lualatex'&&!pendingPages&&mountedSheets.size===sheetCount)return;
    if(sheetFrame)return;
    sheetFrame=requestAnimationFrame(()=>{sheetFrame=0;renderSheetWindow();});
  }

  // Known classes wrap at their own \linewidth, so use their page registers.
  // update() saves the display values to restore when the class layout cannot
  // be evaluated.
  function frameValues(values) {
    for (const [name, value] of Object.entries(values)) {
      if (value) page.style.setProperty('--' + name, value);
      else page.style.removeProperty('--' + name);
    }
  }

  function applyFrame() {
    const layout = profile?.pageLayout;
    const context = profile?.paragraphContext;
    const setup = readPageSetup(paragraphPreamble,engineProfile.engine);
    const geometry=profile?.geometry;
    const geometryFrame=geometry&&!geometry.diagnostics.length;
    const classFrame = isUnicodeLatex(engineProfile.engine) && context?.frame === 'class' && layout &&
      (layout.paper === null ? profile.rawClassName === 'minimal' : layout.paper === setup.paper);
    if (!classFrame&&!geometryFrame) {
      if (displayFrame) frameValues(displayFrame);
      page.style.removeProperty('--page-header-top');
      page.style.removeProperty('--page-header-number-top');
      page.style.removeProperty('--page-footer-bottom');
      page.style.removeProperty('--page-head-height');
      page.style.removeProperty('--page-head-sep');
      for(const name of ['tex-text-width','tex-column-width','tex-marginpar-width','tex-marginpar-sep'])
        page.style.removeProperty('--'+name);
      editable.style.removeProperty('column-gap');
      delete page.dataset.footerOutside;
      return;
    }
    const texPx = 96 / 72.27;
    const px = value => (value * texPx).toFixed(4) + 'px';
    const pxOrEmpty = value => Number.isFinite(value) ? px(value) : '';
    // Keep the physical text block wide enough for both columns and page furniture.
    const contentWidth = layout.paper === null || mode === 'flow' || layout.twocolumn ? layout.textWidth : layout.columnWidth;
    // Preserve the class text block and its origin. A different MediaBox
    // changes the space outside it, not the width available for line breaks.
    const width = shipoutPaper?.width ?? (layout.paper === null ? layout.textWidth + layout.leftMargin + layout.rightMargin : layout.paperWidth);
    const height = shipoutPaper?.height ?? (layout.paper === null ? layout.textHeight + 2 * layout.topMargin : layout.paperHeight);
    const bottom = height - layout.topMargin - layout.textHeight;
    const footerBaseline = geometryFrame ? (geometry.bottom-geometry.footSkip)/65536
      : Number.isFinite(layout.footSkip) ? bottom - layout.footSkip : NaN;
    const headHeight = geometryFrame ? geometry.headHeight/65536 : layout.headHeight;
    const headSep = geometryFrame ? geometry.headSep/65536 : layout.headSep;
    const headerBaseline = Number.isFinite(headSep)
      ? (geometryFrame ? geometry.top/65536 : layout.topMargin) - headSep : NaN;
    const pageNumberAscent = lineBoxAscent(page,'1');
    // The footer element is anchored by its line box; the page number sits on
    // the baseline, one line-box descent above that box's bottom edge.
    const footerLineHeight = parseFloat(getComputedStyle(page).lineHeight);
    const footerDescent = Number.isFinite(footerLineHeight)
      ? Math.max(0, footerLineHeight - pageNumberAscent) : 0;
    frameValues({
      'page-width': px(width),
      'page-height': px(height),
      'page-margin-top': px(layout.topMargin),
      'page-margin-right': px(Math.max(0, width - layout.leftMargin - contentWidth)),
      'page-margin-bottom': px(Math.max(0, bottom)),
      'page-margin-left': px(layout.leftMargin),
      'page-head-height': Number.isFinite(headHeight)?px(headHeight):'',
      'page-head-sep': Number.isFinite(headSep)?px(headSep):'',
      'page-header-top': geometryFrame?px((geometry.top-geometry.headSep-geometry.headHeight)/65536):'',
      'page-header-number-top': Number.isFinite(headerBaseline)
        ? (headerBaseline*texPx-pageNumberAscent).toFixed(4)+'px' : '',
      'page-footer-bottom': Number.isFinite(footerBaseline)
        ? (footerBaseline*texPx-footerDescent).toFixed(4)+'px' : '',
      'tex-text-width': pxOrEmpty(layout.textWidth),
      'tex-column-width': pxOrEmpty(layout.columnWidth),
      'tex-marginpar-width': pxOrEmpty(layout.marginparWidth),
      'tex-marginpar-sep': pxOrEmpty(layout.marginparSep),
    });
    if (layout.twocolumn) editable.style.columnGap = px(layout.columnSep);
    else editable.style.removeProperty('column-gap');
    // The PDF page box clips footer text that TeX places below the paper.
    const footerBottom = Number.isFinite(footerBaseline)
      ? footerBaseline*texPx-footerDescent : NaN;
    const footerOutside = Number.isFinite(footerBottom) &&
      (footerBottom+footerLineHeight<=0 || footerBottom>=height*texPx);
    if (footerOutside) page.dataset.footerOutside = 'true';
    else delete page.dataset.footerOutside;
  }

  function applyProfile(preamble) {
    const kernelLayout=isUnicodeLatex(engineProfile.engine);
    paragraphPreamble=preamble;
    pageProperties=new Map();
    profile = engineProfile.documentStyle(preamble);
    page.toggleAttribute('data-roman-smallcaps',!profile.fonts.serif);
    furniture = readPageFurniture(preamble, layoutBody, engineProfile.engine);
    amsStaticMarks = /^(?:amsart|amsproc)$/.test(profile.baseClassName)
      ? amsFrontmatter(preamble)?.marks ?? null : null;
    myHeadMarks = furniture.style === 'myheadings' ? explicitMarks(layoutBody) : null;
    overlayProfile = readOverlayProfile(preamble,{engine:engineProfile.engine,body:layoutBody});
    page.dataset.documentClass = profile.baseClassName;
    page.dataset.rawDocumentClass = profile.rawClassName;
    const memoirOptions=profile.rawClassName==='memoir'
      ?String(profile.classOptionsRaw??'').split(',').map(option=>option.trim()):[];
    if(memoirOptions.includes('article'))page.dataset.memoirArticle='true';
    else delete page.dataset.memoirArticle;
    memoirShowTrims=memoirOptions.includes('showtrims');
    page.dataset.indentFirst = String(profile.indentFirst);
    page.dataset.engine = engineProfile.engine;
    const opaquePresentation=kernelLayout?standardOpaquePresentation(preamble,layoutBody):null;
    for(const raw of editable.querySelectorAll('[data-raw-zero-candidate]')){
      const mode=opaquePresentation?.get(raw.dataset.rawZeroCandidate);
      if(mode) raw.dataset.xelatexOpaque=mode;
      else delete raw.dataset.xelatexOpaque;
    }
    for (const math of paper.querySelectorAll('[data-math-view]')) {
      math.refreshMathOptions?.();
      math.refreshNumbers?.();
    }
    // A rendered matter marker owns the roman/arabic switch (including
    // \frontmatter*); the preamble text is only the fallback for a Raw marker.
    page.dataset.frontmatter = String(!editable.querySelector('[data-matter-start]') &&
      /\\frontmatter(?!\*)/.test(preamble));
    setSerializationClass(profile.baseClassName);
    setHeadingBase(isChapteredClass(profile.baseClassName) ? 'chapter' : null);
    const namedSizes=namedFontSizes(preamble);
    const texPx=96/72.27;
    setNamedFontSizes(namedSizes);
    if (kernelLayout && profile.literal) {
      page.dataset.texVerbatimUpquote = String(profile.literal.upquote);
      page.dataset.texVerbatimEncoding = profile.literal.fontEncoding;
      page.dataset.texVerbatimQuotes = profile.literal.quoteGlyphs["'"] === "'" ? 'ascii' : 'tex';
    } else {
      delete page.dataset.texVerbatimUpquote;
      delete page.dataset.texVerbatimEncoding;
      delete page.dataset.texVerbatimQuotes;
    }
    page.dataset.pageStyle = furniture.style === 'fancy' ? 'fancy' : profile.pageStyle;
    page.dataset.twoside = String(Boolean(profile.twoside));
    page.style.setProperty('--page-head-rule-width', furniture.rules.headWidth);
    page.style.setProperty('--page-head-rule-color', furniture.rules.headColor);
    page.style.setProperty('--page-foot-rule-width', furniture.rules.footWidth);
    page.style.setProperty('--page-foot-rule-color', furniture.rules.footColor);
    page.style.setProperty('--tex-font-size', profile.fontSize);
    page.style.setProperty('--tex-title-date-size', kernelLayout ? profile.titleDateFontSize : '');
    page.style.setProperty('--tex-meta-title-size', kernelLayout && profile.rawClassName === 'article' ? namedSizes.LARGE * texPx + 'px' : '');
    page.style.setProperty('--tex-meta-author-size', kernelLayout && profile.rawClassName === 'article' ? namedSizes.large * texPx + 'px' : '');
    page.style.setProperty('--tex-script-size',kernelLayout?namedSizes.scriptsize*texPx+'px':'');
    page.style.setProperty('--tex-line-height', profile.lineHeight);
    page.style.setProperty('--tex-paragraph-indent', profile.paragraphIndent);
    // A parsed \parskip wins; KOMA parskip/artikel3 paragraph glue arrives as
    // paragraphSpacing, which has no parsed length behind it.
    page.style.setProperty('--tex-parskip', profile.parskipPx > 0 ? profile.parskip
      : kernelLayout?(profile.paragraphSpacing??'0pt'):'0pt');
    const list = listGeometryFor(preamble, engineProfile.engine);
    listBaseGeometry = list;
    if (list) {
      list.leftmargins.forEach((value, index) =>
        page.style.setProperty('--list-leftmargin-' + (index + 1), value));
      for (const name of ['labelsep', 'topsep', 'partopsep', 'itemsep', 'parsep']) {
        page.style.setProperty('--list-' + name, list[name]);
      }
      const listPx = value => value.toFixed(4) + 'px';
      (list.depths ?? []).forEach((depth, index) => {
        const slot = index + 1;
        for (const name of ['leftmargin', 'labelwidth', 'labelsep', 'itemindent',
          'rightmargin', 'listparindent', 'topsep', 'partopsep', 'itemsep', 'parsep']) {
          page.style.setProperty('--list-' + name + '-' + slot, listPx(depth[name]));
        }
      });
    }
    const quote = name => '"' + String(name).replaceAll('"', '') + '"';
    const stack = (...names) => names.filter(Boolean).map(quote).join(',');
    const classOptions=/\\documentclass\s*(?:\[([^\]]*)\])?/.exec(preamble)?.[1]??'';
    const classSize=kernelLayout?profile.classSize:
      /(?:^|,)\s*12pt\s*(?:,|$)/.test(classOptions)?12:/(?:^|,)\s*11pt\s*(?:,|$)/.test(classOptions)?11:10;
    page.dataset.classSize=String(classSize);
    // ctex's default 10.5 big points still use 7pt and 5pt scripts.
    const mathSize=classSize===10 && parseFloat(profile.fontSize)===10.5 ? 10.5*72.27/72 : classSize;
    setFormulaProfile(editable,engineProfile.engine,mathSize);
    page.style.setProperty('--table-caption-intextsep',/\\setlength\s*\{\\intextsep\}/.test(preamble)||classSize!==12
      ?'var(--image-intextsep)':kernelLayout?(14*texPx)+'px':'14pt');
    // Standard classes place chapter text on a fixed baseline grid after
    // \topskip + 50pt; compensate the browser's centered line strut using
    // the class size and label metrics (8/9pt classes use 9pt topskip).
    const cssPt=value=>(value*72/72.27).toFixed(4)+'pt';
    pictureUnit=kernelLayout?kernelPictureUnit(preamble):null;
    const classHeadings=kernelLayout?profile.headingParameters:null;
    const standardTocClass=kernelLayout&&Boolean(classHeadings)&&
      !profile.titleStyles&&!(profile.parskipPx>0)&&
      ['article','report','book','extarticle','extbook'].includes(profile.baseClassName);
    const chapterSize=classHeadings?Number(profile.classSize):classSize;
    const chapterTopSkip=chapterSize===8||chapterSize===9?9:chapterSize;
    // In twocolumn the chapter head is a top float: no \topskip above it and
    // no interline glue before the label line, so the head rises by that grid.
    // The label line is one 0.69444em ascender ("Chapter 1" in LM bold).
    const chapterFloat=classHeadings?.chapter&&profile.pageLayout?.twocolumn
      ?chapterTopSkip+Number(classHeadings.chapter.labelBaseline??classHeadings.chapter.baseline)-.69444*Number(classHeadings.chapter.labelSize??classHeadings.chapter.size)
      :0;
    page.style.setProperty('--tex-chapter-top-padding',(55+chapterTopSkip-chapterFloat)*texPx+'px');
    page.style.setProperty('--tex-chapter-label-size',(chapterSize===12?24.88:20.74)*texPx+'px');
    page.style.setProperty('--tex-chapter-label-line-height',(chapterSize===12?30:25)*texPx+'px');
    const headingCommands=['part','chapter','section','subsection','subsubsection'];
    const titleRules=[];
    for(const command of headingCommands)for(const field of ['size','baseline','before','after'])
      page.style.removeProperty(`--tex-heading-${command}-${field}`);
    if(classHeadings){
      // \@startsection skips resolve against the normalsize ex before the
      // heading font switches; Latin Modern's x-height is 0.431em.
      // parskip patches \@startsection/\@xsect by subtracting \parskip from
      // both heading skips. chapter heads do not use that path.
      const parskipPt=(profile.parskipPx??0)*72/96;
      const headingSkip=(value,relativeSize=Number.parseFloat(profile.fontSize),subtract=0)=>{
        const match=/^([+-]?[\d.]+)(pt|ex|em|mm|cm|in)?(?:\s+(?:plus|minus)\b.*)?$/.exec(value??'');
        if(!match)return null;
        const size=Number(match[1]);
        if(!Number.isFinite(size))return null;
        let result;
        if(match[2]==='ex'||match[2]==='em')
          result=(size*(match[2]==='ex'?.431:1)*relativeSize).toFixed(4)+'pt';
        else if(['mm','cm','in'].includes(match[2]))result=size+match[2];
        else result=cssPt(size);
        if(!subtract)return result;
        const points=/^(-?[\d.]+)pt$/.exec(result);
        if(points)return (Number(points[1])-subtract).toFixed(4)+'pt';
        return 'calc('+result+' - '+subtract.toFixed(4)+'pt)';
      };
      for(const [command,values] of Object.entries(classHeadings)){
        page.style.setProperty(`--tex-heading-${command}-size`,cssPt(values.size));
        page.style.setProperty(`--tex-heading-${command}-baseline`,cssPt(values.baseline));
        // \part in a chaptered class fills its own page; keep the display skips.
        // KOMA's \scr@startsection is not patched by parskip.sty, so only the
        // kernel classes subtract \parskip from these skips.
        const komaHeading=/^scr(?:artcl|reprt|book|guide)$/i.test(profile.baseClassName??'');
        const adjust=!komaHeading&&['section','subsection','subsubsection'].includes(command)?parskipPt:0;
        page.style.setProperty(`--tex-heading-${command}-before`,headingSkip(values.before,undefined,adjust)??'4ex');
        page.style.setProperty(`--tex-heading-${command}-after`,headingSkip(values.after,undefined,adjust)??'3ex');
        if(values.labelSize){
          page.style.setProperty('--tex-chapter-label-size',cssPt(values.labelSize));
          page.style.setProperty('--tex-chapter-label-line-height',cssPt(values.labelBaseline));
        }
        if(values.labelGap!=null)page.style.setProperty('--tex-chapter-label-gap',cssPt(values.labelGap));
        else page.style.removeProperty('--tex-chapter-label-gap');
        {
          const selector=`.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror :is(h1,h2,h3,h4)[data-heading-command="${command}"]:not([data-heading-style="true"])`;
          const styles=[];
          const title=profile.titleStyles?.styles[command];
          const titleSize=title?.size??values.size,titleBaseline=title?.baseline??values.baseline;
          if(title&&(title.size!==values.size||title.baseline!==values.baseline))
            styles.push('font-size:'+cssPt(titleSize),'line-height:'+cssPt(titleBaseline));
          const family=values.family??(String(profile.baseClassName??'').startsWith('scr')?'sffamily':'rmfamily');
          const sans=values.series==='bold'||titleSize<11?'Latin Modern Sans':titleSize<15.5?'Latin Modern Sans 12':'Latin Modern Sans 17';
          const romanCaps=values.variant==='small-caps'&&!profile.fonts.serif&&family==='rmfamily'&&values.series==='normal';
          const romanSize=titleSize<11?10:titleSize<15||values.series==='bold'||values.shapeFont==='italic'?12:17;
          const cjk= 'var(--tex-heading-cjk-family,var(--tex-cjk-font-family))';
          const font=family==='sffamily'?stack(profile.fonts.sans??sans)+','+cjk+',sans-serif':
            family==='ttfamily'?'var(--tex-mono-font-family),'+cjk+',monospace':
            romanCaps?stack('Latin Modern Roman Caps')+','+cjk+',serif':
            'var(--tex-optical-'+romanSize+'),'+cjk+',serif';
          if(font)styles.push('font-family:'+font);
          if(values.series==='normal')styles.push('font-weight:400');
          if(values.shapeFont)styles.push('font-style:'+(family==='sffamily'&&values.shapeFont==='italic'?'oblique':values.shapeFont));
          if(values.variant)styles.push('font-variant-caps:'+(romanCaps?'normal':values.variant));
          if(values.align)styles.push('text-align:'+values.align,'--tex-title-ragged:1');
          if(values.shape)styles.push('--tex-title-shape:'+values.shape);
          if(values.shape==='runin')titleRules.push(selector+':has(+ p){width:max-content;max-width:100%;height:0;margin-bottom:0;overflow:visible}');
          const left=values.resetSkips?'0px':headingSkip(values.left),right=values.resetSkips?'0px':headingSkip(values.right);
          if(left)styles.push('margin-left:'+left);
          if(right)styles.push('margin-right:'+right);
          if(command==='chapter'&&values.explicitSpacing&&headingSkip(values.before))
            styles.push('padding-top:calc(var(--tex-chapter-top-padding) - '+cssPt(50)+' + '+headingSkip(values.before)+')');
          if(styles.length)titleRules.push(selector+'{'+styles.join(';')+'}');
          const label=[];
          const gap=/(\\qquad|\\quad)$/.exec(values.label??'');
          const labelText=gap?values.label.slice(0,-gap[0].length):values.label;
          const labelSep=gap?.[0]==='\\qquad'?'2em':gap?'1em':headingSkip(values.labelSep,(values.labelSize??values.size)*72/72.27);
          if(values.label==='')label.push('content:none');
          else if(labelText!==undefined&&!/[\\{}#]/.test(labelText))label.push('content:'+JSON.stringify(labelText));
          else if(command!=='part'&&labelText?.startsWith('\\the'+command)){
            const suffix=labelText.slice(4+command.length);
            if(!/[\\{}#A-Za-z]/.test(suffix))
              label.push('content:attr(data-section-number) '+JSON.stringify(suffix));
          }
          if(labelSep)label.push(values.shape==='display'?'margin-bottom:'+labelSep:'margin-inline-end:'+labelSep);
          if(values.shape==='display')label.push('display:block');
          else if(values.shape&&command==='chapter')label.push('display:inline','margin-bottom:0','font:inherit');
          if(profile.rawClassName==='amsart'&&command==='section'&&!title)
            label.push('font-family:var(--tex-font-family)');
          if(command==='chapter'&&title?.labelSize)
            label.push('font-size:'+cssPt(title.labelSize),'line-height:'+cssPt(title.labelBaseline??titleBaseline));
          if(label.length)titleRules.push(selector+'[data-section-number]::before,'+selector+'[data-chapter-label]::before{'+label.join(';')+'}');
          if(values.afterIndent!==undefined&&values.shape!=='runin')titleRules.push(selector+' + p[data-indent="true"]:not([data-explicit-indent="true"]){text-indent:'+
            (values.afterIndent?'var(--tex-paragraph-indent)':'0')+'!important}');
        }
      }
    }
    if(standardTocClass){
      const chaptered=isChapteredClass(profile.baseClassName);
      const values=chaptered?classHeadings.chapter:classHeadings.section;
      if(values?.size){
        const romanSize=values.size<11?10:values.size<15||values.series==='bold'?12:17;
        titleRules.push('.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror .toc-block:not([data-toc-modeled="true"]) .toc-title'+
          '{font-family:var(--tex-optical-'+romanSize+'),var(--tex-heading-cjk-family,var(--tex-cjk-font-family)),serif;'+
          'font-size:'+cssPt(values.size)+';font-weight:700;text-align:left;line-height:'+cssPt(values.baseline)+
          ';margin:0;padding:0}');
      }
    }
    headingStyle.textContent=titleRules.join('\n');
    // The class supplies the abstract's local font and paragraph geometry.
    const abstractFields=['size','baseline','parindent','margin','title-size','title-baseline','title-gap','before','after','title-align','font-family'];
    for(const field of abstractFields)page.style.removeProperty(`--tex-abstract-${field}`);
    const abstract=kernelLayout?profile.abstractLayout:null;
    if(abstract){
      page.dataset.abstractKind=abstract.kind;
      // In the class quotation, \small selects its own Roman design size.
      // Use the established optical stack so explicit font choices still win.
      if(abstract.kind==='quotation'&&[7,8,9].includes(abstract.size))
        page.style.setProperty('--tex-abstract-font-family',
          'var(--tex-optical-'+abstract.size+'),var(--tex-cjk-font-family),serif');
      page.style.setProperty('--tex-abstract-size',cssPt(abstract.size));
      page.style.setProperty('--tex-abstract-baseline',cssPt(abstract.baseline));
      page.style.setProperty('--tex-abstract-parindent',cssPt(abstract.parindent));
      page.style.setProperty('--tex-abstract-margin',cssPt(abstract.margin));
      page.style.setProperty('--tex-abstract-title-size',cssPt(abstract.titleSize));
      page.style.setProperty('--tex-abstract-title-baseline',cssPt(abstract.titleBaseline));
      page.style.setProperty('--tex-abstract-title-gap',cssPt(abstract.titleGap));
      page.style.setProperty('--tex-abstract-before',cssPt(abstract.before));
      page.style.setProperty('--tex-abstract-after',cssPt(abstract.after));
      page.style.setProperty('--tex-abstract-title-align',abstract.titleAlign);
    }
    else delete page.dataset.abstractKind;
    // fleqn/leqno change only the current display's local layout: \mathindent,
    // number side and alignment. The equation counter stays with the source.
    const displayMath=kernelLayout?profile.displayMath:null;
    if(displayMath){
      const {numberOnLeft,flushLeft,mathIndent}=xeMathOptions(preamble);
      page.dataset.displayMathNumberSide=numberOnLeft===undefined?displayMath.numberSide:numberOnLeft?'left':'right';
      page.dataset.displayMathAlign=flushLeft?'left':displayMath.align;
      page.style.setProperty('--tex-math-indent',mathIndent===undefined?cssPt(displayMath.indent):mathIndent+'px');
    }else{
      delete page.dataset.displayMathNumberSide;
      delete page.dataset.displayMathAlign;
      page.style.removeProperty('--tex-math-indent');
    }
    if (profile.latinFeatures) {
      const {kerning, ligatures} = profile.latinFeatures;
      // ProseMirror's editing stylesheet disables liga via the lower-level
      // feature-settings property, which wins over font-variant-ligatures.
      editor.view.dom.style.fontFeatureSettings = '"liga" ' + (ligatures === 'no-common-ligatures' ? 0 : 1)
        + ', "kern" ' + (kerning === 'none' ? 0 : 1);
      editor.view.dom.style.fontKerning = kerning;
      editor.view.dom.style.fontVariantLigatures = profile.latinFeatures.ligatures;
    }
    else if (engineProfile.engine === 'xelatex') {
      // prosemirror-view's editing stylesheet turns common ligatures off;
      // XeLaTeX's default fontspec shaping keeps them and the Canvas
      // measurement assumes them. Restore the shaping defaults for paint.
      editor.view.dom.style.fontFeatureSettings = 'normal';
      editor.view.dom.style.fontKerning = 'normal';
      editor.view.dom.style.fontVariantLigatures = 'normal';
    }
    else {
      editor.view.dom.style.removeProperty('font-feature-settings');
      editor.view.dom.style.removeProperty('font-kerning');
      editor.view.dom.style.removeProperty('font-variant-ligatures');
    }
    const fonts = profile.fonts ?? {};
    const namedTableFonts=isUnicodeLatex(engineProfile.engine)?namedTableFontMetrics(preamble,profile.classSize??classSize):{};
    for(const name of ['small','footnotesize','scriptsize']){
      const prefix='--tex-table-'+name;
      const metric=namedTableFonts[name];
      page.style.setProperty(prefix+'-size',metric?.size??'');
      page.style.setProperty(prefix+'-line-height',metric?.lineHeight??'');
      const optical=metric && metric.opticalSize!==10?'Latin Modern Roman '+metric.opticalSize:null;
      page.style.setProperty(prefix+'-family',metric?stack(...[fonts.serif,optical,'Latin Modern Roman'].filter(Boolean)):'');
    }
    const defaultLatin = isUnicodeLatex(engineProfile.engine) && (classSize === 9 || classSize === 12)
      ? 'Latin Modern Roman '+classSize : 'Latin Modern Roman';
    if (engineProfile.engine === 'pdflatex') {
      // pdfLaTeX uses Computer Modern (Type1) by default. When lmodern is
      // loaded, it uses Latin Modern Type1 which is metrically identical to
      // the OTF version. We serve Computer Modern via the CMU Serif webfont
      // family for the closest match.
      page.style.setProperty('--tex-font-family', fonts.serif
        ? stack(fonts.serif, 'Computer Modern', 'CMU Serif')
        : '"Computer Modern","CMU Serif"');
      page.style.setProperty('--tex-heading-font-family', fonts.serif
        ? stack(fonts.serif, 'Computer Modern', 'CMU Serif')
        : '"Computer Modern","CMU Serif"');
      page.style.setProperty('--tex-cjk-font-family', fonts.cjk
        ? stack(fonts.cjk, 'Songti SC', 'SimSun') : '"Songti SC",SimSun');
      page.style.setProperty('--tex-mono-font-family', fonts.mono
        ? stack(fonts.mono, 'Computer Modern Typewriter', 'CMU Typewriter Text')
        : '"Computer Modern Typewriter","CMU Typewriter Text"');
      page.style.setProperty('--tex-math-font-family', '"Computer Modern Math","CMU Serif"');
    } else {
      page.style.setProperty('--tex-font-family', fonts.serif
        ? stack(fonts.serif, defaultLatin) : stack(defaultLatin, 'Latin Modern Roman'));
      page.style.setProperty('--tex-heading-font-family', fonts.serif
        ? stack(fonts.serif, 'Latin Modern Roman 12', 'Latin Modern Roman')
        : '"Latin Modern Roman 12","Latin Modern Roman"');
      page.style.setProperty('--tex-cjk-font-family', fonts.cjk
        ? stack(fonts.cjk, 'Songti SC', 'SimSun') : '"Songti SC",SimSun');
      const headingHei = !fonts.fontset && fonts.cjkHei === 'FandolHei' ? 'FandolHei Auto' : fonts.cjkHei;
      page.style.setProperty('--tex-cjk-heading-font-family', headingHei
        ? stack(headingHei, 'Heiti SC', 'SimHei') : '"Heiti SC",SimHei');
      page.style.setProperty('--tex-mono-font-family', fonts.mono
        ? stack(fonts.mono, 'Latin Modern Mono') : '"Latin Modern Mono"');
      page.style.removeProperty('--tex-math-font-family');
    }
    const opticalClasses=['5','6','7','8','9','10','12','17'];
    for (const cls of opticalClasses) {
      const family=isUnicodeLatex(engineProfile.engine)
        ? (fonts.serif?stack(fonts.serif,defaultLatin):(cls==='10'?'"Latin Modern Roman"':'"Latin Modern Roman '+cls+'"'))
        : null;
      if (family)page.style.setProperty('--tex-optical-'+cls,family);
      else page.style.removeProperty('--tex-optical-'+cls);
    }
    if (reportCjkPrecision && engineProfile.cjk?.assess) {
      const family = page.style.getPropertyValue('--tex-cjk-font-family');
      const assessment = engineProfile.cjk.assess(preamble, family);
      const show = !assessment.supported && (fonts.cjk || /[\p{Script=Han}]/u.test(editor.state.doc.textContent));
      reportCjkPrecision(show ? (fonts.cjk || family) : null);
    }
    else reportCjkPrecision?.(null);
    applyFrame();
  }

  function layoutFlow() {
    paragraphLayout.layout(paragraphPreamble);
    setPaginationRules('');
    for(const element of editable.querySelectorAll('[data-opaque-positioned]'))element.removeAttribute('data-opaque-positioned');
    translations = [];
    setLineBreaks([]);
    delete page.dataset.paginationMeasuring;
    delete page.dataset.columnShipout;
    clearHeaderClones();
    page.dataset.pagination = 'flow';
    page.dataset.pageCount = '1';
    page.style.setProperty('--editor-min-height', '0');
    page.style.setProperty('--page-stack-height', 'var(--page-height)');
    renderSheets(1);
    if (layoutPass >= 2) settled=true;
    lastLayoutDoc = editor.state.doc;
    window.dispatchEvent(new CustomEvent('lineae-layout'));
  }

  let deferredLayout = false;
  let composingText = false;
  let compositionRevision;
  let idleLayout=null;
  let typingPosition=null,typingTimer,spacingFrame=0;
  let lastTextInput=-Infinity;
  const fontQuietMs=140;
  let fontRefresh=null;
  function finishTyping(){
    if(typingPosition===null)return;
    clearTimeout(typingTimer);
    cancelAnimationFrame(spacingFrame);
    spacingFrame=0;
    typingPosition=null;
    schedule(true);
  }
  function deferTypingLayout(){
    if(!composingText&&!spacingFrame)spacingFrame=requestAnimationFrame(()=>{
      // A native arrow can move the caret before selectionchange arrives.
      // Read it before spacing decorations redraw the paragraph, as in layoutSteps.
      const view=editor.view;
      if(!composingText&&!view.composing&&typingPosition!==null&&view.hasFocus())view.domObserver.flush();
      spacingFrame=0;
      if(composingText||view.composing||typingPosition===null||editor.isDestroyed)return;
      if(!fontRefresh)return paragraphLayout.refreshTypingSpacing(typingPosition);
      // Keep TeX breaks and the caret current while typing into a stable page.
      const position=typingPosition,element=view.nodeDOM(position);
      if(!element||!plainParagraph(view.state.doc.nodeAt(position)))return finishTyping();
      paragraphLayout.layout(paragraphPreamble,position);
      const height=element.getBoundingClientRect().height/layoutScale(page);
      if(Math.abs(height-fontRefresh.height)>1/64)finishTyping();
    });
    clearTimeout(typingTimer);
    typingTimer=setTimeout(finishTyping,fontRefresh?fontQuietMs:1000);
  }
  editable.addEventListener('input',event=>{
    const {$from,$to}=editor.state.selection;
    if(engineProfile.engine==='lualatex'&&event.target===editable){
      lastTextInput=performance.now();
      if(fontRefresh&&typingPosition!==null)deferTypingLayout();
      return;
    }
    if(engineProfile.engine!=='xelatex'||mode!=='pages'||document.body.classList.contains('native-tex-hybrid')||
        event.target!==editable||!['insertText','insertCompositionText','deleteContentBackward','deleteContentForward'].includes(event.inputType)||
        $from.depth!==1||!$from.sameParent($to)||$from.parent.type.name!=='paragraph')return;
    // Inline formulas rely on the measured line height while editing prose.
    if(hasInlineMath($from.parent)){finishTyping();return;}
    typingPosition=$from.before();
    deferTypingLayout();
  },true);
  editor.on('destroy',()=>{clearTimeout(typingTimer);cancelAnimationFrame(spacingFrame);});
  editable.addEventListener('compositionstart', () => {
    compositionRevision=docRevision;
    composingText=true;
  }, true);
  function finishComposition(){
    if(!composingText)return;
    composingText = false;
    if(typingPosition!==null){deferTypingLayout();return;}
    // Switching input sources can end an empty composition. The current
    // page plan is still valid unless a layout was blocked during preedit.
    if(compositionRevision===docRevision&&!deferredLayout)return;
    if(longReport()&&editedPage!==null)schedule(true);
    else repaginate();
  }
  editable.addEventListener('compositionend',finishComposition,true);
  editable.addEventListener('focusout', event => {
    if (composingText && !editable.contains(event.relatedTarget)) finishComposition();
    if(!editable.contains(event.relatedTarget))finishTyping();
  });
  // An unbroken sheet of plain paragraphs already has the browser's normal
  // vertical flow. Shape the changed paragraphs and test the actual last
  // line against the paper. Splits and joins need no new page plan when
  // every line still fits, including the newly created empty paragraph.
  function updateParagraphInPlace() {
    const doc=editor.state.doc,previous=lastLayoutDoc;
    if(!singleSheet||!previous||doc===previous||!doc.sameMarkup(previous)||!doc.childCount||
        !document.body.classList.contains('native-tex-rich-edit')||editable.clientWidth!==singleSheet.width||
        editable.childElementCount!==doc.childCount)return false;
    if(profile.className==='ctexart' && (!doc.firstChild.sameMarkup(previous.firstChild)||
        Boolean(doc.firstChild.content.size)!==Boolean(previous.firstChild.content.size)))return false;
    const start=previous.content.findDiffStart(doc.content),end=previous.content.findDiffEnd(doc.content);
    if(start===null||!end)return false;
    const from=doc.resolve(start);
    const first=Math.min(from.index(0),doc.childCount-1);
    const overlap=Math.max(0,start-end.a,start-end.b);
    const last=Math.min(doc.resolve(Math.min(doc.content.size,end.b+overlap)).index(0),doc.childCount-1);
    let position=from.posAtIndex(first,0);
    for(let index=first;index<=last;index++){
      const node=doc.child(index),element=editor.view.nodeDOM(position);
      if(node.type.name!=='paragraph'||node.content.content.some(child=>!child.isText)||
          element!==editable.children[index]||element.tagName!=='P')return false;
      position+=node.nodeSize;
    }
    if(first===last)paragraphLayout.layout(paragraphPreamble,from.posAtIndex(first,0));
    else paragraphLayout.layout(paragraphPreamble);
    const bottom=(editable.lastElementChild.getBoundingClientRect().bottom-page.getBoundingClientRect().top)/layoutScale(page);
    if(bottom>singleSheet.bodyBottom)return false;
    if(doc.childCount!==previous.childCount)translations=Array(doc.childCount).fill(0);
    lastLayoutDoc=doc;
    settled=true;
    window.dispatchEvent(new CustomEvent('lineae-layout',{detail:{scope:'paragraph'}}));
    return true;
  }

  let displayContexts=new WeakMap(),displayPlacements=new WeakMap();
  function displayBox(element,zoom){
    const rect=element.getBoundingClientRect();
    const shadow=element.querySelector('math-field')?.shadowRoot;
    let first=null,last=null;
    const table=shadow?.querySelector('.ML__mtable');
    if(table){
      const column=[...table.children].find(child=>/col-align/.test(child.className||''));
      const list=column?.querySelector('.ML__vlist-t > .ML__vlist-r > .ML__vlist');
      if(list){
        const struts=[...list.children].map(row=>row.querySelector?.(':scope > .ML__pstrut')).filter(Boolean);
        if(struts.length){
          first=(struts[0].getBoundingClientRect().bottom-rect.top)/zoom;
          last=(struts.at(-1).getBoundingClientRect().bottom-rect.top)/zoom;
        }
      }
    }
    let ascent,depth;
    if(first===null){
      const strut=shadow?.querySelector('.ML__strut');
      if(strut){
        const top=strut.getBoundingClientRect();
        first=last=(top.bottom-rect.top)/zoom;
        // The hit area has a minimum height. Only the formula struts
        // contribute to TeX's baseline glue between adjacent displays.
        const bottom=shadow.querySelector('.ML__strut--bottom');
        ascent=top.height/zoom;
        depth=bottom?Math.max(0,(bottom.getBoundingClientRect().bottom-top.bottom)/zoom):0;
      }
    }
    const height=rect.height/zoom;
    if(first===null)return {head:height*.7,tail:height*.3,height};
    return {head:first,tail:Math.max(0,height-last),height,ascent,depth};
  }
  function xeTextBox(element){
    const style=getComputedStyle(element),line=parseFloat(style.lineHeight)||0,ascent=lineBoxAscent(element);
    return {head:ascent,tail:Math.max(0,line-ascent),line};
  }
  function xeInkBox(element){
    const style=getComputedStyle(element),line=parseFloat(style.lineHeight)||0;
    let text=element.textContent;
    if(element.querySelector('math-field,.math-drag-handle')){
      text='';
      const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
      for(let node=walker.nextNode();node;node=walker.nextNode()){
        if(!node.parentElement?.closest('math-field,.math-drag-handle'))text+=node.nodeValue;
      }
    }
    const ink=inkMetrics(text,style);
    return {h:(ink?.a??0)/(96/72.27),d:(ink?.d??0)/(96/72.27),B:line/(96/72.27)};
  }
  function texDisplayPlacement(element,context,zoom){
    const {previous,following,blankBefore=true,blankAfter=true,initialDisplay=false,kernelBracket=false,
      isEnv=false,envName='',previousPlacement=null}=context;
    const local=previous?.getAttribute('data-raw-source');
    const params=xeDisplayParameters([10,11,12].includes(profile.classSize)?profile.classSize:null,
      local?JSON.parse(local):'');
    const texPx=96/72.27,toPx=value=>value*texPx,toTex=value=>value/texPx;
    const stretch=profile.displayStretch??1;
    const amsLoaded=packageDeclarations(paragraphPreamble).some(pkg=>!pkg.opaque&&['amsmath','mathtools'].includes(pkg.name));
    // amsmath \spread@equation applies \openup\jot to the alignment rows.
    const openup=isEnv&&amsLoaded&&/^(?:align|alignat|flalign|gather|multline)\*?$/.test(envName)?3:0;
    const box=displayBox(element,zoom);
    const baseLine=toTex(parseFloat(getComputedStyle(element).lineHeight)||0);
    const hCur=toTex(box.head),dCur=toTex(box.tail);
    const rect=element.getBoundingClientRect();
    const field=element.querySelector('math-field');
    const formula=(field?.shadowRoot?.querySelector('.ML__base')??field)?.getBoundingClientRect();
    const linewidth=params.linewidth??rect.width/zoom;
    const right=previous?.tagName==='P'?finalLineRight(previous):null;
    const em=parseFloat(getComputedStyle(element).fontSize)||16;
    // shortcut: MathLive provides approximate display width, use XeTeX box coordinates when available.
    const indent=(linewidth-(formula?.width??rect.width)/zoom)/2;
    const leftNumber=element.querySelector('.math-equation-numbers')?.style.left;
    const shortLine=()=>!leftNumber&&!displayEnvironment(element.dataset.latex??'')&&
      (right===null||indent>(right-rect.left)/zoom+2*em);
    const isHeading=previous&&/^H[1-3]$/.test(previous.tagName);
    const prevIsDisplay=Boolean(previous?.matches?.('.math-display'));
    const prevIsP=previous?.tagName==='P';
    let short;
    if(isEnv)short=false;
    else if(isHeading)short=true;
    else if(prevIsP)short=blankBefore||shortLine();
    else if(!previous)short=kernelBracket?false:shortLine();
    else short=true;
    const skip=short?'short':'long';
    const paramsAbove=short?params.abovedisplayshortskip:params.abovedisplayskip;
    const paramsBelow=short?params.belowdisplayshortskip:params.belowdisplayskip;
    const legacyAbove=paramsAbove===null?null:paramsAbove*stretch;
    const legacyBelow=paramsBelow===null?null:paramsBelow*stretch;
    if(legacyAbove===null||legacyBelow===null){
      const aboveTe=(short?toTex(params.abovedisplayshortskip??0):toTex(params.abovedisplayskip??0)*stretch-openup);
      const belowTe=short?toTex(params.belowdisplayshortskip??0)*stretch:toTex(params.belowdisplayskip??0)*stretch;
      return {skip,legacyAbove,legacyBelow,aboveSkip:aboveTe,belowSkip:belowTe,gapBefore:null,gapAfter:null};
    }
    const aboveSkip=toTex(paramsAbove)*stretch-openup;
    const belowSkip=toTex(paramsBelow)*stretch;
    const parskip=toTex(profile.parskipPx??0);
    const glue=(B,d,h,lineskip,limit)=>B-d-h>=limit?B-d-h:lineskip;
    const envLine=openup?{B:baseLine+openup,lineskip:1+openup,limit:openup}:
      {B:baseLine,lineskip:1,limit:0};
    let gapBefore=null;
    if(!previous){
      // A class-level display at the very top still starts below \topskip.
      // amsmath alignment environments add \abovedisplayskip and \openup\jot
      // before their first row; ordinary equation/\[ displays only \topskip.
      const topSkipPx=(profile.classSize??10)*texPx;
      gapBefore=isEnv?(openup?topSkipPx+paramsAbove*stretch+toPx(openup):topSkipPx):null;
    }else if(isHeading){
      const domPrev=xeTextBox(previous),ink=xeInkBox(previous),style=getComputedStyle(previous);
      const parskipExtra=['section','subsection','subsubsection'].includes(previous.dataset.headingCommand)?
        (profile.parskipPx??0):0;
      // \@startsection's after skip and parskip, then the display skip. The
      // interline glue uses the alignment's openup-adjusted baseline skip.
      const after=toTex((parseFloat(style.marginBottom)||0)+parskipExtra);
      const G=glue(envLine.B,ink.d,hCur,envLine.lineskip,envLine.limit);
      const delta=ink.d+after+aboveSkip+G+hCur;
      gapBefore=toPx(delta)-domPrev.tail-box.head;
    }else if(prevIsP){
      const domPrev=xeTextBox(previous),ink=xeInkBox(previous);
      const B=domPrev.line/texPx||baseLine;
      if(!blankBefore){
        const G=glue(envLine.B,ink.d,hCur,envLine.lineskip,envLine.limit);
        const delta=ink.d+aboveSkip+G+hCur;
        gapBefore=toPx(delta)-domPrev.tail-box.head;
      }else{
        // A display entered after a blank line starts with an empty paragraph
        // line (width 0), so the short skip applies and the empty box shares
        // the page's interline glue with the display.
        const G1=glue(B,ink.d,0,1,0);
        const G2=glue(envLine.B,0,hCur,envLine.lineskip,envLine.limit);
        const delta=ink.d+parskip+G1+aboveSkip+G2+hCur;
        gapBefore=toPx(delta)-domPrev.tail-box.head;
      }
    }else if(prevIsDisplay){
      const prevBox=displayBox(previous,zoom),dPrev=toTex(prevBox.depth??prevBox.tail);
      const ascent=toTex(box.ascent??box.head);
      const belowPrev=previousPlacement?.belowSkip??belowSkip;
      const B=baseLine;
      if(!blankBefore){
        const G=glue(envLine.B,dPrev,ascent,envLine.lineskip,envLine.limit);
        const delta=dPrev+belowPrev+G+ascent;
        gapBefore=toPx(delta)-prevBox.tail-box.head;
      }else{
        const G1=glue(B,dPrev,0,1,0);
        const G2=glue(envLine.B,0,ascent,envLine.lineskip,envLine.limit);
        const delta=dPrev+belowPrev+parskip+G1+aboveSkip+G2+ascent;
        gapBefore=toPx(delta)-prevBox.tail-box.head;
      }
    }else{
      gapBefore=null;
    }
    let gapAfter=null;
    if(following){
      if(following.matches('.math-display')){
        gapAfter=0;
      }else if(following.tagName==='P'){
        const domNext=xeTextBox(following),ink=xeInkBox(following);
        const B=domNext.line/texPx||baseLine;
        const G=glue(B,dCur,ink.h,1,0);
        const delta=dCur+belowSkip+(blankAfter?parskip:0)+G+ink.h;
        gapAfter=toPx(delta)-box.tail-domNext.head;
      }else if(/^H[1-3]$/.test(following.tagName)){
        const domNext=xeTextBox(following),ink=xeInkBox(following),style=getComputedStyle(following);
        const before=toTex(parseFloat(style.marginTop)||0);
        const B=domNext.line/texPx;
        const G=glue(B,dCur,ink.h,1,0);
        const delta=dCur+before+parskip+G+ink.h;
        gapAfter=toPx(delta)-box.tail-domNext.head;
      }
    }
    return {skip,legacyAbove,legacyBelow,aboveSkip,belowSkip,gapBefore,gapAfter};
  }

  function updateCachedParagraph(edit){
    if(!edit||!incremental||editable.clientWidth!==incremental.width||
        page.hasAttribute('data-pagination-full')||editor.state.doc.nodeAt(edit.position)!==edit.node)return false;
    const {position,node,measurement}=edit;
    const element=editor.view.nodeDOM(position);
    if(!measurement||measurement.fragmented||!element?.matches('p,h1,h2,h3')||
        element.querySelector('.pagination-line-break,.pagination-line-shift'))return false;
    if(node.type.name==='paragraph')paragraphLayout.layout(paragraphPreamble,position);
    const zoom=layoutScale(page);
    const height=element.getBoundingClientRect().height/zoom;
    if(Math.abs(height-measurement.block.height)>1/64)return false;
    if(measurement.display){
      const {display,preceding}=measurement;
      if(display!==element.nextElementSibling)return false;
      const context=displayContexts.get(display);
      const placement=texDisplayPlacement(display,context?{...context,previous:element}:{
        previous:element,following:display.nextElementSibling,isEnv:Boolean(displayEnvironment(display.dataset.latex??'')),
        envName:displayEnvironment(display.dataset.latex??'')||''},zoom);
      const expectedStart=placement.gapBefore!==null?placement.gapBefore:placement.legacyAbove;
      const expectedEnd=placement.gapAfter!==null?placement.gapAfter:placement.legacyBelow;
      const sameMargin=(actual,expected)=>expected===null?actual==='':Math.abs(parseFloat(actual)-expected)<=1/64;
      if(placement.skip!==display.dataset.displaySkip||!sameMargin(display.style.marginBlockStart,expectedStart)||
          !sameMargin(display.style.marginBlockEnd,expectedEnd))return false;
    }
    blockMeasurements.set(node,measurement);
    dirty=dirty.filter(entry=>entry!==edit);
    if(!dirty.length){editedPage=null;editedViewport=null;pendingPages=null;scheduleSheetWindow();}
    lastLayoutDoc=editor.state.doc;
    settled=true;
    if(work)work.measured++;
    if(node.type.name==='heading'){
      renderSheets(sheetCount,layoutEvidence?.geometry);
      if(work&&layoutEvidence){
        const text=element.textContent,index=[...editable.querySelectorAll('h1,h2,h3')].indexOf(element);
        layoutEvidence.headings[index][0]=text;
        // Evidence compares whole documents; paint every sheet instead of the
        // viewport window so cached and full probes cannot observe different
        // placeholder furniture.
        renderSheetWindow(true,true);
        layoutEvidence.sheets=furnitureSnapshot();
      }
    }
    probe(layoutEvidence);
    window.dispatchEvent(new CustomEvent('lineae-layout',{detail:{scope:'paragraph'}}));
    if(dirty.length)schedule();
    return true;
  }
  function layout(background=false) {
    if(compiledLayout.active()){frame=0;return;}
    if(typingPosition!==null){frame=0;return;}
    const steps=layoutSteps(background===true);
    const revision=docRevision,epoch=layoutEpoch;
    const job={
      current:()=>revision===docRevision&&epoch===layoutEpoch&&!compiledLayout.active(),
      waiting:false,
      advance(finish=false){
        if(projection!==job||!job.current())return;
        if(job.waiting&&!finish&&(composingText||editor.view.composing)){
          requestAnimationFrame(()=>job.advance());
          return;
        }
        job.waiting=false;
        do{
          if(steps.next().done){if(projection===job)projection=null;return;}
        }while(finish);
        job.waiting=true;
        requestAnimationFrame(()=>job.advance());
      },
    };
    projection=job;
    job.advance();
  }

  function* layoutSteps(background, wrapPlacement=null) {
    const kernelLayout=isUnicodeLatex(engineProfile.engine);
    frame = 0;
    if (composingText || editor.view.composing || !editable.isConnected || !page.getClientRects().length) {
      deferredLayout = true;
      return;
    }
    deferredLayout = false;
    work = page.hasAttribute('data-pagination-probe') ? {measured:0,planned:[],full:0,sheets:0,furniture:0} : null;
    // Match the full pass: read pending DOM input before choosing the Lua
    // paragraph, so its decorations cannot restore a stale caret.
    if(dirty.length&&engineProfile.engine==='lualatex'&&editor.view.hasFocus())editor.view.domObserver.flush();
    const edit=dirty.find(entry=>!offscreenEdit(entry))??dirty[0];
    if(updateCachedParagraph(edit))return;
    const local=dirty.length===1&&incremental?.partition&&editable.clientWidth===incremental.width&&
      !page.hasAttribute('data-pagination-full')&&editor.state.doc.nodeAt(edit.position)===edit.node?edit:null;
    const focused=!wrapPlacement&&!local&&natural&&editable.clientWidth===natural.width&&!compactPageSpace&&
      !page.hasAttribute('data-pagination-full')?editedParagraph(editor.state.doc,natural.doc):null;
    if(!background&&editedPage!==null&&longReport()&&!page.hasAttribute('data-pagination-full')){
      pendingPages??={from:editedPage,...editedViewport};
      pendingPages.from=Math.min(pendingPages.from,editedPage);
      scheduleSheetWindow();
      schedule(true,true);
      return;
    }
    if(work)work.reason=local?null:fallbackReason??(dirty.length?'changed-geometry':incremental?'no-local-edit':'unsafe-context');
    fallbackReason=null;
    dirty=[];
    updateKernelPictures(editable,pictureUnit);
    updateSavedBoxes(editable,engineProfile.engine==='xelatex'?paragraphPreamble:null);
    const environmentRules=kernelLayout?localEnvironmentRules(editable,paragraphPreamble,profile):'';
    if(environmentStyle.textContent!==environmentRules)environmentStyle.textContent=environmentRules;
    window.dispatchEvent(new Event('lineae-before-layout'));
    // Arrow keys, mouse selection and the IME can move the DOM caret before
    // selectionchange runs. A decoration transaction would otherwise restore
    // the previous model selection while it redraws the paragraph.
    if (editor.view.hasFocus()) editor.view.domObserver.flush();
    if(updateParagraphInPlace())return;
    singleSheet=null;
    // Measuring removes the page's reserved height, which briefly shrinks the
    // scrollable document. While scrolled down the browser clamps scrollY to
    // that smaller height and never restores it, so the page jumped whenever a
    // layout pass ran (for example after inserting a table row). Remember the
    // visible position and put it back before the next paint.
    const preserveScrollX = viewport.scrollLeft;
    const preserveScrollY = viewport.scrollTop;
    // A small change in formula height can move the entire display across a
    // page break. Keep the visible, focused field at its previous screen Y.
    const field = document.activeElement;
    let anchor;
    if (mode === 'pages' && field?.matches('.math-display math-field') && editable.contains(field)) {
      const top = field.getBoundingClientRect().top, scale = field.lineaePointerScale();
      const bounds = viewport.getBoundingClientRect();
      if (top * scale >= bounds.top && top * scale < bounds.bottom)
        anchor = {top, scale, sheet:paperIndex(top)};
    }
    const restoreScroll = () => {
      if (anchor && document.activeElement === field) {
        const top = field.getBoundingClientRect().top;
        if (paperIndex(top) !== anchor.sheet) {
          viewport.scrollTo(preserveScrollX, viewport.scrollTop + (top - anchor.top) * anchor.scale);
          return;
        }
      }
      // A shorter sheet can clamp a positive offset, but cannot clamp zero.
      // Reading scrollTop after publishing the new plan would synchronously
      // lay out every page again on the very first frame of a manuscript.
      if (preserveScrollX===0 && preserveScrollY===0) return;
      if (viewport.scrollLeft !== preserveScrollX || viewport.scrollTop !== preserveScrollY) {
        viewport.scrollTo(preserveScrollX, preserveScrollY);
      }
    };
    if (editor.state.doc !== lastLayoutDoc) {
      layoutPass = 0;
      settled = false;
    }
    layoutPass += 1;
    const emptyMeta = !meta.textContent.trim();
    if(meta.dataset.empty!==String(emptyMeta))meta.dataset.empty=String(emptyMeta);
    const hiddenMeta = engineProfile.engine==='xelatex'&&!maketitle;
    if(meta.dataset.hidden!==String(hiddenMeta))meta.dataset.hidden=String(hiddenMeta);
    if(page.dataset.pagination!==mode)page.dataset.pagination=mode;
    if (mode === 'flow') {
      layoutFlow();
      restoreScroll();
      return;
    }
    if(work&&!local)work.full++;
    setPaginationRules('');
    translations = [];
    delete page.dataset.columnShipout;
    page.dataset.paginationMeasuring = '';
    // Measure from the unpaginated geometry so repeated layouts converge.
    // Keep the outer page stack until the new plan is ready. Collapsing it here
    // clamps the viewport scroll while measuring an overflowing tabular.
    clearHeaderClones();
    if(!sheetCount)ensureSheets(1);

    const {elements,selectors}=documentLayoutBlocks(editable);
    // Hidden layout commands (\maketitle, ...) have no box; a display:none
    // element reports top 0 and must not seed the page translation with a
    // negative offset that shifts every visible block.
    const children=[],blockSelectors=[];
    elements.forEach((element,index)=>{
      if(engineProfile.engine==='lualatex'&&element.hasAttribute('data-layout-command'))return;
      if(element.matches('[data-layout-command],[data-raw-zero-candidate],[data-savebox-declaration]')&&getComputedStyle(element).display==='none')return;
      if(kernelLayout&&element.matches('[data-raw-comment]')&&getComputedStyle(element).display==='none')return;
      children.push(element);blockSelectors.push(selectors[index]);
    });
    const isTitlePageEnvironment=element=>kernelLayout&&element.matches(
      '[data-latex-environment="titlepage"],[data-latex-environment="titlingpage"]');
    const firstTitlePage=Boolean(children.length&&isTitlePageEnvironment(children[0]));
    // article/extarticle default \maketitle stays on the following body page;
    // report/book/extbook and the titlepage option use the class titlepage
    // branch. titlingpage and the standard titlepage environment always take
    // their own page, independent of that option.
    const separateTitlePage=firstTitlePage||(Boolean(maketitle)&&Boolean(profile.titlepageEnabled));
    const baseRules=[];
    let titleBodyAdjustment=null;
    if(kernelLayout&&!profile.fonts.serif&&editable.querySelector('table [data-smallcaps]'))
      baseRules.push('.document-page .ProseMirror table [data-smallcaps]{font-family:"Latin Modern Roman Caps",var(--tex-cjk-font-family),serif;font-variant:normal!important}');
    if(kernelLayout&&maketitle&&!profile.titlepageEnabled&&
       profile.rawClassName==='article'&&!profile.pageLayout.twocolumn){
      const meta=page.querySelector(':scope > #document-meta');
      const title=meta?.querySelector('.doc-title');
      if(title?.textContent.trim()){
        // article.cls starts with \null (topskip), 2em and a \LARGE line.
        const sizes=namedFontSizes(paragraphPreamble),texPx=96/72.27;
        const baseline=Number(profile.classSize)+2*sizes.normalsize+sizes.baselines.LARGE;
        baseRules.push('.document-page > #document-meta{margin-top:'+
          (baseline*texPx-lineBoxAscent(title))+'px}');
        // \@maketitle's author tabular and date line follow TeX hbox
        // heights and inferred \lineskip/\baselineskip glue, not CSS line boxes.
        const author=meta.querySelector('.doc-author'),date=meta.querySelector('.doc-date');
        const zoom=layoutScale(page);
        const single=el=>el&&Math.abs(el.getBoundingClientRect().height/zoom-
          parseFloat(getComputedStyle(el).lineHeight))<.5;
        const ink=el=>{
          const measured=inkMetrics(el.textContent,getComputedStyle(el));
          return measured?{a:measured.a/texPx,d:measured.d/texPx}:{a:0,d:0};
        };
        if(single(title)&&single(author)){
          const paragraph=children[0];
          const center=listBaseGeometry?.depths?.[0];
          const plainBody=paragraph?.matches('p')&&!paragraph.childElementCount&&Boolean(paragraph.textContent.trim());
          const titleSource=plainBody&&center&&!profile.parskipPx&&!profile.setspace?.loaded&&sizes.linespread===1&&
            !packageDeclarations(paragraphPreamble).some(pkg=>pkg.name==='authblk')
            ?nativeTitleSource(paragraphPreamble+layoutBody+'\n\\end{document}\n',{allowBody:true}):null;
          const stockTitle=titleSource?.make!=null&&Object.values(titleSource.fields).every(
            field=>field?.value==='\\today'||literalTitleValue(field?.value)!==null)&&
            (Object.values(titleSource.fields).some(field=>field?.commandFrom!==undefined)||
             !layoutBody.slice(0,titleSource.make-paragraphPreamble.length).replace(/%[^\r\n]*/g,'').trim());
          const authorInk=ink(author);
          const titleD=Math.max(ink(title).d,0);
          // A truly empty tabular contributes a zero-sized line in article.cls.
          const hasAuthorBox=!stockTitle||Boolean(author.textContent.trim());
          const authorH=hasAuthorBox?Math.max(authorInk.a,.7*sizes.baselines.large):0;
          const authorD=hasAuthorBox?Math.max(authorInk.d,.3*sizes.baselines.large):0;
          const authorGlue=sizes.baselines.large-titleD-authorH<0
            ?.5*sizes.large:sizes.baselines.large-titleD-authorH;
          const titleToAuthor=titleD+1.5*sizes.normalsize+authorGlue+authorH;
          const authorStyle=getComputedStyle(author),titleStyle=getComputedStyle(title);
          baseRules.push('.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) > #document-meta .doc-author{margin-top:'+
            (titleToAuthor*texPx+lineBoxAscent(title)-parseFloat(titleStyle.lineHeight)-
              lineBoxAscent(author)).toFixed(4)+'px}');
          const dateText=date?.textContent.trim();
          const singleDate=Boolean(dateText&&single(date));
          if(singleDate){
            const dateH=Math.max(ink(date).a,0);
            const dateGlue=sizes.baselines.normalsize-authorD-dateH<0
              ?1:sizes.baselines.normalsize-authorD-dateH;
            const authorToDate=authorD+sizes.normalsize+dateGlue+dateH;
            baseRules.push('.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) > #document-meta .doc-date{margin-top:'+
              (authorToDate*texPx-parseFloat(authorStyle.lineHeight)-lineBoxAscent(date)+
                lineBoxAscent(author)).toFixed(4)+'px}');
          }
          if(stockTitle&&(!dateText||singleDate)){
            // Leaving center adds the list skips, then \@maketitle adds 1.5em.
            // The first normal paragraph still receives interline glue.
            titleBodyAdjustment={meta,paragraph,lastLine:singleDate?date:author,
              gap:center.topsep+center.partopsep+(1.5*sizes.normalsize+sizes.baselines.normalsize)*texPx};
          }
        }
      }
    }else if(kernelLayout&&maketitle&&profile.rawClassName==='amsart'&&!profile.titlepageEnabled){
      const title=meta.querySelector('.doc-title'),author=meta.querySelector('.doc-author');
      if(title?.textContent.trim()){
        const sizes=namedFontSizes(paragraphPreamble),texPx=96/72.27;
        const selector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) > #document-meta';
        const authorFont=profile.fonts.serif?'inherit':'var(--tex-optical-'+sizes.footnotesize+',inherit)';
        baseRules.push(selector+'{text-rendering:geometricPrecision}'+
          selector+' .doc-title{font-size:'+sizes.normalsize*texPx+'px;line-height:'+14*texPx+
          'px;font-weight:700;text-transform:uppercase}'+
          selector+' .doc-author{font-size:'+sizes.footnotesize*texPx+'px;line-height:'+
          sizes.baselines.footnotesize*texPx+'px;font-family:'+authorFont+';text-transform:uppercase}'+
          selector+' math-field{text-transform:none}');
        setPaginationRules(baseRules.join('\n'));
        const titleAscent=lineBoxAscent(title,title.textContent.toUpperCase());
        // amsart uses a 42pt topskip, 14pt title lines and a 30pt
        // baseline interval from the last title line to the first author.
        baseRules.push(selector+'{margin-top:'+(42*texPx-titleAscent)+'px}');
        if(author?.textContent.trim()){
          const authorAscent=lineBoxAscent(author,author.textContent.toUpperCase());
          baseRules.push(selector+' .doc-author{margin-top:'+(16*texPx+titleAscent-authorAscent)+'px}');
          const abstract=children[0];
          const paragraph=abstract?.matches('blockquote[data-latex-environment="abstract"]')&&
            abstract.querySelector(':scope > p');
          if(paragraph&&!profile.fonts.serif&&meta.querySelector('.doc-date')?.hidden){
            const style=getComputedStyle(paragraph);
            const label=abstract.dataset.abstractName??'Abstract';
            const caps=inkMetrics(label+'.',{
              fontStyle:'normal',fontWeight:'400',fontSize:style.fontSize,fontFamily:'Latin Modern Roman Caps',
            });
            const height=Math.max(caps?.a??0,inkMetrics(paragraph.textContent.slice(0,84),style)?.a??0);
            // The abstract is a vtop. Its first line follows the 20pt
            // inter-block gap, the Small list topsep and the line's ink height.
            const smallBaseline=Number(profile.abstractLayout.baseline)*texPx;
            const lead=Number(sizes.baselines.footnotesize)*texPx-authorAscent;
            const gap=20*texPx+.175*smallBaseline+height-lineBoxAscent(paragraph)-lead;
            const after=34*texPx-Number(sizes.baselines.normalsize)*texPx+.175*smallBaseline;
            baseRules.push(selector+'{margin-bottom:0}'+
              '.document-page:is([data-engine="xelatex"],[data-engine="lualatex"])[data-abstract-kind="ams"] .ProseMirror > '+
              blockSelectors[0]+'[data-latex-environment="abstract"]{margin-top:'+gap+'px;padding-bottom:'+after+'px}');
          }
        }
      }
    }
    // parskip's \@starttoc patch adds \parskip before the TOC and uses
    // \parskip@tocskip between entries (0pt unless the option was given).
    if(kernelLayout&&profile.parskipPx>0){
      baseRules.push('.document-page .ProseMirror .toc-block{margin-block-start:calc(.6em + '+
        profile.parskipPx.toFixed(4)+'px)}');
      if(profile.parskipTocPx>0)baseRules.push('.document-page .ProseMirror .toc-block .toc-entry{padding-top:'+
        profile.parskipTocPx.toFixed(4)+'px}');
    }
    // setspace resets \baselinestretch inside floats, captions and footnotes.
    if(kernelLayout&&profile.setspace?.loaded&&profile.setspace.factor!==1){
      const single=setspaceBaseline(paragraphPreamble,profile,1);
      if(single!==null)baseRules.push('.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror '+
        ':is(.document-image,.table-caption-widget,.tableWrapper,.footnote-node)'+
        '{--tex-line-height:'+single+'pt;line-height:'+single+'pt}');
    }
    let listLayouts=null;
    const doubleColumn=kernelLayout&&profile.pageLayout.twocolumn&&profile.classSizeAuthoritative;
    const multicolZoom=layoutScale(page);
    let multicolTextWidth;
    const multicolEmPx=parseFloat(getComputedStyle(editable).fontSize)||10*96/72.27;
    const multicolConfig=readMulticolumnConfiguration(paragraphPreamble,{emPx:multicolEmPx});
    const multicolBlocks=new Map();
    const multicolSelector=index=>'.document-page .ProseMirror > '+blockSelectors[index];
    children.forEach((element,index)=>{
      if(!element.matches?.('[data-multicol]'))return;
      let source='';
      try{source=JSON.parse(element.dataset.multicolumnSource??'null')?.source??'';}catch{}
      const at=source?layoutBody.indexOf(source):-1;
      const config=at>=0
        ?readMulticolumnConfiguration(paragraphPreamble+'\n'+layoutBody.slice(0,at),{emPx:multicolEmPx})
        :multicolConfig;
      const count=Math.max(1,Number(element.dataset.multicolCount??element.dataset.multicol)||2);
      // The class measure can still be the article default after geometry
      // has resized the editor. Measure once, before applying column styles.
      multicolTextWidth??=editable.getBoundingClientRect().width/multicolZoom
        ||profile.pageLayout?.textWidth*96/72.27||1;
      const columnWidth=Math.max(1,(multicolTextWidth-(count-1)*config.px.columnsep)/count);
      const override=element.dataset.multicolumnPremulticols??null;
      const wide=':is([data-float-environment$="*"],[data-float-starred="true"],.tableWrapper:has(table[data-float-environment$="*"]))';
      baseRules.push(multicolSelector(index)+' > :is('+wide+',.table-caption-widget:has(+ '+wide+')){width:var(--multicol-text-width);max-width:none}');
      multicolBlocks.set(element,{index,count,columnWidth,config,
        starred:element.hasAttribute('data-multicol-starred'),override});
      baseRules.push(multicolSelector(index)+'{--multicol-text-width:'+multicolTextWidth+
        'px;--multicol-column-width:'+columnWidth+'px;box-sizing:content-box;width:'+columnWidth+
        'px;padding-right:'+(multicolTextWidth-columnWidth)+'px;max-width:none;margin-inline-end:0}');
    });
    const wraps=children.filter(element=>element.matches('.document-image[data-wrap="true"]'));
    const movableFigure=wraps[0],movableIndex=children.indexOf(movableFigure);
    const movableGraphic=movableFigure?.querySelector(':scope > .document-fixed-rule, :scope > .document-image-frame img');
    // Resolve a single movable box against the unwrapped paragraph boundaries.
    // A box anchored by parshape contributes no vertical material there.
    const movableWrap=kernelLayout&&!doubleColumn&&(page.dataset.globalColumns??'1')==='1'&&
      !maketitle&&profile.rawClassName==='article'&&
      wraps.length===1&&movableFigure.matches('[data-wrap-kind="wrapfigure"][data-wrap-movable="true"]:not([data-caption-position="above"])')&&
      (movableGraphic?.matches('.document-fixed-rule')||movableFigure.dataset.resourceState==='ready'&&movableGraphic?.naturalWidth>0)&&
      children.length>movableIndex+1&&
      children.every((element,index)=>element.parentElement===editable&&
        (element===movableFigure||element.matches('p:not([data-align])')&&element.textContent.trim()||
          index<movableIndex&&element.matches('h1,h2,h3,.page-break,[data-page-break]')))&&
      !editable.querySelector('[data-footnote],[dir="rtl"]')&&
      !/\\(?:parskip|pagegoal|enlargethispage|hangindent|parshape|topskip|bigskipamount|widowpenalt(?:y|ies)|clubpenalt(?:y|ies))\b/
        .test(paragraphPreamble+'\n'+layoutBody)
      ? {figure:movableFigure,...wrapPlacement}:null;
    if(movableWrap){
      const selector='.document-page .ProseMirror > '+blockSelectors[movableIndex];
      baseRules.push('.document-page .ProseMirror{text-rendering:geometricPrecision}'+
        selector+'{position:absolute;top:0;right:0;left:auto;margin-block:0!important}'+
        selector+'[data-wrap-resolved-side="left"]{left:0;right:auto}');
    }
    const fixedTableCaption=element=>element?.matches('.table-caption-widget[data-placement="H"]') &&
      element.nextElementSibling?.matches('.tableWrapper:has(> table[data-booktabs][data-table-font-size]:not([data-table-font-size=""]))');
    const singleFixedTableCaption=element=>fixedTableCaption(element)&&element.dataset.captionStyle==='single';
    const fixedFigure=element=>element?.matches('.document-image[data-figure="true"][data-placement="H"],.document-subfigures[data-placement="H"]');
    if(kernelLayout)children.forEach((element,index)=>{
      if(!fixedFigure(element))return;
      // float.sty uses \intextsep on both sides of H, including 14pt at 12pt.
      const selector='.document-page .ProseMirror > '+blockSelectors[index];
      baseRules.push(selector+'[data-placement="H"]{margin-block:var(--table-caption-intextsep)}');
      // CSS collapses adjacent vertical margins. TeX retains both skips.
      if(fixedFigure(children[index-1]))
        baseRules.push(selector+'[data-placement="H"]{margin-block-start:calc(2 * var(--table-caption-intextsep))}');
      // A nested center around the graphic is a trivlist, unlike \centering.
      if(/\\begin\{center\}\s*\\includegraphics\b[\s\S]*?\\end\{center\}/.test(element.dataset.figureSource)){
        // Keep the list skips inside the float and separate from caption skips.
        baseRules.push(selector+'{display:flex;flex-direction:column;align-items:center}'+
          selector+' > .document-image-frame{margin-block:calc(var(--list-topsep-1) + var(--list-partopsep-1))}');
      }
    });
    const elasticTables=kernelLayout&&profile.rawClassName==='article'&&
      profile.classSizeAuthoritative&&!profile.setspace?.loaded&&!doubleColumn&&
      !wraps.length&&children.some(element=>fixedTableCaption(element)||fixedFigure(element))&&
      !/(?:\\intextsep\b|\\(?:above|below)display(?:short)?skip\b)/.test(paragraphPreamble+'\n'+layoutBody);
    // shortcut: reuse only the simple one-column flow, extend when other blocks expose their geometry dependencies.
    const luaFlow=engineProfile.engine==='lualatex'&&!maketitle&&!profile.titleStyles&&
      !document.body.classList.contains('native-tex-rich-edit')&&children.length===editor.state.doc.childCount&&
      children.every(element=>element.matches('p,h1,h2,h3,.page-break,[data-page-break]'));
    const cacheable=!movableWrap&&(engineProfile.engine==='xelatex'||luaFlow)&&!doubleColumn&&!compactPageSpace&&
      (page.dataset.globalColumns??'1')==='1'&&
      !document.body.classList.contains('native-tex-hybrid')&&!page.hasAttribute('data-project-folding')&&
      children.every(element=>element.parentElement===editable&&element.matches(
        'p,h1,h2,h3,.math-display,.page-break,[data-page-break],.table-caption-widget,'+
        '.document-image:not([data-subfigure="true"]),'+
        '.tableWrapper:has(>table:is([data-atomic-tabular],[data-tabularx],[data-tblr],[data-column-layout]):not([data-longtable]))'));
    const focusElement=focused&&editor.view.nodeDOM(focused.position);
    const focusIndex=focusElement?children.indexOf(focusElement):-1;
    const nextDisplay=children[focusIndex+1]?.matches('.math-display');
    // A display's below skip contributes to the next display's above gap.
    // Recompute the flow when a paragraph edit can change that shared gap.
    const displayChain=nextDisplay&&children[focusIndex+2]?.matches('.math-display');
    const reuse=cacheable&&!displayChain&&focusIndex>=0&&!(focusIndex===0&&profile.className==='ctexart')&&
      !children.slice(Math.max(0,focusIndex-1),focusIndex+2).some(element=>
        element.matches('.table-caption-widget[data-placement="H"],.tableWrapper:has(>table[data-placement="H"])'))&&
      children.length===natural.children.length&&children.every((element,index)=>index===focusIndex||element===natural.children[index]);
    const resized=reuse?new Set([editable,focusElement]):null;
    const trackPageBreaks=()=>editable.querySelectorAll('.pagination-line-break').forEach(gap=>{
      const paragraph=gap.closest('p');
      if(paragraph)resized.add(paragraph);
    });
    if(reuse)trackPageBreaks();
    if(reuse)baseRules.push(...natural.rules);
    const columnStride=doubleColumn?(profile.pageLayout.columnWidth+profile.pageLayout.columnSep)*96/72.27:0;
    if(doubleColumn){
      const width=(profile.pageLayout.textWidth*96/72.27)+'px';
      const column=(profile.pageLayout.columnWidth*96/72.27)+'px';
      baseRules.push('.document-page .ProseMirror{width:'+column+'}'+
        '.document-page .ProseMirror > :is([data-float-environment="figure*"],[data-float-environment="sidewaysfigure*"],[data-float-environment="SCfigure*"],blockquote[data-latex-environment="algorithm*"],blockquote[data-float-starred="true"],.table-caption-widget:has(+.tableWrapper > table:is([data-float-environment="table*"],[data-float-environment="sidewaystable*"],[data-float-environment="SCtable*"]))){width:'+width+';max-width:none;margin-inline:0}'+
        '.document-page .ProseMirror > .tableWrapper:has(>table:is([data-float-environment="table*"],[data-float-environment="sidewaystable*"],[data-float-environment="SCtable*"])){width:'+width+';max-width:none;margin-inline:0}'+
        '.document-page .ProseMirror > .tableWrapper:has(>table:is([data-float-environment="table*"],[data-float-environment="sidewaystable*"],[data-float-environment="SCtable*"])) > table:is([data-float-centered],[data-table-align="center"]){margin-inline:auto}');
    }
    // \@maketitle's trailing skip and the \tableofcontents \section* heading
    // are separate TeX skips; CSS margin collapsing between #document-meta and
    // .toc-block keeps only the larger one. Restore the missing 2.1em so the
    // date鈫掔洰褰?distance matches XeLaTeX (56.251pt at 12pt).
    const metaBlock=maketitle&&children[0]?.matches('.toc-block')?page.querySelector(':scope > #document-meta'):null;
    if(metaBlock&&metaBlock.dataset.empty!=='true'&&metaBlock.textContent.trim()){
      baseRules.push('.document-page > #document-meta{padding-bottom:calc(2.1em + .375pt)}');
    }
    // TeX places the first ordinary line at topskip. Measure Chromium's
    // line-box ascent with the loaded font before positioning that line.
    const first=children[0];
    if(!reuse&&first?.matches('p') && first.textContent && !first.querySelector('math-field,img,br') &&
       profile.className==='ctexart'){
      const ascent=lineBoxAscent(first);
      const options=/\\documentclass\s*\[([^\]]*)\]/.exec(paragraphPreamble)?.[1]??'';
      const size=Number(/(?:^|,)\s*(10|11|12)pt\s*(?:,|$)/.exec(options)?.[1]??10);
      const delta=size*96/72.27-ascent;
      baseRules.push('.document-page .ProseMirror > '+blockSelectors[0]+'{margin-block-start:'+delta+'px}');
    }
    let tocMetaAdjustment=null;
    if(kernelLayout){
      const lineLead=element=>{
        const lineHeight=parseFloat(getComputedStyle(element).lineHeight);
        return (Number.isFinite(lineHeight)?lineHeight:0)-lineBoxAscent(element);
      };
      const listParagraphs=list=>[...list.querySelectorAll(':scope > li > p, :scope > dd > p')];
      const firstLineLead=block=>{
        if(block.matches('.toc-block')){
          const title=block.querySelector('.toc-title');
          if(!title)return null;
          const style=getComputedStyle(title);
          return (parseFloat(style.lineHeight)||0)-lineBoxAscent(title);
        }
        if(!block.matches('p,ul,ol,dl'))return null;
        const p=block.matches('p')?block:listParagraphs(block)[0]??block.querySelector('p');
        return p?lineLead(p):null;
      };
      const lastLineLead=block=>{
        if(block.matches('.toc-block')){
          const entry=[...block.querySelectorAll(':scope > .toc-entry')].at(-1);
          if(!entry)return firstLineLead(block);
          const text=entry.querySelector('.toc-entry-text')??entry;
          const style=getComputedStyle(text);
          return (parseFloat(style.lineHeight)||0)-lineBoxAscent(text);
        }
        if(profile.rawClassName==='amsart'&&block.matches('blockquote[data-latex-environment="abstract"]')){
          const paragraph=[...block.querySelectorAll(':scope > p')].at(-1);
          return paragraph?lineLead(paragraph):null;
        }
        if(!block.matches('p,ul,ol,dl'))return /^H[1-3]$/.test(block.tagName)?lineLead(block):null;
        const p=block.matches('p')?block:(listParagraphs(block).at(-1)??block.querySelector('p'));
        return p?lineLead(p):null;
      };
      const tocHeadings=kernelLayout?profile.headingParameters:null;
      const tocStandardModel=engineProfile.engine==='xelatex'&&Boolean(tocHeadings)&&
        !profile.titleStyles&&!(profile.parskipPx>0)&&
        ['article','report','book','extarticle','extbook'].includes(profile.baseClassName);
      if(tocStandardModel){
        const chaptered=isChapteredClass(profile.baseClassName);
        const chapterValues=tocHeadings.chapter;
        const sectionValues=tocHeadings.section;
        const tocClassSize=Number(profile.classSize);
        const tocChapterTopSkip=tocClassSize===8||tocClassSize===9?9:tocClassSize;
        const linespread=namedFontSizes(paragraphPreamble).linespread??1;
        const texPx=96/72.27;
        const headingLength=(value,emPx)=>{
          const match=/^(-?[\d.]+)(pt|ex|em)?/.exec(String(value??'').trim());
          if(!match)return 0;
          const size=Number(match[1]);
          if(!Number.isFinite(size))return 0;
          if(match[2]==='ex')return size*.431*emPx;
          if(match[2]==='em')return size*emPx;
          return size*texPx;
        };
        const layoutSource=node=>{
          let command=node.dataset?.layoutCommand??node.textContent??'';
          if(node.dataset?.rawSource){try{command=JSON.parse(node.dataset.rawSource);}catch{}}
          return String(command??'').trim();
        };
        const hasMeta=!separateTitlePage&&Boolean(metaBlock&&metaBlock.dataset.empty!=='true'&&metaBlock.textContent.trim());
        children.forEach((element,index)=>{
          if(!element.matches('.toc-block')||element.dataset.tocModeled==='true')return;
          const titleEl=element.querySelector('.toc-title');
          if(!titleEl)return;
          const titleStyle=getComputedStyle(titleEl);
          const L0=parseFloat(titleStyle.lineHeight)||0;
          const A0=lineBoxAscent(titleEl);
          const titleInk=inkMetrics(titleEl.textContent,titleStyle);
          const entryEls=[...element.querySelectorAll(':scope > .toc-entry')];
          const firstText=entryEls[0]?.querySelector('.toc-entry-text')??entryEls[0];
          const entryStyleRef=getComputedStyle(firstText??element);
          const L_entry=parseFloat(entryStyleRef.lineHeight)||0;
          const emPx=parseFloat(entryStyleRef.fontSize)||0;
          const entryAscent=entry=>{
            const text=entry.querySelector('.toc-entry-text')??entry;
            return (parseFloat(getComputedStyle(entry).paddingTop)||0)+lineBoxAscent(text);
          };
          const entryLead=entry=>{
            const text=entry.querySelector('.toc-entry-text')??entry;
            return L_entry-lineBoxAscent(text);
          };
          const glueFor=command=>{
            if(command==='part')return 2.25;
            if(chaptered?command==='chapter':command==='section')return 1;
            return 0;
          };
          const prev=children[index-1];
          const forcedBefore=Boolean(prev&&(
            prev.matches('.page-break,[data-page-break],[data-latex-environment="titlepage"],[data-latex-environment="titlingpage"]')||
            /^\\(?:newpage|clearpage|cleardoublepage)\b/.test(layoutSource(prev))||pageBreakAt(layoutSource(prev))?.forced));
          const pageFirst=chaptered||(!hasMeta&&(index===0||forcedBefore));
          const titleLead=L0-A0;
          const selector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index]+
            '.toc-block:not([data-toc-modeled="true"])';
          baseRules.push(selector+'{margin:0;padding:0;display:flow-root}');
          let firstBaseline=0;
          if(pageFirst){
            const target=chaptered
              ?(tocChapterTopSkip+50+Number(chapterValues?.baseline??0)*linespread)*texPx
              :Math.max(tocClassSize*texPx,titleInk?.a??0);
            firstBaseline=target;
            baseRules.push(selector+' > .toc-title{position:relative;top:'+(target-A0).toFixed(4)+'px;margin:0;padding:0}');
          }
          const childPositions=[...element.children];
          if(pageFirst||hasMeta){
            if(entryEls.length){
              const firstCmd=entryEls[0].dataset.tocCommand??'';
              const firstGap=chaptered
                ?headingLength(chapterValues.after??'40pt',emPx)+(firstCmd==='chapter'?emPx:0)+L_entry
                :Math.max(headingLength(sectionValues.after,emPx),glueFor(firstCmd)*emPx)+L_entry;
              const anchor=pageFirst?firstBaseline:A0;
              const firstMargin=anchor+firstGap-L0-entryAscent(entryEls[0]);
              baseRules.push(selector+' > .toc-entry:nth-child('+(childPositions.indexOf(entryEls[0])+1)+'){margin-top:'+
                firstMargin.toFixed(4)+'px}');
              for(let entryIndex=1;entryIndex<entryEls.length;entryIndex++){
                const command=entryEls[entryIndex].dataset.tocCommand??'';
                const gap=L_entry+glueFor(command)*emPx;
                const margin=gap-entryAscent(entryEls[entryIndex])-entryLead(entryEls[entryIndex-1]);
                baseRules.push(selector+' > .toc-entry:nth-child('+(childPositions.indexOf(entryEls[entryIndex])+1)+
                  '){margin-top:'+margin.toFixed(4)+'px}');
              }
            }
            if(hasMeta&&!chaptered&&index===0&&metaBlock){
              const date=metaBlock.querySelector('.doc-date');
              if(date?.textContent.trim()){
                const topsep=({10:10,11:12,12:13})[tocClassSize]??10;
                const expectedGap=topsep*texPx+1.5085*emPx+Number(sectionValues.baseline)*linespread*texPx;
                tocMetaAdjustment={meta:metaBlock,title:titleEl,date,selector,expectedGap};
              }
            }
          } else {
            const previousLead=lastLineLead(prev);
            let marginTop=0;
            if(prev&&!/^H[1-3]$/.test(prev.tagName)&&previousLead!==null){
              const beforePx=headingLength(sectionValues.before,emPx);
              marginTop=Math.max(0,beforePx+titleLead-previousLead);
            }
            if(marginTop>0)baseRules.push(selector+'{margin-top:'+marginTop.toFixed(4)+'px}');
          }
        });
      }
      const parskipPx=profile.parskipPx??0;
      children.forEach((element,index)=>{
        if(!/^H[1-3]$/.test(element.tagName)||element.dataset.headingStyle==='true')return;
        const selector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index]+
          '[data-heading-command]:not([data-heading-style="true"])';
        const style=getComputedStyle(element),ascent=lineBoxAscent(element);
        const command=element.dataset.headingCommand;
        const parskipExtra=['section','subsection','subsubsection'].includes(command)?parskipPx:0;
        const effectiveBefore=(parseFloat(style.marginTop)||0)+parskipExtra;
        const effectiveAfter=(parseFloat(style.marginBottom)||0)+parskipExtra;
        const headingLead=lineLead(element);
        const following=children[index+1];
        // \@startsection skips its before-skip while \if@nobreak is true,
        // including when another heading immediately precedes this one.
        const adjacentSection=!profile.titleStyles&&/^H[1-3]$/.test(element.tagName)&&
          /^H[1-3]$/.test(children[index-1]?.tagName??'');
        if(adjacentSection)baseRules.push(selector+'{margin-top:0}');
        // A fixed float contributes its own intextsep after the section
        // skip. CSS would otherwise keep only the larger of the two.
        if(fixedFigure(following)&&!profile.titleStyles)
          baseRules.push(selector+'{margin-bottom:calc('+effectiveAfter+'px + var(--table-caption-intextsep))}');
        if(following&&!profile.titleStyles&&following.matches('p,ul,ol,dl,.toc-block')){
          const followingLead=firstLineLead(following);
          if(followingLead!==null)
            baseRules.push(selector+'{margin-bottom:'+(effectiveAfter+followingLead-headingLead)+'px}');
        }
        const previous=children[index-1]?.matches('[data-appendix-start]')?children[index-2]:children[index-1];
        if(previous&&!profile.titleStyles&&!adjacentSection){
          const previousLead=lastLineLead(previous);
          if(previousLead!==null)
            baseRules.push(selector+'{margin-top:'+(effectiveBefore+headingLead-previousLead)+'px}');
        }
        const afterPageBreak=previous?.matches('.page-break,[data-page-break]');
        const sectionHeading=['section','subsection','subsubsection'].includes(command);
        if(((index===0&&!maketitle)||afterPageBreak)&&element.tagName==='H1'&&sectionHeading&&!profile.titleStyles){
          // The first section box replaces topskip when its ink is taller.
          const ink=inkMetrics(element.textContent,style);
          if(ink)baseRules.push(selector+'{top:0;margin-top:'+
            (Math.max(profile.classSize*96/72.27,ink.a)-ascent)+'px}');
        }else if(index===0&&element.tagName==='H1'&&!maketitle){
          const ink=inkMetrics(element.textContent,style);
          if(ink)baseRules.push(selector+'{top:0;margin-top:'+
            (-3.75*96/72+ink.a-ascent)+'px}');
        }
      });
    }
    children.forEach((element,index)=>{
      if(!element.closest('[data-project-region]'))return;
      const selector='.document-page .ProseMirror>'+blockSelectors[index].replace('>','[data-project-region]>');
      const previous=children[index-1]?.tagName??'';
      if(/^H[1-3]$/.test(element.tagName)&&element.dataset.headingCommand!=='chapter'){
        const following=(previous==='H1'&&element.tagName==='H2')||(previous==='H2'&&element.tagName==='H3');
        baseRules.push(selector+'{margin-top:'+(index===0||following?'0':element.tagName==='H1'?'3.5ex':'3.25ex')+';'+(element.tagName==='H1'?'position:relative;top:'+(index===0?'-3.75pt':'0')+';':'')+'}');
        if(element.tagName==='H1'&&children[index+1]?.tagName==='H2')baseRules.push(selector+'{margin-bottom:4.15pt}');
      }
      if(element.tagName==='P'&&element.dataset.indent==='true'&&element.dataset.explicitIndent!=='true'&&/^H[1-3]$/.test(previous)){
        const headingAfter=children[index-1]?.dataset.afterIndent;
        const indent=headingAfter!==undefined?headingAfter==='true':page.dataset.indentFirst==='true';
        baseRules.push(selector+'[data-indent=true]{text-indent:'+(indent?'var(--tex-paragraph-indent)':'0')+'}');
      }
      if(index===0&&element.matches('.math-display'))baseRules.push(selector+'{margin-top:0}');
    });
    if(kernelLayout){
      for(const [index,element] of children.entries()){
        if(!element.matches?.('blockquote[data-latex-environment^="algorithm"]'))continue;
        const selector=elementChildSelector(element,editable)??
          '.document-page .ProseMirror > '+blockSelectors[index];
        const fixed=element.dataset.fixed==='true'||/H/.test(element.dataset.placement??'')||
          /H/.test(element.dataset.defaultPlacement??'');
        baseRules.push(selector+'{margin-block:'+
          (fixed?'var(--table-caption-intextsep,var(--image-intextsep,12pt))':'0')+'!important;}');
      }
      const literalZoom=layoutScale(page)||1;
      const literalCanvas=document.createElement('canvas').getContext('2d');
      const cssMeasure=(text,style)=>{
        if(!literalCanvas)return 0;
        const quote=value=>/\s/.test(value)&&!/^["']/.test(value)?'"'+value+'"':value;
        literalCanvas.font=[style.fontStyle,style.fontWeight,style.fontSize,quote(style.fontFamily)].join(' ');
        return literalCanvas.measureText(String(text??'')).width;
      };
      const literals=[...editable.querySelectorAll('pre[data-tex-literal],pre[data-tex-listing],pre[data-tex-literal-box],blockquote[data-alltt]')]
        .map(element=>({element,match:blockNodeAtElement(editor,element)}))
        .filter(item=>item.match&&['codeBlock','blockquote'].includes(item.match.node.type.name))
        .sort((a,b)=>a.match.position-b.match.position);
      let listingCounter=0;
      for(const {element,match} of literals){
        const selector=elementChildSelector(element,editable);
        if(!selector)continue;
        const firstBlock=element.parentElement===editable&&!element.previousElementSibling;
        const literalProfile=literalBoxProfile(match.node,{
          preamble:paragraphPreamble, literal:profile.literal??null,
          paragraphIndent:profile.paragraphIndent??'',
        });
        if(!literalProfile)continue;
        const rect=element.getBoundingClientRect();
        const lineWidthPx=(rect.width/literalZoom)||element.clientWidth||0;
        if(literalProfile.kind==='fancyvrb'){
          const box=layoutLiteralLineBoxes(literalProfile,{lineWidthPx,measure:cssMeasure});
          if(!box)continue;
          const topPad=box.lines.length?box.lines[0].topPx:0;
          const bottomPad=box.lines.length
            ?Math.max(0,box.heightPx-(box.lines.at(-1).topPx+box.lines.at(-1).heightPx))
            :Math.max(0,box.heightPx-topPad);
          const leftPad=box.contentLeftPx;
          const rightPad=Math.max(0,lineWidthPx-leftPad-box.contentWidthPx);
          const style=literalProfile.basicStyle??literalProfile.styles?.basic??{};
          const family=style.family==='mono'?'var(--tex-mono-font-family,"Latin Modern Mono"),monospace'
            :style.family==='sans'?'var(--tex-sans-font-family,"Latin Modern Sans"),sans-serif'
            :'var(--tex-font-family,"Latin Modern Roman"),serif';
          const fontPx=(literalProfile.layout.fontSizePt??style.sizePt??10)*96/72.27;
          const linePx=(literalProfile.layout.baselinePt??(literalProfile.layout.fontSizePt??10)*1.2)*96/72.27;
          const frameParts=box.frameParts??{};
          const hasFrame=frameParts.top||frameParts.bottom||frameParts.left||frameParts.right;
          baseRules.push(selector+'{position:relative;display:block;box-sizing:border-box;'+
            'margin:'+(firstBlock?0:(box.marginTopPx??0)).toFixed(3)+'px 0 '+(box.marginBottomPx??0).toFixed(3)+'px!important;'+
            'padding:'+topPad.toFixed(3)+'px '+rightPad.toFixed(3)+'px '+bottomPad.toFixed(3)+'px '+leftPad.toFixed(3)+'px!important;'+
            'width:100%;border:0!important;border-radius:0;background:transparent!important;color:'+(style.color??'inherit')+'!important;'+
            'font-family:'+family+'!important;font-weight:'+(style.weight==='bold'?'700':'400')+'!important;font-style:'+
            (style.shape==='italic'||style.shape==='slanted'?'italic':'normal')+'!important;'+
            'font-size:'+fontPx.toFixed(3)+'px!important;line-height:'+linePx.toFixed(3)+'px!important;'+
            'white-space:pre!important;overflow:visible;text-align:left;hyphens:none;tab-size:1;'+
            'font-variant-ligatures:none;text-autospace:no-autospace;'+
            '--tex-literal-frame-rule:'+(hasFrame?box.framerulePx.toFixed(3)+'px':'0px')+';'+
            '--tex-literal-frame-sep:'+box.framesepPx.toFixed(3)+'px;'+
            '--tex-literal-number-font:'+((box.numberStyle?.sizePt??5)*96/72.27).toFixed(3)+
            'px "Latin Modern Roman",serif;}');
        }else if(literalProfile.kind==='verbatim'){
          const box=layoutLiteralLineBoxes(literalProfile,{lineWidthPx,measure:cssMeasure});
          if(!box)continue;
          const fontPx=(literalProfile.layout.fontSizePt??10)*96/72.27;
          const linePx=(literalProfile.layout.baselinePt??(literalProfile.layout.fontSizePt??10)*1.2)*96/72.27;
          baseRules.push(selector+'{position:relative;display:block;box-sizing:border-box;'+
            'margin:'+(firstBlock?0:box.marginTopPx).toFixed(3)+'px 0 '+box.marginBottomPx.toFixed(3)+'px!important;padding:0!important;'+
            'width:100%;border:0!important;border-radius:0;background:transparent!important;color:inherit;'+
            'font-family:var(--tex-mono-font-family,"Latin Modern Mono"),monospace!important;font-weight:400!important;font-style:normal!important;'+
            'font-size:'+fontPx.toFixed(3)+'px!important;line-height:'+linePx.toFixed(3)+'px!important;'+
            'white-space:pre!important;overflow:visible;text-align:left;hyphens:none;tab-size:1;'+
            'font-variant-ligatures:none;text-autospace:no-autospace;}');
        }else if(literalProfile.kind==='lstlisting'){
          let captionNumber=1;
          if(literalProfile.caption)captionNumber=++listingCounter;
          const box=layoutLiteralLineBoxes(literalProfile,{lineWidthPx:listingMeasure(element,lineWidthPx,literalProfile),measure:cssMeasure,captionNumber});
          if(box){
            const firstTop=box.lines?.length?box.lines[0].topPx:0;
            const lastBottom=box.lines?.length
              ?box.lines.at(-1).topPx+box.lines.at(-1).heightPx:firstTop;
            const top=firstTop;
            const bottom=Math.max(0,box.heightPx-lastBottom);
            baseRules.push(selector+'{box-sizing:border-box;margin-block:'+
              (firstBlock?0:(box.marginTopPx??0)).toFixed(3)+'px '+(box.marginBottomPx??0).toFixed(3)+'px!important;'+
              'padding-block-start:'+top.toFixed(3)+'px!important;padding-block-end:'+
              bottom.toFixed(3)+'px!important;}'+selector+'::before{content:none}');
          }
        }else if(literalProfile.kind==='alltt'){
          const marginTop=firstBlock?0:(literalProfile.layout?.marginTopPx??0);
          const marginBottom=literalProfile.layout?.marginBottomPx??0;
          baseRules.push(selector+'{margin:'+marginTop.toFixed(3)+'px 0 '+marginBottom.toFixed(3)+
            'px 0!important;padding:0;border:0;white-space:pre;overflow:visible;'+
            'text-align:left;hyphens:none;tab-size:1;font-variant-ligatures:none;text-autospace:no-autospace;}');
        }
      }
      for(const line of editable.querySelectorAll('p[data-algorithm-line]')){
        if(!line.getClientRects().length)continue;
        const selector=elementChildSelector(line,editable);
        if(!selector)continue;
        const marker=line.querySelector(':scope > .algorithm-line-marker');
        const width=marker?marker.getBoundingClientRect().width/literalZoom:0;
        const fontPx=parseFloat(getComputedStyle(line).fontSize)||13.283;
        const isAlgo2e=Boolean(line.closest('blockquote[data-float-provider="algorithm2e"]'));
        let lineData=null;
        try{lineData=JSON.parse(line.dataset.algorithmLine??'null');}catch{}
        const depth=Number(line.dataset.algorithmDepth)||0;
        const number=marker?.querySelector(':scope > .algorithm-line-number');
        const numberWidth=number?number.getBoundingClientRect().width/literalZoom:0;
        if(isAlgo2e){
          const prefixWidth=Math.max(0,width-numberWidth);
          const pLeft=(depth+1)*1.5*fontPx;
          baseRules.push(selector+'{margin-left:'+pLeft.toFixed(3)+'px!important;'+
            'padding-left:'+prefixWidth.toFixed(3)+'px;text-indent:-'+prefixWidth.toFixed(3)+'px;}');
          if(number){
            const desired=0.96*fontPx-numberWidth;
            baseRules.push(selector+' .algorithm-line-number{margin-right:-'+numberWidth.toFixed(3)+
              'px;position:relative;left:'+(desired-pLeft).toFixed(3)+'px;}');
          }
          const vlines=lineData?.vlines??[],hooks=lineData?.hooks??[];
          if(vlines.length||hooks.length){
            const x=depthValue=>((depthValue*1.5-1)*fontPx).toFixed(3)+'px';
            const positions=[...vlines.map(depthValue=>x(depthValue)+' 0'),
              ...hooks.map(depthValue=>x(depthValue)+' calc(100% - .5px)')].join(',');
            baseRules.push(selector+'{background-position:'+positions+'!important;}');
          }
        }else{
          const labelOnly=['require','ensure'].includes(lineData?.kind);
          if(labelOnly){
            baseRules.push(selector+'{margin-left:0!important;padding-left:'+
              Math.max(0,width).toFixed(3)+'px;text-indent:-'+Math.max(0,width).toFixed(3)+'px;}');
          }else{
            const baseLeft=1.7*fontPx;
            const firstIndent=lineData?.kind==='statex'?0:depth*1.5*fontPx;
            baseRules.push(selector+'{margin-left:'+baseLeft.toFixed(3)+'px!important;'+
              'padding-left:0!important;text-indent:'+firstIndent.toFixed(3)+'px!important;}');
            if(number){
              const desiredLeft=fontPx-numberWidth;
              const numberAt=baseLeft+firstIndent;
              baseRules.push(selector+' .algorithm-line-number{margin-right:-'+numberWidth.toFixed(3)+
                'px;position:relative;left:'+(desiredLeft-numberAt).toFixed(3)+'px;}');
            }
          }
        }
      }
    }
    setPaginationRules(baseRules.join('\n'));
    if(titleBodyAdjustment){
      const {meta,paragraph,lastLine,gap}=titleBodyAdjustment;
      const zoom=layoutScale(page);
      const currentGap=(paragraph.getBoundingClientRect().top-lastLine.getBoundingClientRect().top)/zoom+
        lineBoxAscent(paragraph)-lineBoxAscent(lastLine);
      const margin=parseFloat(getComputedStyle(meta).marginBottom)+gap-currentGap;
      baseRules.push('.document-page > #document-meta{margin-bottom:'+margin.toFixed(4)+'px}');
      setPaginationRules(baseRules.join('\n'));
    }
    if(tocMetaAdjustment){
      const {meta,title,date,selector,expectedGap}=tocMetaAdjustment;
      const zoom=layoutScale(page);
      const titleRect=title.getBoundingClientRect(),dateRect=date.getBoundingClientRect(),metaRect=meta.getBoundingClientRect();
      const titlePadding=parseFloat(getComputedStyle(title).paddingTop)||0;
      const currentGap=(titleRect.top-dateRect.top)/zoom+titlePadding+lineBoxAscent(title)-lineBoxAscent(date);
      const currentSpace=(titleRect.top-metaRect.bottom)/zoom;
      const nextSpace=currentSpace+(expectedGap-currentGap);
      baseRules.push('.document-page > #document-meta{margin-bottom:0}');
      baseRules.push(selector+'{margin-top:'+nextSpace.toFixed(4)+'px}');
      setPaginationRules(baseRules.join('\n'));
    }
    if(!reuse&&listBaseGeometry){
      const listBuild=buildListPaginationLayouts({editor,children,blockSelectors,page,
        base:listBaseGeometry,zoom:layoutScale(page),body:layoutBody,preamble:paragraphPreamble});
      listLayouts=listBuild.layouts;
      if(listBuild.rules.length){
        baseRules.push(...listBuild.rules);
        setPaginationRules(baseRules.join('\n'));
      }
    }
    let diagonals;
    if(!reuse&&page.dataset.engine==='xelatex'){
      if(editable.querySelector('[data-tex-diagonal]')){
        diagonals=measureDiagonalCells(editable,layoutScale(page),inkMetrics);
        for(const [index,wrapper] of children.entries()){
          const table=wrapper.matches('.tableWrapper')?wrapper.querySelector(':scope > table'):null;
          if(table?.querySelector('[data-tex-diagonal]')){
            const selector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index];
            baseRules.push(...diagonalWidthRules(table,selector,diagonals));
          }
        }
        setPaginationRules(baseRules.join('\n'));
      }
      const tables=editable.querySelectorAll('table:is([data-tabularx],[data-tabu],[data-longtable])');
      if(tables.length){
        const zoom=layoutScale(page);
        const lineWidth=editable.getBoundingClientRect().width/zoom;
        const textWidth=profile.pageLayout.textWidth*96/72.27;
        for(const table of [...tables].reverse()){
          if(table.lineaeStandardTable?.description)fitDescriptionTable(table,lineWidth);
          else if(table.lineaeTabu)fitTabu(table,lineWidth,textWidth,zoom);
          else if(table.hasAttribute('data-longtable'))fitLongtable(table,zoom,lineWidth);
          else fitTabularx(table,lineWidth,textWidth,zoom);
        }
      }
    }
    if(profile.titleStyles&&!reuse){
      const zoom=layoutScale(page);
      const metrics=document.createElement('canvas').getContext('2d');
      for(const [index,element] of children.entries()){
        const title=profile.titleStyles.styles[element.dataset.headingCommand];
        const heading='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index]+
          '[data-heading-command]:not([data-heading-style="true"])';
        if(title?.shape==='hang'||title?.shape==='block'){
          const width=headingLabelWidth(element,metrics);
          if(width){
            const advance=width+(parseFloat(getComputedStyle(element,'::before').marginInlineEnd)||0);
            baseRules.push(heading+'{--tex-title-label-advance:'+advance+'px;'+(title.shape==='hang'
              ? 'padding-inline-start:'+advance+'px;text-indent:'+(-advance)+'px'
              : '')+'}');
          }
        }
        const paragraph=children[index+1];
        if(title?.shape!=='runin'||!paragraph?.matches('p')||paragraph.parentElement!==element.parentElement)continue;
        const fontSize=parseFloat(getComputedStyle(paragraph).fontSize);
        const gap=texDimension(title.after,fontSize);
        const width=(element.getBoundingClientRect().right-paragraph.getBoundingClientRect().left)/zoom;
        baseRules.push('.document-page .ProseMirror > '+blockSelectors[index+1]+
          '{text-indent:'+Math.max(0,width+(gap??0))+'px!important}');
      }
      setPaginationRules(baseRules.join('\n'));
    }
    if(work)work.tex={paragraphs:0,captions:0};
    const wrapAdjustments=wraps.length?[]:null;
    if(paragraphLayout.layout(paragraphPreamble,reuse?focused.position:local?.position??null,work?.tex,
        reuse&&wraps.length?focused.old:null,{movableWrap,wrapAdjustments})===false){
      natural=null;
      return layout(background);
    }
    if(!reuse&&profile.titleStyles&&!maketitle&&first?.parentElement===editable&&
      first.matches('[data-heading-command]:not([data-heading-style="true"])')){
      const command=first.dataset.headingCommand,title=profile.titleStyles.styles[command];
      if(title&&title.shape!=='runin'&&['section','subsection','subsubsection'].includes(command)){
        const style=getComputedStyle(first),ink=inkMetrics(first.textContent,style);
        const texPx=96/72.27;
        const strutHeight=profile.titleStyles.titlesec?.7*title.baseline*texPx:0;
        const skip=Math.max((profile.classSize<=9?9:profile.classSize)*texPx,ink?.a??0,strutHeight);
        baseRules.push('.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[0]+
          '[data-heading-command]:not([data-heading-style="true"]){top:0;margin-block-start:'+
          (skip-lineBoxAscent(first))+'px}');
        setPaginationRules(baseRules.join('\n'));
      }
    }
    if(!reuse&&Object.values(profile.titleStyles?.styles??{}).some(style=>['display','block','hang'].includes(style.shape))){
      const zoom=layoutScale(page);
      const range=document.createRange();
      const metrics=document.createElement('canvas').getContext('2d');
      const texPx=96/72.27;
      const selector=index=>'.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index];
      const singleLine=element=>{
        if(!element?.matches('p')||!element.textContent||element.querySelector('math-field,img,br,strong,em,[data-tex-size]'))return null;
        const style=getComputedStyle(element),height=element.getBoundingClientRect().height/zoom;
        if(Math.abs(height-parseFloat(style.lineHeight))>.1)return null;
        const ink=inkMetrics(element.textContent,style);
        return ink&&{...ink,ascent:lineBoxAscent(element),height,style};
      };
      for(const [index,element] of children.entries()){
        const title=profile.titleStyles.styles[element.dataset.headingCommand];
        const rule=title?.afterRule;
        if(!['display','block','hang'].includes(title?.shape)||element.dataset.headingStyle==='true')continue;
        const heading=selector(index)+'[data-heading-command]:not([data-heading-style="true"])';
        range.selectNodeContents(element);
        const lines=[];
        for(const rect of range.getClientRects()){
          if(!rect.width||!rect.height)continue;
          const mid=(rect.top+rect.bottom)/2;
          const line=lines.find(line=>line.top<mid&&mid<line.bottom);
          if(line){
            line.left=Math.min(line.left,rect.left);
            line.right=Math.max(line.right,rect.right);
          }else lines.push(rect.toJSON());
        }
        const next=singleLine(children[index+1]),previous=singleLine(children[index-1]);
        const style=getComputedStyle(element),ascent=lineBoxAscent(element);
        const baseline=title.baseline*texPx,depth=Math.max(.3*baseline,inkMetrics(element.textContent,style)?.d??0);
        let ruleTop=0;
        // titlesec ends the title with a strut. A \titleline rule resets
        // \prevdepth, so the next box contributes ink height without interline glue.
        if(lines.length&&element.parentElement===editable&&!element.querySelector('math-field,img,sup,sub,[data-tex-size]')&&
            !['chapter','part'].includes(element.dataset.headingCommand)){
          if(previous&&parseFloat(previous.style.marginBottom)===0){
            const boxTop=previous.d+.7*baseline;
            const interline=boxTop>baseline?boxTop+texPx:baseline;
            baseRules.push(heading+'{margin-block-start:'+
              (parseFloat(style.marginTop)+interline-ascent-(previous.height-previous.ascent))+'px}');
            if(index===1&&parseFloat(previous.style.marginTop)===0)
              baseRules.push(selector(0)+'{margin-block-start:'+
                (Math.max((profile.classSize<=9?9:profile.classSize)*texPx,previous.a)-previous.ascent)+'px}');
          }
          ruleTop=depth-(parseFloat(style.lineHeight)-ascent);
          if(next&&parseFloat(next.style.marginTop)===0){
            const nextBaseline=parseFloat(next.style.lineHeight);
            const nextBox=depth+next.a;
            const after=rule ? next.a : ruleTop+(nextBox>nextBaseline?next.a+texPx:nextBaseline-depth);
            baseRules.push(heading+'{margin-block-end:'+
              (parseFloat(style.marginBottom)+after-next.ascent)+'px}');
          }
        }
        if(!rule)continue;
        const labelAdvance=parseFloat(style.getPropertyValue('--tex-title-label-advance'))||0;
        const hanging=title.shape==='hang'?labelAdvance:0;
        const labelWidth=title.shape==='display'?headingLabelWidth(element,metrics):0;
        const width=Math.max(labelWidth,...lines.map((line,index)=>(line.right-line.left)/zoom+
          (index===0?labelAdvance:0)));
        const margin=rule.align==='c'?'auto':rule.align==='r'?'auto 0':'0 auto';
        const correction=rule.align==='r'?0:rule.align==='c'?-hanging/2:-hanging;
        baseRules.push(heading+
          '::after{content:"";display:block;width:'+(rule.align?width+'px':'calc(100% + '+hanging+'px)')+
          ';margin-inline:'+margin+';translate:'+correction+'px 0'+
          ';margin-block-start:'+ruleTop+'px;height:'+rule.height*texPx+'px;background:currentColor}');
      }
      setPaginationRules(baseRules.join('\n'));
    }
    const pageRect = page.getBoundingClientRect();
    const zoom = layoutScale(page);
    const computed = getComputedStyle(page);
    const pageHeight = sheets.firstElementChild.getBoundingClientRect().height/zoom;
    const pageGap = parseFloat(computed.getPropertyValue('--page-gap')) || 0;
    const marginTop = parseFloat(computed.paddingTop);
    const marginBottom = parseFloat(computed.paddingBottom);
    const geometry = { pageHeight, pageGap, marginTop, marginBottom };
    const bodyHeight = pageHeight - marginTop - marginBottom;
    const lineSkip=96/72.27;
    if(kernelLayout&&!reuse){
      const partopsep=(parseFloat(listGeometryFor(paragraphPreamble,'xelatex')?.partopsep)||0)*96/72;
      let fullwidthCursor=0;
      children.forEach((element,index)=>{
        if(element.dataset.latexEnvironment!=='fullwidth')return;
        const {source}=JSON.parse(element.dataset.environmentSource);
        const offset=layoutBody.indexOf(source,fullwidthCursor);
        if(offset!==-1)fullwidthCursor=offset+source.length;
        const vertical=offset!==-1&&/(?:\r\n|\r|\n)[ \t]*(?:\r\n|\r|\n)[ \t]*$/.test(layoutBody.slice(0,offset));
        baseRules.push('.document-page .ProseMirror > '+blockSelectors[index]+'{'+
          fullwidthBoundary(element,children[index-1],children[index+1],vertical?partopsep:0)+'}');
      });
      if(pictureUnit!==null){
        const context=document.createElement('canvas').getContext('2d');
        children.forEach((element,index)=>{
          if(!element.hasAttribute('data-picture-visible'))return;
          const previous=children[index-1], following=children[index+1];
          if(!previous?.matches('p')||!following?.matches('p')||
              previous.querySelector('math-field,img,sup,sub,br,.tex-paragraph-break')||
              following.querySelector('math-field,img,sup,sub,br,.tex-paragraph-break'))return;
          const style=getComputedStyle(previous), baseline=parseFloat(style.lineHeight);
          if(element.getBoundingClientRect().height/zoom<=baseline)return;
          context.font=style.fontSize+' '+style.fontFamily;
          const depth=context.measureText(previous.textContent).actualBoundingBoxDescent;
          // A tall picture's hbox has zero depth. TeX uses lineskip before it
          // and resumes normal baseline glue immediately after it.
          const before=lineSkip+depth-(baseline-lineBoxAscent(previous));
          const after=parseFloat(getComputedStyle(following).lineHeight)-lineBoxAscent(following);
          baseRules.push('.document-page .ProseMirror > pre[data-picture-visible]'+blockSelectors[index]+
            '{margin-block-start:'+before+'px;margin-block-end:'+after+'px}');
        });
      }
      const sep='var(--table-caption-intextsep)';
      const selector=index=>'.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index]+':is(.table-caption-widget[data-placement="H"],.tableWrapper:has(>table[data-booktabs]))';
      children.forEach((caption,index)=>{
        if(!singleFixedTableCaption(caption))return;
        const previous=children[index-1], following=children[index+2];
        const lineHeight=parseFloat(getComputedStyle(caption).lineHeight);
        const ascent=lineBoxAscent(caption);
        // LaTeX captions put a 70/30 strut around the baseline. [H] inserts
        // intextsep on both sides, including between consecutive float boxes.
        let before=sep;
        if(singleFixedTableCaption(children[index-2])){
          before='2 * '+sep+' + '+(lineSkip+.7*lineHeight-ascent)+'px';
        }else if(previous?.matches('p') && !previous.querySelector('img,math-field,sup,sub')){
          const range=document.createRange();
          range.selectNodeContents(previous);
          const lastBreak=[...previous.querySelectorAll('.tex-paragraph-break')].at(-1);
          if(lastBreak)range.setStartAfter(lastBreak);
          const style=getComputedStyle(previous);
          const context=document.createElement('canvas').getContext('2d');
          context.font=style.fontSize+' '+style.fontFamily;
          const inkDepth=context.measureText(range.toString()).actualBoundingBoxDescent;
          const cssDepth=parseFloat(style.lineHeight)-lineBoxAscent(previous);
          before+=' + '+(lineSkip+inkDepth-cssDepth+.7*lineHeight-ascent)+'px';
        }
        baseRules.push(selector(index)+'{margin-block-start:calc('+before+');margin-block-end:calc(var(--caption-above-skip) + '+(ascent-.7*lineHeight)+'px)}');
        const after=following?.matches('p')
          ? 'calc('+sep+' + '+(parseFloat(getComputedStyle(following).lineHeight)-lineBoxAscent(following))+'px)'
          : singleFixedTableCaption(following)?'0px':sep;
        baseRules.push(selector(index+1)+'{margin-block-end:'+after+'}');
      });
    }
    for(const element of editable.querySelectorAll('[data-opaque-positioned]'))element.removeAttribute('data-opaque-positioned');
    if(kernelLayout && editable.querySelector('[data-opaque-status],[data-latex-environment="appendices"]') &&
      !editable.querySelector('[data-project-region]')){
      const boxes=articleAppendicesBoxes(paragraphPreamble,layoutBody);
      // Pagination flattens editable environments to their inner lines.
      // The source boxes still correspond to direct document children.
      const owners=[...editable.children];
      const first=owners[0];
      if(boxes?.length===owners.length && first){
        const style=getComputedStyle(first);
        const baseline=parseFloat(style.lineHeight);
        const em=parseFloat(style.fontSize);
        const px=96/72.27;
        const topAdjustment=em-lineBoxAscent(first);
        const matches=boxes.every((box,index)=>{
          const element=owners[index];
          if(!box.paragraphs.every(text=>(text.length+2)*em<element.clientWidth))return false;
          const plain=(node,text)=>node?.tagName==='P' && node.textContent.trim()===text &&
            node.getBoundingClientRect().height/zoom<=baseline+.1;
          if(!box.raw)return plain(element,box.paragraphs[0]);
          const expected=box.raw.replace(/\r\n/g,'\n');
          if(element.hasAttribute('data-raw'))
            return JSON.parse(element.dataset.rawSource).trim().replace(/\r\n/g,'\n')===expected;
          return element.dataset.latexEnvironment==='appendices' &&
            JSON.parse(element.dataset.environmentSource).source.trim().replace(/\r\n/g,'\n')===expected &&
            element.childElementCount===box.paragraphs.length &&
            box.paragraphs.every((text,i)=>plain(element.children[i],text));
        });
        const end=topAdjustment+boxes.reduce((height,box)=>height+baseline*box.paragraphs.length+box.space*px,0);
        if(matches && end<=bodyHeight){
          boxes.forEach((box,index)=>{
            const selector='.document-page .ProseMirror > :nth-child('+(index+1)+')';
            if(box.raw && owners[index].dataset.latexEnvironment==='appendices'){
              baseRules.push(selector+'{padding-block-start:'+(box.space*px)+'px}');
            }else if(box.raw){
              owners[index].setAttribute('data-opaque-positioned','');
              baseRules.push(selector+'{height:'+(baseline*box.paragraphs.length+box.space*px)+'px;--appendices-space:'+(box.space*px)+'px}');
            }else if(box.space || index===0){
              baseRules.push(selector+'{margin-block-start:'+(box.space*px+(index===0?topAdjustment:0))+'px}');
            }
          });
        }
      }
    }
    const sectionMetrics=new Map();
    const classSize=kernelLayout?profile.classSize:
      Number(/\\documentclass\s*\[[^\]]*?\b(10|11|12)pt\b/.exec(paragraphPreamble)?.[1]??10);
    const topSkip=classSize*96/72.27;
    const pageWidthPx=sheets.firstElementChild.getBoundingClientRect().width/zoom;
    const contentRight=pageWidthPx-parseFloat(computed.paddingRight);
    const skipChanges=[];
    // A preceding display can move text alongside a wrap figure. Otherwise
    // these measurements only depend on horizontal geometry.
    const wrapsText=Boolean(editable.querySelector('[data-wrap="true"],[data-columns]'));
    // Adjacent displays share TeX's interline glue. Keep Lua proof spacing
    // at paragraph boundaries, where actual native baselines are available.
    const luaDisplays=engineProfile.engine==='lualatex'&&editable.querySelector('.math-display + .math-display');
    const luaEquations=engineProfile.engine==='lualatex'&&editable.querySelector('.math-display[data-numbered="true"]');
    if((engineProfile.engine==='xelatex'||luaDisplays||luaEquations)&&!reuse){
      displayContexts=new WeakMap();
      displayPlacements=new WeakMap();
      let sourceCursor=0;
      children.forEach((element,index)=>{
        if(!element.matches('.math-display'))return;
        let latex=element.dataset.latex??'',delimiter=null;
        try{
          const node=editor.state.doc.resolve(editor.view.posAtDOM(element,0)).node(1);
          if(node?.attrs?.latex!==undefined){latex=node.attrs.latex??latex;delimiter=node.attrs.delimiter??null;}
        }catch{}
        const found=layoutBody.indexOf(latex,sourceCursor);
        let source=latex;
        if(delimiter==='equation'&&found!==-1){
          // The stored body excludes the environment and its label.
          const start=layoutBody.lastIndexOf('\\begin{equation}',found);
          const end=layoutBody.indexOf('\\end{equation}',found+latex.length);
          if(start>=sourceCursor&&end!==-1)source=layoutBody.slice(start,end+'\\end{equation}'.length);
        }else if(found!==-1&&displayEnvironment(latex)===null){
          const open=layoutBody.slice(Math.max(0,found-2),found);
          const close=layoutBody.slice(found+latex.length,found+latex.length+2);
          const opening=open==='\\['||open==='$$'?open:delimiter;
          const closing=close==='\\]'||close==='$$'?close:null;
          if(opening)source=(opening==='\\['?'\\[':opening)+latex+(closing??(opening==='\\['?'\\]':'$$'));
        }
        const offset=layoutBody.indexOf(source,sourceCursor);
        let blankBefore=true,blankAfter=true;
        if(offset!==-1){
          sourceCursor=offset+source.length;
          // A single Windows CRLF must never backtrack into two line breaks.
          blankBefore=/(?:\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n?|\n)[ \t]*$/.test(layoutBody.slice(0,offset));
          blankAfter=/^[ \t]*(?:\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n?|\n)/.test(layoutBody.slice(sourceCursor));
        }
        const envName=delimiter?null:displayEnvironment(latex);
        const previous=children[index-1],following=children[index+1];
        const initialDisplay=!index&&!maketitle&&profile.rawClassName==='article'&&
          editor.state.doc.firstChild?.type.name==='mathBlock'&&
          ['\\[','displaymath'].includes(editor.state.doc.firstChild.attrs.delimiter);
        const kernelBracket=initialDisplay&&!packageDeclarations(paragraphPreamble).some(
          pkg=>!pkg.opaque&&['amsmath','mathtools'].includes(pkg.name));
        displayContexts.set(element,{previous,following,blankBefore,blankAfter,initialDisplay,kernelBracket,
          isEnv:Boolean(envName),envName:envName??''});
      });
    }
    children.forEach((element,index)=>{
      if(!element.matches('.math-display')||reuse&&!(nextDisplay&&index===focusIndex+1))return;
      const previous=children[index-1],following=children[index+1];
      let short=false;
      const joinsPrevious=previous?.matches('.math-display');
      const joinsNext=following?.matches('.math-display');
      const numbered=luaEquations&&element.dataset.numbered==='true';
      if(engineProfile.engine==='xelatex'||numbered||(luaDisplays&&(joinsPrevious||joinsNext))){
        const context=displayContexts.get(element)??{
          previous,following,blankBefore:true,blankAfter:true,initialDisplay:false,kernelBracket:false,
          isEnv:Boolean(displayEnvironment(element.dataset.latex??'')),
          envName:displayEnvironment(element.dataset.latex??'')??'',
        };
        const placement=texDisplayPlacement(element,{...context,previous,following,
          previousPlacement:joinsPrevious?displayPlacements.get(previous):null},zoom);
        displayPlacements.set(element,placement);
        if(luaDisplays&&!numbered){
          element.style.marginBlockStart=joinsPrevious&&placement.gapBefore!==null?placement.gapBefore+'px':'';
          element.style.marginBlockEnd=joinsNext?'0px':'';
          element.dataset.displaySkip=placement.skip;
          return;
        }
        const initialDisplay=context.initialDisplay;
        const expectedStart=initialDisplay?topSkip+(placement.legacyAbove??0):
          placement.gapBefore!==null?placement.gapBefore:
          index?placement.legacyAbove:null;
        const expectedEnd=placement.gapAfter!==null?placement.gapAfter:placement.legacyBelow;
        element.style.marginBlockStart=expectedStart===null?'':expectedStart+'px';
        element.style.marginBlockEnd=expectedEnd===null?'':expectedEnd+'px';
        element.dataset.displaySkip=placement.skip;
        if(!reuse){
          if(index>0&&placement.gapBefore!==null&&previous&&!previous.matches('.math-display'))
            baseRules.push('.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index-1]+
              '{margin-block-end:0!important}');
          if(following&&placement.gapAfter!==null&&!following.matches('.math-display'))
            baseRules.push('.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index+1]+
              '{margin-block-start:0!important}');
        }
        return;
      }
      element.style.removeProperty('margin-block-start');
      element.style.removeProperty('margin-block-end');
      if(previous?.tagName==='P'&&previous.textContent.trim()){
        const range=document.createRange();
        range.selectNodeContents(previous);
        const rects=[...range.getClientRects()];
        if(rects.length){
          const right=Math.max(...rects.map(r=>r.right));
          const em=parseFloat(getComputedStyle(previous).fontSize)||16;
          short=(right-pageRect.left)/zoom<=contentRight-2*em;
        }
      }
      const skip=short?'short':'long';
      if(element.dataset.displaySkip!==skip){
        if(wrapsText)element.dataset.displaySkip=skip;
        else skipChanges.push([element,skip]);
      }
    });
    for(const [element,skip] of skipChanges)element.dataset.displaySkip=skip;
    if(!reuse)for(const wrapper of children.filter(el=>el.matches('.tableWrapper'))){
      const table=wrapper.querySelector('table[data-atomic-tabular],table[data-tabularx],table[data-tblr],table[data-column-layout]:not([data-longtable])');
      const sourceTable=table ?? wrapper.querySelector('table');
      if(sourceTable?.dataset.mixedParagraphs){
        const selector='.document-page .ProseMirror > '+blockSelectors[children.indexOf(wrapper)];
        baseRules.push(...mixedParagraphRules(sourceTable,selector));
      }
      const preceding=wrapper.previousElementSibling?.querySelector(':scope > table');
      if((preceding?.lineaeStandardTable?.colorDashNodes&&sourceTable?.lineaeTabu)||
         (preceding?.lineaeTabu&&sourceTable?.lineaeLongtable?.xtab)){
        // These independent alignment paragraphs are taller than the
        // available interline glue. TeX uses \lineskip between their boxes.
        const selector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[children.indexOf(wrapper)];
        baseRules.push(selector+':has(> table:is([data-tabu],[data-xtabular])):not(:first-child){margin-block-start:'+lineSkip+'px}');
      }
      // A single common array strut governs every cell, so measure a plain-text
      // cell (no math/sup/sub noise) instead of whichever cell happens to be
      // first; th cells are eligible because they share the same strut.
      const cellPool=sourceTable?Array.from(sourceTable.querySelectorAll(':is(td,th) > p')):[];
      const cell=cellPool.find(p=>p.textContent.trim()&&!p.querySelector('math-field,img,sup,sub,br'))??cellPool[0]??null;
      const standard=sourceTable?.lineaeStandardTable;
      if(standard){
        const selector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[children.indexOf(wrapper)];
        if(sourceTable.hasAttribute('data-delarray-display')&&wrapper.nextElementSibling?.matches('.tableWrapper')&&
           /^(?:article|book|report)$/.test(profile.rawClassName)){
          const previous=wrapper.previousElementSibling;
          if(!previous||previous.matches('.tableWrapper')){
            // A display entered from vertical mode starts with an empty
            // paragraph line. The short display skip follows that line.
            const {belowdisplayshortskip}=xeDisplayParameters(classSize);
            baseRules.push(selector+'{margin-block-end:'+(belowdisplayshortskip+lineSkip)+'px}');
          }
        }
        const fraction=/^([\d.]+)%$/.exec(standard.boxWidth);
        const target=fraction?Number(fraction[1])*editable.getBoundingClientRect().width/zoom/100:
          texDimension(standard.boxWidth,parseFloat(getComputedStyle(sourceTable).fontSize));
        const align=sourceTable.dataset.tableAlign;
        if(!align&&!sourceTable.hasAttribute('data-float-centered')&&!sourceTable.hasAttribute('data-float-environment'))
          baseRules.push(selector+'{margin-inline:'+(standard.noindent?'0':'var(--tex-paragraph-indent)')+' auto}');
        if(target!==null)baseRules.push(selector+'{width:'+target+'px}');
        const texPx=96/72.27;
        const addedHeight=standard.extrarowheight??0;
        if(addedHeight){
          baseRules.push(selector+' > table > tbody > tr > :is(td,th){padding-block-start:'+addedHeight+'px}');
        }
        const firstRule=standard.rules.some(rule=>rule.name==='firsthline');
        const lastRule=standard.rules.some(rule=>rule.name==='lasthline');
        const topSurround=firstRule?2*texPx:0,bottomSurround=lastRule?2*texPx:0;
        const booktabs=tableRuleLayers(sourceTable,wrapper,selector,zoom,standard);
        if(booktabs.rules.length){
          baseRules.push(selector+' > table > tbody > tr > :is(td,th){padding-top:calc('+
            addedHeight+'px + var(--tex-table-rule-space, 0px) + var(--tex-nice-block-ascent,0px))}');
        }
        if(standard.colorDashNodes){
          const style=getComputedStyle(sourceTable);
          const baseline=parseFloat(style.lineHeight),axis=parseFloat(style.fontSize)/4;
          for(const block of standard.niceBlocks){
            if(!block.defaultVertical||block.bottom!==block.row+1||block.right===block.col+1)continue;
            // The first pass measures the wrapped block before drawing it.
            // arydshln's two auxiliary rows add two internal line skips.
            const half=baseline/2+texPx;
            const top=Math.max(0,half+axis-.7*baseline),bottom=Math.max(0,half-axis-.3*baseline);
            const row=selector+' > table > tbody > tr:nth-child('+(block.row+1)+')';
            baseRules.push(row+'{--tex-nice-block-ascent:'+top+'px}',row+' > :is(td,th){padding-bottom:'+bottom+'px}');
          }
        }
        if(firstRule||lastRule){
          baseRules.push(selector+'{position:relative;padding-block:'+topSurround+'px '+bottomSurround+'px}');
          const rect=sourceTable.getBoundingClientRect();
          const offset=(rect.left-wrapper.getBoundingClientRect().left)/zoom;
          for(const [shown,pseudo,side] of [[firstRule,'before','top'],[lastRule,'after','bottom']]){
            if(shown)baseRules.push(selector+'::'+pseudo+'{content:"";position:absolute;pointer-events:none;left:'+
              offset+'px;width:'+rect.width/zoom+'px;height:'+(.4*texPx)+'px;'+side+':'+(1.6*texPx)+'px;background:currentColor}');
          }
        }
        if(sourceTable?.lineaeTabu?.tabuSpacing)
          baseRules.push(...tabuRowRules(sourceTable,selector,zoom,inkMetrics));
        if(wrapper===children[0]&&wrapper.parentElement===editable&&!maketitle&&cell&&
           !sourceTable.hasAttribute('data-float-environment')&&
           standard.rules.every(rule=>rule.pattern||rule.thickness!==undefined||/^(?:first|last)hline$/.test(rule.name))){
          const style=getComputedStyle(cell);
          const height=sourceTable.getBoundingClientRect().height/zoom+addedHeight*sourceTable.rows.length+topSurround+bottomSurround+booktabs.height;
          const position=standard.position?.trim();
          let ascent=tableBoxAscent(position,height,parseFloat(style.lineHeight),parseFloat(style.fontSize));
          // The opening rule of scrguide's top-aligned vtop gives it zero height.
          if(position==='t')ascent=standard.description?0:ascent+addedHeight+topSurround;
          if(position==='b')ascent-=bottomSurround;
          const glue=Math.max(0,topSkip-ascent);
          if(glue)baseRules.push(selector+'{margin-block-start:'+glue+'px}');
        }
        if(standard.specs.some(spec=>spec.type==='w'||spec.type==='W')){
          const range=document.createRange();
          for(const row of sourceTable.rows){
            let column=0;
            for(const cell of row.cells){
              const spec=standard.specs[column];
              column+=cell.colSpan;
              const paragraph=cell.firstElementChild;
              if(!['w','W'].includes(spec?.type)||cell.colSpan!==1||!paragraph?.matches('p')||
                 !cell.matches('[data-tblr-style*=\'"whiteSpace":"nowrap"\']'))continue;
              range.selectNodeContents(paragraph);
              const overflow=(range.getBoundingClientRect().width-paragraph.getBoundingClientRect().width)/zoom;
              if(overflow<=.01)continue;
              // array's W suppresses negative stretch, so only w can spill to the left.
              const shift=spec.type==='W'?0:spec.align==='right'?overflow:spec.align==='center'?overflow/2:0;
              baseRules.push(selector+' > table > tbody > :nth-child('+(row.sectionRowIndex+1)+
                ') > :nth-child('+(cell.cellIndex+1)+') > p{text-align:left;text-indent:'+(-shift)+'px}');
            }
          }
        }
        const fill=standard.gaps.find(gap=>gap.fill)?.column;
        const count=standard.specs.length-Math.max(1,fill??0);
        if(target!==null&&fill!==undefined&&count>0){
          const extra=(target-sourceTable.getBoundingClientRect().width/zoom)/count;
          if(extra>0&&[...sourceTable.rows].every(row=>[...row.cells].every(cell=>cell.colSpan===1))){
            const first=Math.max(1,fill)+1;
            const padding=getComputedStyle(sourceTable.rows[0].cells[first-1]).paddingLeft;
            baseRules.push(selector+' > table > tbody > tr > :nth-child(n+'+(first+1)+
              '){padding-left:calc(var(--tabcolsep) + '+extra+'px)}');
            baseRules.push(selector+' > table > tbody > tr > :nth-child('+first+
              '){padding-left:calc('+padding+' + '+extra+'px)!important}');
          }
        }
        if(standard.specs.some(spec=>spec.widthCSS||spec.xColumn==='m'||spec.xColumn==='b')){
          for(const row of sourceTable.rows){
            const rowSelector=selector+' > table > tbody > tr:nth-child('+(row.sectionRowIndex+1)+')';
            const heights=[...row.cells].map(cell=>{
              const paragraph=cell.firstElementChild,style=getComputedStyle(paragraph);
              const baseline=parseFloat(style.lineHeight),height=paragraph.getBoundingClientRect().height/zoom;
              const extra=Math.max(0,height-baseline);
              const align=getComputedStyle(cell).verticalAlign;
              // array.sty leaves a one-line m cell on its natural baseline.
              return align==='bottom'?extra:align==='middle'?extra/2:0;
            });
            const rowHeight=Math.max(...heights);
            heights.forEach((height,index)=>baseRules.push(rowSelector+' > :nth-child('+(index+1)+
              '){vertical-align:top!important;padding-top:calc('+(rowHeight-height+addedHeight)+
              'px + var(--tex-table-rule-space, 0px) + var(--tex-nice-block-ascent,0px))}'));
          }
        }
        baseRules.push(...booktabs.rules);
      }
      if(['longtable','longtabu','xtabular'].includes(sourceTable?.lineaeLongtable?.environment)){
        const selector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[children.indexOf(wrapper)];
        const xtab=sourceTable.lineaeLongtable.xtab;
        if(xtab?.caption){
          const row=sourceTable.querySelector('tr[data-longtable-caption]'),paragraph=row?.querySelector('p');
          if(paragraph){
            const style=getComputedStyle(paragraph);
            const ink=inkMetrics(paragraph.textContent,style);
            const ascent=xtab.caption==='top'?topSkip:ink.a+11*96/72.27;
            const height=ascent+ink.d+(xtab.caption==='top'?96/72.27:0);
            baseRules.push(selector+' > table > tbody > tr[data-longtable-caption]{--xtab-caption-height:'+
              height+'px;--xtab-caption-shift:'+(ascent-lineBoxAscent(paragraph))+'px}');
          }
        }
        if(sourceTable.hasAttribute('data-tex-rule-rows'))
          baseRules.push(...tableRuleLayers(sourceTable,wrapper,selector,zoom,sourceTable.lineaeLongtable).rules);
        for(const [row,settings] of Object.entries(sourceTable.lineaeLongtable.rowDirectives)){
          if(settings.spacing>0)baseRules.push(selector+' > table > tbody > tr:nth-child('+(Number(row)+1)+
            ') > :is(td,th){padding-bottom:calc(var(--tex-table-rule-bottom,0px) + '+settings.spacing+'px)}');
        }
        setPaginationRules(baseRules.join('\n'));
      }
      if(sourceTable?.lineaeSections && Math.max(...Object.values(sourceTable.lineaeSections).map(r=>r[1]))<sourceTable.rows.length){
        const sections={};
        const prefix='.document-page .ProseMirror > '+blockSelectors[children.indexOf(wrapper)];
        const baselineAdjust=cell ? .7*parseFloat(getComputedStyle(cell).lineHeight)-lineBoxAscent(cell) : 0;
        for(const [kind,[start,end]] of Object.entries(sourceTable.lineaeSections)){
          const rows=Array.from(sourceTable.rows).slice(start,end);
          const widths=rows.map(row=>Array.from(row.cells,c=>c.getBoundingClientRect().width/zoom));
          const rowHeights=rows.map(row=>sourceTable.lineaeLongtable?.xtab&&row.hasAttribute('data-longtable-caption')
            ?parseFloat(getComputedStyle(row).getPropertyValue('--xtab-caption-height')):row.getBoundingClientRect().height/zoom);
          const ordinary=rows.flatMap((row,i)=>row.hasAttribute('data-longtable-caption')?[]:[rowHeights[i]]);
          const caption=sourceTable.lineaeLongtable?.xtab?.caption==='top'&&rows.find(row=>row.hasAttribute('data-longtable-caption'));
          const paragraph=caption?.querySelector?.('p'),style=paragraph&&getComputedStyle(paragraph);
          const title=style&&inkMetrics(sourceTable.lineaeLongtable.caption.title,style);
          const endsWithRule=sourceTable.lineaeLongtable?.rules?.some(rule=>rule.sectionEnd===kind);
          const dash=sourceTable.lineaeLongtable?.dashlines;
          let dashBox;
          if(dash){
            const depth={left:0,right:0};
            let height=0;
            const drawingRows=[];
            for(const [index,rowHeight] of rowHeights.entries()){
              const sourceIndex=start+index;
              const intersections=sourceTable.lineaeLongtable.rules.filter(rule=>rule.name==='hhline'&&
                (rule.sectionEnd?rule.sectionEnd===kind&&sourceIndex===end-1:rule.boundary===sourceIndex));
              const untracked=intersections.reduce((sum,{pattern})=>sum+
                (/[=tb#:]/.test(pattern)?2*dash.weight+dash.separation:pattern.includes('-')?dash.weight:0),0);
              const rowHeightForDrawing=rowHeight-untracked;
              height+=rowHeightForDrawing;
              drawingRows.push({sourceIndex,height:rowHeightForDrawing});
              for(const {drawingSide,rules} of dash.verticalRows[sourceIndex]??[]){
                if(rules.length)depth[drawingSide]=height;
              }
            }
            dashBox={height,depth,rows:drawingRows};
          }
          sections[kind]={kind,end,rows,widths,baselineAdjust,rowHeights:ordinary,endsWithRule,dashBox,
            ...(title&&{captionReserve:title.a+title.d+20*96/72.27}),height:rowHeights.reduce((sum,height)=>sum+height,0)};
        }
        const count=Math.max(...Object.values(sections).map(s=>s.end));
        baseRules.push(prefix+' > table > tbody > tr:nth-child(-n+'+count+'){display:none}');
        sectionMetrics.set(wrapper,sections);
      }
      const previous=wrapper.previousElementSibling;
      if(sourceTable?.hasAttribute('data-longtable') && previous?.matches('p[data-tex-paragraph]') &&
         !previous.querySelector('math-field,img,strong,em,sup,sub')){
        // LTpre follows the depth of the last TeX text box. A CSS line
        // also includes the unused leading below its last baseline.
        const text=document.createRange();
        text.selectNodeContents(previous);
        const lastBreak=Array.from(previous.querySelectorAll('.tex-paragraph-break')).at(-1);
        if(lastBreak)text.setStartAfter(lastBreak);
        const style=getComputedStyle(previous);
        const context=document.createElement('canvas').getContext('2d');
        context.font='1000px '+style.fontFamily;
        const inkDepth=context.measureText(text.toString()).actualBoundingBoxDescent*parseFloat(style.fontSize)/1000;
        const cssDepth=parseFloat(style.lineHeight)-lineBoxAscent(previous);
        const depthAdjustment=inkDepth-cssDepth;
        const selector='.document-page .ProseMirror > '+blockSelectors[children.indexOf(wrapper)];
        baseRules.push(selector+'{--lt-depth-adjust:'+depthAdjustment+'px}');
      }
      if(cell){
        const selector='.document-page .ProseMirror > '+blockSelectors[children.indexOf(wrapper)];
        const previous=wrapper.previousElementSibling;
        const kernelGrid=editable.hasAttribute('data-native-kernel-tabular') &&
          sourceTable.matches('table[data-border-mode="grid"]:not([data-booktabs],[data-longtable],[data-tblr],[data-float-environment],[data-tabularx])');
        if(kernelGrid){
          const rule=parseFloat(getComputedStyle(cell.parentElement).borderLeftWidth);
          // Account for the actual snapped CSS border (including fractional
          // zoom), once per column. The kernel's vertical rules take no width.
          baseRules.push(selector+' > table > tbody > tr > :is(td,th){padding-left:calc(var(--tabcolsep) - '+rule+'px)}');
          // hline contributes its TeX thickness to the alignment. CSS snaps
          // borders to device pixels, accumulating a baseline error per row.
          // Reserve the fractional space and paint the horizontal stroke in it.
          const thickness=texDimension(sourceTable.style.getPropertyValue('--table-rule-width'));
          if(thickness>0 && sourceTable.dataset.ruleStyle!=='dashed' && sourceTable.dataset.ruleStyle!=='dotted' &&
             sourceTable.dataset.ruleStyle!=='double' && !sourceTable.querySelector('[rowspan]:not([rowspan="1"])')){
            const cells=selector+' > table > tbody > tr';
            baseRules.push(cells+' > :is(td,th){--native-grid-line:'+thickness+'px;border-block:0;padding-block-start:var(--native-grid-line)}',
              cells+':last-child > :is(td,th){padding-block-end:var(--native-grid-line)}',
              cells+' > :is(td,th)::before{content:"";position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 var(--native-grid-line) currentColor}',
              cells+':last-child > :is(td,th)::before{box-shadow:inset 0 var(--native-grid-line) currentColor,inset 0 calc(-1 * var(--native-grid-line)) currentColor}');
          }
          if(previous?.matches('p') && previous.textContent && !previous.querySelector('math-field,img,br')){
            const style=getComputedStyle(previous),line=parseFloat(style.lineHeight);
            const depth=inkMetrics(previous.textContent,style)?.d;
            if(Number.isFinite(depth)){
              const height=sourceTable.getBoundingClientRect().height/zoom;
              const ascent=height/2+parseFloat(getComputedStyle(cell).fontSize)/4;
              const space=line-depth-ascent;
              const top=depth+(space<0?96/72.27:space);
              baseRules.push(selector+'{margin-block-start:'+(top-(line-lineBoxAscent(previous)))+'px}');
            }
          }
        }
        // Plain array.sty tabular: single column rules overhang the column
        // box and extra rules widen it by \doublerulesep; \hline rows add
        // \arrayrulewidth as padding and an inked stroke.
        if(kernelLayout&&!kernelGrid&&wrapper.parentElement===editable&&
           sourceTable?.hasAttribute('data-atomic-tabular')&&sourceTable.dataset.columnLayout&&
           !sourceTable.matches('[data-booktabs],[data-tabularx],[data-tabu],[data-tblr],[data-nicematrix],[data-threeparttable],[data-longtable],[data-delarray-display],[data-float-environment],[data-float-environment-name],[data-tex-multirow],[data-tex-span-panels]')&&
           (!sourceTable.dataset.ruleStyle||sourceTable.dataset.ruleStyle==='solid')){
          const hasSpans=!!sourceTable.querySelector('[rowspan]:not([rowspan="1"]),[colspan]:not([colspan="1"]),[data-span-rules]');
          let plainRules=null;
          try {
            const boundaries=JSON.parse(sourceTable.dataset.columnLayout);
            const rows=[...sourceTable.rows];
            const columns=rows[0]?.cells.length??0;
            const rowRules=rows.map(row=>row.dataset.rules?JSON.parse(row.dataset.rules):[]);
            const trailingRules=sourceTable.dataset.trailingRules
              ? JSON.parse(sourceTable.dataset.trailingRules)
              : sourceTable.dataset.trailingRule ? ['\\'+sourceTable.dataset.trailingRule] : [];
            const cellsOk=rows.length>0&&columns>0&&rows.every(row=>row.cells.length===columns&&
              [...row.cells].every(cell=>{
                const p=cell.firstElementChild;
                if(!p?.matches('p')||cell.children.length!==1)return false;
                const lineHeight=parseFloat(getComputedStyle(p).lineHeight);
                return Number.isFinite(lineHeight)&&p.getBoundingClientRect().height/zoom<=lineHeight+.5;
              }));
            const thickness=texDimension(sourceTable.style.getPropertyValue('--table-rule-width'))??(.4*96/72.27);
            const separator=readTexLength(/\\setlength\s*\{\s*\\doublerulesep\s*\}\s*\{([^{}]*)\}/.exec(paragraphPreamble)?.[1],2)*96/72.27;
            const plainSelector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[children.indexOf(wrapper)];
            const options={selector:plainSelector,boundaries,rowRules,trailingRules,ruleWidth:thickness,doubleSep:separator};
            if(hasSpans){
              // Span-specific rules own vertical edges and column widths.
              baseRules.push(...(plainTabularCss({...options,repeatedRowsOnly:true})??[]));
            }else if(cellsOk&&Array.isArray(boundaries)&&boundaries.length===columns+1)
              plainRules=plainTabularCss(options);
          } catch { plainRules=null; }
          if(plainRules){
            baseRules.push(...plainRules);
            const index=children.indexOf(wrapper);
            const plainSelector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index];
            const headingOf=element=>element?.matches('h1,h2,h3,h4')&&element.dataset.headingCommand&&element.dataset.headingStyle!=='true';
            const headingSelector=position=>'.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+
              blockSelectors[position]+'[data-heading-command]:not([data-heading-style="true"])';
            const previous=children[index-1],next=children[index+1];
            if(previous&&headingOf(previous)&&!profile.titleStyles){
              const style=getComputedStyle(previous),lineHeight=parseFloat(style.lineHeight)||0;
              const ink=inkMetrics(previous.textContent,style);
              const parskipExtra=['section','subsection','subsubsection'].includes(previous.dataset.headingCommand)?profile.parskipPx??0:0;
              const margin=(parseFloat(style.marginBottom)||0)+parskipExtra+lineSkip+(ink?.d??0)-
                (lineHeight-lineBoxAscent(previous));
              baseRules.push(headingSelector(index-1)+'{margin-bottom:'+margin.toFixed(4)+'px}');
              if(!sourceTable.hasAttribute('data-table-align')){
                const after=previous.dataset.afterIndent;
                const indent=after!==undefined?after==='true':page.dataset.indentFirst==='true';
                baseRules.push(plainSelector+'.tableWrapper:has(> table[data-atomic-tabular]){margin-inline:'+
                  (indent?'var(--tex-paragraph-indent)':'0')+' auto}');
              }
            }
            if(next&&headingOf(next)&&!profile.titleStyles){
              const style=getComputedStyle(next);
              const ink=inkMetrics(next.textContent,style);
              const parskipExtra=['section','subsection','subsubsection'].includes(next.dataset.headingCommand)?profile.parskipPx??0:0;
              const margin=(parseFloat(style.marginTop)||0)+parskipExtra+lineSkip+(ink?.a??0)-lineBoxAscent(next);
              baseRules.push(headingSelector(index+1)+'{margin-top:'+margin.toFixed(4)+'px}');
            }
          }
        }
        // LaTeX array struts put 70% of the (stretched) baseline skip above
        // the baseline in every td/th, not just the first sampled column.
        const offset=.7*parseFloat(getComputedStyle(cell).lineHeight)-lineBoxAscent(cell);
        baseRules.push(selector+' > table > tbody > tr > :is(td,th) > p{position:relative;top:'+offset+'px}');
      }
      const overflow=table && table.getBoundingClientRect().height/zoom>pageHeight-marginTop-marginBottom;
      wrapper.toggleAttribute('data-paper-overflow',Boolean(overflow));
      if(overflow){
        const selector='.document-page .ProseMirror > '+blockSelectors[children.indexOf(wrapper)];
        baseRules.push(selector+'{max-height:'+(pageHeight-marginTop)+'px;overflow-y:auto;margin-inline:0 auto}');
      }
      wrapper.style.maxHeight=overflow?(pageHeight-marginTop)+'px':'';
      wrapper.style.overflowY=overflow?'auto':'';
      if(overflow)wrapper.title=t('表格超出纸面，可滚动编辑全部行','Table exceeds the page. Scroll to edit all rows.');
      else wrapper.removeAttribute('title');
    }
    setPaginationRules(baseRules.join('\n'));
    if(!reuse&&page.dataset.engine==='xelatex'){
      const before=baseRules.length;
      for(const [index,wrapper] of children.entries()){
        if(wrapper.hasAttribute('data-tabbing-source')){
          const selector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index];
          baseRules.push(...tabbingRules(wrapper,selector,zoom));
          const list=listBaseGeometry?.depths[0];
          if(list&&wrapper.previousElementSibling?.matches('.tableWrapper:has(> table[data-xtabular])')){
            // The separate paragraph after xtab enters tabbing's \trivlist in
            // vertical mode, so both \topsep and \partopsep are present.
            baseRules.push(selector+'[data-tabbing-source]{margin-block:'+(list.topsep+list.partopsep)+'px}');
          }
          if(index===0){
            const baseline=parseFloat(getComputedStyle(wrapper).lineHeight);
            const skip=Math.max(0,topSkip-.7*baseline);
            if(skip)baseRules.push(selector+'[data-tabbing-source]{margin-block-start:'+skip+'px}');
          }
        }
        if(!wrapper.matches('.tableWrapper'))continue;
        const table=wrapper.querySelector(':scope > table');
        const selector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index];
        if(table&&(table.lineaeStandardTable?.tabls||table.lineaeLongtable?.tabls||
            table.querySelector('[data-tex-cell-box],[data-tex-bigstrut]'))){
          baseRules.push(...cellBoxRules(table,selector,zoom,inkMetrics,diagonals));
          setPaginationRules(baseRules.join('\n'));
        }
        if(table?.querySelector('[data-tex-multirow]'))baseRules.push(...multirowRules(table,selector,zoom));
        if(table?.querySelector('[data-tex-span-panels]'))baseRules.push(...spanPanelRules(table,selector,zoom));
        if(wrapper.querySelector('[data-tex-dash-rule]'))baseRules.push(...dashRuleLayers(wrapper,selector,zoom));
        if(table?.lineaeStandardTable?.dashlines){
          baseRules.push(...dashColumnRules(table,selector,zoom,table.lineaeStandardTable));
        }
        if(table?.lineaeStandardTable?.specs?.some(spec=>spec.decimal))
          baseRules.push(...decimalRules(table,selector,zoom));
        if(table?.lineaeStandardTable?.delimiters)
          baseRules.push(...delimiterRules(table,selector,zoom,table.lineaeStandardTable));
        if(table?.hasAttribute('data-nicematrix')&&table.lineaeStandardTable)
          baseRules.push(...niceMatrixLayers(table,selector,zoom,table.lineaeStandardTable));
      }
      if(baseRules.length!==before)setPaginationRules(baseRules.join('\n'));
    }
    if(kernelLayout&&!reuse){
      // A captionless [h] float is a vbox between \intextsep glues, not a
      // caption widget: restore both glues and the interline glue after it.
      const texPx=96/72.27;
      const explicitInset=/\\setlength\s*\{\\intextsep\}/.test(paragraphPreamble);
      const headingOf=element=>element?.matches('h1,h2,h3,h4')&&
        element.dataset.headingCommand&&element.dataset.headingStyle!=='true';
      const singleLine=element=>{
        const style=getComputedStyle(element),lineHeight=parseFloat(style.lineHeight);
        return Number.isFinite(lineHeight)&&
          Math.abs(element.getBoundingClientRect().height/zoom-lineHeight)<=.5&&
          !element.querySelector('math-field,img,sup,sub,br');
      };
      const headingSelector=index=>'.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+
        blockSelectors[index]+'[data-heading-command]:not([data-heading-style="true"])';
      for(const [index,wrapper] of children.entries()){
        if(!wrapper.matches('.tableWrapper'))continue;
        const table=wrapper.querySelector(':scope > table[data-float-environment]');
        if(!table||table.dataset.placement!=='h'||table.hasAttribute('data-longtable'))continue;
        if(wrapper.previousElementSibling?.matches('.table-caption-widget'))continue;
        const selector='.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[index]+'.tableWrapper';
        const sep=explicitInset||classSize!==12
          ?parseFloat(getComputedStyle(wrapper).marginBottom)||0:14*texPx;
        const previous=children[index-1],next=children[index+1];
        const placed=headingOf(previous)&&singleLine(previous);
        baseRules.push(selector+'{margin-block-start:'+(placed?0:sep)+'px;margin-block-end:'+sep+'px}');
        if(placed){
          const style=getComputedStyle(previous),lineHeight=parseFloat(style.lineHeight);
          const ink=inkMetrics(previous.textContent,style);
          const depth=ink?.d??0;
          const descent=lineHeight-lineBoxAscent(previous);
          const after=parseFloat(style.marginBottom)||0;
          baseRules.push(headingSelector(index-1)+'{margin-bottom:'+
            (after+sep+depth-descent).toFixed(4)+'px}');
        }
        if(headingOf(next)&&singleLine(next)){
          const style=getComputedStyle(next),lineHeight=parseFloat(style.lineHeight);
          const boxHeight=inkMetrics(next.textContent,style)?.a??0;
          const ascent=lineBoxAscent(next);
          const source=headingOf(previous)&&singleLine(previous)?previous:null;
          let depth=0;
          if(source){
            const sourceStyle=getComputedStyle(source);
            depth=inkMetrics(source.textContent,sourceStyle)?.d??0;
          }
          const interline=Math.max(0,lineHeight-depth-boxHeight);
          const before=parseFloat(style.marginTop)||0;
          baseRules.push(selector+'{margin-block-end:'+
            (sep+before+interline+boxHeight-ascent).toFixed(4)+'px}');
          baseRules.push(headingSelector(index+1)+'{margin-top:0}');
        }
      }
      setPaginationRules(baseRules.join('\n'));
    }
    if(wrapAdjustments)for(const align of wrapAdjustments)align();
    const lineInitial = lineNumberPackageConfiguration(paragraphPreamble, {emPt: classSize});
    const textAscents=new Map();
    const childPositions=[];
    if(local)editor.state.doc.forEach((_node,pos)=>childPositions.push(pos));
    // The next unaffected block supplies the actual displacement, including collapsed margins.
    const tail=focusIndex+(nextDisplay?2:1);
    const tailShift=reuse&&children[tail]?unscaledRect(children[tail],pageRect,zoom).top-natural.blocks[tail].top:0;
    const positionShift=reuse?editor.state.doc.content.size-natural.doc.content.size:0;
    const blocks = children.map((element, index) => {
      if(reuse&&index!==focusIndex){
        const cached=natural.blocks[index];
        if(index>=tail)return {...cached,top:cached.top+tailShift,lines:cached.lines?.map(line=>
          ({...line,top:line.top+tailShift,position:line.position+positionShift}))};
        if(index>focusIndex)return {...cached,...unscaledRect(element,pageRect,zoom)};
        return {...cached};
      }
      const rect = unscaledRect(element,pageRect,zoom);
      const cached=local&&childPositions[index]!==local.position?blockMeasurements.get(editor.state.doc.child(index)):null;
      if(cached){
        const top=rect.top-cached.block.top,position=childPositions[index]-cached.position;
        return {...cached.block,...rect,lines:cached.block.lines?.map(line=>({...line,top:line.top+top,position:line.position+position}))};
      }
      if(work)work.measured++;
      // TeX's tabular/tabularx/tblr/table[H] are single boxes: array.sty
      // builds a \vtop/\vbox and float.sty wraps the float in a \vbox that is
      // shipped out whole. Only longtable uses \LT@start and an output routine
      // to break between rows and repeat the head. Authored rich tables have no
      // TeX source marker and keep the editor's optional continuation feature.
      const sourceTable = element.matches('.tableWrapper') ? element.querySelector('table') : null;
      const longtable = Boolean(sourceTable?.hasAttribute('data-longtable'));
      const texBox = Boolean(sourceTable && (sourceTable.hasAttribute('data-atomic-tabular') ||
        sourceTable.hasAttribute('data-tabularx') || sourceTable.hasAttribute('data-tblr') ||
        sourceTable.hasAttribute('data-column-layout')));
      const editorTable = Boolean(sourceTable && !texBox);
      const classTable=kernelLayout&&/^(?:article|book|report)$/.test(profile.rawClassName)&&
        !/\\maxdepth\b/.test(paragraphPreamble)&&sourceTable?.lineaeStandardTable?.environment==='tabular'&&
        !sourceTable.matches('[data-longtable],[data-float-environment],[data-threeparttable]');
      const boxDepth=classTable?rect.height-tableBoxAscent(sourceTable.lineaeStandardTable.position?.trim(),
        rect.height,parseFloat(getComputedStyle(sourceTable).lineHeight),parseFloat(getComputedStyle(sourceTable).fontSize)):0;
      const after = element.nextElementSibling;
      const captionGroup = element.matches('.table-caption-widget') && Boolean(after?.matches('.tableWrapper') &&
        after.querySelector('table[data-atomic-tabular],table[data-tabularx],table[data-tblr],table[data-column-layout]') &&
        !after.querySelector('table[data-longtable]'));
      const block = {
        top: rect.top,
        // An interior blank line occupies a real line box. Measuring only its
        // top can strand a zero-height page break alone on the next sheet.
        height: !after && element.matches('p:not([data-blank-line])') &&
          element.firstElementChild?.matches('br.ProseMirror-trailingBreak:only-child') &&
          !element.textContent ? 0 : rect.height,
        belowCaption: captionGroup && element.dataset.captionPosition==='below' &&
          !after.querySelector('table[data-sidecap]'),
        keepWithNext: /^H[1-3]$/.test(element.tagName) || captionGroup ||
          element.dataset.latexEnvironment==='EnvFullwidth',
        minimumRemaining: ['section','subsection','subsubsection'].includes(element.dataset.headingCommand)&&profile.titleStyles?.bottomTitleSpace
          ? bodyHeight*profile.titleStyles.bottomTitleSpace:0,
        keepWithPrevious: element.matches('.math-display'),
        // The kernel's page goal excludes the last box's depth, capped at \maxdepth.
        hang: element.matches('.math-display') ? glyphDepth(element,zoom,engineProfile.engine) :
          Math.min(topSkip/2,Math.max(0,boxDepth)),
        atomicTable: texBox && !longtable || element.matches('[data-picture-visible],[data-savebox-visible],[data-latex-environment="minipage"],[data-latex-environment="varwidth"],[data-latex-environment="articleside"],[data-latex-environment="EnvFullwidth"]')||
          element.dataset.latexEnvironment==='fullwidth'&&getComputedStyle(element).getPropertyValue('--fullwidth-atomic').trim()==='1',
        // Only longtables and authored rich tables take a row plan. The
        // authored (marker-less) case keeps the editor's optional continuation
        // header; TeX single boxes never split.
        table: longtable || editorTable ? tableMeta(element, pageRect, zoom, sectionMetrics.get(element)) : null,
        canMove: !longtable,
        landscape: element.dataset.latexEnvironment==='landscape'&&element.dataset.landscape==='true'
          ? {orientation:'landscape',
            provider:element.dataset.landscapeProvider||null,
            pageRotate:element.dataset.landscapePageRotate?Number(element.dataset.landscapePageRotate):null,
            angle:Number(element.dataset.landscapeAngle)||90}
          : null,
      };
      if(kernelLayout&&!profile.titleStyles&&
         ['section','subsection','subsubsection'].includes(element.dataset.headingCommand)&&
         element.matches(':is(h1,h2,h3)[data-heading-command]:not([data-heading-style="true"])')){
        // Allow the heading's leading above its ink to extend into the margin.
        const ink=inkMetrics(element.textContent,getComputedStyle(element));
        if(ink)block.pageStartAdjustment=Math.max(topSkip,ink.a)-lineBoxAscent(element);
      }
      if((elasticTables||movableWrap)&&element.matches('p')){
        const ascent=lineBoxAscent(element);
        if(movableWrap)block.ascent=ascent;
        block.pageStartAdjustment=topSkip-ascent;
        block.hang=Math.max(0,(parseFloat(getComputedStyle(element).lineHeight)||0)-ascent-3);
      }
      if(engineProfile.engine==='xelatex'&&sourceTable?.hasAttribute('data-delarray-display')&&
         /^(?:article|book|report)$/.test(profile.rawClassName)&&
         (!element.previousElementSibling||element.previousElementSibling.matches('.tableWrapper')))
        block.pageStartAdjustment=topSkip+lineSkip;
      // Only line numbers and margin notes consume individual prose baselines.
      // A probe inserts a DOM node and forces layout between geometry reads.
      block.lines = element.tagName === 'P' ? paragraphLines(editor, element, block, pageRect, zoom,
        lineInitial.loaded || Boolean(element.querySelector('.marginnote-node'))) : null;
      if((movableWrap||doubleColumn)&&block.lines&&element.matches('p')){
        // Glyph bounds start above the line box. Charging that extra height
        // once per paragraph pushes later baselines down the column.
        const offset=block.top-block.lines[0].top;
        for(const line of block.lines)line.top+=offset;
        const last=block.lines.at(-1);
        last.height=block.top+block.height-last.top;
      }
      if(element.matches?.('pre[data-tex-literal],pre[data-tex-listing],pre[data-tex-literal-box],blockquote[data-alltt]')){
        const match=blockNodeAtElement(editor,element);
        const literalNode=match?.node??null;
        const literalProfile=literalNode
          ?literalBoxProfile(literalNode,{preamble:paragraphPreamble,literal:profile.literal??null,
            paragraphIndent:profile.paragraphIndent??''})
          :null;
        if(literalProfile){
          const cached=literalLineBoxFor(element,editor.state.doc);
          const width=element.getBoundingClientRect().width/zoom;
          const box=cached?.profile?.kind===literalProfile.kind&&cached?.doc===editor.state.doc
            ?cached.box
            :layoutLiteralLineBoxes(literalProfile,{lineWidthPx:listingMeasure(element,width,literalProfile)});
          if(box){
            const textPosition=match.contentPosition??(match.position+1);
            if(literalProfile.kind==='alltt'){
              const lines=[];
              const children=[...element.children];
              const blockChildren=literalNode.content?.content??literalNode.content??[];
              let offset=0;
              for(const [childIndex,childNode] of [...blockChildren].entries()){
                const childStart=match.position+1+offset;
                const childSize=childNode.nodeSize??2;
                offset+=childSize;
                const childDom=children[childIndex];
                if(!childDom?.getClientRects?.().length)continue;
                const rect=unscaledRect(childDom,pageRect,zoom);
                const nodeType=childNode.type?.name??childNode.type;
                if(nodeType==='paragraph'){
                  const lineHeight=parseFloat(getComputedStyle(childDom).lineHeight)||rect.height;
                  lines.push({position:childStart+1,top:rect.top,height:Math.max(1,rect.height),
                    ascent:Math.min(rect.height,lineHeight*.75),allttLine:true,
                    allttChildIndex:childIndex});
                }else{
                  lines.push({position:childStart+1,top:rect.top,height:Math.max(1,rect.height),
                    ascent:rect.height*.5,allttDisplay:true,
                    allttChildIndex:childIndex});
                }
              }
              if(lines.length){
                block.literal={kind:'alltt',profile:literalProfile,box,textPosition,element};
                block.lines=lines;
              }
            }else if(!box.atomic&&box.lines?.length){
              const caption=box.caption;
              const bottomExtra=caption?.positions.bottom?caption.heightPx+caption.gapPx:0;
              block.literal={kind:literalProfile.kind,profile:literalProfile,box,textPosition,element,
                captionNumber:cached?.captionNumber??1};
              if(literalProfile.kind==='lstlisting')block.listing=block.literal;
              block.height=Math.max(block.height,box.heightPx);
              block.lines=box.lines.map((line,index)=>({
                position:textPosition+line.from,
                top:block.top+line.topPx,
                height:line.heightPx+(index===box.lines.length-1?bottomExtra:0),
                ascent:line.ascentPx,
                listingLine:literalProfile.kind==='lstlisting'?line:null,
                literalLine:line,
              }));
            }else{
              block.literal={kind:literalProfile.kind,profile:literalProfile,box,textPosition,element,
                captionNumber:cached?.captionNumber??1};
              if(literalProfile.kind==='lstlisting')block.listing=block.literal;
              if(literalProfile.kind==='verbatim'||literalProfile.kind==='fancyvrb')
                block.atomicTable=true;
            }
          }
        }
      }
      if(!block.lines && element.matches('ul,ol,dl')){
        block.lines = measureListLines(editor, element, pageRect, zoom);
        if(block.lines&&element.hasAttribute('data-bibliography-title')){
          // The generated section title travels with the first reference,
          // even when a deferred table occupies the top of this page.
          const first=block.lines[0];
          first.height+=first.top-block.top;
          first.top=block.top;
        }
        const list = listLayouts?.get(element);
        if(block.lines) block.list = {penalties:list?.layout?.penalties ?? listBaseGeometry?.penalties,
          vertical:list?.vertical ?? true};
      }
      if(element.hasAttribute('data-tabbing-source')){
        block.tabbing=JSON.parse(element.dataset.tabbingSource).rows;
        block.lines=[...element.children].flatMap((row,rowIndex)=>row.hasAttribute('data-tabbing-hidden')?[]:[{
          ...unscaledRect(row,pageRect,zoom),position:editor.view.posAtDOM(row,0),rowIndex,
          keepWithNext:block.tabbing[rowIndex].noBreak,
        }]);
        block.pageStartAdjustment=Math.max(0,topSkip-.7*parseFloat(getComputedStyle(element).lineHeight));
      }
      // shortcut: split paragraph-only fullwidth boxes, extend when nested blocks expose their breakpoints.
      if(!block.atomicTable&&element.dataset.latexEnvironment==='fullwidth'&&element.children.length&&
          [...element.children].every(child=>child.matches('p'))){
        const lines=[...element.children].flatMap(child=>{
          const childRect=unscaledRect(child,pageRect,zoom);
          return paragraphLines(editor,child,childRect,pageRect,zoom)??
            [{...childRect,position:editor.view.posAtDOM(child,0)}];
        });
        if(lines.length>1)block.lines=lines;
        const local=getComputedStyle(element),baseline=parseFloat(local.lineHeight)||0;
        const own=name=>parseFloat(local.getPropertyValue('--fullwidth-'+name))||0;
        const first=element.firstElementChild;
        const ascent=lineBoxAscent(first)+unscaledRect(first,pageRect,zoom).top-lines[0].top;
        block.fullwidth={
          minimum:Math.max(2*baseline,Math.min(rect.height,2*baseline+own('inner-top'))),
          splitTop:Math.max(0,own('split-top')-ascent),
          splitBottom:own('split-bottom'),
          shift:own('twoside')===1?own('right')-own('left'):0,
        };
      }
      if (element.matches('.toc-block')) {
        // The TOC is one atom in the document but its title and entries paginate
        // independently, so expose their real rectangles to the planner.
        const items = [];
        for (const [childIndex, child] of Array.from(element.children).entries()) {
          if (!child.matches('.toc-title,.toc-entry')) continue;
          items.push({
            ...unscaledRect(child, pageRect, zoom),
            childIndex,
            gapIndex: child.previousElementSibling?.matches('.toc-page-gap') ? childIndex - 1 : -1,
          });
        }
        const fits = items.length > 1
          && items.every(item => item.height <= bodyHeight + 3)
          && items[0].height + items[1].height <= bodyHeight + 3;
        block.toc = fits ? items : null;
        // A relative title offset can lift the first TOC line above the block
        // box; account for it so the planner doesn't translate the whole block back.
        if (fits && items[0].top < rect.top) block.pageStartAdjustment = items[0].top - rect.top;
      }
      return block;
    });
    if(elasticTables){
      // float.sty emits separate intextsep glues on both sides of an [H]
      // box. Re-read display skips because a nearby edit can change them.
      const hShrink=(classSize===12?4:2)*lineSkip;
      const displayShrink=(classSize-5)*lineSkip;
      for(const [index,element] of children.entries()){
        const prior=children[index-1];
        const beforeFloat=fixedTableCaption(element)||fixedFigure(element)?hShrink:0;
        blocks[index].fixedFloat=beforeFloat>0;
        const afterFloat=fixedTableCaption(children[index-2])||fixedFigure(prior)?hShrink:0;
        const beforeDisplay=element.dataset.displaySkip==='long'?displayShrink:0;
        const afterDisplay=prior?.dataset.displaySkip==='long'?displayShrink:
          prior?.dataset.displaySkip==='short'?3*lineSkip:0;
        // size*.clo caps the depth outside the page body at half of topskip.
        if(element.matches('.math-display'))blocks[index].hang=Math.min(blocks[index].hang,topSkip/2);
        blocks[index].shrinkBefore=beforeFloat+afterFloat+beforeDisplay+afterDisplay;
      }
    }
    if(profile.className==='ctexart')blocks.forEach((block,index)=>{
      if(!block.lines||block.tabbing)return;
      const element=children[index];
      if(!block.ascentKey){
        const style=getComputedStyle(element);
        block.ascentKey=[style.fontFamily,style.fontSize,style.lineHeight].join(' ');
      }
      if(!textAscents.has(block.ascentKey)){
        block.ascent??=lineBoxAscent(element);
        textAscents.set(block.ascentKey,block.ascent);
      }
      block.pageStartAdjustment=topSkip-textAscents.get(block.ascentKey)+block.lines[0].top-block.top;
    });
    children.forEach((element, index) => {
      if(element.matches('[data-package-preview="geometry"],[data-package-preview="pdfpages"]')){
        if(index>0)blocks[index].forceBreak='clear';
        if(blocks[index+1])blocks[index+1].forceBreak='clear';
      }
      if(blocks[index]?.landscape){
        // \landscape starts and ends with \clearpage: the page range is
        // independent of the surrounding portrait flow.
        if(index>0)blocks[index].forceBreak='clear';
        if(blocks[index+1])blocks[index+1].forceBreak='clear';
      }
      if(isTitlePageEnvironment(element)){
        if(blocks[index]){
          blocks[index].titlePage=true;
          if(index>0)blocks[index].forceBreak=true;
        }
        if(blocks[index+1])blocks[index+1].forceBreak=true;
      }
      if(element.matches('.page-break,[data-page-break]')&&blocks[index+1]){
        blocks[index+1].forceBreak=/^\\clearpage\b/.test(element.dataset.pageBreakSource)?'clear':true;
      }
      if(!element.matches('[data-raw],[data-layout-command]')||!blocks[index+1])return;
      let command=element.dataset.layoutCommand??element.textContent;
      if(element.dataset.rawSource){
        try{command=JSON.parse(element.dataset.rawSource);}catch{}
      }
      command=String(command??'').trim();
      if(command==='\\cleardoublepage')blocks[index+1].forceBreak=profile.pageLayout.twoside?'odd':'clear';
      else if(command==='\\clearpage')blocks[index+1].forceBreak='clear';
    });
    // The class titlepage branch prints its title in #document-meta, outside
    // the editable block list. Force the first body block to a new sheet so
    // the following text starts on page 2 as in XeLaTeX.
    if(kernelLayout&&maketitle&&profile.titlepageEnabled&&!firstTitlePage&&blocks[0])
      blocks[0].forceBreak=true;
    const chapterProfile=counterProfile(paragraphPreamble,engineProfile.engine);
    if(chapterProfile.chapters){
      // In a chaptered class \chapter* (hence \tableofcontents,
      // \listoffigures and \listoftables) and the matter commands start with
      // \cleardoublepage. On twoside book layout that is an odd-page break and
      // may insert an empty page; oneside clears to the next page only.
      const chapterBreak=profile.pageLayout.twoside&&chapterProfile.openRight?'odd':'clear';
      const memoir=chapterProfile.memoir;
      // memoir's \cleardoublepage only pads under twoside; \backmatter follows
      // openright and the article option uses plain \clearpage (memoir.cls:2723-2781).
      const sideBreak=profile.pageLayout.twoside?'odd':'clear';
      const matterBreak=element=>{
        const kind=element.getAttribute('data-matter-start');
        if(!memoir)return chapterBreak;
        if(kind==='back')return memoir.article?'clear':chapterProfile.openRight?sideBreak:'clear';
        return sideBreak;
      };
      const structuralRaw=node=>{
        if(!node.matches('[data-raw]'))return false;
        let source=node.dataset.rawSource??node.textContent;
        try{source=JSON.parse(source);}catch{}
        return /^\\(?:pagenumbering|pagestyle|thispagestyle|frontmatter\*?|mainmatter\*?|backmatter|tableofcontents\*?|listoffigures\*?|listoftables\*?|listofalgorithms\*?)\b/.test(String(source??'').trim());
      };
      const hasPreceding=index=>children.slice(0,index).some(node=>
        !node.matches('[data-matter-start],[data-appendix-start],.page-break,[data-page-break]')&&
        !structuralRaw(node)&&(node.textContent.trim()||node.querySelector('math-field,img,table')));
      children.forEach((element,index)=>{
        if(element.matches('[data-matter-start]')&&blocks[index+1]&&hasPreceding(index))
          blocks[index+1].forceBreak=matterBreak(element);
        // memoir's article option turns \chapter into an inline block and its
        // \tableofcontents never clears a page (memoir.cls:2989, 7065-7099).
        if(memoir?.article){
          // \book keeps its own sheet in every mode; \@setupbook and
          // \bookpageend pad to a recto only under openright twoside
          // (memoir.cls:2793-2800, 2864-2877).
          if(element.dataset.headingCommand==='book'){
            if(hasPreceding(index))blocks[index].forceBreak=chapterBreak;
            if(blocks[index+1])blocks[index+1].forceBreak=chapterBreak;
          }
          return;
        }
        if(element.matches('[data-latex-environment="appendices"]')&&blocks[index]&&
            (element.matches('[data-appendix-page-mode="chapter"]')||
              element.querySelector('h1[data-heading-command="chapter"]'))){
          // In a chaptered class every appendix chapter starts with
          // \cleardoublepage, including a chapter nested in the appendices
          // environment. The part-like start page also takes a fresh page.
          if(hasPreceding(index))blocks[index].forceBreak=chapterBreak;
          return;
        }
        // memoir's \tableofcontents prints its chapter-style title inline, so
        // only stock/ctex/koma TOC atoms clear their first page.
        if(!memoir&&element.matches('.toc-block')&&blocks[index]&&hasPreceding(index))
          blocks[index].forceBreak=chapterBreak;
        // The standard thebibliography environment starts with \chapter* (hence
        // \cleardoublepage) in report/book classes, unlike article's \section*.
        if(element.matches('[data-latex-environment="thebibliography"]')){
          if(hasPreceding(index))blocks[index].forceBreak=chapterBreak;
          return;
        }
        if(element.dataset.headingCommand==='book'){
          // \book starts its own sheet and \bookpageend ends it; both pad to
          // an odd page only under openright twoside (memoir.cls:2793-2877).
          if(hasPreceding(index))blocks[index].forceBreak=chapterBreak;
          if(blocks[index+1])blocks[index+1].forceBreak=chapterBreak;
          return;
        }
        if(element.dataset.headingCommand!=='chapter')return;
        if(hasPreceding(index))blocks[index].forceBreak=chapterBreak;
      });
    }
    // The normal ctexart club penalty is finite. An otherwise full page
    // can end with the first line of a long paragraph (headings still keep
    // their following paragraph). Honour an explicit prohibitive penalty.
    // TeX can place the final line's depth outside the text block. Keep
    // that font extent inside each sheet, with no space between sheets.
    const textStyle=getComputedStyle(editable);
    const font=textStyle.fontSize+' '+textStyle.fontFamily;
    if(compactFont!==font){
      lineDepth=Math.ceil(textGlyphDepth(textStyle)+lineSkip);
      page.style.setProperty('--compact-line-depth',lineDepth+'px');
      compactFont=font;
    }
    const trimTop=Math.max(0,marginTop-lineDepth),trimBottom=Math.max(0,marginBottom-lineDepth);
    const trimPitch=trimTop+trimBottom+pageGap;
    const multicolPitch=pageHeight+pageGap;
    if(multicolBlocks.size){
      const multicolStates=new Map();
      for(const [element,state] of multicolBlocks){
        const index=state.index,block=blocks[index];
        if(!block)continue;
        state.naturalHeight=block.height;
        state.lastTop=block.top;
        state.measured=measureMulticolumnContent(editor,element,pageRect,zoom);
        multicolStates.set(index,state);
      }
      const multicolHeightRules=new Map();
      let multicolConverged=false;
      for(let pass=0;pass<4&&!multicolConverged;pass++){
        let changed=false;
        for(const [index,state] of multicolStates){
          const block=blocks[index],measured=state.measured,cfg=state.config??multicolConfig;
          const naturalPage=Math.max(0,Math.floor((block.top-marginTop+.01)/multicolPitch));
          const pageOrigin=naturalPage*multicolPitch+marginTop;
          const used=Math.max(0,block.top-pageOrigin);
          let forced=Boolean(block.forceBreak);
          const overridePx=state.override!=null
            ?multicolumnLengthPx(state.override,{emPx:cfg.emPx,exPx:cfg.exPx}):null;
          const minimumFirst=Math.max(0,overridePx??cfg.px.premulticols);
          const available=Math.max(0,naturalPage*multicolPitch+pageHeight-marginBottom-block.top);
          if(!forced&&used>1&&available<minimumFirst)forced=true;
          let targetPage=naturalPage;
          if(forced){
            targetPage=naturalPage+1;
            if(block.forceBreak==='odd'&&targetPage%2!==0)targetPage++;
          }
          const targetTop=forced?targetPage*multicolPitch+marginTop:block.top;
          const addSep=measured.prefaceHeight>0||(!forced&&used>1)?cfg.px.multicolsep:0;
          const firstInkOffset=Number(measured.lines[0]?.inkOffset)||0;
          const columnTopRel=measured.prefaceHeight+addSep-
            (measured.hasPreface?firstInkOffset:0);
          const firstColumnTop=targetTop+columnTopRel;
          const firstPageCapacity=Math.max(0,targetPage*multicolPitch+pageHeight-marginBottom-firstColumnTop);
          const offsetFromBody=firstColumnTop-(targetPage*multicolPitch+marginTop);
          const plan=planMulticolumn({lines:measured.lines,columns:state.count,blockTop:targetTop,
            firstColumnTop,firstPageCapacity,pageCapacity:bodyHeight,
            firstPageStride:multicolPitch-offsetFromBody,pageStride:multicolPitch,
            columnWidth:state.columnWidth,columnSep:cfg.px.columnsep,
            balance:!state.starred});
          const pageBodyBottom=targetPage*multicolPitch+pageHeight-marginBottom;
          const trailingSep=Math.min(cfg.px.multicolsep,
            Math.max(0,pageBodyBottom-(targetTop+plan.height)));
          const height=plan.height+trailingSep;
          if(Math.abs((block.height??0)-height)>.01)changed=true;
          block.height=height;
          block.canMove=false;
          block.lines=null;block.list=null;block.table=null;block.toc=null;block.tabbing=null;
          if(forced)block.forceBreak=block.forceBreak||true;
          const ruleWidth=cfg.px.columnseprule;
          const ruleColor=/^(?:#|var\(|[A-Za-z]+$)/.test(String(cfg.columnseprulecolor??''))
            ?cfg.columnseprulecolor:'currentColor';
          let ruleCss='';
          if(ruleWidth>0&&plan.rules.length){
            const layers=[],sizes=[],positions=[];
            for(const rule of plan.rules){
              const x=rule.x+(cfg.px.columnsep-ruleWidth)/2;
              layers.push('linear-gradient('+ruleColor+','+ruleColor+')');
              sizes.push(ruleWidth+'px '+rule.height+'px');
              positions.push(x+'px '+rule.top+'px');
            }
            ruleCss=';background-image:'+layers.join(',')+';background-size:'+sizes.join(',')+
              ';background-position:'+positions.join(',');
          }
          state.plan=plan;state.targetTop=targetTop;
          // The narrow, unpaginated paragraph boxes can extend many pages
          // below the last column. Only the composed section owns scroll
          // height. Leave room for glyph overhang and horizontal objects.
          const nextRule=multicolSelector(index)+'{height:'+height+
            'px;overflow-y:clip;overflow-clip-margin:1em'+ruleCss+'}';
          if(multicolHeightRules.get(index)!==nextRule){multicolHeightRules.set(index,nextRule);changed=true;}
        }
        setPaginationRules(baseRules.concat([...multicolHeightRules.values()]).join('\n'));
        const tops=children.map(element=>unscaledRect(element,pageRect,zoom).top);
        for(let index=0;index<blocks.length;index++){
          const block=blocks[index];
          if(!block)continue;
          const delta=tops[index]-block.top;
          if(Math.abs(delta)<=.005)continue;
          block.top=tops[index];
          if(block.lines)for(const line of block.lines)line.top+=delta;
          if(block.toc)for(const item of block.toc)item.top+=delta;
          const state=multicolStates.get(index);
          if(state)for(const line of state.measured.lines)line.top+=delta;
          changed=true;
        }
        if(!changed)multicolConverged=true;
      }
      for(const [index,state] of multicolStates){
        const block=blocks[index],plan=state.plan,measured=state.measured;
        const shifts=[];
        for(const placement of plan.placements){
          const line=measured.lines[placement.index];
          if(!line)continue;
          const y=placement.y-(line.top-block.top);
          const x=placement.x;
          if(Math.abs(x)<.01&&Math.abs(y)<.01)continue;
          const compact=y-placement.page*trimPitch;
          // Move a single-line paragraph's hit box together with its ink.
          // It remains a text line for numbering and page planning.
          const wholeParagraph=children[index].children[placement.childIndex]?.tagName==='P' &&
            measured.lines[placement.index-1]?.childIndex!==placement.childIndex &&
            measured.lines[placement.index+1]?.childIndex!==placement.childIndex;
          if(placement.blockLevel||wholeParagraph){
            baseRules.push(multicolSelector(index)+' > :nth-child('+(placement.childIndex+1)+
              '){position:relative;left:'+x+'px;top:'+displayLength(y,compact)+'}');
          }else if(Number.isInteger(line.position)){
            const from=line.position;
            const end=editor.state.doc.resolve(from).end();
            const to=Math.min(end,measured.lines[placement.index+1]?.position??end);
            if(to>from)shifts.push({position:from,to,shift:{x,y,compact}});
          }
        }
        block.multicolumn={plan,shifts,targetTop:state.targetTop,naturalTop:block.top,state,measured,
          config:state.config??multicolConfig};
      }
      for(const rule of multicolHeightRules.values())baseRules.push(rule);
      setPaginationRules(baseRules.join('\n'));

    }
    const allowClub=profile.className==='ctexart' && !/\\clubpenalty\s*=?\s*10000\b/.test(paragraphPreamble);
    // Footnote insertions: collect the \footnote nodes per paragraph line so
    // the page plan can reserve their area at the bottom of that page. The
    // marks themselves are assigned after the page of each reference is known.
    const footnotePackages = footnotePackageConfiguration(paragraphPreamble);
    const footnoteConfig = footnotePackages.footmisc;
    const footnoteSizes = namedFontSizes(paragraphPreamble);
    const footnoteFontPx = (footnoteSizes.footnotesize ?? 9) * 96 / 72.27;
    const footnoteLineHeight = (footnoteSizes.baselines?.footnotesize ?? 11) * 96 / 72.27;
    let footnoteBaselinePx=footnoteLineHeight;
    const stockColumnNotes=doubleColumn&&profile.rawClassName==='article'&&
      !footnoteConfig.loaded&&!footnotePackages.dblfnote.loaded&&
      !/\\(?:footnoterule|@makefntext)(?![A-Za-z@])/.test(paragraphPreamble);
    const opticalFootnotes=stockColumnNotes?getComputedStyle(page).getPropertyValue('--tex-table-footnotesize-family').trim():'';
    const footnoteFamily = opticalFootnotes || getComputedStyle(editable).fontFamily || 'serif';
    const footnoteCanvas = document.createElement('canvas').getContext('2d');
    // Match TeX's fractional advances when measuring and painting small notes.
    if (stockColumnNotes && footnoteCanvas) footnoteCanvas.textRendering = 'geometricPrecision';

    const measureFootnote = (text, style) => {
      if (!footnoteCanvas) return String(text ?? '').length * (style?.fontSize ?? footnoteFontPx) * .5;
      footnoteCanvas.font = (style?.fontSize ?? footnoteFontPx) + 'px ' + footnoteFamily;
      return footnoteCanvas.measureText(String(text ?? '')).width;
    };
    const footnoteTextWidth = Math.max(1, editable.getBoundingClientRect().width / zoom);
    const footnoteAreaOptions = {
      textWidth: footnoteTextWidth, fontSize: footnoteFontPx, baseline: footnoteBaselinePx,
      markWidth: footnoteFontPx * .6, measure: measureFootnote,
      hang: footnoteConfig.hang, flushmargin: footnoteConfig.flushmargin,
      footnotemargin: footnoteConfig.footnotemargin, para: footnoteConfig.para,
      columns: footnotePackages.dblfnote.loaded && !footnotePackages.dblfnote.trySingle ? 2 : 1,
      ...(stockColumnNotes&&{firstLineIndent:1.8*footnoteFontPx}),
      columnsep: footnoteFontPx,
    };
    const footnoteEntries = [];
    children.forEach((element, blockIndex) => {
      if (!element.querySelector?.('.footnote-node')) return;
      let from, to;
      try {
        from = editor.view.posAtDOM(element, 0);
        to = editor.view.posAtDOM(element, element.childNodes.length);
      } catch { return; }
      if (!Number.isInteger(from) || !Number.isInteger(to) || to < from) return;
      const local = [];
      editor.state.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name !== 'footnote') return;
        local.push({ pos, text: node.attrs.text ?? '', explicit: node.attrs.number ?? null,
          ...documentNumbers(editor.state.doc).footnotes.get(pos) });
      });
      const lines = blocks[blockIndex]?.lines;
      for (const [index, note] of local.entries()) {
        let lineIndex = 0;
        if (lines?.length) {
          lineIndex = lines.length - 1;
          for (let line = 0; line < lines.length; line++) {
            if (lines[line].position > note.pos) { lineIndex = Math.max(0, line - 1); break; }
          }
        }
        footnoteEntries.push({
          ...note, blockIndex, lineIndex,
          gapBefore: !(index > 0 && local[index - 1].pos + 1 === note.pos),
        });
      }
    });
    const footnoteGroups = new Map();
    const footnoteMath=layoutFootnoteMath(footnoteEntries,page,footnoteFontPx,footnoteBaselinePx,zoom);
    if(footnoteMath){
      footnoteBaselinePx=Math.max(footnoteBaselinePx,footnoteMath.height);
      footnoteAreaOptions.baseline=footnoteBaselinePx;
      footnoteAreaOptions.measure=text=>footnoteMath.measure(text,measureFootnote);
    }
    if (footnoteEntries.length) {
      const heightNotes = assignFootnoteMarks(
        footnoteEntries.map(entry => ({...entry, page: 0})), footnoteConfig);
      for (const note of heightNotes) {
        const key = note.blockIndex + ':' + note.lineIndex;
        if (!footnoteGroups.has(key)) footnoteGroups.set(key, []);
        footnoteGroups.get(key).push(note);
      }
    }
    const footnoteAreas = new Map();
    const footnoteMaxArea = Math.max(footnoteBaselinePx, bodyHeight - footnoteBaselinePx);
    for (const [key, notes] of footnoteGroups) {
      const layout = footnoteAreaLayout(notes, footnoteAreaOptions);
      const chunks = layout.height > footnoteMaxArea
        ? splitFootnoteArea(layout, footnoteMaxArea).map(lines => lines.length * footnoteBaselinePx)
        : [layout.height];
      footnoteAreas.set(key, {chunks, layout, notes});
    }
    const planColumnNotes=stockColumnNotes&&footnoteEntries.length>0&&
      footnoteEntries.every(entry=>children[entry.blockIndex]?.matches('p'))&&
      [...footnoteAreas.values()].every(area=>area.chunks.length===1);
    const footnoteFields = (blockIndex, lineIndex) => {
      const area = footnoteAreas.get(blockIndex + ':' + lineIndex);
      return area ? {footnoteSplit: area.chunks} : null;
    };
    const finiteWidowPenalty=kernelLayout&&profile.rawClassName==='article'&&!doubleColumn&&
      !footnoteEntries.length&&
      !/\\(?:widowpenalties|interlinepenalties|parskip|topskip)\b|\\widowpenalty\s*=?\s*[+]?\d{5,}\b/.test(paragraphPreamble+'\n'+layoutBody);
    const virtual = [];
    const blockItems = blocks.map((block, blockIndex) => {
      const items = [];
      if (block.lines) {
        const keepFirstPair=!movableWrap&&(!allowClub||block.lines.length<=3||blocks[blockIndex-1]?.keepWithNext);
        const previous=children[blockIndex-1],beforeWrap=children[blockIndex-2];
        // After a heading TeX protects the first pair of lines. A finite
        // widow penalty still permits a break before the last line.
        const allowWidow=movableWrap||finiteWidowPenalty&&children[blockIndex].matches('p')&&
          (previous?.matches('h1,h2,h3')||!maketitle&&
            previous?.matches('.document-image[data-wrap-kind="wrapfigure"][data-wrap-movable="false"]:has(> .document-fixed-rule)')&&
            (!beforeWrap||beforeWrap.matches('.page-break,[data-page-break]')));
        block.lines.forEach((line, lineIndex) => {
          const lastLine=lineIndex===block.lines.length-1;
          const penalties=block.list?.penalties;
          const itemPenalty=Number(penalties?.item ?? -51);
          const beginPenalty=Number(penalties?.begin ?? -51);
          const endPenalty=Number(penalties?.end ?? -51);
          items.push(virtual.length);
          virtual.push({
            top: line.top,
            height: line.height,
            blockIndex,
            lineIndex,
            position: line.position,
            pageStartAdjustment:block.fullwidth&&lineIndex>0?block.fullwidth.splitTop:block.pageStartAdjustment,
            ...(elasticTables&&{shrinkBefore:lineIndex===0?block.shrinkBefore:0,hang:block.hang}),
            minimumRemaining:lineIndex===0?block.fullwidth?.minimum:0,
            reserveBottom:block.fullwidth&&lineIndex>0&&lineIndex<block.lines.length-1?block.fullwidth.splitBottom:0,
            forceBreak: lineIndex === 0 && block.forceBreak,
            nativePageStart:lineIndex>0 && !doubleColumn && !movableWrap
              ? paragraphLayout.nativePageStart(line.position) : undefined,
            keepWithNext: block.tabbing?line.keepWithNext:block.list
              ? Boolean(line.keepWithNext) || (!lastLine && line.itemEnd && itemPenalty>=10000) ||
                (lastLine && endPenalty>=10000)
              : (lineIndex === 0 && keepFirstPair) || (!allowWidow&&lineIndex === block.lines.length - 2),
            keepWithPrevious: block.list
              ? Boolean(line.keepWithPrevious) || (line.itemStart && lineIndex > 0 && itemPenalty>=10000) ||
                (lineIndex === 0 && beginPenalty>=10000)
              : !block.tabbing&&lineIndex === 1 && keepFirstPair,
            ...footnoteFields(blockIndex, lineIndex),
          });
        });
      } else if (block.toc) {
        block.toc.forEach((item, itemIndex) => {
          items.push(virtual.length);
          virtual.push({
            top: item.top,
            height: item.height,
            blockIndex,
            lineIndex: itemIndex,
            forceBreak: itemIndex === 0 && block.forceBreak,
            pageStartAdjustment: itemIndex === 0 ? block.pageStartAdjustment : undefined,
            keepWithNext: itemIndex === 0,
          });
        });
      } else {
        items.push(virtual.length);
        virtual.push({ ...block, blockIndex, ...footnoteFields(blockIndex, 0) });
      }
      return items;
    });
    if(kernelLayout&&!doubleColumn&&profile.rawClassName==='article'&&!footnoteEntries.length){
      for(const [index,element] of children.entries()){
        if(element===movableWrap?.figure||!element.matches('.document-image[data-wrap-kind="wrapfigure"]')||
           !children[index+1]?.matches('p'))continue;
        const movable=element.dataset.wrapMovable==='true';
        const preceding=children[index-1];
        const explicitHead=preceding?.matches('.page-break,[data-page-break]');
        if(explicitHead?movable:!preceding?.matches('p'))continue;
        const rule=element.querySelector(':scope > .document-fixed-rule');
        const image=rule?null:element.querySelector(':scope > .document-image-frame img');
        if(!rule&&(!image?.naturalWidth||explicitHead||element.dataset.captionPosition==='above'))continue;
        const graphicHeight=(rule??image).getBoundingClientRect().height/zoom;
        if(!(graphicHeight>topSkip))continue;
        const item=virtual[blockItems[index][0]],previous=virtual[blockItems[index-1].at(-1)];
        const next=children[index+1],anchor=virtual[blockItems[index+1][0]];
        const baseline=parseFloat(getComputedStyle(next).lineHeight);
        const style=getComputedStyle(element),em=parseFloat(style.fontSize);
        const sep=texDimension(style.getPropertyValue('--image-intextsep').trim(),em);
        if(!(baseline>0)||!Number.isFinite(sep))continue;
        const correction=rule?em+(explicitHead?0:sep)-(parseFloat(style.marginBlockStart)||0):texDimension('1.4ex',em);
        const required=graphicHeight-correction+1.5*baseline+2*sep;
        const nearPageEnd=(movable?1:2.5)*baseline;
        // A tall image alone can reach the break threshold even before its caption.
        if(image&&required<nearPageEnd)continue;
        // wrapfig uses a smaller "nearly full" threshold for movable figures.
        // Apply its page-head baseline only if the wrap forces a break.
        const anchorBaseline=anchor.top+lineBoxAscent(next);
        const pageStartAdjustment=item.top-anchorBaseline+topSkip;
        item.wrapBreak={
          at:explicitHead?null:previous.top+lineBoxAscent(preceding)-item.top+Math.min(required,nearPageEnd),
          offset:anchorBaseline-item.top-correction,
        };
        if(movable){
          item.wrapBreak.pageStartAdjustment=pageStartAdjustment;
        }else{
          // The fixed box hangs beside the text and contributes no page depth.
          item.height=0;
          item.pageStartAdjustment=pageStartAdjustment;
        }
      }
    }
    // Give a terminal page break a layout target without adding editable content.
    if (children.at(-1)?.matches('.page-break, [data-page-break]')) {
      virtual.push({ top: blocks.at(-1).top, height: 0, forceBreak: true });
    }
    let wrapFlushIndex;
    if(movableWrap){
      const item=virtual[blockItems[movableIndex][0]];
      item.height=0;
      item.top=virtual[blockItems[movableIndex+1][0]].top;
      item.canMove=false;
      if(movableWrap.anchor&&movableWrap.breakPage)
        virtual[blockItems[children.indexOf(movableWrap.anchor)][0]].forceBreak=true;
      if(wrapPlacement&&!movableWrap.anchor){
        const last=virtual.at(-1);
        wrapFlushIndex=virtual.length;
        // WFclear contributes a full-width box after the last paragraph.
        const lastParagraph=children.at(-1);
        const baseline=parseFloat(getComputedStyle(lastParagraph).lineHeight);
        virtual.push({top:last.top+blocks.at(-1).ascent+baseline+movableWrap.flushSkip,
          height:movableWrap.flushDepth,forceBreak:movableWrap.breakPage,pageStartAdjustment:topSkip});
      }
    }
    publishWrapLineWidths(children, blockItems, virtual, editable, zoom, engineProfile.engine,movableWrap);

    const sizedFrom = extras => {
      let added = 0;
      return virtual.map(item => {
        const extra = extras.get(item.blockIndex)?.extra ?? 0;
        const top = item.top + added;
        added += extra;
        return { ...item, top, height: item.height + extra };
      });
    };
    const computeTablePlans = (sized, plan) => {
      const next = new Map();
      if (!continuedTables && !sectionMetrics.size) return next;
      for (let index = 0; index < blocks.length; index++) {
        const block = blocks[index];
        if (!block.table || (!continuedTables && !block.table.sections)) continue;
        const rows = planTableRows(block.table.rows, {
          ...geometry,
          top: sized[blockItems[index][0]].top + plan.translations[blockItems[index][0]] + block.table.tableTop,
          headerHeight: block.table.headerHeight,
          sections:block.table.sections,
          xtab:block.table.xtab,
          pageInset:block.table.longtable?Math.max(0,topSkip-(block.table.ruleRows?
            (block.table.sections?.firsthead??block.table.sections?.head)?.height??.7*block.table.rows[0].height:
            .7*block.table.rows[0].height)):0,
          allowOversizePage:block.table.longtable,
          separateLastFooter:engineProfile.engine==='xelatex'&&block.table.longtable,
          repeatHeader: !block.table.longtable,
          lastRowDepth: block.table.longtable && (!block.table.dashColumns ||
            block.table.sections?.foot && !block.table.sections.foot.endsWithRule) ? block.table.rows[0].height*.3 : 0,
        });
        next.set(index, rows);
      }
      return next;
    };
    const planKey = plans => JSON.stringify([...plans].sort((a, b) => a[0] - b[0]).map(([index, entry]) => [
      index,
      entry.extra,
      entry.breaks.map(item => [item.row, item.padding, item.headerTop ?? null]),
      entry.copies?.map(copy => [copy.section, copy.top]) ?? [],
    ]));
    const countPlanning = count=>{if(work)work.planned.push(count);};
    const paginate = items => {
      countPlanning(items.length);
      return planPagination(items, geometry);
    };
    const dirtyIndex=local?childPositions.indexOf(local.position):-1;
    let partition=local?replanSegment(incremental.partition,virtual,geometry,dirtyIndex,countPlanning):null;
    if(local&&!partition){
      incremental=null;
      fallbackReason='unsafe-segment-boundary';
      return layout(background);
    }
    let plan = partition?.plan??paginate(virtual);
    let tablePlans = new Map();
    const seenPlans = new Set([planKey(tablePlans)]);
    let converged = Boolean(partition);
    // The row padding feeds back into the block heights and page translations.
    // Iterate to a fixed point and stop on a repeating state instead of
    // mixing a plan from one pass with break data from another.
    for (let pass = 0; !converged && pass < 8; pass++) {
      const sized = sizedFrom(tablePlans);
      plan = paginate(sized);
      const next = computeTablePlans(sized, plan);
      const key = planKey(next);
      const stable = key === planKey(tablePlans);
      tablePlans = next;
      if (stable) { converged = true; break; }
      if (seenPlans.has(key)) break;
      seenPlans.add(key);
    }
    if (!converged) {
      // Even when the measurable state keeps alternating, render one coherent
      // state: the translations come from a plan built with these extras, and
      // the row padding is recomputed against that same plan.
      const sized = sizedFrom(tablePlans);
      plan = paginate(sized);
      tablePlans = computeTablePlans(sized, plan);
    }
    if(movableWrap&&!wrapPlacement){
      const style=getComputedStyle(movableWrap.figure);
      const em=parseFloat(style.fontSize);
      const sep=texDimension(style.getPropertyValue('--image-intextsep').trim(),em);
      const next=children[movableIndex+1];
      const baseline=parseFloat(getComputedStyle(next).lineHeight);
      const caption=movableWrap.figure.querySelector('figcaption:not([hidden])');
      const graphicHeight=movableGraphic.getBoundingClientRect().height/zoom;
      const correction=graphicHeight>=.5*96/72.27&&graphicHeight<=topSkip
        ? graphicHeight : texDimension('1.4ex',em);
      const captionStyle=caption&&getComputedStyle(caption);
      // The caption's last baseline is followed by glyph depth, not half-leading.
      const captionDepth=caption
        ? (inkMetrics('Figure '+caption.textContent,captionStyle)?.d??0)
        : 0;
      const captionBox=caption
        ? (parseFloat(captionStyle.marginBlockStart)||0)+caption.getBoundingClientRect().height/zoom+captionDepth
        : 0;
      const depth=graphicHeight+captionBox-correction;
      const pitch=pageHeight+pageGap;
      const physicalPageOf=id=>Math.floor((virtual[id].top+plan.translations[id]+.01)/pitch);
      const required=depth+1.5*baseline+2*sep;
      const paragraphStarts=new Map();
      const countParagraph=index=>{
        if(!children[index]?.matches('p'))return;
        const physical=physicalPageOf(blockItems[index][0]);
        paragraphStarts.set(physical,(paragraphStarts.get(physical)??0)+1);
      };
      for(let index=0;index<movableIndex;index++)countParagraph(index);
      let anchor=null,breakPage=false,atHead=false,physicalPage=0;
      for(let index=movableIndex+1;index<children.length;index++){
        const previous=index===movableIndex+1?index-2:index-1;
        if(previous<0||children[previous].matches('.page-break,[data-page-break]')){
          anchor=children[index];atHead=true;physicalPage=physicalPageOf(blockItems[index][0]);break;
        }
        const id=blockItems[previous].at(-1);
        const top=virtual[id].top+plan.translations[id];
        const physical=physicalPageOf(id);
        const ascent=blocks[previous].ascent??lineBoxAscent(children[previous]);
        const remaining=physical*pitch+pageHeight-marginBottom-top-ascent;
        // Standard article has 0pt plus 1pt paragraph glue.
        const stretch=Math.max(0,(paragraphStarts.get(physical)??0)-1)*96/72.27;
        breakPage=remaining<required&&remaining<Math.max(baseline/2,stretch)+baseline/2;
        if(remaining>=required||breakPage){
          anchor=children[index];atHead=breakPage;physicalPage=physical+Number(breakPage);break;
        }
        countParagraph(index);
      }
      let flushSkip=12*96/72.27;
      const flushDepth=Math.max(0,depth-topSkip/2);
      if(!anchor){
        const last=virtual.length-1;
        const paragraph=children.at(-1);
        const pageEnd=physicalPageOf(last)*pitch+pageHeight-marginBottom;
        const bottom=virtual[last].top+plan.translations[last]+blocks.at(-1).ascent+
          parseFloat(getComputedStyle(paragraph).lineHeight)+flushSkip+flushDepth;
        // The stock \bigskip glue can shrink before the page builder ejects
        // the wrap box. Up to \maxdepth of its depth may hang below the body.
        const excess=Math.max(0,bottom-pageEnd);
        breakPage=excess>4*96/72.27;
        if(!breakPage)flushSkip-=excess;
      }
      return yield* layoutSteps(background,{anchor,breakPage,atHead,physicalPage,sep,correction,depth,flushSkip,flushDepth});
    }

    const landscapeTranslations=blocks.map((_,index)=>plan.translations?.[blockItems[index]?.[0]]??0);
    pageProperties=planPageProperties(blocks,landscapeTranslations,geometry);
    for(const properties of pageProperties.values()) {
      properties.textWidth=profile.pageLayout?profile.pageLayout.textHeight*96/72.27:null;
      properties.textHeight=profile.pageLayout?profile.pageLayout.textWidth*96/72.27:null;
      properties.paperWidth=profile.pageLayout?profile.pageLayout.paperWidth*96/72.27:null;
      properties.paperHeight=profile.pageLayout?profile.pageLayout.paperHeight*96/72.27:null;
    }

    let floats=null;
    floatPageSet=new Set();floatPageStyles={};
    const ctexArticle=profile.rawClassName==='ctexart'&&!doubleColumn&&!footnoteEntries.length&&
      Boolean(editable.querySelector('[data-float-environment]'))&&!virtual.some(item=>item.nativePageStart!=null);
    const inlineArticleTitle=maketitle&&!separateTitlePage&&!doubleColumn&&(profile.rawClassName==='article'||ctexArticle);
    const sectionHeading=(element,block)=>/^H[1-3]$/.test(element.tagName)&&
      block.pageStartAdjustment!==undefined;
    const sectionColumnNotes=planColumnNotes&&!profile.titleStyles&&children.every((element,index)=>
      element.matches('p,.page-break,[data-page-break]')||sectionHeading(element,blocks[index]));
    const projectColumnNotes=sectionColumnNotes&&!editable.querySelector('[data-layout-command]')&&
      children.every(({parentElement:parent})=>parent?.parentElement===editable&&parent.hasAttribute('data-project-region'));
    if(kernelLayout&&!movableWrap&&profile.classSizeAuthoritative&&
        (!maketitle||inlineArticleTitle)&&(projectColumnNotes||children.every(el=>el.parentElement===editable))){
      const items=[],captions=[],wrappedFigures=new Map();
      const floatParameters=kernelFloatParameters(paragraphPreamble,profile.classSize);
      const origin=(pageRect.top-sheets.firstElementChild.getBoundingClientRect().top)/zoom;
      let forceBreak=null;
      let covered=0;
      const figureStyle=element=>floatPageStyleFromSource(element.dataset.figureSource??'');
      const tableStyle=table=>{
        try{
          const saved=JSON.parse(table.dataset.tableFloatSource??'null');
          return floatPageStyleFromSource((saved?.open??'')+'\n'+(saved?.body??''));
        }catch{return null;}
      };
      const rawSource=element=>{
        let source=element.dataset.rawSource??element.textContent;
        try{source=JSON.parse(source);}catch{}
        return String(source??'').trim();
      };
      const isFloatBarrier=element=>Boolean(floatParameters.placeins)&&
        element.matches('[data-raw]')&&/\\FloatBarrier\b/.test(rawSource(element));
      const isSectionBarrier=element=>Boolean(floatParameters.placeinsSection)&&
        element.dataset.headingCommand==='section';
      const dpfloatSource=source=>{
        if(!floatParameters.dpfloat)return {};
        if(/\\begin\{leftfullpage\}/.test(source))return {leftFullPage:true,fullPage:true};
        if(/\\begin\{fullpage\}/.test(source))return {fullPage:true};
        return {};
      };
      const tableSource=table=>{
        try{
          const saved=JSON.parse(table.dataset.tableFloatSource??'null');
          return (saved?.open??'')+'\n'+(saved?.body??'');
        }catch{return table.dataset.tableFloatSource??'';}
      };
      // dpfloat wraps the float contents in fullpage/leftfullpage, which the
      // ordinary figure/table importer keeps Raw. The raw block still carries
      // the float opening, so the output routine can treat it as a page-wide
      // float without inventing an editable image node.
      const rawFigureFloat=(element,parameters)=>{
        if(!parameters.dpfloat||!element.matches('[data-raw]'))return null;
        const source=rawSource(element);
        const opening=/^\s*\\begin\{(figure\*?|table\*?)\}\s*(?:\[([^\]]*)\])?/.exec(source);
        if(!opening)return null;
        const dp=dpfloatSource(source);
        if(!dp.fullPage)return null;
        return {kind:opening[1].startsWith('figure')?'figure':'table',placement:opening[2]??null,
          span:opening[1].endsWith('*'),...dp,floatPageStyle:floatPageStyleFromSource(source)};
      };
      const algorithmFloat=element=>{
        if(!element.matches?.('blockquote[data-latex-environment="algorithm"],blockquote[data-latex-environment="algorithm*"]'))
          return null;
        const placement=element.dataset.placement??null;
        const defaultPlacement=element.dataset.defaultPlacement??null;
        const fixed=element.dataset.fixed==='true'||/H/.test(placement??'')||/H/.test(defaultPlacement??'');
        if(fixed)return null;
        let source='';
        try{source=JSON.parse(element.dataset.environmentSource??'null')?.source??'';}catch{}
        return {kind:'algorithm',placement:placement||defaultPlacement||'htbp',
          span:element.dataset.floatStarred==='true'||String(element.dataset.latexEnvironment??'').endsWith('*'),
          floatPageStyle:floatPageStyleFromSource(source)};
      };
      if(doubleColumn){
        for(let index=0;index<children.length;index++){
          const element=children[index],block=blocks[index];
          if(isFloatBarrier(element)){
            items.push({index:blockItems[index][0],height:0,forceBreak:'barrier'});
            covered=index+1;continue;
          }
          if(isSectionBarrier(element))items.push({index:blockItems[index][0],height:0,forceBreak:'barrier'});
          const rawFloat=rawFigureFloat(element,floatParameters);
          if(rawFloat){
            items.push({index:blockItems[index][0],height:block.height,...rawFloat});
            covered=index+1;continue;
          }
          if(element.matches('.page-break,[data-page-break]')){
            items.push({index:blockItems[index][0],height:0});
            forceBreak=blocks[index+1]?.forceBreak??true;
            covered=index+1;continue;
          }
          if(sectionColumnNotes&&sectionHeading(element,block)){
            const style=getComputedStyle(element);
            const before=parseFloat(style.marginTop)||0,after=parseFloat(style.marginBottom)||0;
            items.push({index:blockItems[index][0],height:block.height+after,text:true,forceBreak,before,
              startInset:block.pageStartAdjustment-origin,keepWithNext:block.keepWithNext});
            forceBreak=null;
            covered=index+1;
            continue;
          }
          if(element.matches('p')){
            const indices=blockItems[index],head=indices[0];
            let firstAscent=0,baseline=0;
            const style=getComputedStyle(element),key=[style.fontFamily,style.fontSize,style.lineHeight].join(' ');
            if(!textAscents.has(key))textAscents.set(key,lineBoxAscent(element));
            firstAscent=textAscents.get(key);
            baseline=parseFloat(style.lineHeight);
            for(const [lineIndex,line] of indices.entries()){
              const naturalBaseline=block.top+firstAscent+lineIndex*baseline;
              const noteHeight=planColumnNotes?virtual[line].footnoteSplit?.[0]:0;
              items.push({index:line,height:virtual[line].height,text:true,forceBreak:line===head&&forceBreak,
                ...(noteHeight>0&&{footnoteHeight:noteHeight}),
                startInset:topSkip-origin-(naturalBaseline-virtual[line].top)});
            }
            forceBreak=null;
            covered=index+1;
            continue;
          }
          if(element.matches('.document-image[data-float-environment]:not([data-wrap="true"]),[data-package-preview="figure"]')){
            items.push({index:blockItems[index][0],height:block.height,kind:'figure',placement:element.dataset.placement,
              span:/^(?:sideways|SC)?figure\*$/.test(element.dataset.floatEnvironment??''),floatPageStyle:figureStyle(element),
              ...dpfloatSource(element.dataset.figureSource??'')});
            covered=index+1;
            continue;
          }
          const next=children[index+1],caption=element.matches('.table-caption-widget');
          const table=(caption?next:element)?.querySelector(':scope > table[data-float-environment]');
          if(table&&!table.hasAttribute('data-longtable')){
            const metrics=caption&&table.dataset.placement!=='H'?(reuse?block.floatCaption:
              captionedTableBox(element,next,table,zoom)):null;
            block.floatCaption=metrics;
            const measuredHeight=caption?blocks[index+1].top-block.top+blocks[index+1].height:block.height;
            const height=caption&&element.dataset.captionPosition==='above'?metrics?.height??measuredHeight:measuredHeight;
            items.push({index:blockItems[index][0],height,kind:'table',placement:table.dataset.placement,
              span:/^(?:sideways|SC)?table\*$/.test(table.dataset.floatEnvironment??''),floatPageStyle:tableStyle(table),
              ...dpfloatSource(tableSource(table))});
            if(caption)captions.push({index:index++,metrics});
            covered=index+1;
            continue;
          }
          const algorithm=algorithmFloat(element);
          if(algorithm){
            items.push({index:blockItems[index][0],height:block.height,forceBreak,...algorithm});
            forceBreak=null;covered=index+1;continue;
          }
          if(block.toc){
            const tocItems=blockItems[index]??[];
            for(const [lineIndex,line] of tocItems.entries()){
              const entry=virtual[line];
              const nextLine=tocItems[lineIndex+1];
              const nextTop=nextLine!==undefined?virtual[nextLine].top:block.top+block.height;
              items.push({index:line,height:Math.max(entry.height,nextTop-entry.top),text:true,startInset:0,
                keepWithNext:entry.keepWithNext,keepWithPrevious:entry.keepWithPrevious,
                minimumRemaining:entry.minimumRemaining??0});
            }
            forceBreak=null;covered=index+1;continue;
          }
          if(!block.table){
            items.push({index:blockItems[index][0],height:block.height,forceBreak});
            forceBreak=null;covered=index+1;continue;
          }
          break;
        }
      }else{
        for(let index=0;index<children.length;index++){
          const element=children[index],block=blocks[index]??{};
          const indices=blockItems[index]??[];
          const firstIndex=indices[0]??0;
          if(block.forceBreak)items.push({index:-1,height:0,forceBreak:block.forceBreak});
          if(isFloatBarrier(element)){
            items.push({index:firstIndex,height:0,forceBreak:'barrier'});
            covered=index+1;continue;
          }
          if(isSectionBarrier(element))items.push({index:firstIndex,height:0,forceBreak:'barrier'});
          const rawFloat=rawFigureFloat(element,floatParameters);
          if(rawFloat){
            items.push({index:firstIndex,height:block.height,...rawFloat});
            covered=index+1;continue;
          }
          if(element.matches('.page-break,[data-page-break]')){
            items.push({index:firstIndex,height:0,text:true});
            covered=index+1;continue;
          }
          if(element.matches('.document-image[data-wrap="true"],[data-package-preview="wrap"]')&&children[index+1]?.matches('p')){
            const anchor=blockItems[index+1][0];
            const offset=virtual[firstIndex].top-virtual[anchor].top;
            const bottom=offset+block.height+Math.max(0,parseFloat(getComputedStyle(element).marginBlockEnd)||0);
            if(bottom<=bodyHeight){
              // The wrap box shares the first paragraph line's vertical space.
              // Charging its height again sends the shortened lines below it.
              wrappedFigures.set(anchor,{index:firstIndex,offset,bottom});
              covered=index+1;continue;
            }
          }
          if(element.matches('.document-image[data-float-environment]:not([data-wrap="true"]),[data-package-preview="figure"]')){
            const captionOnly=Boolean(element.querySelector(':scope > .document-image-frame[hidden]'));
            const caption=captionOnly?element.querySelector(':scope > figcaption'):null;
            const inkHeight=parseFloat(caption?.style.getPropertyValue('--caption-ink-height'));
            let height=block.height;
            if(inkHeight>0&&element.dataset.placement!=='H'){
              const style=getComputedStyle(caption);
              height=inkHeight+(parseFloat(style.marginTop)||0)+(parseFloat(style.marginBottom)||0);
            }
            items.push({index:firstIndex,height,kind:'figure',placement:element.dataset.placement,captionOnly,
              span:/^(?:sideways|SC)?figure\*$/.test(element.dataset.floatEnvironment??''),floatPageStyle:figureStyle(element),
              ...dpfloatSource(element.dataset.figureSource??'')});
            covered=index+1;continue;
          }
          const next=children[index+1],caption=element.matches('.table-caption-widget');
          const table=(caption?next:element)?.querySelector(':scope > table[data-float-environment]');
          if(table&&!table.hasAttribute('data-longtable')){
            const metrics=caption&&table.dataset.placement!=='H'?(reuse?block.floatCaption:
              captionedTableBox(element,next,table,zoom)):null;
            block.floatCaption=metrics;
            const measuredHeight=caption?blocks[index+1].top-block.top+blocks[index+1].height:block.height;
            const height=caption&&element.dataset.captionPosition==='above'?metrics?.height??measuredHeight:measuredHeight;
            items.push({index:firstIndex,height,kind:'table',placement:table.dataset.placement,
              span:/^(?:sideways|SC)?table\*$/.test(table.dataset.floatEnvironment??''),floatPageStyle:tableStyle(table),
              ...dpfloatSource(tableSource(table))});
            if(caption){captions.push({index,metrics});index++;}
            covered=index+1;continue;
          }
          const algorithm=algorithmFloat(element);
          if(algorithm){
            items.push({index:firstIndex,height:block.height,...algorithm});
            covered=index+1;continue;
          }
          if(indices.length>1){
            const paragraphStyle=element.matches('p')?getComputedStyle(element):null;
            let paragraphAscent=0;
            if(paragraphStyle){
              const key=[paragraphStyle.fontFamily,paragraphStyle.fontSize,paragraphStyle.lineHeight].join(' ');
              if(!textAscents.has(key))textAscents.set(key,lineBoxAscent(element));
              paragraphAscent=textAscents.get(key);
            }
            for(const [lineIndex,line] of indices.entries()){
              const entry=virtual[line];
              let height=entry.height;
              if(block.toc){
                const nextLine=indices[lineIndex+1];
                const nextTop=nextLine!==undefined?virtual[nextLine].top:block.top+block.height;
                height=Math.max(height,nextTop-entry.top);
              }
              items.push({index:line,height,text:true,
                startInset:paragraphStyle&&lineIndex===0
                  ?topSkip-origin-(block.top+paragraphAscent-entry.top):0,
                keepWithNext:entry.keepWithNext,keepWithPrevious:entry.keepWithPrevious,
                minimumRemaining:Math.max(entry.minimumRemaining??0,wrappedFigures.get(line)?.bottom??0)});
            }
          }else{
            const paragraphStyle=element.matches('p')?getComputedStyle(element):null;
            let startInset=0;
            if(paragraphStyle){
              const key=[paragraphStyle.fontFamily,paragraphStyle.fontSize,paragraphStyle.lineHeight].join(' ');
              if(!textAscents.has(key))textAscents.set(key,lineBoxAscent(element));
              startInset=topSkip-origin-(block.top+textAscents.get(key)-virtual[firstIndex].top);
            }
            items.push({index:firstIndex,height:block.height??virtual[firstIndex]?.height??0,text:true,startInset,
              keepWithNext:block.keepWithNext,keepWithPrevious:block.keepWithPrevious,
              minimumRemaining:Math.max(block.minimumRemaining??0,wrappedFigures.get(firstIndex)?.bottom??0)});
          }
          covered=index+1;
        }
      }
      // Preserve the section/display break plan for general floats.
      // A caption-only float already exposes its complete box to the planner.
      const hasClearBreak=blocks.some(block=>block.forceBreak==='clear'||block.forceBreak==='odd');
      const structuralWithoutClear=!isChapteredClass(profile.baseClassName)&&!hasClearBreak&&
        children.some(element=>element.matches('h1,h2,h3,h4,.math-display'));
      const deferred=items.filter(item=>item.kind&&item.placement!=='H');
      const hasAlgorithmFloat=deferred.some(item=>item.kind==='algorithm');
      const captionFloats=deferred.length>0&&deferred.every(item=>item.captionOnly);
      const ctexFloats=ctexArticle&&deferred.length>0;
      const titleWithFloats=Boolean(inlineArticleTitle&&(captionFloats||ctexFloats)&&
        nativeTitleSource(paragraphPreamble+layoutBody+'\n\\end{document}\n',{allowBody:!ctexArticle}));
      // [H] boxes already carry their TeX skips in the normal flow. Only
      // deferred floats need to replace the single-column placement plan.
      if(covered===children.length&&(!maketitle||titleWithFloats)&&
          (!structuralWithoutClear||hasAlgorithmFloat||captionFloats||ctexFloats||sectionColumnNotes)&&(doubleColumn||deferred.length)){
        if(ctexFloats){
          // Preserve the measured section/display skips. The float routine
          // supplies its own separators around images and captioned tables.
          for(let i=1;i<items.length;i++){
            const previous=items[i-1],current=items[i];
            if(previous.kind||current.kind||previous.index<0||current.index<0)continue;
            current.flowGap=Math.max(0,virtual[current.index].top-virtual[previous.index].top-previous.height);
          }
        }
        if(titleWithFloats){
          // Article's title occupies the first text column and suppresses its top floats.
          const textTop=(editable.getBoundingClientRect().top-sheets.firstElementChild.getBoundingClientRect().top)/zoom;
          items.unshift({index:-1,height:Math.max(0,textTop-marginTop),text:true});
        }
        const pageRegisters=profile.geometry;
        const documentFootnoteSkip=pageRegisters&&!pageRegisters.diagnostics.length?pageRegisters.footnoteSep:null;
        floats=planFloatColumn(items,{...geometry,columns:doubleColumn?2:1},{
          ...floatParameters,suppressTopOnFirstPage:titleWithFloats,
          ...(planColumnNotes&&documentFootnoteSkip!=null&&{footnoteSep:documentFootnoteSkip/65536*96/72.27}),
        });
        if(floats){
          for(const [anchor,wrap] of wrappedFigures){
            floats.positions[wrap.index]=floats.positions[anchor]+wrap.offset;
            floats.columnAt[wrap.index]=floats.columnAt[anchor];
          }
          floatPageSet=new Set(floats.floatPages??[]);
          floatPageStyles=floats.pageStyles??{};
          for(const {index,metrics} of captions){
            const target=blockItems[index][0],caption=children[index],style=getComputedStyle(caption);
            const tableTarget=blockItems[index+1][0];
            if(caption.dataset.captionPosition==='below'){
              // A below caption follows the table box after abovecaptionskip;
              // the float box itself starts at the table top rule.
              const top=floats.positions[target],lineHeight=parseFloat(style.lineHeight)||0;
              floats.positions[tableTarget]=top;
              floats.columnAt[tableTarget]=floats.columnAt[target];
              floats.positions[target]=top+blocks[index+1].height+(parseFloat(style.marginBottom)||0)+
                .7*lineHeight-lineBoxAscent(caption);
              continue;
            }
            floats.positions[tableTarget]=floats.positions[target]+(metrics?.table??blocks[index+1].top-blocks[index].top);
            floats.columnAt[tableTarget]=floats.columnAt[target];
            if(metrics)floats.positions[target]+=metrics.caption;
            else if(!caption.matches('[data-placement="H"]')){
              // TeX's above-caption skip precedes the caption inside the float box.
              const ink=inkMetrics(caption.textContent,style);
              if(ink)floats.positions[target]+=(parseFloat(style.marginBottom)||0)+ink.a-lineBoxAscent(caption);
            }
          }
          plan={...plan,pageCount:floats.pageCount};
          page.dataset.floatConvergence=floats.nonConvergent?'nonconvergent':'stable';
        }else{
          floatPageSet=new Set();floatPageStyles={};
          delete page.dataset.floatConvergence;
        }
      }else{
        floatPageSet=new Set();floatPageStyles={};
        delete page.dataset.floatConvergence;
      }
    }

    const pitch = pageHeight + pageGap;
    const sheetIndex = top => Math.min(plan.pageCount-1,Math.max(0,Math.floor((top+.01)/pitch)));
    const facingShift=profile.pageLayout.twoside
      ? (profile.geometry&&!profile.geometry.diagnostics.length
        ? (profile.geometry.evenLeft-profile.geometry.left)/65536
        : profile.pageLayout.rightMargin-profile.pageLayout.leftMargin)*96/72.27:0;
    const columnX=(column,physical)=>column*columnStride+(physical%2?facingShift:0);
    const compactOffset = top => trimTop + sheetIndex(top)*trimPitch;
    const pageBreaks = [];
    const tocPaddings = [];
    const rules = [...baseRules];
    const shifts=[];
    // shortcut: publish at complete block boundaries in independent single-column flow, extend when other blocks expose their continuation state.
    const progressive=background&&pendingPages&&cacheable&&!floats&&!maketitle&&!printMedia.matches&&
      !isChapteredClass(profile.baseClassName)&&
      children.length===editable.children.length&&children.every(element=>
        element.matches('p,h1,h2,h3,.math-display,.page-break,[data-page-break]'));
    function sizeSheets(){
      const stackHeight=plan.pageCount*pitch-pageGap;
      const editorTop=unscaledRect(editable,page.getBoundingClientRect(),zoom).top;
      const editorHeight=Math.max(0,(plan.pageCount-1)*pitch+pageHeight-marginBottom-editorTop);
      page.style.setProperty('--page-stack-height',displayLength(stackHeight,stackHeight-(plan.pageCount-1)*trimPitch-trimTop-trimBottom));
      page.style.setProperty('--editor-min-height',displayLength(editorHeight,Math.max(0,editorHeight-(plan.pageCount-1)*trimPitch)));
      page.dataset.pageCount=String(plan.pageCount);
    }
    if(doubleColumn&&floats)page.dataset.columnShipout='';
    translations = Array(blocks.length).fill(0);
    const blockPage = Array(blocks.length).fill(0);
    let naturalGap = 0;
    let compactReduction = 0;
    let tableExtra = 0;
    let published=false;
    for (let blockIndex = 0; blockIndex < blocks.length; blockIndex++) {
      const items = blockItems[blockIndex];
      if(movableWrap&&blockIndex===movableIndex){
        const anchor=movableWrap.anchor;
        const id=anchor?blockItems[children.indexOf(anchor)][0]:wrapFlushIndex;
        const top=virtual[id].top+plan.translations[id];
        const physical=sheetIndex(top);
        const target=anchor
          ? (movableWrap.atHead?physical*pitch+marginTop+topSkip:top+blocks[virtual[id].blockIndex].ascent+movableWrap.sep)
          : top;
        const graphicOffset=(movableGraphic.getBoundingClientRect().top-movableWrap.figure.getBoundingClientRect().top)/zoom;
        const distance=target-movableWrap.correction-blocks[blockIndex].top-graphicOffset;
        const selector='.document-page .ProseMirror > '+blockSelectors[blockIndex];
        const x=physical%2?facingShift:0;
        rules.push(selector+'{translate:'+x+'px '+displayLength(distance,distance-physical*trimPitch)+'}'+
          (anchor?'':selector+'{left:0;right:auto;margin-inline:0}'));
        const caption=movableWrap.figure.querySelector(':scope > figcaption:not([hidden])');
        if(caption?.dataset.captionStyle==='single'){
          // A one-line caption enters the vtop with one full baseline of
          // interline glue after the graphic. CSS places it at its line ascent.
          const offset=parseFloat(getComputedStyle(caption).lineHeight)-lineBoxAscent(caption);
          rules.push(selector+' > figcaption{position:relative;inset-block-start:'+offset+'px}');
        }
        translations[blockIndex]=distance;
        blockPage[blockIndex]=physical;
        continue;
      }
      if(blocks[blockIndex]?.multicolumn?.shifts?.length)
        pageBreaks.push(...blocks[blockIndex].multicolumn.shifts);
      if(progressive&&blockIndex>0){
        const first=items[0],prior=blockItems[blockIndex-1].at(-1);
        const nextPage=sheetIndex(virtual[first].top+plan.translations[first]);
        const priorTop=virtual[prior].top+plan.translations[prior];
        if(nextPage>sheetIndex(priorTop)&&priorTop+virtual[prior].height<=nextPage*pitch&&
            nextPage-1>(published?pendingPages.through:pendingPages.from)){
          pendingPages.through=nextPage-1;
          pendingPages.position=editor.view.posAtDOM(editable,blockIndex);
          incremental=null;
          delete page.dataset.paginationMeasuring;
          setLineBreaks(pageBreaks.slice());
          setPaginationRules(rules.join('\n')+
            `\n.document-page .ProseMirror > :nth-child(n+${blockIndex+1}){visibility:hidden}`);
          if(!published){
            const headings=children.flatMap((element,index)=>{
              if(!element.matches('h1,h2,h3,[data-environment-outline]'))return [];
              const item=blockItems[index][0];
              return [sheetHeading(element,sheetIndex(virtual[item].top+plan.translations[item]))];
            });
            sizeSheets();
            renderSheets(plan.pageCount,geometry,headings);
            restoreScroll();
          }
          else renderSheetWindow();
          published=true;
          yield;
        }
      }
      if(doubleColumn&&floats){
        const first=items[0],target=floats.positions[first];
        const offset=target-virtual[first].top,physical=sheetIndex(target);
        const x=columnX(floats.columnAt[first]??0,physical);
        translations[blockIndex]=offset;
        const parityElement=children[blockIndex].matches?.('[data-sidecap]')||
          children[blockIndex].querySelector?.('table[data-sidecap]');
        if(parityElement){
          const mainStart=page.dataset.mainStart?Number(page.dataset.mainStart):null;
          const pageOffset=Number(page.dataset.pageOffset||0);
          const pageReset=page.dataset.pageReset;
          const display=displayPageNumber(physical,{mainStart,frontmatter:page.dataset.frontmatter==='true',frontStart:Number(page.dataset.frontStart||0),pageOffset,pageReset});
          rules.push('.document-page .ProseMirror > '+blockSelectors[blockIndex]+
            '{--sidecap-page-parity:'+(display.value%2?'odd':'even')+'}');
        }
        rules.push('.document-page .ProseMirror > '+blockSelectors[blockIndex]+'{translate:'+x+'px '+
          displayLength(offset,offset-physical*trimPitch)+'}');
        for(const [line,id] of items.entries()){
          if(line===0)continue;
          const p=floats.positions[id],y=p-virtual[id].top-offset;
          const nextPhysical=sheetIndex(p),left=columnX(floats.columnAt[id]??0,nextPhysical)-x;
          const physicalDelta=nextPhysical-physical;
          if(Math.abs(left)<.01&&Math.abs(y)<.01&&!physicalDelta)continue;
          const from=virtual[id].position;
          const to=virtual[items[line+1]]?.position??editor.state.doc.resolve(from).end();
          if(to>from)pageBreaks.push({position:from,to,shift:{x:left,y,compact:y-physicalDelta*trimPitch}});
        }
        continue;
      }
      const floatOffset=floats?floats.positions[items[0]]-virtual[items[0]].top:null;
      let previous = floatOffset??plan.translations[items[0]];
      let previousPage = sheetIndex(virtual[items[0]].top + tableExtra + previous);
      const firstPage=previousPage;
      const distance = previous - naturalGap;
      // ProseMirror inserts the caption widget before its table. In normal
      // flow this keepWithNext pair already reserves both boxes and the gap.
      // Swap their positions within that space only; floats place them above.
      const block=blocks[blockIndex],prior=blocks[blockIndex-1],next=blocks[blockIndex+1];
      const captionShift=floats?0:block.belowCaption?next.top+next.height-block.top-block.height:
        prior?.belowCaption?prior.top-block.top:0;
      const fullDistance = (floats||elasticTables?distance:Math.max(0,distance))+captionShift;
      const compactDistance = fullDistance + compactReduction - previousPage*trimPitch;
      const fullwidth=children[blockIndex].dataset.latexEnvironment==='fullwidth';
      if(kernelLayout&&children[blockIndex].dataset.latexEnvironment==='adjustwidth*'){
        const mainStart=page.dataset.mainStart?Number(page.dataset.mainStart):null;
        const pageOffset=Number(page.dataset.pageOffset||0);
        const pageReset=page.dataset.pageReset;
        const display=displayPageNumber(firstPage,{mainStart,frontmatter:page.dataset.frontmatter==='true',frontStart:Number(page.dataset.frontStart||0),pageOffset,pageReset});
        if(display.value%2===0)rules.push('.document-page .ProseMirror > '+blockSelectors[blockIndex]+
          '{--adjustwidth-left:var(--adjustwidth-odd-right);--adjustwidth-right:var(--adjustwidth-odd-left)}');
      }
      const x=fullwidth&&firstPage%2?facingShift:0;
      if(previousPage%2===1&&fullwidth&&
          getComputedStyle(children[blockIndex]).getPropertyValue('--fullwidth-twoside').trim()==='1'){
        rules.push('.document-page .ProseMirror > '+blockSelectors[blockIndex]+'{--fullwidth-shift:var(--fullwidth-right)}');
      }
      translations[blockIndex] = distance+captionShift;
      blockPage[blockIndex] = firstPage;
      const parityElement=children[blockIndex].matches?.('[data-sidecap]')||
        children[blockIndex].querySelector?.('table[data-sidecap]');
      if(parityElement){
        const mainStart=page.dataset.mainStart?Number(page.dataset.mainStart):null;
        const pageOffset=Number(page.dataset.pageOffset||0);
        const pageReset=page.dataset.pageReset;
        const display=displayPageNumber(firstPage,{mainStart,frontmatter:page.dataset.frontmatter==='true',frontStart:Number(page.dataset.frontStart||0),pageOffset,pageReset});
        rules.push('.document-page .ProseMirror > '+blockSelectors[blockIndex]+
          '{--sidecap-page-parity:'+(display.value%2?'odd':'even')+'}');
      }
      if (x || Math.abs(fullDistance) > .01 || Math.abs(compactDistance) > .01) {
        const length=displayLength(fullDistance,compactDistance);
        if(engineProfile.engine==='lualatex'&&!x){
          const previous=shifts.at(-1);
          if(previous?.length===length&&children[previous.end].nextElementSibling===children[blockIndex])previous.end=blockIndex;
          else shifts.push({start:blockIndex,end:blockIndex,length});
        }else rules.push(`.document-page .ProseMirror > ${blockSelectors[blockIndex]}{translate:${x}px ${length}}`);
      }
      const textEnvironment=children[blockIndex].dataset.latexEnvironment;
      if(textEnvironment==='textblock'||textEnvironment==='textblock*'){
        // Absolute textpos boxes are positioned from the paper origin, not the
        // body margin. The block stays a zero-height flow marker (overlay does
        // not push the following text), and this rule moves it onto its page.
        const element=children[blockIndex];
        const parameters=JSON.parse(element.dataset.environmentParameters??'[]');
        const geometryPaper=profile.geometry&&!profile.geometry.diagnostics?.length;
        const paperWidth=geometryPaper?profile.geometry.paperWidth/65536:profile.pageLayout?.paperWidth??0;
        const paperHeight=geometryPaper?profile.geometry.paperHeight/65536:profile.pageLayout?.paperHeight??0;
        const metrics=textblockMetrics(parameters,overlayProfile.textpos,paperWidth,paperHeight);
        if(metrics){
          const rect=element.getBoundingClientRect();
          const naturalLeft=(rect.left-pageRect.left)/zoom;
          const naturalTop=(rect.top-pageRect.top)/zoom;
          let contentBottom=rect.top;
          for(const child of element.children){
            const childRect=child.getBoundingClientRect();
            if(childRect.height>0)contentBottom=Math.max(contentBottom,childRect.bottom);
          }
          const boxHeight=(contentBottom-rect.top)/zoom;
          const widthPx=metrics.widthPt*96/72.27;
          const paperX=metrics.xPt*96/72.27-metrics.referenceH*widthPx;
          const paperY=metrics.yPt*96/72.27-metrics.referenceV*boxHeight;
          const xDelta=paperX-naturalLeft;
          const fullDelta=firstPage*pitch+paperY-naturalTop;
          const compactDelta=fullDelta-firstPage*trimPitch-trimTop;
          rules.push('.document-page .ProseMirror > '+blockSelectors[blockIndex]+
            '{translate:'+displayLength(xDelta,xDelta)+' '+displayLength(fullDelta,compactDelta)+'}');
        }
      }
      for (const [lineIndex,itemIndex] of items.slice(1).entries()) {
        const desired = floats?floats.positions[itemIndex]-virtual[itemIndex].top:plan.translations[itemIndex];
        const nextPage = sheetIndex(virtual[itemIndex].top + tableExtra + desired);
        const shift=fullwidth?(blocks[blockIndex].fullwidth?.shift??0)+facingShift:0;
        if(shift&&(nextPage-firstPage)%2!==0){
          const position=virtual[itemIndex].position,$from=editor.state.doc.resolve(position);
          const to=Math.min($from.end(),virtual[items[lineIndex+2]]?.position??$from.end());
          if(to>position)pageBreaks.push({position,to,shift:{x:shift*(nextPage%2?1:-1),y:0,compact:0}});
        }
        const gap = desired - previous;
        if (gap > .01) {
          const literalKind=blocks[blockIndex].literal?.kind;
          const allttChild=literalKind==='alltt'
            ?blocks[blockIndex].lines[virtual[itemIndex].lineIndex]?.allttChildIndex
            :null;
          if(Number.isInteger(allttChild)){
            const compactHeight=Math.max(0,gap-(nextPage-previousPage)*trimPitch);
            rules.push('.document-page:is([data-engine="xelatex"],[data-engine="lualatex"]) .ProseMirror > '+blockSelectors[blockIndex]+
              ' > :nth-child('+(allttChild+1)+'){margin-block-start:'+
              displayLength(gap,compactHeight)+'}');
            compactReduction+=gap-compactHeight;
          } else if (blocks[blockIndex].toc) {
            // TOC entries are real DOM. Pad the planned gap so the break lands
            // on the same entry without inserting a line-break span.
            const gapIndex = blocks[blockIndex].toc[virtual[itemIndex].lineIndex].gapIndex;
            if (gapIndex >= 0) tocPaddings.push({ blockIndex, gapIndex, gap });
          } else if(blocks[blockIndex].tabbing){
            const row=blocks[blockIndex].lines[virtual[itemIndex].lineIndex].rowIndex;
            const compactHeight=Math.max(0,gap-(nextPage-previousPage)*trimPitch);
            rules.push('.document-page .ProseMirror > '+blockSelectors[blockIndex]+' > [data-tabbing-row]:nth-child('+
              (row+1)+'){margin-block-start:'+displayLength(gap,compactHeight)+'}');
            compactReduction+=gap-compactHeight;
          } else {
            const compactHeight = Math.max(0,gap - (nextPage-previousPage)*trimPitch);
            pageBreaks.push({position:virtual[itemIndex].position,height:gap,compactHeight});
            compactReduction += gap - compactHeight;
          }
          naturalGap += gap;
        }
        previous = desired;
        previousPage = nextPage;
      }
      const tablePlan = tablePlans.get(blockIndex);
      if (!tablePlan) continue;
      tableExtra += tablePlan.extra;
      const table = blocks[blockIndex].table;
      const selector = '.document-page .ProseMirror > ' + blockSelectors[blockIndex];
      const finalFoot = table.sections?.lastfoot ?? table.sections?.foot;
      const padding=tablePlan.endReserve??finalFoot?.height;
      if(padding){
        const compact=tablePlan.lastFootOnNewPage?Math.max(0,padding-trimPitch):padding;
        compactReduction+=padding-compact;
        rules.push(selector+'{padding-bottom:'+displayLength(padding,compact)+'}');
      }
      for (const entry of tablePlan.breaks) {
        const compact = entry.headerTop ? Math.max(0,entry.padding-trimPitch) : entry.padding;
        compactReduction += entry.padding - compact;
        const row=`${selector} > table > tbody > tr:nth-child(${table.rows[entry.row].sourceIndex + 1})`;
        const length=displayLength(entry.padding,compact);
        rules.push(table.ruleRows?row+'{--tex-table-page-padding:'+length+'}':
          row+' > :is(td,th){padding-top:'+length+'}');
      }
      if(table.longtable&&tablePlan.breaks.length){
        const source=children[blockIndex].querySelector(':scope > table[data-longtable]');
        for(const cell of source?.querySelectorAll('[data-tex-multirow][rowspan]')??[]){
          if(cell.closest('table')!==source||JSON.parse(cell.dataset.texMultirow).count>=0)continue;
          const row=cell.parentElement;
          const entries=tablePlan.breaks.filter(({row:index})=>{
            const source=table.rows[index].sourceIndex;
            return source>row.rowIndex&&source<row.rowIndex+cell.rowSpan;
          });
          if(!entries.length)continue;
          const full=entries.reduce((sum,entry)=>sum+entry.padding,0);
          const compact=entries.reduce((sum,entry)=>sum+(entry.headerTop?Math.max(0,entry.padding-trimPitch):entry.padding),0);
          rules.push(`${selector} > table > tbody > tr:nth-child(${row.sectionRowIndex+1}) > :nth-child(${cell.cellIndex+1}){--tex-multirow-page-shift:${displayLength(full,compact)}}`);
        }
      }
    }
    // textblock inside another environment (the corpus titlepage is the common
    // case) still uses the paper origin. The containing top-level block owns the
    // physical page; its own translate is removed from the child delta so the
    // two translations do not add twice.
    // textblock inside another environment (the corpus titlepage is the common
    // case) still uses the paper origin. The containing top-level block owns the
    // physical page; its own translate is removed from the child delta so the
    // two translations do not add twice. A selector rule survives ProseMirror's
    // DOM re-render, unlike an inline style on a node-owned element.
    const nestedSelector=element=>{
      const parts=[];
      for(let node=element;node&&node!==editable;node=node.parentElement){
        const parent=node.parentElement;
        if(!parent)break;
        parts.unshift(':nth-child('+(Array.prototype.indexOf.call(parent.children,node)+1)+')');
      }
      return '.document-page .ProseMirror > '+parts.join(' > ');
    };
    const nestedTextblocks=[...editable.querySelectorAll(
      '[data-latex-environment="textblock"],[data-latex-environment="textblock*"]')]
      .filter(element=>element.parentElement!==editable);
    if(nestedTextblocks.length){
      const geometryPaper=profile.geometry&&!profile.geometry.diagnostics?.length;
      const paperWidth=geometryPaper?profile.geometry.paperWidth/65536:profile.pageLayout?.paperWidth??0;
      const paperHeight=geometryPaper?profile.geometry.paperHeight/65536:profile.pageLayout?.paperHeight??0;
      for(const element of nestedTextblocks){
        let owner=element;
        while(owner.parentElement&&owner.parentElement!==editable)owner=owner.parentElement;
        const ownerIndex=children.indexOf(owner);
        if(ownerIndex<0)continue;
        const parameters=JSON.parse(element.dataset.environmentParameters??'[]');
        const metrics=textblockMetrics(parameters,overlayProfile.textpos,paperWidth,paperHeight);
        if(!metrics)continue;
        const rect=element.getBoundingClientRect();
        const naturalLeft=(rect.left-pageRect.left)/zoom;
        const naturalTop=(rect.top-pageRect.top)/zoom;
        let contentBottom=rect.top;
        for(const child of element.children){
          const childRect=child.getBoundingClientRect();
          if(childRect.height>0)contentBottom=Math.max(contentBottom,childRect.bottom);
        }
        const boxHeight=(contentBottom-rect.top)/zoom;
        const widthPx=metrics.widthPt*96/72.27;
        const paperX=metrics.xPt*96/72.27-metrics.referenceH*widthPx;
        const paperY=metrics.yPt*96/72.27-metrics.referenceV*boxHeight;
        const pageIndex=blockPage[ownerIndex]??0;
        const ancestorTranslation=translations[ownerIndex]??0;
        const xDelta=paperX-naturalLeft;
        const fullDelta=pageIndex*pitch+paperY-naturalTop-ancestorTranslation;
        const compactDelta=fullDelta-pageIndex*trimPitch-trimTop;
        rules.push(nestedSelector(element)+'{translate:'+
          displayLength(xDelta,xDelta)+' '+displayLength(fullDelta,compactDelta)+'}');
      }
    }
    setLineBreaks(pageBreaks);
    // Most siblings on a sheet move by exactly the same distance. One rule
    // per run avoids matching thousands of nth-child selectors on every edit.
    for(const {start,end,length} of shifts){
      let selector=blockSelectors[start];
      if(start!==end){
        const lastSelector=blockSelectors[end];
        const boundary=selector.lastIndexOf(':nth-child(');
        const firstNumber=selector.slice(boundary+11,-1);
        const lastNumber=lastSelector.slice(lastSelector.lastIndexOf(':nth-child(')+11,-1);
        selector=selector.slice(0,boundary)+`:nth-child(n+${firstNumber}):where(:nth-child(-n+${lastNumber}))`;
      }
      rules.push(`.document-page .ProseMirror > ${selector}{translate:0 ${length}}`);
    }
    for (const padding of tocPaddings) {
      rules.push(`.document-page .ProseMirror > ${blockSelectors[padding.blockIndex]} > :nth-child(${padding.gapIndex + 1}){height:${padding.gap.toFixed(3)}px}`);
    }
    setPaginationRules(rules.join('\n'));

    let mainStartPage = null;
    let backStartPage = null;
    let hasFrontmatterMarker = false;
    children.forEach((element, index) => {
      const matter = element.matches?.('[data-matter-start]') ? element.getAttribute('data-matter-start') : null;
      if (!matter || !blocks[index]) return;
      const pageIndex = Math.min(plan.pageCount - 1, Math.max(0, Math.round((blocks[index].top + (translations[index] || 0) - marginTop) / pitch)));
      // A starred \frontmatter*/\mainmatter* keeps the running page numbering
      // (memoir.cls:2723-2764); only the unstarred forms restart it.
      const starred = element.getAttribute('data-matter-starred') === 'true';
      if (matter === 'front' && !starred) hasFrontmatterMarker = true;
      if (matter === 'main' && !starred) mainStartPage = pageIndex;
      if (matter === 'back') backStartPage = pageIndex;
    });
    chapterPages = new Set();
    bookPages = new Set();
    // Only chaptered classes open chapters; in article an h1 is a section and
    // must keep the document page style.
    const chaptered = isChapteredClass(profile.baseClassName);
    // unscaledRect is relative to the paper origin. A heading just above the
    // body margin still belongs to that sheet, including subpixel rounding.
    const chapterPage = element => Math.min(plan.pageCount - 1, Math.max(0,
      Math.floor(unscaledRect(element, pageRect, zoom).top / pitch)));
    // memoir's article option turns \chapter into an inline block without
    // \clearforchapter or \thispagestyle{chapter} (memoir.cls:2989-2995).
    const inlineChapters = Boolean(profile.memoir?.article);
    editable.querySelectorAll('h1').forEach((element) => {
      if (chaptered && !inlineChapters) chapterPages.add(chapterPage(element));
    });
    // memoir \book prints on its own empty-style page (memoir.cls:2799-2856).
    editable.querySelectorAll('h1[data-heading-command="book"]').forEach(element =>
      bookPages.add(chapterPage(element)));
    blankPages = new Set();
    if (profile.baseClassName === 'amsbook' && plan.pageCount > 1) {
      for (let sheet = 0; sheet < plan.pageCount; sheet++) blankPages.add(sheet);
      // \cleardoublepage skips a verso sheet with no typeset material at all.
      children.forEach((element, index) => {
        if (!blocks[index] || element.matches('.page-break,[data-page-break]')) return;
        for (const item of blockItems[index]) {
          const page = Math.floor((virtual[item].top + plan.translations[item] + .01) / pitch);
          blankPages.delete(Math.min(plan.pageCount - 1, Math.max(0, page)));
        }
      });
    }
    // \tableofcontents, \listoffigures and \listoftables run through \chapter*
    // in a chaptered class, so their first page uses plain like a chapter head.
    if (chaptered) editable.querySelectorAll('.toc-block').forEach((element) => chapterPages.add(chapterPage(element)));
    // The mainmatter marker often sits on the last front-matter page.  Arabic
    // numbering starts at the first chapter after that marker, not at the
    // marker's own page.  A starred marker restarts nothing.
    let currentMatter = null;
    let firstMainChapter = null;
    children.forEach((element) => {
      if (element.matches?.('[data-matter-start]')) {
        currentMatter = element.getAttribute('data-matter-starred') === 'true'
          ? null : element.getAttribute('data-matter-start');
        return;
      }
      if (element.tagName !== 'H1' || currentMatter !== 'main' || firstMainChapter !== null) return;
      firstMainChapter = chapterPage(element);
    });
    if (firstMainChapter !== null) mainStartPage = firstMainChapter;
    // Find the first chapter after the explicit mainmatter marker in DOM
    // order.  This is more reliable than guessing from chapter page sets when
    // a front-matter chapter and the marker share a page boundary.
    const mainMarker = editable.querySelector('[data-matter-start="main"]:not([data-matter-starred])');
    if (mainMarker) {
      const nextChapter = [...editable.querySelectorAll('h1')].find(element =>
        Boolean(mainMarker.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING));
      if (nextChapter) {
        mainStartPage = chapterPage(nextChapter);
      }
    }
    // A frontmatter marker can follow an already numbered contents page.
    // Use the following chapter/list's actual sheet, after any blank verso.
    let frontStart = 0;
    if (hasFrontmatterMarker) {
      page.dataset.frontmatter = 'true';
      const front = editable.querySelector('[data-matter-start="front"]:not([data-matter-starred])');
      let next = front?.nextElementSibling;
      while (next && getComputedStyle(next).display === 'none') next = next.nextElementSibling;
      if (front?.previousElementSibling && next?.matches('h1,.toc-block')) frontStart = chapterPage(next);
    }
    if (frontStart) page.dataset.frontStart = String(frontStart);
    else delete page.dataset.frontStart;
    if (mainStartPage === null) delete page.dataset.mainStart;
    else page.dataset.mainStart = String(mainStartPage);
    if (backStartPage === null) delete page.dataset.backStart;
    else page.dataset.backStart = String(backStartPage);
    page.dataset.hasBackmatter = String(backStartPage !== null);
    const frontmatter = page.dataset.frontmatter === 'true';
    // Keep layout metadata off the contenteditable headings: writing data
    // attributes there makes ProseMirror re-observe the control during every
    // pagination pass and can detach a paragraph mid-click.
    blankPages=new Set(Array.from({length:plan.pageCount},(_,index)=>index));
    for(const [index,item] of virtual.entries()){
      if(item.height<=0)continue;
      const page=Math.min(plan.pageCount-1,Math.max(0,Math.floor((item.top+(plan.translations[index]??0)+.01)/pitch)));
      blankPages.delete(page);
    }
    // A multi-column block has one outer flow box, but its lines can
    // occupy several sheets. Derive occupancy from actual placements so
    // forced empty pages remain empty.
    for(const block of blocks){
      const section=block?.multicolumn;
      if(!section)continue;
      for(const placement of section.plan.placements){
        if(placement.height>0)blankPages.delete(Math.floor((section.targetTop+placement.y+.01)/pitch));
      }
    }
    titlePagePages=new Set();
    if(kernelLayout){
      for(const [index,block] of blocks.entries()){
        if(!block.titlePage)continue;
        const itemIndex=blockItems[index]?.[0];
        if(itemIndex==null)continue;
        const item=virtual[itemIndex];
        titlePagePages.add(Math.min(plan.pageCount-1,Math.max(0,
          Math.floor((item.top+(plan.translations[itemIndex]??0)+.01)/pitch))));
      }
      if(maketitle&&profile.titlepageEnabled&&!firstTitlePage)titlePagePages.add(0);
    }
    // Standard classes reset at the beginning of a title page. Only
    // one-sided documents reset again when the following body page opens.
    const resets=[...titlePagePages].map(index=>index+(profile.pageLayout.twoside?0:1));
    if(resets.includes(1))page.dataset.pageOffset='1';
    else delete page.dataset.pageOffset;
    const later=resets.filter(index=>index>1);
    if(later.length)page.dataset.pageReset=later.join(',');
    else delete page.dataset.pageReset;
    sizeSheets();
    if(kernelLayout&&profile.pageLayout.twoside&&!doubleColumn&&!paragraphLayout.hasOverlappingWraps()){
      let sideChanged=false;
      for(const element of wraps){
        if(element===movableWrap?.figure||!/^(inside|outside)$/.test(element.dataset.wrapLogicalSide))continue;
        const index=children.indexOf(element);
        const display=displayPageNumber(blockPage[index],{frontmatter,frontStart,mainStart:mainStartPage,
          pageOffset:Number(page.dataset.pageOffset||0),pageReset:page.dataset.pageReset});
        const parity=display.value%2?'odd':'even';
        if((element.dataset.wrapPageParity??'odd')===parity)continue;
        element.dataset.wrapPageParity=parity;
        sideChanged=true;
      }
      // Facing sides share the same line widths. Refresh horizontal placement
      // from the finished page plan before the browser paints the new sheets.
      if(sideChanged)paragraphLayout.layout(paragraphPreamble);
    }
    editedPage=null;
    editedViewport=null;
    pendingPages=null;
    renderSheets(plan.pageCount,geometry);
    renderTableHeaders(tablePlans, blocks, children, compactOffset);
    // Paint the page footnote area from the same marks and metrics the plan
    // reserved. The layer sits at the bottom of the text block of its page.
    if(footnoteEntries.length){
      const useColumnNotes=Boolean(planColumnNotes&&floats);
      const columns=useColumnNotes?2:1;
      const itemFor=entry=>blockItems[entry.blockIndex]?.[entry.lineIndex]??blockItems[entry.blockIndex]?.[0]??0;
      const placementOf=entry=>{
        const itemIndex=itemFor(entry),item=virtual[itemIndex];
        if(useColumnNotes&&Number.isFinite(floats.positions[itemIndex])){
          return {page:sheetIndex(floats.positions[itemIndex]),column:floats.columnAt[itemIndex]??0};
        }
        if(!item)return {page:0,column:0};
        const offset=plan.translations?.[itemIndex]??translations[entry.blockIndex]??0;
        return {page:sheetIndex(item.top+offset),column:0};
      };
      const ordered=footnoteEntries.map(entry=>({...entry,...placementOf(entry)}))
        .sort((a,b)=>a.page-b.page||a.blockIndex-b.blockIndex||a.pos-b.pos);
      const marked=assignFootnoteMarks(ordered,footnoteConfig);
      // Publish the actual mark (perpage reset, symbol*, multiple separator) on
      // the inline reference node as well as in the footnote area.
      for(const note of marked){
        let dom=null;
        try{dom=editor.view.nodeDOM(note.pos);}catch{}
        if(dom&&dom.nodeType===1&&dom.classList?.contains('footnote-node'))
          dom.textContent=note.textMark;
      }
      const pageNotes=new Map();
      for(const note of marked){
        const slot=note.page*columns+note.column;
        if(!pageNotes.has(slot))pageNotes.set(slot,[]);
        pageNotes.get(slot).push(note);
      }
      const editableRect=editable.getBoundingClientRect();
      const layerLeft=(editableRect.left-pageRect.left)/zoom;
      const layerWidth=editableRect.width/zoom;
      const ruleHeight=Math.max(1,footnoteBaselinePx*.1)+footnoteBaselinePx*.3;
      const ruleAboveBaseline=.7*footnoteBaselinePx+3*96/72.27;
      let columnAscent=null;
      const paintLayer=(slot,lines)=>{
        if(!lines.length)return;
        const pageIndex=Math.floor(slot/columns),column=slot%columns;
        const areaHeight=lines.length*footnoteBaselinePx;
        const bottom=useColumnNotes?floats.pages[pageIndex]?.columns?.[column]?.footnoteBottom:null;
        const bodyBottom=bottom??pageIndex*pitch+pageHeight-marginBottom;
        const top=bodyBottom-areaHeight+(useColumnNotes?footnoteBaselinePx-ruleAboveBaseline:0);
        const left=layerLeft+(useColumnNotes?columnX(column,pageIndex):0);
        const layer=document.createElement('div');
        layer.className='page-footnotes';
        layer.setAttribute('aria-hidden','true');
        layer.style.cssText='position:absolute;left:'+left.toFixed(3)+'px;width:'+
          layerWidth.toFixed(3)+'px;top:'+displayLength(top,top-compactOffset(top))+
          ';height:'+(ruleHeight+areaHeight).toFixed(3)+
          'px;font-size:'+footnoteFontPx.toFixed(3)+'px;line-height:'+footnoteBaselinePx.toFixed(3)+
          'px;pointer-events:none;';
        if (useColumnNotes) {
          layer.style.fontFamily = footnoteFamily;
          layer.style.textRendering = 'geometricPrecision';
        }
        const rule=document.createElement('div');
        rule.style.cssText='position:absolute;left:0;top:0;border-top:0.4pt solid currentColor;width:40%';
        layer.append(rule);
        page.append(layer);
        if(useColumnNotes)columnAscent??=lineBoxAscent(layer,'A');
        const rowTop=useColumnNotes?ruleAboveBaseline-columnAscent:ruleHeight;
        for(const [index,line] of lines.entries()){
          const row=document.createElement('div');
          row.className='page-footnote';
          if(footnoteMath)row.style.lineHeight=footnoteLineHeight+'px';
          row.style.position='absolute';
          row.style.top=(rowTop+index*footnoteBaselinePx).toFixed(3)+'px';
          if(useColumnNotes){
            row.style.left=line.x.toFixed(3)+'px';
          }else if(footnoteConfig.hang){
            row.style.left='0';
            row.style.width='100%';
            row.style.paddingLeft=Math.max(0,line.x).toFixed(3)+'px';
          }else{
            row.style.left=Math.max(0,line.mark?(line.markX??line.x):line.x).toFixed(3)+'px';
          }
          if(line.mark){
            const mark=document.createElement('sup');
            mark.textContent=line.mark;
            mark.style.marginInlineEnd=(footnoteFontPx*.3).toFixed(3)+'px';
            if(useColumnNotes){
              mark.style.position='absolute';
              mark.style.right='100%';
              mark.style.marginInlineEnd='0';
            }else if(footnoteConfig.hang){
              mark.style.position='absolute';
              mark.style.left='0';
              mark.style.marginInlineEnd='0';
            }
            row.append(mark);
          }
          if(footnoteMath)footnoteMath.append(row,line.text);
          else row.append(document.createTextNode(line.text));
          layer.append(row);
        }
        headerClones.push(layer);
      };
      // Carry an insertion's remaining lines into the next output column.
      const continuation=new Map();
      for(let slot=0; slot<plan.pageCount*columns; slot++){
        const carried=continuation.get(slot)??[];
        const notes=pageNotes.get(slot)??[];
        if(!carried.length&&!notes.length)continue;
        let own=[];
        if(notes.length){
          const remaining=Math.max(footnoteBaselinePx,
            footnoteMaxArea-carried.length*footnoteBaselinePx);
          const layout=footnoteAreaLayout(notes,{...footnoteAreaOptions,maxHeight:remaining});
          own=layout.chunks[0]??[];
          for(let chunk=1;chunk<layout.chunks.length;chunk++){
            const target=slot+chunk;
            if(!continuation.has(target))continuation.set(target,[]);
            continuation.get(target).push(...layout.chunks[chunk]);
          }
        }
        paintLayer(slot,[...carried,...own]);
      }
    }
    const marginInitial = marginNotePackageConfiguration(paragraphPreamble, {emPt: classSize});
    const lineEvents = [];
    for (const element of editable.querySelectorAll('[data-layout-command]')) {
      const command = element.dataset.layoutCommand ?? '';
      const lineEvent = lineInitial.loaded ? lineNumberCommandAt(command) : null;
      const marginEvent = marginNoteCommandAt(command);
      if (lineEvent || marginEvent) lineEvents.push({element, lineEvent, marginEvent});
    }
    const lineStateForBlock = new Map();
    const marginStateForBlock = new Map();
    const resetForBlock = new Map();
    let lineState = cloneLineState(lineInitial);
    let marginState = {...marginInitial};
    let eventCursor = 0;
    for (const [blockIndex, element] of children.entries()) {
      while (eventCursor < lineEvents.length &&
          (lineEvents[eventCursor].element.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)) {
        const event = lineEvents[eventCursor];
        if (event.lineEvent) applyLineNumberEvent(lineState, event.lineEvent);
        if (event.marginEvent) applyMarginNoteEvent(marginState, event.marginEvent);
        eventCursor += 1;
      }
      const blockState = cloneLineState(lineState);
      if (blockState.pendingReset != null) {
        resetForBlock.set(blockIndex, blockState.pendingReset);
        blockState.pendingReset = null;
      }
      lineStateForBlock.set(blockIndex, blockState);
      marginStateForBlock.set(blockIndex, {...marginState});
    }
    const pageTextRect = editable.getBoundingClientRect();
    const textLeft = (pageTextRect.left - pageRect.left) / zoom;
    const textWidth = pageTextRect.width / zoom;
    const textRight = textLeft + textWidth;
    const lineRecords = [];
    for (const [itemIndex, item] of virtual.entries()) {
      if (item.blockIndex == null) continue;
      const block = blocks[item.blockIndex];
      const state = lineStateForBlock.get(item.blockIndex);
      if (!block || !state || block.toc || block.table) continue;
      const offset = plan.translations?.[itemIndex] ?? translations[item.blockIndex] ?? 0;
      const placement = block.multicolumn?.plan?.placements?.[item.lineIndex];
      const absoluteTop = placement && block.multicolumn
        ? block.top + placement.y + (translations[item.blockIndex] ?? 0)
        : item.top + offset;
      const pageIndex = Math.min(plan.pageCount - 1, Math.max(0,
        Math.floor((absoluteTop + .01) / pitch)));
      let line = null;
      let lineIndex = item.lineIndex;
      let position = item.position;
      let numberable = false;
      if (lineIndex === undefined && block.multicolumn?.plan?.placements) {
        const measured = block.multicolumn.measured?.lines ?? [];
        const multicolPlan = block.multicolumn.plan;
        for (const placement of multicolPlan.placements) {
          const measuredLine = measured[placement.index];
          const linePosition = measuredLine?.position ?? placement.position;
          if (!Number.isInteger(linePosition)) continue;
          const absoluteLineTop = block.top + placement.y + (translations[item.blockIndex] ?? 0);
          const linePage = Math.min(plan.pageCount - 1, Math.max(0,
            Math.floor((absoluteLineTop + .01) / pitch)));
          lineRecords.push({
            itemIndex, blockIndex: item.blockIndex, lineIndex: placement.index,
            position: linePosition, page: linePage,
            top: absoluteLineTop - linePage * pitch,
            height: measuredLine?.height ?? placement.height,
            line: measuredLine ?? {top: absoluteLineTop, ascent: null, height: placement.height},
            state, reset: null,
            xOffset: placement.x,
            columnWidth: multicolPlan.columnWidth,
            numberable: Boolean(state.enabled && !placement.blockLevel &&
              !measuredLine?.listDisplay && !measuredLine?.displayMath),
            ascent: Number.isFinite(measuredLine?.ascent) ? measuredLine.ascent : null,
          });
        }
        continue;
      }
      if (lineIndex !== undefined) {
        line = block.lines?.[lineIndex];
        if (!line) continue;
        numberable = Boolean(state.enabled && !line.blockLevel && !line.listDisplay && !line.displayMath);
      } else {
        const element = children[item.blockIndex];
        if (!element || !(element.tagName === 'P' || /^H[1-3]$/.test(element.tagName))) continue;
        if (!element.textContent.trim() && !element.querySelector('math-field,img')) continue;
        lineIndex = 0;
        if (!Number.isInteger(position)) {
          try { position = editor.view.posAtDOM(element, 0); } catch { position = null; }
        }
        if (!Number.isInteger(position)) continue;
        line = {top: item.top, ascent: state.enabled ? lineBoxAscent(element) : null, height: item.height};
        numberable = Boolean(state.enabled);
      }
      const linePlacement = block.multicolumn?.plan?.placements?.[lineIndex];
      lineRecords.push({
        itemIndex, blockIndex: item.blockIndex, lineIndex,
        position, page: pageIndex,
        top: absoluteTop - pageIndex * pitch,
        height: item.height, line, state, reset: null,
        xOffset: Number.isFinite(linePlacement?.x) ? linePlacement.x : 0,
        columnWidth: block.multicolumn?.plan?.columnWidth ?? null,
        numberable,
        ascent: Number.isFinite(line.ascent) ? line.ascent : null,
      });
    }
    const resetSeen = new Set();
    for (const record of lineRecords) {
      if (!record.numberable || !resetForBlock.has(record.blockIndex) || resetSeen.has(record.blockIndex)) continue;
      record.reset = resetForBlock.get(record.blockIndex);
      resetSeen.add(record.blockIndex);
    }
    assignLineNumbers(lineRecords, {stateFor: record => record.state});
    const lineLabelNumbers = new Map();
    const labelRecords = [...lineRecords].sort((a, b) => a.position - b.position);
    editor.state.doc.descendants((node, position) => {
      if (node.type.name !== 'label' || node.attrs?.command !== 'linelabel' || !node.attrs.key) return;
      let target = null;
      for (const record of labelRecords) {
        if (record.position > position) break;
        target = record;
      }
      if (target && target.number != null)
        lineLabelNumbers.set(node.attrs.key, {number: target.number, page: target.page});
    });
    publishLineLabels(lineLabelNumbers);
    const numberCanvas = document.createElement('canvas').getContext('2d');
    const fontAscent = (font, text = '0') => {
      if (!numberCanvas) return 0;
      numberCanvas.font = font;
      const metrics = numberCanvas.measureText(text);
      return metrics.fontBoundingBoxAscent ?? metrics.actualBoundingBoxAscent ?? 0;
    };
    const measureNote = text => {
      if (!numberCanvas) return String(text ?? '').length * classSize * .5;
      numberCanvas.font = (parseFloat(getComputedStyle(editable).fontSize) || classSize) +
        'px ' + (getComputedStyle(editable).fontFamily || 'serif');
      return numberCanvas.measureText(String(text ?? '')).width;
    };
    const layerWidth = pageRect.width / zoom;
    if (lineRecords.some(record => record.visible)) {
      const numberFontPx = (footnoteSizes.tiny ?? 6) * 96 / 72.27;
      const numberFont = numberFontPx.toFixed(3) + 'px "Latin Modern Sans",sans-serif';
      const numberAscent = fontAscent(numberFont);
      const numberSep = (lineInitial.numbersep ?? 10) * 96 / 72.27;
      const numberWidth = (lineInitial.numberwidth ?? 10) * 96 / 72.27;
      const lineLayers = new Map();
      const lineLayer = pageIndex => {
        if (lineLayers.has(pageIndex)) return lineLayers.get(pageIndex);
        const top = pageIndex * pitch;
        const layer = document.createElement('div');
        layer.className = 'page-line-numbers';
        layer.setAttribute('aria-hidden', 'true');
        layer.style.cssText = 'position:absolute;left:0;top:' +
          displayLength(top, top - compactOffset(top)) + ';width:' + layerWidth.toFixed(3) +
          'px;height:' + pageHeight.toFixed(3) + 'px;pointer-events:none;line-height:0;' +
          'font:' + numberFontPx.toFixed(3) + 'px "Latin Modern Sans",sans-serif;';
        page.append(layer);
        headerClones.push(layer);
        lineLayers.set(pageIndex, layer);
        return layer;
      };
      for (const record of lineRecords) {
        if (!record.visible) continue;
        const baseline = record.top + (record.ascent ?? 0);
        const span = document.createElement('span');
        span.className = 'page-line-number';
        if (record.side === 'right') {
          const rightStart = record.columnWidth != null
            ? textLeft + record.xOffset + record.columnWidth + numberSep
            : textRight + record.xOffset + numberSep;
          span.style.cssText = 'position:absolute;left:' +
            rightStart.toFixed(3) + 'px;width:' +
            numberWidth.toFixed(3) + 'px;text-align:right;top:' +
            (baseline - numberAscent).toFixed(3) + 'px;';
        } else {
          span.style.cssText = 'position:absolute;left:0;width:' +
            (textLeft + record.xOffset - numberSep).toFixed(3) + 'px;text-align:right;top:' +
            (baseline - numberAscent).toFixed(3) + 'px;';
        }
        span.textContent = String(record.number);
        lineLayer(record.page).append(span);
      }
    }
    const literalLayers = new Map();
    const literalLayer = pageIndex => {
      if (literalLayers.has(pageIndex)) return literalLayers.get(pageIndex);
      const top = pageIndex * pitch;
      const layer = document.createElement('div');
      layer.className = 'page-literal-fragments page-listing-fragments';
      layer.setAttribute('aria-hidden', 'true');
      layer.style.cssText = 'position:absolute;left:0;top:' +
        displayLength(top, top - compactOffset(top)) + ';width:' + layerWidth.toFixed(3) +
        'px;height:' + pageHeight.toFixed(3) + 'px;pointer-events:none;line-height:0;';
      page.append(layer);
      headerClones.push(layer);
      literalLayers.set(pageIndex, layer);
      return layer;
    };
    const captionFragment = (text, style) => {
      const root = document.createElement('span');
      const pieces = String(text ?? '').split(/(\$[^$]+\$)/g);
      for (const piece of pieces) {
        if (!piece) continue;
        if (piece.startsWith('$') && piece.endsWith('$') && piece.length > 2) {
          const math = piece.slice(1, -1);
          const span = document.createElement('span');
          span.className = 'tex-literal-caption-math';
          span.dataset.latex = math;
          appendLiteralMath(span,math,math);
          root.append(span);
        } else root.append(piece);
      }
      return root;
    };
    for (const [blockIndex, block] of blocks.entries()) {
      const literal = block?.literal ?? block?.listing;
      if (!literal) continue;
      const profile = literal.profile ?? {};
      const layout = profile.layout ?? {};
      const box = literal.box;
      if (!box || (literal.kind !== 'lstlisting' && literal.kind !== 'fancyvrb')) continue;
      const element = literal.element;
      const rect = element.getBoundingClientRect();
      const elementLeft = (rect.left - pageRect.left) / zoom;
      const elementWidth = rect.width / zoom;
      const records = [];
      for (const itemIndex of blockItems[blockIndex] ?? []) {
        const item = virtual[itemIndex];
        if (!item) continue;
        const line = box.lines[item.lineIndex];
        if (!line) continue;
        const offset = plan.translations?.[itemIndex] ?? translations[blockIndex] ?? 0;
        const absoluteTop = item.top + offset;
        const pageIndex = Math.min(plan.pageCount - 1, Math.max(0,
          Math.floor((absoluteTop + .01) / pitch)));
        records.push({
          line, itemIndex, page: pageIndex, top: absoluteTop - pageIndex * pitch,
          absoluteTop, lineIndex: item.lineIndex,
        });
      }
      if (!records.length) continue;
      const pages = new Map();
      for (const record of records) {
        if (!pages.has(record.page)) pages.set(record.page, []);
        pages.get(record.page).push(record);
      }
      const frame = box.frameParts ?? layout.frameParts ?? {top:false,bottom:false,left:false,right:false,shadow:false};
      const framesep = box.framesepPx ?? 0;
      const framerule = box.framerulePx ?? 0;
      const rulesep = box.rulesepPx ?? 0;
      const numbersep = box.numbersepPx ?? 0;
      const numberStyle = layout.numberStyle ?? box.numberStyle ?? {};
      const numberFamily = numberStyle.family === 'mono' ? '"Latin Modern Mono",monospace'
        : numberStyle.family === 'sans' ? '"Latin Modern Sans",sans-serif'
        : '"Latin Modern Roman",serif';
      const numberSize = ((numberStyle.sizePt ?? layout.fontSizePt ?? 10) * 96 / 72.27);
      const numberFont = [
        numberStyle.shape === 'italic' || numberStyle.shape === 'slanted' ? 'italic' : 'normal',
        numberStyle.weight === 'bold' ? '700' : '400',
        numberSize.toFixed(3) + 'px',
        numberFamily,
      ].join(' ');
      const numberAscent = fontAscent(numberFont);
      const numberColor = numberStyle.color ?? '#000000';
      const isFancy = literal.kind === 'fancyvrb';
      const contentLeft = isFancy
        ? elementLeft + (box.contentLeftPx ?? 0)
        : elementLeft;
      const contentWidth = isFancy
        ? (box.contentWidthPx ?? elementWidth)
        : elementWidth;
      const geometryLeft = isFancy && box.frameGeometry
        ? elementLeft + box.frameGeometry.leftPx
        : contentLeft;
      const geometryRight = isFancy && box.frameGeometry
        ? elementLeft + box.frameGeometry.rightPx
        : contentLeft + contentWidth;
      const geometryWidth = Math.max(0, geometryRight - geometryLeft);
      const numbers = layout.numbers ?? box.numbers ?? 'none';
      const background = layout.backgroundColor ?? box.background ?? null;
      const ruleColor = layout.frame === 'shadowbox' && background ? background : 'currentColor';
      const firstLineIndex = 0;
      const lastLineIndex = box.lines.length - 1;
      for (const [pageIndex, pageRecords] of pages) {
        const layer = literalLayer(pageIndex);
        const firstRecord = pageRecords.reduce((a, b) => a.top <= b.top ? a : b);
        const lastRecord = pageRecords.reduce((a, b) => (a.top + a.line.heightPx) >= (b.top + b.line.heightPx) ? a : b);
        const onFirstPage = pageRecords.some(record => record.line.lineIndex === firstLineIndex);
        const onLastPage = pageRecords.some(record => record.line.lineIndex === lastLineIndex);
        const firstTop = firstRecord.top;
        const lastBottom = lastRecord.top + lastRecord.line.heightPx;
        let outerLeft, outerTop, outerWidth, outerHeight;
        if (isFancy) {
          const topPad = onFirstPage
            ? (box.lines[0]?.topPx ?? 0)
            : ((frame.left || frame.right) ? framesep + framerule : 0);
          const bottomPad = onLastPage
            ? Math.max(0, box.heightPx - ((box.lines.at(-1)?.topPx ?? 0) + (box.lines.at(-1)?.heightPx ?? 0)))
            : ((frame.left || frame.right) ? framesep + framerule : 0);
          outerLeft = geometryLeft;
          outerWidth = geometryWidth;
          outerTop = firstTop - topPad;
          outerHeight = (lastBottom - firstTop) + topPad + bottomPad;
        } else {
          outerLeft = contentLeft - framesep - framerule;
          outerTop = firstTop - framesep - framerule;
          outerWidth = contentWidth + 2 * (framesep + framerule);
          outerHeight = (lastBottom - firstTop) + 2 * (framesep + framerule);
        }
        if (background) {
          const bgLeft = isFancy ? outerLeft : contentLeft - framesep;
          const bgTop = isFancy ? outerTop : firstTop - framesep;
          const bgWidth = isFancy ? outerWidth : contentWidth + 2 * framesep;
          const bgHeight = isFancy ? outerHeight : (lastBottom - firstTop) + 2 * framesep;
          const bg = document.createElement('div');
          bg.className = 'page-literal-background page-listing-background';
          bg.setAttribute('aria-hidden', 'true');
          bg.style.cssText = 'position:absolute;left:' + bgLeft.toFixed(3) +
            'px;top:' + bgTop.toFixed(3) + 'px;width:' + bgWidth.toFixed(3) +
            'px;height:' + bgHeight.toFixed(3) + 'px;background-color:' + background + ';';
          layer.append(bg);
        }
        const rule = (side, css, color = 'currentColor') => {
          const node = document.createElement('div');
          node.className = 'page-literal-frame-rule page-listing-frame-rule';
          node.dataset.side = side;
          node.setAttribute('aria-hidden', 'true');
          node.style.cssText = 'position:absolute;background:' + color + ';' + css;
          layer.append(node);
        };
        if (frame.top && onFirstPage && framerule > 0)
          rule('top', 'left:' + outerLeft.toFixed(3) + 'px;top:' + outerTop.toFixed(3) +
            'px;width:' + outerWidth.toFixed(3) + 'px;height:' + framerule.toFixed(3) + 'px;');
        if (frame.bottom && onLastPage && framerule > 0)
          rule('bottom', 'left:' + outerLeft.toFixed(3) + 'px;top:' +
            (outerTop + outerHeight - framerule).toFixed(3) + 'px;width:' +
            outerWidth.toFixed(3) + 'px;height:' + framerule.toFixed(3) + 'px;');
        if (frame.left && framerule > 0)
          rule('left', 'left:' + outerLeft.toFixed(3) + 'px;top:' + outerTop.toFixed(3) +
            'px;width:' + framerule.toFixed(3) + 'px;height:' + outerHeight.toFixed(3) + 'px;');
        if (frame.right && framerule > 0)
          rule('right', 'left:' + (outerLeft + outerWidth - framerule).toFixed(3) +
            'px;top:' + outerTop.toFixed(3) + 'px;width:' + framerule.toFixed(3) +
            'px;height:' + outerHeight.toFixed(3) + 'px;');
        if (frame.shadow) {
          const shadowOffset = rulesep + framerule;
          rule('shadow-right', 'left:' + (outerLeft + outerWidth + shadowOffset - framerule).toFixed(3) +
            'px;top:' + (outerTop + shadowOffset).toFixed(3) + 'px;width:' +
            framerule.toFixed(3) + 'px;height:' + outerHeight.toFixed(3) + 'px;', ruleColor);
          rule('shadow-bottom', 'left:' + (outerLeft + shadowOffset).toFixed(3) +
            'px;top:' + (outerTop + outerHeight + shadowOffset - framerule).toFixed(3) +
            'px;width:' + outerWidth.toFixed(3) + 'px;height:' + framerule.toFixed(3) + 'px;', ruleColor);
        }
        if (!onFirstPage) {
          const continuation = document.createElement('div');
          continuation.className = 'page-literal-continuation page-listing-continuation';
          continuation.dataset.kind = 'page';
          continuation.setAttribute('aria-hidden', 'true');
          continuation.style.cssText = 'position:absolute;left:' + outerLeft.toFixed(3) +
            'px;top:' + outerTop.toFixed(3) + 'px;width:0;height:0;';
          layer.append(continuation);
        }
        for (const record of pageRecords) {
          const line = record.line;
          if (line.continuation) {
            const continuation = document.createElement('div');
            continuation.className = 'page-literal-continuation page-listing-continuation';
            continuation.dataset.kind = 'line';
            continuation.dataset.sourceLine = String(line.sourceLine);
            continuation.setAttribute('aria-hidden', 'true');
            continuation.style.cssText = 'position:absolute;left:' + outerLeft.toFixed(3) +
              'px;top:' + record.top.toFixed(3) + 'px;width:0;height:0;';
            layer.append(continuation);
          }
          if (numbers === 'none' || line.visibleNumber == null) continue;
          const number = String(line.visibleNumber);
          const width = numberCanvas ? (() => {
            numberCanvas.font = numberFont;
            return numberCanvas.measureText(number).width;
          })() : number.length * numberSize * 0.6;
          const baseline = record.top + line.ascentPx;
          const span = document.createElement('span');
          span.className = 'page-literal-line-number page-listing-line-number';
          span.setAttribute('aria-hidden', 'true');
          span.dataset.sourceLine = String(line.sourceLine);
          span.textContent = number;
          const top = baseline - numberAscent;
          if (isFancy) {
            const numberLeft = elementLeft + (Number.isFinite(line.numberX) ? line.numberX : 0);
            span.style.cssText = 'position:absolute;left:' + numberLeft.toFixed(3) + 'px;top:' +
              top.toFixed(3) + 'px;font:' + numberFont + ';color:' + numberColor + ';white-space:pre;';
          } else if (numbers === 'right') {
            span.style.cssText = 'position:absolute;left:' +
              (contentLeft + contentWidth + numbersep).toFixed(3) + 'px;top:' + top.toFixed(3) +
              'px;font:' + numberFont + ';color:' + numberColor + ';white-space:pre;';
          } else {
            span.style.cssText = 'position:absolute;left:' +
              (contentLeft - numbersep - width).toFixed(3) + 'px;top:' + top.toFixed(3) +
              'px;font:' + numberFont + ';color:' + numberColor + ';white-space:pre;';
          }
          layer.append(span);
        }
      }
      const caption = box.caption;
      if (caption) for (const position of ['top','bottom']) {
        if (!caption.positions[position]) continue;
        const anchorLineIndex = position === 'top' ? firstLineIndex : lastLineIndex;
        const anchorRecord = records.find(record => record.line.lineIndex === anchorLineIndex) ??
          (position === 'top' ? records.reduce((a, b) => a.absoluteTop <= b.absoluteTop ? a : b)
            : records.reduce((a, b) => a.absoluteTop >= b.absoluteTop ? a : b));
        if (anchorRecord) {
          const elementAbsTop = anchorRecord.absoluteTop - (box.lines[anchorLineIndex]?.topPx ?? 0);
          const captionAbsTop = elementAbsTop + (position==='bottom' ? caption.bottomTopPx : 0);
          const layer = literalLayer(anchorRecord.page);
          const captionTop = captionAbsTop - anchorRecord.page * pitch;
          const style = caption.style ?? {};
          const family = style.family === 'mono' ? '"Latin Modern Mono",monospace'
            : style.family === 'sans' ? '"Latin Modern Sans",sans-serif'
            : '"Latin Modern Roman",serif';
          const font = [
            style.shape === 'italic' || style.shape === 'slanted' ? 'italic' : 'normal',
            style.weight === 'bold' ? '700' : '400',
            (caption.fontPx ?? 10).toFixed(3) + 'px',
            family,
          ].join(' ');
          for (const [index, line] of (caption.lines ?? []).entries()) {
            const span = document.createElement('span');
            span.className = 'page-literal-caption';
            span.setAttribute('aria-hidden', 'true');
            span.style.cssText = 'position:absolute;left:' +
              (contentLeft + Math.max(0, (caption.widthPx - line.widthPx) / 2)).toFixed(3) + 'px;top:' +
              (captionTop + index * caption.lineHeightPx).toFixed(3) + 'px;font:' + font +
              ';color:' + (style.color ?? '#000000') + ';white-space:pre;line-height:' +
              caption.lineHeightPx.toFixed(3) + 'px;';
            span.append(captionFragment(line.text, style));
            layer.append(span);
          }
        }
      }
    }
    const marginNotes = [];
    children.forEach((element, blockIndex) => {
      if (!element.querySelector?.('.marginnote-node')) return;
      let from, to;
      try {
        from = editor.view.posAtDOM(element, 0);
        to = editor.view.posAtDOM(element, element.childNodes.length);
      } catch { return; }
      if (!Number.isInteger(from) || !Number.isInteger(to) || to < from) return;
      const local = [];
      editor.state.doc.nodesBetween(from, to, (node, position) => {
        if (node.type.name !== 'marginnote') return;
        local.push({position, attrs: node.attrs});
      });
      if (!local.length) return;
      const lines = blocks[blockIndex]?.lines;
      for (const note of local) {
        let lineIndex = 0;
        if (lines?.length) {
          lineIndex = lines.length - 1;
          for (let line = 0; line < lines.length; line++) {
            if (lines[line].position > note.position) { lineIndex = Math.max(0, line - 1); break; }
          }
        }
        const itemIndex = blockItems[blockIndex]?.[lineIndex] ?? blockItems[blockIndex]?.[0] ?? 0;
        const item = virtual[itemIndex];
        if (!item) continue;
        const offset = plan.translations?.[itemIndex] ?? translations[blockIndex] ?? 0;
        const pageIndex = Math.min(plan.pageCount - 1, Math.max(0,
          Math.floor((item.top + offset + .01) / pitch)));
        const state = marginStateForBlock.get(blockIndex) ?? marginInitial;
        const side = marginNoteSide(state, pageIndex,
          {twoside: Boolean(profile.pageLayout.twoside)});
        const line = lines?.[lineIndex];
        const anchorTop = item.top + offset - pageIndex * pitch;
        const anchorBaseline = anchorTop + (Number.isFinite(line?.ascent) ? line.ascent : 0);
        marginNotes.push({
          ...note, page: pageIndex, top: anchorBaseline, side, state,
          textLeft, textRight,
          text: marginNoteText(note.attrs, side), command: note.attrs.command,
          offset: readTexLength(note.attrs.offset, 0, classSize) + (state.vadjust ?? 0),
        });
      }
    });
    if (marginNotes.length) {
      const geometryMargin = profile.geometry && !profile.geometry.diagnostics?.length
        ? profile.geometry : null;
      const marginparWidth = geometryMargin
        ? geometryMargin.marginparWidth / 65536 * 96 / 72.27
        : (profile.pageLayout?.marginparWidth ?? 0) * 96 / 72.27;
      const marginparSep = geometryMargin
        ? geometryMargin.marginparSep / 65536 * 96 / 72.27
        : (profile.pageLayout?.marginparSep ?? 0) * 96 / 72.27;
      const noteFontPx = parseFloat(getComputedStyle(editable).fontSize) || classSize;
      const noteBaselinePx = parseFloat(getComputedStyle(editable).lineHeight) || noteFontPx * 1.2;
      const noteAscent = fontAscent(noteFontPx.toFixed(3) + 'px ' +
        (getComputedStyle(editable).fontFamily || 'serif'));
      const wrapCount = text => {
        const words = String(text ?? '').split(/(\s+)/).filter(Boolean);
        let lines = 1, current = '';
        for (const word of words) {
          if (/^\s+$/.test(word)) { current += word; continue; }
          const candidate = current + word;
          if (current.trim() && measureNote(candidate) > marginparWidth) { lines += 1; current = word; }
          else current = candidate;
        }
        return lines;
      };
      for (const note of marginNotes)
        note.height = wrapCount(note.text) * noteBaselinePx;
      const planned = planMarginNotes(marginNotes, {
        marginparWidth, marginparSep,
        marginparpush: (marginInitial.marginparpush ?? 7) * 96 / 72.27,
        twoside: Boolean(profile.pageLayout.twoside),
      });
      const noteLayers = new Map();
      const noteLayer = pageIndex => {
        if (noteLayers.has(pageIndex)) return noteLayers.get(pageIndex);
        const top = pageIndex * pitch;
        const layer = document.createElement('div');
        layer.className = 'page-margin-notes';
        layer.setAttribute('aria-hidden', 'true');
        layer.style.cssText = 'position:absolute;left:0;top:' +
          displayLength(top, top - compactOffset(top)) + ';width:' + layerWidth.toFixed(3) +
          'px;height:' + pageHeight.toFixed(3) + 'px;pointer-events:none;' +
          'font-size:' + noteFontPx.toFixed(3) + 'px;line-height:' +
          noteBaselinePx.toFixed(3) + 'px;';
        page.append(layer);
        headerClones.push(layer);
        noteLayers.set(pageIndex, layer);
        return layer;
      };
      for (const note of planned) {
        const div = document.createElement('div');
        div.className = 'page-margin-note';
        div.style.cssText = 'position:absolute;left:' + note.x.toFixed(3) + 'px;top:' +
          (note.planTop - noteAscent).toFixed(3) + 'px;width:' + note.width.toFixed(3) +
          'px;white-space:pre-wrap;overflow-wrap:break-word;';
        div.textContent = note.text;
        noteLayer(note.page).append(div);
      }
    }
    const doc=editor.state.doc;
    incremental=null;
    // shortcut: cache only independent prose and explicit page controls, extend when other blocks expose their dependencies.
    if(engineProfile.engine==='xelatex'&&!floats&&!maketitle&&!compactPageSpace&&
        !document.body.classList.contains('native-tex-rich-edit')&&children.length===doc.childCount&&
        children.every((element,index)=>element.parentElement===editable&&
          (element.matches('p')&&plainParagraph(doc.child(index))||element.matches('h1,h2,h3,.page-break,[data-page-break]')))){
      partition??=partitionPlan(virtual,geometry,countPlanning);
      incremental={width:editable.clientWidth,partition};
      doc.forEach((node,position,index)=>blockMeasurements.set(node,{block:blocks[index],position,
        fragmented:Boolean(children[index].querySelector('.pagination-line-break,.pagination-line-shift'))}));
    }
    committedProse=Boolean(incremental);
    // Independent text has no asynchronous child boxes to converge. Rebuild
    // its line breaks and page plan once, then observe the resulting sizes.
    const fontPass=fontRefresh&&luaFlow&&cacheable&&!lineInitial.loaded&&
      children.every((el,i)=>el.matches('p')&&plainParagraph(doc.child(i)));
    fontRefresh=null;
    const luaProse=engineProfile.engine==='lualatex'&&(layoutPass>=2||reuse||fontPass)&&!lineInitial.loaded&&
      !document.body.classList.contains('native-tex-rich-edit')&&(page.dataset.globalColumns??'1')==='1';
    if(!incremental&&mode==='pages'&&(luaProse||engineProfile.engine==='xelatex'&&plan.pageCount>1)&&
        !document.body.classList.contains('native-tex-hybrid')&&!page.hasAttribute('data-project-folding')&&
        !doubleColumn&&!compactPageSpace&&!paragraphLayout.hasOverlappingWraps()&&
        !editable.querySelector('[data-project-region],[data-latex-environment="fullwidth"]')){
      const byElement=new Map(children.map((element,index)=>[element,index]));
      blockMeasurements=new WeakMap();
      doc.forEach((node,position)=>{
        if(!mixedParagraph(node)||paragraphLayout.isWrapped(node))return;
        const element=editor.view.nodeDOM(position),index=byElement.get(element),block=blocks[index];
        if(!block)return;
        const display=element.nextElementSibling?.matches('.math-display')?element.nextElementSibling:null;
        if(luaProse&&(display||element.parentElement!==editable||block.multicolumn))return;
        blockMeasurements.set(node,{block,position,mixed:true,display,preceding:children[index-1],
          fragmented:Boolean(element.querySelector('.pagination-line-break,.pagination-line-shift'))});
      });
      incremental={width:editable.clientWidth,partition:null};
    }
    if(plan.pageCount===1 && !compactPageSpace && !pageBreaks.length && translations.every(delta=>Math.abs(delta)<=.01) && (page.dataset.globalColumns??'1')==='1' &&
        document.body.classList.contains('native-tex-hybrid') && children.length===doc.childCount &&
        children.every((el,i)=>el.parentNode===editable && el.tagName==='P' && doc.child(i).type.name==='paragraph' &&
          doc.child(i).content.content.every(child=>child.isText))){
      singleSheet={width:editable.clientWidth,bodyBottom:pageHeight-marginBottom};
    }
    delete page.dataset.paginationMeasuring;
    if(reuse){
      trackPageBreaks();
      settleLayout(resized);
    }
    else if(fontPass)settleLayout();
    else if(!local&&layoutPass>=2){
      if(engineProfile.engine==='lualatex')settled=true;
      else settleLayout();
    }
    // A new measurement needs a verification pass even when ResizeObserver
    // has no size change to report. A settled snapshot only reseeds changed boxes.
    if(local){
      const {from,to}=partition.ranges.find(range=>virtual[range.from].blockIndex<=dirtyIndex&&virtual[range.to-1].blockIndex>=dirtyIndex);
      settleLayout([editable,...children.slice(virtual[from].blockIndex,virtual[to-1].blockIndex+1)]);
    }
    else if(!reuse&&!fontPass&&layoutPass===1)schedule(false,background===true);
    // shortcut: reuse independent wraps, extend after proving geometry for overlapping wrap bands.
    natural=cacheable&&(!luaFlow||luaProse)&&settled&&!paragraphLayout.hasOverlappingWraps()&&!page.hasAttribute('data-pagination-full')
      ?{doc,children,blocks,rules:baseRules,width:editable.clientWidth}:null;
    if(!published)restoreScroll();
    lastLayoutDoc = editor.state.doc;
    if(work){
      renderSheetWindow(true,true);
      layoutEvidence={
        geometry,blocks:blocks.map(({top,height})=>({top,height})),
        boundaries:virtual.flatMap((item,index)=>item.forceBreak?[[index,item.forceBreak]]:[]),
        breaks:plan.breaks,translations:[...translations],pageCount:plan.pageCount,
        headings:[...editable.querySelectorAll('h1,h2,h3')].map(element=>[element.textContent,chapterPage(element)]),
        sheets:furnitureSnapshot(),
      };
      probe(layoutEvidence);
    }
    window.dispatchEvent(new CustomEvent('lineae-layout'));
  }

  function offscreenEdit(edit){
    const selection=editor.state.selection;
    if(selection.from<=edit.position+edit.node.nodeSize&&selection.to>=edit.position)return false;
    const block=editor.view.nodeDOM(edit.position)?.getBoundingClientRect();
    return Boolean(block&&block.top>viewportElement().getBoundingClientRect().bottom);
  }

  function schedule(promote=false,background=false) {
    if(compiledLayout.active())return;
    if(typingPosition!==null)return;
    if(projection?.waiting){
      if(projection.current())return;
      projection=null;
    }
    if(engineProfile.engine==='xelatex'&&mode==='pages'&&!document.body.classList.contains('native-tex-rich-edit')){
      if(working&&working.revision===docRevision&&working.epoch===layoutEpoch&&!promote)return;
      cancelAnimationFrame(frame);
      clearTimeout(quietTimer);
      if(idleLayout!==null){window.cancelIdleCallback(idleLayout);idleLayout=null;}
      const job={revision:docRevision,epoch:layoutEpoch,doc:editor.state.doc};
      working=job;
      const current=()=>working===job&&job.doc===editor.state.doc&&job.revision===docRevision&&job.epoch===layoutEpoch;
      const commit=()=>{
        if(!current())return;
        idleLayout=null;
        working=null;
        layout(background);
      };
      if(background){
        const afterScroll=()=>{
          if(!current())return;
          const quiet=performance.now()-lastScroll;
          if(quiet<140){quietTimer=setTimeout(afterScroll,140-quiet);return;}
          if(window.requestIdleCallback)idleLayout=window.requestIdleCallback(deadline=>{
            if(!current())return;
            if(performance.now()-lastScroll<140||deadline.timeRemaining()<12){
              idleLayout=null;
              quietTimer=setTimeout(afterScroll,40);
            }else commit();
          });
          else frame=requestAnimationFrame(commit);
        };
        quietTimer=setTimeout(afterScroll,140);
        return;
      }
      frame=requestAnimationFrame(()=>{
        if(!current())return;
        frame=0;
        if(window.requestIdleCallback&&dirty.length&&dirty.every(offscreenEdit))idleLayout=window.requestIdleCallback(commit,{timeout:120});
        else commit();
      });
      return;
    }
    // A pending Xe callback returns without clearing frame once its job
    // is obsolete. Release that slot before scheduling a Lua layout.
    if(working){
      working=null;
      cancelAnimationFrame(frame);
      frame=0;
      clearTimeout(quietTimer);
    }
    // The mounted paragraph can paint immediately. Measure the underlying
    // whole-document flow once the browser has time after that paint.
    if(document.body.classList.contains('native-tex-rich-edit')){
      // Idle time may occur between every keystroke. Wait for a paint
      // without another edit before spending idle time on hidden sheets.
      cancelAnimationFrame(frame);
      if(idleLayout!==null){window.cancelIdleCallback(idleLayout);idleLayout=null;}
      frame=requestAnimationFrame(()=>{
        frame=0;
        // A long token first wraps at the browser's default opportunities.
        // Install the edited paragraph's TeX breaks before this paint, even
        // if the WebView cannot give the whole document an idle turn.
        const head=editor.state.selection.$head;
        if(!composingText && !editor.view.composing && editor.state.doc!==lastLayoutDoc &&
            head.depth && head.parent.isTextblock && head.parent.content.content.some(child=>
              child.marks.some(mark=>mark.type.name==='breakableWord')) && editor.view.hasFocus()){
          editor.view.domObserver.flush();
          const current=editor.state.selection.$head;
          if(current.depth && current.parent.isTextblock)paragraphLayout.layout(paragraphPreamble,current.before());
        }
        if(window.requestIdleCallback)idleLayout=window.requestIdleCallback(()=>{
          idleLayout=null;
          layout();
        });
        else frame=requestAnimationFrame(layout);
      });
      return;
    }
    if(idleLayout!==null){window.cancelIdleCallback(idleLayout);idleLayout=null;}
    if (!frame) frame = requestAnimationFrame(layout);
  }
  function repaginate(event) {
    const doc=editor.state.doc;
    const pending=fontRefresh;
    fontRefresh=null;
    if(event?.type==='loadingdone'&&engineProfile.engine==='lualatex'&&mode==='pages'&&
        (incremental||pending)&&doc.content.content.every(node=>node.type.name==='paragraph'&&plainParagraph(node))){
      // A second family can finish before the first refresh has committed.
      const {$head}=editor.state.selection;
      const measurement=dirty.find(edit=>edit.node===$head.parent)?.measurement??blockMeasurements.get($head.parent);
      fontRefresh=pending??{height:measurement?.fragmented?null:measurement?.block.height};
      if(fontRefresh.height!=null&&$head.depth===1&&editor.view.hasFocus()&&
          performance.now()-lastTextInput<fontQuietMs){
        typingPosition=$head.before();
        deferTypingLayout();
      }
    }else if(pending)finishTyping();
    layoutEpoch++;
    natural=null;
    singleSheet=null;
    incremental=null;
    dirty=[];
    editedPage=null;
    editedViewport=null;
    pendingPages=null;
    blockMeasurements=new WeakMap();
    blankPages=new Set();
    settled = false;
    layoutPass = 0;
    schedule();
  }

  const measured = new WeakMap();
  function onResize(entries) {
    // CSS zoom changes reported sizes without changing the logical layout.
    // Compare rendered sizes normalized by the page zoom so zooming the page
    // does not schedule redundant pagination.
    for (const entry of entries) {
      const {target}=entry;
      // A hidden preview reports zero dimensions. Retain its last visible
      // dimensions so showing the same page does not invalidate pagination.
      const size=entry.borderBoxSize?.[0]??entry.borderBoxSize;
      let next;
      if(Number.isFinite(size?.inlineSize)){
        next={width:size.inlineSize,height:size.blockSize};
      }else {
        const rect=target.getBoundingClientRect(),scale=layoutScale(page)||1;
        next={width:rect.width/scale,height:rect.height/scale};
      }
      if (!next.width && !next.height) continue;
      const previous=measured.get(target);
      measured.set(target,next);
      const widthChanged=previous?Math.abs(previous.width-next.width)>.5:false;
      const heightChanged=previous?Math.abs(previous.height-next.height)>.5:false;
      const changed=widthChanged||heightChanged||!previous;
      if(projection?.waiting&&(target===editable&&widthChanged||target.matches('.math-display')&&changed)){
        repaginate();
        return;
      }
      if(natural&&(widthChanged||heightChanged)){
        const pending=editedParagraph(editor.state.doc,natural.doc);
        if(widthChanged||!pending||target!==editable&&target!==editor.view.nodeDOM(pending.position))natural=null;
      }
      if (settled) {
        // First observer samples establish a baseline. A later size change from
        // an image, formula or caption invalidates a previously settled plan.
        if (!widthChanged && !heightChanged) continue;
        settled = false;
        layoutPass = 0;
      }
      if (deferredLayout || changed) schedule();
    }
  }
  function seedMeasuredSizes(targets=[editable,meta,...editable.children]) {
    const scale=layoutScale(page)||1;
    for(const target of targets){
      if(!target.getClientRects().length)continue;
      const rect=target.getBoundingClientRect();
      measured.set(target,{width:rect.width/scale,height:rect.height/scale});
    }
  }
  function settleLayout(targets) {
    if (settled) return;
    settled = true;
    seedMeasuredSizes(targets);
  }
  const resize = new ResizeObserver(onResize);
  const borderBox={box:'border-box'};
  resize.observe(editable,borderBox);
  resize.observe(meta,borderBox);
  // MathLive mounts and measures inside a shadow root, so the editor's own
  // border box can stay at its minimum height while a paragraph grows.
  const childResize = new ResizeObserver(onResize);
  for (const child of editable.children) childResize.observe(child,borderBox);
  const mutations = new MutationObserver(records => {
    let movedBreak=false;
    for(const record of records){
      if(record.target!==editable||record.type!=='childList')continue;
      if(record.nextSibling?.matches?.('[data-page-break]'))movedBreak=true;
      for(const child of record.removedNodes)if(child.nodeType===1)childResize.unobserve(child);
      for(const child of record.addedNodes)if(child.nodeType===1)childResize.observe(child,borderBox);
    }
    // Decoration-only updates (selection marks, table/cell classes) mutate the
    // DOM without changing the document; re-paginating for them makes layout
    // depend on selection and jumps the page. Real layout changes still arrive
    // through the document version or the resize observers.
    if (editor.state.doc !== lastLayoutDoc) {
      settled = false;
      layoutPass = 0;
      // A split/join just before a manual break changes the ordinal of the
      // first translated paragraph. A frame with the old nth-child rules
      // would move the marker and expose next-page ink on this sheet.
      if(movedBreak && mode==='pages' && lastLayoutDoc &&
          lastLayoutDoc.childCount!==editor.state.doc.childCount &&
          !composingText && !editor.view.composing && typingPosition===null){
        cancelAnimationFrame(frame);
        clearTimeout(quietTimer);
        if(idleLayout!==null){window.cancelIdleCallback(idleLayout);idleLayout=null;}
        working=null;
        layout();
        return;
      }
      schedule();
    }
  });
  mutations.observe(editable, { subtree: true, childList: true, characterData: true });
  mutations.observe(meta, { subtree: true, childList: true, characterData: true });
  editable.addEventListener('lineae-caption-layout', repaginate);
  document.fonts?.addEventListener('loadingdone', repaginate);
  document.addEventListener('scroll',()=>{
    lastScroll=performance.now();
    if(!longReport()&&working&&idleLayout!==null&&dirty.some(entry=>!offscreenEdit(entry)))schedule(true);
    scheduleSheetWindow();
  },{passive:true,capture:true});
  function protectRenderingSelection(event){
    if(!pendingPages)return;
    const selection=editor.state.selection;
    const from=paperIndex(editor.view.coordsAtPos(selection.from).top);
    const to=paperIndex(editor.view.coordsAtPos(selection.to).top);
    const unpublished=pendingPages.position!==undefined&&selection.to>=pendingPages.position;
    if(unpublished||[...mountedSheets].some(index=>index>=from&&index<=to&&sheets.children[index].hasAttribute('aria-busy'))){
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }
  for(const type of ['beforeinput','paste','cut','drop'])editable.addEventListener(type,protectRenderingSelection,true);
  editable.addEventListener('keydown',event=>{
    const shortcut=(event.ctrlKey||event.metaKey)&&['b','i','u','x','v','z','y'].includes(event.key.toLowerCase());
    if(shortcut||['Enter','Backspace','Delete'].includes(event.key))protectRenderingSelection(event);
  },true);
  window.addEventListener('resize',scheduleSheetWindow);
  window.addEventListener('beforeprint',()=>{
    if(typingPosition!==null){finishTyping();layout(true);}
    if(projection?.waiting)projection.advance(true);
    renderSheetWindow(true,true);
  });
  window.addEventListener('afterprint',scheduleSheetWindow);
  printMedia.addEventListener('change',()=>{if(printMedia.matches&&projection?.waiting)projection.advance(true);renderSheetWindow(true);});

  return {
    compiledLayout,
    reconcileProse(doc,frame,pages) {
      if(compiledLayout.active())return;
      if(doc && (doc!==editor.state.doc || editor.view.composing || engineProfile.engine!=='lualatex'))return;
      const sheet=frame?.paper,layout=profile?.pageLayout;
      const next=sheet && layout && profile.paragraphContext?.frame==='class' &&
        !layout.twoside && sheet.width>=layout.leftMargin+layout.textWidth &&
        sheet.height>=layout.topMargin+layout.textHeight &&
        (Math.abs(sheet.width-layout.paperWidth)>.01 || Math.abs(sheet.height-layout.paperHeight)>.01)
        ? sheet : null;
      const resized=shipoutPaper?.width!==next?.width || shipoutPaper?.height!==next?.height;
      if(resized){
        shipoutPaper=next;
        applyFrame();
      }
      if(paragraphLayout.reconcileProse(doc,frame,pages) || resized)repaginate();
    },
    setEngine(next) {
      if(typeof next==='string')next=getTypesettingProfile(next);
      shipoutPaper=null;
      paragraphLayout.setProfile(next);
      if (next) {
        engineProfile=next;
        applyProfile(paragraphPreamble);
      } else reportCjkPrecision?.(null);
      repaginate();
    },
    update(preamble, body = '') {
      shipoutPaper=null;
      const capture = name => page.style.getPropertyValue(name);
      const nextFrame = {
        'page-width': capture('--page-width'),
        'page-height': capture('--page-height'),
        'page-margin-top': capture('--page-margin-top'),
        'page-margin-right': capture('--page-margin-right'),
        'page-margin-bottom': capture('--page-margin-bottom'),
        'page-margin-left': capture('--page-margin-left'),
      };
      const bodyUnchanged=body===layoutBody||committedProse&&editor.state.doc.content===lastLayoutDoc?.content;
      const furnitureOnly=engineProfile.engine==='xelatex'&&pageContexts.length&&bodyUnchanged&&preamble!==paragraphPreamble&&
        JSON.stringify(nextFrame)===JSON.stringify(displayFrame)&&furnitureTextKey(preamble)===furnitureTextKey(paragraphPreamble);
      displayFrame=nextFrame;
      if(furnitureOnly){
        paragraphPreamble=preamble;
        layoutBody=body;
        furniture=readPageFurniture(preamble,body,engineProfile.engine);
        applyFrame();
        lastLayoutDoc=editor.state.doc;
        work=page.hasAttribute('data-pagination-probe')?{measured:0,planned:[],full:0,sheets:0,furniture:0}:null;
        renderSheets(sheetCount,layoutEvidence?.geometry);
        if(work&&layoutEvidence){
          renderSheetWindow(true,true);
          layoutEvidence.sheets=furnitureSnapshot();
        }
        probe(layoutEvidence);
        return;
      }
      layoutBody = body;
      applyProfile(preamble);
      repaginate();
    },
    refresh: repaginate,
    setMaketitle(value) {
      const next = Boolean(value);
      if (next !== maketitle) {
        maketitle = next;
        repaginate();
      }
    },
    setCompactPageSpace,
    getMode: () => mode,
    getTableContinuation: () => continuedTables,
    setTableContinuation(enabled) {
      continuedTables = Boolean(enabled);
      repaginate();
      return continuedTables;
    },
    setMode(next) {
      compiledLayout.clear();
      mode = next === 'flow' ? 'flow' : 'pages';
      applyFrame();
      repaginate();
      return mode;
    },
    toggle() {
      return this.setMode(mode === 'pages' ? 'flow' : 'pages');
    },
    getEngine: () => engineProfile.engine,
  };
}
