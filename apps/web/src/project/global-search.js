import {placeWindowClose} from '../ui/window-controls.mjs';
import { t } from '../ui/i18n.mjs';

const MAX_RESULTS = 500;
const escapeRegExp = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function makePattern(query, { matchCase = false, regex = false, wholeWord = false } = {}) {
  const source = regex ? query : escapeRegExp(query);
  const wrapped = wholeWord ? `(?<![\\p{L}\\p{N}\\p{M}_])(?:${source})(?![\\p{L}\\p{N}\\p{M}_])` : source;
  return new RegExp(wrapped, 'g' + 'u' + (matchCase ? '' : 'i'));
}

function* lineHits(line, pattern) {
  for (const match of line.matchAll(pattern)) {
    if (!match[0]) continue;
    yield { start: match.index, length: match[0].length };
  }
}

function appendHighlighted(container, text, start, length) {
  if (start > 0) container.append(text.slice(0, start));
  const mark = document.createElement('mark');
  mark.textContent = text.slice(start, start + length);
  container.append(mark);
  if (start + length < text.length) container.append(text.slice(start + length));
}

function displaySnippet(line, start, length) {
  const leading = /^\s*/.exec(line)?.[0].length ?? 0;
  if (start < leading) return { text: line, start, length };
  return { text: line.slice(leading), start: start - leading, length };
}

