import {documentNumbers} from '../../latex/document-numbering.mjs';
import {headingOutline} from '../../latex/heading-numbering.mjs';
import {buildListModel,pageIndexAtSourcePosition} from '../../latex/toc-model.mjs';
import {resolveChineseProfile} from '../../latex/chinese-profile.mjs';
import {createOutlinePanel} from '../ui/outline-panel.js';
import { Node } from '@tiptap/core';
import { t } from '../ui/i18n.mjs';
import { numberedMathRows } from '../../latex/math-environments.mjs';
import { usesCtex } from '../../latex/packages.mjs';
import { displayPageNumber } from '../../latex/document-numbering.mjs';
import {referenceCommand,serializeReference,cleverefConfig,cleverefText,zrefProperty,variorefText,externalDocuments,externalAuxLabels} from '../../latex/reference-commands.mjs';
import {referenceFilePath} from '../project/reference-paths.mjs';
import {sourceStructure} from '../../latex/source-structure.mjs';
import {environmentEnd} from '../../latex/tblr.mjs';
import {isCjk,isCjkPunctuation,isClosing,isOpening} from '../typesetting/cjk-characters.mjs';
import {evaluateCjkGlue} from '../typesetting/cjk-glue.mjs';
import {resolveCjkOptions} from '../typesetting/paragraph-parameters.mjs';
import {lineLabelTarget} from '../../latex/line-notes.mjs';
import {renderCaptionPreview} from './caption-preview.js';
import {layoutScale} from '../typesetting/layout-geometry.js';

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

const commandAttributes=()=>({key:{default:''},command:{default:null},sourceCommand:{default:null},starred:{default:false},keys:{default:null},args:{default:null},options:{default:null},link:{default:false},display:{default:null},target:{default:null}});
function htmlAttrs(dom,fallback) {
  try{return {...fallback,...JSON.parse(dom.dataset.referenceAttrs??'{}')};}catch{return false;}
}

