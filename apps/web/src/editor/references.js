import {documentNumbers} from '../../latex/document-numbering.mjs';
import {headingOutline} from '../../latex/heading-numbering.mjs';
import {buildTocModel,pageIndexAtSourcePosition} from '../../latex/toc-model.mjs';
import {resolveChineseProfile} from '../../latex/chinese-profile.mjs';
import {createOutlinePanel} from '../ui/outline-panel.js';
import { Node } from '@tiptap/core';
import { t } from '../ui/i18n.mjs';
import { numberedMathRows } from '../../latex/math-environments.mjs';
import { usesCtex } from '../../latex/packages.mjs';
import { displayPageNumber } from '../../latex/document-numbering.mjs';
import {referenceCommand,serializeReference} from '../../latex/reference-commands.mjs';
import {sourceStructure} from '../../latex/source-structure.mjs';
import {environmentEnd} from '../../latex/tblr.mjs';
import {isCjk,isCjkPunctuation,isClosing,isOpening} from '../typesetting/cjk-characters.mjs';
import {evaluateCjkGlue} from '../typesetting/cjk-glue.mjs';
import {resolveCjkOptions} from '../typesetting/paragraph-parameters.mjs';

function hasNumberedCaption(attrs) {
  if(attrs.caption===null || attrs.caption===undefined)return false;
  const source=attrs.figureSource??attrs.tblr?.source??attrs.tabularx?.source;
  const opening=typeof source==='string'?/^\s*\\begin\{((?:figure|table)\*?)\}/.exec(source):null;
  const closing=opening?environmentEnd(source,source.indexOf('\\begin'),opening[1]):null;
  if(closing) {
    const body=source.slice(opening[0].length,closing.start);
    for(const token of sourceStructure(body))if(token.topLevel && token.value==='\\caption')return body[token.end]!=='*';
  }
  return true;
}

const commandAttributes=()=>({key:{default:''},command:{default:null},sourceCommand:{default:null},starred:{default:false}});
function htmlAttrs(dom,fallback) {
  try{return {...fallback,...JSON.parse(dom.dataset.referenceAttrs??'{}')};}catch{return false;}
}

export function citationTargets(keys,library) {
  const entries=new Map((library?.entries??[]).map(entry=>[entry.key,entry]));
  const conflicts=library?.conflicts;
  return keys.split(',').map(key=>{
    key=key.trim();const entry=entries.get(key)??null;
    return {key,entry,status:entry?'resolved':conflicts?.has(key)?'ambiguous':'missing'};
  });
}

export const outline=headingOutline;

const TOC_LEVELS={
  article:{
    part:{indent:0,numwidth:1.5,special:true},
    section:{indent:0,numwidth:1.5,special:true},
    subsection:{indent:1.5,numwidth:2.3},
    subsubsection:{indent:3.8,numwidth:3.2},
    paragraph:{indent:7,numwidth:4.1},
    subparagraph:{indent:10,numwidth:5},
  },
  chapters:{
    part:{indent:0,numwidth:1.5,special:true},
    chapter:{indent:1,numwidth:1.5,special:true},
    section:{indent:1.5,numwidth:2.3},
    subsection:{indent:3.8,numwidth:3.2},
    subsubsection:{indent:7,numwidth:4.1},
    paragraph:{indent:10,numwidth:5},
    subparagraph:{indent:12,numwidth:6},
  },
};
function tocLevelConfig(command,chapters){
  return (chapters?TOC_LEVELS.chapters:TOC_LEVELS.article)[command]??{indent:0,numwidth:2.3};
}

