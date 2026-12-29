import {codeListing,serializeListing} from '../../latex/code-listing.mjs';
import {fancyvrbListing} from '../../latex/fancyvrb.mjs';
import {firstRowFormats,richTableRow,wrapCell} from '../../latex/table-spans.mjs';
import { importBlock, importBlocks, serializeAllttBlock, restoreDefinitionMathEnvironments } from '../../latex/blocks.mjs';
import { listLabel, bulletLabel, bulletMarker } from '../../latex/list-numbering.mjs';
import { cjkJoin, escapeText, textCommands, serializeFootnote } from '../../latex/inline.mjs';
import {breakableWordSource} from '../../latex/breakable-word.mjs';
import { serializeImage, serializeSubfigures } from '../../latex/images.mjs';
import {serializeReference,serializeHeadingLabel} from '../../latex/reference-commands.mjs';
import { alignmentLabel, displayEnvironment, subequationsParts } from '../../latex/math-environments.mjs';
import {inlineMathBody,withoutPlaceholders} from '../../latex/math-delimiters.mjs';
export { importBlock, importBlocks };
import {serializeSourceFloat,sizeCommand} from '../../latex/table-floats.mjs';
export {parseTableFloat} from '../../latex/table-floats.mjs';
import {isChapteredClass} from '../../latex/counter-profile.mjs';
import {xcolorBaseName} from '../../latex/colors.mjs';
import {serializeTblr,serializeSourceTable} from '../../latex/tblr.mjs';
import {serializeTextEnvironment} from '../../latex/text-environments.mjs';
import {serializeTabbing} from '../../latex/tabbing.mjs';
import {CUSTOM_LIST_ENVIRONMENTS,serializeCustomList} from '../../latex/custom-lists.mjs';
import {serializeTableStyle} from '../../latex/table-styles.mjs';
import {serializedColumnSpec} from './table-columns.mjs';
import {theoremOpening} from '../../latex/theorem.mjs';
import {serializeMulticolumn} from '../../latex/multicols.mjs';
import {serializeAlgorithmicBlock} from '../../latex/algorithmic.mjs';
import {serializeAlgorithm2eBlock} from '../../latex/algorithm2e.mjs';

function canonicalMathLatex(value){
  return String(value??'')
    .replace(/\\displaystyle\s*\{\s*\\displaystyle\s*\}/g,'\\displaystyle ')
    .replace(/\{\s*\\displaystyle\s*\}/g,'')
    .replace(/\\mathord\s*\{\s*\}/g,'');
}

