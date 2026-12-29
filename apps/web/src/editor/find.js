import {placeWindowClose} from '../ui/window-controls.mjs';
import { t } from '../ui/i18n.mjs';
import { icon } from './icons.js';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

function makePattern(query, {matchCase = false, regex = false, sticky = false} = {}) {
  if (!query) return null;
  const source = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    return new RegExp(source, (sticky ? 'y' : 'g') + 'u' + (matchCase ? '' : 'i'));
  } catch {
    return null;
  }
}

const CAPTION_NODES = new Set(['documentImage', 'subfigures', 'table']);
function captionSource(node) {
  const attrs = node.attrs ?? {};
  if (typeof attrs.caption !== 'string' || !attrs.caption) return null;
  if (node.type.name === 'table') return attrs.caption;
  const enabled = attrs.captionEnabled ?? (attrs.caption !== null && attrs.caption !== undefined);
  return enabled ? attrs.caption : null;
}
function collectMatches(doc, query, options = {}) {
  const pattern = makePattern(query, options);
  if (!pattern) return [];
  const matches = [];
  doc.descendants((node, position) => {
    if (node.isTextblock) {
      const text = node.textBetween(0, node.content.size, '', '\uFFFC');
      for (const match of text.matchAll(pattern)) {
        if (!match[0]) continue;
        // textBetween uses the object replacement character for inline
        // atoms. A wildcard must never turn a formula or image into text.
        if(match[0].includes('\uFFFC')){
          let atom=false;
          node.nodesBetween(match.index,match.index+match[0].length,child=>{if(!child.isText)atom=true;});
          if(atom)continue;
        }
        const from = position + 1 + match.index;
        matches.push({from,to:from + match[0].length,text:match[0],match});
      }
      return false;
    }
    const caption = CAPTION_NODES.has(node.type.name) ? captionSource(node) : null;
    if (caption) {
      for (const match of caption.matchAll(pattern)) {
        if (!match[0]) continue;
        matches.push({from: position, to: position, text: match[0], match,
          caption: {position, kind: node.type.name, index: match.index}});
      }
    }
    return true;
  });
  return matches;
}
function matchKey(match) {
  return match.caption
    ? `caption:${match.caption.position}:${match.caption.index}:${match.text}`
    : `text:${match.from}:${match.to}`;
}
function captionReplacement(raw, matches, replacementText) {
  let text = raw;
  for (const match of [...matches].sort((a, b) => b.caption.index - a.caption.index)) {
    text = text.slice(0, match.caption.index) + replacementText(match) +
      text.slice(match.caption.index + match.text.length);
  }
  return text;
}

