import {indexTerm} from '../../latex/package-print.mjs';
import {footnoteDisplayText} from '../../latex/inline.mjs';
import {paperDeclarations} from '../../latex/paper-declarations.mjs';
﻿import { BIBTEX_STYLES } from '../../bib/tex-citations.mjs';
import {documentNumbers} from '../../latex/document-numbering.mjs';
import {headingOutline} from '../../latex/heading-numbering.mjs';
import {buildListModel,pageIndexAtSourcePosition,listText} from '../../latex/toc-model.mjs';
import {resolveChineseProfile} from '../../latex/chinese-profile.mjs';
import {createOutlinePanel} from '../ui/outline-panel.js';
import { Node } from '@tiptap/core';
import { t } from '../ui/i18n.mjs';
import { numberedMathRows } from '../../latex/math-environments.mjs';
import { isUnicodeLatex, usesCtex, referencePackageConfiguration, packageOptions, readOptionList } from '../../latex/packages.mjs';
import { displayPageNumber } from '../../latex/document-numbering.mjs';
import {referenceCommand,serializeReference,plainFancyref,cleverefConfig,cleverefText,zrefProperty,variorefText,externalDocuments,externalAuxLabels} from '../../latex/reference-commands.mjs';
import {referenceFilePath} from '../project/reference-paths.mjs';
import {sourceStructure,groupEnd} from '../../latex/source-structure.mjs';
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

const commandAttributes=()=>({key:{default:''},command:{default:null},sourceCommand:{default:null},starred:{default:false},keys:{default:null},args:{default:null},options:{default:null},parenOptions:{default:null},link:{default:false},display:{default:null},target:{default:null}});
function htmlAttrs(dom,fallback) {
  try{return {...fallback,...JSON.parse(dom.dataset.referenceAttrs??'{}')};}catch{return false;}
}

// Handwritten thebibliography entries are the authority for \cite in that
// document: only an item without an optional label advances enumiv, so default
// labels count automatic items while explicit labels are printed verbatim.
// Duplicate keys are ambiguous rather than silently picking one entry.
export function bibliographyEntries(doc) {
  const entries=[];
  const each=fn=>{
    if(typeof doc?.descendants==='function'){doc.descendants(fn);return;}
    const walk=node=>{for(const child of node?.content??[]){fn(child,null);walk(child);}};
    walk(doc);
  };
  const citations=new Map();
  each((node,position)=>{
    const nodeType=typeof node?.type==='string'?node.type:node?.type?.name;
    if(nodeType!=='cite'||node.attrs?.command&&node.attrs.command!=='cite')return;
    const raw=node.attrs?.key??node.attrs?.keys??'';
    for(const key of String(raw).split(',').map(value=>value.trim()).filter(Boolean)){
      const list=citations.get(key)??[];
      list.push(position??null);
      citations.set(key,list);
    }
  });
  each((node,position)=>{
    const nodeType=typeof node?.type==='string'?node.type:node?.type?.name;
    const amsrefs=node.attrs?.listVariant?.kind==='amsrefs';
    const bibliography=node.attrs?.latexEnvironment==='thebibliography';
    if(nodeType!=='orderedList'||!(amsrefs||bibliography))return;
    const saved=node.attrs?.customListSource;
    if(!Array.isArray(saved?.items))return;
    const widestLabel=node.attrs?.environmentParameters?.[0]??node.attrs?.listVariant?.widestLabel??null;
    const occurrences=new Map();
    const local=[];
    let automatic=0;
    saved.items.forEach((record,index)=>{
      const key=typeof record?.key==='string'?record.key:null;
      if(!key)return;
      let entry;
      if(amsrefs){
        const label=typeof record.label==='string'?record.label:null;
        entry={key,label,explicit:label!==null,ordinal:index+1,widestLabel,
          position:position??null,ambiguous:false,amsrefs:true,entryType:record.type??null,
          backrefs:(citations.get(key)??[]).slice()};
      }else{
        const explicit=record.label??node.content?.[record.index??index]?.attrs?.itemLabel??null;
        if(explicit===null)automatic++;
        entry={key,label:explicit??String(automatic),explicit:explicit!==null,ordinal:index+1,widestLabel,
          position:position??null,ambiguous:false};
      }
      occurrences.set(key,(occurrences.get(key)??0)+1);
      local.push(entry);
    });
    for(const entry of local)if((occurrences.get(entry.key)??0)>1){
      entry.ambiguous=true;entry.label=null;
    }
    entries.push(...local);
  });
  return entries;
}

export function citationTargets(keys,library,doc=null) {
  const entries=library?.entriesByKey??new Map((library?.entries??[]).map(entry=>[entry.key,entry]));
  const conflicts=library?.conflicts;
  const bibliography=doc?bibliographyEntries(doc):[];
  const byBibKey=new Map(bibliography.map(entry=>[entry.key,entry]));
  const useBibliography=bibliography.length>0;
  return keys.split(',').map(key=>{
    key=key.trim();
    if(useBibliography){
      const entry=byBibKey.get(key)??null;
      if(!entry)return {key,entry:null,label:null,status:'missing'};
      if(entry.ambiguous)return {key,entry:null,label:null,status:'ambiguous'};
      return {key,entry,label:entry.label,status:'resolved'};
    }
    const entry=entries.get(key)??null;
    return {key,entry,status:entry?'resolved':conflicts?.has(key)?'ambiguous':'missing'};
  });
}

// Index configuration is static analysis only: it reads the provider package,
// its declared indexes and whether imakeidx was asked to run a tool itself.
// It never runs makeindex/xindy and never claims sorted or paginated output.
const IMAKEIDX_OPTIONS = new Set(['xindy', 'texindy', 'truexindy', 'makeindex',
  'noautomatic', 'nonewpage', 'splitindex', 'original', 'quiet']);

function skipIndexTrivia(source, index) {
  const trivia = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  trivia.lastIndex = index;
  trivia.exec(source);
  return trivia.lastIndex;
}

function indexBraceGroup(source, index) {
  if (source[index] !== '{') return null;
  const end = groupEnd(source, index);
  return end < 0 ? null : {value: source.slice(index + 1, end - 1), end};
}

function unbracedOptionValue(value) {
  const text = String(value ?? '').trim();
  if (text.startsWith('{') && groupEnd(text, 0) === text.length) return text.slice(1, -1).trim();
  return text;
}

function parseIndexDeclarations(preamble) {
  const source = String(preamble ?? '');
  const records = [];
  let malformed = null;
  for (const token of sourceStructure(source)) {
    if (token.kind === 'invalid') { malformed = 'Invalid index declaration source.'; break; }
    if (token.kind === 'begin' && token.topLevel && token.value === '\\begin{document}') break;
    if (token.kind !== 'command' || !token.topLevel) continue;
    if (token.value !== '\\makeindex' && token.value !== '\\newindex' &&
        token.value !== '\\renewindex') continue;
    const command = token.value.slice(1);
    let cursor = skipIndexTrivia(source, token.end), raw = source.slice(token.index, token.end);
    let options = null;
    if (command === 'makeindex' && source[cursor] === '[') {
      const end = groupEnd(source, cursor);
      if (end < 0) { malformed = 'Unterminated makeindex options.'; break; }
      options = readOptionList(source.slice(cursor + 1, end - 1));
      raw = source.slice(token.index, end);
      cursor = skipIndexTrivia(source, end);
    }
    const args = [];
    for (let count = 0; count < 4; count += 1) {
      const argument = indexBraceGroup(source, cursor);
      if (!argument) break;
      args.push(argument.value);
      cursor = skipIndexTrivia(source, argument.end);
      raw = source.slice(token.index, argument.end);
    }
    if (command !== 'makeindex' && args.length !== 4) {
      malformed = command + ' needs four literal arguments.';
      break;
    }
    records.push({command, raw, args, options});
  }
  return {records, malformed};
}

