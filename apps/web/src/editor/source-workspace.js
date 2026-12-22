import {createPreviewControls,labelSourceZoom} from './source-presentation.js';
import { Compartment, EditorState, Facet, RangeSet, StateField, Transaction } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, gutter, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentMore, indentLess, selectAll } from '@codemirror/commands';
import { acceptCompletion, startCompletion, nextSnippetField, prevSnippetField } from '@codemirror/autocomplete';
import { StreamLanguage, HighlightStyle, syntaxHighlighting, bracketMatching, indentOnInput } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { search, searchKeymap, openSearchPanel, closeSearchPanel } from '@codemirror/search';
import { tags } from '@lezer/highlight';
import { icon } from './icons.js';
import { t } from '../ui/i18n.mjs';
import { latexAssist, insertLatexSnippet, latexSyntaxDiagnostics } from './latex-assist.js';
import { undo, redo, undoDepth, redoDepth, isolateHistory } from '@codemirror/commands';
import { preserveSourceEndings, sourceEolExtensions, sourceWithEndings } from './source-eol-state.js';
import { clampFont, FONT_DEFAULT, FONT_MIN, FONT_MAX, installFontWheel } from './editor-font.mjs';
import {sourceDiagnostics} from './source-diagnostics.mjs';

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
function documentProblems(state) {
  const {doc}=state;
  const entries = sourceDiagnostics(doc.toString(),{suggestions:state.facet(showSuggestions),missingLyryxStyle:state.facet(missingStyle)})
    .concat(latexSyntaxDiagnostics(state)).sort((a,b)=>a.from-b.from);
  const lines = new Map();
  for (const entry of entries) {
    const from = doc.lineAt(entry.from).from;
    const line = lines.get(from) ?? [];
    line.push(entry);
    lines.set(from, line);
  }
  const markers = RangeSet.of([...lines].map(([from, line]) => new ProblemMarker(
    ['error','warning','info','suggestion'].find(severity=>line.some(entry=>entry.severity===severity)),
    line.map(entry => t(entry.detailZh??entry.detail,entry.detail)).join('\n'),
  ).range(from)), true);
  return {entries, markers};
}

const problemsState = StateField.define({
  create: documentProblems,
  update: (previous, tr) => tr.docChanged || tr.startState.facet(showSuggestions)!==tr.state.facet(showSuggestions) ||
    tr.startState.facet(missingStyle)!==tr.state.facet(missingStyle)
    ? documentProblems(tr.state) : previous,
  provide: field => EditorView.decorations.from(field, ({entries}) => Decoration.set(entries.map(entry =>
    Decoration.mark({class:'tex-problem-range', attributes:{'data-severity':entry.severity}}).range(entry.from,entry.to),
  ), true)),
});
const problemsGutter = gutter({
  class: 'cm-tex-problems',
  markers: view => view.state.field(problemsState).markers,
});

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

