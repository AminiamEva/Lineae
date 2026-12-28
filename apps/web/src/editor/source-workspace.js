import {createPreviewControls,labelSourceZoom} from './source-presentation.js';
import { Compartment, EditorState, Facet, RangeSet, StateEffect, StateField, Transaction } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, gutter, hoverTooltip, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentMore, indentLess, selectAll } from '@codemirror/commands';
import { acceptCompletion, startCompletion, nextSnippetField, prevSnippetField } from '@codemirror/autocomplete';
import { StreamLanguage, HighlightStyle, syntaxHighlighting, bracketMatching, indentOnInput } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { search, searchKeymap, openSearchPanel, closeSearchPanel } from '@codemirror/search';
import { tags } from '@lezer/highlight';
import { icon } from './icons.js';
import { t } from '../ui/i18n.mjs';
import { latexAssist, insertLatexSnippet } from './latex-assist.js';
import { undo, redo, undoDepth, redoDepth, isolateHistory } from '@codemirror/commands';
import { preserveSourceEndings, sourceEolExtensions, sourceWithEndings } from './source-eol-state.js';
import { clampFont, FONT_DEFAULT, FONT_MIN, FONT_MAX, installFontWheel } from './editor-font.mjs';
import {collectSourceDiagnostics} from './source-diagnostics.mjs';
import {compileDiagnostics} from './compile-diagnostics.mjs';
import {placeWindowClose} from '../ui/window-controls.mjs';

class ProblemMarker extends GutterMarker {
  constructor(severity, detail) {
    super();
    this.severity = severity;
    this.detail = detail;
  }
  eq(other) { return this.severity === other.severity && this.detail === other.detail; }
  toDOM() {
    const marker = element('span', 'tex-problem-dot');
    marker.dataset.severity = this.severity;
    marker.title = this.detail;
    marker.setAttribute('role', 'img');
    marker.setAttribute('aria-label', this.detail);
    return marker;
  }
}

const showSuggestions = Facet.define({combine:values=>values[0]??true});
const missingStyle = Facet.define({combine:values=>values[0]??false});
const setCompilerMarkers = StateEffect.define();
const severityOrder = ['error','build','warning','badbox','info','suggestion'];
const severityNames = () => ({error:t('错误','Error'),build:t('构建故障','Build failure'),warning:t('警告','Warning'),badbox:t('排版问题','Bad box'),info:t('信息','Info'),suggestion:t('建议','Suggestion')});
function compileRange(doc,entry) {
  if(!Number.isInteger(entry.line) || entry.line<1 || entry.line>doc.lines)return null;
  const {from,to,text}=doc.line(entry.line);
  if(entry.command){
    const matches=[...text.matchAll(/\\[A-Za-z@]+/g)].filter(match=>match[0]===entry.command);
    if(matches.length===1){
      const start=from+matches[0].index;
      return {from:start,to:start+entry.command.length};
    }
  }
  return {from,to};
}
const projectDiagnostics = Facet.define({combine:values=>values[0]??null});
const engineFacet = Facet.define({combine:values=>values[0]??null});
const recheckProblems = StateEffect.define();
function mapDiagnostic(entry, tr) {
  if (!Number.isInteger(entry.from)) return entry;
  return {...entry, from: tr.changes.mapPos(entry.from, 1), to: tr.changes.mapPos(entry.to ?? entry.from, -1)};
}
function documentProblems(state,compiled=[],local) {
  const {doc}=state;
  const entries = local ?? collectSourceDiagnostics(doc.toString(),{
    suggestions:state.facet(showSuggestions),
    missingLyryxStyle:state.facet(missingStyle),
    project:state.facet(projectDiagnostics),
    engine:state.facet(engineFacet),
  });
  const marked=entries.slice();
  for(const entry of compiled){
    const range=Number.isInteger(entry.from)&&Number.isInteger(entry.to)&&entry.to>=entry.from
      ? {from:Math.min(entry.from,doc.length),to:Math.min(Math.max(entry.to,entry.from),doc.length)}
      : compileRange(doc,entry);
    if(range)marked.push({...entry,...range});
  }
  const lines = new Map();
  for (const entry of marked) {
    const from = doc.lineAt(entry.from).from;
    const line = lines.get(from) ?? [];
    line.push(entry);
    lines.set(from, line);
  }
  const markers = RangeSet.of([...lines].map(([from, line]) => new ProblemMarker(
    severityOrder.find(severity=>line.some(entry=>entry.severity===severity)),
    line.map(entry => t(entry.detailZh??entry.detail,entry.detail)).join('\n'),
  ).range(from)), true);
  return {entries, markers, marked, compiled};
}