export function indexConfiguration(preamble = '') {
  const source = String(preamble ?? '');
  const packageView = referencePackageConfiguration(source, {engine: 'xelatex'});
  const providers = packageView.providers.filter(provider => provider.role === 'index');
  const parsed = parseIndexDeclarations(source);
  const provider = providers.length === 1 ? providers[0] : null;
  const unsupported = reason => ({
    engine: 'xelatex', documentClass: packageView.documentClass,
    provider: provider?.name ?? null, providers: providers.map(item => item.name),
    supported: false, reason,
    automatic: false, declarations: parsed.records,
    indexes: [],
    externalTool: {program: null, executed: false, sorted: false, paginated: false},
  });
  if (providers.length === 0) return unsupported('No index package is loaded.');
  if (providers.length > 1) return unsupported('Multiple index packages are loaded; ownership is ambiguous.');
  if (provider.placeholder || provider.opaque || !provider.executable) {
    return unsupported('The index package declaration is a placeholder or opaque.');
  }
  const packageOptions = (provider.options ?? []).map(option =>
    String(option.semantic ?? option.key ?? '').toLowerCase());
  if (provider.name === 'makeidx' || provider.name === 'index') {
    if (packageOptions.length) return unsupported('The ' + provider.name + ' package takes no options.');
  } else if (provider.name === 'imakeidx') {
    const invalid = (provider.options ?? []).some(option => {
      const key = String(option.key ?? option.semantic ?? '').toLowerCase();
      const semantic = option.semantic == null ? key : String(option.semantic).toLowerCase();
      return option.value != null || !IMAKEIDX_OPTIONS.has(key) || !IMAKEIDX_OPTIONS.has(semantic);
    });
    if (invalid) return unsupported('Unknown imakeidx package option.');
  } else return unsupported('Unsupported index provider.');
  if (parsed.malformed) return unsupported(parsed.malformed);
  if (provider.name === 'makeidx' && parsed.records.some(record =>
    record.command !== 'makeindex' || record.options?.length)) {
    return unsupported('makeidx accepts only plain \\makeindex.');
  }
  const indexes = [];
  for (const record of parsed.records) {
    if (record.command === 'makeindex') {
      if (record.options?.length && provider.name !== 'imakeidx') {
        return unsupported('Only imakeidx accepts makeindex options.');
      }
      const get = key => record.options?.find(option =>
        String(option.key ?? '').toLowerCase() === key)?.value ?? null;
      const name = unbracedOptionValue(get('name')) || 'default';
      const title = unbracedOptionValue(get('title')) || 'Index';
      indexes.push({name, inputExtension: 'idx', outputExtension: 'ind', title,
        declaration: record.raw});
    } else {
      if (provider.name === 'makeidx') return unsupported('makeidx does not define \\newindex.');
      indexes.push({
        name: record.args[0].trim(), inputExtension: record.args[1].trim(),
        outputExtension: record.args[2].trim(), title: record.args[3].trim(),
        declaration: record.raw,
      });
    }
  }
  const automatic = provider.name === 'imakeidx' && !packageOptions.includes('noautomatic');
  const xindy = provider.name === 'imakeidx' &&
    packageOptions.some(option => ['xindy', 'texindy', 'truexindy'].includes(option));
  return {
    engine: 'xelatex', documentClass: packageView.documentClass,
    provider: provider.name, providers: [provider.name], supported: true,
    automatic, declarations: parsed.records, indexes,
    externalTool: {
      program: xindy ? 'xindy' : 'makeindex',
      executed: false, sorted: false, paginated: false,
    },
  };
}