let serializationClass = 'article';
export function setSerializationClass(name) { serializationClass = (name || 'article').toLowerCase(); }
// Containers whose children are blocks: a block's own serialization ends with
// the blank line before the next block (or the environment's trailer), but
// source-backed spans exclude it, so the parent restores it when missing.
const BLOCK_PARENTS = new Set(['doc','multiColumn','blockquote','theoremBlock','listItem']);
function inlineSource(children,index,options){
  const child=children[index];
  if(child.marks?.some(mark=>mark.type==='typedSpace') && /^ +$/.test(child.text)){
    const left=children[index-1]?.text??'',right=children[index+1]?.text??'';
    // xeCJK may consume the first \space{} between two ideographs.
    // A TeX control space is explicit even with CJKspace disabled.
    if(cjkJoin(left,right)&&child.marks.length===1)return '\\ '.repeat(child.text.length);
    if(child.text.length!==1)return serialize(child,options);
    // Keep a literal separator where ordinary source whitespace survives.
    // A pair of CJK glyphs can discard that separator under CJKspace=false.
    if(/[A-Za-z0-9]$/.test(left)&&/^\S/u.test(right) || /\S$/u.test(left)&&/^[A-Za-z0-9]/.test(right)){
      return serialize({...child,marks:child.marks.filter(mark=>mark.type!=='typedSpace')},options);
    }
  }
  return serialize(child,options);
}
function styledInline(children,depth=0,options){
  let source='';
  for(let index=0;index<children.length;){
    const style=children[index].marks?.find(mark=>mark.type==='latexStyle')?.attrs.stack?.[depth];
    if(!style){source+=inlineSource(children,index++,options);continue;}
    // A font group surrounding an opaque call shares one source wrapper.
    // Split that group where the user toggled its visual mark off.
    const active=child=>!style.requiresMark||child.marks.some(mark=>mark.type===style.requiresMark);
    const enabled=active(children[index]),id=JSON.stringify(style);
    let end=index+1;
    while(end<children.length&&JSON.stringify(children[end].marks?.find(mark=>mark.type==='latexStyle')?.attrs.stack?.[depth])===id&&active(children[end])===enabled)end++;
    const inner=styledInline(children.slice(index,end),depth+1,options);
    source+=enabled?style.before+inner+style.after:inner;
    index=end;
  }
  return source;
}
// Compose one child of a block container. Canonical separators own the edge
// EOLs at block boundaries: a Raw child keeps its inner bytes but not edge
// runs the re-import would re-attribute to the separator (that drift made a
// canonical document stop being a parse fixpoint).
function canonicalChild(parent,child,index,children,options) {
  // Only a paragraph break node needs the cell-safe command. A literal
  // double backslash inside a drawing or formula belongs to that environment.
  const cellBreaks=child.type==='paragraph'&&['tableCell','tableHeader'].includes(parent.type)&&
    child.content?.some(node=>node.type==='hardBreak');
  let value = cellBreaks ? serialize({...child,content:child.content.map(node=>
    node.type==='hardBreak'?{...node,attrs:{source:'\\newline '}}:node)},options) : inlineSource(children,index,options);
  // These containers trim TeX separators around each item/cell. Protect
  // literal paragraph-end spaces without rewriting ordinary source paragraphs.
  if (child.type==='paragraph' && ['listItem','descriptionItem','tableCell','tableHeader'].includes(parent.type) &&
      child.content?.at(-1)?.text?.endsWith(' ')) {
    value=value.replace(/ +(?=\n\n$)/,spaces=>'\\space{}'.repeat(spaces.length));
  }
  // A paragraph that directly follows display math (no blank line) owns the
  // single separator newline: shrink the math's canonical trailing blank run.
  if (child.type === 'mathBlock' && children[index+1]?.attrs?.afterDisplay && value.endsWith('\n\n')) return value.slice(0,-1);
  if (!BLOCK_PARENTS.has(parent.type)) return value;
  // TeX drops horizontal space at paragraph edges on import, so a composed
  // paragraph cannot carry it in canonical form: trim it here or each export
  // would drift once. Direct node serialization keeps edges for the byte
  // proofs the split paths rely on.
  if (child.type === 'paragraph') {
    value = value.replace(/^[ \t]+/, '').replace(/([ \t]+)(\r?\n(?:\r?\n)?)$/, '$2');
  }
  if(child.attrs?.environmentSource||child.attrs?.multicolumnSource||child.attrs?.figureSource){
    const body=value.trimEnd();
    const eol=/\r\n|\r|\n/.exec(body)?.[0]??'\n';
    return body+eol+eol;
  }
  const blank = /(?:\r?\n)[ \t]*(?:\r?\n)[ \t]*$/.test(value);
  if (child.type !== 'raw') {
    if (blank) return value;
    const ending = value.match(/\r?\n[ \t]*$/)?.[0];
    return value + (ending ? (ending.startsWith('\r\n') ? '\r\n' : '\n') : '\n\n');
  }
  const leading = index > 0 ? /^[ \t]*(?:\r?\n[ \t]*)+/ : /(?:)/;
  // A last raw child keeps its exact bytes (region docs round-trip verbatim);
  // the full-document assembly owns the separator before \end{document}.
  if (index === children.length-1) return value.replace(leading, '');
  const body = value.replace(leading, '').replace(/(?:[ \t]*\r?\n[ \t]*)+$/, '');
  const crlf = /\r\n/.test(body);
  return body + (crlf ? '\r\n\r\n' : '\n\n');
}
function listItemCommand(item) {
  const command = item.attrs?.itemCommand ?? '\\item';
  const optional = item.attrs?.itemPoints != null ? item.attrs.itemPoints : item.attrs?.itemLabel;
  return command + (optional == null ? '' : '[' + optional + ']') + ' ';
}
function listItemBody(item, serialize) {
  const text = serialize(item);
  if (item.type === 'descriptionItem') {
    const prefix = '\\item[' + (item.attrs?.term ?? '') + '] ';
    return text.startsWith(prefix) ? text.slice(prefix.length) : text;
  }
  const prefix = listItemCommand(item);
  return text.startsWith(prefix) ? text.slice(prefix.length) : text;
}

// A complex enumitem declaration keeps its complete source. Only an item body
// that still matches its snapshot is patched; any Raw child or noncanonical
// wrapper returns null so the caller keeps the untouched bytes.
function serializeSourceList(node, serialize) {
  const saved = node.attrs?.customListSource;
  if (!saved || !Array.isArray(saved.items) || (node.content ?? []).length !== saved.count) return null;
  const edits = [];
  for (const part of saved.items) {
    const item = node.content[part.index];
    if (!item) return null;
    const current = serialize(item).trim();
    const original = (part.nodes ?? []).map(serialize).join('').trim();
    if (current === original) continue;
    const before = saved.source.slice(part.from, part.to);
    // A definition-driven item may be written with another command
    // (\footnote{...}) or emitted by the environment itself (\item[]). Keep the
    // surrounding bytes and splice only the content inside them.
    const prefix = part.prefix ?? '';
    const suffix = part.suffix ?? '';
    const rawBody = listItemBody(item, serialize).trim();
    const after = (prefix + rawBody + suffix).trim();
    // Canonical serialization uses LF even when the saved wrapper is CRLF;
    // compare normalized text but splice into the original bytes.
    const normalized = text => text.replace(/\r\n?/g, '\n');
    if (normalized(before.trim()) === after) continue;
    const canonicalBefore = part.nodes?.[0]
      ? (prefix + listItemBody(part.nodes[0], serialize).trim() + suffix).trim() : null;
    if (canonicalBefore === null || normalized(before.trim()) !== canonicalBefore) return null;
    if ((item.content ?? []).some(child => child.type === 'raw')) return null;
    const leading = before.match(/^\s*/)[0];
    const trailing = before.slice(leading.length).match(/\s*$/)[0];
    const body = /\r\n/.test(before) ? after.replace(/\n/g, '\r\n') : after;
    edits.push({from: part.from, to: part.to, value: leading + body + trailing});
  }
  return edits.reverse().reduce((source, edit) =>
    source.slice(0, edit.from) + edit.value + source.slice(edit.to), saved.source);
}