// Mirrors the paragraph engine's CJK/Latin boundary test so the TOC entry
// gets the same xeCJK CJKecglue the body heading was measured with.
function mixesScripts(previous,next){
  if(/\s/.test(previous)||/\s/.test(next)||isClosing(next)||isOpening(previous))return false;
  if(isCjkPunctuation(previous)&&isCjkPunctuation(next))return false;
  if(isCjk(previous)&&/^[A-Za-z0-9]/.test(next))return true;
  return /[A-Za-z0-9]$/.test(previous)&&isCjk(next);
}
// The engine emits this glue as a zero-height `.tex-interchar-glue` widget;
// TOC entries are plain text nodes, so the same glue is inserted by hand. The
// `~` default evaluates to the entry's own interword space.
let tocMeasureContext=null;
function tocGlueWidth(element,options){
  const style=getComputedStyle(element);
  tocMeasureContext??=document.createElement('canvas').getContext('2d');
  tocMeasureContext.font=style.font||[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');
  return evaluateCjkGlue(options.cjkEcGlue,{space:tocMeasureContext.measureText(' ').width,em:parseFloat(style.fontSize)||16}).width;
}
function mixTocText(element,text,width){
  const characters=Array.from(text??'');
  const fragment=document.createDocumentFragment();
  let run='';
  for(let index=0;index<characters.length;index++){
    if(index&&mixesScripts(characters[index-1],characters[index])){
      if(run)fragment.append(run);
      run='';
      const glue=document.createElement('span');
      glue.className='tex-interchar-glue';
      glue.contentEditable='false';
      glue.setAttribute('aria-hidden','true');
      glue.style.width=`${width}px`;
      fragment.append(glue);
    }
    run+=characters[index];
  }
  if(run)fragment.append(run);
  element.replaceChildren(fragment);
}

export function collectReferenceLabels(doc) {return documentNumbers(doc).labels;}

function navigateTo(editor,target) {
  if(!Number.isInteger(target?.position))return false;
  const position=Math.max(0,Math.min(target.position,editor.state.doc.content.size));
  const chain=editor.chain().focus();
  if(['equation','figure','table'].includes(target.kind))chain.setNodeSelection(position);
  else chain.setTextSelection(Math.min(position+1,editor.state.doc.content.size));
  return chain.scrollIntoView().run();
}

export const Ref = Node.create({
  name: 'ref',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({...commandAttributes(),equation:{default:false}}),
  parseHTML: () => [{ tag: 'span[data-ref]', getAttrs: dom => htmlAttrs(dom,{key:dom.dataset.ref,equation:dom.dataset.eqref==='true'}) }],
  renderHTML: ({ node }) => ['span', { 'data-ref': node.attrs.key, 'data-eqref':String(node.attrs.equation),'data-reference-attrs':JSON.stringify(node.attrs) }, serializeReference(node.attrs)],
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('span');
      dom.className = 'ref-node';
      dom.contentEditable = 'false';
      let target=null;
      const render = () => {
        dom.dataset.refView = node.attrs.key;
        target=collectReferenceLabels(editor.state.doc).find(item=>item.key===node.attrs.key)??null;
        const number = target?.number ?? null;
        const command=referenceCommand(node.attrs),page=command==='pageref';
        const names={heading:t('节','Section'),figure:t('图','Figure'),table:t('表','Table'),equation:t('公式','Equation')};
        dom.dataset.referenceState=target?.ambiguous?'ambiguous':!target?'missing':page?'page-unavailable':number?'resolved':'unnumbered';
        dom.textContent=page?'?':command==='eqref'?`(${number??'?'})`:command==='autoref'&&number?(names[target.kind]??'')+' '+number:number??'?';
        dom.classList.toggle('missing', !number || page);
        dom.dataset.tooltip=serializeReference(node.attrs)+(page?' — '+t('页码需由 LaTeX 编译确定','Page number requires LaTeX compilation'):'');
      };
      render();
      dom.refreshRef = render;
      dom.addEventListener('mousedown', event => {
        const position = getPos();
        if (typeof position !== 'number') return;
        event.preventDefault();
        event.stopPropagation();
        if(event.ctrlKey || event.metaKey){navigateTo(editor,target);return;}
        editor.commands.setNodeSelection(position);
      });
      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false;
          node = next;
          render();
          return true;
        },
        ignoreMutation: () => true,
      };
    };
  },
});