// Declaration parsing only depends on the preamble. Inline index writes and
// print targets share the same provider and named-index checks.
let indexPreamble,indexConfig;
export function indexTarget(preamble,name){
  if(indexPreamble!==preamble){
    indexConfig=indexConfiguration(preamble);
    indexPreamble=preamble;
  }
  if(!indexConfig?.supported)return;
  const matches=indexConfig.indexes.filter(item=>item.name===name);
  if(matches.length===1&&!/[\\{}%#$&^_~]/.test(matches[0].title))
    return {provider:indexConfig.provider,title:matches[0].title};
}

export function indexEntries(doc) {
  const writes = [], blocks = [];
  const each = visit => {
    if (typeof doc?.descendants === 'function') { doc.descendants(visit); return; }
    const walk = node => { for (const child of node?.content ?? []) { visit(child, null); walk(child); } };
    walk(doc);
  };
  each(node => {
    const type = typeof node?.type === 'string' ? node.type : node?.type?.name;
    if (type === 'index') {
      const option = Array.isArray(node.attrs?.options) ? node.attrs.options[0] : null;
      writes.push({index: String(option ?? 'default'), entry: String(node.attrs?.key ?? ''),
        command: node.attrs?.command ?? 'index'});
    } else if (type === 'orderedList' &&
        (node.attrs?.latexEnvironment === 'theindex' ||
         node.attrs?.listVariant?.kind === 'theindex')) {
      const items = Array.isArray(node.attrs?.customListSource?.items)
        ? node.attrs.customListSource.items : [];
      blocks.push({
        entries: items.map((item, index) => ({
          index: item.index ?? index,
          entry: String(item.entry ?? ''),
        })),
        sorted: false, paginated: false,
      });
    }
  });
  return {
    writes, blocks,
    sorted: false, paginated: false, externalExecuted: false,
  };
}

const NATBIB_OPTIONS = new Set(['numbers','authoryear','round','square','curly','comma',
  'semicolon','colon','nobibstyle','bibstyle','sort','compress','sort&compress']);
const NATBIB_AUTHOR_STYLES = new Set(['plainnat','abbrvnat','unsrtnat']);
const CITE_OPTIONS = new Set(['verbose','nospace','space','nobreak','nosort','sort',
  'nocompress','compress','noadjust','adjust']);

function unsupportedCitation(family,style,reason,provider=null) {
  return {supported:false,executable:false,family:family??null,style:style??null,
    placeholder:Boolean(provider?.placeholder),opaque:Boolean(provider?.opaque),
    reason};
}

const BIBLATEX_STYLES = new Map([
  ['numeric', 'numeric'], ['numeric-comp', 'numeric'], ['numeric-verb', 'numeric'],
  ['alphabetic', 'alphabetic'], ['alphabetic-verb', 'alphabetic'],
  ['authoryear', 'authoryear'], ['authoryear-comp', 'authoryear'],
  ['authoryear-ibid', 'authoryear'], ['authoryear-icomp', 'authoryear'],
  ['authortitle', 'authortitle'], ['authortitle-comp', 'authortitle'],
  ['authortitle-ibid', 'authortitle'], ['authortitle-icomp', 'authortitle'],
  ['authortitle-tcomp', 'authortitle'], ['authortitle-terse', 'authortitle'],
  ['authortitle-ticomp', 'authortitle'],
  ['verbose', 'authoryear'], ['verbose-ibid', 'authoryear'],
  ['verbose-inote', 'authoryear'], ['verbose-note', 'authoryear'],
  ['verbose-trad1', 'authoryear'], ['verbose-trad2', 'authoryear'],
  ['verbose-trad3', 'authoryear'],
  ['reading', 'reading'], ['debug', null], ['draft', null],
]);

const CHICAGO_STYLES = new Map([
  ['authordate', {style: 'chicago-authordate', edition: 17}],
  ['notes', {style: 'chicago-notes', edition: 17}],
  ['authordate-trad', {style: 'chicago-authordate-trad', edition: 17}],
  ['authordate16', {style: 'chicago-authordate16', edition: 16}],
  ['notes16', {style: 'chicago-notes16', edition: 16}],
  ['authordate-trad16', {style: 'chicago-authordate-trad16', edition: 16}],
]);

function datamodelResource(project, ownerPath, datamodel) {
  if (!project?.files || typeof datamodel !== 'string' || !datamodel || datamodel === '...')
    return null;
  const name = `${datamodel}.dbx`;
  for (const root of [ownerPath, null]) {
    const path = referenceFilePath(root, name, 'biblatex-datamodel');
    if (!path) continue;
    const file = project.files.get(path);
    if (file && !file.missing) return path;
  }
  return null;
}

function companionProviderOf(provider, host) {
  return Boolean(host && provider?.requires?.includes(host.name) &&
    provider.requiresSatisfied && !provider.conflicts?.includes(host.name));
}

function biblatexCitation(provider, reason = null, {project = null, ownerPath = null} = {}) {
  const options = provider?.options ?? [];
  const optionValues = {};
  let style = null, styleSource = 'default', styleOption = false;
  for (const option of options) {
    const key = String(option.key ?? option.semantic ?? '').trim();
    if (!key || key === '...') continue;
    const lower = key.toLowerCase();
    const value = option.value == null ? null : String(option.value).trim();
    if (lower === 'style') {
      styleOption = true;
      styleSource = 'option';
      style = value || null;
    }
    if (value !== null) optionValues[lower] = value;
    else optionValues[lower] = true;
  }
  if (!styleOption) {
    style = 'numeric';
    styleSource = 'default';
  }
  const styleKey = style ? String(style).toLowerCase() : null;
  const styleSupported = Boolean(styleKey && BIBLATEX_STYLES.has(styleKey));
  const styleMode = styleSupported ? BIBLATEX_STYLES.get(styleKey) : null;
  const datamodel = Object.hasOwn(optionValues, 'datamodel') ? optionValues.datamodel : null;
  const datamodelFile = datamodel === null ? null : datamodelResource(project, ownerPath, datamodel);
  const datamodelSupported = Boolean(datamodelFile);
  const executable = Boolean(!reason && provider?.executable && provider?.backend &&
    !provider?.optionClashes?.length && datamodel === null);
  return {
    family: 'biblatex', supported: false, formatSupported: false,
    executable, placeholder: Boolean(provider?.placeholder), opaque: Boolean(provider?.opaque),
    backend: executable ? provider.backend : null,
    backendExplicit: Boolean(provider?.backendExplicit),
    ...(provider?.unsupportedBackend && {unsupportedBackend: provider.unsupportedBackend}),
    style, styleSource, styleSupported, styleMode, mode: styleMode,
    ...(datamodel !== null && {datamodel, datamodelSupported, datamodelFile}),
    optionValues,
    reason: reason ?? (executable
      ? (styleSupported ? 'biblatex citation labels are typeset by XeLaTeX and Biber/BibTeX.'
        : 'Unknown or missing biblatex style.')
      : datamodel !== null ? (datamodelSupported
        ? 'Custom biblatex data model resource is recognized; TeX execution is not performed in the browser.'
        : 'Custom biblatex data model is not executed.')
        : 'Package declaration is a placeholder, opaque or unsupported.'),
  };
}

function chicagoCitation(provider, reason = null, {project = null, ownerPath = null} = {}) {
  const options = provider?.options ?? [];
  const optionValues = {};
  let mode = null, modeOption = false;
  for (const option of options) {
    const key = String(option.key ?? option.semantic ?? '').trim();
    if (!key || key === '...') continue;
    const lower = key.toLowerCase();
    const value = option.value == null ? null : String(option.value).trim();
    if (value !== null) optionValues[lower] = value;
    else optionValues[lower] = true;
    if (value === null && CHICAGO_STYLES.has(lower)) {
      mode = lower;
      modeOption = true;
    }
  }
  if (!modeOption) mode = 'notes';
  const mapped = CHICAGO_STYLES.get(mode);
  let style = mapped.style, styleSource = modeOption ? 'option' : 'default';
  let styleSupported = true;
  if (Object.hasOwn(optionValues, 'style')) {
    style = String(optionValues.style);
    styleSource = 'option';
    styleSupported = style === mapped.style;
  }
  const styleMode = styleSupported ? mode : null;
  const datamodel = Object.hasOwn(optionValues, 'datamodel') ? optionValues.datamodel : null;
  const datamodelFile = datamodel === null ? null : datamodelResource(project, ownerPath, datamodel);
  const datamodelSupported = Boolean(datamodelFile);
  const executable = Boolean(!reason && provider?.executable && provider?.backend &&
    !provider?.optionClashes?.length && styleSupported && datamodel === null);
  return {
    family: 'biblatex-chicago', supported: false, formatSupported: false,
    executable, placeholder: Boolean(provider?.placeholder), opaque: Boolean(provider?.opaque),
    backend: executable ? provider.backend : null,
    backendExplicit: Boolean(provider?.backendExplicit),
    ...(provider?.unsupportedBackend && {unsupportedBackend: provider.unsupportedBackend}),
    style, styleSource, styleSupported, styleMode, mode: styleMode,
    edition: styleSupported ? mapped.edition : null,
    ...(datamodel !== null && {datamodel, datamodelSupported, datamodelFile}),
    optionValues,
    reason: reason ?? (executable
      ? (styleSupported
        ? 'biblatex-chicago citation labels are typeset by XeLaTeX and Biber; browser formatting is not performed.'
        : 'Unknown or missing biblatex-chicago style.')
      : datamodel !== null ? (datamodelSupported
        ? 'Custom biblatex-chicago data model resource is recognized; TeX execution is not performed in the browser.'
        : 'Custom biblatex-chicago data model is not executed.')
        : 'Package declaration is a placeholder, opaque or unsupported.'),
  };
}

// Read package options and the traditional BibTeX style without interpreting
// placeholders, unknown options, conflicting providers or unknown styles.
export function citationConfiguration(preamble='',{style=null,engine='xelatex',project=null,ownerPath=null}={}) {
  const view=referencePackageConfiguration(preamble,{engine});
  const families=view.families?.citation??[];
  const biblatexProvider=view.byName?.biblatex??null;
  const chicagoProvider=view.byName?.['biblatex-chicago']??null;
  if(!families.length&&!biblatexProvider&&!chicagoProvider)return null;
  const normalizedStyle=typeof style==='string'?(style.trim()||null):style;
  if(chicagoProvider){
    const otherProviders=(view.providers??[]).filter(provider=>
      provider!==chicagoProvider&&['citation','bibliography'].includes(provider.role)&&
      !companionProviderOf(provider,chicagoProvider));
    const providerReason=otherProviders.length
      ? 'biblatex-chicago is loaded together with another citation or bibliography provider.'
      : chicagoProvider.optionClashes?.length
        ? 'biblatex-chicago options clash across repeated package loads.' : null;
    return chicagoCitation(chicagoProvider, providerReason, {project, ownerPath});
  }
  if(biblatexProvider){
    const otherProviders=(view.providers??[]).filter(provider=>
      provider!==biblatexProvider&&['citation','bibliography'].includes(provider.role)&&
      !companionProviderOf(provider,biblatexProvider));
    return biblatexCitation(biblatexProvider, otherProviders.length
      ? 'biblatex is loaded together with another citation or bibliography provider.'
      : null, {project, ownerPath});
  }
  if(families.length>1)return unsupportedCitation(families[0],normalizedStyle,
    'Multiple citation packages are loaded.');
  const family=families[0];
  if(family!=='cite'&&family!=='natbib')return unsupportedCitation(family,normalizedStyle,
    'Citation package is outside the classic BibTeX citation model.');
  if((view.families?.bibliography??[]).length)return unsupportedCitation(family,normalizedStyle,
    'Another bibliography package owns the citation pipeline.');
  const provider=view.byName?.[family];
  if(!provider)return unsupportedCitation(family,normalizedStyle,'Missing package declaration.');
  if(provider.placeholder||provider.opaque||!provider.executable)
    return unsupportedCitation(family,normalizedStyle,'Package declaration is a placeholder or opaque.',provider);
  if(provider.optionClashes?.length)return unsupportedCitation(family,normalizedStyle,
    'Conflicting repeated package options.',provider);
  if(normalizedStyle && !BIBTEX_STYLES[normalizedStyle])
    return unsupportedCitation(family,normalizedStyle,'Unknown bibliography style.',provider);
  const options=provider.options??[];
  for(const option of options){
    const key=String(option.semantic??option.key??'').toLowerCase();
    if(option.value!=null||key==='...'||key==='')
      return unsupportedCitation(family,normalizedStyle,'Unsupported package option value.',provider);
  }
  if(family==='cite'){
    let sort=true,compress=true,adjust=true,separator=', ';
    for(const option of options){
      const key=String(option.semantic??option.key??'').toLowerCase();
      if(!CITE_OPTIONS.has(key))
        return unsupportedCitation(family,normalizedStyle,'Unsupported cite option: '+key,provider);
      if(key==='nosort')sort=false;
      else if(key==='sort')sort=true;
      else if(key==='nocompress')compress=false;
      else if(key==='compress')compress=true;
      else if(key==='noadjust')adjust=false;
      else if(key==='adjust')adjust=true;
      else if(key==='nospace')separator=',';
      else if(key==='space')separator=', ';
    }
    return {supported:true,executable:true,placeholder:false,opaque:false,
      family:'cite',mode:'numeric',sort,compress,adjust,open:'[',close:']',
      separator,noteSeparator:', ',aysep:'',yrsep:', ',style:normalizedStyle};
  }
  let numbers=false,open='(',close=')',separator='; ',aysep=', ',yrsep=', ';
  let sort=false,compress=false,bibstyleActive=true;
  for(const option of options){
    const key=String(option.semantic??option.key??'').toLowerCase();
    if(!NATBIB_OPTIONS.has(key))
      return unsupportedCitation(family,normalizedStyle,'Unsupported natbib option: '+key,provider);
    if(key==='numbers'){numbers=true;open='[';close=']';separator=', ';bibstyleActive=false;}
    else if(key==='authoryear'){numbers=false;open='(';close=')';separator='; ';bibstyleActive=true;}
    else if(key==='round'){open='(';close=')';bibstyleActive=false;}
    else if(key==='square'){open='[';close=']';bibstyleActive=false;}
    else if(key==='curly'){open='{';close='}';bibstyleActive=false;}
    else if(key==='comma'){separator=', ';bibstyleActive=false;}
    else if(key==='semicolon'||key==='colon'){separator='; ';bibstyleActive=false;}
    else if(key==='nobibstyle')bibstyleActive=false;
    else if(key==='bibstyle')bibstyleActive=true;
    else if(key==='sort')sort=true;
    else if(key==='compress')compress=true;
    else if(key==='sort&compress'){sort=true;compress=true;}
  }
  if(normalizedStyle&&bibstyleActive){
    const resolved=BIBTEX_STYLES[normalizedStyle];
    numbers=resolved.mode==='numeric';
    open=resolved.open;close=resolved.close;separator=resolved.separator;
    aysep=resolved.aysep;yrsep=resolved.yrsep;
  }
  return {supported:true,executable:true,placeholder:false,opaque:false,
    family:'natbib',mode:numbers?'numeric':'authoryear',sort,compress,adjust:null,
    open,close,separator,noteSeparator:', ',aysep,yrsep,
    aysepDisplay:aysep,yrsepDisplay:yrsep,style:normalizedStyle};
}

function normalizedNote(value){
  return String(value??'').replace(/~/g,' ').trim();
}

function citationNotes(options){
  const notes=(options??[]).map(normalizedNote).filter(Boolean);
  if(!notes.length)return {pre:'',post:''};
  if(notes.length===1)return {pre:'',post:notes[0]};
  return {pre:notes[0],post:notes.at(-1)};
}

function authorNames(entry){
  const raw=entry?.author??'';
  if(typeof raw!=='string'||!raw.trim())return [];
  const names=[];
  let depth=0,start=0;
  for(let index=0;index<raw.length;index++){
    const char=raw[index];
    if(char==='{')depth++;
    else if(char==='}')depth=Math.max(0,depth-1);
    else if(depth===0&&/\s/.test(char)){
      const match=/^\s+and\s+/i.exec(raw.slice(index));
      if(match){names.push(raw.slice(start,index));start=index+match[0].length;index=start-1;}
    }
  }
  names.push(raw.slice(start));
  return names.map(name=>{
    let value=String(name).trim().replace(/^\{+|\}+$/g,'').trim();
    if(/^\{[^{}]+\}$/.test(value))return value.slice(1,-1).trim();
    if(value.includes(','))return value.slice(0,value.indexOf(',')).trim().replace(/^\{+|\}+$/g,'');
    const tokens=value.split(/\s+/);
    return tokens.at(-1)?.replace(/^\{+|\}+$/g,'')??'';
  }).filter(Boolean);
}

function formattedAuthors(names,full) {
  if(!names.length)return null;
  if(names.length===1)return names[0];
  if(names.length===2)return `${names[0]} and ${names[1]}`;
  if(full)return `${names.slice(0,-1).join(', ')}, and ${names.at(-1)}`;
  return `${names[0]} et al.`;
}

function entryYear(entry){
  const value=entry?.year??'';
  const match=String(value).match(/\d{4}/);
  return match?match[0]:null;
}

function numericLabels(targets,{bibliographyLabels,numbers}) {
  let missingData=false;
  const labels=targets.map(target=>{
    if(target.status!=='resolved')return '?';
    if(bibliographyLabels)return target.label!=null?String(target.label):'?';
    if(!(numbers instanceof Map)){missingData=true;return '?';}
    if(!numbers.has(target.key))numbers.set(target.key,numbers.size+1);
    return String(numbers.get(target.key));
  });
  return {labels,missingData};
}

function formatNumericLabels(labels,{sort,compress,separator}) {
  const items=labels.map((text,index)=>({
    text,index,value:/^\d+$/.test(text)?Number(text):null,
  }));
  if(sort)items.sort((left,right)=>{
    if(left.value!=null&&right.value!=null)return left.value-right.value;
    if(left.value!=null)return -1;
    if(right.value!=null)return 1;
    return left.index-right.index;
  });
  if(!compress)return items.map(item=>item.text).join(separator);
  const output=[];
  for(let index=0;index<items.length;){
    const first=items[index];
    if(first.value==null){output.push(first.text);index++;continue;}
    let end=index;
    while(end+1<items.length&&items[end+1].value!=null&&
      items[end+1].value===items[end].value+1)end++;
    if(end-index+1>=3)output.push(`${first.value}\u2013${items[end].value}`);
    else for(let item=index;item<=end;item++)output.push(items[item].text);
    index=end+1;
  }
  return output.join(separator);
}

function groupText(open,close,body,pre,post,noteSeparator){
  const prefix=pre?pre+' ':'';
  const suffix=post?noteSeparator+post:'';
  return open+prefix+body+suffix+close;
}

function authorYearEntry(target,config){
  if(target.status!=='resolved')return {text:'?'};
  const author=formattedAuthors(authorNames(target.entry),false);
  const year=entryYear(target.entry);
  if(!author||!year)return null;
  return {author,year,text:author+config.aysep+year};
}

function formatNatbibCitation(attrs,config,targets,{bibliographyLabels,numbers}) {
  const command=attrs.command||'cite';
  const full=Boolean(attrs.starred);
  const {pre,post}=citationNotes(attrs.options);
  const numericMode=config.mode==='numeric';
  const needsMetadata=['citet','Citet','citealt','Citealt','citeauthor','Citeauthor',
    'citeyear','citeyearpar'].includes(command)||
    (!numericMode&&['citep','Citep','cite','citealp','Citealp'].includes(command));
  if(needsMetadata&&config.style&&!NATBIB_AUTHOR_STYLES.has(config.style))return null;
  const labelled=()=>numericLabels(targets,{bibliographyLabels,numbers});
  const joinedNumeric=(bracketed)=>{
    const {labels,missingData}=labelled();
    if(missingData)return null;
    const body=formatNumericLabels(labels,config);
    if(!bracketed)return groupText('', '', body, pre, post, config.noteSeparator);
    return groupText(config.open,config.close,body,pre,post,config.noteSeparator);
  };
  if(command==='citenum'){
    const {labels,missingData}=labelled();
    if(missingData)return null;
    return labels.join(config.separator);
  }
  if(numericMode){
    if(command==='citep'||command==='Citep'||command==='cite')
      return joinedNumeric(true);
    if(command==='citealp'||command==='Citealp')
      return joinedNumeric(false);
    if(command==='citet'||command==='Citet'||command==='citealt'||command==='Citealt'){
      const {labels,missingData}=labelled();
      if(missingData)return null;
      const paired=targets.map((target,index)=>{
        if(target.status!=='resolved')return '?';
        const author=formattedAuthors(authorNames(target.entry),full);
        if(!author)return '(author?)';
        if(command==='citet'||command==='Citet'){
          const inner=labels[index]+(post?config.noteSeparator+post:'');
          return author+' '+config.open+(pre?pre+' ':'')+inner+config.close;
        }
        return author+' '+labels[index]+(post?config.noteSeparator+post:'');
      });
      return paired.join(config.separator);
    }
    if(command==='citeauthor'||command==='Citeauthor'){
      const values=targets.map(target=>{
        if(target.status!=='resolved')return '?';
        const author=formattedAuthors(authorNames(target.entry),full);
        return author??null;
      });
      if(values.some(value=>value===null))return null;
      return values.join(config.separator);
    }
    if(command==='citeyear'||command==='citeyearpar'){
      const values=targets.map(target=>target.status==='resolved'?entryYear(target.entry):'?');
      if(values.some(value=>value===null))return null;
      const body=values.join(config.separator);
      return command==='citeyearpar'?groupText(config.open,config.close,body,'','',config.noteSeparator):body;
    }
    return null;
  }
  // Author-year mode.
  if(command==='citep'||command==='Citep'){
    const entries=targets.map(target=>authorYearEntry(target,config));
    if(entries.some(entry=>entry===null))return null;
    return groupText(config.open,config.close,entries.map(entry=>entry.text).join(config.separator),
      pre,post,config.noteSeparator);
  }
  if(command==='cite'&&attrs.options?.length){
    const entries=targets.map(target=>authorYearEntry(target,config));
    if(entries.some(entry=>entry===null))return null;
    return groupText(config.open,config.close,entries.map(entry=>entry.text).join(config.separator),
      pre,post,config.noteSeparator);
  }
  if(command==='citet'||command==='Citet'||command==='cite'){
    const entries=targets.map(target=>{
      if(target.status!=='resolved')return '?';
      const author=formattedAuthors(authorNames(target.entry),full);
      const year=entryYear(target.entry);
      if(!author||!year)return null;
      const inner=(pre?pre+' ':'')+year+(post?config.noteSeparator+post:'');
      return author+' '+config.open+inner+config.close;
    });
    if(entries.some(entry=>entry===null))return null;
    return entries.join(config.separator);
  }
  if(command==='citealt'||command==='Citealt'){
    const entries=targets.map(target=>{
      if(target.status!=='resolved')return '?';
      const author=formattedAuthors(authorNames(target.entry),full);
      const year=entryYear(target.entry);
      if(!author||!year)return null;
      return author+' '+(pre?pre+' ':'')+year+(post?config.noteSeparator+post:'');
    });
    if(entries.some(entry=>entry===null))return null;
    return entries.join(config.separator);
  }
  if(command==='citealp'||command==='Citealp'){
    const entries=targets.map(target=>authorYearEntry(target,config));
    if(entries.some(entry=>entry===null))return null;
    return groupText('', '', entries.map(entry=>entry.text).join(config.separator),
      pre,post,config.noteSeparator);
  }
  if(command==='citeauthor'||command==='Citeauthor'){
    const entries=targets.map(target=>{
      if(target.status!=='resolved')return '?';
      const author=formattedAuthors(authorNames(target.entry),full);
      return author??null;
    });
    if(entries.some(entry=>entry===null))return null;
    return entries.join(config.separator);
  }
  if(command==='citeyear'||command==='citeyearpar'){
    const entries=targets.map(target=>target.status==='resolved'?entryYear(target.entry):'?');
    if(entries.some(entry=>entry===null))return null;
    const body=entries.join(config.separator);
    return command==='citeyearpar'?groupText(config.open,config.close,body,'','',config.noteSeparator):body;
  }
  return null;
}

// Citation preview model. It only formats when the package options, style and
// entry metadata are all known; otherwise callers keep the existing raw-key
// fallback and the source remains authoritative.
export function formatCitation(attrs,{preamble='',style=null,library=null,doc=null,numbers=null}={}) {
  const configuration=citationConfiguration(preamble,{style});
  if(!configuration?.supported)return null;
  const rawKeys=attrs.key??'';
  if(!rawKeys.trim())return null;
  const bibliography=doc?bibliographyEntries(doc):[];
  const targets=citationTargets(rawKeys,library,bibliography.length?doc:null);
  const bibliographyLabels=bibliography.length>0;
  const unresolved=targets.filter(target=>target.status!=='resolved');
  const command=attrs.command||'cite';
  let text=null;
  if(configuration.family==='cite'){
    if(command!=='cite')return null;
    const {labels,missingData}=numericLabels(targets,{bibliographyLabels,numbers});
    if(missingData)return null;
    const body=formatNumericLabels(labels,configuration);
    const note=normalizedNote(attrs.options?.at(-1));
    text=groupText(configuration.open,configuration.close,body,'',
      note,configuration.noteSeparator);
  }else{
    text=formatNatbibCitation(attrs,configuration,targets,{bibliographyLabels,numbers});
  }
  if(text==null)return null;
  return {
    family:configuration.family,mode:configuration.mode,text,
    numbered:configuration.mode==='numeric',
    adjust:configuration.adjust,
    configuration,targets,unresolved,
  };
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
    chapter:{indent:0,numwidth:1.5,special:true},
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
  const pageReset=page?.dataset.pageReset;
  return displayPageNumber(index,{frontmatter,frontStart:Number(page?.dataset.frontStart||0),mainStart,pageOffset,pageReset});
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
    if(copy.kind==='line'&&!copy.algorithmLine){
      const target=lineLabelTarget(copy.key);
      if(target){copy.number=target.number??null;copy.lineNumber=target.number??null;}
    }
    return copy;
  });
  for(const entry of bibliographyEntries(doc)){
    const item={key:entry.key,number:entry.label,title:'',kind:'bibitem',type:'bibitem',
      anchor:null,position:entry.position,page:null,ambiguous:entry.ambiguous,
      label:entry.label,bibliography:true,ordinal:entry.ordinal,widestLabel:entry.widestLabel};
    if(entry.amsrefs){
      item.amsrefs=true;
      item.entryType=entry.entryType??null;
      item.backrefs=(entry.backrefs??[]).map(position=>({
        position,page:pageAt&&position!=null?pageAt({position})?.text??null:null,
      }));
    }
    labels.push(item);
  }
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

const CLEVEREF_COMMANDS=/^(?:[Cc]ref|zcref|[Cc]refrange|zcrefrange|[Cc]pageref|zcpageref|labelcref|labelcpageref|name[Cc]ref)$/;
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
        // amsmath sets equation tags upright, including in italic theorems.
        dom.style.fontStyle=command==='eqref'?'normal':'';
        if(['href','url','hyperref','hyperlink','hypertarget'].includes(command)){
          const display=node.attrs.display??node.attrs.key??'';
          const destination=node.attrs.target??'';
          dom.dataset.referenceState='resolved';
          dom.dataset.referenceLink='full';
          dom.dataset.referenceHref=command==='href'||command==='url'?node.attrs.key??'':'';
          dom.dataset.referenceDestination=destination;
          dom.dataset.referenceAnchor=(command==='hyperlink'||command==='hypertarget')?destination:'';
          dom.textContent=display;
          if(command==='url'){
            const {urlBreaks}=paperDeclarations(editor.state.doc.attrs.layoutPreamble??'');
            dom.style.whiteSpace=urlBreaks?'normal':'';
            if(urlBreaks){
              const runs=[];
              let run='';
              for(const char of display){
                run+=char;
                if(!urlBreaks.includes(char))continue;
                const span=document.createElement('span');
                span.style.whiteSpace='nowrap';
                span.textContent=run;
                runs.push(span,document.createElement('wbr'));
                run='';
              }
              const tail=document.createElement('span');
              tail.style.whiteSpace='nowrap';
              tail.textContent=run;
              dom.replaceChildren(...runs,tail);
            }
          }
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
          const preamble=editor.state.doc.attrs.layoutPreamble||'';
          const fancy=(command==='fref'||command==='Fref')&&node.attrs.options?.[0]==='plain';
          const language=vario?cleverefConfig(preamble).language:null;
          dom.dataset.referenceAnchor=first?.anchor??'';
          dom.dataset.referenceState=missing?'missing':page?(first?.page?'resolved':'page-unavailable'):'resolved';
          if(command==='upref')dom.dataset.referenceUpright='true';else delete dom.dataset.referenceUpright;
          dom.textContent=command==='zcheck'?(missing?'':number??''):
            missing?'??':fancy?plainFancyref(command,node.attrs.key,number??'??',
              packageOptions(preamble,'fancyref').map(o=>o.semantic))??serializeReference(node.attrs):vario?variorefText(name,number,first?.pageInfo,current?.value??null,language):
            page?(first?.page??'?'):title?(first?.title||number||'??'):
            name?[name,number].filter(Boolean).join(' '):number??'??';
          dom.classList.toggle('missing',missing||(page&&!first?.page));
          dom.dataset.tooltip=serializeReference(node.attrs);
          return;
        }
        target=collect().find(item=>item.key===node.attrs.key)??null;
        const number = target?.number ?? null;
        const page=command==='pageref';
        // Ordinary references use the counter alone. Reading the target's
        // rectangle between ref updates forces a layout for every label.
        const pageText=page && target && !target.external
          ? pageInfoAt(editor,target.position)?.text??null : target?.page??null;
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
        const note=footnoteDisplayText(node.attrs.text);
        dom.dataset.tooltipZh = '\u811a\u6ce8: ' + note;
        dom.dataset.tooltipEn = 'Footnote: ' + note;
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
  addOptions:()=>({library:null,preview:null}),
  addAttributes: commandAttributes,
  parseHTML: () => [{ tag: 'span[data-cite]', getAttrs: dom => htmlAttrs(dom,{key:dom.dataset.cite}) }],
  renderHTML: ({ node }) => ['span', { 'data-cite': node.attrs.key,'data-reference-attrs':JSON.stringify(node.attrs) }, '[' + node.attrs.key + ']'],
  addNodeView() {
    const library=this.options.library,preview=this.options.preview;
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('span');
      dom.className = 'cite-node';
      dom.contentEditable = 'false';
      let lastNumbers=null;
      const render = (numbers=lastNumbers) => {
        lastNumbers=numbers;
        dom.dataset.citeView = node.attrs.key;
        const doc=editor.state.doc;
        const bibliography=bibliographyEntries(doc);
        const resolvedLibrary=typeof library==='function'?library():library;
        const previewContext=typeof preview==='function'?preview():null;
        const style=previewContext?.style??null;
        const preamble=doc.attrs?.layoutPreamble??'';
        const configuration=citationConfiguration(preamble,{style});
        const formatted=configuration?.supported?formatCitation(node.attrs,{
          preamble,style,library:resolvedLibrary,doc,numbers,
        }):null;
        const targets=formatted?.targets??citationTargets(node.attrs.key,resolvedLibrary,
          bibliography.length?doc:null);
        const unresolved=targets.filter(target=>target.status!=='resolved');
        let display,numbered;
        if(formatted){
          display=formatted.text;
          numbered=Boolean(formatted.numbered);
          dom.dataset.citationModel=formatted.family;
          dom.dataset.citationMode=formatted.mode;
          if(formatted.family==='cite')dom.dataset.citeAdjust=String(Boolean(formatted.adjust));
          else delete dom.dataset.citeAdjust;
        }else{
          delete dom.dataset.citationModel;
          delete dom.dataset.citationMode;
          delete dom.dataset.citeAdjust;
          const bibliographyLabels=bibliography.length>0;
          const blocked=Boolean(configuration&&!configuration.supported);
          numbered=!blocked&&!bibliographyLabels&&numbers&&(!node.attrs.command||node.attrs.command==='cite');
          const labels=bibliographyLabels?targets.map(target=>
            target.status==='resolved'&&target.label!=null?target.label:'?').join(', ')
            :numbered?targets.map(({key,status})=>{
            if(status!=='resolved')return '?';
            if(!numbers.has(key))numbers.set(key,numbers.size+1);
            return numbers.get(key);
          }).join(', '):node.attrs.key;
          display='['+labels+']';
        }
        if(dom.textContent!==display)dom.textContent=display;
        dom.toggleAttribute('data-numbered-cite',Boolean(numbered));
        dom.dataset.referenceState=unresolved.some(t=>t.status==='ambiguous')?'ambiguous':unresolved.length?'missing':'resolved';
        dom.dataset.missingKeys=JSON.stringify(unresolved.map(t=>t.key));
        dom.classList.toggle('missing',unresolved.length>0);
        dom.dataset.tooltip=serializeReference(node.attrs,'cite')+targets.filter(t=>t.entry).map(t=>{
          const metadata=[t.entry.author,t.entry.title,t.entry.year].filter(Boolean).join(' — ');
          return metadata?'\n'+metadata:'';
        }).join('');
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

export const Index = Node.create({
  name: 'index',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: commandAttributes,
  parseHTML: () => [{ tag: 'span[data-index-node]', getAttrs: dom => htmlAttrs(dom,{key:dom.dataset.indexNode}) }],
  renderHTML: ({ node }) => ['span', { 'data-index-node': node.attrs.key,'data-reference-attrs':JSON.stringify(node.attrs) }, '\\index{' + node.attrs.key + '}'],
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('span');
      dom.className = 'index-node';
      dom.contentEditable = 'false';
      const render = () => {
        dom.dataset.indexView = node.attrs.key;
        const target=indexTarget(editor.state.doc.attrs.layoutPreamble||'',node.attrs.options?.[0]??'default');
        const source=serializeReference(node.attrs,'index');
        const marker=Boolean(target&&indexTerm(node.attrs.key));
        dom.classList.toggle('index-write',marker);
        dom.textContent=marker?'':source;
        dom.setAttribute('aria-label',source);
        dom.dataset.tooltip=source;
      };
      render();
      dom.refreshIndex = render;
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

export const Acronym = Node.create({
  name: 'acronym',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({...commandAttributes(),provider:{default:null},plural:{default:false},zeroWidth:{default:false}}),
  parseHTML: () => [{ tag: 'span[data-acronym-node]', getAttrs: dom => htmlAttrs(dom,{key:dom.dataset.acronymNode}) }],
  renderHTML: ({ node }) => ['span', { 'data-acronym-node': node.attrs.key,'data-reference-attrs':JSON.stringify(node.attrs) }, node.attrs.display ?? ''],
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('span');
      dom.className = 'acronym-node';
      dom.contentEditable = 'false';
      const render = () => {
        dom.dataset.acronymView = node.attrs.key;
        dom.dataset.acronymProvider = node.attrs.provider ?? '';
        dom.textContent = node.attrs.display ?? '';
        if (node.attrs.sourceCommand) dom.dataset.acronymSource = node.attrs.sourceCommand;
        else delete dom.dataset.acronymSource;
        dom.dataset.tooltip = node.attrs.sourceCommand ?? '';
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

export const AcronymList = Node.create({
  name: 'acronymList',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: () => ({source:{default:''},provider:{default:null},widest:{default:null},
    rows:{default:'[]'},heading:{default:null}}),
  parseHTML: () => [{ tag: 'div[data-acronym-list-node]', getAttrs: dom => ({
    source: dom.dataset.acronymListSource ?? '',
    provider: dom.dataset.acronymListProvider ?? null,
    widest: dom.dataset.acronymListWidest ?? null,
    rows: dom.dataset.acronymListRows ?? '[]',
    heading: dom.dataset.acronymListHeading ?? null,
  }) }],
  renderHTML: ({ node }) => ['div', {
    'data-acronym-list-node': node.attrs.provider ?? '',
    'data-acronym-list-source': node.attrs.source ?? '',
    'data-acronym-list-provider': node.attrs.provider ?? '',
    'data-acronym-list-widest': node.attrs.widest ?? '',
    'data-acronym-list-rows': node.attrs.rows ?? '[]',
    'data-acronym-list-heading': node.attrs.heading ?? '',
  }],
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'acronym-list-node';
      dom.contentEditable = 'false';
      const render = () => {
        let rows = [];
        try { rows = JSON.parse(node.attrs.rows ?? '[]'); } catch { rows = []; }
        dom.dataset.acronymListView = node.attrs.provider ?? '';
        dom.dataset.acronymListProvider = node.attrs.provider ?? '';
        dom.dataset.acronymListRows = JSON.stringify(rows);
        dom.dataset.acronymListWidest = node.attrs.widest ?? '';
        dom.dataset.acronymListSource = node.attrs.source ?? '';
        dom.dataset.tooltip = node.attrs.source ?? '';
        dom.replaceChildren();
        if (node.attrs.heading) {
          const heading = document.createElement('div');
          heading.className = 'acronym-list-heading';
          heading.textContent = 'Acronyms';
          dom.append(heading);
        }
        const list = document.createElement('dl');
        for (const row of rows) {
          const term = document.createElement('dt');
          term.textContent = row.alt ? `${row.short}/${row.alt}` : row.short;
          const description = document.createElement('dd');
          description.textContent = row.foreign
            ? `${row.long} (${row.foreign})` : row.long;
          list.append(term, description);
        }
        dom.append(list);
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

export const Glossary = Node.create({
  name: 'glossary',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({...commandAttributes(),provider:{default:null},plural:{default:false},zeroWidth:{default:false}}),
  parseHTML: () => [{ tag: 'span[data-glossary-node]', getAttrs: dom => htmlAttrs(dom,{key:dom.dataset.glossaryNode}) }],
  renderHTML: ({ node }) => ['span', { 'data-glossary-node': node.attrs.key,'data-reference-attrs':JSON.stringify(node.attrs) }, node.attrs.display ?? ''],
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('span');
      dom.className = 'glossary-node';
      dom.contentEditable = 'false';
      const render = () => {
        dom.dataset.glossaryView = node.attrs.key;
        dom.dataset.glossaryProvider = node.attrs.provider ?? '';
        dom.textContent = node.attrs.display ?? '';
        if (node.attrs.sourceCommand) dom.dataset.glossarySource = node.attrs.sourceCommand;
        else delete dom.dataset.glossarySource;
        dom.dataset.tooltip = node.attrs.sourceCommand ?? '';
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

export const GlossaryList = Node.create({
  name: 'glossaryList',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: () => ({source:{default:''},provider:{default:null},version:{default:null},
    rows:{default:'[]'},heading:{default:null},title:{default:'Glossary'},
    numberList:{default:true},postPunctuation:{default:'.'},indexing:{default:'makeindex'},
    toc:{default:false},environment:{default:'theglossary'},externalToolExecuted:{default:false}}),
  parseHTML: () => [{ tag: 'div[data-glossary-list-node]', getAttrs: dom => ({
    source: dom.dataset.glossaryListSource ?? '',
    provider: dom.dataset.glossaryListProvider ?? null,
    version: dom.dataset.glossaryListVersion ?? null,
    rows: dom.dataset.glossaryListRows ?? '[]',
    heading: dom.dataset.glossaryListHeading ?? null,
    title: dom.dataset.glossaryListTitle ?? 'Glossary',
    numberList: dom.dataset.glossaryListNumberList === 'true',
    postPunctuation: dom.dataset.glossaryListPostPunctuation ?? '.',
    indexing: dom.dataset.glossaryListIndexing ?? 'makeindex',
    toc: dom.dataset.glossaryListToc === 'true',
    environment: dom.dataset.glossaryListEnvironment ?? 'theglossary',
    externalToolExecuted: false,
  }) }],
  renderHTML: ({ node }) => ['div', {
    'data-glossary-list-node': node.attrs.provider ?? '',
    'data-glossary-list-source': node.attrs.source ?? '',
    'data-glossary-list-provider': node.attrs.provider ?? '',
    'data-glossary-list-version': node.attrs.version ?? '',
    'data-glossary-list-rows': node.attrs.rows ?? '[]',
    'data-glossary-list-heading': node.attrs.heading ?? '',
    'data-glossary-list-title': node.attrs.title ?? 'Glossary',
    'data-glossary-list-number-list': String(node.attrs.numberList),
    'data-glossary-list-post-punctuation': node.attrs.postPunctuation ?? '.',
    'data-glossary-list-indexing': node.attrs.indexing ?? 'makeindex',
    'data-glossary-list-toc': String(node.attrs.toc),
    'data-glossary-list-environment': node.attrs.environment ?? 'theglossary',
  }],
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'glossary-list-node';
      dom.contentEditable = 'false';
      const render = () => {
        let rows = [];
        try { rows = JSON.parse(node.attrs.rows ?? '[]'); } catch { rows = []; }
        dom.dataset.glossaryListView = node.attrs.provider ?? '';
        dom.dataset.glossaryListProvider = node.attrs.provider ?? '';
        dom.dataset.glossaryListVersion = node.attrs.version ?? '';
        dom.dataset.glossaryListRows = JSON.stringify(rows);
        dom.dataset.glossaryListSource = node.attrs.source ?? '';
        dom.dataset.glossaryListHeading = node.attrs.heading ?? '';
        dom.dataset.glossaryListTitle = node.attrs.title ?? 'Glossary';
        dom.dataset.glossaryListNumberList = String(Boolean(node.attrs.numberList));
        dom.dataset.glossaryListPostPunctuation = node.attrs.postPunctuation ?? '.';
        dom.dataset.glossaryListIndexing = node.attrs.indexing ?? 'makeindex';
        dom.dataset.glossaryListToc = String(Boolean(node.attrs.toc));
        dom.dataset.glossaryListEnvironment = node.attrs.environment ?? 'theglossary';
        dom.dataset.tooltip = node.attrs.source ?? '';
        dom.replaceChildren();
        if (node.attrs.heading) {
          const heading = document.createElement('div');
          heading.className = 'glossary-list-heading';
          heading.textContent = node.attrs.title ?? 'Glossary';
          dom.append(heading);
        }
        const list = document.createElement('dl');
        for (const row of rows) {
          const term = document.createElement('dt');
          term.textContent = row.name ?? row.id ?? '';
          const description = document.createElement('dd');
          description.textContent = `${row.description ?? ''}${node.attrs.postPunctuation ?? ''}`;
          list.append(term, description);
        }
        dom.append(list);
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
  loa: { name: 'listOfAlgorithms', command: 'listofalgorithms', titleKey: 'listalgorithmname', titleZh: '算法目录', titleEn: 'List of Algorithms' },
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
        const pageReset = page.dataset.pageReset;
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
            ? displayPageNumber(pageIndex, { frontmatter, frontStart:Number(page.dataset.frontStart||0), mainStart, pageOffset, pageReset }).text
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
        if (isUnicodeLatex(editor.view.dom.dataset.paragraphProfile)) for (const item of model.entries) {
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
        const modeled = Boolean(
          Object.keys(modelStyle.levels ?? {}).length || modelStyle.packages?.tocloft ||
          modelStyle.packages?.titletoc || modelStyle.tocbasic?.present);
        const styleSignature = JSON.stringify({
          w: modelStyle.pageWidthCss ?? modelStyle.pageWidth,
          r: modelStyle.rightMarginCss ?? modelStyle.rightMargin,
          d: modelStyle.dot, s: modelStyle.dotsep, levels: levelSignature, m: modeled,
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
        title.textContent = listText(chinese.names[config.titleKey] || config.titleEn);
        if (chinese.enabled) title.dataset.headingCjkFace = chinese.headingFace;
        dom.dataset.tocChapters = String(chapters);
        dom.dataset.tocModeled = String(modeled);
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
export const ListOfAlgorithms = createList('loa');

export function refreshReferences(root, editor, afterEdit=false) {
  if(editor){
    const numbering=documentNumbers(editor.state.doc);
    for(const [position,item] of numbering.objects){
      const dom=editor.view.nodeDOM(position);
      if(item.kind==='equation'){dom?.refreshNumbers?.();continue;}
      // namedEnvironments owns the theorem decorations. Rewriting their
      // attributes here makes ProseMirror rebuild the whole theorem.
      if(item.kind==='theorem')continue;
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
  root.querySelectorAll('[data-index-view]').forEach(element => element.refreshIndex?.());
  root.querySelectorAll('[data-toc-view]').forEach(element => element.refreshToc?.(afterEdit));
}

export function installDocumentOutline(editor) {
  return createOutlinePanel(editor,{readOutline:outline,navigate:navigateTo});
}