// Standard thebibliography keeps every untouched byte, including entries whose
// source spelling is not the canonical export (\emph, line breaks). Only an
// edited item body is spliced into its recorded range; a noncanonical body is
// replaced there by its canonical serialization instead of discarding the edit.
function serializeBibliographyList(node, serialize) {
  const saved = node.attrs?.customListSource;
  if (!saved || !Array.isArray(saved.items) || (node.content ?? []).length !== saved.count) return null;
  const normalized = text => text.replace(/\r\n?/g, '\n');
  const edits = [];
  for (const part of saved.items) {
    const item = node.content[part.index];
    if (!item) return null;
    const current = serialize(item).trim();
    const original = (part.nodes ?? []).map(serialize).join('').trim();
    if (current === original) continue;
    const before = saved.source.slice(part.from, part.to);
    const rawBody = listItemBody(item, serialize).trim();
    if (normalized(before.trim()) === rawBody) continue;
    if ((item.content ?? []).some(child => child.type === 'raw')) return null;
    const leading = before.match(/^\s*/)[0];
    const trailing = before.slice(leading.length).match(/\s*$/)[0];
    const body = /\r\n/.test(before) ? rawBody.replace(/\n/g, '\r\n') : rawBody;
    edits.push({from: part.from, to: part.to, value: leading + body + trailing});
  }
  return edits.reverse().reduce((source, edit) =>
    source.slice(0, edit.from) + edit.value + source.slice(edit.to), saved.source);
}


// amsrefs direct data keeps every untouched entry, header and comment byte.
// Field edits splice only the field value range; structural changes outside the
// modeled key/type/fields keep the stored source instead of guessing a rewrite.
function serializeAmsrefsList(node, serialize) {
  const saved = node.attrs?.customListSource;
  if (!saved || !Array.isArray(saved.items) || (node.content ?? []).length !== saved.count) return null;
  const normalize = text => text.replace(/\r\n?/g, '\n');
  const edits = [];
  for (const entry of saved.items) {
    const item = node.content[entry.index];
    if (!item) return null;
    const current = serialize(item).trim();
    const original = (entry.nodes ?? []).map(serialize).join('').trim();
    if (current === original) continue;
    const fields = entry.fields ?? [];
    const paragraphs = item.content ?? [];
    if (paragraphs.length !== fields.length) return null;
    for (const field of fields) {
      const paragraph = paragraphs[field.index];
      if (!paragraph) return null;
      const currentField = serialize(paragraph).trim();
      const originalField = (field.nodes ?? []).map(serialize).join('').trim();
      if (normalize(currentField) === normalize(originalField)) continue;
      if ((paragraph.content ?? []).some(child => child.type === 'raw')) return null;
      const before = saved.source.slice(field.valueFrom, field.valueTo);
      if (normalize(before.trim()) === normalize(currentField)) continue;
      const value = /\r\n/.test(before) ? currentField.replace(/\n/g, '\r\n') : currentField;
      edits.push({from: field.valueFrom, to: field.valueTo, value});
    }
  }
  return edits.sort((a, b) => b.from - a.from).reduce((source, edit) =>
    source.slice(0, edit.from) + edit.value + source.slice(edit.to), saved.source);
}

function storedListSource(node) {
  const stored = node.attrs?.customListSource?.source;
  return typeof stored === 'string' ? stored + '\n\n' : null;
}

function localListOptionsCurrent(node) {
  const local = node.attrs?.enumitemLocal;
  if (!local) return true;
  if (local.label) {
    if (node.type === 'bulletList') {
      const expected = bulletMarker(local.label.template);
      if ((node.attrs.marker ?? null) !== (expected ?? null)) return false;
    } else if ((node.attrs.labelStyle ?? null) !== (local.label.style ?? null)) {
      return false;
    }
  }
  if (local.start && (node.attrs.start ?? null) !==
      (local.start.kind === 'literal' ? local.start.value : null)) return false;
  return true;
}

function listOptionText(node, kind) {
  if (node.attrs?.listOptionsSource != null && localListOptionsCurrent(node)) {
    return node.attrs.listOptionsSource;
  }
  if (kind === 'bullet') {
    const marker = bulletLabel(node.attrs?.marker);
    return [marker && 'label=' + marker, ...(node.attrs?.extraOptions ?? [])].filter(Boolean).join(',');
  }
  if (kind === 'ordered') {
    const label = listLabel(node.attrs?.labelStyle);
    return [label && 'label=' + label,
      node.attrs?.start != null && node.attrs.start !== 1 && 'start=' + node.attrs.start,
      ...(node.attrs?.extraOptions ?? [])].filter(Boolean).join(',');
  }
  return (node.attrs?.extraOptions ?? []).join(',');
}

export function paragraphTerminator(value) {
  return value.trim() ? value.replace(/\n\n$/, '\\par\n\n') : value;
}