export function citationTargets(keys,library) {
  const entries=library?.entriesByKey??new Map((library?.entries??[]).map(entry=>[entry.key,entry]));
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

function pageInfoAt(editor,position){
  let index=pageIndexAtSourcePosition(editor.view,position);
  const page=editor.view.dom.closest('.document-page')??document.querySelector('.document-page');
  if(index==null&&Number.isInteger(position)){
    const dom=editor.view.nodeDOM?.(position),sheet=page?.querySelector('.document-sheet');
    const pageRect=page?.getBoundingClientRect(),rect=dom?.getBoundingClientRect?.();
    const pitch=(sheet?.offsetHeight??0)+(Number.parseFloat(getComputedStyle(page).getPropertyValue('--page-gap'))||0);
    const zoom=pageRect?.width&&page?.offsetWidth?pageRect.width/page.offsetWidth:1;
    if(pageRect&&rect&&pitch>0)index=Math.floor((rect.top-pageRect.top)/zoom/pitch);
    if(index==null&&page?.dataset.pageCount==='1')index=0;
  }
  if(index==null)return null;
  const mainStart=page?.dataset.mainStart?Number(page.dataset.mainStart):null;
  const frontmatter=page?.dataset.frontmatter==='true'||mainStart!==null;
  const pageOffset=Number(page?.dataset.pageOffset||0);
  const pageReset=Number(page?.dataset.pageReset||0);
  return displayPageNumber(index,{frontmatter,mainStart,pageOffset,pageReset});
}
const externalDecoder=new TextDecoder('utf-8',{fatal:false});
function externalSource(file){
  if(typeof file?.draft==='string')return file.draft;
  if(typeof file?.saved==='string')return file.saved;
  if(file?.bytes instanceof Uint8Array)return externalDecoder.decode(file.bytes);
  return null;
}
// xr/zref-xr read only the .aux produced by the declared external document.
// Without that compiled record the declaration stays source-only and its
// references remain unresolved, never guessed from the external .tex.
export function projectExternalLabels(project,preamble='',ownerPath=null) {
  const labels=[];
  if(!project?.files)return labels;
  for(const declaration of externalDocuments(preamble)){
    const path=referenceFilePath(ownerPath,declaration.file,declaration.command);
    if(!path)continue;
    const source=externalSource(project.files.get(path));
    if(source===null)continue;
    for(const label of externalAuxLabels(source,declaration.prefix))
      labels.push({...label,url:declaration.url,externalFile:path,declaration:declaration.command});
  }
  return labels;
}

export function collectReferenceLabels(doc,pageAt,external=[]) {
  const labels=documentNumbers(doc).labels.map(label=>{
    const copy={...label};
    if(copy.kind==='line'){
      const target=lineLabelTarget(copy.key);
      if(target){copy.number=target.number??null;copy.lineNumber=target.number??null;}
    }
    return copy;
  });
  for(const label of labels)label.page=pageAt?pageAt(label)?.text??null:null;
  if(!external.length)return labels;
  const byKey=new Map(labels.map(label=>[label.key,label]));
  for(const item of external){
    const existing=byKey.get(item.key);
    if(existing){
      if(existing.external||item.external){existing.ambiguous=true;existing.number=null;existing.position=null;existing.anchor=null;}
      else{existing.ambiguous=true;existing.number=null;existing.position=null;existing.anchor=null;}
      continue;
    }
    const copy={...item};
    labels.push(copy);byKey.set(copy.key,copy);
  }
  return labels;
}

function navigateTo(editor,target) {
  if(!Number.isInteger(target?.position))return false;
  const position=Math.max(0,Math.min(target.position,editor.state.doc.content.size));
  const chain=editor.chain().focus();
  if(['equation','figure','table'].includes(target.kind))chain.setNodeSelection(position);
  else chain.setTextSelection(Math.min(position+1,editor.state.doc.content.size));
  return chain.scrollIntoView().run();
}

const CLEVEREF_COMMANDS=/^(?:[Cc]ref|zcref|[Cc]refrange|zcrefrange|[Cc]pageref|zcpageref|labelcref|labelcpageref|[Nn]amecref)$/;
function referenceKeys(attrs){
  if(/^[Cc]refrange$/.test(attrs.command)&&Array.isArray(attrs.args))return attrs.args.slice(0,2);
  const raw=attrs.keys ?? attrs.key ?? '';
  return String(raw).split(',').map(key=>key.trim()).filter(Boolean);
}
function referenceEntry(labels,key,editor){
  const item=labels.find(label=>label.key===key)??null;
  const pageInfo=item?pageInfoAt(editor,item.position):null;
  const page=pageInfo?.text??(item?.external?item.page??null:null);
  return {key,item,page,pageInfo,type:item?.type??item?.kind??'label',kind:item?.kind,
    name:item?.name??null,
    number:item?.ambiguous?null:item?.number??null,title:item?.title??'',
    subNumber:item?.subNumber??null,subLabel:item?.subLabel??null,subRef:item?.subRef??null,
    anchor:item?.anchor??'',ambiguous:Boolean(item?.ambiguous),missing:!item};
}
const AUTOREF_NAMES={chapter:['章','Chapter'],section:['节','Section'],subsection:['小节','Subsection'],
  subsubsection:['小节','Subsubsection'],part:['部分','Part'],figure:['图','Figure'],
  table:['表','Table'],equation:['公式','Equation'],page:['页','Page'],line:['行','Line']};
function fallbackName(kind){return t(...(AUTOREF_NAMES[kind]??['','']));}
// A declared theorem (or any label) may carry its own name; it wins over the
// built-in table so shared counters still display Lemma/Satz rather than the
// counter's creator.
export function referenceName(item){return item?.name||fallbackName(item?.type??item?.kind);}

export const Ref = Node.create({
  name: 'ref',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addOptions:()=>({externalLabels:null}),
  addAttributes: () => ({...commandAttributes(),equation:{default:false}}),
  parseHTML: () => [{ tag: 'span[data-ref]', getAttrs: dom => htmlAttrs(dom,{key:dom.dataset.ref,equation:dom.dataset.eqref==='true'}) }],
  renderHTML: ({ node }) => ['span', { 'data-ref': node.attrs.key, 'data-eqref':String(node.attrs.equation),'data-reference-attrs':JSON.stringify(node.attrs) }, serializeReference(node.attrs)],
  addNodeView() {
    const externalLabels=this.options.externalLabels;
    return ({ node, editor, getPos }) => {
      const collect=()=>collectReferenceLabels(editor.state.doc,null,externalLabels?.()??[]);
      const dom = document.createElement('span');
      dom.className = 'ref-node';
      dom.contentEditable = 'false';
      let target=null;
      const render = () => {
        dom.dataset.refView = node.attrs.key;
        dom.dataset.referenceStarred=String(Boolean(node.attrs.starred));
        const command=referenceCommand(node.attrs);
        if(['href','url','hyperref','hyperlink','hypertarget'].includes(command)){
          const display=node.attrs.display??node.attrs.key??'';
          const destination=node.attrs.target??'';
          dom.dataset.referenceState='resolved';
          dom.dataset.referenceLink='full';
          dom.dataset.referenceHref=command==='href'||command==='url'?node.attrs.key??'':'';
          dom.dataset.referenceDestination=destination;
          dom.dataset.referenceAnchor=(command==='hyperlink'||command==='hypertarget')?destination:'';
          dom.textContent=display;
          dom.classList.remove('missing');
          dom.dataset.tooltip=serializeReference(node.attrs);
          return;
        }
        if(CLEVEREF_COMMANDS.test(command)){
          const config=cleverefConfig(editor.state.doc.attrs.layoutPreamble||'');
          const labels=collect();
          const entries=referenceKeys(node.attrs).map(key=>referenceEntry(labels,key,editor));
          target=entries[0]?.item??null;
          const text=cleverefText(command,entries,config,/^[Cc]refrange$/.test(command));
          const missing=entries.some(entry=>entry.missing||entry.ambiguous);
          const pageMissing=/pageref$/.test(command)&&entries.some(entry=>entry.page==null);
          dom.dataset.referenceAnchor=entries[0]?.anchor??'';
          dom.dataset.referenceState=missing?'missing':pageMissing?'page-unavailable':'resolved';
          dom.dataset.referenceLink=config.nameinlink?'full':'number';
          dom.textContent=text;
          dom.classList.toggle('missing',missing||pageMissing);
          dom.dataset.tooltip=serializeReference(node.attrs);
          return;
        }
        const extended=['nameref','Nameref','ztitleref','vref','Vref','vpageref','Vpageref',
          'fref','Fref','upref','zref','zcheck','zvref','Zvref','zvpageref','Zvpageref'];
        if(extended.includes(command)){
          const labels=collect();
          const entries=referenceKeys(node.attrs).map(key=>referenceEntry(labels,key,editor));
          const first=entries[0];
          target=first?.item??null;
          const missing=entries.some(entry=>entry.missing||entry.ambiguous);
          const property=command==='zref'?zrefProperty(node.attrs.options):'number';
          const page=command.endsWith('pageref')||command==='vpageref'||command==='Vpageref'||
            command==='zvpageref'||command==='Zvpageref'||(command==='zref'&&property==='page');
          const title=['nameref','Nameref','ztitleref'].includes(command)||(command==='zref'&&property==='title');
          const vario=/^(?:vref|Vref|zvref|Zvref)$/.test(command);
          const name=vario?referenceName(first):'';
          const number=first?.number??null;
          const current=vario?pageInfoAt(editor,editor.state.selection.from):null;
          const language=cleverefConfig(editor.state.doc.attrs.layoutPreamble||'').language;
          dom.dataset.referenceAnchor=first?.anchor??'';
          dom.dataset.referenceState=missing?'missing':page?(first?.page?'resolved':'page-unavailable'):'resolved';
          if(command==='upref')dom.dataset.referenceUpright='true';else delete dom.dataset.referenceUpright;
          dom.textContent=command==='zcheck'?(missing?'':number??''):
            missing?'??':vario?variorefText(name,number,first?.pageInfo,current?.value??null,language):
            page?(first?.page??'?'):title?(first?.title||number||'??'):
            name?[name,number].filter(Boolean).join(' '):number??'??';
          dom.classList.toggle('missing',missing||(page&&!first?.page));
          dom.dataset.tooltip=serializeReference(node.attrs);
          return;
        }
        target=collect().find(item=>item.key===node.attrs.key)??null;
        if(target&&!target.external)target.page=pageInfoAt(editor,target.position)?.text??null;
        const number = target?.number ?? null;
        const page=command==='pageref';
        const pageText=target?.page??null;
        const subText=target?.subRef??target?.subNumber??null;
        dom.dataset.referenceAnchor=target?.anchor??'';
        dom.dataset.referenceState=target?.ambiguous?'ambiguous':!target?'missing':page?(pageText?'resolved':'page-unavailable'):
          command==='subref'?(subText?'resolved':'unnumbered'):number?'resolved':'unnumbered';
        dom.textContent=page?(pageText??'?'):command==='subref'?(subText??'?'):
          command==='eqref'?`(${number??'?'})`:command==='autoref'?(number?[referenceName(target),number].filter(Boolean).join(' '):'?'):number??'?';
        dom.classList.toggle('missing', Boolean(target?.ambiguous)||!target||(page?!pageText:command==='subref'?!subText:number==null));
        dom.dataset.tooltip=serializeReference(node.attrs)+(page&&!pageText?' 鈥?'+t('椤电爜闇€鐢?LaTeX 缂栬瘧纭畾','Page number requires LaTeX compilation'):'');
      };
      render();
      dom.refreshRef = render;
      const onLayout=()=>render();
      window.addEventListener('lineae-layout',onLayout);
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
        destroy(){window.removeEventListener('lineae-layout',onLayout);},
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
  addAttributes: () => ({ text: { default: '' }, number: { default: null },
    command: { default: 'footnote' }, sourceCommand: { default:null } }),
  parseHTML: () => [{ tag: 'sup[data-footnote]', getAttrs: dom => ({
    text: dom.dataset.footnote,
    sourceCommand:dom.dataset.footnoteSource??null,
    ...(dom.dataset.footnoteNumber ? { number: dom.dataset.footnoteNumber } : {}),
    ...(dom.dataset.footnoteCommand ? { command: dom.dataset.footnoteCommand } : {}),
  }) }],
  renderHTML: ({ node }) => ['sup', {
    'data-footnote': node.attrs.text,
    ...(node.attrs.sourceCommand && {'data-footnote-source':node.attrs.sourceCommand}),
    ...(node.attrs.number ? { 'data-footnote-number': node.attrs.number } : {}),
    ...(node.attrs.command && node.attrs.command !== 'footnote'
      ? { 'data-footnote-command': node.attrs.command } : {}),
  }, ''],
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
        dom.textContent = node.attrs.number || String(number || 1);
        dom.dataset.footnote=node.attrs.text;
        if (node.attrs.number) dom.dataset.footnoteNumber = node.attrs.number;
        if (node.attrs.command && node.attrs.command !== 'footnote')
          dom.dataset.footnoteCommand = node.attrs.command;
        dom.dataset.tooltipZh = '鑴氭敞: ' + node.attrs.text;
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

export const MarginNote = Node.create({
  name: 'marginnote',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({text: {default: ''}, command: {default: 'marginnote'},
    left: {default: null}, offset: {default: null}, source: {default: null}}),
  parseHTML: () => [{tag: 'span[data-margin-note]', getAttrs: dom => {
    try { return JSON.parse(dom.dataset.marginNote); } catch { return false; }
  }}],
  renderHTML: ({node}) => ['span', {'data-margin-note': JSON.stringify(node.attrs),
    'aria-hidden': 'true'}],
  addNodeView() {
    return ({node}) => {
      const dom = document.createElement('span');
      dom.className = 'marginnote-node';
      dom.contentEditable = 'false';
      dom.setAttribute('aria-hidden', 'true');
      dom.dataset.marginNote = JSON.stringify(node.attrs);
      dom.dataset.tooltipZh = '边注: ' + node.attrs.text;
      dom.dataset.tooltipEn = 'Margin note: ' + node.attrs.text;
      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false;
          node = next;
          dom.dataset.marginNote = JSON.stringify(node.attrs);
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
      const render = (numbers) => {
        dom.dataset.citeView = node.attrs.key;
        const targets=citationTargets(node.attrs.key,typeof library==='function'?library():library);
        const unresolved=targets.filter(target=>target.status!=='resolved');
        const numbered=numbers&&(!node.attrs.command||node.attrs.command==='cite');
        const labels=numbered?targets.map(({key,status})=>{
          if(status!=='resolved')return '?';
          if(!numbers.has(key))numbers.set(key,numbers.size+1);
          return numbers.get(key);
        }).join(', '):node.attrs.key;
        const display='['+labels+']';
        if(dom.textContent!==display)dom.textContent=display;
        dom.toggleAttribute('data-numbered-cite',Boolean(numbered));
        dom.dataset.referenceState=unresolved.some(t=>t.status==='ambiguous')?'ambiguous':unresolved.length?'missing':'resolved';
        dom.dataset.missingKeys=JSON.stringify(unresolved.map(t=>t.key));
        dom.classList.toggle('missing',unresolved.length>0);
        dom.dataset.tooltip=serializeReference(node.attrs,'cite')+targets.filter(t=>t.entry).map(t=>'\n'+[t.entry.author,t.entry.title,t.entry.year].filter(Boolean).join(' 鈥?')).join('');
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

const LIST_CONFIG = {
  toc: { name: 'tableOfContents', command: 'tableofcontents', titleKey: 'contentsname', titleZh: '鐩綍', titleEn: 'Contents' },
  lof: { name: 'listOfFigures', command: 'listoffigures', titleKey: 'listfigurename', titleZh: '鎻掑浘', titleEn: 'List of Figures' },
  lot: { name: 'listOfTables', command: 'listoftables', titleKey: 'listtablename', titleZh: '琛ㄦ牸', titleEn: 'List of Tables' },
};
function createList(kind) {
  const config = LIST_CONFIG[kind];
  return Node.create({
  name: config.name,
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML: () => kind === 'toc'
    ? [{ tag: 'div[data-toc]:not([data-list])' }]
    : [{ tag: `div[data-toc][data-list="${kind}"]` }],
  renderHTML: () => ['div', kind === 'toc' ? { 'data-toc': '' } : { 'data-toc': '', 'data-list': kind }],
  addNodeView() {
    return ({ editor }) => {
      const dom = document.createElement('div');
      dom.className = 'toc-block';
      dom.dataset.tocView = '';
      if (kind !== 'toc') dom.dataset.tocList = kind;
      dom.contentEditable = 'false';
      let rows = [];
      let retry = 0;
      let pagesFrame = 0;
      let currentKeys = '';
      // TeX leaders are real glyphs measured against the available gap; a tiled
      // background would paint dots through the title glyphs. Fill each leader
      // with just enough measured dot glyphs and clip the remainder.
      const updateLeaders = () => {
        tocMeasureContext ??= document.createElement('canvas').getContext('2d');
        const xe = editor.view.dom.dataset.paragraphProfile === 'xelatex';
        const zoom = xe ? layoutScale(dom) || 1 : 1;
        for (const row of rows) {
          const leader = row.leader;
          if (!leader?.isConnected) continue;
          if (leader.dataset.tocLeader !== 'dots') { if (leader.textContent) leader.textContent = ''; continue; }
          const rect = leader.getBoundingClientRect();
          const width = rect.width / zoom;
          if (!(width > 0)) {
            if (leader.textContent) leader.textContent = '';
            leader.dataset.tocLeaderSignature = '';
            continue;
          }
          const style = getComputedStyle(leader);
          const fontSize = Number.parseFloat(style.fontSize) || 16;
          tocMeasureContext.font = style.font || [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(' ');
          const dot = leader.dataset.tocDot || '.';
          const dotWidth = tocMeasureContext.measureText(dot).width || fontSize;
          // An unset separator means the class default (\@dotsep 4.5mu = .5em),
          // not zero: \dotfill and the stock leaders keep that gap.
          const sepEm = leader.dataset.tocSepEm != null ? Number(leader.dataset.tocSepEm) : .5;
          const advance = leader.dataset.tocAdvanceEm != null
            ? Number(leader.dataset.tocAdvanceEm) * fontSize
            : dotWidth + sepEm * fontSize;
          if (!(advance > 0)) continue;
          // TeX aligns complete leader boxes to the start of the line.
          const start = xe ? (rect.left - row.body.parentElement.getBoundingClientRect().left) / zoom : 0;
          const offset = Math.ceil(start / advance) * advance - start;
          const count = xe ? Math.max(0, Math.floor((width - offset) / advance)) : Math.ceil(width / advance) + 1;
          const indent = xe ? offset + (advance - dotWidth) / 2 : 0;
          const signature = `${count}|${advance.toFixed(3)}|${indent.toFixed(3)}|${dot}`;
          if (leader.dataset.tocLeaderSignature === signature) continue;
          leader.dataset.tocLeaderSignature = signature;
          leader.textContent = dot.repeat(count);
          leader.style.textIndent = indent + 'px';
          leader.style.letterSpacing = `${advance - dotWidth}px`;
        }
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
          const fields = row.element.querySelectorAll('math-field');
          if (!fields.length) mixTocText(row.element, row.text, width);
          for (const field of fields) {
            const left = field.previousSibling?.nodeValue?.at(-1);
            const right = field.nextSibling?.nodeValue?.[0];
            field.style.marginInlineStart = left && mixesScripts(left,'x') ? width+'px' : '';
            field.style.marginInlineEnd = right && mixesScripts('x',right) ? width+'px' : '';
          }
          row.width = width;
          row.mixed = true;
        }
      };
      const updatePages = () => {
        pagesFrame = 0;
        if (!dom.isConnected) return;
        mixRows();
        updateLeaders();
        const page = editor.view.dom.closest('.document-page');
        const sheet = page?.querySelector('.document-sheet');
        if (!page || !sheet) return;
        let pageRect, pitch, zoom;
        let unresolved = false;
        const mainStart = page.dataset.mainStart ? Number(page.dataset.mainStart) : null;
        const frontmatter = page.dataset.frontmatter === 'true' || mainStart !== null;
        const pageOffset = Number(page.dataset.pageOffset || 0);
        const pageReset = Number(page.dataset.pageReset || 0);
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
            ? displayPageNumber(pageIndex, { frontmatter, mainStart, pageOffset, pageReset }).text
            : '';
        });
        rows.forEach((row,i) => {
          const value = row.pageNumbers ? numbers[i] : '';
          if (row.page.textContent !== value) row.page.textContent = value;
        });
        if (unresolved && retry < 3) { retry += 1; schedulePages(); }
        else retry = 0;
      };
      // The NodeView may be rebuilt and refreshed before its new document
      // has even been attached. Measure the connected entries together.
      const schedulePages = () => {
        if (!pagesFrame) pagesFrame = requestAnimationFrame(updatePages);
      };
      const render = (afterEdit=false) => {
        const preamble = editor.state.doc.attrs.layoutPreamble || '';
        const chinese = resolveChineseProfile({ preamble });
        const cjk = chinese.enabled ? resolveCjkOptions(preamble, chinese) : null;
        const model = buildListModel(editor.state.doc, { kind });
        if (editor.view.dom.dataset.paragraphProfile === 'xelatex') for (const item of model.entries) {
          if (item.kind !== 'heading' || item.shortTitle != null || !Number.isInteger(item.position)) continue;
          const heading = editor.state.doc.nodeAt(item.position);
          if (heading?.type.name !== 'heading' || !heading.content.content.some(child => child.type.name === 'math')) continue;
          item.mathTitle = heading.content.content.map(child =>
            child.type.name === 'math' ? '$' + child.attrs.latex + '$' : child.textContent.replaceAll('$','\\$')).join('');
        }
        const chapters = Boolean(model.chapters);
        const modelStyle = model.style ?? {};
        const levelSignature = Object.fromEntries(Object.entries(modelStyle.levels ?? {}).map(([name, level]) => [name, {
          indent: level.indentCss ?? level.indent, numwidth: level.numwidthCss ?? level.numwidth,
          left: level.left, labelWidth: level.labelWidth, leader: level.leader,
          pageWidth: level.pageWidth, rightMargin: level.rightMargin,
          pageNumbers: level.pageNumbers, above: level.aboveCss, below: level.belowCss, before: level.beforeSkipCss,
        }]));
        const styleSignature = JSON.stringify({
          w: modelStyle.pageWidthCss ?? modelStyle.pageWidth,
          r: modelStyle.rightMarginCss ?? modelStyle.rightMargin,
          d: modelStyle.dot, s: modelStyle.dotsep, levels: levelSignature,
        });
        const keys = kind + '|' + styleSignature + '|' + model.entries.map(item => `${item.position}:${item.command}:${item.tocPrefix ?? ''}:${item.displayLabel || item.number}:${item.mathTitle ?? item.tocText}:${item.tocDataText ?? ''}:${item.penalty ?? 0}`).join('|');
        if (keys === currentKeys) {
          // Pagination publishes the settled coordinates after a text edit.
          if (!afterEdit) schedulePages();
          return;
        }
        const focusPosition = document.activeElement?.closest?.('.toc-entry')?.dataset?.headingPosition;
        currentKeys = keys;
        dom.replaceChildren();
        retry = 0;
        const title = document.createElement('div');
        title.className = 'toc-title';
        title.dataset.zh = config.titleZh;
        title.dataset.en = config.titleEn;
        title.textContent = chinese.names[config.titleKey] || config.titleEn;
        if (chinese.enabled) title.dataset.headingCjkFace = chinese.headingFace;
        dom.dataset.tocChapters = String(chapters);
        dom.style.setProperty('--toc-pnumwidth', modelStyle.pageWidthCss ?? modelStyle.pageWidth ?? '1.55em');
        dom.style.setProperty('--toc-tocrmarg', modelStyle.rightMarginCss ?? modelStyle.rightMargin ?? '2.55em');
        dom.append(title);
        rows = model.entries.map((item,itemIndex) => {
          const entryConfig = kind === 'toc' ? tocLevelConfig(item.command, chapters) : { indent: 1.5, numwidth: 2.3, special: false };
          const levelStyle = item.style ?? modelStyle.levels?.[item.command ?? item.kind] ?? null;
          const indent = levelStyle?.indentCss ?? levelStyle?.indent ?? levelStyle?.left ?? (entryConfig.indent + 'em');
          const numwidth = levelStyle?.numwidthCss ?? levelStyle?.numwidth ?? levelStyle?.labelWidth ?? (entryConfig.numwidth + 'em');
          const leaderInfo = levelStyle?.leader ?? {
            type: entryConfig.special ? 'none' : 'dots', dot: modelStyle.dot ?? '.',
            advanceEm: null, sepEm: null, measureDot: true,
          };
          const pageNumbers = levelStyle?.pageNumbers !== false;
          const inline = Boolean(levelStyle?.inline);
          const row = document.createElement('div');
          row.className = 'toc-entry';
          row.setAttribute('role','link');
          row.tabIndex = 0;
          row.dataset.headingPosition = String(item.position);
          row.dataset.tocCommand = item.command;
          row.dataset.tocDepth = String(item.depth);
          row.dataset.tocLevel = String(item.level);
          row.dataset.tocExplicit = String(item.explicit);
          row.dataset.tocList = kind;
          row.dataset.tocSpecial = String(Boolean(entryConfig.special));
          row.dataset.tocPenalty = String(item.penalty ?? 0);
          row.dataset.tocPageNumbers = String(pageNumbers);
          row.dataset.tocInline = String(inline);
          if (item.tocDataText) row.dataset.tocData = item.tocDataText;
          if (entryConfig.special && chinese.enabled) row.dataset.headingCjkFace = chinese.headingFace;
          row.style.setProperty('--toc-indent', indent);
          row.style.setProperty('--toc-numwidth', numwidth);
          if (levelStyle?.pageWidth) row.style.setProperty('--toc-pnumwidth', levelStyle.pageWidth);
          if (levelStyle?.rightMargin) row.style.setProperty('--toc-tocrmarg', levelStyle.rightMargin);
          const above = levelStyle?.aboveCss ?? levelStyle?.beforeSkipCss;
          if (above) row.style.marginTop = above;
          if (levelStyle?.belowCss) row.style.marginBottom = levelStyle.belowCss;
          const number = document.createElement('span');
          number.className = 'toc-number';
          number.textContent = [item.tocPrefix, item.displayLabel || item.number]
            .filter(Boolean).join(' ');
          if (item.tocPrefix) row.dataset.tocPrefix = item.tocPrefix;
          if (item.endnotesEntry) row.dataset.tocEndnotes = 'true';
          if (item.appendicesStart) row.dataset.tocAppendicesStart = 'true';
          const body = document.createElement('span');
          body.className = 'toc-entry-body';
          const content = document.createElement('span');
          content.className = 'toc-entry-text';
          if (item.mathTitle) renderCaptionPreview(content, item.mathTitle);
          else content.textContent = item.tocText ?? item.text;
          const data = document.createElement('span');
          data.className = 'toc-data';
          data.textContent = item.tocDataText ?? '';
          if (!item.tocDataText) data.hidden = true;
          const leader = document.createElement('span');
          leader.className = 'toc-leader';
          leader.setAttribute('aria-hidden','true');
          leader.dataset.tocLeader = inline ? 'none' : leaderInfo.type ?? 'none';
          if (leaderInfo.dot) leader.dataset.tocDot = leaderInfo.dot;
          if (leaderInfo.advanceEm != null) leader.dataset.tocAdvanceEm = String(leaderInfo.advanceEm);
          if (leaderInfo.sepEm != null) leader.dataset.tocSepEm = String(leaderInfo.sepEm);
          leader.dataset.tocMeasureDot = String(leaderInfo.measureDot !== false);
          body.append(content, data, leader);
          const pageNumber = document.createElement('span');
          pageNumber.className = 'toc-page';
          pageNumber.dataset.tocPageNumbers = String(pageNumbers);
          const jump=()=>navigateTo(editor,item);
          row.addEventListener('click',jump);
          row.addEventListener('keydown',event=>{if(event.key==='Enter' || event.key===' '){event.preventDefault();jump();}});
          row.append(number, body, pageNumber);
          const gap = document.createElement('div');
          gap.className = 'toc-page-gap';
          gap.setAttribute('aria-hidden','true');
          const previous = model.entries[itemIndex - 1];
          const sameInline = inline && previous?.style?.inline &&
            previous.command === item.command && previous.depth === item.depth;
          if (sameInline) {
            const separator = document.createElement('span');
            separator.className = 'toc-inline-separator';
            separator.textContent = String(levelStyle?.separator ?? '')
              .replace(/\\(?:quad|qquad|,)/g, ' ').replace(/\\[a-zA-Z]+/g, '').trim() || ' ';
            dom.append(separator, row);
          } else {
            dom.append(gap, row);
          }
          return {position:item.position,page:pageNumber,matter:item.matter,element:content,body,text:item.tocText ?? item.text,cjk,mixed:false,width:-1,leader,pageNumbers};
        });
        schedulePages();
        if (focusPosition) dom.querySelector(`.toc-entry[data-heading-position="${focusPosition}"]`)?.focus();
      };
      render();
      const layout = () => { retry = 0; schedulePages(); };
      window.addEventListener('lineae-layout',layout);
      // Glue widths depend on the web fonts; measure again once they settle.
      document.fonts?.ready?.then(() => { if (dom.isConnected) { mixRows(); updateLeaders(); } });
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
}

export const TableOfContents = createList('toc');
export const ListOfFigures = createList('lof');
export const ListOfTables = createList('lot');

export function refreshReferences(root, editor, afterEdit=false) {
  if(editor){
    const numbering=documentNumbers(editor.state.doc);
    for(const [position,item] of numbering.objects){
      const dom=editor.view.nodeDOM(position);
      if(item.kind==='equation'){dom?.refreshNumbers?.();continue;}
      // Declared head, fonts and QED live on the block; CSS reads them instead
      // of assuming every theorem counter is `theorem` or every proof ends in □.
      if(item.kind==='theorem'){
        if(dom){
          dom.dataset.theoremHeading=item.heading;
          dom.dataset.theoremHead=item.head??'';
          dom.dataset.theoremBody=item.body??'';
          dom.dataset.theoremQed=item.qed??'';
          for(const [property,value] of [['--theorem-space-above',item.above],['--theorem-space-below',item.below]])
            if(value)dom.style.setProperty(property,value);else dom.style.removeProperty(property);
        }
        continue;
      }
      const label=dom?.matches('.document-subfigures')
        ? dom.querySelector('.document-subfigures-caption .document-caption-label')
        : dom?.querySelector('.document-caption-label,.caption-label');
      if(label)label.dataset.captionValue=item.number;
      if(item.kind==='subfigure'||item.kind==='subtable'){
        if(label)label.textContent=item.subLabel?item.subLabel+' ':'';
        const holder=dom?.matches?.('.document-image')?dom:dom?.querySelector?.('.document-image');
        if(holder){
          if(item.subNumber)holder.dataset.subfigureNumber=item.subNumber;
          else delete holder.dataset.subfigureNumber;
          if(item.anchor)holder.dataset.subfigureAnchor=item.anchor;
          else delete holder.dataset.subfigureAnchor;
        }
      }
    }
  }
  root.querySelectorAll('[data-ref-view]').forEach(element => element.refreshRef?.());
  const citeNumbers=root.hasAttribute('data-unsrt-citations')?new Map():null;
  root.querySelectorAll('[data-cite-view]').forEach(element => element.refreshCite?.(citeNumbers));
  root.querySelectorAll('[data-toc-view]').forEach(element => element.refreshToc?.(afterEdit));
}

export function installDocumentOutline(editor) {
  return createOutlinePanel(editor,{readOutline:outline,navigate:navigateTo});
}