const problemsState = StateField.define({
  create: documentProblems,
  update(previous,tr) {
    if(tr.docChanged){
      const compiled=previous.compiled.map(entry=>mapDiagnostic(entry, tr));
      if (tr.isUserEvent('input.type.compose') || tr.isUserEvent('input.type.compose.start'))
        return documentProblems(tr.state, compiled, previous.entries.map(entry=>mapDiagnostic(entry, tr)));
      return documentProblems(tr.state,compiled);
    }
    const effect=tr.effects.find(item=>item.is(setCompilerMarkers));
    const recheck=tr.effects.some(item=>item.is(recheckProblems)) ||
      tr.startState.facet(showSuggestions)!==tr.state.facet(showSuggestions) ||
      tr.startState.facet(missingStyle)!==tr.state.facet(missingStyle) ||
      tr.startState.facet(projectDiagnostics)!==tr.state.facet(projectDiagnostics) ||
      tr.startState.facet(engineFacet)!==tr.state.facet(engineFacet);
    return effect || recheck ? documentProblems(tr.state,effect?.value??previous.compiled,recheck?undefined:previous.entries) : previous;
  },
  provide: field => EditorView.decorations.from(field, ({marked}) => Decoration.set(marked.filter(entry=>entry.to>entry.from).map(entry =>
    Decoration.mark({class:'tex-problem-range', attributes:{'data-severity':entry.severity}}).range(entry.from,entry.to),
  ), true)),
});
const problemsGutter = gutter({
  class: 'cm-tex-problems',
  markers: view => view.state.field(problemsState).markers,
});
const problemHover = hoverTooltip((view, pos) => {
  const marked = view.state.field(problemsState, false)?.marked ?? [];
  const hits = marked.filter(entry => entry.from <= pos && pos <= entry.to)
    .sort((a, b) => severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity));
  if (!hits.length) return null;
  const entry = hits[0];
  return {
    pos: entry.from,
    end: entry.to,
    above: true,
    create() {
      const dom = document.createElement('div');
      dom.className = 'tex-problem-tooltip';
      const title = document.createElement('strong');
      title.textContent = t(entry.messageZh ?? entry.message, entry.message);
      const meta = document.createElement('div');
      meta.className = 'tex-problem-tooltip-meta';
      meta.textContent = [entry.source ?? entry.tool ?? 'latex', entry.code].filter(Boolean).join(' · ');
      const detail = document.createElement('p');
      detail.textContent = t(entry.detailZh ?? entry.detail ?? '', entry.detail ?? '');
      dom.append(title, meta, detail);
      const action = quickFixFor(view, entry);
      if (action) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = action.label;
        button.addEventListener('mousedown', event => event.preventDefault());
        button.addEventListener('click', () => action.run());
        dom.append(button);
      }
      return {dom};
    },
  };
});
function closerFor(name) {
  return ({'{':'}','$':'$','$$':'$$','\\[':'\\]','\\(':'\\)'})[name] ?? '';
}
function quickFixFor(view, entry) {
  if (entry.code === 'environment-mismatch' && entry.related?.[0]) {
    const opened = /\\begin\{([^{}]+)\}/.exec(view.state.doc.sliceString(entry.related[0].from, entry.related[0].to))?.[1];
    const current = /\\end\{([^{}]+)\}/.exec(view.state.doc.sliceString(entry.from, entry.to));
    if (opened && current) return {
      label: t('改为 \\end{'+opened+'}', 'Change to \\end{'+opened+'}'),
      run() {
        view.dispatch({changes:{from:entry.from, to:entry.to, insert:'\\end{'+opened+'}'}, userEvent:'input.fix'});
      },
    };
  }
  if (entry.code === 'unclosed-delimiter') {
    const closer = closerFor(view.state.doc.sliceString(entry.from, entry.to));
    if (closer) return {
      label: t('补上 '+closer, 'Insert '+closer),
      run() {
        const line = view.state.doc.lineAt(entry.from);
        view.dispatch({changes:{from:line.to, insert:closer}, userEvent:'input.fix'});
      },
    };
  }
  if (entry.code === 'missing-argument') return {
    label: t('补上 {}', 'Insert {}'),
    run() {
      view.dispatch({changes:{from:entry.to, insert:'{}'}, userEvent:'input.fix'});
    },
  };
  if (entry.code === 'math-provider-package') {
    const name = entry.packageName;
    const begin = view.state.doc.toString().indexOf('\\begin{document}');
    if (name && begin >= 0) return {
      label: t('添加 \\usepackage{'+name+'}', 'Add \\usepackage{'+name+'}'),
      run() {
        view.dispatch({changes:{from:begin, insert:'\\usepackage{'+name+'}\n'}, userEvent:'input.fix'});
      },
    };
  }
  return null;
}

const latex = StreamLanguage.define({
  ...stex,
  token(stream, state) {
    const style = stex.token(stream, state);
    return /^\\(?:begin|end)$/.test(stream.current()) ? 'environmentCommand' : style;
  },
  tokenTable: {...stex.tokenTable, environmentCommand: tags.special(tags.keyword)},
});

const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.tagName, tags.macroName], color: 'var(--lineae-syntax-command)' },
  { tag: [tags.atom, tags.special(tags.keyword)], color: 'var(--lineae-syntax-environment)' },
  { tag: [tags.string, tags.attributeName], color: 'var(--lineae-syntax-argument)' },
  { tag: [tags.number, tags.operator, tags.special(tags.string)], color: 'var(--lineae-syntax-math)' },
  { tag: tags.comment, color: 'var(--lineae-muted)', fontStyle: 'italic' },
]);

export function createInlineSourceEditor(parent, source, {apply, cancel, save}) {
  const panel = element('div', 'inline-block-source');
  panel.contentEditable = 'false';
  parent.append(panel);
  const view = new EditorView({parent:panel, state:EditorState.create({
    doc:source, extensions:[latex, syntaxHighlighting(highlight), history(), ...sourceEolExtensions(source),
      EditorView.lineWrapping, EditorView.contentAttributes.of({'aria-label':t('模块源码','Block source')}),
      keymap.of([
        {key:'Mod-Enter',run:()=>{apply();return true;}},
        {key:'Escape',run:()=>{cancel();return true;}},
        {key:'Mod-s',run:()=>{save();return true;}},
        ...defaultKeymap,...historyKeymap,
      ]),
    ],
  })});
  const actions = element('div','inline-source-actions');
  for (const [text, action] of [[t('应用','Apply'),apply],[t('取消','Cancel'),cancel]]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.onclick = action;
    actions.append(button);
  }
  panel.append(actions);
  view.focus();
  return {focus:()=>view.focus(), read:()=>sourceWithEndings(view.state), composing:()=>view.composing,
    destroy(){view.destroy();panel.remove();}};
}