export const Footnote = Node.create({
  name: 'footnote',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({ text: { default: '' } }),
  parseHTML: () => [{ tag: 'sup[data-footnote]', getAttrs: dom => ({ text: dom.dataset.footnote }) }],
  renderHTML: ({ node }) => ['sup', { 'data-footnote': node.attrs.text }, ''],
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('sup');
      dom.className = 'footnote-node';
      dom.contentEditable = 'false';
      const render = () => {
        const position = getPos();
        let number = 0;
        if (typeof position === 'number') {
          editor.state.doc.descendants((child, childPosition) => {
            if (child.type.name === 'footnote' && childPosition <= position) number++;
          });
        }
        dom.textContent = String(number || 1);
        dom.dataset.tooltipZh = '脚注: ' + node.attrs.text;
        dom.dataset.tooltipEn = 'Footnote: ' + node.attrs.text;
      };
      render();
      dom.addEventListener('mousedown', event => {
        const position = getPos();
        if (typeof position !== 'number') return;
        event.preventDefault();
        event.stopPropagation();
        editor.commands.setNodeSelection(position);
      });
      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false;
          node = next;
          render();
          return true;
        },
        ignoreMutation: () => true,
      };
    };
  },
});

export const Cite = Node.create({
  name: 'cite',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addOptions:()=>({library:null}),
  addAttributes: commandAttributes,
  parseHTML: () => [{ tag: 'span[data-cite]', getAttrs: dom => htmlAttrs(dom,{key:dom.dataset.cite}) }],
  renderHTML: ({ node }) => ['span', { 'data-cite': node.attrs.key,'data-reference-attrs':JSON.stringify(node.attrs) }, '[' + node.attrs.key + ']'],
  addNodeView() {
    const library=this.options.library;
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('span');
      dom.className = 'cite-node';
      dom.contentEditable = 'false';
      const render = () => {
        dom.dataset.citeView = node.attrs.key;
        dom.textContent = '[' + node.attrs.key + ']';
        const targets=citationTargets(node.attrs.key,library),unresolved=targets.filter(target=>target.status!=='resolved');
        dom.dataset.referenceState=unresolved.some(t=>t.status==='ambiguous')?'ambiguous':unresolved.length?'missing':'resolved';
        dom.dataset.missingKeys=JSON.stringify(unresolved.map(t=>t.key));
        dom.classList.toggle('missing',unresolved.length>0);
        dom.dataset.tooltip=serializeReference(node.attrs,'cite')+targets.filter(t=>t.entry).map(t=>'\n'+[t.entry.author,t.entry.title,t.entry.year].filter(Boolean).join(' — ')).join('');
      };
      render();
      dom.refreshCite=render;
      dom.addEventListener('mousedown', event => {
        const position = getPos();
        if (typeof position !== 'number') return;
        event.preventDefault();
        event.stopPropagation();
        editor.commands.setNodeSelection(position);
      });
      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false;
          node = next;
          render();
          return true;
        },
        ignoreMutation: () => true,
      };
    };
  },
});

export const Label = Node.create({
  name: 'label',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: commandAttributes,
  parseHTML: () => [{ tag: 'span[data-label-node]', getAttrs: dom => htmlAttrs(dom,{key:dom.dataset.labelNode}) }],
  renderHTML: ({ node }) => ['span', { 'data-label-node': node.attrs.key,'data-reference-attrs':JSON.stringify(node.attrs) }, '#' + node.attrs.key],
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('span');
      dom.className = 'label-node';
      dom.contentEditable = 'false';
      const render = () => {
        dom.dataset.labelView = node.attrs.key;
        dom.textContent = '#' + node.attrs.key;
        dom.dataset.tooltip = serializeReference(node.attrs,'label');
      };
      render();
      dom.addEventListener('mousedown', event => {
        const position = getPos();
        if (typeof position !== 'number') return;
        event.preventDefault();
        event.stopPropagation();
        editor.commands.setNodeSelection(position);
      });
      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false;
          node = next;
          render();
          return true;
        },
        ignoreMutation: () => true,
      };
    };
  },
});