export function installDocumentFind(editor,{reveal,focusDocument,scroll,revealCaption,onShow}={}) {
  let query = '';
  let replacing = false;
  let activeFrom = -1;
  let activeKey = '';
  let resultStatus = '';
  let matchCase = false;
  let useRegex = false;
  const options = () => ({matchCase,regex:useRegex});
  const plugin = new Plugin({
    key: new PluginKey('lineaeFind'),
    view:()=>({
      update(view,previous){
        if(!query||replacing||view.state.doc===previous.doc||invalidPattern())return;
        // Edits outside the panel (including undo and document switches)
        // invalidate offsets. Refresh the count without moving the selection.
        const matches=collectMatches(view.state.doc,query,options());
        const {from,to}=view.state.selection;
        const index=matches.findIndex(m=>!m.caption&&m.from===from&&m.to===to);
        activeKey=index<0?'':matchKey(matches[index]);
        activeFrom=index<0?-1:from;
        resultStatus=matches.length?'':'none';
        status.textContent=matches.length?(index<0?String(matches.length):`${index+1} / ${matches.length}`):t('无匹配','No matches');
      },
    }),
    props: {
      decorations(state) {
        if (!query) return null;
        const matches = collectMatches(state.doc, query, options()).filter(match => !match.caption);
        return DecorationSet.create(state.doc, matches.map(match =>
          Decoration.inline(match.from, match.to, {
            class: match.from === activeFrom && match.from === state.selection.from && match.to === state.selection.to ? 'find-match find-current' : 'find-match',
          })));
      },
    },
  });
  editor.registerPlugin(plugin);
  const refresh = () => {
    if (editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta('lineaeFind', Date.now()));
  };
  const panel = document.createElement('form');
  panel.className = 'document-find';
  panel.setAttribute('role', 'search');
  panel.hidden = true;
  const top = document.createElement('div');
  top.className = 'document-find-top';
  const input = document.createElement('input');
  input.type = 'search';
  const status = document.createElement('output');
  status.setAttribute('aria-live', 'polite');
  const iconButton = iconName => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'document-find-button';
    button.append(icon(iconName));
    return button;
  };
  const next = iconButton('chevronDown');
  next.type = 'submit';
  const previous = iconButton('chevronUp');
  const close = iconButton('close');
  close.classList.add('document-find-close');
  const toggleRow = document.createElement('div');
  toggleRow.className = 'document-find-options';
  const caseButton = document.createElement('button');
  caseButton.type = 'button';
  caseButton.className = 'document-find-option';
  caseButton.dataset.findOption = 'case';
  caseButton.textContent = 'Aa';
  caseButton.setAttribute('aria-pressed', 'false');
  const regexButton = document.createElement('button');
  regexButton.type = 'button';
  regexButton.className = 'document-find-option';
  regexButton.dataset.findOption = 'regex';
  regexButton.textContent = '.*';
  regexButton.setAttribute('aria-pressed', 'false');
  toggleRow.append(caseButton,regexButton);
  const row = document.createElement('div');
  row.className = 'document-find-row';
  const replacement = document.createElement('input');
  replacement.type = 'search';
  const replace = iconButton('replace');
  replace.dataset.action = 'replace';
  const replaceAll = iconButton('replaceAll');
  replaceAll.dataset.action = 'replace-all';
  row.append(replacement, replace, replaceAll);
  top.append(input, toggleRow, status, previous, next, close);
  placeWindowClose(close);
  panel.append(top, row);
  document.body.append(panel);

  function invalidPattern() {
    return Boolean(query) && !makePattern(query, options());
  }

  function showInvalid() {
    activeFrom = -1;
    activeKey = '';
    resultStatus = 'invalid';
    status.textContent = t('正则表达式无效','Invalid regular expression');
    refresh();
  }

  function find(direction, restart = false, focusCaption = true) {
    query = input.value;
    if (!query) {
      activeFrom = -1;
      activeKey = '';
      resultStatus = '';
      status.textContent = '';
      refresh();
      return;
    }
    if (invalidPattern()) { showInvalid(); return; }
    const matches = collectMatches(editor.state.doc, query, options());
    if (!matches.length) {
      activeFrom = -1;
      activeKey = '';
      resultStatus = 'none';
      status.textContent = t('无匹配','No matches');
      refresh();
      return;
    }
    const { from, to } = editor.state.selection;
    const activeIndex = activeKey ? matches.findIndex(match => matchKey(match) === activeKey) : -1;
    let index;
    if (restart) index = 0;
    else if (direction > 0) index = activeIndex >= 0 ? activeIndex + 1 : matches.findIndex(match => match.from >= to);
    else index = activeIndex > 0 ? activeIndex - 1
      : activeIndex === 0 ? matches.length - 1
      : matches.findLastIndex(match => match.from <= from);
    if (index < 0 || index >= matches.length) index = direction > 0 ? 0 : matches.length - 1;
    const match = matches[index];
    activeKey = matchKey(match);
    activeFrom = match.caption ? -1 : match.from;
    resultStatus = '';
    if (match.caption) {
      editor.chain().setNodeSelection(match.caption.position).run();
      if (!revealCaption?.(match, {focus: focusCaption}) && !reveal?.(match)) scroll?.(match);
    } else {
      editor.chain().setTextSelection(match).scrollIntoView().run();
      // ProseMirror skips scrollIntoView while the find input owns the selection,
      // so the visible surface scrolls to the match explicitly.
      if (!reveal?.(match)) scroll?.(match);
    }
    refresh();
    status.textContent = `${index + 1} / ${matches.length}`;
  }

  function replacementText({match}) {
    const value=replacement.value;
    if(!useRegex||!value.includes('$'))return value;
    // Apply native substitution at the exact original offset, with the
    // surrounding text available to anchors, lookarounds and captures.
    const pattern=makePattern(query,{...options(),sticky:true});
    pattern.lastIndex=match.index;
    const result=match.input.replace(pattern,value);
    const tail=match.input.length-match.index-match[0].length;
    return result.slice(match.index,result.length-tail);
  }

  // Panel actions already navigate or report their own result.
  function dispatchReplacement(transaction) {
    replacing=true;
    try { editor.view.dispatch(transaction); }
    finally { replacing=false; }
  }

  function replaceCaptionMatch(match) {
    const node = editor.state.doc.nodeAt(match.caption.position);
    const raw = node && captionSource(node);
    if (!node || raw == null) return false;
    const text = raw.slice(0, match.caption.index) + replacementText(match) +
      raw.slice(match.caption.index + match.text.length);
    dispatchReplacement(editor.state.tr.setNodeMarkup(match.caption.position, undefined,
      {...node.attrs, caption: text, captionEnabled: true}));
    return true;
  }

  function replaceOne() {
    query = input.value;
    if (!query) return;
    if (invalidPattern()) { showInvalid(); return; }
    const matches = collectMatches(editor.state.doc, query, options());
    const current = activeKey && matches.find(match => matchKey(match) === activeKey);
    if (current?.caption) {
      replaceCaptionMatch(current);
      find(1);
      return;
    }
    const { from, to } = editor.state.selection;
    const selected=matches
      .find(match=>!match.caption&&match.from===from&&match.to===to);
    if(!selected){find(1);return;}
    dispatchReplacement(editor.state.tr.insertText(replacementText(selected),from,to));
    // Deletion can move an adjacent hit onto the deleted match's old key.
    activeKey='';
    find(1);
  }

  function replaceEvery() {
    query = input.value;
    if (!query) return;
    if (invalidPattern()) { showInvalid(); return; }
    const matches = collectMatches(editor.state.doc, query, options());
    if (!matches.length) {
      activeFrom = -1;
      activeKey = '';
      resultStatus = 'none';
      status.textContent = t('无匹配','No matches');
      refresh();
      return;
    }
    let transaction = editor.state.tr;
    const captionGroups = new Map();
    for (const match of matches) {
      if (!match.caption) continue;
      const group = captionGroups.get(match.caption.position) ?? [];
      group.push(match);
      captionGroups.set(match.caption.position, group);
    }
    for (const [position, group] of captionGroups) {
      const node = editor.state.doc.nodeAt(position);
      const raw = node && captionSource(node);
      if (!node || raw == null) continue;
      transaction = transaction.setNodeMarkup(position, undefined,
        {...node.attrs, caption: captionReplacement(raw, group, replacementText), captionEnabled: true});
    }
    for (const match of matches.filter(match => !match.caption).reverse()) {
      transaction = transaction.insertText(replacementText(match), match.from, match.to);
    }
    const before=editor.state.doc;
    dispatchReplacement(transaction);
    if(editor.state.doc===before&&!transaction.doc.eq(before))return;
    activeFrom = -1;
    activeKey = '';
    resultStatus = 'all';
    status.textContent = t('已全部替换','All replaced');
    refresh();
  }

  function dismiss(restoreFocus = true) {
    if (panel.hidden) return;
    panel.hidden = true;
    query = '';
    activeFrom = -1;
    activeKey = '';
    refresh();
    if (restoreFocus && !focusDocument?.()) editor.view.focus();
  }
  panel.addEventListener('submit', event => {
    event.preventDefault();
    if (document.activeElement === replacement) replaceOne();
    else find(1);
  });
  panel.addEventListener('keydown', event => {
    if(event.isComposing||event.keyCode===229)return;
    if (event.key === 'Escape') { event.preventDefault(); dismiss(); }
    if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); find(-1); }
  });
  input.addEventListener('input', () => find(1, true, false));
  replacement.addEventListener('keydown', event => {
    if(event.isComposing||event.keyCode===229)return;
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); replaceOne(); }
  });
  caseButton.addEventListener('click', () => {
    matchCase = !matchCase;
    caseButton.setAttribute('aria-pressed', String(matchCase));
    find(1, true, false);
  });
  regexButton.addEventListener('click', () => {
    useRegex = !useRegex;
    regexButton.setAttribute('aria-pressed', String(useRegex));
    find(1, true, false);
  });
  previous.addEventListener('click', () => find(-1));
  replace.addEventListener('click', replaceOne);
  replaceAll.addEventListener('click', replaceEvery);
  close.addEventListener('click', dismiss);
  function relocalize() {
    const findLabel = t('查找正文','Find in document');
    input.setAttribute('aria-label', findLabel);
    input.placeholder = findLabel;
    replacement.setAttribute('aria-label', t('替换为','Replace with'));
    replacement.placeholder = t('替换为','Replace with');
    const replaceLabel = t('替换','Replace');
    replace.title = replaceLabel;
    replace.setAttribute('aria-label', replaceLabel);
    const replaceAllLabel = t('全部替换','Replace all');
    replaceAll.title = replaceAllLabel;
    replaceAll.setAttribute('aria-label', replaceAllLabel);
    const previousLabel = t('上一处','Previous match');
    previous.title = previousLabel;
    previous.setAttribute('aria-label', previousLabel);
    const nextLabel = t('下一处','Next match');
    next.title = nextLabel;
    next.setAttribute('aria-label', nextLabel);
    const closeLabel = t('关闭查找','Close find');
    close.title = closeLabel;
    close.setAttribute('aria-label', closeLabel);
    const caseLabelText = t('区分大小写','Match case');
    const regexLabelText = t('使用正则表达式','Use regular expression');
    caseButton.title = caseLabelText;
    caseButton.setAttribute('aria-label', caseLabelText);
    regexButton.title = regexLabelText;
    regexButton.setAttribute('aria-label', regexLabelText);
    if (resultStatus === 'none') status.textContent = t('无匹配','No matches');
    else if (resultStatus === 'all') status.textContent = t('已全部替换','All replaced');
    else if (resultStatus === 'invalid') status.textContent = t('正则表达式无效','Invalid regular expression');
  }
  function show() {
    onShow?.();
    relocalize();
    panel.hidden = false;
    if(input.value&&!query)find(1,true,false);
    input.focus();
    input.select();
  }
  return { panel, show, hide:()=>dismiss(false), relocalize };
}
