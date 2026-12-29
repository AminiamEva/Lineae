import {isUnicodeLatex,packageDeclarations} from '../../latex/packages.mjs';
import {createFontMeasurement,fontMeasurementStyle,mathFontContract,xeMathLayout12,xeMathWidth12,xeSmallMathUnitWidth} from './font-measurement.mjs';
import {layoutScale,lineBoxAscent} from './layout-geometry.js';
import {fandolPairs} from './fandol-pairs.mjs';
import {fandolPunctuation} from './fandol-punctuation.mjs';
import {interwordGlue,paragraphParameters,resolveCjkOptions,texDimension} from './paragraph-parameters.mjs';
import {resolveChineseProfile} from '../../latex/chinese-profile.mjs';
import {columnSpecs} from '../../latex/table-spans.mjs';
import {texLengthToPx,wrapParameters,wrapPlacement} from '../../latex/images.mjs';
import {layoutFancyvrbLineBoxes} from '../../latex/fancyvrb.mjs';
import {codeListing} from '../../latex/code-listing.mjs';
import {textCommands} from '../../latex/inline.mjs';
import {namedFontSizes,listGeometryFor} from '../../latex/typeset-layout.mjs';
import {englishHyphenation} from './english-hyphenation.mjs';
import {NodeSelection,TextSelection,Plugin,PluginKey} from '@tiptap/pm/state';
import {Mapping,ReplaceStep,StepMap} from '@tiptap/pm/transform';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import {optimumParagraph} from './optimum-paragraph.mjs';
import {containsCjk,isCjk,isCjkPunctuation,isMiddlePunct,isOpening,isClosing,parseCjkClassDeclarations} from './cjk-characters.mjs';
import {ctexCjkGlue,evaluateCjkGlue,zijuFraction} from './cjk-glue.mjs';
import {resolvePunctuationStyle,punctuationMetrics,pairKerning,punctuationBreakRules} from './cjk-punctuation.mjs';
import {changedTextblocks} from '../editor/changed-textblocks.mjs';
import {mountDocumentFormulas,setFormulaProfile} from '../editor/math-field-style.js';
import {verticalCaretTarget} from './vertical-caret.mjs';
import {CSS_PER_SP} from './rtex/page-pixels.mjs';
import {nativeProseLinePlan} from './rtex/prose-line-plan.mjs';

import {compiledLayoutKey} from '../editor/compiled-layout.js';
const key=new PluginKey('texParagraphLayout');
const canvas=typeof document==='undefined'?null:document.createElement('canvas');
const context=canvas?.getContext('2d');
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
function textPieces(text,runs,metric){
  const paragraphTokens=metric?/[A-Za-z]+|[^\S\n\u00a0]+|\n|[^]/gu:/---|--|``|''|[A-Za-z]+|[^\S\n\u00a0]+|\n|[^]/gu;
  const pieces=[];
  let start=0;
  function ordinary(end){
    for(const match of text.slice(start,end).matchAll(paragraphTokens)){
      match.index+=start;
      pieces.push(match);
    }
  }
  for(const run of runs){
    if(run.logo){
      ordinary(run.from);
      for(let index=run.from;index<run.to;index+=run.logo.length)pieces.push({0:run.logo,index});
      start=run.to;continue;
    }
    if(!run.breakable&&!run.explicitSpace)continue;
    ordinary(run.from);
    for(const {segment,index} of graphemes.segment(text.slice(run.from,run.to))){
      pieces.push({0:segment,index:run.from+index,explicitSpace:run.explicitSpace,breakable:run.breakable,breakAfter:run.from+index+segment.length<run.to});
    }
    start=run.to;
  }
  ordinary(text.length);
  return pieces;
}
function cssLengthPx(value){
  const match=/^\s*(\d+(?:\.\d+)?)\s*(px|pt|in|cm|mm)\s*$/.exec(String(value??''));
  if(!match)return 0;
  return Number(match[1])*{px:1,pt:4/3,in:96,cm:96/2.54,mm:96/25.4}[match[2]];
}
function wrapWidthPx(value,baseWidth,{em=16,ex=7}={}){
  const text=String(value??'').trim();
  const relative=/^(\d*(?:\.\d+)?)\s*\\(?:textwidth|linewidth|columnwidth)$/.exec(text);
  if(relative)return (relative[1]?Number(relative[1]):1)*baseWidth;
  const unit=/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(bp|pc|em|ex|sp)$/.exec(text);
  if(unit)return Number(unit[1])*{bp:96/72,pc:16,em,ex,sp:96/72.27/65536}[unit[2]];
  return cssLengthPx(text);
}
// wrapfig accepts \width (the actual figure width) and relative font units in
// \wrapoverhang. They are evaluated against the resolved figure box here; an
// unknown expression stays zero rather than inventing a browser size.
function wrapOverhangPx(value,{width=0,em=16,ex=7}={}){
  const text=String(value??'').trim();
  if(!text)return 0;
  const widthUnit=/^(\d*(?:\.\d+)?)\s*\\width$/.exec(text);
  if(widthUnit)return (widthUnit[1]?Number(widthUnit[1]):1)*width;
  const fontUnit=/^(\d*(?:\.\d+)?)\s*(em|ex)$/.exec(text);
  if(fontUnit)return (fontUnit[1]?Number(fontUnit[1]):1)*(fontUnit[2]==='em'?em:ex);
  return texLengthToPx(text)??cssLengthPx(text);
}
// MathLive returns a MathML fragment. Parse it inside a MathML root so
// subscripts and superscripts receive native mathematical layout.
export function appendLiteralMath(span,latex,fallback) {
  const fragment=globalThis.MathLive?.convertLatexToMathMl?.(latex);
  if(!fragment){span.textContent=fallback;return;}
  const math=document.createElementNS('http://www.w3.org/1998/Math/MathML','math');
  math.innerHTML=fragment;
  span.append(math);
}

export function listingMeasure(element,width,profile){
  return profile?.kind==='lstlisting'&&profile.caption&&profile.layout?.linewidth!=null
    ? element.parentElement?.clientWidth||width : width;
}

// Controlled literal line boxes for lstlisting. Listings breaks at token
// boundaries (or only at whitespace with breakatwhitespace), advances tabs to
// its tabsize stops, applies gobble before styling, and keeps numbers/frames
// as separate semantic objects for the paginator. The function is pure when a
// measure callback is supplied, so Node fixtures can check the same geometry
// the browser and paginator use.
export function layoutListingLineBoxes(profile, {lineWidthPx = 0, measure = null, captionNumber = 1} = {}) {
  if (!profile?.displayLines || !profile?.layout) return null;
  const layout = profile.layout;
  const pxPerPt = 96 / 72.27;
  const fontSizePx = (layout.fontSizePt ?? 10) * pxPerPt;
  const lineHeightPx = (layout.baselinePt ?? (layout.fontSizePt ?? 10) * 1.2) * pxPerPt;
  const baseWidthPx = (layout.basewidthEm ?? 0.6) * fontSizePx;
  const fixed = layout.columns === 'fixed';
  const xleftmarginPx = (Number(layout.xleftmargin) || 0) * pxPerPt;
  const xrightmarginPx = (Number(layout.xrightmargin) || 0) * pxPerPt;
  const effectiveLineWidth = layout.linewidth != null
    ? Math.max(1, layout.linewidth * pxPerPt - xleftmarginPx - xrightmarginPx)
    : lineWidthPx;
  const styleFor = slot => profile.styles?.[slot] ?? profile.styles?.basic ?? {
    family: 'mono', weight: 'normal', shape: 'normal', sizePt: layout.fontSizePt ?? 10,
  };
  const measureStyle = style => ({
    fontStyle: style.shape === 'italic' || style.shape === 'slanted' ? 'italic' : 'normal',
    fontWeight: style.weight === 'bold' ? '700' : '400',
    fontSize: (style.sizePt ?? layout.fontSizePt ?? 10) * pxPerPt + 'px',
    fontFamily: style.family === 'mono' ? 'Latin Modern Mono'
      : style.family === 'sans' ? 'Latin Modern Sans' : 'Latin Modern Roman',
  });
  const widthOf = (text, style) => {
    if (measure) {
      try { return Math.max(0, Number(measure(text, measureStyle(style))) || 0); } catch {}
    }
    const em = (style.sizePt ?? layout.fontSizePt ?? 10) * pxPerPt;
    return Array.from(String(text)).reduce((sum, char) =>
      sum + (/[\u2e80-\u9fff\uf900-\ufaff]/u.test(char) ? em : (style.family === 'mono' ? 0.6 : 0.5) * em), 0);
  };
  const nodeText = nodes => (nodes ?? []).map(node => {
    if (typeof node === 'string') return node;
    if (node?.math !== undefined) return node.math;
    if (node?.textCommand) return textCommands[node.textCommand] ?? '';
    if (node?.dateCommand) return node.dateCommand.text;
    if (node?.latexStyle || node?.tag || node?.attribute || node?.points) return nodeText(node.children);
    return '';
  }).join('');
  const mathWidthEm = latex => {
    const trimmed = String(latex ?? '').trim();
    if (!trimmed) return 0.5;
    if (/^\\hookrightarrow(?![A-Za-z])/.test(trimmed)) return 0.9;
    if (/^\\(?:rightarrow|leftarrow|gets|mapsto|to)(?![A-Za-z])/.test(trimmed)) return 0.9;
    if (/^\\(?:leq|geq|neq|le|ge|ne)(?![A-Za-z])/.test(trimmed)) return 0.75;
    return Math.max(0.5, Math.min(4, trimmed.replace(/\\[A-Za-z]+/g, 'M').replace(/[{}^_\s]/g, '').length * 0.5));
  };
  const nodesWidth = (nodes, style) => (nodes ?? []).reduce((sum, node) => {
    if (typeof node === 'string') return sum + widthOf(node, style);
    if (node?.math !== undefined) return sum + mathWidthEm(node.math) * (style.sizePt ?? layout.fontSizePt ?? 10) * pxPerPt;
    if (node?.textCommand) return sum + widthOf(textCommands[node.textCommand] ?? '', style);
    if (node?.dateCommand) return sum + widthOf(node.dateCommand.text, style);
    if (node?.latexStyle || node?.tag || node?.attribute || node?.points)
      return sum + nodesWidth(node.children, style);
    return sum;
  }, 0);
  const segmentWidth = segment => {
    const style = styleFor(segment.styleSlot ?? 'basic');
    if (['tab', 'tab-visible', 'tab-visible-spaces', 'tab-spaces'].includes(segment.kind))
      return (segment.cells ?? 1) * baseWidthPx;
    if (segment.kind === 'escape' || segment.kind === 'literate') {
      const nodes = segment.escape?.nodes ?? segment.literate?.nodes;
      if (segment.natural){
        const measured = nodes ? nodesWidth(nodes, style) : widthOf(segment.text, style);
        return measured || (segment.cells ?? 1) * baseWidthPx;
      }
      if (nodes && !fixed) return nodesWidth(nodes, style) || (segment.cells ?? 1) * baseWidthPx;
      return (segment.cells ?? 1) * baseWidthPx;
    }
    if (fixed) return (segment.cells ?? Array.from(segment.text ?? '').length) * baseWidthPx;
    if (segment.kind === 'space') return widthOf(' ', style);
    if (segment.kind === 'visible-space') return widthOf(segment.glyph ?? '\u2423', style);
    return widthOf(segment.text ?? '', style);
  };
  const prebreakNodes = layout.prebreakNodes ?? [];
  const postbreakNodes = layout.postbreakNodes ?? [];
  const postbreakText = nodeText(postbreakNodes);
  const prebreakText = nodeText(prebreakNodes);
  const postbreakWidthPx = postbreakNodes.length ? nodesWidth(postbreakNodes, styleFor('basic')) : 0;
  const prebreakWidthPx = prebreakNodes.length ? nodesWidth(prebreakNodes, styleFor('basic')) : 0;
  const captionText = profile.caption ? String(profile.caption) : null;
  const captionPositions = layout.captionPositions ?? {
    top: layout.captionPosition !== 'bottom', bottom: layout.captionPosition === 'bottom',
  };
  const frameParts = layout.frameParts ?? {top: false, bottom: false, left: false, right: false, shadow: false};
  const hasFrame = frameParts.top || frameParts.bottom || frameParts.left || frameParts.right || frameParts.shadow;
  const framePadPx = hasFrame
    ? ((Number(layout.framesep) || 0) + (Number(layout.framerule) || 0)) * pxPerPt : 0;
  let caption = null;
  if (captionText && (captionPositions.top || captionPositions.bottom)) {
    const style = profile.captionStyle ?? styleFor('basic');
    const fontPx = (style.sizePt ?? layout.fontSizePt ?? 10) * pxPerPt;
    const lineHeightPx = (style.baselinePt ?? (style.sizePt ?? layout.fontSizePt ?? 10) * 1.2) * pxPerPt;
    const label = 'Listing ' + (Number.isFinite(captionNumber) ? captionNumber : 1) + ': ';
    const full = label + captionText;
    // listings applies linewidth to the code only. Captions use the
    // surrounding paragraph measure.
    const maxWidth = lineWidthPx || effectiveLineWidth;
    const wrap = value => {
      if (!maxWidth) return [value];
      const pieces = value.match(/[\u2e80-\u9fff\uf900-\ufaff\uac00-\ud7af]|[^\s\u2e80-\u9fff\uf900-\ufaff\uac00-\ud7af]+|\s+/gu) ?? [];
      const result = [];
      let current = '';
      const commit = () => {
        const line = current.replace(/\s+$/u, '');
        if (line) result.push(line);
        current = '';
      };
      for (const piece of pieces) {
        if (/^\s+$/u.test(piece)) {
          if (current) current += piece;
          continue;
        }
        const candidate = current + piece;
        if (current.trim() && widthOf(candidate, style) > maxWidth + 0.01) {
          commit();
          if (widthOf(piece, style) > maxWidth + 0.01) {
            for (const char of Array.from(piece)) {
              const next = current + char;
              if (current && widthOf(next, style) > maxWidth + 0.01) commit();
              current += char;
            }
          } else current = piece;
        } else current = candidate;
      }
      commit();
      return result.length ? result : [value];
    };
    const lineTexts = wrap(full);
    const lines = lineTexts.map(text => ({text, widthPx: widthOf(text, style)}));
    const heightPx = lines.length * lineHeightPx;
    const framePad = ((Number(layout.framesep) || 0) + (Number(layout.framerule) || 0)) * pxPerPt;
    const gapPx = Math.max(3 * pxPerPt, framePad);
    caption = {
      position: captionPositions.top ? 'top' : 'bottom',
      positions: {...captionPositions}, widthPx: maxWidth,
      text: captionText, label, fullText: full, lines, style,
      lineHeightPx, fontPx, heightPx, gapPx, topPx: 0,
    };
  }
  const lines = [];
  let topPx = framePadPx +
    (caption && caption.position === 'top' ? caption.heightPx + caption.gapPx : 0);
  if (caption && caption.position === 'top') caption.topPx = 0;
  for (const sourceLine of profile.displayLines) {
    const sourceSegments = sourceLine.segments ?? [];
    if (!sourceSegments.length) {
      lines.push({
        lineIndex: lines.length, sourceLine: sourceLine.line,
        from: sourceLine.from, to: sourceLine.to, text: '', segments: [],
        widthPx: 0, heightPx: lineHeightPx, ascentPx: lineHeightPx * 0.75,
        topPx, indentPx: 0, continuation: false, breakBefore: false,
        lineNumber: sourceLine.lineNumber, visibleNumber: sourceLine.visibleNumber,
        overfull: false, trimmed: [], prebreakNodes: [], postbreakNodes: [],
        prebreakWidthPx: 0, postbreakWidthPx: 0,
      });
      topPx += lineHeightPx;
      continue;
    }
    let leadingCells = 0;
    for (const segment of sourceSegments) {
      if (['space', 'tab', 'tab-spaces', 'tab-visible', 'tab-visible-spaces'].includes(segment.kind) ||
          (segment.kind === 'text' && /^[ \t]+$/.test(segment.text ?? ''))) {
        leadingCells += segment.cells ?? (segment.kind === 'space' ? 1 : 0);
      } else break;
    }
    const autoIndentPx = layout.keepspaces || layout.showspaces || layout.showtabs
      ? 0 : leadingCells * baseWidthPx;
    const continuationIndentPx = 20 * pxPerPt + autoIndentPx;
    let segmentIndex = 0;
    let firstVisual = true;
    const visualLines = [];
    while (segmentIndex < sourceSegments.length) {
      const indentPx = firstVisual ? 0 : continuationIndentPx + (postbreakText ? postbreakWidthPx : 0);
      const available = Math.max(1, effectiveLineWidth - indentPx);
      let widthPx = 0;
      let lineSegments = [];
      const candidates = [];
      let index = segmentIndex;
      while (index < sourceSegments.length) {
        const segment = sourceSegments[index];
        const nextWidth = segmentWidth(segment);
        const lastRemaining = index === sourceSegments.length - 1;
        const breakExtra = layout.breaklines && !lastRemaining && prebreakWidthPx > 0 ? prebreakWidthPx : 0;
        if (layout.breaklines && lineSegments.length &&
            widthPx + nextWidth + breakExtra > available + 0.01 && candidates.length) {
          let chosen = null;
          for (let candidate = candidates.length - 1; candidate >= 0; candidate--) {
            if (candidates[candidate].width + prebreakWidthPx <= available + 0.01) {
              chosen = candidates[candidate]; break;
            }
          }
          chosen ??= candidates[0];
          if (chosen.index > segmentIndex) {
            lineSegments = lineSegments.slice(0, chosen.index - segmentIndex);
            widthPx = chosen.width;
            index = chosen.index;
            break;
          }
        }
        lineSegments.push(segment);
        widthPx += nextWidth;
        if (layout.breaklines && (segment.breakAfter || segment.whitespaceBreakAfter))
          candidates.push({index: index + 1, width: widthPx});
        index += 1;
      }
      if (index <= segmentIndex) index = segmentIndex + 1;
      const trimmed = [];
      if (layout.breaklines && index < sourceSegments.length) {
        while (lineSegments.length && (lineSegments.at(-1).kind === 'space' ||
            lineSegments.at(-1).kind === 'tab')) {
          const removed = lineSegments.pop();
          trimmed.push(removed);
          widthPx -= segmentWidth(removed);
        }
      }
      const continuation = !firstVisual;
      const from = lineSegments[0]?.from ?? sourceSegments[segmentIndex]?.from ?? sourceLine.from;
      const lastSegment = lineSegments.at(-1);
      const to = index < sourceSegments.length
        ? (sourceSegments[index]?.from ?? lastSegment?.to ?? sourceLine.to)
        : sourceLine.to;
      const text = lineSegments.map(segment => segment.text ?? '').join('');
      visualLines.push({
        lineIndex: lines.length + visualLines.length,
        sourceLine: sourceLine.line,
        from, to, text, segments: lineSegments, trimmed,
        widthPx, heightPx: lineHeightPx, ascentPx: lineHeightPx * 0.75,
        topPx: topPx + visualLines.length * lineHeightPx,
        indentPx, continuation, breakBefore: continuation,
        lineNumber: sourceLine.lineNumber,
        visibleNumber: continuation ? null : sourceLine.visibleNumber,
        overfull: widthPx > available + 0.01,
        prebreakNodes: index < sourceSegments.length && layout.breaklines ? prebreakNodes : [],
        postbreakNodes: continuation && layout.breaklines ? postbreakNodes : [],
        prebreakWidthPx: index < sourceSegments.length && layout.breaklines ? prebreakWidthPx : 0,
        postbreakWidthPx: continuation && layout.breaklines ? postbreakWidthPx : 0,
      });
      segmentIndex = index;
      firstVisual = false;
    }
    lines.push(...visualLines);
    topPx += visualLines.length * lineHeightPx;
  }
  const px = value => (Number(value) || 0) * pxPerPt;
  topPx += framePadPx;
  let heightPx = topPx;
  if (caption?.positions.bottom) {
    caption.bottomTopPx = topPx + caption.gapPx;
    if (!caption.positions.top) caption.topPx = caption.bottomTopPx;
    heightPx = caption.bottomTopPx + caption.heightPx;
  }
  return {
    lineWidthPx: effectiveLineWidth, lineHeightPx, fontSizePx, baseWidthPx,
    continuationIndentPx: 20 * pxPerPt,
    xleftmarginPx, xrightmarginPx,
    framesepPx: px(layout.framesep), framerulePx: px(layout.framerule),
    framePadPx,
    rulesepPx: px(layout.rulesep), numbersepPx: px(layout.numbersep),
    frame: layout.frame, frameParts,
    background: layout.backgroundColor ?? null,
    numbers: layout.numbers, numberStyle: layout.numberStyle,
    marginTopPx: 6 * pxPerPt, marginBottomPx: 6 * pxPerPt,
    caption,
    lines, heightPx,
  };
}