export const TableOfContents = Node.create({
  name: 'tableOfContents',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML: () => [{ tag: 'div[data-toc]' }],
  renderHTML: () => ['div', { 'data-toc': '' }],
  addNodeView() {
    return ({ editor }) => {
      const dom = document.createElement('div');
      dom.className = 'toc-block';
      dom.dataset.tocView = '';
      dom.contentEditable = 'false';
      let rows = [];
      let retry = 0;
      let pagesFrame = 0;
      let currentKeys = '';
      const leaderSpacing = () => {
        const leader = dom.querySelector('.toc-entry:not([data-toc-special="true"]) .toc-leader');
        if (!leader) return;
        const style = getComputedStyle(leader);
        const context = document.createElement('canvas').getContext('2d');
        context.font = style.font || [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(' ');
        return (context.measureText('.').width + Number.parseFloat(style.fontSize) / 2) + 'px';
      };
      // The entry's font (zoom, bold face) is finalized after the page lays out,
      // so the glue is re-measured on every layout pass and only rebuilt when
      // the width actually changes.
      const mixRows = () => {
        const changes = [];
        for (const row of rows) {
          if (!row.cjk || !row.element?.isConnected) continue;
          const width = tocGlueWidth(row.element, row.cjk);
          if (!(width > 0) || (row.mixed && Math.abs(width - row.width) < 0.01)) continue;
          changes.push({row,width});
        }
        for (const {row,width} of changes) {
          mixTocText(row.element, row.text, width);
          row.width = width;
          row.mixed = true;
        }
      };
      const updatePages = () => {
        pagesFrame = 0;
        if (!dom.isConnected) return;
        mixRows();
        const page = editor.view.dom.closest('.document-page');
        const sheet = page?.querySelector('.document-sheet');
        if (!page || !sheet) return;
        const dotStep = leaderSpacing();
        let pageRect, pitch, zoom;
        let unresolved = false;
        const mainStart = page.dataset.mainStart ? Number(page.dataset.mainStart) : null;
        const frontmatter = page.dataset.frontmatter === 'true' || mainStart !== null;
        const numbers = rows.map(row => {
          let index = pageIndexAtSourcePosition(editor.view, row.position);
          if (index == null) {
            if (!pageRect) {
              pageRect = page.getBoundingClientRect();
              pitch = sheet.offsetHeight + (Number.parseFloat(getComputedStyle(page).getPropertyValue('--page-gap')) || 0);
              zoom = pageRect.width / page.offsetWidth || 1;
            }
            const node = editor.view.nodeDOM(row.position) ?? editor.view.dom.querySelector(`[data-heading-position="${row.position}"]`);
            const rect = node?.getBoundingClientRect?.();
            if (rect?.height) index = Math.floor((rect.top - pageRect.top) / zoom / pitch);
          }
          if (index == null || index < 0) { unresolved = true; index = -1; }
          const pageIndex = row.matter === 'main' && mainStart !== null && index >= 0 && index < mainStart
            ? mainStart : index;
          return pageIndex >= 0
            ? displayPageNumber(pageIndex, { frontmatter, mainStart }).text
            : '';
        });
        if (dotStep && dom.style.getPropertyValue('--toc-dotsep') !== dotStep) dom.style.setProperty('--toc-dotsep', dotStep);
        rows.forEach((row,i) => {
          if (row.page.textContent !== numbers[i]) row.page.textContent = numbers[i];
        });
        if (unresolved && retry < 3) { retry += 1; schedulePages(); }
        else retry = 0;
      };
      // The NodeView may be rebuilt and refreshed before its new document
      // has even been attached. Measure the connected entries together.
      const schedulePages = () => {
        if (!pagesFrame) pagesFrame = requestAnimationFrame(updatePages);
      };
      const render = () => {
        const preamble = editor.state.doc.attrs.layoutPreamble || '';
        const chinese = resolveChineseProfile({ preamble });
        const cjk = chinese.enabled ? resolveCjkOptions(preamble, chinese) : null;
        const model = buildTocModel(editor.state.doc);
        const chapters = Boolean(model.chapters);
        const keys = model.entries.map(item => `${item.position}:${item.command}:${item.displayLabel || item.number}:${item.tocText}`).join('|');
        if (keys === currentKeys) { schedulePages(); return; }
        const focusPosition = document.activeElement?.closest?.('.toc-entry')?.dataset?.headingPosition;
        currentKeys = keys;
        dom.replaceChildren();
        retry = 0;
        const title = document.createElement('div');
        title.className = 'toc-title';
        title.dataset.zh = '目录';
        title.dataset.en = 'Contents';
        title.textContent = chinese.names.contentsname || 'Contents';
        if (chinese.enabled) title.dataset.headingCjkFace = chinese.headingFace;
        dom.dataset.tocChapters = String(chapters);
        dom.append(title);
        rows = model.entries.map(item => {
          const config = tocLevelConfig(item.command, chapters);
          const row = document.createElement('div');
          row.className = 'toc-entry';
          row.setAttribute('role','link');
          row.tabIndex = 0;
          row.dataset.headingPosition = String(item.position);
          row.dataset.tocCommand = item.command;
          row.dataset.tocDepth = String(item.depth);
          row.dataset.tocLevel = String(item.level);
          row.dataset.tocExplicit = String(item.explicit);
          row.dataset.tocSpecial = String(Boolean(config.special));
          if (config.special && chinese.enabled) row.dataset.headingCjkFace = chinese.headingFace;
          row.style.setProperty('--toc-indent', config.indent + 'em');
          row.style.setProperty('--toc-numwidth', config.numwidth + 'em');
          const number = document.createElement('span');
          number.className = 'toc-number';
          number.textContent = item.displayLabel || item.number || '';
          const body = document.createElement('span');
          body.className = 'toc-entry-body';
          const content = document.createElement('span');
          content.className = 'toc-entry-text';
          content.textContent = item.tocText ?? item.text;
          const leader = document.createElement('span');
          leader.className = 'toc-leader';
          leader.setAttribute('aria-hidden','true');
          body.append(content, leader);
          const pageNumber = document.createElement('span');
          pageNumber.className = 'toc-page';
          const jump=()=>navigateTo(editor,item);
          row.addEventListener('click',jump);
          row.addEventListener('keydown',event=>{if(event.key==='Enter' || event.key===' '){event.preventDefault();jump();}});
          row.append(number, body, pageNumber);
          const gap = document.createElement('div');
          gap.className = 'toc-page-gap';
          gap.setAttribute('aria-hidden','true');
          dom.append(gap, row);
          return {position:item.position,page:pageNumber,matter:item.matter,element:content,text:item.tocText ?? item.text,cjk,mixed:false,width:-1};
        });
        schedulePages();
        if (focusPosition) dom.querySelector(`.toc-entry[data-heading-position="${focusPosition}"]`)?.focus();
      };
      render();
      const layout = () => { retry = 0; schedulePages(); };
      window.addEventListener('lineae-layout',layout);
      // Glue widths depend on the web fonts; measure again once they settle.
      document.fonts?.ready?.then(() => { if (dom.isConnected) mixRows(); });
      dom.refreshToc = render;
      return {
        dom,
        ignoreMutation: () => true,
        stopEvent:event=>Boolean(event.target.closest?.('.toc-entry')),
        destroy:()=>{
          cancelAnimationFrame(pagesFrame);
          window.removeEventListener('lineae-layout',layout);
        },
      };
    };
  },
});

export function refreshReferences(root, editor) {
  if(editor){
    const numbering=documentNumbers(editor.state.doc);
    for(const [position,item] of numbering.objects){
      const dom=editor.view.nodeDOM(position);
      if(item.kind==='equation'){dom?.refreshNumbers?.();continue;}
      const label=dom?.matches('.document-subfigures')
        ? dom.querySelector('.document-subfigures-caption .document-caption-label')
        : dom?.querySelector('.document-caption-label,.caption-label');
      if(label)label.dataset.captionValue=item.number;
    }
  }
  root.querySelectorAll('[data-ref-view]').forEach(element => element.refreshRef?.());
  root.querySelectorAll('[data-cite-view]').forEach(element => element.refreshCite?.());
  root.querySelectorAll('[data-toc-view]').forEach(element => element.refreshToc?.());
}

export function installDocumentOutline(editor) {
  return createOutlinePanel(editor,{readOutline:outline,navigate:navigateTo});
}