function element(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

export function createSourceWorkspace({ page, render, metadata, previewRange, sourceRange, openProblemFile, onChange = () => {}, onLayout = () => {}, onPreviewZoom = () => {}, getPreferences = () => null, onSourceFontChange = () => {}, onStatusChange = () => {}, onFind, missingLyryxStyle = () => false, getProjectContext = () => null, getEngine = () => null, configurableKeys = false }) {
  const lifecycle = new AbortController();
  const panel = element('section', 'tex-workspace');
  panel.hidden = true;
  const head = element('div', 'tex-head');
  const filename = element('strong', 'tex-filename');
  const dirty = element('span', 'tex-dirty');
  const actions = element('div', 'tex-actions');
  const body = element('div', 'tex-body');
  const code = element('div', 'tex-code');
  const codeEditor = element('div', 'tex-code-editor');
  const problems = element('section', 'tex-problems');
  problems.id = 'source-problems-panel';
  problems.hidden = true;
  const problemsDock = element('div','tex-problems-dock');
  const dockToggle = element('button','tex-problems-toggle');
  const summary = element('button','document-status-problems');
  const problemsResize = element('div','tex-problems-resize');
  problemsResize.tabIndex = 0;
  problemsResize.setAttribute('role','separator');
  problemsResize.setAttribute('aria-orientation','horizontal');
  const problemsClose = element('button','tex-problems-close');
  problemsClose.type = 'button';
  problemsClose.append(icon('close'));
  summary.hidden = problemsDock.hidden = dockToggle.hidden = true;
  for (const button of [summary,dockToggle]) {
    button.type = 'button';
    button.setAttribute('aria-controls',problems.id);
    button.setAttribute('aria-expanded','false');
    button.addEventListener('click',()=>toggleProblems(problems.hidden));
  }
  dockToggle.append(icon('problems'));
  const problemsTitle = element('h2', 'tex-problems-title');
  const problemsList = element('ul', 'tex-problems-list');
  const problemTools=element('div','tex-problems-tools');
  const filter=element('select','tex-problems-filter');
  const problemSearch=element('input','tex-problems-search');
  problemSearch.type = 'search';
  const previous=element('button','tex-problem-previous');
  const next=element('button','tex-problem-next');
  previous.type=next.type='button';
  previous.append(icon('chevronUp'));
  next.append(icon('chevronDown'));
  problemTools.append(problemsTitle,filter,problemSearch,previous,next,problemsClose);
  placeWindowClose(problemsClose);
  const rawLog=element('details','tex-problems-log');
  const logTitle=element('summary','tex-problems-log-title');
  const logText=element('pre','tex-problems-log-text');
  rawLog.append(logTitle,logText);
  problems.append(problemsResize, problemTools, problemsList,rawLog);
  problemsDock.append(dockToggle);
  problems.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.stopPropagation();toggleProblems(false);}
    if(event.key==='Enter' && event.target.closest?.('.tex-problem-jump')) return;
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      const targets=[...problemsList.querySelectorAll('.tex-problem-jump')];
      if(!targets.length)return;
      event.preventDefault();
      const current=targets.findIndex(button=>button===document.activeElement || button.getAttribute('aria-current')==='true');
      const nextIndex=Math.max(0,Math.min(targets.length-1,(current<0?0:current)+(event.key==='ArrowDown'?1:-1)));
      targets[nextIndex].focus();
    }
  });
  problemsClose.addEventListener('click',()=>{toggleProblems(false);focus();});
  code.append(codeEditor, problems);
  codeEditor.addEventListener('compositionend',()=>{
    refresh();
    if (view && !/\.bib$/i.test(metadata().name)) view.dispatch({effects:recheckProblems.of(true)});
  },{signal:lifecycle.signal});
  const divider = element('div', 'tex-divider');
  const preview = element('div', 'tex-preview');
  preview.tabIndex = 0;
  preview.setAttribute('role', 'region');
  const foot = element('div', 'tex-foot');
  const position = element('span', 'tex-position');
  const message = element('span', 'tex-message');
  message.hidden = true;
  message.setAttribute('role', 'status');
  const format = element('span', 'tex-format');
  const indentOnSave=()=>getPreferences()?.editing.indentOnSave??false;
  head.append(icon('sourceFile'), filename, dirty, actions);
  body.append(code, divider, preview);
  foot.append(position, message);
  foot.hidden=true;
  panel.append(head, body, foot);
  const anchor = document.createComment('document page');
  page.before(anchor);
  page.after(panel);

  const language = new Compartment();
  let interfaceLanguage;
  function phrases() {
    return EditorState.phrases.of(t({
      'Find': '查找', 'Replace': '替换', 'next': '下一处', 'previous': '上一处',
      'all': '全选匹配', 'match case': '区分大小写', 'regexp': '正则表达式',
      'by word': '整词', 'replace': '替换', 'replace all': '全部替换',
      'close': '关闭', 'current match': '当前匹配',
    }, {}));
  }
  let view, original, timer, scrollTop = 0, scrollLeft = 0;
  let shared;
  const suggestions=new Compartment();
  const packages=new Compartment();
  const projectFacet=new Compartment();
  const engineCompartment=new Compartment();
  let renderedProblems, problemsLanguage, compiled=[], selectedProblem, problemsWanted=false, problemsHeight=180;
  try { problemsHeight = Math.max(96, Number(localStorage.getItem('lineae.problemsHeight')) || 180); } catch {}
  const diagnostics = () => panel.hidden ? null : view?.state.field(problemsState, false)?.entries ?? null;
  function applyProblemsHeight(next) {
    problemsHeight = Math.max(96, Math.min(Math.round(next), Math.max(120, (panel.clientHeight || 480) - 120)));
    problems.style.setProperty('--tex-problems-height', problemsHeight + 'px');
    try { localStorage.setItem('lineae.problemsHeight', String(problemsHeight)); } catch {}
    view?.requestMeasure();
  }
  applyProblemsHeight(problemsHeight);
  problemsResize.addEventListener('pointerdown', event => {
    problemsResize.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  problemsResize.addEventListener('pointermove', event => {
    if (!problemsResize.hasPointerCapture(event.pointerId)) return;
    applyProblemsHeight(problems.getBoundingClientRect().bottom - event.clientY);
  });
  problemsResize.addEventListener('keydown', event => {
    if (!['ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
    event.preventDefault();
    applyProblemsHeight(event.key === 'Home' ? 96 : event.key === 'End' ? 420 : problemsHeight + (event.key === 'ArrowUp' ? 16 : -16));
  });
  function syncCompilerMarkers(){
    if(panel.hidden)return;
    const state=view?.state.field(problemsState,false);
    if(!state)return;
    const path=metadata().path;
    const markers=compiled.filter(entry=>entry.file===path && entry.line).map(entry=>{
      const range=compileRange(view.state.doc,entry);
      return range?{...entry,...range}:entry;
    });
    if(state.compiled.length || markers.length)view.dispatch({effects:setCompilerMarkers.of(markers)});
  }
  function setCompileDiagnostics({items,mainFile,build,snapshot}){
    if(!items.length && !compiled.length)return;
    const ambiguous=snapshot?.files?.some(file=>file.path!==mainFile && /\.tex$/i.test(file.path));
    const hadError=compiled.some(entry=>entry.severity==='error'||entry.severity==='build');
    compiled=compileDiagnostics(items,{mainFile:ambiguous?null:mainFile,build,tool:build?'rtex':'LuaLaTeX'});
    // A standalone project fragment is compiled inside an inherited preamble.
    // Only the lines in its own body belong to the file being edited.
    if(snapshot?.fragment){
      const {start,source}=snapshot.fragment;
      const prefix=start.split(/\r\n?|\n/).length-1;
      const last=prefix+source.split(/\r\n?|\n/).length;
      for(const entry of compiled){
        if(entry.file!==mainFile || !entry.line)continue;
        if(entry.line<=prefix || entry.line>last){entry.file=undefined;continue;}
        entry.line-=prefix;
        if(entry.endLine)entry.endLine=Math.min(last,entry.endLine)-prefix;
      }
    }
    logText.textContent=items.map(item=>{
      const location=[item.file,item.line].filter(Boolean).join(':');
      return [location,item.message,item.context,item.diagnosticTail].filter(Boolean).join('\n');
    }).join('\n\n');
    rawLog.hidden=!logText.textContent;
    if(rawLog.hidden)rawLog.open=false;
    selectedProblem=null;
    renderedProblems=undefined;
    // Source edits can invalidate diagnostics inside CodeMirror's update listener.
    queueMicrotask(syncCompilerMarkers);
    if(!hadError && compiled.some(entry=>entry.severity==='error'||entry.severity==='build')){
      filter.value='';
      if(panel.hidden)problemsWanted=true;
      else toggleProblems(true,false);
    }else refreshProblems();
  }
  rawLog.hidden=true;
  filter.addEventListener('change',()=>{
    renderedProblems=undefined;
    selectedProblem=null;
    refreshProblems();
  });
  problemSearch.addEventListener('input',()=>{
    renderedProblems=undefined;
    refreshProblems();
  });
  function stepProblem(delta){
    const targets=[...problemsList.querySelectorAll('.tex-problem-jump:not([data-unlocated])')];
    if(!targets.length)return;
    const current=targets.findIndex(button=>button.getAttribute('aria-current')==='true');
    const index=current<0?(delta>0?0:targets.length-1):(current+delta+targets.length)%targets.length;
    targets[index].click();
  }
  previous.onclick=()=>stepProblem(-1);
  next.onclick=()=>stepProblem(1);
  function jumpProblem(delta) {
    if (panel.hidden) return;
    if (problems.hidden) toggleProblems(true, false);
    stepProblem(delta);
  }
  function toggleProblems(open,moveFocus=true) {
    if(panel.hidden)open=false;
    problems.hidden=!open;
    problemsWanted=open;
    for(const button of [summary,dockToggle])button.setAttribute('aria-expanded',String(open));
    if(open){
      renderedProblems=undefined;
      refreshProblems();
      if(moveFocus)(problemsList.querySelector('.tex-problem-jump') ?? problemsClose).focus();
    }else{
      if(moveFocus&&!summary.hidden)summary.focus();
    }
    view?.requestMeasure();
  }
  function updatePackageProblems() {
    if(!view)return;
    const missing=missingLyryxStyle();
    if(view.state.facet(missingStyle)===missing)return;
    view.dispatch({effects:packages.reconfigure(missingStyle.of(missing))});
    refreshProblems();
  }
  function updateProjectProblems() {
    if(!view || /\.bib$/i.test(metadata().name))return;
    const next=getProjectContext();
    if(view.state.facet(projectDiagnostics)===next)return;
    view.dispatch({effects:projectFacet.reconfigure(projectDiagnostics.of(next))});
    renderedProblems=undefined;
    refreshProblems();
  }
  function updateEngineProblems() {
    if(!view || /\.bib$/i.test(metadata().name))return;
    const next=getEngine();
    if(view.state.facet(engineFacet)===next)return;
    view.dispatch({effects:engineCompartment.reconfigure(engineFacet.of(next))});
    renderedProblems=undefined;
    refreshProblems();
  }
  function refreshProblems() {
    const local = diagnostics();
    const language = document.documentElement.lang;
    if (renderedProblems === local && problemsLanguage === language) return;
    renderedProblems = local;
    problemsLanguage = language;
    summary.hidden=dockToggle.hidden=problemsDock.hidden=panel.hidden;
    if(panel.hidden){
      if(!problems.hidden)toggleProblems(false,false);
      return;
    }
    const compileKeys=new Set(compiled.flatMap(entry=>{
      const match=/(?:Reference|Citation) [`'](.+?)'/.exec(entry.message);
      return match?[match[1]]:[];
    }));
    const uniqueLocal=(local??[]).filter(entry=>!(
      (entry.code==='undefined-reference'||entry.code==='undefined-citation') &&
      compileKeys.has((/ (\S+)$/.exec(entry.message)??[])[1])
    ));
    const entries=compiled.length ? compiled.concat(uniqueLocal).sort((a,b)=>severityOrder.indexOf(a.severity)-severityOrder.indexOf(b.severity)) : local;
    code.toggleAttribute('data-has-problems',Boolean(local?.length||compiled.some(entry=>entry.file===metadata().path&&entry.line)));
    const names=severityNames();
    const options=[];
    if(!problems.hidden)options.push(new Option(t('全部','All')+' · '+(entries?.length??0),''));
    const labels=[];
    const totals=[];
    const dockTotals=[];
    for(const [severity,name] of Object.entries(names)){
      const count=entries?.filter(entry=>entry.severity===severity).length ?? 0;
      if(!count)continue;
      const badge=element('span','tex-problem-count');
      badge.dataset.severity=severity;
      const formatted=count.toLocaleString(language||undefined);
      const label=name+' · '+formatted;
      if(!problems.hidden)options.push(new Option(label,severity));
      labels.push(label);
      badge.title=label;
      badge.append(icon(({badbox:'layout',build:'settings'})[severity]??severity),formatted);
      totals.push(badge);
      if(severity==='error'||severity==='warning'||severity==='info'){
        const dockBadge=badge.cloneNode(true);
        dockTotals.push(dockBadge);
      }
    }
    const heading=t('问题','Problems');
    const emptyLabel=entries ? t('未发现问题','No problems found') : t('当前文件类型没有可用的诊断','No diagnostics available for this file type');
    summary.replaceChildren(icon('problems'), entries && !entries.length ? heading+' 0' : heading,...totals);
    summary.title=heading+' · '+(labels.join(', ') || emptyLabel);
    summary.setAttribute('aria-label',summary.title);
    dockToggle.replaceChildren(icon('problems'),...dockTotals);
    dockToggle.title=heading+' · '+(labels.join(', ') || emptyLabel);
    dockToggle.setAttribute('aria-label',dockToggle.title);
    problemsClose.title=t('关闭问题面板','Close Problems');
    problemsClose.setAttribute('aria-label',problemsClose.title);
    problemsResize.setAttribute('aria-label',t('调整问题面板高度','Resize Problems'));
    if(problems.hidden)return;
    const selected=filter.value;
    filter.replaceChildren(...options);
    if(options.length>2&&options.some(option=>option.value===selected))filter.value=selected;
    filter.hidden=options.length<=2;
    filter.setAttribute('aria-label',t('筛选问题','Filter problems'));
    problemSearch.placeholder=t('筛选','Filter');
    problemSearch.setAttribute('aria-label',t('筛选问题','Filter problems'));
    logTitle.textContent=t('编译诊断原文','Raw compiler messages');
    previous.title=t('上一个问题','Previous problem');
    next.title=t('下一个问题','Next problem');
    for(const button of [previous,next])button.setAttribute('aria-label',button.title);
    const query=problemSearch.value.trim().toLowerCase();
    const visible=(entries??[]).filter(entry=>(!filter.value||entry.severity===filter.value) &&
      (!query || [entry.message,entry.messageZh,entry.file,entry.code].filter(Boolean).join(' ').toLowerCase().includes(query)));
    previous.hidden=next.hidden=visible.filter(entry=>!entry.tool||entry.file&&entry.line).length<2;
    problemsTitle.textContent = heading + (entries?.length ? ' · ' + entries.length : '');
    problems.setAttribute('aria-label', problemsTitle.textContent);
    const scroll=problemsList.scrollTop;
    if(!entries?.length){
      const empty=element('li','tex-problems-empty');
      empty.textContent=emptyLabel;
      problemsList.replaceChildren(empty);
      return;
    }
    const groups=new Map();
    for(const entry of visible){
      const file=entry.file || metadata().path || metadata().name;
      const list=groups.get(file)??[];
      list.push(entry);
      groups.set(file,list);
    }
    const rows=[];
    for(const [file, items] of groups){
      if(groups.size>1){
        const group=element('li','tex-problems-group');
        const toggle=element('button','tex-problems-group-toggle');
        toggle.type='button';
        toggle.append(icon('chevronDown'), document.createTextNode(file + ' · ' + items.length));
        toggle.setAttribute('aria-expanded','true');
        toggle.addEventListener('click',()=>{
          const collapsed=toggle.getAttribute('aria-expanded')==='true';
          toggle.setAttribute('aria-expanded',String(!collapsed));
          for(const row of problemsList.querySelectorAll('.tex-problem[data-file="'+CSS.escape(file)+'"]')) row.hidden=collapsed;
        });
        group.append(toggle);
        rows.push(group);
      }
      for(const entry of items) rows.push(problemRow(entry));
    }
    problemsList.replaceChildren(...rows);
    problemsList.scrollTop=scroll;
    view?.requestMeasure();
  }
  function problemRow(entry) {
      const row = element('li', 'tex-problem');
      row.dataset.severity = entry.severity;
      row.dataset.file = entry.file || metadata().path || metadata().name;
      const jump = element('button', 'tex-problem-jump');
      jump.type = 'button';
      const kind = severityNames()[entry.severity];
      const location = element('span', 'tex-problem-location');
      const ln=t('行','Ln')+' ';
      if(entry.tool){
        const file=entry.file===metadata().path?metadata().name:entry.file;
        const range=entry.line?ln+entry.line+(entry.endLine>entry.line?'–'+entry.endLine:''):'';
        location.textContent=[kind,entry.tool,file,range].filter(Boolean).join(' · ');
        row.dataset.source='compiler';
        jump.toggleAttribute('data-unlocated',!entry.file||!entry.line);
      }else{
        const {number,from}=view.state.doc.lineAt(entry.from);
        location.textContent = kind + ' · ' + ln + number + ':' + (entry.from - from + 1);
      }
      if(entry===selectedProblem)jump.setAttribute('aria-current','true');
      jump.append(location, document.createTextNode(t(entry.messageZh??entry.message,entry.message) +
        (entry.command?' · '+entry.command:entry.environment?' · '+entry.environment:'')));
      jump.addEventListener('click', async () => {
        let range=entry;
        selectedProblem=entry;
        problemsList.querySelector('[aria-current]')?.removeAttribute('aria-current');
        jump.setAttribute('aria-current','true');
        jump.scrollIntoView({block:'nearest'});
        if(entry.tool){
          if(!entry.file || !entry.line || !await openProblemFile?.(entry.file) || panel.hidden ||
              metadata().path!==entry.file || !(range=compileRange(view.state.doc,entry))){
            jump.toggleAttribute('data-unlocated',true);
            expand.click();
            return;
          }
          if(selectedProblem!==entry)return;
        }
        if(previewOnly){previewOnly=false;layout();}
        view.dispatch({selection:{anchor:range.from,head:range.to},
          effects:EditorView.scrollIntoView(range.from,{y:'center'})});
        focus();
      });
      const detail = element('p', 'tex-problem-detail');
      detail.textContent = t(entry.detailZh??entry.detail,entry.detail);
      detail.hidden = true;
      const expand = element('button', 'tex-problem-expand');
      expand.type = 'button';
      expand.append(icon('chevronRight'));
      expand.setAttribute('aria-label', t('显示详情','Show details') + ' · ' + location.textContent);
      expand.setAttribute('aria-expanded','false');
      expand.addEventListener('click', () => {
        detail.hidden = !detail.hidden;
        expand.setAttribute('aria-expanded', String(!detail.hidden));
        expand.setAttribute('aria-label', (detail.hidden ? t('显示详情','Show details') : t('隐藏详情','Hide details')) + ' · ' + location.textContent);
      });
      row.append(expand, jump, detail);
      return row;
  }
  function syncInterfaceLanguage() {
    if (!view) return;
    const next = document.documentElement.lang;
    if (next === interfaceLanguage) return;
    view.dispatch({effects:language.reconfigure(phrases())});
    interfaceLanguage = next;
  }
  let savedText, savedDoc;
  let lastRendered, expanded = false, previewOnly = false, receiving = false;
  let sourceScroll, previewScroll, alignFrame;
  const syncVisible = () => expanded && !preview.dataset.native && preview.clientHeight && view?.scrollDOM.clientHeight;
  function alignPreview(offset, followCursor = false) {
    if (!syncVisible() || lastRendered === undefined) return;
    const range = previewRange?.(offset, lastRendered);
    if (!range) return;
    const [top, bottom] = range;
    const viewport = preview.getBoundingClientRect();
    if (followCursor && top < viewport.bottom - 24 && bottom > viewport.top + 24) return;
    preview.scrollTop += top - viewport.top - 24;
    previewScroll = preview.scrollTop;
  }
  function followSourceCursor() {
    cancelAnimationFrame(alignFrame);
    alignFrame = requestAnimationFrame(() => {
      if (view) alignPreview(view.state.selection.main.head, true);
    });
  }
  code.addEventListener('scroll', event => {
    if (!syncVisible() || event.target !== view.scrollDOM || sourceScroll === view.scrollDOM.scrollTop) return;
    sourceScroll = undefined;
    const y = view.scrollDOM.getBoundingClientRect().top + 24;
    alignPreview(view.lineBlockAtHeight(y - view.documentTop).from);
  }, true);
  preview.addEventListener('scroll', () => {
    if (!syncVisible() || previewScroll === preview.scrollTop || lastRendered === undefined) return;
    previewScroll = undefined;
    const offset = sourceRange?.(preview.getBoundingClientRect().top + 24, lastRendered);
    if (offset == null) return;
    const line = view.lineBlockAt(offset);
    view.scrollDOM.scrollTop += view.documentTop + line.top - view.scrollDOM.getBoundingClientRect().top - 24;
    sourceScroll = view.scrollDOM.scrollTop;
  });
  let fontSize = FONT_DEFAULT;
  fontSize=clampFont(getPreferences()?.interface.sourceFontSize??FONT_DEFAULT);
  function updateZoomLabel() { labelSourceZoom(zoomLabel,fontSize); }
  function zoom(size) {
    fontSize = clampFont(size);
    panel.style.setProperty("--tex-font-size", fontSize + "px");
    updateZoomLabel();
    zoomOut.disabled = fontSize === FONT_MIN;
    zoomIn.disabled = fontSize === FONT_MAX;
    onSourceFontChange(fontSize);
    view?.requestMeasure();
    return true;
  }
  const wide = matchMedia('(min-width: 900px)');
  const buttons = [];
  function action(glyph, label, run, className = '') {
    const button = element('button', className);
    button.type = 'button';
    button.append(icon(glyph));
    button.addEventListener('mousedown',event=>event.preventDefault(),{signal:lifecycle.signal});
    button.addEventListener('click', run, {signal:lifecycle.signal});
    actions.append(button);
    buttons.push([button, label]);
    return button;
  }
  function showFind(editorView) {
    onFind?.();
    return openSearchPanel(editorView);
  }
  const previewButton = action('documentPreview', () => previewOnly ? t('返回源码','Show source') : t('文档预览','Document preview'), () => {
    previewOnly = !previewOnly;
    layout();
    if (previewOnly) preview.focus();
    else focus();
  }, 'tex-preview-toggle');
  action('sourceFind', () => t('查找与替换','Find and replace'), () => {
    previewOnly = false;
    layout();
    showFind(view);
  });
  action('copy', () => t('复制源码','Copy source'), async () => {
    try {
      await navigator.clipboard.writeText(value());
      message.textContent = t('已复制','Copied');
    } catch { message.textContent = t('复制失败，请使用键盘复制','Copy failed. Use the keyboard to copy.'); }
  });
  const zoomOut = action('sourceCollapse', () => t('缩小源码字号 (Ctrl+-)','Decrease code font (Ctrl+-)'), () => zoom(fontSize-1));
  zoomOut.textContent = '−';
  const zoomLabel = element('button', 'tex-zoom-label');
  zoomLabel.type = 'button';
  zoomLabel.addEventListener('click', () => zoom(FONT_DEFAULT), {signal:lifecycle.signal});
  actions.append(zoomLabel);
  const zoomIn = action('sourceExpand', () => t('放大源码字号 (Ctrl++)','Increase code font (Ctrl++)'), () => zoom(fontSize+1));
  zoomIn.textContent = '+';
  zoom(fontSize);
  installFontWheel(code, amount => zoom(fontSize + amount), lifecycle.signal);
  const previewControls=createPreviewControls({panel,head,preview,onChange:onPreviewZoom,
    installWheel:callback=>installFontWheel(preview,callback,lifecycle.signal),signal:lifecycle.signal});
  const richActions=previewControls.element;
  const setPreviewZoom=previewControls.setZoom;
  const expandButton = action('sourceExpand', () => expanded ? t('仅源码','Source only') : t('分栏编辑','Split editing'), () => setExpanded(!expanded));

  function value() {
    if (!view) return '';
    if (original !== undefined) return original;
    return shared ? view.state.doc.toString().replaceAll('\n',shared.eol) : sourceWithEndings(view.state);
  }
  function refresh() {
    const { name, saved } = metadata();
    filename.textContent = name;
    if (panel.hidden || !view) return;
    updateProjectProblems();
    updateEngineProblems();
    refreshProblems();
    preview.setAttribute('aria-label', t('文档预览','Document preview'));
    if (savedText !== saved) {
      savedText = saved;
      savedDoc = view.state.toText(saved.replace(/\r\n?/g, '\n'));
    }
    dirty.hidden = original !== undefined ? original === saved : view.state.doc.eq(savedDoc) && value() === saved;
    const cursor = view.state.selection.main.head;
    const line = view.state.doc.lineAt(cursor);
    position.textContent = t('行','Ln') + ' ' + line.number + '   ' + t('列','Col') + ' ' + (cursor - line.from + 1);
    onStatusChange();
    for (const [button, label] of buttons) {
      button.title = label();
      button.setAttribute('aria-label', button.title);
    }
    dirty.title = t('有未保存的修改','Unsaved changes');
    dirty.setAttribute('aria-label', dirty.title);
  }
  function updatePreview() {
    clearTimeout(timer);
    if (panel.hidden || view?.composing) { if (!panel.hidden) timer = setTimeout(updatePreview, 120); return; }
    const text = value();
    if (text === lastRendered) { message.textContent = ''; return; }
    try {
      if (render(text) === false) { timer = setTimeout(updatePreview,120); return; }
      lastRendered = text;
      message.textContent = '';
      if (expanded) followSourceCursor();
    } catch (err) { message.textContent = err.message; }
  }
  function layout() {
    foot.hidden=panel.hidden;
    message.hidden=panel.hidden;
    richActions.hidden=!expanded;
    document.body.classList.toggle('source-workspace-visible',!panel.hidden);
    panel.classList.toggle('is-expanded', expanded);
    panel.classList.toggle('preview-only', expanded && !wide.matches && previewOnly);
    previewButton.hidden = !expanded || wide.matches;
    previewButton.setAttribute('aria-pressed', String(!wide.matches && previewOnly));
    expandButton.setAttribute('aria-expanded', String(expanded));
    expandButton.replaceChildren(icon(expanded ? 'sourceCollapse' : 'sourceExpand'));
    updatePreview();
    refresh();
    view?.requestMeasure();
  }
  function setExpanded(next, { preserveDocumentScroll = false } = {}) {
    if (expanded === next) return;
    expanded = next;
    previewOnly = false;
    if (next) {
      preview.append(page);
      page.hidden = false;
      page.inert = true;

    } else {
      page.hidden = true;
      anchor.after(page);
    }
    layout();
    onLayout(expanded);
    focus();
    if (!expanded) return;
    if (preserveDocumentScroll && pageState) {
      // Entering Split from Document keeps the reader at the same place in the
      // paper instead of aligning a fresh source cursor at offset 0.
      const pageRect = page.getBoundingClientRect();
      const previewRect = preview.getBoundingClientRect();
      const contentOffset = pageRect.top - previewRect.top + preview.scrollTop;
      preview.scrollTop = Math.max(0, contentOffset + pageState.fraction * pageRect.height);
      previewScroll = preview.scrollTop;
    } else followSourceCursor();
  }
  wide.addEventListener('change', layout, {signal:lifecycle.signal});
  document.addEventListener('keydown', e => {
    if (panel.hidden || e.key !== 'Escape' || e.defaultPrevented || (!expanded && !panel.contains(e.target))) return;
    if (closeSearchPanel(view)) { e.preventDefault(); focus(); }
    else if (expanded) { e.preventDefault(); setExpanded(false); }
  }, {signal:lifecycle.signal});
  let ratio = 50;
  function setRatio(n) {
    ratio = Math.max(25, Math.min(75, n));
    panel.style.setProperty('--tex-split', ratio + '%');
    divider.setAttribute('aria-valuenow', String(Math.round(ratio)));
  }
  divider.tabIndex = 0;
  divider.setAttribute('role','separator');
  divider.setAttribute('aria-label',t('LaTeX / 预览','LaTeX / Preview'));
  divider.setAttribute('aria-orientation','vertical');
  divider.setAttribute('aria-valuemin','25');
  divider.setAttribute('aria-valuemax','75');
  setRatio(50);
  divider.onpointerdown = e => { divider.setPointerCapture(e.pointerId); e.preventDefault(); };
  divider.onpointermove = e => {
    if (!divider.hasPointerCapture(e.pointerId)) return;
    const box = body.getBoundingClientRect();
    setRatio((e.clientX - box.left) * 100 / box.width);
  };
  divider.onkeydown = e => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault();
    setRatio(e.key === 'Home' ? 25 : e.key === 'End' ? 75 : ratio + (e.key === 'ArrowRight' ? 2 : -2));
  };

  function replace(text, reset = false) {
    if (view && !reset && value() === text) return;
    original = text;
    const state = EditorState.create({
      doc: text.replace(/\r\n?/g, '\n'),
      extensions: [
        sourceEolExtensions(text),

        language.of(phrases()),
        suggestions.of(showSuggestions.of(getPreferences()?.interface.suggestions??true)),
        packages.of(missingStyle.of(missingLyryxStyle())),
        projectFacet.of(projectDiagnostics.of(getProjectContext())),
        engineCompartment.of(engineFacet.of(getEngine())),
        lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), drawSelection(),
        EditorState.allowMultipleSelections.of(true), history(), search({top:true}),
        indentOnInput(), bracketMatching(), latex, syntaxHighlighting(highlight), latexAssist({configurableKeys}),
        ...(/\.bib$/i.test(metadata().name) ? [] : [problemsState, problemsGutter, problemHover]),
        ...(!configurableKeys?[keymap.of([
          {key:'Mod-=',run:()=>zoom(fontSize+1)},{key:'Mod-+',run:()=>zoom(fontSize+1)},
          {key:'Mod--',run:()=>zoom(fontSize-1)},{key:'Mod-0',run:()=>zoom(FONT_DEFAULT)},
          {key:'Mod-h',run:showFind},
        ])]:[]),
        EditorView.lineWrapping, keymap.of([...searchKeymap, ...historyKeymap, ...defaultKeymap]
          .filter(binding=>!configurableKeys||![openSearchPanel,undo,redo,selectAll].includes(binding.run))
          .map(binding=>binding.run===openSearchPanel?{...binding,run:showFind}:binding)),
        EditorView.contentAttributes.of({'aria-label':'LaTeX', spellcheck:'false'}),
        EditorView.updateListener.of(update => {
          if (update.docChanged) {
            original = undefined;
            message.textContent = '';
            clearTimeout(timer);
            if (shared && !update.transactions.some(tr=>tr.annotation(Transaction.remote)))
              shared.edit(update.changes);
            if (!receiving) { onChange(value()); timer = setTimeout(updatePreview, 240); }
          }
          if (update.docChanged || update.selectionSet) {
            if (!update.view.composing) refresh();
            if (expanded && !receiving) followSourceCursor();
          }
        }),
      ],
    });
    if (view) view.setState(state);
    else view = new EditorView({state, parent:codeEditor});
    scrollTop = scrollLeft = 0;
    refresh();
  }
  function focus() { view?.focus(); }
  let pageState;
  function restorePage() {
    if (!pageState) return;
    if (page.parentNode === preview) anchor.after(page);
    page.removeAttribute('data-source-parked');
    if (pageState.hidden === null) page.removeAttribute('hidden');
    else page.setAttribute('hidden', pageState.hidden);
    page.inert = pageState.inert;
    if (!page.hidden) pageState.viewport.scrollTo(pageState.x,pageState.y);
    pageState = undefined;
  }
  function destroy() {
    if (lifecycle.signal.aborted) return;
    clearTimeout(timer);
    lifecycle.abort();
    restorePage();
    view?.destroy();
    view = undefined;
    panel.remove();
    problemsDock.remove();
    summary.remove();
    anchor.remove();
  }
  window.addEventListener('pagehide', event => {
    if (!event.persisted) destroy();
  }, {signal:lifecycle.signal});
  return {
    destroy,
    focus,
    captureSession() {
      // Taking a snapshot must not cancel a pending source-to-preview render:
      // save, close confirmation and clicking a resource can keep this file
      // active. Actual file restoration and teardown cancel their old timer.
      return view ? {state:view.state, original, top:view.scrollDOM.scrollTop, left:view.scrollDOM.scrollLeft} : null;
    },
    restoreSession(session, text) {
      clearTimeout(timer);
      if (session && view) { view.setState(session.state); original = session.original; }
      else replace(text, true);
      lastRendered = undefined;
      if (session) { view.scrollDOM.scrollTop = session.top; view.scrollDOM.scrollLeft = session.left; }
      updatePackageProblems();
      updateProjectProblems();
      updateEngineProblems();
      syncCompilerMarkers();
      refresh();
      updatePreview();
    },
    mountStatus({metrics,counts,notices}){counts.before(summary);metrics.append(foot);notices.append(message);},
    problemsDock,
    setCompileDiagnostics,
    updateEngineProblems,
    showProblems(){
      if(panel.hidden)return;
      filter.value='';
      problemSearch.value='';
      toggleProblems(true);
    },
    setPreviewZoom,
    get hidden() { return panel.hidden; },
    get split() { return expanded; },
    get previewHost() { return preview; },
    get composing() { return view?.composing ?? false; },
    get editorView() { return view; },
    updatePackageProblems,
    updateProjectProblems,
    get indentOnSave() { return indentOnSave(); },
    configure(){
      const preferences=getPreferences()?.interface;
      zoom(preferences?.sourceFontSize??FONT_DEFAULT);
      const enabled=preferences?.suggestions??true;
      if(view&&view.state.facet(showSuggestions)!==enabled){
        view.dispatch({effects:suggestions.reconfigure(showSuggestions.of(enabled))});
        refreshProblems();
      }
    },
    find() { if(view) showFind(view); },
    hideFind() { if(view) closeSearchPanel(view); },
    runShortcut(command) {
      if(!view)return false;
      switch(command) {
        case 'find': case 'replace': return showFind(view);
        case 'undo': return undo(view);
        case 'redo': return redo(view);
        case 'zoomIn': return zoom(fontSize+1);
        case 'zoomOut': return zoom(fontSize-1);
        case 'zoomReset': return zoom(FONT_DEFAULT);
        case 'indent': return acceptCompletion(view)||nextSnippetField(view)||indentMore(view);
        case 'outdent': return prevSnippetField(view)||indentLess(view);
        case 'complete': return startCompletion(view);
        case 'selectAll': return selectAll(view);
        case 'toggleProblems': toggleProblems(problems.hidden); return true;
        case 'nextProblem': jumpProblem(1); return true;
        case 'previousProblem': jumpProblem(-1); return true;
        default: return false;
      }
    },
    setSplit(next, options) { if (!panel.hidden) setExpanded(next, options); },
    flush: updatePreview,
    insertLatexSnippet(spec) { if(view) insertLatexSnippet(view, spec); },
    undo() { if(view) undo(view); }, redo() { if(view) redo(view); },
    canUndo() { return view && undoDepth(view.state)>0; },
    canRedo() { return view && redoDepth(view.state)>0; },
    applyRemote(changes) {
      receiving = true;
      try {
        view.dispatch({changes,annotations:[Transaction.remote.of(true),Transaction.addToHistory.of(false)]});
        lastRendered = undefined;
      } finally { receiving = false; }
    },
    applyChanges(changes,{authoredSource}={}) {
      const current = value();
      const offset = current.includes('\r\n')?n=>current.slice(0,n).replace(/\r\n/g,"\n").length:n=>n;
      receiving = true;
      try {
        // Programmatic patches carry authored line endings, unlike typing.
        // Preserve those exact separators through undo and redo.
        const ordered=changes.toSorted((a,b)=>a.from-b.from||a.to-b.to);
        let next=authoredSource;
        if(next===undefined){
          let end=0;
          next='';
          for(const change of ordered){
            next+=current.slice(end,change.from)+change.insert;
            end=change.to;
          }
          next+=current.slice(end);
        }
        if(current===next)return;
        const local=ordered.every(c=>!/[\r\n]/.test(c.insert)&&
          !/[\r\n]/.test(current.slice(c.from,c.to)));
        view.dispatch({changes:ordered.map(c=>({from:offset(c.from),to:offset(c.to),insert:c.insert.replace(/\r\n?/g,"\n")})),
          effects:local?[]:preserveSourceEndings(next),annotations:isolateHistory.of('full'),userEvent:'input.rich'});
        lastRendered=value();
      }
      finally { receiving = false; }
    },
    applySaveFormatting(preamble, changes, input) {
      if (!view || view.composing) return false;
      // Indent offsets refer to the source after any project preamble insertion.
      // Only that insertion can introduce a line ending. Keep its exact bytes.
      view.dispatch({changes:preamble}, {
        sequential:true, changes, effects:preamble.length ? preserveSourceEndings(input) : [],
        annotations:isolateHistory.of('full'), userEvent:'input.indent'
      });
      updatePreview();
      return true;
    },
    get value() { return value(); },
    open(text, mounted = false) {
      if (lifecycle.signal.aborted) return;
      if (!pageState) {
        const viewport = page.closest('main') ?? document.scrollingElement;
        const pageRect = page.getBoundingClientRect(), viewportRect = viewport.getBoundingClientRect();
        pageState = {hidden:page.getAttribute('hidden'), inert:page.inert, viewport, x:viewport.scrollLeft, y:viewport.scrollTop,
          fraction:pageRect.height > 0 ? (viewportRect.top - pageRect.top) / pageRect.height : 0};
      }
      panel.hidden = false;
      replace(text);
      updateProjectProblems();
      updateEngineProblems();
      syncCompilerMarkers();
      if (problemsWanted) toggleProblems(true, false);
      // Keep the paper's layout boxes alive while CodeMirror owns the viewport.
      if(pageState.hidden===null)page.setAttribute('data-source-parked','');
      page.inert = true;
      page.hidden = true;
      lastRendered = mounted ? text : undefined;
      message.textContent = '';
      layout();
      focus();
      view.scrollDOM.scrollTo(scrollLeft, scrollTop);
    },
    close() {
      if (panel.hidden || lifecycle.signal.aborted) return;
      clearTimeout(timer);
      scrollTop = view.scrollDOM.scrollTop;
      scrollLeft = view.scrollDOM.scrollLeft;
      // Collapsing Split runs layout. Close the workspace before layout can
      // render the outgoing source over the active document.
      panel.hidden = true;
      problemsWanted = !problems.hidden;
      if(!problems.hidden)toggleProblems(false,false);
      renderedProblems=undefined;
      refreshProblems();
      if (expanded) setExpanded(false);
      foot.hidden=true;
      message.hidden=true;
      document.body.classList.remove('source-workspace-visible');
      restorePage();
    },
    reset(text,session) {
      // A collaborator may join while the entire draft is a single line.
      shared = session && {edit:session.edit,eol:session.eol ?? (text.includes('\r\n')?'\r\n':'\n')};
      if (!lifecycle.signal.aborted) { lastRendered = text; replace(text, true); }
    },
    select(from, to) {
      const offset = pos => value().slice(0,pos).replace(/\r\n?/g,'\n').length;
      view.dispatch({selection:{anchor:offset(from), head:offset(to)},scrollIntoView:true});
      focus();
    },
    refresh() {
      syncInterfaceLanguage();
      refresh();
    },
    relocalize() {
      syncInterfaceLanguage();
      updateZoomLabel();
      divider.setAttribute('aria-label',t('LaTeX / 预览','LaTeX / Preview'));
      previewControls.relocalize();
      if (!panel.hidden) refresh();
      else refreshProblems();
    },
    error(text) { message.textContent = text; },
  };
}