const literalPxPerPt = 96 / 72.27;
function literalNodeType(node) {
  return typeof node?.type === 'string' ? node.type : node?.type?.name ?? null;
}
function literalNodeSize(node) {
  if (typeof node?.nodeSize === 'number') return node.nodeSize;
  if (literalNodeType(node) === 'text') return node.text?.length ?? 0;
  const children = node?.content?.content ?? node?.content ?? [];
  return 2 + (Array.isArray(children)
    ? children.reduce((sum, child) => sum + literalNodeSize(child), 0) : 0);
}
function literalChildren(node) {
  const content = node?.content?.content ?? node?.content ?? [];
  return Array.isArray(content) ? content : [];
}
function literalText(node) {
  if (typeof node === 'string') return node;
  if (typeof node?.text === 'string') return node.text;
  const children = literalChildren(node);
  if (!children.length) return '';
  return children.map(literalText).join('');
}
function literalMarkNames(node) {
  return (node?.marks ?? []).map(mark => typeof mark?.type === 'string' ? mark.type : mark?.type?.name).filter(Boolean);
}
function literalRunStyle(node) {
  const names = literalMarkNames(node);
  const style = {family: 'mono', weight: 'normal', shape: 'normal', sizePt: null};
  if (names.includes('bold') || names.includes('strong')) style.weight = 'bold';
  if (names.includes('italic') || names.includes('em')) style.shape = 'italic';
  if (names.includes('code')) style.family = 'mono';
  const textStyle = (node?.marks ?? []).find(mark =>
    (typeof mark?.type === 'string' ? mark.type : mark?.type?.name) === 'textStyle');
  if (textStyle?.attrs?.fontFamily) {
    const family = String(textStyle.attrs.fontFamily);
    style.family = /mono/i.test(family) ? 'mono' : /sans/i.test(family) ? 'sans' : 'roman';
  }
  if (textStyle?.attrs?.fontSize) {
    const size = Number.parseFloat(textStyle.attrs.fontSize);
    if (Number.isFinite(size)) style.sizePt = size;
  }
  return style;
}
function literalSizeTable(preamble) {
  const sizes = namedFontSizes(preamble || '\\documentclass{article}\n');
  const normalSize = Number(sizes.normalsize ?? 10);
  const normalBaseline = Number(sizes.baselines?.normalsize ?? normalSize * 1.2);
  return {sizes, normalSize, normalBaseline};
}
function literalSpacingPx(entries, emPx) {
  let total = 0;
  for (const entry of entries ?? []) {
    if (!['vskip', 'vspace'].includes(entry?.kind)) continue;
    const raw = String(entry.raw ?? '').trim();
    if (/^-[ \t]*\\baselineskip\b/.test(raw)) continue;
    const token = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(sp|pt|pc|in|bp|cm|mm|em|ex)/.exec(raw);
    if (!token) continue;
    const px = texDimension(token[0], emPx);
    if (Number.isFinite(px)) total += px;
  }
  return total;
}
export function refreshedLiteralProfile(node, profile, preamble) {
  const source = node.attrs?.listingSource;
  const map = profile?.sourceMap;
  if (!source || !map || !Number.isInteger(map.bodyFrom) || !Number.isInteger(map.bodyTo)) return profile;
  const text = node.textContent ?? literalText(node);
  if (text === source.slice(map.bodyFrom, map.bodyTo)) return profile;
  const updated = source.slice(0, map.bodyFrom) + text + source.slice(map.bodyTo);
  try {
    const parsed = codeListing(updated, {preamble});
    return parsed?.profile?.kind === profile.kind ? {...profile, ...parsed.profile} : profile;
  } catch {
    return profile;
  }
}
// Resolve a supported literal block into the line-box profile shared by the
// paragraph decorator and the paginator. Unsupported or malformed documents
// stay on the Raw atom path and never get a structured box profile.
export function literalBoxProfile(node, context = {}) {
  const preamble = context.preamble ?? '';
  const literal = context.literal ?? null;
  const type = literalNodeType(node);
  if (type === 'codeBlock') {
    let profile = node.attrs?.listingProfile ?? null;
    if (!profile) {
      const source = node.attrs?.listingSource ?? '';
      const listing = source ? codeListing(source) : null;
      if (listing?.profile?.kind === 'verbatim') {
        profile = {...listing.profile, structured: true,
          environment: listing.environment ?? /^\\begin\{([^}]+)\}/.exec(source)?.[1] ?? 'verbatim'};
      }
    }
    if (!profile) return null;
    const text = node.textContent ?? literalText(node);
    if (profile.kind === 'lstlisting' || profile.kind === 'fancyvrb')
      profile = refreshedLiteralProfile(node, profile, preamble);
    if (profile.kind === 'verbatim') {
      const {sizes, normalSize, normalBaseline} = literalSizeTable(preamble);
      const wrapper = profile.wrapper ?? null;
      const fontName = wrapper?.fontSize ?? 'normalsize';
      const sizePt = Number(sizes[fontName] ?? normalSize);
      let baselinePt = Number(sizes.baselines?.[fontName] ?? sizePt * 1.2);
      if (wrapper?.baselineSkip === '\\onelineskip' || wrapper?.baselineSkip === '\\baselineskip')
        baselinePt = normalBaseline;
      const emPx = sizePt * literalPxPerPt;
      let firstIndentPx = 0;
      if (wrapper?.firstLineIndent === '\\gparindent') {
        const css = Number.parseFloat(context.paragraphIndent ?? '');
        if (Number.isFinite(css)) firstIndentPx = css * 96 / 72 * 0.5;
      } else if (wrapper?.firstLineIndent) {
        firstIndentPx = texDimension(wrapper.firstLineIndent, emPx) ?? 0;
      }
      const normalEmPx = normalSize * literalPxPerPt;
      const list = listGeometryFor(preamble || '\\documentclass{article}\n', 'xelatex');
      const listSpace = ((Number.parseFloat(list?.topsep) || 0) +
        (Number.parseFloat(list?.partopsep) || 0)) * 96 / 72;
      const environment = profile.environment ??
        /^\\begin\{([^}]+)\}/.exec(node.attrs?.listingSource ?? '')?.[1] ?? 'verbatim';
      return {...profile, structured: true, environment, text,
        layout: {...(profile.layout ?? {}),
          fontSizePt: sizePt, baselinePt, firstIndentPx,
          marginTopPx: wrapper ? literalSpacingPx(wrapper.beforeSpacing, normalEmPx) : listSpace,
          marginBottomPx: wrapper ? literalSpacingPx(wrapper.afterSpacing, normalEmPx) : listSpace,
          visibleSpace: literal?.visibleSpace ?? '\u2423',
          visibleTab: literal?.visibleTab !== false,
          quoteGlyphs: literal?.quoteGlyphs ?? {"'": "'", '`': '`'},
        }};
    }
    if (profile.kind === 'fancyvrb') {
      const list = listGeometryFor(preamble || '\\documentclass{article}\n', 'xelatex');
      const listSpace = ((Number.parseFloat(list?.topsep) || 0) +
        (Number.parseFloat(list?.partopsep) || 0)) * 96 / 72;
      const margin = profile.literalType === 'BVerbatim' ? 0 : listSpace;
      const topRule = profile.literalType !== 'BVerbatim' &&
        ['lines', 'topline'].includes(profile.layout?.frame);
      const topExtra = topRule
        ? (Number(profile.layout?.baselinePt) || 12) * 0.5 * 96 / 72.27 : 0;
      return {...profile, text, layout: {...(profile.layout ?? {}),
        marginTopPx: margin + topExtra, marginBottomPx: margin}};
    }
    if (profile.kind === 'lstlisting') {
      return {...profile, text};
    }
    return null;
  }
  if (type === 'blockquote' && (node.attrs?.allttSource || node.attrs?.latexEnvironment === 'alltt')) {
    const {normalSize, normalBaseline} = literalSizeTable(preamble);
    const blocks = [];
    let offset = 0;
    for (const child of literalChildren(node)) {
      const kind = literalNodeType(child);
      const from = offset;
      offset += literalNodeSize(child);
      const to = offset;
      if (kind === 'paragraph') {
        const runs = [];
        for (const inline of literalChildren(child)) {
          const inlineKind = literalNodeType(inline);
          if (inlineKind === 'text') {
            const text = inline.text ?? '';
            if (text) runs.push({text, style: literalRunStyle(inline)});
          } else if (inlineKind === 'math') {
            runs.push({text: inline.attrs?.latex ?? '', math: true,
              style: {...literalRunStyle(inline), family: 'roman'}});
          } else if (inlineKind === 'hardBreak') {
            runs.push({text: '\n', break: true, style: {family: 'mono', weight: 'normal', shape: 'normal', sizePt: null}});
          }
        }
        blocks.push({kind: 'paragraph', from, to, text: runs.map(run => run.text).join(''), runs});
      } else if (kind === 'mathBlock') {
        blocks.push({kind: 'math', from, to, latex: child.attrs?.latex ?? ''});
      } else {
        blocks.push({kind: 'block', from, to, nodeType: kind});
      }
    }
    const list = listGeometryFor(preamble || '\\documentclass{article}\n', 'xelatex');
    const listSpace = ((Number.parseFloat(list?.topsep) || 0) +
      (Number.parseFloat(list?.partopsep) || 0)) * 96 / 72;
    return {
      kind: 'alltt', structured: true, blocks,
      source: node.attrs?.allttSource?.source ?? node.textContent ?? '',
      text: node.textContent ?? literalText(node),
      layout: {fontSizePt: normalSize, baselinePt: normalBaseline,
        marginTopPx: listSpace, marginBottomPx: listSpace},
    };
  }
  return null;
}
export function layoutVerbatimLineBoxes(profile, {lineWidthPx = 0, measure = null} = {}) {
  const layout = profile?.layout ?? {};
  const pxPerPt = 96 / 72.27;
  const fontSizePt = Number(layout.fontSizePt ?? 10);
  const baselinePt = Number(layout.baselinePt ?? fontSizePt * 1.2);
  const fontSizePx = fontSizePt * pxPerPt;
  const lineHeightPx = baselinePt * pxPerPt;
  const measureStyle = {
    fontStyle: 'normal', fontWeight: '400',
    fontSize: fontSizePx + 'px', fontFamily: 'Latin Modern Mono',
  };
  const widthOf = text => {
    if (measure) {
      try { return Math.max(0, Number(measure(String(text), measureStyle)) || 0); } catch {}
    }
    return Array.from(String(text)).reduce((sum, char) =>
      sum + (/[\u2e80-\u9fff\uf900-\ufaff\uac00-\ud7af]/u.test(char) ? fontSizePx : 0.525 * fontSizePx), 0);
  };
  const visibleSpaces = profile.visibleSpaces ?? profile.star === true;
  const visibleGlyph = layout.visibleSpace ?? profile.visibleSpace ?? '\u2423';
  const tabGlyph = visibleSpaces && layout.visibleTab !== false ? visibleGlyph : ' ';
  const quoteGlyphs = layout.quoteGlyphs ?? profile.quoteGlyphs ?? {};
  const text = String(profile.text ?? '');
  const entries = [];
  if (text) {
    const newline = /\r\n|\r|\n/g;
    let start = 0, line = 1, match;
    while ((match = newline.exec(text))) {
      entries.push({text: text.slice(start, match.index), from: start, to: match.index, line});
      start = match.index + match[0].length;
      line++;
    }
    entries.push({text: text.slice(start), from: start, to: text.length, line});
  }
  const lines = [];
  let topPx = 0;
  for (const entry of entries) {
    const lineText = entry.text;
    let trail = lineText.length;
    while (trail > 0 && (lineText[trail - 1] === ' ' || lineText[trail - 1] === '\t')) trail--;
    const segments = [];
    let widthPx = 0;
    const pushSegment = (kind, from, to, segmentText, extra = {}) => {
      const segment = {kind, from, to, text: segmentText, ...extra};
      segments.push(segment);
      widthPx += extra.widthPx ?? 0;
    };
    let index = 0;
    while (index < trail) {
      const code = lineText.codePointAt(index);
      const unit = String.fromCodePoint(code);
      const length = unit.length;
      if (unit === ' ' || unit === '\t') {
        const isTab = unit === '\t';
        if (isTab) {
          const glyph = tabGlyph;
          const width = widthOf(glyph);
          pushSegment('visible-space', index, index + length, unit,
            {glyph, widthPx: width, cells: 1});
        } else if (visibleSpaces) {
          const width = widthOf(visibleGlyph);
          pushSegment('visible-space', index, index + length, unit,
            {glyph: visibleGlyph, widthPx: width, cells: 1});
        } else {
          pushSegment('space', index, index + length, unit, {widthPx: widthOf(' '), cells: 1});
        }
        index += length;
        continue;
      }
      if ((unit === "'" || unit === '`') && quoteGlyphs[unit] && quoteGlyphs[unit] !== unit) {
        const glyph = quoteGlyphs[unit];
        pushSegment('glyph', index, index + length, unit,
          {glyph, widthPx: widthOf(glyph)});
        index += length;
        continue;
      }
      let start = index;
      index += length;
      while (index < trail) {
        const nextCode = lineText.codePointAt(index);
        const nextUnit = String.fromCodePoint(nextCode);
        if (nextUnit === ' ' || nextUnit === '\t' || nextUnit === "'" || nextUnit === '`') break;
        if (visibleSpaces && nextUnit === ' ') break;
        index += nextUnit.length;
      }
      const value = lineText.slice(start, index);
      pushSegment('text', start, index, value, {widthPx: widthOf(value)});
    }
    if (trail < lineText.length) {
      pushSegment('trailing', trail, lineText.length, lineText.slice(trail), {widthPx: 0});
    }
    const firstIndentPx = lines.length === 0 ? Math.max(0, Number(layout.firstIndentPx) || 0) : 0;
    lines.push({
      lineIndex: lines.length,
      sourceLine: entry.line,
      from: entry.from, to: entry.to,
      text: lineText,
      segments,
      widthPx,
      heightPx: lineHeightPx,
      ascentPx: lineHeightPx * 0.75,
      topPx,
      indentPx: firstIndentPx,
      continuation: false, breakBefore: false,
      lineNumber: entry.line, visibleNumber: null,
      overfull: lineWidthPx > 0 && widthPx > lineWidthPx + 0.01,
      trimmed: [], prebreakNodes: [], postbreakNodes: [],
      prebreakWidthPx: 0, postbreakWidthPx: 0,
      firstIndentPx,
    });
    topPx += lineHeightPx;
  }
  return {
    kind: 'verbatim',
    lineWidthPx, lineHeightPx, fontSizePx,
    baseWidthPx: widthOf('M'),
    lines,
    heightPx: lines.length * lineHeightPx,
    firstIndentPx: Math.max(0, Number(layout.firstIndentPx) || 0),
    marginTopPx: Math.max(0, Number(layout.marginTopPx) || 0),
    marginBottomPx: Math.max(0, Number(layout.marginBottomPx) || 0),
    frame: 'none',
    frameParts: {top: false, bottom: false, left: false, right: false, shadow: false},
    framesepPx: 0, framerulePx: 0, rulesepPx: 0, numbersepPx: 0,
    background: null, numbers: 'none', numberStyle: null,
    showspaces: visibleSpaces, showtabs: false,
    caption: null,
  };
}
export function layoutAllttLineBoxes(profile, {lineWidthPx = 0, measure = null} = {}) {
  const layout = profile?.layout ?? {};
  const pxPerPt = 96 / 72.27;
  const fontSizePt = Number(layout.fontSizePt ?? 10);
  const baselinePt = Number(layout.baselinePt ?? fontSizePt * 1.2);
  const fontSizePx = fontSizePt * pxPerPt;
  const lineHeightPx = baselinePt * pxPerPt;
  const baseWidthPx = 0.525 * fontSizePx;
  const styleForRun = run => {
    const style = run.style ?? {};
    return {
      fontStyle: style.shape === 'italic' || style.shape === 'slanted' ? 'italic' : 'normal',
      fontWeight: style.weight === 'bold' ? '700' : '400',
      fontSize: ((style.sizePt ?? fontSizePt) * pxPerPt) + 'px',
      fontFamily: style.family === 'mono' ? 'Latin Modern Mono'
        : style.family === 'sans' ? 'Latin Modern Sans' : 'Latin Modern Roman',
    };
  };
  const widthOfRun = run => {
    if (measure) {
      try { return Math.max(0, Number(measure(run.text ?? '', styleForRun(run))) || 0); } catch {}
    }
    if (run.math) return Math.min(4, Math.max(0.5, String(run.text ?? '').length * 0.5)) * fontSizePx;
    return Array.from(String(run.text ?? '')).reduce((sum, char) =>
      sum + (/[\u2e80-\u9fff\uf900-\ufaff\uac00-\ud7af]/u.test(char) ? fontSizePx : baseWidthPx), 0);
  };
  const lines = [];
  let topPx = 0;
  for (const [blockIndex, block] of (profile.blocks ?? []).entries()) {
    if (block.kind === 'paragraph') {
      const segments = (block.runs ?? []).map(run => ({
        ...run, kind: run.break ? 'break' : run.math ? 'math' : 'text', widthPx: widthOfRun(run),
      }));
      const widthPx = segments.reduce((sum, segment) => sum + segment.widthPx, 0);
      lines.push({
        lineIndex: lines.length, blockIndex,
        sourceLine: lines.length + 1, from: 0, to: widthPx,
        text: block.text ?? '', segments, widthPx,
        heightPx: lineHeightPx, ascentPx: lineHeightPx * 0.75, topPx,
        indentPx: 0, continuation: false, breakBefore: false,
        lineNumber: lines.length + 1, visibleNumber: null,
        overfull: lineWidthPx > 0 && widthPx > lineWidthPx + 0.01,
        trimmed: [], prebreakNodes: [], postbreakNodes: [],
        prebreakWidthPx: 0, postbreakWidthPx: 0, kind: 'paragraph',
      });
      topPx += lineHeightPx;
    } else if (block.kind === 'math') {
      const heightPx = Math.max(lineHeightPx * 2, fontSizePx * 2);
      lines.push({
        lineIndex: lines.length, blockIndex,
        sourceLine: lines.length + 1, from: 0, to: heightPx,
        text: block.latex ?? '', segments: [], widthPx: lineWidthPx * 0.6,
        heightPx, ascentPx: heightPx * 0.5, topPx,
        indentPx: 0, continuation: false, breakBefore: false,
        lineNumber: lines.length + 1, visibleNumber: null,
        overfull: false, trimmed: [], prebreakNodes: [], postbreakNodes: [],
        prebreakWidthPx: 0, postbreakWidthPx: 0, kind: 'math',
      });
      topPx += heightPx;
    } else if (block.kind === 'block') {
      lines.push({
        lineIndex: lines.length, blockIndex,
        sourceLine: lines.length + 1, from: 0, to: lineHeightPx,
        text: '', segments: [], widthPx: 0,
        heightPx: lineHeightPx, ascentPx: lineHeightPx * 0.75, topPx,
        indentPx: 0, continuation: false, breakBefore: false,
        lineNumber: lines.length + 1, visibleNumber: null,
        overfull: false, trimmed: [], prebreakNodes: [], postbreakNodes: [],
        prebreakWidthPx: 0, postbreakWidthPx: 0, kind: 'block',
      });
      topPx += lineHeightPx;
    }
  }
  return {
    kind: 'alltt', lineWidthPx, lineHeightPx, fontSizePx, baseWidthPx,
    lines, heightPx: topPx,
    frame: 'none',
    frameParts: {top: false, bottom: false, left: false, right: false, shadow: false},
    framesepPx: 0, framerulePx: 0, rulesepPx: 0, numbersepPx: 0,
    background: null, numbers: 'none', numberStyle: null,
    caption: null,
  };
}
export function layoutLiteralLineBoxes(profile, {lineWidthPx = 0, measure = null, captionNumber = 1} = {}) {
  if (!profile) return null;
  if (profile.kind === 'fancyvrb')
    return layoutFancyvrbLineBoxes(profile, {lineWidthPx, measure});
  if (profile.kind === 'lstlisting')
    return layoutListingLineBoxes(profile, {lineWidthPx, measure, captionNumber});
  if (profile.kind === 'verbatim')
    return layoutVerbatimLineBoxes(profile, {lineWidthPx, measure});
  if (profile.kind === 'alltt')
    return layoutAllttLineBoxes(profile, {lineWidthPx, measure});
  return null;
}
const literalBoxRegistry = new WeakMap();
export function literalLineBoxFor(element, doc = null) {
  const entry = literalBoxRegistry.get(element);
  if (!entry) return null;
  if (doc && entry.doc && entry.doc !== doc) return null;
  return entry;
}

// lettrine's parshape: the initial occupies the left of the first `lines`
// baselines, then the indentation grows by `slope` before a final full-width
// line. Lengths resolve against the paragraph em; the initial's width is
// measured with its scaled font so the first-line indent matches the box.
export function lettrineParshape(meta, defaults = {}, {measure, font, em = 16, baseline = em * 1.2} = {}) {
  if (!meta || !measure || !font) return null;
  const options = {...defaults, ...(meta.options ?? {})};
  const lines = Number.isInteger(options.lines) && options.lines > 0 ? options.lines : 2;
  const depth = Number.isInteger(options.depth) && options.depth > 0 ? options.depth : 0;
  const lhang = Number.isFinite(options.lhang) ? options.lhang : 0;
  const loversize = Number.isFinite(options.loversize) ? options.loversize : 0;
  const lraise = Number.isFinite(options.lraise) ? options.lraise : 0;
  const lengthPx = value => {
    const px = wrapWidthPx(value, 0, {em, ex: em * .43});
    return Number.isFinite(px) ? px : 0;
  };
  const findent = lengthPx(options.findent ?? '0pt');
  const nindent = lengthPx(options.nindent ?? '0.5em');
  const slope = lengthPx(options.slope ?? '0pt');
  const target = Math.max(baseline, lines * baseline);
  const capFontSize = Math.max(em, target * (1 + loversize) / .7);
  const capWidth = measure(meta.initial ?? '', {...font, fontStyle: 'normal', fontSize: capFontSize + 'px'});
  const shaped = lines + 1 + depth;
  const firstIndent = capWidth * (1 - lhang) + findent;
  const indentAt = line => line === 0 ? firstIndent
    : line < shaped - 1 ? firstIndent + nindent + (line - 1) * slope : 0;
  return {initial:meta.initial ?? '', lines, depth, shaped, capFontSize, capWidth,
    firstIndent, lhang, lraise, findent, nindent, slope, indentAt,
    widthAt:(lineWidth, line = 0) => lineWidth - indentAt(line)};
}