export function createSourceWorkspace({ page, render, metadata, previewRange, sourceRange, onChange = () => {}, onLayout = () => {}, onPreviewZoom = () => {}, getPreferences = () => null, onSourceFontChange = () => {}, onStatusChange = () => {}, onFind, missingLyryxStyle = () => false, configurableKeys = false }) {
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
  const problemsDock = element('div','tex-problems-dock');
  const dockToggle = element('button','tex-problems-toggle');
  const summary = element('button','document-status-problems');
  summary.hidden = problemsDock.hidden = true;
  for (const button of [summary,dockToggle]) {
    button.type = 'button';
    button.setAttribute('aria-controls',problems.id);
    button.setAttribute('aria-expanded','false');
    button.addEventListener('click',()=>toggleProblems(problemsDock.hidden));
  }
  dockToggle.append(icon('list'));
  const problemsTitle = element('h2', 'tex-problems-title');
  const problemsList = element('ul', 'tex-problems-list');
  problems.append(problemsTitle, problemsList);
  problemsDock.append(dockToggle,problems);
  problemsDock.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.stopPropagation();toggleProblems(false);}
  });
  code.append(codeEditor);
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
  let renderedProblems, problemsLanguage;
  const diagnostics = () => view?.state.field(problemsState, false)?.entries ?? null;
  function toggleProblems(open) {
    problemsDock.hidden=!open;
    for(const button of [summary,dockToggle])button.setAttribute('aria-expanded',String(open));
    if(open){
      renderedProblems=undefined;
      refreshProblems();
      (problemsList.querySelector('.tex-problem-jump') ?? dockToggle).focus();
    }else{
      problemsList.replaceChildren();
      if(!summary.hidden)summary.focus();
    }
  }
  function updatePackageProblems() {
    if(!view)return;
    const missing=missingLyryxStyle();
    if(view.state.facet(missingStyle)===missing)return;
    view.dispatch({effects:packages.reconfigure(missingStyle.of(missing))});
    refreshProblems();
  }
  function refreshProblems() {
    if(panel.hidden)return;
    const entries = diagnostics();
    const language = document.documentElement.lang;
    if (renderedProblems === entries && problemsLanguage === language) return;
    renderedProblems = entries;
    problemsLanguage = language;
    summary.hidden=false;
    code.toggleAttribute('data-has-problems',Boolean(entries?.length));
    const severityNames={error:t('错误','Error'),warning:t('警告','Warning'),info:t('信息','Info'),suggestion:t('建议','Suggestion')};
    const labels=[];
    const totals=[];
    for(const [severity,name] of Object.entries(severityNames)){
      const count=entries?.filter(entry=>entry.severity===severity).length ?? 0;
      if(!count)continue;
      const badge=element('span','tex-problem-count');
      badge.dataset.severity=severity;
      const formatted=count.toLocaleString(language||undefined);
      const label=name+' · '+formatted;
      labels.push(label);
      badge.title=label;
      badge.append(icon(severity),formatted);
      totals.push(badge);
    }
    const heading=t('问题','Problems');
    const emptyLabel=entries ? t('未发现问题','No problems found') : t('当前文件类型没有可用的诊断','No diagnostics available for this file type');
    summary.replaceChildren(entries && !entries.length ? heading+' 0' : heading,...totals);
    summary.title=heading+' · '+(labels.join(', ') || emptyLabel);
    summary.setAttribute('aria-label',summary.title);
    dockToggle.title=t('收起问题窗口','Close Problems');
    dockToggle.setAttribute('aria-label',dockToggle.title);
    if(problemsDock.hidden)return;
    const suggestionsCount = entries?.filter(entry => entry.severity === 'suggestion').length ?? 0;
    problemsTitle.textContent = heading + (suggestionsCount ? ' · ' + t(suggestionsCount+' 个建议', suggestionsCount+(suggestionsCount===1?' suggestion':' suggestions')) : '');
    problems.setAttribute('aria-label', problemsTitle.textContent);
    if(!entries?.length){
      const empty=element('li','tex-problems-empty');
      empty.textContent=emptyLabel;
      problemsList.replaceChildren(empty);
      return;
    }
    problemsList.replaceChildren(...(entries ?? []).map(entry => {
      const row = element('li', 'tex-problem');
      row.dataset.severity = entry.severity;
      const {number,from} = view.state.doc.lineAt(entry.from);
      const jump = element('button', 'tex-problem-jump');
      jump.type = 'button';
      const kind = severityNames[entry.severity];
      const location = element('span', 'tex-problem-location');
      location.textContent = kind + ' · ' + t('行','Ln') + ' ' + number + ':' + (entry.from - from + 1);
      jump.append(location, document.createTextNode(t(entry.messageZh??entry.message,entry.message) +
        (entry.environment?' · '+entry.environment:'')));
      jump.addEventListener('click', () => {
        if(previewOnly){previewOnly=false;layout();}
        view.dispatch({selection:{anchor:entry.from,head:entry.to},
          effects:EditorView.scrollIntoView(entry.from,{y:'center'})});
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
    }));
    view?.requestMeasure();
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
      page.inert = false;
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
        ...(/\.bib$/i.test(metadata().name) ? [] : [problemsState, problemsGutter]),
        lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), drawSelection(),
        EditorState.allowMultipleSelections.of(true), history(), search({top:true}),
        indentOnInput(), bracketMatching(), latex, syntaxHighlighting(highlight), latexAssist({configurableKeys}),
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
            refresh();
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
      refresh();
      updatePreview();
    },
    mountStatus({metrics,counts,notices}){counts.before(summary);metrics.append(foot);notices.append(message);},
    problemsDock,
    setPreviewZoom,
    get hidden() { return panel.hidden; },
    get split() { return expanded; },
    get previewHost() { return preview; },
    get composing() { return view?.composing ?? false; },
    get editorView() { return view; },
    updatePackageProblems,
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
    applyChanges(changes) {
      const current = value();
      const offset = n => current.slice(0,n).replace(/\r\n?/g,"\n").length;
      receiving = true;
      try { view.dispatch({changes:changes.map(c=>({from:offset(c.from),to:offset(c.to),insert:c.insert.replace(/\r\n?/g,"\n")})),annotations:isolateHistory.of("full"),userEvent:"input.rich"}); lastRendered = value(); }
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
      summary.hidden = true;
      if(!problemsDock.hidden)toggleProblems(false);
      renderedProblems=undefined;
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
    },
    error(text) { message.textContent = text; },
  };
}