export function serialize(node, options) {
  const content = (node.content??[]).some(child=>child.marks?.some(mark=>mark.type==='latexStyle'))
    ? styledInline(node.content,0,options)
    : (node.content ?? []).map((child,index,children) => {
    const value=canonicalChild(node,child,index,children,options);
    if(options?.explicitParagraphs && node.type==='doc' && child.type==='paragraph' &&
        children[index+1]?.type==='paragraph')return paragraphTerminator(value);
    return value;
  }).join('');
  if (node.type === 'text') {
    const dateCommand = node.marks?.find(mark => mark.type === 'dateCommand')?.attrs?.source;
    const command = node.marks?.find(mark => mark.type === 'textCommand')?.attrs?.name;
    const glyph=Object.hasOwn(textCommands,command) ? textCommands[command] : '';
    const count=glyph ? node.text.length/glyph.length : 0;
    let value = dateCommand ?? (count && Number.isInteger(count) && glyph.repeat(count)===node.text
      ? ('\\' + command + '{}').repeat(count) : escapeText(node.text));
    if(node.marks?.some(mark=>mark.type==='typedSpace'))value=value.replaceAll(' ','\\space{}');
    if(node.marks?.some(mark=>mark.type==='breakableWord'))value=breakableWordSource(node.text)??value;
    // A latexStyle wrapper may already own the command that produced a
    // decoration mark. Do not write the decoration twice; hyp has no mark at
    // all, so its visible '-' text is replaced by the command spelling.
    const latexStack = node.marks?.find(mark => mark.type === 'latexStyle')?.attrs?.stack ?? [];
    const stackCommands = new Set(latexStack.map(entry => entry?.command).filter(Boolean));
    const owns = (...names) => names.some(name => stackCommands.has(name));
    const ulForeEm = latexStack.some(entry => entry?.ulforem);
    if (owns('hyp')) value = '\\hyp{}';
    if (owns('thinSpace')) value = '\\,';
    // Wrap in a fixed mark order so nesting (and therefore the bytes) does not
    // flip between canonicalizations of the same content.
    const orderedMarks = [...(node.marks ?? [])].sort((a,b)=>String(a.type).localeCompare(String(b.type)));
    for (const mark of orderedMarks) {
      if (mark.type === 'bold' && !owns('textbf')) value = '\\textbf{' + value + '}';
      if (mark.type === 'italic' && !ulForeEm && !owns('emph','textit','textsl')) value = '\\textit{' + value + '}';
      if (mark.type === 'strike' && !owns('sout','xout','soul-st')) value = '\\sout{' + value + '}';
      if (mark.type === 'code' && !owns('textnhtt')) value = '\\texttt{' + value + '}';
      if (mark.type === 'underline' && !ulForeEm &&
          !owns('uline','uuline','uwave','dashuline','dotuline','soul-ul')) {
        const command={double:'uuline',wavy:'uwave',dashed:'dashuline',dotted:'dotuline'}[mark.attrs?.style]??'underline';
        value='\\'+command+'{'+value+'}';
      }
      if (mark.type === 'superscript') value = '\\textsuperscript{' + value + '}';
      if (mark.type === 'subscript') value = '\\textsubscript{' + value + '}';
      if (mark.type === 'smallcaps' && !owns('soul-caps')) value = '\\textsc{' + value + '}';
      if (mark.type === 'boxed') value = '\\fbox{' + value + '}';
      if (mark.type === 'circled') value = '\\textcircled{' + value + '}';
      if (mark.type === 'textStyle') {
        const backgroundColor = mark.attrs.backgroundColor ?? '';
        const backgroundValid = /^#[\da-f]{6}$/i.test(backgroundColor);
        const soul = mark.attrs.backgroundColorCommand === 'soul' || mark.attrs.backgroundColorCommand === 'soul-bare';
        let styled = value;
        if (soul && backgroundValid) {
          const name = /^[\w-]+$/.test(mark.attrs.backgroundColorName ?? '')
            ? mark.attrs.backgroundColorName : null;
          if (mark.attrs.backgroundColorCommand === 'soul-bare' &&
              backgroundColor.toLowerCase() === '#ffff00' && !mark.attrs.backgroundColorDefinedName)
            styled = '\\hl{' + styled + '}';
          else if (name)
            styled = '{\\sethlcolor{' + name + '}\\hl{' + styled + '}}';
          else {
            const defined = mark.attrs.backgroundColorDefinedName || 'lineaehl';
            styled = '{\\definecolor{' + defined + '}{HTML}{' + backgroundColor.slice(1) +
              '}\\sethlcolor{' + defined + '}\\hl{' + styled + '}}';
          }
        }
        if (/^#[\da-f]{6}$/i.test(mark.attrs.color ?? '')) {
          const name = xcolorBaseName(mark.attrs.color) === mark.attrs.colorName ? mark.attrs.colorName : null;
          styled = (name ? '\\textcolor{' + name + '}' : '\\textcolor[HTML]{' + mark.attrs.color.slice(1) + '}')
            + '{' + styled + '}';
        }
        if (backgroundValid && !soul) {
          const name = xcolorBaseName(backgroundColor) === mark.attrs.backgroundColorName
            ? mark.attrs.backgroundColorName : null;
          styled = (name ? '\\colorbox{' + name + '}' : '\\colorbox[HTML]{' + backgroundColor.slice(1) + '}')
            + '{' + styled + '}';
        }
        value = styled;
        const size=Number.parseFloat(mark.attrs.fontSize);
        if(size>=4 && size<=72)value='{\\fontsize{'+size+'}{'+Math.ceil(size*1.2)+'}\\selectfont '+value+'}';
        const family={
          'Latin Modern Roman':'\\rmfamily','Georgia':'\\rmfamily','Times New Roman':'\\rmfamily',
          'Cambria':'\\rmfamily','Palatino Linotype':'\\rmfamily','SimSun':'\\rmfamily','Songti SC':'\\rmfamily',
          'Arial':'\\sffamily','Segoe UI':'\\sffamily','Microsoft YaHei':'\\sffamily',
          'Helvetica Neue':'\\sffamily','Verdana':'\\sffamily','Calibri':'\\sffamily',
          'Latin Modern Sans':'\\sffamily',
          'Latin Modern Mono':'\\ttfamily','Consolas':'\\ttfamily','Courier New':'\\ttfamily','monospace':'\\ttfamily',
        }[mark.attrs.fontFamily];
        // The importer represents monospace as the code mark.
        if(family)value=family==='\\ttfamily'?'\\texttt{'+value+'}':'{'+family+' '+value+'}';
      }
    }
    return value;
  }
  switch (node.type) {
    case 'theoremBlock': {
      // The begin tag carries the note and any wrapper arguments; reuse its
      // exact bytes so an unedited block round-trips.
      const kind=node.attrs.kind;
      const begin=theoremOpening(node.attrs)??node.attrs.begin??('\\begin{'+kind+'}'+(node.attrs.title?'['+node.attrs.title+']':''));
      if(node.attrs.environmentSource){
        const saved=serializeTextEnvironment(node,serialize)??node.attrs.environmentSource.source;
        const from=saved.length-saved.trimStart().length;
        return saved.slice(0,from)+begin+saved.slice(from+node.attrs.begin.length);
      }
      const end=node.attrs.end??('\\end{'+kind+'}');
      return begin+'\n'+content.trimEnd()+'\n'+end+'\n\n';
    }
    case 'theoremReplay': return '\\'+node.attrs.macro+(node.attrs.star?'*':'')+'\n\n';
    case 'codeBlock': {
      const language=node.attrs?.language;
      const saved=node.attrs?.listingSource;
      const savedProfile=node.attrs?.listingProfile;
      const listing=saved && (savedProfile?.kind === 'fancyvrb'
        ? fancyvrbListing(saved, savedProfile.environment)
        : codeListing(saved, savedProfile?.wrapper ? {profile: savedProfile} : undefined));
      if(listing){
        const profile=node.attrs?.listingProfile;
        const attributes=profile?{
          caption:node.attrs?.caption??null,
          label:node.attrs?.label??null,
          dialect:node.attrs?.dialect??null,
          originalCaption:profile.caption??null,
          originalLabel:profile.label??null,
          originalLanguage:profile.language??listing.language??null,
          originalDialect:profile.dialect??listing.dialect??null,
        }:null;
        return serializeListing(saved,listing,language??null,(node.content??[]).map(child=>child.text??'').join(''),attributes);
      }
      if(language==='tikz') return (node.content??[]).map(child=>child.text??'').join('')+'\n\n';
      const option=/^[A-Za-z0-9+_-]+$/.test(language??'') ? '[language='+language+']' : '';
      return '\\begin{lstlisting}'+option+'\n'+(node.content??[]).map(child=>child.text??'').join('')+'\n\\end{lstlisting}\n\n';
    }
    case 'documentImage': return serializeImage(node.attrs);
    case 'subfigures': return serializeSubfigures(node.attrs, Array.isArray(node.content) ? node.content : node.content.toJSON());
    case 'paragraph': {
      const inheritedEmptyIndent=!content&&node.attrs?.indentLevel>0&&!node.attrs.blankLine;
      let body=(node.attrs?.indent === false && !inheritedEmptyIndent ? '\\noindent ' : node.attrs?.explicitIndent ? '\\indent ' : '') +
        (content || (node.attrs?.blankLine === true ? '\\strut{}' :
          node.attrs?.blankLine ? '\\vspace{'+node.attrs.blankLine+'\\baselineskip}' : ''));
      const command={left:'raggedright',right:'raggedleft',center:'centering',justify:'justifying'}[node.attrs?.align];
      if (command) {
        // An aligned empty paragraph still needs a typeset line for LuaLaTeX's page.
        if (!content && !node.attrs?.blankLine) body+='\\strut{}';
        body='{\\'+command+' '+body+'\\par}';
      }
      const lineSpacing=Number(node.attrs?.lineSpacing);
      if (lineSpacing && lineSpacing!==1) body='{\\linespread{'+lineSpacing+'}\\selectfont '+body+'\\par}';
      const spaceBefore=node.attrs?.spaceBefore, spaceAfter=node.attrs?.spaceAfter;
      if (spaceBefore || spaceAfter) body='{\\vspace*{'+(spaceBefore??'0pt')+'}'+body+'\\par\\vspace*{'+(spaceAfter??'0pt')+'}}';
      if (node.attrs?.shading) body='{\\colorbox{'+node.attrs.shading+'}{\\parbox{\\linewidth}{'+body+'}}}';
      if (node.attrs?.border) body='{\\fbox{\\parbox{\\linewidth}{'+body+'}}}';
      return body+'\n\n';
    }
    case 'heading': {
      const chaptered = isChapteredClass(serializationClass);
      const names = chaptered ? ['chapter','section','subsection'] : ['section','subsection','subsubsection'];
      const command = node.attrs.command;
      // Keep the imported command: level alone clamps a book/report
      // subsubsection (level 4) onto \subsection.
      const name = command === 'part' || command === 'chapter' || command === 'book' ? command
        : ['section','subsection','subsubsection'].includes(command) ? command
        : names[Math.min(Math.max(node.attrs.level,1),3)-1];
      const {beforeStar='',beforeShort='',beforeTitle=''}=node.attrs.headingTrivia??{};
      const short = node.attrs.shortTitle != null ? '[' + node.attrs.shortTitle + ']' : '';
      const label = serializeHeadingLabel(node.attrs);
      return '\\' + name + beforeStar + (node.attrs.numbered === false ? '*' : '') + beforeShort + short + beforeTitle + '{' + content + '}' + label + '\n\n';
    }
    case 'counterDirective': return node.attrs.latex+'\n\n';
    case 'appendixStart': return '\\appendix\n\n';
    case 'layoutCommand': return node.attrs.command + '\n\n';
    case 'lipsum': return '\\lipsum[' + (node.attrs.range || '1-7') + ']';
    case 'matterStart': return '\\' + (node.attrs.matter || 'main') + 'matter' + (node.attrs.starred ? '*' : '') + '\n\n';
    case 'tableOfContents': return '\\tableofcontents\n\n';
    case 'listOfFigures': return '\\listoffigures\n\n';
    case 'listOfTables': return '\\listoftables\n\n';
    case 'listOfAlgorithms': return '\\listofalgorithms\n\n';
    case 'pageBreak': return (node.attrs?.sourceCommand??'\\newpage')+'\n\n';
    case 'multiColumn': {
      const saved=serializeMulticolumn(node,serialize);
      if(saved!==null)return saved;
      const environment=node.attrs.starred?'multicols*':'multicols';
      return '\\begin{'+environment+'}{'+(node.attrs.count??2)+'}\n'+content+'\\end{'+environment+'}\n\n';
    }
    case 'blockquote': return node.attrs?.algorithmicSource
      ? serializeAlgorithmicBlock(node,serialize)??node.attrs.algorithmicSource.source
      : node.attrs?.algorithm2eSource
      ? serializeAlgorithm2eBlock(node,serialize)??node.attrs.algorithm2eSource.source
      : node.attrs?.tabbingSource
      ? serializeTabbing(node,serialize)??node.attrs.tabbingSource.source
      : node.attrs?.allttSource
      ? serializeAllttBlock(node)??node.attrs.allttSource.source
      : node.attrs?.environmentSource
      ? serializeTextEnvironment(node,serialize)??node.attrs.environmentSource.source
      : '\\begin{quote}\n' + content + '\\end{quote}\n\n';
    case 'horizontalRule': return '\\hrule\n\n';
    case 'bulletList': {
      const source = serializeSourceList(node, serialize);
      if (source !== null) return source + '\n\n';
      const stored = storedListSource(node);
      if (stored !== null) return stored;
      const options = listOptionText(node, 'bullet');
      const environment = node.attrs?.inline ? 'itemize*' : 'itemize';
      const open = '\\begin{' + environment + '}' + (options ? '['+options+']' : '');
      return open + '\n' + content + '\\end{' + environment + '}\n\n';
    }
    case 'orderedList': {
      // Step 14: outline.tex's chapters/sections/subsections wrap enumerate in
      // the definition. The instance carries only \item entries, so emit the
      // wrapper name and never an inner enumerate or a sectioning command.
      const custom = node.attrs?.latexEnvironment;
      if (custom && (node.attrs?.customList || CUSTOM_LIST_ENVIRONMENTS.has(custom))) {
        const saved = serializeCustomList(node, serialize);
        if (saved !== null) return saved + '\n\n';
        const stored = node.attrs?.customListSource?.source;
        if (typeof stored === 'string') return stored + '\n\n';
        return '\\begin{' + custom + '}\n' + content + '\\end{' + custom + '}\n\n';
      }
      const kind = node.attrs?.listVariant?.kind;
      if (kind === 'theindex') {
        const source = serializeBibliographyList(node, serialize);
        if (source !== null) return /\r?\n$/.test(source) ? source : source + '\n\n';
      }
      const source = kind === 'thebibliography'
        ? serializeBibliographyList(node, serialize)
        : kind === 'amsrefs'
        ? serializeAmsrefsList(node, serialize)
        : serializeSourceList(node, serialize);
      if (source !== null) return source + '\n\n';
      const stored = storedListSource(node);
      if (stored !== null) return stored;
      const options = listOptionText(node, 'ordered');
      const environment = node.attrs?.inline ? 'enumerate*' : 'enumerate';
      const open = '\\begin{' + environment + '}' + (options ? '['+options+']' : '');
      return open + '\n' + content + '\\end{' + environment + '}\n\n';
    }
    case 'listItem': {
      const body = node.content.some(child => child.type === 'bulletList' || child.type === 'orderedList')
        ? content.replace(/\n\n(?=\\begin\{)/, '\n')
        : content;
      const label=node.attrs?.itemLabel;
      const points=node.attrs?.itemPoints;
      return (node.attrs?.itemCommand ?? '\\item') +
        (points!=null?'['+points+']':label==null?'':'['+label+']') + ' ' + body.trim() + '\n';
    }
    case 'descriptionList': {
      const source = serializeSourceList(node, serialize);
      if (source !== null) return source + '\n\n';
      const stored = storedListSource(node);
      if (stored !== null) return stored;
      const options = listOptionText(node, 'description');
      const environment = node.attrs?.inline ? 'description*' : 'description';
      const open = '\\begin{' + environment + '}' + (options ? '['+options+']' : '');
      return open + '\n' + content + '\\end{' + environment + '}\n\n';
    }
    case 'descriptionItem': return '\\item[' + node.attrs.term + '] ' + content.trim() + '\n';
    case 'mathBlock': {
      const rawLatex = canonicalMathLatex(withoutPlaceholders(node.attrs.latex));
      const latex = node.attrs.mathWrappers?.length
        ? restoreDefinitionMathEnvironments(rawLatex, node.attrs.mathWrappers) ?? rawLatex
        : rawLatex;
      if (node.attrs.mathWrapperRoot) return latex + '\n\n';
      const delimiter = node.attrs.delimiter;
      if (delimiter === '$$') return '$$' + latex + '$$\n\n';
      if (delimiter === 'equation' || delimiter === 'equation*' || delimiter === 'displaymath') {
        const labelRun = node.attrs.label ? serializeHeadingLabel(node.attrs) : '';
        const body = labelRun ? (node.attrs.labelBefore ? labelRun + latex : latex + labelRun) : latex;
        return '\\begin{' + delimiter + '}' + body + '\\end{' + delimiter + '}\n\n';
      }
      if(!delimiter && (displayEnvironment(latex) || subequationsParts(latex)))
        return alignmentLabel(latex,node.attrs.labelRow,node.attrs.label) + '\n\n';
      return options?.multilineDisplay
        ? '\\[\n' + latex + '\n\\]\n\n'
        : '\\[' + latex + '\\]\n\n';
    }
    case 'math': {
      const latex = canonicalMathLatex(withoutPlaceholders(node.attrs.latex));
      const prefix=node.attrs.breakBefore?'\\newline\n':'';
      if (node.attrs.delimiter === 'math') return prefix + '\\begin{math}' + latex + '\\end{math}';
      if (/^\\ensuremath[ \t]*\{$/.test(node.attrs.delimiter)) return prefix + node.attrs.delimiter + latex + '}';
      if (node.attrs.delimiter === '\\(') return prefix + '\\(' + latex + '\\)';
      return prefix + (node.attrs.display ? '\\[' + latex + '\\]' : '$' + inlineMathBody(latex,'$') + '$');
    }
    case 'ref': return serializeReference(node.attrs,'ref');
    case 'cite': return serializeReference(node.attrs,'cite');
    case 'footnote': return serializeFootnote(node.attrs);
    case 'marginnote': {
      if (node.attrs.source) return node.attrs.source;
      const command = node.attrs.command === 'marginpar' ? 'marginpar' : 'marginnote';
      const left = node.attrs.left == null ? '' : '[' + node.attrs.left + ']';
      const offset = node.attrs.offset == null ? '' : '[' + node.attrs.offset + ']';
      return '\\' + command + left + '{' + (node.attrs.text ?? '') + '}' + offset;
    }
    case 'label': return serializeReference(node.attrs,'label');
    case 'index': return serializeReference(node.attrs,'index');
    case 'acronym': return node.attrs.sourceCommand;
    case 'acronymList': return node.attrs.source;
    case 'glossary': return node.attrs.sourceCommand;
    case 'glossaryList': return node.attrs.source;
    case 'rawInline':
    case 'raw': return node.attrs.source;
    case 'hardBreak': return node.attrs?.source??'\\\\\n';
    case 'table': {
      if(node.attrs.threeparttable)return serializeSourceTable(node,serialize,'threeparttable')??node.attrs.threeparttable.source;
      if(node.attrs.nicematrix)return serializeSourceTable(node,serialize,'nicematrix')??node.attrs.nicematrix.source;
      if(node.attrs.tabu)return serializeSourceTable(node,serialize,'tabu')??node.attrs.tabu.source;
      if(node.attrs.longtable)return serializeSourceTable(node,serialize,'longtable')??node.attrs.longtable.source;
      if(node.attrs.tblr)return serializeTblr(node,serialize)??node.attrs.tblr.source;
      if(node.attrs.tabularx)return serializeSourceTable(node,serialize,'tabularx')??node.attrs.tabularx.source;
      let columns = node.attrs.columns || 'l'.repeat(node.content[0]?.content?.length ?? 1);
      const columnCount=(node.content[0]?.content??[]).reduce((total,cell)=>total+(cell.attrs.colspan??1),0)||1;
      const occupied=Array(columnCount).fill(0);
      const border = node.attrs.borderMode;
      columns=serializedColumnSpec(columns,{border,leftRule:node.attrs.leftRule,rightRule:node.attrs.rightRule,
        middleVerticalRule:node.attrs.middleVerticalRule});
      let body = '';
      // An absent midRuleMode is not a custom-rule editor choice: only an
      // explicit non-'none' value suppresses the booktabs path.
      const customRules = !border && (node.attrs.topRule || node.attrs.bottomRule ||
        (node.attrs.midRuleMode !== undefined && node.attrs.midRuleMode !== 'none'));
      // An imported table can intentionally omit any of the three rules.
      const storedRules = !border && !customRules && node.attrs.booktabs &&
        (node.attrs.horizontalRuleMode==='explicit'||node.attrs.trailingRules?.length||node.content.some(row=>row.attrs?.rules?.length));
      const defaultRules = !border && !customRules && node.attrs.booktabs && !storedRules;
      const ruleName = rule => /^\\([A-Za-z]+)/.exec(String(rule).trim())?.[1] ?? String(rule).trim();
      node.content.forEach((row, index) => {
        const leading = border === 'grid' || border === 'horizontal' || ((border==='outer'||border==='ends') && index===0) ? '\\hline'
          : defaultRules && index === 0 ? '\\toprule'
            : customRules && index === 0 && node.attrs.topRule ? '\\toprule' : null;
        if (leading) body += leading + '\n';
        // Rules between authored rows are not re-derived by the border,
        // booktabs or custom-rule paths, so canonicalization must keep them
        // instead of silently dropping an intermediate \hline.
        const generated = leading && ruleName(leading);
        for (const rule of row.attrs?.rules ?? []) {
          const name = ruleName(rule);
          if (generated === name) continue;
          if (customRules && ['toprule','midrule','bottomrule'].includes(name)) continue;
          body += rule + '\n';
        }
        body += richTableRow(row,occupied,serialize,index===0&&node.attrs.verticalFirstRow===false?firstRowFormats(columns):null);
        const mid = node.attrs.midRuleMode;
        if (defaultRules && index === 0 && node.content.length > 1) body += '\\midrule\n';
        if (customRules && index < node.content.length - 1 && (mid === 'all' || (mid === 'first' && index === 0))) body += '\\midrule\n';
      });
      if (border && border!=='none') body += '\\hline\n';
      if (defaultRules) body += '\\bottomrule\n';
      if (!border&&!customRules&&!defaultRules) for (const rule of node.attrs.trailingRules??[]) body += rule+'\n';
      if (customRules && node.attrs.bottomRule) body += '\\bottomrule\n';
      const bare='\\begin{tabular}{'+columns+'}\n'+body+'\\end{tabular}';
      const floatTabular=()=>serializeTableStyle(bare,{borderWidth:node.attrs.borderWidth,tableScale:node.attrs.tableScale});
      if (node.attrs.floatSource) {
        const float=serializeSourceFloat(node.attrs,floatTabular());
        if (float) return float;
      }
      const hasCaption = node.attrs.captionEnabled || node.attrs.caption!=null;
      const tableEnvironment=node.attrs.floatEnvironment??(node.attrs.sideways?'sidewaystable':'table');
      if (hasCaption || node.attrs.label || node.attrs.centered || node.attrs.placement) {
        // A float already scopes its own centering and row spacing. Keep the
        // tabular at the top level so the float importer can find it.
        const size=sizeCommand(node.attrs.fontSize);
        return '\\begin{'+tableEnvironment+'}'+(node.attrs.placement?'['+node.attrs.placement+']':'')+'\n'
          +(node.attrs.centered?'\\centering\n':'')
          +(hasCaption?'\\caption{'+(node.attrs.caption??'')+'}\n':'')
          +(node.attrs.label?'\\label{'+node.attrs.label+'}\n':'')
          +(node.attrs.arrayStretch&&Number(node.attrs.arrayStretch)!==1?'\\renewcommand{\\arraystretch}{'+node.attrs.arrayStretch+'}\n':'')
          +(size?size+'\n':'')+floatTabular()+'\n\\end{'+tableEnvironment+'}\n\n';
      }
      return serializeTableStyle(bare,node.attrs)+'\n\n';
    }
    case 'tableRow': return (node.content??[]).map(cell => serialize(cell)).join(' & ') + ' \\\\\n';
    case 'tableCell':
    case 'tableHeader': {
      // TeX ignores a paragraph separator in a restricted column. A
      // typed line break needs a stack, a structural cell merge does not.
      const body=options?.stackCell && node.content?.length>1&&node.content.every(child=>child.type==='paragraph')
        ? '\\shortstack{'+node.content.map((child,index,children)=>
          '\\strut{}'+canonicalChild(node,child,index,children,options).trimEnd()).join('\\\\')+'}'
        : content.trim();
      return wrapCell(body,node.attrs.colspan??1,node.attrs.rowspan??1,node.attrs.align,node.attrs.spanTemplate);
    }
    default: return content;
  }
}