function elementTranslateY(element){
  const value=getComputedStyle(element).translate;
  if(!value||value==='none')return 0;
  const parts=value.match(/-?(?:\d+\.?\d*|\.\d+)(?:px)?/g)??[];
  return parts.length>1?Number.parseFloat(parts[1])||0:0;
}
const metricCache=new Map();
const ascentCache=new Map();
// MathLive renders TeX's medmuskip/thickmuskip as fixed glue, so a justified
// line must resize those registers too instead of only clipping the wrapper.
const mathSpacing=new WeakMap();
const mathFieldBaseMargins=new WeakMap();
function constrainMathDescent(field,item,descent){
  if(!field||item.mathFieldDepth==null)return;
  if(item.mathFieldDepth<=descent+.05){if(field.style.marginBottom)field.style.removeProperty('margin-bottom');return;}
  const fontSize=parseFloat(getComputedStyle(field).fontSize)||0;
  let cached=mathFieldBaseMargins.get(field);
  if(!cached||cached.fontSize!==fontSize){
    field.style.removeProperty('margin-bottom');
    cached={fontSize,base:parseFloat(getComputedStyle(field).marginBottom)||0};
    mathFieldBaseMargins.set(field,cached);
  }
  const desired=descent-item.mathFieldDepth;
  if(desired<cached.base-.05)field.style.marginBottom=desired.toFixed(2)+'px';
  else field.style.removeProperty('margin-bottom');
}
function resizeMathSpacing(field,ratio){
  if(!field?._mathfield||mathSpacing.get(field)===ratio)return;
  // Zero-ratio fields keep MathLive's own TeX defaults unless a previous line stretched them.
  if(ratio===0&&!mathSpacing.has(field))return;
  mathSpacing.set(field,ratio);
  field.registers.medmuskip={glue:{dimension:Math.max(0,4+ratio*(ratio<0?4:2)),unit:'mu'}};
  field.registers.thickmuskip={glue:{dimension:5*(1+Math.max(0,ratio)),unit:'mu'}};
}
// XeTeX SimSun sidebearings at 12pt, normalized to em.
const simsunPunctuation={
  '（':{left:6.796875/12,right:0,leftShrink:5.0625/12,rightShrink:0},
  '，':{left:0,right:8.671875/12,leftShrink:0,rightShrink:7.21875/12},
  '）':{left:0,right:6.796875/12,leftShrink:0,rightShrink:5.0625/12},
  '。':{left:0,right:7.734375/12,leftShrink:0,rightShrink:6.09375/12},
  '“':{left:5.625/12,right:0,leftShrink:3.984375/12,rightShrink:0},
  '”':{left:0,right:5.8125/12,leftShrink:0,rightShrink:4.21875/12},
};
if(typeof document!=='undefined'){document.fonts?.addEventListener('loadingdone',()=>{metricCache.clear();ascentCache.clear();});document.fonts?.ready.then(()=>{metricCache.clear();ascentCache.clear();});}
// Glyph ink, the box TeX uses for a line's height and depth (hbox H/D).
// Measured at 1000px and scaled: canvas rounds bbox values to whole pixels, and
// a rounded ascent is a 0.3px error on every sized line.
export function inkMetrics(text,{fontStyle,fontWeight,fontSize,fontFamily}){
  if(!context)return null;
  const size=parseFloat(fontSize)||16,key='ink|'+fontStyle+fontWeight+size+fontFamily+'|'+text;
  if(metricCache.has(key))return metricCache.get(key);
  const scale=size/1000;
  context.font=[fontStyle,fontWeight,'1000px',fontFamily].join(' ');
  const measured=context.measureText(text);
  const box={a:measured.actualBoundingBoxAscent*scale,d:measured.actualBoundingBoxDescent*scale};
  if(metricCache.size>10000)metricCache.clear();metricCache.set(key,box);return box;
}
// The ascent the browser actually lays out for a body-font line. Chrome rounds
// the used font ascent to whole pixels, so canvas metrics cannot predict it.
function naturalLineAscent(element,probe){
  const style=getComputedStyle(element);
  const key=[style.fontFamily,style.fontStyle,style.fontWeight,style.fontSize,style.lineHeight,probe].join('|');
  if(ascentCache.has(key))return ascentCache.get(key);
  const line=document.createElement('span'),baseline=document.createElement('i');
  line.style.cssText='position:fixed;visibility:hidden;white-space:pre;top:0;left:0;';
  for(const prop of ['fontFamily','fontStyle','fontSize','fontWeight','lineHeight'])line.style[prop]=style[prop];
  baseline.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
  line.append(document.createTextNode(probe),baseline);
  document.body.append(line);
  const ascent=baseline.getBoundingClientRect().top-line.getBoundingClientRect().top;
  line.remove();
  if(ascentCache.size>200)ascentCache.clear();
  ascentCache.set(key,ascent);
  return ascent;
}
function prepareTokens(editor,node,start,element,options,profile,metric,lineWidth,computed=getComputedStyle(element),zoom=layoutScale(element.closest('.document-page'))){
  const runs=[],atoms=new Map();let text='';
  const style=fontMeasurementStyle(computed);
  const smallTable=profile.engine==='xelatex'&&!options.mathFont&&element.closest('table[data-table-font-size="small"]');
  const styles=new Map([[element,style]]);
  node.forEach((child,offset)=>{
    const from=start+1+offset;
    if(child.isText){
      // domAtPos at a child's first position is a boundary and returns the
      // block plus a child offset, not the child's own rendered node. Descend
      // to that node (skipping the widget spans our decorations insert) so a
      // sized run measures with its own font instead of the block's.
      const breakable=child.marks?.some(mark=>mark.type.name==='breakableWord');
      const latexStack=child.marks?.find(mark=>mark.type.name==='latexStyle')?.attrs?.stack??[];
      const noHyphens=latexStack.some(entry=>entry?.noHyphenate);
      const hyphenBreak=latexStack.some(entry=>entry?.command==='hyp');
      const atCommand=latexStack.some(entry=>entry?.command==='at');
      const letterSpacing=latexStack.find(entry=>entry?.letterSpacing)?.letterSpacing??null;
      const lettrine=latexStack.find(entry=>entry?.command==='lettrine')?.lettrine??null;
      const align=latexStack.find(entry=>entry?.align)?.align??null;
      const xe=profile.engine==='xelatex';
      const logo=xe?child.marks?.find(mark=>mark.type.name==='textCommand')?.attrs?.name:null;
      const repeatedLogo=(logo==='LaTeX'||logo==='TeX')&&Number.isInteger(child.text.length/logo.length)&&child.text===logo.repeat(child.text.length/logo.length)?logo:null;
      const point=editor.view.domAtPos(from,xe||breakable?1:0);let dom=point.node;
      if(xe&&dom.nodeType===1){let rendered=dom.childNodes[point.offset];while(rendered?.nodeType===1&&rendered.classList?.contains('ProseMirror-widget'))rendered=rendered.nextSibling;if(rendered)dom=rendered;}
      if(dom.nodeType===3)dom=dom.parentElement;
      const owner=dom.closest('.tex-word-glue,.tex-cjk-punctuation,.tex-quote-ligature')?.parentElement??dom;
      if(!styles.has(owner))styles.set(owner,fontMeasurementStyle(getComputedStyle(owner)));
      const runStyle=styles.get(owner);
      runs.push({from:text.length,to:text.length+child.text.length,breakable,explicitSpace:child.marks?.some(mark=>mark.type.name==='typedSpace'||mark.type.name==='textCommand'&&mark.attrs.name==='space'),style:runStyle,noHyphens:noHyphens||Boolean(repeatedLogo),logo:repeatedLogo,logoScriptSize:parseFloat(getComputedStyle(owner).getPropertyValue('--tex-script-size')),hyphenBreak,atCommand,letterSpacing,lettrine,align,italic:/italic|oblique/.test(runStyle?.fontStyle??'')});text+=child.text;
    }else if(child.type.name==='hardBreak'){text+='\n';}
    else if(child.isInline){
      const dom=editor.view.nodeDOM(from),math=child.type.name==='math';
      // The live source editor is a full-width child of the atom. Only its
      // printed label participates in TeX line breaking.
      const ink=child.type.name==='rawInline'
        ? dom?.querySelector('[data-lua-document] [data-proof-ready] > .lua-atom-proof')??dom?.querySelector('[data-raw-inline-label]')??dom
        : dom;
      const mathLayout=profile.engine==='xelatex'&&math&&!(options.cjkMath&&containsCjk(child.attrs.latex))
        ?xeMathLayout12(child.attrs.latex,parseFloat(style.fontSize),options.mathFont):null;
      let mathInk=null;
      if(profile.engine==='xelatex'&&math){
        const field=dom?.querySelector?.('math-field');
        const root=field?.shadowRoot;
        const strut=root?.querySelector('.ML__strut'),strutBottom=root?.querySelector('.ML__strut--bottom');
        if(field&&strut&&strutBottom){
          const s=strut.getBoundingClientRect(),b=strutBottom.getBoundingClientRect(),f=field.getBoundingClientRect();
          const baseline=s.bottom,asc=(baseline-s.top)/zoom;
          // shortcut: MathLive strut heights approximate TeX fraction boxes (~2px on deep \frac/\dfrac); upgrade when TeX math vbox metrics exist.
          if(asc>0)mathInk={mathAsc:asc,mathDesc:Math.max(0,(b.bottom-baseline)/zoom),mathFieldDepth:Math.max(0,(f.bottom-baseline)/zoom)};
        }
      }
      atoms.set(text.length,{from,kind:child.type.name,simpleMath:math&&/^[A-Za-z0-9]$/.test(child.attrs.latex),size:child.nodeSize,
        smallMath:smallTable&&math?child.attrs.latex:null,
        width:ink?.getBoundingClientRect().width??0,mathWidth:mathLayout?.width??null,mathStretch:mathLayout?.stretch??0,mathShrink:mathLayout?.shrink??0,...(mathInk??{})});
      text+='\ufffc'.repeat(child.nodeSize);
    }
  });
  // Runs are sorted and disjoint. A word split by a mark can span several.
  const firstRun=offset=>{
    let low=0,high=runs.length;
    while(low<high){
      const mid=(low+high)>>>1;
      if(runs[mid].to<=offset)low=mid+1;else high=mid;
    }
    return low;
  };
  const runAt=offset=>{
    const run=runs[firstRun(offset)];
    return run && run.from<=offset && offset<run.to ? run : null;
  };
  const styleAt=offset=>runAt(offset)?.style??style;
  const chinese=containsCjk(text),baseline=options.baselineSkipPx??(parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.2);
  const cjkFamily=(node.type.name==='heading'&&computed.getPropertyValue('--tex-heading-cjk-family'))||computed.getPropertyValue('--tex-cjk-font-family')||profile.cjk?.family||'FandolSong';
  const em=parseFloat(style.fontSize)||16;
  const cjkContext={em,ccwd:em,baselineskip:baseline};
  const ziju=zijuFraction(options.ziju,cjkContext);
  const punctStyle=resolvePunctuationStyle(options.punctStyle,options.punctOverrides,options.rubberPunctSkip);
  const calibratedFont=/FandolSong/i.test(cjkFamily);
  const cjkChar=options.cjkClassify?value=>{const type=options.cjkClassify(value);return type==='CJK'||type==='HangulJamo';}:isCjk;
  const pieces=textPieces(text,runs,metric);
  // LuaTeX-ja's jcharwidowpenalty applies before the last ideograph,
  // even when the paragraph ends with closing punctuation.
  const lastHan=metric?pieces.findLastIndex(piece=>/^\p{Script=Han}$/u.test(piece[0])):-1;
  const lastContent=options.checkSingle?pieces.findLastIndex(piece=>/\S/u.test(piece[0])):-1;
  return shapeTokens;

  function shapeTokens(measure){
    const width=(value,offset)=>{
      const end=offset+value.length;
      let result=0;
      for(let i=firstRun(offset);i<runs.length && runs[i].from<end;i++){
        const run=runs[i],from=Math.max(offset,run.from),to=Math.min(end,run.to);
        result+=measure(value.slice(from-offset,to-offset),run.style);
      }
      return result;
    };
    const items=[];const emit=item=>{
      if(profile.engine==='xelatex'&&item.type==='box'&&context&&item.mathWidth==null){
        const offset=item.from-start-1,raw=text.slice(offset,offset+(item.to-item.from));
        const ink=raw&&!raw.includes('\ufffc')?inkMetrics(item.quoteLigature??raw,styleAt(offset)):null;
        if(ink){item.inkAsc=ink.a;item.inkDesc=ink.d;}
      }
      items.push(item);
    };let spaceFactor=1000;
    const updateFactor=character=>{const code=/[A-Z]/.test(character)?999:/[.!?]/.test(character)?3000:character===':'?2000:character===';'?1500:character===','?1250:/[)\]\"']/.test(character)?0:1000;if(code)spaceFactor=code>1000&&spaceFactor<1000?1000:code;};
    const cjkCjkGlue=(localEm,localStyle)=>{
      const context={linewidth:options.linewidthPx??0,ccwd:localEm,linestretch:options.linestretch,ziju,parindent:options.parindentPx??0,baselineskip:baseline,linespread:options.linespread??1,glueTouched:options.cjkGlueTouched};
      const glue=options.ctex?ctexCjkGlue(context):null;
      return glue??evaluateCjkGlue(options.cjkGlue,{space:measure(' ',localStyle),em:localEm,ccwd:localEm,baselineskip:baseline,zijuPx:ziju*localEm});
    };
    for(let n=0;n<pieces.length;n++){
      const match=pieces[n],value=match[0],at=match.index,from=start+1+at,local=styleAt(at);
      const run=runAt(at);
      const em = parseFloat(local.fontSize);
      const symbol = piece => atoms.get(piece?.index)?.kind === 'math' ? '$x$' : piece?.[0];
      if (metric && n > 0) {
        const boundary = profile.cjk.boundary(metric, symbol(pieces[n-1]), symbol(match), em, lineWidth);
        if (boundary) {
          const {cost, ...glue} = boundary;
          const penalty=cost+(n===lastHan?500:0);
          if (penalty) emit({type:'penalty', width:0, cost:penalty, from, to:from});
          emit({type:'glue', ...glue, from, to:from, cjk:true});
        }
      }
      if(value==='\ufffc'){
        const atom=atoms.get(at);
        if(atom){
          const smallWidth=atom.smallMath?xeSmallMathUnitWidth(atom.smallMath,em,unit=>measure(unit,local)):null;
          const mathWidth=smallWidth??atom.mathWidth;
          emit({type:'box',width:mathWidth??atom.width/zoom,stretch:atom.mathStretch,shrink:atom.mathShrink,
            from,to:from+atom.size,simpleMath:metric&&atom.simpleMath,mathWidth,smallWidth,
            ...(atom.mathAsc!==undefined?{inkAsc:atom.mathAsc,inkDesc:atom.mathDesc,mathFieldDepth:atom.mathFieldDepth}:{})});
        }
        if(profile.engine==='xelatex'&&atom?.kind==='math')spaceFactor=1000;
        if(!metric&&atom?.kind==='math'&&cjkChar(pieces[n+1]?.[0]??'')){
          const localEm=parseFloat(local.fontSize)||em;
          const glue=evaluateCjkGlue(options.cjkEcGlue,{space:measure(' ',local),em:localEm,ccwd:localEm,baselineskip:baseline,zijuPx:ziju*localEm});
          if(glue.width||glue.stretch||glue.shrink){if(profile.engine==='xelatex'?options.cjkEcGlueTouched&&options.cjkEcGlue.tie:!options.ctex||options.cjkEcGlueTouched)emit({type:'penalty',width:0,cost:10000,from:from+atom.size,to:from+atom.size});emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from:from+atom.size,to:from+atom.size,cjk:true});}
        }
        continue;
      }
      if(value==='\n'){emit({type:'glue',width:0,stretch:1e10,shrink:0,from,to:from});emit({type:'penalty',width:0,cost:-10000,from:from+1,to:from+1,forced:true});continue;}
      if(value==='\u00a0'){
        const space=measure(' ',local),localEm=parseFloat(local.fontSize)||em,skip=options.spaceSkip;
        const factor=options.frenchSpacing?1:spaceFactor/1000;
        const extra=spaceFactor>=2000&&!options.frenchSpacing;
        emit({type:'penalty',width:0,cost:10000,from,to:from});
        emit({type:'glue',...interwordGlue({space,em:localEm,skip,factor,extra,profile}),from,to:from+1,spaceWidth:measure(value,local)});
        continue;
      }
      if(profile.engine==='xelatex'&&value==='\u2009'){
        emit({type:'penalty',width:0,cost:10000,from,to:from});
        emit({type:'glue',width:em/6,stretch:0,shrink:0,from,to:from+1});
        continue;
      }
      if(/^\s+$/u.test(value)&&value!=='\u00a0'){
        const previousToken=pieces[n-1]?.[0]??'',nextToken=pieces[n+1]?.[0]??'',localEm=parseFloat(local.fontSize)||em;
        if(profile.engine==='xelatex'&&(!previousToken||previousToken==='\n'))continue;
        const previousCjk=cjkChar(previousToken),nextCjk=cjkChar(nextToken);
        const betweenCjk=!match.explicitSpace&&previousCjk&&nextCjk;
        // Only a CJK provider interprets CJKspace=false.
        if(options.enabled&&betweenCjk&&!options.cjkSpace){
          const glue=cjkCjkGlue(localEm,local);
          emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from,to:from+value.length,spaceWidth:measure(' ',local),cjk:true});
          continue;
        }
        // xCJKecglue replaces spaces at CJK boundaries with the non-breaking ecglue.
        if(!match.explicitSpace&&options.xCJKecGlue&&(previousCjk||nextCjk)){
          const glue=evaluateCjkGlue(options.cjkEcGlue,{space:measure(' ',local),em:localEm,ccwd:localEm,baselineskip:baseline,zijuPx:ziju*localEm});
          if(glue.width||glue.stretch||glue.shrink){emit({type:'penalty',width:0,cost:10000,from,to:from});emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from,to:from+value.length,spaceWidth:measure(' ',local),cjk:true});continue;}
        }
        const space=measure(' ',local),skip=options.spaceSkip;
        const factor = options.frenchSpacing ? 1 : spaceFactor / 1000;
        const extra = spaceFactor >= 2000 && !options.frenchSpacing;
        emit({type:'glue', ...interwordGlue({space, em:localEm, skip, factor, extra, profile}), from, to:from+value.length,spaceWidth:space,
          explicitSpace:match.explicitSpace,naturalSpace:betweenCjk&&!options.enabled&&value===' '});
        continue;
      }
      const jfmBox = metric && profile.cjk.box(metric, value, em);
      if(match.breakable){
        // The source wrapper separates whole graphemes. Its two opposite
        // glues cancel unless TeX takes the break, leaving 1em at line end.
        const to=from+value.length;
        emit({type:'box',width:measure(value,local),from,to});
        if(match.breakAfter)emit({type:'penalty',width:0,breakStretch:em,cost:0,from:to,to});
      } else if (jfmBox) {
        const font = [local.fontStyle,local.fontWeight,local.fontSize,cjkFamily].join(' ');
        const before = -jfmBox.offset;
        const after = measure(value,local,font) - jfmBox.width - before;
        emit({type:'box',width:jfmBox.width,from,to:from+value.length,punctuation:true,before,after,font});
      } else if(!metric&&chinese&&isCjkPunctuation(value)){
        const font=[local.fontStyle,local.fontWeight,local.fontSize,cjkFamily].join(' ');context.font=font;
        const metrics=context.measureText(value),localEm=parseFloat(local.fontSize),weight=Number(local.fontWeight)>=600?'bold':'regular';
        const calibrated=options.punctuationMetrics?.[value]??(calibratedFont?fandolPunctuation[weight][value]:/SimSun/i.test(cjkFamily)?simsunPunctuation[value]:null);
        const {before,after,boxWidth}=punctuationMetrics({character:value,style:punctStyle,calibrated,metrics,em:localEm,opening:isOpening(value),closing:isClosing(value)});
        const punctRatio=isMiddlePunct(value)?punctStyle.mixedPunctRatio:punctStyle.fixedPunctRatio;
        const beforeShrink=calibrated?.leftShrink==null?Math.min(localEm/2,before):calibrated.leftShrink*localEm*punctRatio;
        const afterShrink=calibrated?.rightShrink==null?Math.min(localEm/2,after):calibrated.rightShrink*localEm*punctRatio;
        const previous=pieces[n-1]?.[0];
        const previousPunct=isCjkPunctuation(previous??'');
        const rules=punctuationBreakRules(value,{previous:previous??'',allowBreakBetweenPuncts:options.allowBreakBetweenPuncts});
        const calibratedPair=previousPunct?(options.punctuationPairs?.[previous+value]??(calibratedFont?fandolPairs[weight][previous+value]:null)):null;
        const kern=pairKerning(calibratedPair,punctStyle);
        if(kern){
          let restoredAfter=0;
          while(items.at(-1)?.type==='glue'&&items.at(-1).from===from){
            const removed=items.pop();
            if(options.punctuationPairs?.[previous+value])restoredAfter+=removed.width;
          }
          if(restoredAfter&&items.at(-1)?.punctuation){
            items.at(-1).width+=restoredAfter;
            items.at(-1).after=0;
          }
          emit({type:'penalty',width:0,cost:10000,from,to:from});
          emit({type:'glue',width:kern.width*localEm,stretch:kern.stretch*localEm,shrink:kern.shrink*localEm,from,to:from,cjk:true});
        }else if(n>0&&previous!=='\n'&&rules.noBreakBefore){
          emit({type:'penalty',width:0,cost:10000,from,to:from});
        }
        if(before&&!kern&&n>0&&previous!=='\n')emit({type:'glue',width:before,stretch:0,shrink:beforeShrink,from,to:from,cjk:true});
        emit({type:'box',width:boxWidth,from,to:from+value.length,punctuation:true,before,after,font,checkFullRight:Boolean(options.checkFullRight)});
        if(after)emit({type:'glue',width:after,stretch:0,shrink:afterShrink,from:from+value.length,to:from+value.length,cjk:true});
        // 行尾禁则: an opening punctuation may not end a line.
        if(rules.noBreakAfter&&pieces[n+1]&&!/^\s*$/.test(pieces[n+1][0]))emit({type:'penalty',width:0,cost:10000,from:from+value.length,to:from+value.length});
      }else if(run?.logo){
        const script={...local,fontSize:(run.logoScriptSize||em*.7)+'px'};
        const advance=run.logo==='LaTeX'
          ?measure('L',local)-.36*em+measure('A',script)-.15*em+
            measure('T',local)-.1667*em+measure('E',local)-.125*em+measure('X',local)
          :measure('T',local)-.1667*em+measure('E',local)-.125*em+measure('X',local);
        emit({type:'box',width:advance,from,to:from+value.length,logo:run.logo});
      }else if(options.hyphenation!=='none'&&!run?.noHyphens&&/^[A-Za-z]{5,}$/.test(value)){
        const exception=options.exceptions.get(value.toLowerCase());
        const parts=exception?exception.map((part,i)=>value.slice(exception.slice(0,i).join('').length,exception.slice(0,i+1).join('').length)):profile.englishHyphenation(value,{leftMin:options.leftHyphenMin,rightMin:options.rightHyphenMin});let position=0;
        for(let i=0;i<parts.length;i++){
          const part=parts[i];emit({type:'box',width:width(value.slice(0,position+part.length),at)-width(value.slice(0,position),at),from:from+position,to:from+position+part.length});position+=part.length;
          if(i<parts.length-1&&position>=options.leftHyphenMin&&value.length-position>=options.rightHyphenMin)emit({type:'penalty',width:measure('-',styleAt(at+position)),cost:options.hyphenPenalty,hyphen:true,from:from+position,to:from+position});
        }
      }else if(!metric&&(value==='``'||value==="''"||value==='`'||value==="'")){
        const glyph={'``':'“',"''":'”','`':'‘',"'":'’'}[value];
        emit({type:'box',width:measure(glyph,local),from,to:from+value.length,quoteLigature:glyph,
          font:[local.fontStyle,local.fontWeight,local.fontSize,local.fontFamily].join(' ')});
      }else if(!metric&&(value==='--'||value==='---')){
        const glyph=value==='--'?'–':'—';
        emit({type:'box',width:measure(glyph,local),from,to:from+value.length,quoteLigature:glyph,
          font:[local.fontStyle,local.fontWeight,local.fontSize,local.fontFamily].join(' ')});
        emit({type:'penalty',width:0,cost:0,from:from+value.length,to:from+value.length});
      }else {
        const embrac=options.inlinePackages?.embrac;
        const bracket=embrac?.loaded&&/italic|oblique/.test(local.fontStyle)?embrac.brackets[value]:null;
        if(bracket){
          // embrac keeps the bracket upright and inserts the documented kerns
          // on both sides. CJK punctuation is handled by the branches above and
          // is never rewritten here.
          const opening=value==='('||value==='[';
          const before=(opening?bracket.outer:bracket.inner)*em;
          const after=(opening?bracket.inner:bracket.outer)*em;
          const upright={...local,fontStyle:'normal'};
          if(before)emit({type:'glue',width:before,stretch:0,shrink:0,from,to:from});
          emit({type:'penalty',width:0,cost:10000,from,to:from});
          emit({type:'box',width:measure(value,upright),from,to:from+value.length});
          if(after)emit({type:'glue',width:after,stretch:0,shrink:0,from:from+value.length,to:from+value.length});
          const next=pieces[n+1]?.[0];
          if(opening||next&&!/^\s+$/u.test(next))emit({type:'penalty',width:0,cost:10000,from:from+value.length,to:from+value.length});
        }else{
          const previous = pieces[n-1]?.[0];
          // Keep the kern across the word/punctuation token boundary (e.g. y.).
          // The browser shapes both characters in the same uninterrupted run.
          const advance = profile.engine === 'lualatex' && /^[A-Za-z]+$/.test(previous ?? '') && /^[.,:;!?]$/.test(value)
            ? width(previous + value, at-previous.length) - width(previous, at-previous.length) : width(value,at);
          emit({type:'box',width:advance,from,to:from+value.length});
        }
        if(isUnicodeLatex(profile.engine)&&value==='-')emit({type:'penalty',width:0,
          cost:options.hyphenationDisabled?10000:(options.exHyphenPenalty??50),
          hyphen:true,explicit:true,from:from+value.length,to:from+value.length});
        // hyphenat's \hyp keeps the visible '-' and adds a discretionary break
        // after it. A zero-cost penalty is exactly an allowed break with no
        // inserted hyphen glyph.
        if(run?.hyphenBreak)emit({type:'penalty',width:0,cost:0,from:from+value.length,to:from+value.length});
      }
      if(profile.engine==='xelatex'&&run?.atCommand)spaceFactor=1000;
      updateFactor(value.at(-1));
      const next=pieces[n+1]?.[0];
      if(!metric&&next&&!(isCjkPunctuation(value)&&isCjkPunctuation(next))&&value!=='\u00a0'&&next!=='\u00a0'&&!/\s/.test(next)&&!isClosing(next)&&!isOpening(value)&&(cjkChar(value)||cjkChar(next)||isCjkPunctuation(value)||isCjkPunctuation(next))){
        const localEm=parseFloat(local.fontSize)||em;
        const valueCjk=cjkChar(value),nextCjk=cjkChar(next);
        const nextMath=atoms.get(pieces[n+1]?.index)?.kind==='math';
        const nextRef=atoms.get(pieces[n+1]?.index)?.kind==='ref';
        const refOutgoing=atoms.get(at)?.kind==='ref';
        const mixed=(valueCjk&&(/^[A-Za-z0-9]/.test(next)||nextMath||nextRef))||(/[A-Za-z0-9]$/.test(value)&&nextCjk);
        // A \ref is an hbox: xeCJK adds ecglue before it, but none after it.
        if(!refOutgoing&&valueCjk&&nextCjk){
          const glue=cjkCjkGlue(localEm,local);
          emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from:from+value.length,to:from+value.length,cjk:true});
          // CheckSingle: discourage the break that leaves one Han character alone.
          if(options.checkSingle&&n+2>lastContent)emit({type:'penalty',width:0,cost:10000,from:from+value.length,to:from+value.length});
        }else if(!refOutgoing&&mixed){
          const glue=evaluateCjkGlue(options.cjkEcGlue,{space:measure(' ',local),em:localEm,ccwd:localEm,baselineskip:baseline,zijuPx:ziju*localEm});
          // xeCJK declares its default ~ under expl3 syntax, where it is a
          // breakable space. Only an explicit user tie forbids a line break.
          const tie=profile.engine==='xelatex'?options.cjkEcGlueTouched&&options.cjkEcGlue.tie:!options.ctex||options.cjkEcGlueTouched;
          if(glue.width||glue.stretch||glue.shrink){if(tie)emit({type:'penalty',width:0,cost:10000,from:from+value.length,to:from+value.length});emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from:from+value.length,to:from+value.length,cjk:true});}
        }else if(!refOutgoing&&(valueCjk||isCjkPunctuation(value))&&(nextCjk||isCjkPunctuation(next))){
          const glue=cjkCjkGlue(localEm,local);
          emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from:from+value.length,to:from+value.length,cjk:true});
        }
      }
    }
    // TeX discards trailing glue, but the editor still has a caret stop on
    // each side of a literal source space. Preserve those DOM positions.
    const trailingSpaces=[];
    while(items.at(-1)?.type==='glue'){
      const glue=items.pop();
      if(glue.to>glue.from)trailingSpaces.push(glue);
    }
    const end=start+node.nodeSize-1;
    // \parfillskip limits the final line width. parskip's [parfill] leaves at
    // least 30pt before the infinite fill; the kernel/default parskip value is
    // a bare 0pt plus 1fil.
    const parfillskip=options.parfillskip?.width
      ?texDimension(options.parfillskip.width,parseFloat(style.fontSize)||16):0;
    emit({type:'glue',width:Number.isFinite(parfillskip)?parfillskip:0,stretch:1e10,shrink:0,from:end,to:end});emit({type:'penalty',width:0,cost:-10000,from:end,to:end});
    return {items,trailingSpaces,style,
      letterSpacingRuns:runs.filter(run=>run.letterSpacing&&run.to>run.from),
      italicRuns:runs.filter(run=>run.italic&&run.to>run.from),
      lettrine:runs.find(run=>run.lettrine&&!text.slice(0,run.from).trim())?.lettrine??null,
      declaredAlign:runs.find(run=>run.align)?.align??null};
  }
}
function layoutXeCaption(dom,options,profile,metric,fontMetrics,zoom=1){
  const {measure}=fontMetrics;
  const caption=dom.querySelector(':scope > figcaption');
  const captionText=caption?.querySelector(':scope > .document-caption-text');
  if(!captionText||dom.dataset.subfigure==='true')return;
  captionText.style.removeProperty('white-space');
  captionText.querySelectorAll('br[data-tex-caption-break],span[data-tex-caption-glue]').forEach(node=>node.remove());
  captionText.querySelectorAll('span[data-tex-caption-punctuation],span[data-tex-caption-word-glue],span[data-tex-caption-box]').forEach(span=>span.replaceWith(...span.childNodes));
  captionText.normalize();
  if(!containsCjk(captionText.textContent))return;
  const em=parseFloat(getComputedStyle(captionText).fontSize);
  if([...captionText.querySelectorAll('math-field')].some(field=>xeMathWidth12(field.value,em,options.mathFont)===null))return;
  const segments=[],textPositions=new Map(),mathPositions=new Map();
  let size=0;
  for(const child of [...captionText.childNodes]){
    if(child.nodeType===Node.TEXT_NODE){
      const offset=size;
      for(let index=0;index<=child.data.length;index++)textPositions.set(1+offset+index,{node:child,offset:index});
      segments.push({offset,size:child.data.length,text:child.data,node:child});
      size+=child.data.length;
    }else if(child.nodeName==='BR'){
      segments.push({offset:size,size:1,break:true,node:child});size++;
    }else if(child.nodeName==='MATH-FIELD'){
      mathPositions.set(1+size,child);
      segments.push({offset:size,size:1,math:true,node:child});size++;
    }
  }
  const virtualNode={
    type:{name:'caption'},nodeSize:size+2,
    forEach(callback){for(const segment of segments){
      if(segment.text!==undefined)callback({isText:true,text:segment.text,nodeSize:segment.size},segment.offset);
      else if(segment.math)callback({isText:false,isInline:true,type:{name:'math'},attrs:{latex:segment.node.value},nodeSize:1},segment.offset);
      else callback({isText:false,isInline:true,type:{name:'hardBreak'},nodeSize:1},segment.offset);
    }}
  };
  const virtualEditor={view:{
    domAtPos:position=>textPositions.get(position),
    nodeDOM:position=>mathPositions.get(position)
  }};
  const label=caption.querySelector(':scope > .document-caption-label');
  const numbered=caption.dataset.captionNumbered==='true';
  let labelCalibration=null,labelItems=[];
  if(numbered&&caption.dataset.captionName==='图'){
    const labelStyle=getComputedStyle(label),space=measure(' ',labelStyle);
    const glue=evaluateCjkGlue(options.cjkEcGlue,{space,em,ccwd:em,baselineskip:parseFloat(getComputedStyle(captionText).lineHeight)||em,zijuPx:0});
    const separator={width:5.216,stretch:3.91199,shrink:.652};
    const content=getComputedStyle(label,'::before').content.replace(/^(['"])(.*)\1$/, '$2');
    const suffix=/^图\s+(.+)$/.exec(content)?.[1]??'';
    labelCalibration={labelStyle,space,glue,separator};
    labelItems=[
      {type:'box',width:measure('图',labelStyle),label:true},
      {type:'penalty',width:0,cost:10000,label:true},
      {type:'glue',...glue,label:true,labelBoundary:true},
      {type:'box',width:measure(suffix,labelStyle),label:true},
      {type:'glue',width:separator.width*96/72.27,stretch:separator.stretch*96/72.27,shrink:separator.shrink*96/72.27,label:true,labelSeparator:true},
      {type:'penalty',width:0,cost:10000,label:true},
    ];
  }
  const baseWidth=caption.clientWidth;
  const indent=numbered&&!labelItems.length?(label.getBoundingClientRect().width/zoom+(parseFloat(getComputedStyle(label).marginRight)||0)):0;
  const captionOptions={...options,linewidthPx:baseWidth,parindentPx:indent};
  const cjkFamily=getComputedStyle(captionText).getPropertyValue('--tex-cjk-font-family')||profile.cjk?.family||'FandolSong';
  if(/SimSun/i.test(cjkFamily)){
    captionOptions.punctuationMetrics={
      '（':{left:6.796875/12,right:0,leftShrink:5.0625/12,rightShrink:0},
      '，':{left:0,right:8.671875/12,leftShrink:0,rightShrink:7.21875/12},
      '）':{left:0,right:6.796875/12,leftShrink:0,rightShrink:5.0625/12},
      '。':{left:0,right:7.734375/12,leftShrink:0,rightShrink:6.09375/12},
    };
    captionOptions.punctuationPairs={'）。':{width:-.5,stretch:.5,shrink:.703125/12}};
  }
  const {items:textItems}=fontMetrics.batch(prepareTokens(virtualEditor,virtualNode,0,captionText,captionOptions,profile,metric,baseWidth));
  const items=[...labelItems,...textItems];
  const optimizerOptions={...options,texFinalPass:profile.texFinalPass,emergencyStretch:options.emergency?texDimension(options.emergency,em):0};
  const plan=optimumParagraph(items,line=>baseWidth-(line===0?indent:0),optimizerOptions);
  if(!plan)return;
  if(labelCalibration){
    const {space,glue,separator}=labelCalibration,ratio=plan.lines[0].ratio,scale=ratio<0?'shrink':'stretch';
    label.style.wordSpacing=glue.width+ratio*glue[scale]-space+'px';
    if(caption.dataset.captionLabelsep==='colon')
      label.style.marginRight=(separator.width+ratio*separator[scale])*96/72.27+'px';
  }
  const pointAt=position=>{
    let offset=position-1;
    const visit=node=>{
      for(const child of node.childNodes){
        if(child.nodeType===Node.TEXT_NODE){
          if(offset<=child.data.length)return {node:child,offset};
          offset-=child.data.length;
        }else if(child.nodeName==='MATH-FIELD'||child.nodeName==='BR'){
          if(offset===0)return {node,offset:[...node.childNodes].indexOf(child)};
          offset--;
        }else{
          const found=visit(child);if(found)return found;
        }
      }
      return null;
    };
    return visit(captionText);
  };
  const operations=[];
  for(const [lineNumber,line] of plan.lines.entries()){
    const last=lineNumber===plan.lines.length-1;
    for(let index=line.start;index<line.end;index++){
      const item=items[index];
      if(item.label)continue;
      if(item.mathWidth!==null&&item.mathWidth!==undefined){
        const field=mathPositions.get(item.from);if(field)field.style.width=item.mathWidth+'px';
      }
      if(item.type==='box'&&!item.punctuation&&(item.mathWidth===null||item.mathWidth===undefined))operations.push({position:item.from,order:0,apply:()=>{
        const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
        const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
        if(!isCjk(range.toString()))return;
        const span=document.createElement('span');span.dataset.texCaptionBox='';
        span.style.cssText='display:inline-block;width:'+item.width+'px;text-indent:0';
        range.surroundContents(span);
      }});
      if(item.punctuation)operations.push({position:item.from,order:0,apply:()=>{
        const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
        const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
        const span=document.createElement('span');span.dataset.texCaptionPunctuation='';span.className='tex-cjk-punctuation';
        span.style.cssText='font:'+item.font+';line-height:inherit;margin-left:'+(-item.before)+'px;margin-right:'+(-item.after)+'px';
        range.surroundContents(span);
      }});
      if(item.type!=='glue'||item.stretch>=1e10)continue;
      const adjusted=item.width+line.ratio*(line.ratio<0?item.shrink:item.stretch);
      const size=item.cjk?adjusted:Math.max(0,adjusted);
      if(item.to>item.from){
        if(!size)continue;
        operations.push({position:item.from,order:1,apply:()=>{
          const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
          const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
          const span=document.createElement('span');span.dataset.texCaptionWordGlue='';span.className='tex-word-glue';
          span.style.cssText='white-space:pre;word-spacing:'+(size/(item.to-item.from)-(item.spaceWidth??measure(' ',getComputedStyle(captionText))))+'px;text-indent:0';
          range.surroundContents(span);
        }});
      }else if(size)operations.push({position:item.from,order:1,apply:()=>{
        const point=pointAt(item.from);if(!point)return;
        const span=document.createElement('span');span.dataset.texCaptionGlue='';span.className='tex-interchar-glue';span.contentEditable='false';span.setAttribute('aria-hidden','true');
        span.style.width=Math.max(0,size)+'px';if(size<0)span.style.marginLeft=size+'px';
        const range=document.createRange();range.setStart(point.node,point.offset);range.collapse(true);range.insertNode(span);
      }});
    }
    if(!last){
      const end=items[line.end];
      if(!end.forced)operations.push({position:end.to,order:1,apply:()=>{
        const point=pointAt(end.to);if(!point)return;
        const br=document.createElement('br');br.dataset.texCaptionBreak='';
        const range=document.createRange();range.setStart(point.node,point.offset);range.collapse(true);range.insertNode(br);
      }});
    }
  }
  operations.sort((a,b)=>b.position-a.position||a.order-b.order);
  for(const operation of operations)operation.apply();
  captionText.style.whiteSpace='nowrap';
}
function layoutXeTableCaption(caption,options,profile,metric,fontMetrics){
  const {measure}=fontMetrics;
  const captionText=caption.querySelector(':scope > .table-caption-text');
  if(!captionText)return;
  captionText.style.removeProperty('white-space');
  captionText.querySelectorAll('br[data-tex-caption-break],span[data-tex-caption-glue]').forEach(node=>node.remove());
  captionText.querySelectorAll('span[data-tex-caption-punctuation],span[data-tex-caption-word-glue],span[data-tex-caption-box]').forEach(span=>span.replaceWith(...span.childNodes));
  captionText.normalize();
  if(!containsCjk(captionText.textContent))return;
  const em=parseFloat(getComputedStyle(captionText).fontSize);
  if([...captionText.querySelectorAll('math-field')].some(field=>xeMathWidth12(field.value,em,options.mathFont)===null))return;
  const segments=[],textPositions=new Map(),mathPositions=new Map();
  let size=0;
  for(const child of [...captionText.childNodes]){
    if(child.nodeType===Node.TEXT_NODE){
      const offset=size;
      for(let index=0;index<=child.data.length;index++)textPositions.set(1+offset+index,{node:child,offset:index});
      segments.push({offset,size:child.data.length,text:child.data,node:child});
      size+=child.data.length;
    }else if(child.nodeName==='BR'){
      segments.push({offset:size,size:1,break:true,node:child});size++;
    }else if(child.nodeName==='MATH-FIELD'){
      mathPositions.set(1+size,child);
      segments.push({offset:size,size:1,math:true,node:child});size++;
    }
  }
  const virtualNode={
    type:{name:'caption'},nodeSize:size+2,
    forEach(callback){for(const segment of segments){
      if(segment.text!==undefined)callback({isText:true,text:segment.text,nodeSize:segment.size},segment.offset);
      else if(segment.math)callback({isText:false,isInline:true,type:{name:'math'},attrs:{latex:segment.node.value},nodeSize:1},segment.offset);
      else callback({isText:false,isInline:true,type:{name:'hardBreak'},nodeSize:1},segment.offset);
    }}
  };
  const virtualEditor={view:{domAtPos:position=>textPositions.get(position),nodeDOM:position=>mathPositions.get(position)}};
  const label=caption.querySelector(':scope > .table-caption-label');
  const numbered=caption.dataset.captionNumbered==='true';
  let labelCalibration=null,labelItems=[];
  if(numbered&&label){
    const labelName=label.dataset.captionName||'表';
    const labelStyle=getComputedStyle(label),space=measure(' ',labelStyle);
    const glue=evaluateCjkGlue(options.cjkEcGlue,{space,em,ccwd:em,baselineskip:parseFloat(getComputedStyle(captionText).lineHeight)||em,zijuPx:0});
    const separator={width:5.216,stretch:3.91199,shrink:.652};
    const content=getComputedStyle(label,'::before').content.replace(/^(['"])(.*)\1$/, '$2');
    const suffix=content.startsWith(labelName)?content.slice(labelName.length).trim():content;
    labelCalibration={labelStyle,space,glue,separator};
    labelItems=[
      {type:'box',width:measure(labelName,labelStyle),label:true},
      {type:'penalty',width:0,cost:10000,label:true},
      {type:'glue',...glue,label:true,labelBoundary:true},
      {type:'box',width:measure(suffix,labelStyle),label:true},
      {type:'glue',width:separator.width*96/72.27,stretch:separator.stretch*96/72.27,shrink:separator.shrink*96/72.27,label:true,labelSeparator:true},
      {type:'penalty',width:0,cost:10000,label:true},
    ];
  }
  const baseWidth=caption.clientWidth;
  const captionOptions={...options,linewidthPx:baseWidth,parindentPx:0};
  const cjkFamily=getComputedStyle(captionText).getPropertyValue('--tex-cjk-font-family')||profile.cjk?.family||'FandolSong';
  if(/SimSun/i.test(cjkFamily)){
    captionOptions.punctuationMetrics={
      '（':{left:6.796875/12,right:0,leftShrink:5.0625/12,rightShrink:0},
      '，':{left:0,right:8.671875/12,leftShrink:0,rightShrink:7.21875/12},
      '）':{left:0,right:6.796875/12,leftShrink:0,rightShrink:5.0625/12},
      '。':{left:0,right:7.734375/12,leftShrink:0,rightShrink:6.09375/12},
    };
    captionOptions.punctuationPairs={'）。':{width:-.5,stretch:.5,shrink:.703125/12}};
  }
  const {items:textItems}=fontMetrics.batch(prepareTokens(virtualEditor,virtualNode,0,captionText,captionOptions,profile,metric,baseWidth));
  const items=[...labelItems,...textItems];
  const plan=optimumParagraph(items,()=>baseWidth,{...options,texFinalPass:profile.texFinalPass,emergencyStretch:options.emergency?texDimension(options.emergency,em):0});
  if(!plan)return;
  if(labelCalibration){
    const {space,glue,separator}=labelCalibration,ratio=plan.lines[0].ratio,scale=ratio<0?'shrink':'stretch';
    label.style.wordSpacing=glue.width+ratio*glue[scale]-space+'px';
    caption.style.setProperty('--caption-label-sep',(separator.width+ratio*separator[scale])+'pt');
  }
  const pointAt=position=>{
    let offset=position-1;
    const visit=node=>{
      for(const child of node.childNodes){
        if(child.nodeType===Node.TEXT_NODE){
          if(offset<=child.data.length)return {node:child,offset};
          offset-=child.data.length;
        }else if(child.nodeName==='MATH-FIELD'||child.nodeName==='BR'){
          if(offset===0)return {node,offset:[...node.childNodes].indexOf(child)};
          offset--;
        }else{
          const found=visit(child);if(found)return found;
        }
      }
      return null;
    };
    return visit(captionText);
  };
  const operations=[];
  for(const [lineNumber,line] of plan.lines.entries()){
    const last=lineNumber===plan.lines.length-1;
    for(let index=line.start;index<line.end;index++){
      const item=items[index];
      if(item.label)continue;
      if(item.mathWidth!==null&&item.mathWidth!==undefined){
        const field=mathPositions.get(item.from);if(field)field.style.width=item.mathWidth+'px';
      }
      if(item.type==='box'&&!item.punctuation&&(item.mathWidth===null||item.mathWidth===undefined))operations.push({position:item.from,order:0,apply:()=>{
        const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
        const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
        if(!isCjk(range.toString()))return;
        const span=document.createElement('span');span.dataset.texCaptionBox='';
        span.style.cssText='display:inline-block;width:'+item.width+'px;text-indent:0';
        range.surroundContents(span);
      }});
      if(item.punctuation)operations.push({position:item.from,order:0,apply:()=>{
        const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
        const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
        const span=document.createElement('span');span.dataset.texCaptionPunctuation='';span.className='tex-cjk-punctuation';
        span.style.cssText='font:'+item.font+';line-height:inherit;margin-left:'+(-item.before)+'px;margin-right:'+(-item.after)+'px';
        range.surroundContents(span);
      }});
      if(item.type!=='glue'||item.stretch>=1e10)continue;
      const adjusted=item.width+line.ratio*(line.ratio<0?item.shrink:item.stretch);
      const size=item.cjk?adjusted:Math.max(0,adjusted);
      if(item.to>item.from){
        if(!size)continue;
        operations.push({position:item.from,order:1,apply:()=>{
          const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
          const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
          const span=document.createElement('span');span.dataset.texCaptionWordGlue='';span.className='tex-word-glue';
          span.style.cssText='white-space:pre;word-spacing:'+(size/(item.to-item.from)-(item.spaceWidth??measure(' ',getComputedStyle(captionText))))+'px;text-indent:0';
          range.surroundContents(span);
        }});
      }else if(size)operations.push({position:item.from,order:1,apply:()=>{
        const point=pointAt(item.from);if(!point)return;
        const span=document.createElement('span');span.dataset.texCaptionGlue='';span.className='tex-interchar-glue';span.contentEditable='false';span.setAttribute('aria-hidden','true');
        span.style.width=Math.max(0,size)+'px';if(size<0)span.style.marginLeft=size+'px';
        const range=document.createRange();range.setStart(point.node,point.offset);range.collapse(true);range.insertNode(span);
      }});
    }
    if(!last){
      const end=items[line.end];
      if(!end.forced)operations.push({position:end.to,order:1,apply:()=>{
        const point=pointAt(end.to);if(!point)return;
        const br=document.createElement('br');br.dataset.texCaptionBreak='';
        const range=document.createRange();range.setStart(point.node,point.offset);range.collapse(true);range.insertNode(br);
      }});
    }
  }
  operations.sort((a,b)=>b.position-a.position||a.order-b.order);
  for(const operation of operations)operation.apply();
  captionText.style.whiteSpace='nowrap';
  caption.dataset.captionStyle=plan.lines.length===1?'single':'multi';
}
// Invalidate a complete measured block in one pass. DecorationSet.remove
// compares each expired CJK glue widget with every remaining widget. Mapping
// an equal-size replacement drops the block's decorations without moving its
// neighbours. This mapping applies only to the layout set, never to the doc.
function clearBlockLayout(set,doc,ranges){
  return set.map(new Mapping([new StepMap(ranges)]),doc);
}

// ProseMirror maps the position separately. Only the rendered shape belongs in the key,
// so an edit earlier in the document leaves unchanged lines mounted.
function widget(position,classes,width=0){
  return Decoration.widget(position,()=>{const span=document.createElement('span');span.className=classes;span.contentEditable='false';span.setAttribute('aria-hidden','true');if(width){span.style.width=Math.max(0,width)+'px';if(width<0)span.style.marginLeft=width+'px';}return span;},{side:-1,key:classes+':'+width,ignoreSelection:true});
}
// side:1 keeps the strut after the previous line's break widget, which shares
// its position; the margin is in the key because ProseMirror reuses DOM by key.
function lineStrut(position,ascent,lineNumber){
  return Decoration.widget(position,()=>{const span=document.createElement('span');span.className='tex-line-strut';span.contentEditable='false';span.setAttribute('aria-hidden','true');span.style.marginTop=ascent.toFixed(2)+'px';return span;},{side:1,key:'strut'+lineNumber+':'+ascent.toFixed(2),ignoreSelection:true});
}
// TeX's interline glue (TeXbook p.79; LaTeX \lineskiplimit=0pt, \lineskip=1pt):
// the baseline distance is max(\baselineskip, depth(prev)+height(this)+\lineskip).
// Returned values are the extra ascent a line needs over its natural line box.
export function interlineExtras(lines,{lineHeight,lineskip,firstDepth}){
  let previousDepth=firstDepth;const extras=[];
  for(const {height,depth} of lines){
    extras.push(Math.max(0,previousDepth+height+lineskip-lineHeight));
    previousDepth=depth;
  }
  return extras;
}
export function wrapLineWidthAt(line,{elementTop,lineHeight,baseWidth,wraps,zoom=1}){
  const top=elementTop+line*lineHeight,bottom=top+lineHeight;
  let available=baseWidth;
  for(const wrap of wraps){
    if(!(line===0&&wrap.forceLineZero)&&(wrap.rect.bottom<=top+.5||wrap.rect.top>=bottom-.5))continue;
    available-=(wrap.width ?? wrap.rect.width/zoom)+(wrap.columnsep ?? 10)-(wrap.overhang ?? 0);
  }
  return Math.max(24,available);
}

export function xeWrapInterruptionLines(element){
  // XeTeX's resume_after_display adds three to \prevgraf, including align.
  if(element?.matches('.math-display'))return 3;
  // The paragraph ending the code environment uses one wrapfig slot. The
  // individual code lines use the environment's own paragraph handling.
  if(element?.matches('pre:not([data-raw],[data-language="tikz"]):has(> code)'))return 1;
  if(element?.matches('pre[data-raw]')&&/^\s*\\begin\{verbatim\*?\}/.test(element.textContent))return 1;
  return 0;
}
export function hasInlineMath(node){
  return node.content.content.some(child=>child.type.name==='math');
}
export function mergeProseDecorations(doc,predicted,{ranges,entries}){
  const removed=ranges.flatMap(([from,to])=>
    predicted.find(from,to).filter(decoration=>decoration.from>=from && decoration.to<=to));
  // DecorationSet.add consumes its input; later predictions reuse this proof.
  return predicted.remove(removed).add(doc,entries.slice());
}
// Chromium can jump past several blocks when a line has no text caret
// rectangle. Use the adjacent block only at a formula paragraph boundary.
function moveFormulaLine(view,down,caret,x) {
  const {doc,selection,tr}=view.state;
  const {$from}=selection;
  const display=selection instanceof NodeSelection && selection.node.type.name==='mathBlock';
  if(!display && (!selection.empty || !$from.parent.isTextblock || $from.depth!==1))return false;
  const boundary=display ? (down?selection.to:selection.from) : (down?$from.after():$from.before());
  const edge=doc.resolve(boundary);
  const next=down?edge.nodeAfter:edge.nodeBefore;
  const hasMath=n=>n?.type.name==='paragraph' && hasInlineMath(n);
  const alone=display || ($from.parent.childCount===1 && hasMath($from.parent));
  if(!next || (!display && !hasMath($from.parent) && !hasMath(next) && next.type.name!=='mathBlock'))return false;
  if(!display && !['paragraph','heading'].includes($from.parent.type.name))return false;
  const start=down?boundary:boundary-next.nodeSize;
  if(!alone){
    const last=view.coordsAtPos(down?$from.end():$from.start(),down?-1:1);
    if(last.top>=caret.bottom || last.bottom<=caret.top)return false;
  }
  let target;
  if(next.type.name==='mathBlock')target=NodeSelection.create(doc,start);
  else if(['paragraph','heading'].includes(next.type.name)){
    const from=start+1,to=from+next.content.size;
    const line=view.coordsAtPos(down?from:to,down?1:-1);
    const hit=view.posAtCoords({left:x,top:(line.top+line.bottom)/2});
    target=TextSelection.create(doc,hit && hit.pos>=from && hit.pos<=to?hit.pos:down?from:to);
  }else return false;
  view.dispatch(tr.setSelection(target).scrollIntoView());
  return true;
}
export function installParagraphLayout(editor,profile){
  const fontMetrics=createFontMeasurement(context,globalThis.document?.fonts,globalThis.document);
  const {measure}=fontMetrics;
  globalThis.document?.fonts?.addEventListener('loadingdone',fontMetrics.clear);
  const editable=editor.view.dom;
  const compositionStyle=document.createElement('style');
  let composingParagraph=null,composingText=false;
  editable.addEventListener('compositionstart',event=>{
    if(event.target!==editable||profile?.engine!=='xelatex'||document.body.classList.contains('native-tex-rich-edit'))return;
    const anchor=document.getSelection()?.anchorNode;
    const paragraph=(anchor?.nodeType===Node.ELEMENT_NODE?anchor:anchor?.parentElement)?.closest('p[data-tex-paragraph]');
    if(!paragraph||!editable.contains(paragraph))return;
    composingText=true;
    composingParagraph=paragraph;
    // Preserve the editable trailing space while the browser owns the IME range.
    const path=[];
    for(let node=paragraph;node!==editable;node=node.parentElement){
      path.unshift('>:nth-child('+([...node.parentElement.children].indexOf(node)+1)+')');
    }
    const selector='#editor .ProseMirror'+path.join('');
    compositionStyle.textContent=
      selector+'{white-space:pre-wrap;overflow-wrap:anywhere;text-align:start}'+
      selector+' :is(.tex-paragraph-break,.tex-discretionary-hyphen,.tex-line-strut){display:none}'+
      selector+' .tex-word-glue{white-space:inherit!important;word-spacing:normal!important;font-size:inherit!important;line-height:inherit!important}';
  },true);
  function showPreedit(){
    if(composingText&&!compositionStyle.isConnected)document.head.append(compositionStyle);
  }
  editable.addEventListener('input',event=>{if(event.data)showPreedit();},true);
  editable.addEventListener('compositionend',()=>{
    composingText=false;
    if(!compositionStyle.isConnected)composingParagraph=null;
  },true);
  editable.addEventListener('focusout',event=>{if(!editable.contains(event.relatedTarget))composingText=false;});
  editor.on('destroy',()=>{
    compositionStyle.remove();
    document.fonts?.removeEventListener('loadingdone',fontMetrics.clear);
    fontMetrics.dispose();
  });
  setFormulaProfile(editable,profile.engine);
  let current='',lastSignature='',running=false,preferredX=null,wrappedParagraphs=new WeakSet(),wrapContexts=new WeakMap(),captionLayouts=new WeakMap(),blockDepths=new WeakMap();
  let overlappingWraps=false;
  // Keep the predictive decorations available during proof publication. The
  // first edit can display them again without shaping the whole document.
  let proof=null;
  function precedingDepth(element){
    if(!element)return null;
    for(let node=element;node&&node!==editable;node=node.parentElement){
      for(let previous=node.previousElementSibling;previous;previous=previous.previousElementSibling){
        if(blockDepths.has(previous))return blockDepths.get(previous);
        const blocks=previous.querySelectorAll('p,h1,h2,h3,h4,h5,h6');
        for(let index=blocks.length-1;index>=0;index--)if(blockDepths.has(blocks[index]))return blockDepths.get(blocks[index]);
      }
    }
    return null;
  }
  function visibleDecorations(state){
    if(compiledLayoutKey.getState(state))return null;
    const predicted=key.getState(state);
    if(!proof || proof.doc!==state.doc)return predicted;
    if(proof.predicted!==predicted){
      proof.visible=mergeProseDecorations(state.doc,predicted,proof);
      proof.predicted=predicted;
    }
    return proof.visible;
  }
  editor.view.dom.addEventListener('pointerdown',()=>{preferredX=null;});
  editor.on('transaction',({transaction})=>{
    if(transaction.docChanged){preferredX=null;showPreedit();}
  });
  editor.registerPlugin(new Plugin({key,state:{init:()=>DecorationSet.empty,apply(tr,previous){
    if(tr.docChanged && proof){
      // Keep the mounted composition range until the browser commits it.
      if(editor.view.composing && proof.visible)previous=proof.visible;
      proof=null;
      lastSignature='';
    }
    const replacement=tr.getMeta(key);
    if(replacement)return replacement;
    const mapped=previous.map(tr.mapping,tr.doc);
    // A split/join maps the node decoration away while the text signature stays
    // the same, so the next layout pass would return early without restoring it.
    if(tr.docChanged&&tr.steps.some(step=>step.structure))lastSignature='';
    const native=document.body.classList.contains('native-tex-rich-edit');
    if(!tr.docChanged||mapped===DecorationSet.empty||editor.view.composing||composingText||
        (!native&&profile?.engine!=='xelatex'&&!editable.hasAttribute('data-lua-document')))return mapped;
    // The formula edit changes no document positions. Keeping the line decorations
    // until remeasurement prevents ProseMirror from remounting its active field.
    if(tr.getMeta('lineae-math-field-input')||tr.mapping.maps.every(map=>map===StepMap.empty))return mapped;
    // Appending text cannot invalidate a break inside the preceding run.
    // Keep those breaks until the new plan replaces them, including when
    // word wrapping adds a mark in the same input transaction.
    const first=tr.steps[0];
    if(profile.engine==='lualatex' && first instanceof ReplaceStep && first.from===first.to &&
        first.slice.content.content.every(node=>node.isText) &&
        tr.mapping.maps.every((map,i)=>!i||map===StepMap.empty)){
      const at=tr.before.resolve(first.from);
      if(at.parent.type.name==='paragraph' && at.pos===at.end()){
        lastSignature='';
        return mapped;
      }
    }
    // Retain measured lines for text deletions and text edits beside MathLive.
    // The next layout can replace all line geometry together.
    if(tr.steps.length===1){
      const step=tr.steps[0];
      if(step instanceof ReplaceStep && step.slice.content.content.every(node=>node.isText)){
        const from=tr.before.resolve(step.from),to=tr.before.resolve(step.to);
        if(from.sameParent(to) && from.parent.type.name==='paragraph' &&
            (!step.slice.size || hasInlineMath(from.parent)) &&
            from.parent.content.cut(from.parentOffset,to.parentOffset).content.every(node=>node.isText)){
          lastSignature='';
          return mapped;
        }
      }
    }
    // A computed break belongs to the text that was measured. Mapping it
    // through a split can hide the first character of the new line until idle.
    const ranges=[];
    for(const [pos,node] of [...changedTextblocks(tr)].sort(([a],[b])=>a-b)){
      if(!native&&node.type.name!=='paragraph')continue;
      if(ranges.length && ranges.at(-3)+ranges.at(-2)===pos){
        ranges[ranges.length-2]+=node.nodeSize;
        ranges[ranges.length-1]+=node.nodeSize;
      }else ranges.push(pos,node.nodeSize,node.nodeSize);
    }
    if(!ranges.length)return mapped;
    lastSignature='';
    return clearBlockLayout(mapped,tr.doc,ranges);
  }},props:{decorations:visibleDecorations,handleKeyDown(view,event){
    if(event.isComposing||event.ctrlKey||event.metaKey||event.altKey||!['ArrowUp','ArrowDown'].includes(event.key)||event.target.closest?.('math-field')){if(!['Shift','Control','Alt','Meta'].includes(event.key))preferredX=null;return false;}
    const selection=view.state.selection;
    if(!selection.$head.parent.isTextblock && selection.node?.type.name!=='mathBlock')return false;
    const direction=event.key==='ArrowUp'?-1:1,origin=view.coordsAtPos(selection.head,1);
    preferredX??=origin.left;
    const singleColumn=(view.dom.closest('.document-page')?.dataset.globalColumns??'1')==='1';
    if(singleColumn && !event.shiftKey && moveFormulaLine(view,direction>0,origin,preferredX))return true;
    if(!selection.$head.parent.isTextblock || !view.dom.querySelector('[data-tex-paragraph]')){
      preferredX=null;
      return false;
    }
    function measureBlock(node,start){
      const element=view.nodeDOM(start),bounds=element?.getBoundingClientRect();
      if(!bounds?.height||getComputedStyle(element).visibility==='hidden')return null;
      const monotone=singleColumn && !element.closest('[data-columns]') && node.content.content.every(child=>child.isText&&!child.marks.length);
      return {from:start+1,to:start+1+node.content.size,top:bounds.top,bottom:bounds.bottom,monotone};
    }
    const findTarget=blocks=>verticalCaretTarget(blocks,pos=>view.coordsAtPos(pos,1),origin,direction,preferredX);
    const head=selection.$head;
    let target;
    if(singleColumn && head.depth===1 && head.parent.type.name==='paragraph'){
      // In ordinary document flow a neighbouring visual row is either in
      // this paragraph or the paragraph immediately before/after it.
      const current=measureBlock(head.parent,head.before());
      if(current?.monotone){
        target=findTarget([current]);
        if(target===undefined){
          const index=head.index(0)+direction,adjacent=view.state.doc.maybeChild(index);
          if(adjacent?.type.name==='paragraph'){
            const block=measureBlock(adjacent,direction>0?head.after():head.before()-adjacent.nodeSize);
            if(block?.monotone && (direction>0?block.top>=current.bottom-1:block.bottom<=current.top+1))
              target=findTarget([block]);
          }
        }
      }
    }
    if(target===undefined){
      const blocks=[];
      view.state.doc.descendants((node,start)=>{
        if(!node.isTextblock)return;
        const block=measureBlock(node,start);
        if(block)blocks.push(block);
        return false;
      });
      target=findTarget(blocks);
    }
    if(target!==undefined)view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc,event.shiftKey?selection.anchor:target,target)).scrollIntoView());
    return true;
  }}}));
  function layout(preamble=current,paragraphPosition=null,work=null,previousNode=null,{native=null,spacingOnly=false,movableWrap=null,wrapAdjustments=null}={}){
    current=preamble;if(!profile||running||editor.view.composing)return;
    if(composingParagraph&&!composingText&&(paragraphPosition===null||
        editor.view.nodeDOM(paragraphPosition)===composingParagraph||!composingParagraph.isConnected)){
      composingParagraph=null;
      compositionStyle.remove();
    }
    fontMetrics.select(profile,preamble);
    // A verified class contributes its local line box. Other paragraphs use
    // the editable DOM dimensions and the current engine's own font metrics.
    const kernelLayout=isUnicodeLatex(profile.engine);
    const documentStyle=kernelLayout?profile.documentStyle(preamble):null;
    const frame=documentStyle?.paragraphContext??null;
    const literalSettings=documentStyle?.literal??null;
    const classFrame=frame?.frame==='class'?frame:null;
    const chineseProfile=resolveChineseProfile({preamble});
    const amsHeads=chineseProfile.enabled&&preamble.includes('amsthm')&&
      !/\\(?:newtheoremstyle|declaretheoremstyle)\b/.test(preamble)&&
      packageDeclarations(preamble).some(pkg=>pkg.name==='amsthm');
    const declarations=parseCjkClassDeclarations(preamble);
    const cjkOptions=resolveCjkOptions(preamble,chineseProfile);
    if(declarations.declarations.length)cjkOptions.cjkClassify=declarations.classify;
    const entries=[],options={...profile.paragraphParameters(preamble),...cjkOptions};let signature=preamble;
    // A declared unicode-math/mathspec/stix2 setup keeps the browser-measured
    // field widths: the fixed 12pt Computer Modern tables would be pseudo-CM.
    const xeFonts=profile.engine==='xelatex'&&globalThis.document?.fonts?[...document.fonts]:[];
    if(profile.engine==='xelatex')options.mathFont=mathFontContract(preamble,profile.engine,xeFonts);
    const page=editor.view.dom.closest('.document-page');
    const zoom=page?layoutScale(page):1;
    const loadingMath=globalThis.document?.fonts?.status==='loading'&&xeFonts.some(face=>
      face.status==='loading'&&/^["']?Lineae (?:Math Italic|Roman|Symbol|Extension) /.test(face.family));
    const intextsepText=page?getComputedStyle(page).getPropertyValue('--image-intextsep').trim():'';
    const intextsep=intextsepText?cssLengthPx(intextsepText):cssLengthPx('12pt');
    const family = getComputedStyle(editor.view.dom).getPropertyValue('--tex-cjk-font-family');
    // SimSun's xeCJK JFM closes ）。 with a -0.5em pair glue; the glyph
    // sidebearings alone would leave a visible gap. Copied from the caption
    // calibration below, which was verified against a real XeLaTeX box dump.
    if(profile.engine==='xelatex'&&/SimSun/i.test(family??''))options.punctuationPairs={'）。':{width:-.5,stretch:.5,shrink:.703125/12}};
    const metric = profile.cjk.assess?.(preamble, family).metric;
    const wrapDefaults=wrapParameters(preamble);
    const twosideDocument=Boolean(documentStyle?.pageLayout?.twoside);
    const pending=[];
    let previousDepth=null;
    const previousWrap=previousNode&&wrapContexts.get(previousNode);
    if(previousNode&&wrappedParagraphs.has(previousNode)&&!previousWrap)return false;
    let sameWrap=false;
    const cacheCaptions=profile.engine==='xelatex'&&!page?.hasAttribute('data-pagination-full')&&
      !editor.view.dom.querySelector('.document-image[data-wrap="true"]');
    function layoutCaption(caption,text,label,apply){
      if(!text||!label)return;
      if(!cacheCaptions){
        if(work)work.captions++;
        apply();
        return;
      }
      const style=getComputedStyle(text),labelStyle=getComputedStyle(label,'::before');
      const signature=[preamble,caption.clientWidth,caption.dataset.captionStyle,caption.dataset.captionNumbered,
        label.dataset.captionName,label.dataset.captionValue,labelStyle.content,labelStyle.font,style.fontFamily,
        style.fontSize,style.fontWeight,style.fontStyle,style.lineHeight,style.letterSpacing,family].join('\0');
      const cached=captionLayouts.get(text);
      if(cached?.signature===signature&&cached.children.length===text.childNodes.length&&
          cached.children.every((child,index)=>child===text.childNodes[index]))return;
      if(work)work.captions++;
      apply();
      captionLayouts.set(text,{signature,children:[...text.childNodes]});
    }
    function anchorWrap(wrap,lineHeight,paragraph){
      // Keep the float's natural box.  Any line it partially overlaps is still
      // a wrapped line in TeX, so round up instead of trimming the float band.
      const topRule=wrap.attrs.rule&&(wrap.position===0||
        wrap.dom.previousElementSibling?.matches('.page-break,[data-page-break]'));
      // wrapfig drops the top intextsep at the head of a page. A tall
      // first box is lowered from the first baseline by its -1.4ex vskip.
      let marginTop=intextsep+lineHeight*.5;
      let ruleDepth=0;
      if(wrap.attrs.rule){
        const style=getComputedStyle(wrap.dom);
        context.font=style.fontSize+' '+style.fontFamily;
        const correction=1.4*context.measureText('x').actualBoundingBoxAscent;
        const firstBaseline=parseFloat(style.fontSize);
        ruleDepth=wrap.dom.offsetHeight-correction;
        marginTop=firstBaseline-correction+(topRule?0:intextsep);
      }
      const image=wrap.dom.querySelector('img');
      if(!wrap.attrs.rule && wrap.position>0 && image?.naturalHeight && wrap.attrs.captionPosition!=='above'){
        // wrapfig aligns its tall vtop to the text baseline with a -1.4ex skip.
        const style=getComputedStyle(paragraph);
        const em=parseFloat(style.fontSize);
        if(image.getBoundingClientRect().height/zoom>em){
          // A plain article starts at \topskip. The x-height in the TeX
          // metrics differs from the outline measured by the canvas.
          const standard=documentStyle?.rawClassName==='article' && !documentStyle.fonts?.serif &&
            !/\\topskip\b/.test(preamble) && /^["']?Latin Modern Roman["']?(?:,|$)/i.test(style.fontFamily);
          if(standard){
            const baseline=texDimension(documentStyle.classSize+'pt',em);
            marginTop=baseline-texDimension('1.4ex',em)+(texDimension(intextsepText||'12pt',em)??intextsep);
          }else{
            context.font='1000px '+style.fontFamily;
            marginTop=lineBoxAscent(paragraph)-1.4*context.measureText('x').actualBoundingBoxAscent*em/1000+intextsep;
          }
        }
      }
      // The bottom margin is spacing only; it must not add another narrowed line.
      let marginBottom=intextsep;
      wrap.dom.style.minHeight='';
      wrap.dom.style.marginBlockStart=marginTop.toFixed(2)+'px';
      wrap.dom.style.marginBlockEnd=marginBottom.toFixed(2)+'px';
      // wrapfig.sty: \WF@size = box depth + 1.5\baselineskip + 2\intextsep,
      // then +1.1\baselineskip divided by \baselineskip gives
      // "shortened lines + 1". A tall first box is re-vtop'd with -1.4ex, so
      // its box depth is the content height minus that skip. The caption's
      // last-line depth is part of the TeX box but not the editor line box.
      let guess;
      if(wrap.anchor){
        const {depth,sep,atHead}=movableWrap;
        guess=Math.floor((depth+(atHead?1:2)*sep)/lineHeight+2.6)-1;
      }else if(wrap.attrs.rule){
        guess=Math.floor((ruleDepth+(topRule?1:2)*intextsep)/lineHeight+2.6)-1;
      }else{
        const style=getComputedStyle(wrap.dom);
        context.font=style.fontSize+' '+style.fontFamily;
        const correction=1.4*context.measureText('x').actualBoundingBoxAscent;
        const caption=wrap.dom.querySelector(':scope > figcaption');
        let captionDepth=0;
        if(caption){
          const text=caption.querySelector(':scope > .document-caption-text');
          const node=text?.textContent.trim()?text:caption;
          const ink=inkMetrics(node.textContent,getComputedStyle(node));
          captionDepth=ink?.d??0;
        }
        const boxDepth=wrap.dom.offsetHeight+captionDepth-correction;
        guess=Math.floor((boxDepth+(wrap.position===0?1:2)*intextsep)/lineHeight+2.6)-1;
      }
      guess=Math.max(1,guess);
      // An explicit optional line count is authoritative in wrapfig, even when
      // the figure itself is shorter or taller than the guessed band.
      const explicit=Number(wrap.attrs.wrapLines);
      const lines=Math.max(1,Number.isFinite(explicit)&&explicit>0?explicit:guess);
      // The explicit band can end before or after the image's margin box.
      // Keep the visible box and make the browser follow wrapfig's parshape.
      if(Number.isFinite(explicit)&&explicit>0){
        const naturalBottom=marginTop+wrap.dom.offsetHeight+marginBottom;
        // A quarter-line of slack keeps the first full line below the float's
        // margin box; the final narrowed line still overlaps the band.
        const bandBottom=(lines-.25)*lineHeight;
        if(bandBottom>naturalBottom+.5)
          wrap.dom.style.minHeight=(wrap.dom.offsetHeight+(bandBottom-naturalBottom)).toFixed(2)+'px';
        else if(profile.engine==='xelatex'&&naturalBottom>bandBottom+.5){
          marginBottom+=bandBottom-naturalBottom;
          wrap.dom.style.marginBlockEnd=marginBottom.toFixed(2)+'px';
        }
      }
      wrap.remaining=lines;
      wrap.dom.dataset.wrapLines=String(lines);
      wrap.dom.dataset.wrapLineCount=String(lines);
      wrap.dom.dataset.wrapLinesExplicit=Number.isFinite(explicit)&&explicit>0?String(explicit):'';
      wrap.dom.dataset.wrapStart='0';
      wrap.dom.dataset.wrapVerticalCorrection=marginTop.toFixed(2);
      wrap.marginTop=marginTop;wrap.marginBottom=marginBottom;
    }
    // Independent paragraphs can share a browser font measurement. Resolve
    // the pending lines before a wrap float starts consuming line counts.
    const paragraphs=[];
    function flushParagraphs(){
      if(!paragraphs.length)return;
      const shaped=fontMetrics.batch(advance=>paragraphs.map(p=>p.shape(advance)));
      paragraphs.forEach((p,index)=>p.decorate(shaped[index]));
      paragraphs.length=0;
    }
    const literalKind=(node,scope)=>{
      if(node.type.name==='codeBlock'){
        const savedProfile=node.attrs?.listingProfile??null;
        if(savedProfile&&['lstlisting','fancyvrb','verbatim'].includes(savedProfile.kind))
          return {kind:savedProfile.kind==='fancyvrb'?'fancyvrb':savedProfile.kind==='verbatim'?'verbatim':'lstlisting',
            profile:savedProfile,boxed:true};
        const saved=String(node.attrs?.listingSource??'').trimStart();
        if(/^\\begin\{verbatim\*\}/.test(saved))return {kind:'verbatim',star:true,profile:null,boxed:true};
        if(/^\\begin\{verbatim\}/.test(saved))return {kind:'verbatim',star:false,profile:null,boxed:true};
        if(/^\\begin\{lstlisting\}/.test(saved))return {kind:'lstlisting',star:false,
          profile:node.attrs?.listingProfile??null,boxed:true};
        return null;
      }
      if(node.type.name==='paragraph'&&scope.literal==='alltt')return {kind:'alltt',star:false};
      return null;
    };
    const literalFontAt=(position,fallback)=>{
      let element=fallback;
      try{
        const point=editor.view.domAtPos(position,1);
        let rendered=point.node;
        if(rendered.nodeType===1){
          let child=rendered.childNodes[point.offset];
          while(child?.nodeType===1&&child.classList?.contains('ProseMirror-widget'))child=child.nextSibling;
          if(child)rendered=child;
        }
        if(rendered.nodeType===3)rendered=rendered.parentElement;
        if(rendered?.nodeType===1)element=rendered;
      }catch{}
      const style=getComputedStyle(element);
      return [style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');
    };
    const literalFont = (profile, box) => {
      const style = profile.kind === 'fancyvrb'
        ? (profile.basicStyle ?? profile.styles?.basic ?? {})
        : profile.kind === 'lstlisting'
        ? (profile.styles?.basic ?? {})
        : {family: 'mono', weight: 'normal', shape: 'normal',
          sizePt: profile.layout?.fontSizePt ?? (box?.fontSizePx ?? 10 * 96 / 72.27) * 72.27 / 96};
      const pxPerPt = 96 / 72.27;
      const family = style.family === 'mono' ? '"Latin Modern Mono",monospace'
        : style.family === 'sans' ? '"Latin Modern Sans",sans-serif'
        : '"Latin Modern Roman",serif';
      return [
        style.shape === 'italic' || style.shape === 'slanted' ? 'italic' : 'normal',
        style.weight === 'bold' ? '700' : '400',
        ((style.sizePt ?? profile.layout?.fontSizePt ?? 10) * pxPerPt).toFixed(3) + 'px',
        family,
      ].join(' ');
    };
    const listingNodesDom = (nodes, profile) => {
      const root = document.createElement('span');
      root.className = 'tex-listing-escape-content';
      const append = (parent, list) => {
        for (const node of list ?? []) {
          if (typeof node === 'string') {parent.append(node);continue;}
          if (node?.math !== undefined) {
            const span = document.createElement('span');
            span.className = 'tex-listing-escape-math';
            span.dataset.latex = node.math;
            appendLiteralMath(span,node.math,'$'+node.math+'$');
            parent.append(span);
            continue;
          }
          if (node?.textCommand) {
            const value = textCommands[node.textCommand];
            if (value) parent.append(value);
            continue;
          }
          if (node?.dateCommand) {parent.append(node.dateCommand.text);continue;}
          if (node?.latexStyle || node?.tag || node?.attribute || node?.points) {
            const span = document.createElement('span');
            const tag = node.tag;
            const before = node.latexStyle?.before ?? '';
            if (tag === 'strong' || /\\textbf\b/.test(before)) span.style.fontWeight = '700';
            if (tag === 'em' || /\\textit\b|\\emph\b|\\textsl\b/.test(before)) span.style.fontStyle = 'italic';
            if (tag === 'code' || /\\texttt\b/.test(before)) span.style.fontFamily = '"Latin Modern Mono",monospace';
            if (tag === 'u') span.style.textDecoration = 'underline';
            if (tag === 'strike') span.style.textDecoration = 'line-through';
            if (tag === 'sup') {span.style.verticalAlign = 'super';span.style.fontSize = '.7em';}
            if (tag === 'sub') {span.style.verticalAlign = 'sub';span.style.fontSize = '.7em';}
            if (node.latexStyle?.color) span.style.color = node.latexStyle.color;
            if (node.attribute === 'size') {
              const size = {tiny: '5px', scriptsize: '7px', footnotesize: '8px', small: '9px',
                normalsize: '10px', large: '12px', Large: '14.4px', LARGE: '17.28px',
                huge: '20.74px', Huge: '24.88px'}[node.value];
              if (size) span.style.fontSize = size;
            }
            if (node.attribute === 'color') span.style.color = node.value;
            if (node.attribute === 'background') span.style.backgroundColor = node.value;
            if (node.points) span.style.fontSize = node.points + 'px';
            append(span, node.children);
            parent.append(span);
            continue;
          }
        }
      };
      append(root, nodes);
      return root;
    };
    const boxWidget = (position, className, build, {side = 1, key = ''} = {}) =>
      Decoration.widget(position, () => {
        const span = document.createElement('span');
        span.className = className;
        span.contentEditable = 'false';
        span.setAttribute('aria-hidden', 'true');
        if (build) build(span);
        return span;
      }, {side, key: className + ':' + position + ':' + key, ignoreSelection: true});
    let literalCaptionCounter = 0;
    const decorateBoxedLiteral = (node, start, literal, element) => {
      const rect = element.getBoundingClientRect();
      const lineWidthPx = element.clientWidth || rect.width / zoom;
      if (!(lineWidthPx > 0)) return null;
      const resolvedProfile = literalBoxProfile(node, {
        preamble: current,
        literal: literalSettings,
        paragraphIndent: documentStyle?.paragraphIndent ?? profile?.paragraphIndent ?? '',
      });
      const profile = resolvedProfile ?? literal.profile;
      if (!profile) return null;
      let captionNumber = 1;
      if (profile.kind === 'lstlisting' && profile.caption) captionNumber = ++literalCaptionCounter;
      const measure = (text, style) => fontMetrics.measure(text, style);
      const box = layoutLiteralLineBoxes(profile, {lineWidthPx:listingMeasure(element,lineWidthPx,profile), measure, captionNumber});
      if (!box) return null;
      literalBoxRegistry.set(element, {doc: editor.state.doc, box, profile, kind: profile.kind, captionNumber});
      const semantic = {'data-tex-literal-box': profile.kind};
      if (profile.kind === 'verbatim' || profile.kind === 'fancyvrb') {
        const environment = profile.environment ??
          (profile.kind === 'fancyvrb' ? (profile.literalType ?? 'Verbatim') : profile.star ? 'verbatim*' : 'verbatim');
        semantic['data-tex-literal'] = environment;
        if (profile.visibleSpaces) semantic['data-tex-visible-spaces'] = 'true';
      }
      entries.push(Decoration.node(start, start + node.nodeSize, semantic));
      const prefix = profile.kind === 'lstlisting' ? 'tex-listing' : 'tex-literal';
      const font = literalFont(profile, box);
      const baseWidthPx = box.baseWidthPx;
      const hide = (from, to, className = prefix + '-hidden') => {
        if (to > from) entries.push(Decoration.inline(start + 1 + from, start + 1 + to, {class: className}));
      };
      for (const range of profile.hiddenRanges ?? []) hide(range.from, range.to);
      for (const line of box.lines) {
        for (const trimmed of line.trimmed ?? []) hide(trimmed.from, trimmed.to);
        const linePosition = start + 1 + line.from;
        if (line.firstIndentPx > 0.01) {
          entries.push(boxWidget(linePosition, prefix + '-first-indent', span => {
            span.style.width = line.firstIndentPx.toFixed(2) + 'px';
          }, {side: -2.5, key: 'first-indent'}));
        }
        for (const segment of line.segments ?? []) {
          const from = start + 1 + segment.from;
          const to = start + 1 + segment.to;
          if (segment.kind === 'visible-space' || segment.kind === 'glyph') {
            entries.push(Decoration.inline(from, to, {
              class: 'tex-literal-glyph', 'data-tex-glyph': segment.glyph ?? '␣',
              style: '--tex-literal-font:' + font,
            }));
            continue;
          }
          if (segment.kind === 'trailing') {
            if (to > from) entries.push(Decoration.inline(from, to, {class: 'tex-literal-trailing'}));
            continue;
          }
          if (segment.kind === 'tab' || segment.kind === 'tab-visible' ||
              segment.kind === 'tab-visible-spaces' || segment.kind === 'tab-spaces') {
            hide(segment.from, segment.to);
            const width = segment.widthPx ??
              (segment.cells ?? 1) * (profile.kind === 'fancyvrb' ? box.baseWidthPx ?? baseWidthPx : baseWidthPx);
            const className = segment.kind === 'tab-visible' ? prefix + '-tab'
              : segment.kind === 'tab-visible-spaces' ? prefix + '-tab-spaces'
              : segment.kind === 'tab-spaces' ? prefix + '-tab-plain' : prefix + '-tab-blank';
            entries.push(boxWidget(from, className, span => {
              if (segment.kind === 'tab-visible-spaces' || segment.kind === 'tab-spaces') {
                span.textContent = (segment.kind === 'tab-visible-spaces' ? '␣' : ' ')
                  .repeat(segment.cells ?? 1);
              } else {
                span.style.width = Math.max(0, width).toFixed(2) + 'px';
              }
            }, {side: -1, key: segment.from + ':' + segment.kind}));
            continue;
          }
          if (segment.kind === 'escape' || segment.kind === 'literate') {
            hide(segment.from, segment.to, segment.kind === 'escape'
              ? prefix + '-escape-hidden' : prefix + '-literate-hidden');
            const nodes = segment.escape?.nodes ?? segment.literate?.nodes ?? [];
            entries.push(boxWidget(from, segment.kind === 'escape'
              ? prefix + '-escape-rendered' : prefix + '-literate-rendered',
              span => span.append(listingNodesDom(nodes, profile)),
              {side: -1, key: segment.from + ':' + segment.kind + ':' + JSON.stringify(nodes)}));
          }
        }
        if (line.continuation) {
          const previous = box.lines[line.lineIndex - 1];
          if (previous?.prebreakNodes?.length) {
            entries.push(boxWidget(linePosition, prefix + '-prebreak',
              span => span.append(listingNodesDom(previous.prebreakNodes, profile)),
              {side: -3, key: 'prebreak:' + line.lineIndex}));
          }
          entries.push(boxWidget(linePosition, prefix + '-break', null,
            {side: -2, key: 'break:' + line.lineIndex}));
          const indent = Math.max(0, line.indentPx - (line.postbreakWidthPx ?? 0));
          if (indent > 0.01) {
            entries.push(boxWidget(linePosition, prefix + '-continuation-indent', span => {
              span.style.width = indent.toFixed(2) + 'px';
            }, {side: -1.5, key: 'indent:' + line.lineIndex}));
          }
          if (line.postbreakNodes?.length) {
            entries.push(boxWidget(linePosition, prefix + '-postbreak',
              span => span.append(listingNodesDom(line.postbreakNodes, profile)),
              {side: -1, key: 'postbreak:' + line.lineIndex}));
          }
        }
        entries.push(boxWidget(linePosition, prefix + '-line-start', span => {
          span.dataset.lineIndex = String(line.lineIndex);
          span.dataset.sourceLine = String(line.sourceLine);
          span.dataset.lineNumber = String(line.lineNumber ?? '');
          span.dataset.visibleNumber = line.visibleNumber == null ? '' : String(line.visibleNumber);
          span.dataset.continuation = line.continuation ? 'true' : 'false';
        }, {side: 1, key: 'start:' + line.lineIndex}));
      }
      const caption = box.caption;
      signature += '|literal:' + start + ':' + profile.kind + ':' +
        box.lines.map(line => [line.lineIndex, line.from, line.to, line.text,
          line.widthPx.toFixed(2), line.topPx.toFixed(2), line.visibleNumber ?? ''].join(',')).join(';') +
        '|cap:' + (caption ? [caption.topPx.toFixed(2), caption.bottomTopPx, caption.heightPx.toFixed(2), caption.fullText].join(',') : '');
      return {box, profile, captionNumber};
    };
    const decorateLiteral=(node,start,literal,scope)=>{
      const saved=literalSettings;
      if(!saved||!editor.view.nodeDOM(start))return;
      const element=editor.view.nodeDOM(start);
      if(literal.boxed){
        decorateBoxedLiteral(node,start,literal,element);
        return;
      }
      const visibleSpaces=literal.star===true;
      const quoteOnly=literal.kind==='lstlisting';
      const quoteGlyphs=saved.quoteGlyphs??{};
      const codeFont=literal.kind==='alltt'?null:
        literalFontAt(start+1,element.querySelector?.('code')??element);
      const addGlyph=(position,glyph,font)=>{
        entries.push(Decoration.inline(position,position+1,{
          class:'tex-literal-glyph','data-tex-glyph':glyph,
          style:'--tex-literal-font:'+font,
        }));
      };
      const decorateText=(text,basePosition,fontAt)=>{
        let lineStart=0;
        const flushLine=lineEnd=>{
          if(lineEnd<=lineStart)return;
          let trail=lineEnd;
          while(trail>lineStart&&(text[trail-1]===' '||text[trail-1]==='\t'))trail--;
          for(let index=lineStart;index<lineEnd;index++){
            const char=text[index],position=basePosition+index;
            if(!quoteOnly&&index>=trail){
              if(char===' '||char==='\t')entries.push(Decoration.inline(position,position+1,{class:'tex-literal-trailing'}));
              continue;
            }
            if(!quoteOnly&&char==='\t'){
              addGlyph(position,visibleSpaces&&saved.visibleTab!==false?saved.visibleSpace:' ',fontAt(position));
            }else if(!quoteOnly&&char===' '&&visibleSpaces){
              addGlyph(position,saved.visibleSpace,fontAt(position));
            }else if(char==="'"||char==='\x60'){
              const glyph=quoteGlyphs[char]??char;
              if(glyph!==char)addGlyph(position,glyph,fontAt(position));
            }
          }
          lineStart=lineEnd;
        };
        const newline=/\r\n|\r|\n/g;let match;
        while((match=newline.exec(text))){flushLine(match.index);lineStart=match.index+match[0].length;}
        flushLine(text.length);
      };
      if(quoteOnly&&!saved.upquote&&quoteGlyphs["'"]==="'")return;
      let offset=0;
      node.content.forEach(child=>{
        const childPosition=start+1+offset;
        if(child.isText)decorateText(child.text,childPosition,
          literal.kind==='alltt'?position=>literalFontAt(position,element):()=>codeFont);
        offset+=child.nodeSize;
      });
      signature += '|literal-text:' + start + ':' + literal.kind + ':' +
        (node.toJSON ? JSON.stringify(node.toJSON()) : node.textContent ?? '');
    };
    const visit=(node,start,scope={parameters:{}})=>{
      if(node.type.name==='documentImage'){
        const dom=editor.view.nodeDOM(start);
        if(dom&&kernelLayout&&!node.attrs.wrap){
          const caption=dom.querySelector(':scope > figcaption');
          layoutCaption(caption,caption?.querySelector(':scope > .document-caption-text'),
            caption?.querySelector(':scope > .document-caption-label'),()=>layoutXeCaption(dom,{...options},profile,metric,fontMetrics,zoom));
        }
        if(node.attrs.wrap&&dom){
          flushParagraphs();
          if(pending.length)overlappingWraps=true;
          const oddPage=dom===movableWrap?.figure&&movableWrap.anchor
            ? movableWrap.physicalPage%2===0 : dom.dataset.wrapPageParity!=='even';
          const placement=wrapPlacement(node.attrs.wrapSide,{twoside:twosideDocument,
            oddPage,floatfltDefault:wrapDefaults.floatfltDefault});
          dom.dataset.wrapLogicalSide=placement.logical;
          if(dom.dataset.wrapResolvedSide!==placement.side){
            dom.dataset.wrapResolvedSide=placement.side;
            dom.style.float=placement.side;
          }
          let overhang=0;
          if(node.attrs.wrapOverhang){
            const em=parseFloat(getComputedStyle(dom).fontSize)||16;
            const width=dom.getBoundingClientRect().width/zoom;
            overhang=wrapOverhangPx(node.attrs.wrapOverhang,{width,em,ex:em*.43});
          }
          const outset=overhang?overhang+'px':'';
          if(dom.style.getPropertyValue('--image-wrap-overhang')!==outset)
            dom.style.setProperty('--image-wrap-overhang',outset);
          if(dom!==movableWrap?.figure||movableWrap.anchor)
            pending.push({dom,attrs:node.attrs,position:start,remaining:null,overhang,
              anchor:dom===movableWrap?.figure?movableWrap.anchor:null});
        }
        return false;
      }
      const literal=literalKind(node,scope);
      if(literal&&kernelLayout)decorateLiteral(node,start,literal,scope);
      if(scope.literal==='alltt'&&node.type.name==='mathBlock')
        signature+='|alltt-math:'+start+':'+(node.attrs?.latex??'');
      if(kernelLayout&&pending.length&&['mathBlock','raw','codeBlock'].includes(node.type.name)){
        const block=editor.view.nodeDOM(start);
        const slots=xeWrapInterruptionLines(block);
        if(slots){
          flushParagraphs();
          let wrapsCode=false;
          for(const wrap of pending){
            if(!/^wrap(?:figure|table|float)$/.test(wrap.attrs.wrapKind??''))continue;
            if(wrap.remaining===null)anchorWrap(wrap,parseFloat(getComputedStyle(block).lineHeight)||16,block);
            if(wrap.remaining>0){
              wrap.remaining=Math.max(0,wrap.remaining-slots);
              wrap.afterInterruption=true;
              wrapsCode||=node.type.name!=='mathBlock';
            }
          }
          if(wrapsCode){
            entries.push(Decoration.node(start,start+node.nodeSize,{'data-tex-wrap-code':''}));
            signature+='|wrap-code:'+start;
          }
        }
        return false;
      }
      if(literal)return false;
      if(node.attrs?.algorithmLine)return false;
      if(!['paragraph','heading'].includes(node.type.name)||!node.content.size)return;
      const element=editor.view.nodeDOM(start);if(!element?.offsetWidth||getComputedStyle(element).visibility==='hidden')return false;
      const style=getComputedStyle(element);
      const elementRect=element.getBoundingClientRect();
      const elementTranslationY=elementTranslateY(element)*zoom;
      const elementTop=elementRect.top-elementTranslationY;
      const topLevel=classFrame&&element.parentElement===editor.view.dom;
      // Theorem and proof labels share a line with the first paragraph.
      // An inline paragraph's own rectangle measures its existing ink, not
      // the line it may occupy. Reusing that width causes successive passes
      // to wrap even a single short word in a wide theorem.
      const inlineTheorem=style.display==='inline'&&element.parentElement?.hasAttribute('data-theorem');
      const container=inlineTheorem?element.parentElement:element;
      const boxStyle=inlineTheorem?getComputedStyle(container):style;
      const boxRect=inlineTheorem?container.getBoundingClientRect():elementRect;
      const leftInset=parseFloat(boxStyle.paddingLeft)+parseFloat(boxStyle.borderLeftWidth);
      const rightInset=parseFloat(boxStyle.paddingRight)+parseFloat(boxStyle.borderRightWidth);
      const titleShape=kernelLayout&&node.type.name==='heading'&&style.getPropertyValue('--tex-title-shape');
      const baseWidth=(topLevel&&!titleShape?cssLengthPx(classFrame.lineWidth):0)||boxRect.width/zoom-leftInset-rightInset;
      const displayContinuation=kernelLayout&&node.attrs.afterDisplay&&!node.attrs.explicitIndent&&
        editor.state.doc.resolve(start).nodeBefore?.type.name==='mathBlock';
      // List item paragraphs take their first-line indent from the resolved
      // label box (\itemindent, or the description term width) and later
      // paragraphs from \listparindent. Reading the published variables keeps
      // the breaker, CSS box and pagination on the same TeX lengths.
      const listItem=element.closest('td,th')?null:element.closest('li,dd');
      const listRoot=listItem?.parentElement?.matches('ul,ol,dl')?listItem.parentElement:null;
      let indent=displayContinuation?0:parseFloat(style.textIndent)||0;
      if(listRoot&&listItem&&!displayContinuation){
        const itemStyle=getComputedStyle(listItem);
        const firstIndent=parseFloat(itemStyle.getPropertyValue('--list-first-indent'));
        const paragraphIndent=parseFloat(itemStyle.getPropertyValue('--list-listparindent'));
        const expected=element.previousElementSibling?paragraphIndent:firstIndent;
        // Respect an explicit local text-indent (\noindent and similar) that
        // differs from the list variable instead of overwriting it.
        if(Number.isFinite(expected)&&Math.abs(expected-indent)<.5)indent=expected;
      }
      if(titleShape==='hang')indent=0;
      if(titleShape==='block')indent=parseFloat(style.getPropertyValue('--tex-title-label-advance'))||0;
      let firstLineGlue=null;
      if(inlineTheorem){
        const first=element.getClientRects()[0];
        if(!first)return false;
        indent=Math.max(0,style.direction==='rtl'?(boxRect.right-first.right)/zoom-rightInset:(first.left-boxRect.left)/zoom-leftInset);
        // The generated label is outside the editable paragraph. Include its
        // word glue and amsthm's 5pt plus 1pt minus 1pt separator in line 1.
        // Remove the previous correction before measuring the natural indent.
        if(amsHeads&&container.dataset.theorem!=='proof'&&container.dataset.theoremHeading){
          const head=getComputedStyle(container,'::before');
          const spaces=container.dataset.theoremHeading.match(/ /g)?.length??0;
          const width=spaces*measure(' ',head),pt=96/72.27;
          const offset=5*pt-(parseFloat(head.marginInlineEnd)||0);
          indent+=offset-(parseFloat(style.marginInlineStart)||0);
          firstLineGlue={offset,stretch:pt+width/2,shrink:pt+width/3};
        }
      }
      // TeX takes the interline glue (and the glue's 0.08\baselineskip) from
      // the \baselineskip at \par, so a paragraph-level declaration snapshot
      // replaces the class frame value and the computed style carries it.
      const localBaseline=topLevel&&node.type.name==='paragraph'&&node.attrs?.texDeclaration?.lineHeight;
      const classBaseline=topLevel&&node.type.name==='paragraph'&&!localBaseline?cssLengthPx(classFrame.baselineSkip):0;
      const lineHeightLayout=classBaseline||parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.2||16;
      const lineHeight=lineHeightLayout*zoom;
      for(let index=pending.length-1;index>=0;index--){
        const wrap=pending[index];
        if(!wrap.afterInterruption)continue;
        // Display spacing changes after line breaking. Use the final paragraph
        // top and leave the usual quarter-line clearance even at zero slots:
        // a fraction of a pixel of float overlap indents an entire line.
        const band=(wrap.remaining-.25)*lineHeight;
        const alignWrap=()=>{
          const top=element.getBoundingClientRect().top-elementTranslateY(element)*zoom;
          const bottom=wrap.dom.getBoundingClientRect().bottom-elementTranslateY(wrap.dom)*zoom;
          wrap.marginBottom=(top+band-bottom)/zoom;
          wrap.dom.style.marginBlockEnd=wrap.marginBottom.toFixed(2)+'px';
        };
        if(wrapAdjustments)wrapAdjustments.push(alignWrap);
        else alignWrap();
        wrap.afterInterruption=false;
        if(!wrap.remaining)pending.splice(index,1);
      }
      const active=pending.filter(wrap=>wrap.remaining>0||
        wrap.remaining===null&&(!wrap.anchor||wrap.anchor===element));
      const incoming=active.map(wrap=>({...wrap}));
      if(active.length)wrappedParagraphs.add(node);
      for(const wrap of active){
        if(wrap.remaining===null)anchorWrap(wrap,lineHeightLayout,element);
      }
      // TeX narrows the first n lines after the figure, even across paragraphs.
      const wraps=active.map(wrap=>{
        const image=wrap.dom,imageStyle=getComputedStyle(image);
        const side=image.dataset.wrapResolvedSide;
        const resolved=side==='left'?'l':'r';
        const localEm=parseFloat(style.fontSize)||16;
        const widthValue=texLengthToPx(wrap.attrs.wrapWidth)??
          wrapWidthPx(wrap.attrs.wrapWidth,baseWidth,{em:localEm,ex:localEm*.43});
        // A 0pt width selects the figure's own width (wrapfig manual).
        const width=widthValue||image.getBoundingClientRect().width/zoom;
        const columnsep=parseFloat(/^l$/.test(resolved)?imageStyle.marginInlineEnd:imageStyle.marginInlineStart)||0;
        const overhang=wrap.overhang;
        return {rect:{top:elementTop,bottom:elementTop+wrap.remaining*lineHeight,width},width,side:resolved,anchor:wrap.anchor,
          logicalSide:side,columnsep,overhang,remaining:wrap.remaining,marginTop:wrap.marginTop??0,marginBottom:wrap.marginBottom??0};
      });
      const consume=lines=>{
        for(const wrap of active)wrap.remaining=Math.max(0,wrap.remaining-lines);
        for(let index=pending.length-1;index>=0;index--)if(pending[index].remaining!==null&&pending[index].remaining<=0)pending.splice(index,1);
      };
      const estimate=()=>Math.max(1,Math.round(elementRect.height/lineHeight));
      const isHeading=node.type.name==='heading',cell=element.closest('td,th'),inTable=Boolean(cell);
      const table=cell?.closest('table');
      // The legacy column scanner does not understand X; use the verified
      // tabularx preamble so its ordinary l/c/r cells stay in horizontal mode.
      const sourceSpecs=kernelLayout&&table?.lineaeTabularx?.specs;
      const specs=sourceSpecs||(table?.dataset.columns?columnSpecs(table.dataset.columns):null);
      const column=cell?[...cell.parentElement.cells].slice(0,cell.cellIndex).reduce((sum,sibling)=>sum+sibling.colSpan,0):-1;
      const naturalTableCell=cell?.colSpan===1&&specs?.[column]?.width===null&&
        !cell.style.getPropertyValue('--tabularx-x-weight')&&!cell.style.getPropertyValue('--tex-multirow-width')&&
        !cell.style.getPropertyValue('--tex-cellbox-width');
      // CSS columns and wrapfloats still own their own horizontal flow; the
      // paragraph breaker cannot publish line boxes into those layouts.
      if(!inTable&&element.closest('[data-columns],.image-wrap-left,.image-wrap-right')){
        if(active.length)consume(estimate());
        return false;
      }
      // A new formula can grow when the math font replaces its fallback.
      // Keep browser wrapping until the font loadingdone pass measures it.
      if(loadingMath&&!spacingOnly&&!active.length&&!inTable&&!isHeading&&
          !element.hasAttribute('data-tex-paragraph')&&hasInlineMath(node))return false;
      // The nearest source-backed environment contributes its babel language
      // and its part's leading line-breaking parameters; everything else comes
      // from the document snapshot.
      const scoped={...options,...scope.parameters,...(scope.language?{hyphenation:scope.language==='english'?'english':'none'}:{})};
      if(scoped.hyphenationDisabled)scoped.hyphenation='none';
      // Alignment is part of the paragraph's TeX line-breaking state, not a
      // CSS-only overlay. A source paragraph's own wrapper/attr wins, then a
      // centered/flush environment's CSS, then ragged2e[document]'s global
      // RaggedRight default, and finally the kernel justified default.
      const cssAlign=style.textAlign;
      const documentAlign=scoped.inlinePackages?.ragged2e?.defaultAlign??null;
      // Once we publish data-tex-paragraph, pages.css forces text-align:left so
      // every visual line can be positioned by the breaker. That CSS value is
      // our own output, not an authored alignment; read the published value and
      // fall back to the document default instead.
      const publishedAlign=element.getAttribute('data-tex-align');
      const alignment=node.attrs?.align ?? publishedAlign ??
        (element.hasAttribute('data-tex-paragraph') ? documentAlign??'justify'
          : ['left','right','center'].includes(cssAlign)?cssAlign:documentAlign??'justify');
      // \RaggedRight, \Centering and \raggedleft all set \parindent=0.
      if(!isHeading&&alignment!=='justify')indent=0;
      if(work)work.paragraphs++;
      const shape=prepareTokens(editor,node,start,element,{...scoped,linewidthPx:baseWidth,parindentPx:indent,baselineSkipPx:classBaseline||undefined},profile,metric,baseWidth,style,zoom);
      if(profile.engine==='lualatex' && paragraphPosition===null && !active.length){
        paragraphs.push({shape,decorate});
        if(paragraphs.length===64)flushParagraphs();
      }else{
        decorate(fontMetrics.batch(shape));
      }
      return false;

      function decorate({items,trailingSpaces,style:paragraphFont,letterSpacingRuns,italicRuns,lettrine:lettrineMeta,declaredAlign}){
        // Keep natural inter-script advances while the browser owns wrapping.
        // Never carry a computed line break across an edit.
        if(spacingOnly){
          entries.push(Decoration.node(start,start+node.nodeSize,{style:'text-autospace:no-autospace'}));
          for(const item of items){
            if(item.type==='glue'&&item.cjk&&item.from===item.to&&item.width)
              entries.push(widget(item.from,'tex-interchar-glue',item.width));
          }
          return;
        }
        const widthAt=line=>wrapLineWidthAt(line,{elementTop,lineHeight,baseWidth,wraps,zoom});
        const verseBreakIndent=kernelLayout&&element.closest('blockquote[data-latex-environment="verse"]');
        const wrapOptions=wraps.length?{...scoped,tolerance:9999}:scoped;
        // An in-paragraph \RaggedRight/\Centering declaration is part of the
        // measured shape; the paragraph attr and document default still win at
        // the call sites that set them earlier.
        const effectiveAlignment=node.attrs?.align??declaredAlign??alignment;
        const ragged=(kernelLayout&&isHeading&&style.getPropertyValue('--tex-title-ragged')==='1')||
          (!isHeading&&!inTable&&effectiveAlignment!=='justify');
        const abstract=element.parentElement;
        const amsLabel=page?.dataset.abstractKind==='ams'&&!documentStyle?.fonts?.serif&&
          abstract.matches('blockquote[data-latex-environment="abstract"]')&&
          element===abstract.querySelector(':scope > p')&&abstract.dataset.abstractName
          ? abstract.dataset.abstractName+'.' : '';
        const amsLabelWidth=amsLabel?fontMetrics.measure(amsLabel,{
          ...paragraphFont,font:'',fontFamily:'"Latin Modern Roman Caps",'+paragraphFont.fontFamily,
        })+5*96/72.27:0;
        const lettrineLayout=lettrineMeta?lettrineParshape(lettrineMeta,
          scoped.inlinePackages?.lettrine?.defaults??{},
          {measure,font:paragraphFont,em:parseFloat(paragraphFont.fontSize)||16,
            baseline:lineHeightLayout}):null;
        const lineIndent=line=>lettrineLayout?lettrineLayout.indentAt(line):
          (line===0?amsLabelWidth+(effectiveAlignment==='justify'?indent:0):0);
        const paragraph=native?.paragraphs.get(start);
        const plan=paragraph
          ? nativeProseLinePlan(paragraph,native.pages,items)
          : optimumParagraph(items,(line,afterForced)=>naturalTableCell?1e6:widthAt(line)-(verseBreakIndent&&afterForced?lineIndent(0):lineIndent(line)),{...wrapOptions,firstLineGlue,ragged,texFinalPass:profile.texFinalPass,emergencyStretch:scoped.emergency?texDimension(scoped.emergency,parseFloat(style.fontSize)):0});
        if(!plan){if(active.length)consume(estimate());return;}
        // TeX may ship an unavoidable overfull line. Keep unbreakable text
        // reachable in the editor without adding breaks to imported source.
        if(!paragraph && profile.texFinalPass && !naturalTableCell && plan.lines.some(line=>{
          if(line.natural<=line.width || line.ratio!==-1)return false;
          let excess=line.natural-line.width;
          for(let i=line.start;i<line.end;i++)excess-=items[i].shrink??0;
          return excess>1;
        })){
          if(active.length)consume(estimate());
          return;
        }
        // The token stream ends with infinite glue and a forced penalty. If the
        // optimizer leaves them on a trailing line with no text, rendering a
        // break widget there makes ProseMirror append a separator/trailing <br>,
        // which appears as an empty line inside the paragraph.
        while(plan.lines.length>1){
          const last=plan.lines.at(-1);
          const content=items.slice(last.start,last.end).some(item=>item.type==='box'||(item.type==='glue'&&item.to>item.from&&item.stretch<1e10));
          if(content)break;
          plan.lines.pop();
        }
        if(active.length){
          const geometry=wraps.map(({width,columnsep,overhang,remaining,marginTop,marginBottom})=>
            [width,columnsep,overhang,remaining,marginTop,marginBottom].join(',')).join(';');
          const outgoing=wraps.map(({remaining})=>Math.max(0,remaining-plan.lines.length)).join(',');
          sameWrap=previousWrap?.geometry===geometry&&previousWrap.outgoing===outgoing;
          wrapContexts.set(node,{incoming,geometry,outgoing});
        }
        const ligature=item=>{
          if(item.quoteLigature)entries.push(Decoration.inline(item.from,item.to,{class:'tex-quote-ligature','data-tex-ligature':item.quoteLigature,
            style:'font-size:0;--tex-ligature-font:'+item.font}));
        };
        // XeLaTeX measures a line from its glyph ink; sizes runs collapse their
        // CSS line box (pages.css), so each line's TeX ascent comes from a strut.
        const vertical=profile.engine==='xelatex'&&context?(()=>{
          const cjkFamily=(isHeading&&style.getPropertyValue('--tex-heading-cjk-family'))||style.getPropertyValue('--tex-cjk-font-family')||profile.cjk?.family||'FandolSong';
          const cjkFont={fontStyle:style.fontStyle,fontWeight:style.fontWeight,fontSize:style.fontSize,fontFamily:cjkFamily};
          const fallbackDepth=inkMetrics('中',cjkFont)?.d??0;
          // Each cell starts its own vertical list. A deep fraction in the
          // previous cell is already accounted for by the table row.
          const firstDepth=cell&&element===cell.firstElementChild?fallbackDepth:previousDepth??fallbackDepth;
          const ink=plan.lines.map(line=>{
            let height=0,depth=0;
            for(let index=line.start;index<line.end;index++){
              const item=items[index];
              if(item.inkAsc===undefined)continue;
              if(item.inkAsc>height)height=item.inkAsc;
              if(item.inkDesc>depth)depth=item.inkDesc;
            }
            return {height,depth:height?depth:firstDepth};
          });
          // LaTeX \lineskip is 1pt (96/72.27 px) with \lineskiplimit 0pt.
          return {extras:interlineExtras(ink,{lineHeight:lineHeightLayout,lineskip:96/72.27,firstDepth}),probe:containsCjk(node.textContent)?'中':'x',lines:ink};
        })():null;
        if(vertical?.lines.length){previousDepth=vertical.lines.at(-1).depth;blockDepths.set(element,previousDepth);}
        if(!paragraph&&!amsLabel&&plan.lines.length===1&&plan.lines[0].ratio>=0&&!containsCjk(node.textContent)&&
            !items.some(item=>item.smallWidth!=null)&&!items.some(item=>item.mathFieldDepth!==undefined)){
          for(const item of items)ligature(item);
          if(active.length)consume(1);
          return;
        }
        const nodeStyle=[];
        if(firstLineGlue&&!paragraph&&!ragged){
          const {ratio}=plan.lines[0];
          const adjustment=firstLineGlue.offset+ratio*(ratio<0?firstLineGlue.shrink:firstLineGlue.stretch);
          nodeStyle.push('margin-inline-start:'+adjustment.toFixed(3)+'px');
          signature+='|head:'+adjustment.toFixed(3);
        }
        if(amsLabel)nodeStyle.push('--tex-ams-abstract-label-width:'+amsLabelWidth+'px');
        if(displayContinuation)nodeStyle.push('text-indent:0');
        if(paragraph&&plan.lineHeight)nodeStyle.push('line-height:'+plan.lineHeight+'px');
        if(lettrineLayout){
          nodeStyle.push('position:relative','text-indent:'+lettrineLayout.firstIndent.toFixed(2)+'px');
        }else if(!isHeading&&!inTable&&effectiveAlignment!=='justify'){
          nodeStyle.push('text-align:'+effectiveAlignment,'text-indent:0');
        }
        entries.push(Decoration.node(start,start+node.nodeSize,{'data-tex-paragraph':'true','data-tex-engine':profile.engine,
          ...(amsLabel?{'data-tex-ams-abstract-label':amsLabel}:{}),
          ...(!isHeading&&!inTable&&effectiveAlignment!=='justify'?{'data-tex-align':effectiveAlignment}:{}),
          ...(lettrineLayout?{'data-tex-lettrine':'true'}:{}),
          ...(nodeStyle.length?{style:nodeStyle.join(';')}:{})}));
        if(paragraph){
          native.ranges.push([start,start+node.nodeSize]);
          if(native.pageBreaks)for(let i=1;i<plan.lines.length;i++){
            const page=paragraph.rows[i].page,position=items[plan.lines[i].start]?.from;
            if(Number.isInteger(position) && page===paragraph.rows[i-1].page+1)
              native.pageBreaks.set(position,page);
          }
        }
        if(lettrineLayout){
          // The initial is a box outside the editable text. It is absolutely
          // positioned over the reserved parshape indent; the rest of the
          // paragraph keeps its ordinary line boxes.
          entries.push(Decoration.widget(start+1,()=>{
            const cap=document.createElement('span');cap.className='tex-lettrine-cap';
            cap.contentEditable='false';cap.setAttribute('aria-hidden','true');
            cap.textContent=lettrineLayout.initial;
            cap.style.cssText='position:absolute;left:'+(-lettrineLayout.lhang*lettrineLayout.capWidth).toFixed(2)+
              'px;top:'+(-lettrineLayout.lraise*lettrineLayout.capFontSize).toFixed(2)+
              'px;font-size:'+lettrineLayout.capFontSize.toFixed(2)+'px;line-height:1;pointer-events:none;';
            return cap;
          },{side:-1,key:'lettrine'+start}));
        }
        // soul's \so/\caps letter spacing is per run, not a paragraph-wide
        // declaration. The inner word skip is applied as extra word-spacing.
        const runEm=parseFloat(paragraphFont.fontSize)||16;
        for(const run of letterSpacingRuns??[]){
          const letter=(Number(run.letterSpacing.letter)||0)*runEm;
          const inner=(Number(run.letterSpacing.inner)||0)*runEm;
          const word=Math.max(0,inner-letter);
          entries.push(Decoration.inline(start+1+run.from,start+1+run.to,
            {style:'letter-spacing:'+letter+'px;word-spacing:'+word+'px;text-indent:0'}));
          signature+='|ls:'+run.from+','+run.to+','+letter.toFixed(2)+','+word.toFixed(2);
        }
        // ulem's default (no normalem) turns emphasis into an underline and
        // leaves the face upright. Without a parse-time package flag the model
        // cannot distinguish \emph from \textit, so this applies to italic runs.
        if(!isHeading&&!inTable&&scoped.inlinePackages?.ulem?.ulForEm){
          for(const run of italicRuns??[])entries.push(Decoration.inline(start+1+run.from,start+1+run.to,
            {style:'font-style:normal;text-decoration:underline'}));
          signature+='|ulforem:'+(italicRuns??[]).map(run=>run.from+','+run.to).join(';');
        }
        const spaceWidth=measure(' ',paragraphFont);
        for(const space of trailingSpaces){
          const spacing=space.explicitSpace||editable.hasAttribute('data-lua-document')?0:-(space.spaceWidth??spaceWidth);
          entries.push(Decoration.inline(space.from,space.to,{class:'tex-word-glue',style:'white-space:pre;word-spacing:'+spacing+'px;text-indent:0'}));
          signature+='|space:'+space.from+','+space.to+','+spacing;
        }
        let strutSignature='';
        for(const [lineNumber,line] of plan.lines.entries()){
          const last=lineNumber===plan.lines.length-1;
          // \parfillskip takes the final line's stretch. Its ordinary glue can still shrink.
          const ratio=last?Math.min(0,line.ratio):line.ratio;
          const leftWrap=wraps.find(wrap=>wrap.anchor&&wrap.side==='l'&&lineNumber<wrap.remaining);
          if(leftWrap){
            const first=items[line.start];
            const position=first.type==='glue'?first.to:first.from;
            entries.push(widget(position,'tex-interchar-glue',leftWrap.width+leftWrap.columnsep-leftWrap.overhang));
          }
          if(lettrineLayout&&lineNumber>0&&lineNumber<lettrineLayout.shaped){
            const indent=lettrineLayout.indentAt(lineNumber);
            if(indent>0.5){
              const first=items[line.start];
              const position=first?Math.max(first.from,first.to):start+1+node.content.size;
              entries.push(widget(position,'tex-interchar-glue',indent));
            }
          }
          if(vertical&&vertical.extras[lineNumber]>0.05){
            const extra=vertical.extras[lineNumber],first=items[line.start];
            entries.push(lineStrut(first.type==='glue'?Math.max(first.from,first.to):first.from,naturalLineAscent(element,vertical.probe)+extra,lineNumber));
            strutSignature+=lineNumber+':'+extra.toFixed(2)+',';
          }
          for(let index=line.start;index<line.end;index++){
            const item=items[index];
            if(item.mathWidth!==null&&item.mathWidth!==undefined)resizeMathSpacing(editor.view.nodeDOM(item.from)?.querySelector('math-field'),ratio);
            if(item.mathFieldDepth!==undefined&&vertical)constrainMathDescent(editor.view.nodeDOM(item.from)?.querySelector('math-field'),item,lineHeightLayout-naturalLineAscent(element,vertical.probe));
            if(item.simpleMath||item.mathWidth!==null&&item.mathWidth!==undefined){
              // TeX keeps inline math as nodes in the paragraph list, so its
              // internal atom glue is part of the line's stretch and shrink.
              const mathWidth=item.mathWidth===null||item.mathWidth===undefined?item.mathWidth:item.mathWidth+ratio*(ratio<0?item.shrink:item.stretch);
              entries.push(Decoration.node(item.from,item.to,{...(item.simpleMath?{class:'tex-simple-math'}:{}),...(mathWidth!==null&&mathWidth!==undefined?{style:'width:'+mathWidth+'px'}:{})}));
            }
            // The CJK punctuation font splits ascent/descent differently from the
            // paragraph strut; inheriting its line-height deepens every such line.
            if(item.punctuation)entries.push(Decoration.inline(item.from,item.to,{class:'tex-cjk-punctuation',style:'font:'+item.font+';line-height:0;margin-left:'+(-item.before)+'px;margin-right:'+(-item.after)+'px'}));
            ligature(item);
            if(item.type!=='glue'||item.stretch>=1e10)continue;
            const adjusted=item.width+ratio*(ratio<0?item.shrink:item.stretch),size=item.cjk?adjusted:Math.max(0,adjusted);
            if(item.to>item.from){
              // Keep the native IME text run intact when no spacing adjustment is needed.
              if(item.naturalSpace&&size===item.spaceWidth)continue;
              // Negative word spacing cannot compress a space past zero.
              const advance=item.cjk&&size<0?0:size;
              entries.push(Decoration.inline(item.from,item.to,{class:'tex-word-glue',style:'white-space:pre;word-spacing:'+(advance/(item.to-item.from)-(item.spaceWidth??spaceWidth))+'px;text-indent:0'}));
              if(advance!==size)entries.push(widget(item.from,'tex-interchar-glue',size));
            }
            else if(size)entries.push(widget(item.from,'tex-interchar-glue',size));
          }
          const end=items[line.end];
          if(!last){
            if(end.type==='glue'&&end.to>end.from){
              // Collapse the advance of actual spaces, without hiding letters
              // the browser IME may temporarily place in the same inline run.
              const styleValue=document.body.classList.contains('native-tex-hybrid')
                ? 'white-space:pre;word-spacing:'+(-spaceWidth)+'px;text-indent:0'
                : 'font-size:0;line-height:0';
              entries.push(Decoration.inline(end.from,end.to,{class:'tex-word-glue',style:styleValue}));
            }
            if(end.hyphen&&!end.explicit)entries.push(widget(end.from,'tex-discretionary-hyphen'));
            // A visual break is a view decoration, never a hardBreak/source edit.
            if(!end.forced)entries.push(widget(end.to,'tex-paragraph-break'));
            else if(verseBreakIndent)entries.push(widget(end.to,'tex-interchar-glue',lineIndent(0)));
          }
        }
        signature+='|'+start+':'+baseWidth+':'+effectiveAlignment+':'+amsLabel+':'+amsLabelWidth+':'+
          (lettrineLayout?[lettrineLayout.initial,lettrineLayout.lines,lettrineLayout.shaped,
            lettrineLayout.capWidth.toFixed(2),lettrineLayout.firstIndent.toFixed(2)].join(','):'')+':'+
          wraps.map(w=>w.remaining+','+w.width.toFixed(1)+','+w.columnsep.toFixed(1)+','+w.overhang.toFixed(1)+','+w.side+','+w.marginTop.toFixed(2)+','+w.marginBottom.toFixed(2)).join(';')+':'+items.map(item=>item.punctuation && metric ? [item.width,item.before,item.after,item.font].join('/') : item.width.toFixed(3)).join(',')+':'+plan.lines.map(line=>line.end+','+line.ratio.toFixed(5)).join(';')+'|'+strutSignature;
        if(active.length)consume(plan.lines.length);
      }
    };
    // Environment scope comes from the source-backed blockquote itself; parts
    // carry the assignments that led their content, so leaving the blockquote
    // restores the outer scope with no extra stack.
    const partScope=(node,index,scope)=>{
      const saved=node.attrs?.environmentSource;
      const part=saved?.parts?.find(part=>index>=part.index&&index<part.index+part.count);
      return part?.parameters?{language:scope.language,parameters:{...scope.parameters,...part.parameters}}:scope;
    };
    const enterScope=(block,scope)=>{
      if(block.attrs?.allttSource||block.attrs?.latexEnvironment==='alltt')return {...scope,literal:'alltt'};
      const saved=block.attrs?.environmentSource;
      return saved?{language:saved.language??scope.language,parameters:scope.parameters}:scope;
    };
    const walk=(node,start,scope)=>{
      node.forEach((child,offset,index)=>{
        const at=start+1+offset,childScope=partScope(node,index,scope);
        if(child.type.name==='blockquote')walk(child,at,enterScope(child,childScope));
        else if(child.isTextblock||child.isLeaf)visit(child,at,childScope);
        else walk(child,at,childScope);
      });
    };
    if(native){
      for(const [position,paragraph] of native.paragraphs)visit(paragraph.entry.node,position);
      flushParagraphs();
      return entries;
    }
    if(paragraphPosition!==null){
      const {doc}=editor.state,node=doc.nodeAt(paragraphPosition);
      let scope={parameters:{}};
      const position=doc.resolve(paragraphPosition);
      for(let depth=0;depth<=position.depth;depth++){
        const ancestor=position.node(depth);
        if(ancestor.type.name!=='blockquote')continue;
        if(ancestor.attrs?.allttSource||ancestor.attrs?.latexEnvironment==='alltt'){
          scope={...scope,literal:'alltt'};continue;
        }
        const part=ancestor.attrs?.environmentSource?.parts?.find(part=>position.index(depth)>=part.index&&position.index(depth)<part.index+part.count);
        scope={language:ancestor.attrs?.environmentSource?.language??scope.language,parameters:{...scope.parameters,...part?.parameters}};
      }
      if(previousWrap)pending.push(...previousWrap.incoming.map(wrap=>({...wrap})));
      previousDepth=precedingDepth(editor.view.nodeDOM(paragraphPosition));
      visit(node,paragraphPosition,scope);
      if(previousWrap&&!sameWrap)return false;
      const previous=key.getState(editor.state);
      const next=clearBlockLayout(previous,doc,[paragraphPosition,node.nodeSize,node.nodeSize]).add(doc,entries);
      lastSignature='';
      if(!next.eq(previous)){
        running=true;
        try{editor.view.dispatch(editor.state.tr.setMeta(key,next).setMeta('addToHistory',false));}finally{running=false;}
      }
      return;
    }
    wrappedParagraphs=new WeakSet();
    wrapContexts=new WeakMap();
    overlappingWraps=false;
    previousDepth=null;
    walk(editor.state.doc,-1,{parameters:{}});
    flushParagraphs();
    if(kernelLayout)for(const caption of editor.view.dom.querySelectorAll('.table-caption-widget')){
      layoutCaption(caption,caption.querySelector(':scope > .table-caption-text'),
        caption.querySelector(':scope > .table-caption-label'),()=>layoutXeTableCaption(caption,{...options},profile,metric,fontMetrics));
    }
    if(signature===lastSignature)return;lastSignature=signature;
    const decorations=DecorationSet.create(editor.state.doc,entries);
    running=true;
    try{
      mountDocumentFormulas(editor,()=>editor.view.dispatch(editor.state.tr.setMeta(key,decorations).setMeta('addToHistory',false)));
    }finally{running=false;}
  }
  function invalidate(){lastSignature='';captionLayouts=new WeakMap();blockDepths=new WeakMap();}
  function reconcileProse(doc,frame,pages){
    if(doc && (doc!==editor.state.doc || editor.view.composing || profile?.engine!=='lualatex'))return false;
    let next=null;
    if(frame && (editable.closest('.document-page')?.dataset.globalColumns??'1')==='1'){
      // A movable left wrap uses per-line indentation widgets owned by the
      // predictive float pass. Preserve those decorations until verified.
      const leftWrap=editable.querySelector('.document-image[data-wrap="true"][data-wrap-movable="true"]:not([data-wrap-resolved-side="right"])');
      const paragraphs=new Map();
      for(const paragraph of frame.byPosition.values()){
        const {position,node,element,text}=paragraph.entry;
        if(editable.contains(element) && text && node.type.name==='paragraph' &&
            !(leftWrap && wrappedParagraphs.has(node)) &&
            !(paragraph.entry.inlineMath && element.contains(document.activeElement)) &&
            !element.closest('td,th,[data-columns]') &&
            doc.nodeAt(position)===node && getComputedStyle(element).direction==='ltr')
          paragraphs.set(position,paragraph);
      }
      const candidate={doc,paragraphs,pages,ranges:[],pageBreaks:frame.paper?new Map():null};
      const entries=paragraphs.size ? layout(current,null,null,null,{native:candidate}) : [];
      // Use the neighbour's verified baseline to place a standalone display.
      // MathLive keeps its own DOM, focus, selection and intrinsic height.
      for(const {entry,rows} of frame.byPosition.values()){
        const {node,element,position}=entry;
        if(node.type.name!=='mathBlock' || rows.length!==1 || element.parentElement!==editable ||
            doc.nodeAt(position)!==node || element.contains(document.activeElement))continue;
        const [row]=rows,page=pages.get(row.page);
        const before=frame.byElement.get(element.previousElementSibling);
        const after=frame.byElement.get(element.nextElementSibling);
        const prev=before?.rows.at(-1),nextRow=after?.rows[0];
        if(!page?.exact || prev?.page!==row.page || !paragraphs.has(before.entry.position) || !before.stops)continue;
        const scale=page.dl.page_height*CSS_PER_SP;
        const p=before.entry.element;
        const descent=parseFloat(getComputedStyle(p).lineHeight)-naturalLineAscent(p,'x');
        const above=(row.top-prev.baseline)*scale-descent;
        if(!Number.isFinite(above) || above<0)continue;
        let style='--lua-display-above:'+above+'px', sides='above';
        if(nextRow?.page===row.page && paragraphs.has(after.entry.position) && after.stops){
          const below=(nextRow.baseline-row.bottom)*scale-naturalLineAscent(after.entry.element,'x');
          if(Number.isFinite(below) && below>=0){
            style+=';--lua-display-below:'+below+'px';
            sides='both';
          }
        }
        entries.push(Decoration.node(position,position+node.nodeSize,{'data-lua-display-spacing':sides,style}));
      }
      if(entries.length)next={doc,ranges:candidate.ranges,pageBreaks:candidate.pageBreaks,entries};
    }
    if(!next && !proof)return false;
    proof=next;
    mountDocumentFormulas(editor,()=>editor.view.updateState(editor.state));
    return true;
  }
  function refreshTypingSpacing(position){
    const node=editor.state.doc.nodeAt(position);
    if(!node || !containsCjk(node.textContent) ||
        !(node.childCount>1 || /[a-z0-9]/i.test(node.textContent)))return;
    layout(current,position,null,null,{spacingOnly:true});
  }
  return {layout,refreshTypingSpacing,reconcileProse,
    nativePageStart:position=>proof?.doc===editor.state.doc?proof.pageBreaks?.get(position):undefined,
    isWrapped:node=>wrappedParagraphs.has(node), hasOverlappingWraps:()=>overlappingWraps, invalidate, setProfile(next) {
    if (profile === next) return;
    proof=null;
    if(profile?.engine==='xelatex'&&next?.engine!=='xelatex')for(const caption of editor.view.dom.querySelectorAll('.document-image:not([data-subfigure="true"]) > figcaption,.table-caption-widget')){
      const captionText=caption.querySelector(':scope > .document-caption-text,:scope > .table-caption-text');
      if(!captionText)continue;
      captionText.style.removeProperty('white-space');
      captionText.querySelectorAll('br[data-tex-caption-break],span[data-tex-caption-glue]').forEach(node=>node.remove());
      captionText.querySelectorAll('span[data-tex-caption-punctuation],span[data-tex-caption-word-glue],span[data-tex-caption-box]').forEach(span=>span.replaceWith(...span.childNodes));
      captionText.normalize();
      caption.querySelector(':scope > .document-caption-label,:scope > .table-caption-label')?.style.removeProperty('word-spacing');
      caption.style.removeProperty('--caption-label-sep');
    }
    profile=next; invalidate(); fontMetrics.clear();
    setFormulaProfile(editor.view.dom,next?.engine ?? 'unresolved');
    if (!next) editor.view.dispatch(editor.state.tr.setMeta(key,DecorationSet.empty).setMeta('addToHistory',false));
  }};
}