export function installGlobalSearch({ toggle, sessions, getProject, openFile, onShow, onHide }) {
  const panel = document.createElement('aside');
  panel.id = 'project-search';
  panel.hidden = true;
  panel.setAttribute('aria-label', t('搜索项目', 'Search project'));

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'project-search-close';
  closeButton.textContent = '×';

  const form = document.createElement('form');
  form.className = 'project-search-form';
  form.setAttribute('role', 'search');
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'project-search-input';
  input.autocomplete = 'off';
  input.spellcheck = false;
  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'project-search-submit';
  form.append(closeButton, input, submit);
  placeWindowClose(closeButton);

  const options = document.createElement('div');
  options.className = 'project-search-options';
  const option = (name, label) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'project-search-option';
    button.dataset.searchOption = name;
    button.textContent = label;
    button.setAttribute('aria-pressed', 'false');
    options.append(button);
    return button;
  };
  const caseButton = option('case', 'Aa');
  const regexButton = option('regex', '.*');
  const wordButton = option('word', 'W');

  const status = document.createElement('p');
  status.className = 'project-search-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const results = document.createElement('div');
  results.className = 'project-search-results';
  results.setAttribute('role', 'region');
  panel.append(form, options, status, results);
  document.body.append(panel);

  let currentQuery = '';
  let isOpen = false;
  let navigation = 0;
  let composing = false;
  toggle.setAttribute('aria-expanded', 'false');
  let matchCase = false;
  let regex = false;
  let wholeWord = false;

  const optionsState = () => ({ matchCase, regex, wholeWord });

  function sourceText() {
    const project = getProject();
    if (!project) return [{ project, fileId: null, path: t('当前文档', 'Current document'), text: sessions.text() }];
    return [...project.files.values()]
      .filter(file => typeof file.draft === 'string')
      .map(file => ({
        project, fileId: file.id,
        path: file.path,
        text: file.id === project.activeFileId ? sessions.text() : file.draft,
      }));
  }

  function clearResults() {
    currentQuery = '';
    results.replaceChildren();
    status.textContent = '';
  }

  function renderResultCount(total, files) {
    const count=total>MAX_RESULTS?`${MAX_RESULTS}+`:total;
    status.textContent = t(
      `${count} 个结果，${files} 个文件`,
      `${count} result${total === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}`,
    );
  }

  function renderGroups(groups, total) {
    results.replaceChildren();
    if (!currentQuery) {
      status.textContent = '';
      return;
    }
    if (!total) {
      status.textContent = t('无结果', 'No results');
      return;
    }
    renderResultCount(total, groups.length);
    for (const group of groups) {
      const section = document.createElement('section');
      section.className = 'project-search-group';
      const groupHead = document.createElement('div');
      groupHead.className = 'project-search-file';
      const fileName = document.createElement('span');
      fileName.className = 'project-search-path';
      fileName.textContent = group.path;
      fileName.title = group.path;
      const count = document.createElement('span');
      count.className = 'project-search-count';
      count.textContent = String(group.hits.length);
      groupHead.append(fileName, count);
      const list = document.createElement('ul');
      list.className = 'project-search-hits';
      for (const hit of group.hits) {
        const item = document.createElement('li');
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'project-search-hit';
        const lineNumber = document.createElement('span');
        lineNumber.className = 'project-search-line';
        lineNumber.textContent = String(hit.line);
        const lineText = document.createElement('span');
        lineText.className = 'project-search-text';
        const snippet = displaySnippet(hit.lineText, hit.start, hit.length);
        appendHighlighted(lineText, snippet.text, snippet.start, snippet.length);
        row.append(lineNumber, lineText);
        row.addEventListener('click', () => reveal(group, hit, row));
        item.append(row);
        list.append(item);
      }
      section.append(groupHead, list);
      results.append(section);
    }
  }

  async function reveal(group, hit, row) {
    const {project,fileId,path}=group;
    if(!isOpen || !results.contains(row))return;
    const id=++navigation;
    const matches=()=>project===getProject() && (fileId==null ||
      [...project.files.values()].some(file=>file.id===fileId && file.path===path && !file.missing));
    const current=()=>id===navigation && isOpen && results.contains(row) && matches();
    if(!matches()){runSearch();return;}
    if (fileId!=null) {
      try {
        if(await openFile(fileId)===false)return;
      } catch (error) {
        if(!current())return;
        status.textContent = error?.message || t('无法打开文件', 'Unable to open file');
        return;
      }
    }
    // File activation is asynchronous and may be refused by the explorer.
    // Never apply old coordinates to a new query, draft or file.
    if(!current()||group.fileId!=null&&project?.activeFileId!==group.fileId)return;
    if(sessions.text()!==group.text){runSearch();return;}
    document.dispatchEvent(new CustomEvent('lineae-search-reveal', {
      detail: { line: hit.line, start: hit.start, length: hit.length },
    }));
  }

  function runSearch() {
    const query = input.value;
    if (!query) {
      clearResults();
      return;
    }
    let pattern;
    try {
      pattern = makePattern(query, optionsState());
    } catch {
      currentQuery = query;
      results.replaceChildren();
      status.textContent = t('正则表达式无效', 'Invalid regular expression');
      return;
    }
    currentQuery = query;
    const groups = [];
    let total = 0;
    for (const source of sourceText()) {
      if (total > MAX_RESULTS) break;
      const hits = [];
      const lines = String(source.text ?? '').split(/\r\n|\r|\n/);
      for (let index = 0; index < lines.length && total <= MAX_RESULTS; index++) {
        const lineText = lines[index];
        for (const hit of lineHits(lineText, pattern)) {
          if (++total > MAX_RESULTS) break;
          hits.push({ line: index + 1, lineText, ...hit });
        }
      }
      if (hits.length) groups.push({ ...source, hits });
    }
    renderGroups(groups, total);
  }

  function setOpen(value, { restore = true } = {}) {
    if (value === isOpen) {
      if (value) { input.focus(); input.select(); }
      return;
    }
    isOpen = value;
    panel.hidden = !value;
    toggle.setAttribute('aria-expanded', String(value));
    document.body.classList.toggle('project-search-visible', value);
    if (value) {
      onShow?.();
      input.focus();
      input.select();
      if (currentQuery) runSearch();
    } else {
      composing = false;
      onHide?.(restore);
    }
  }

  function setOption(name, value) {
    if (name === 'case') matchCase = value;
    else if (name === 'regex') regex = value;
    else if (name === 'word') wholeWord = value;
    const button = name === 'case' ? caseButton : name === 'regex' ? regexButton : wordButton;
    button.setAttribute('aria-pressed', String(value));
    if (currentQuery) runSearch();
  }

  caseButton.addEventListener('click', () => setOption('case', !matchCase));
  regexButton.addEventListener('click', () => setOption('regex', !regex));
  wordButton.addEventListener('click', () => setOption('word', !wholeWord));
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!composing) runSearch();
  });
  input.addEventListener('input', () => {
    if (input.value!==currentQuery) clearResults();
  });
  closeButton.addEventListener('click', () => setOpen(false));
  panel.addEventListener('keydown', event => {
    if(event.defaultPrevented||event.isComposing||event.keyCode===229)return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggle.focus({preventScroll:true});
    }
  });
  toggle.addEventListener('click', () => setOpen(!isOpen));

  function relocalize() {
    panel.setAttribute('aria-label', t('搜索项目', 'Search project'));
    submit.textContent = t('搜索', 'Search');
    input.placeholder = t('搜索项目…', 'Search project…');
    input.setAttribute('aria-label', t('搜索项目', 'Search project'));
    closeButton.setAttribute('aria-label', t('关闭搜索', 'Close search'));
    caseButton.title = t('区分大小写', 'Match case');
    caseButton.setAttribute('aria-label', t('区分大小写', 'Match case'));
    regexButton.title = t('正则表达式', 'Regular expression');
    regexButton.setAttribute('aria-label', t('正则表达式', 'Regular expression'));
    wordButton.title = t('全词匹配', 'Whole words');
    wordButton.setAttribute('aria-label', t('全词匹配', 'Whole words'));
    toggle.title = t('搜索项目', 'Search project');
    toggle.setAttribute('aria-label', toggle.title);
    if (currentQuery) runSearch();
  }

  relocalize();
  return {
    panel,
    show: () => setOpen(true),
    hide: (restore = true) => setOpen(false, { restore }),
    isOpen: () => isOpen,
    relocalize,
  };
}
