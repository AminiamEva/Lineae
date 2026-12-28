import {compileKeybindings, recordedShortcutStroke, shortcutConflicts, shortcutSequence} from '../editor/keybindings.mjs';
import {button, element} from './module-controls.mjs';
import {t} from './i18n.mjs';

const commandNames = {
  literalBacktick:['输入 TeX 左引号（反引号）','Insert TeX opening quote (backtick)'],
  save:['保存','Save'], saveAll:['保存整个工程','Save all project files'],
  saveAs:['另存为','Save as'], open:['打开文件','Open file'], browse:['浏览文件','Browse files'],
  openProject:['打开工程','Open project'], newProject:['新建工程','New project'],
  closeProject:['关闭工程','Close project'], refreshProject:['刷新文件树','Refresh project files'],
  searchProject:['搜索工程','Search project'], toggleFiles:['显示文件树','Toggle file tree'],
  editProjectIncludes:['管理文件引用','Manage included files'], showOutline:['显示文档大纲','Show document outline'],
  managePackages:['管理宏包','Manage packages'], manageDefinitions:['管理定义','Manage definitions'],
  manageBibliography:['管理文献','Manage bibliography'], clearFormatting:['清除格式','Clear formatting'],
  toggleSmallCaps:['小型大写字母','Toggle small caps'], insertDisplayMath:['插入独立公式','Insert display math'],
  insertInlineMath:['插入行内公式','Insert inline math'], find:['查找','Find'],
  replace:['替换','Replace'], undo:['撤销','Undo'], redo:['重做','Redo'],
  settings:['打开设置','Open settings'], newDocument:['新建文档','New document'],
  closeDocument:['关闭文档','Close document'], documentMode:['正文模式','Document mode'],
  sourceMode:['源码模式','Source mode'], splitMode:['分栏模式','Split mode'],
  toggleProblems:['问题面板','Problems panel'], nextProblem:['下一处问题','Next problem'],
  previousProblem:['上一处问题','Previous problem'],
};
function commandLabel(command) {
  const label = commandNames[command];
  return label ? t(...label) : command[0].toUpperCase() + command.slice(1).replace(/[A-Z]/g, match => ' ' + match.toLowerCase());
}

const keyLabels = {
  backtick:['\u0060','Backtick'], minus:['−','Minus'], equal:['=','Equals'], plus:['+','Plus'],
  arrowup:['↑','Up Arrow'], arrowdown:['↓','Down Arrow'], arrowleft:['←','Left Arrow'], arrowright:['→','Right Arrow'],
  enter:['Enter','Enter'], escape:['Esc','Escape'], space:['Space','Space'], tab:['Tab','Tab'],
  delete:['Del','Delete'], backspace:['Backspace','Backspace'], pageup:['Pg Up','Page Up'], pagedown:['Pg Dn','Page Down'],
  home:['Home','Home'], end:['End','End'],
};
const macKeys = {
  ctrl:['⌃','Control'], alt:['⌥','Option'], shift:['⇧','Shift'], meta:['⌘','Command'],
  enter:['⏎','Return'], escape:['⎋','Escape'], tab:['⇥','Tab'], backspace:['⌫','Delete'], delete:['⌦','Forward Delete'],
};
const systemKeys = {ctrl:['Ctrl','Control'], alt:['Alt','Alt'], shift:['Shift','Shift']};

function keycaps(sequence, isMac, isWindows) {
  const caps = element('span','shortcut-keys');
  const groups = [sequence.first, sequence.second].filter(Boolean);
  const names = [];
  for (const [index, stroke] of groups.entries()) {
    if (index) caps.append(element('span','shortcut-then','›'));
    const group = element('span','shortcut-stroke');
    const parts = stroke.split('+');
    for (const key of parts) {
      const [visible, spoken] = (isMac ? macKeys[key] : systemKeys[key]) ??
        (key === 'meta' ? (isWindows ? ['Win','Windows'] : ['Super','Super']) : keyLabels[key]) ??
        [key.toUpperCase(),key.toUpperCase()];
      const cap = element('kbd','',visible);
      cap.title = spoken;
      group.append(cap);
      names.push(spoken);
    }
    if (!index && groups.length > 1) names.push(t('随后','then'));
    caps.append(group);
  }
  caps.ariaHidden = 'true';
  return {caps, label:names.join(' ')};
}

const asList = value => value === null ? [] : Array.isArray(value) ? value : [value];

export function createShortcutSettings(config, {isMac, isWindows, scopeLabel, onChange}) {
  const working = structuredClone(config);
  const patch = {};
  let recording;
  const format = sequence => keycaps(sequence, isMac, isWindows);

  function update(row, shortcuts) {
    const value = shortcuts.length > 1 ? shortcuts : shortcuts[0] ?? null;
    working[row.scope][row.command] = value;
    (patch[row.scope] ??= {})[row.command] = value;
    onChange();
  }

  function stop(focus = false) {
    if (!recording) return;
    const {row, id} = recording;
    recording = null;
    render(row);
    if (focus) (Array.from(row.controls.querySelectorAll('[data-binding-id]')).find(item => item.dataset.bindingId === id) ??
      row.controls.querySelector('[data-shortcut-add]'))?.focus();
  }

  function start(row, id, originals) {
    stop();
    const remaining = asList(working[row.scope][row.command]).filter(shortcut => !originals.includes(shortcut));
    const lookup = {...working, [row.scope]:{...working[row.scope], [row.command]:remaining}};
    const bindings = compileKeybindings(lookup,{isMac});
    const strokes = [];
    const prompt = t('按下快捷键','Press shortcut');
    const capture = button(prompt);
    capture.className = 'shortcut-capture';
    capture.dataset.shortcutCapture = '';
    capture.setAttribute('aria-label',row.label + ' · ' + prompt);
    const status = element('span','shortcut-status');
    status.id = row.id + '-message';
    status.setAttribute('role','status');
    capture.setAttribute('aria-describedby',status.id);
    const apply = () => {
      if (keep.disabled) return false;
      update(row,[...remaining,strokes.join(' ')]);
      stop(true);
      return true;
    };
    const keep = button(t('使用快捷键','Use shortcut'),apply,{glyph:'check',iconOnly:true});
    const cancel = button(t('取消录制','Cancel recording'),()=>stop(true),{glyph:'close',iconOnly:true});
    keep.disabled = true;
    row.controls.replaceChildren(capture,keep,cancel,status);
    recording = {row,id,apply,capture,strokes};

    function showCandidate() {
      const sequence = shortcutSequence(strokes.join(' '),isMac);
      const {caps,label} = format(sequence);
      capture.replaceChildren(caps);
      capture.setAttribute('aria-label',row.label + ' · ' + label);
      const {conflict,shared} = shortcutConflicts(bindings,row.scope,sequence);
      keep.disabled = Boolean(conflict);
      capture.setAttribute('aria-invalid',String(Boolean(conflict)));
      status.dataset.conflict = String(Boolean(conflict));
      if (conflict) status.textContent = t('与“','Conflicts with ') + commandLabel(conflict.command) + t('”冲突','');
      else if (shared.length) {
        const names = [...new Set(shared.map(entry => commandLabel(entry.command) + ' · ' + scopeLabel(entry.scope)))];
        status.textContent = t('也用于','Also assigned to') + ' ' + names.join(t('、',', '));
      } else status.textContent = t('可继续录制第二段，或按 Enter 确认','Add another stroke or press Enter to keep');
    }

    capture.addEventListener('keydown',event => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
          event.key === 'Tab' && strokes.length && !event.ctrlKey && !event.altKey && !event.metaKey) return;
      const prefix = strokes.length === 1 ? strokes[0] : null;
      const stroke = recordedShortcutStroke(event,isMac,prefix);
      event.preventDefault();
      event.stopPropagation();
      const plain = !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;
      if (plain && event.key === 'Escape') { stop(true); return; }
      if (plain && event.key === 'Enter' && strokes.length) { apply(); return; }
      if (!stroke || prefix && stroke === 'escape') return;
      if (!prefix) strokes.length = 0;
      strokes.push(stroke);
      showCandidate();
    });
    capture.focus();
  }

  function render(row) {
    const groups = new Map();
    for (const shortcut of asList(working[row.scope][row.command])) {
      const sequence = shortcutSequence(shortcut,isMac);
      const id = sequence.first + ' ' + (sequence.second ?? '');
      if (groups.has(id)) groups.get(id).values.push(shortcut);
      else groups.set(id,{sequence,values:[shortcut]});
    }
    const list = element('span','shortcut-values');
    for (const [id,{sequence,values}] of groups) {
      const {caps,label} = format(sequence);
      const alias = element('span','shortcut-alias');
      if (list.childElementCount) {
        const separator = element('span','shortcut-separator','/');
        separator.ariaHidden = 'true';
        alias.append(separator);
      }
      const option = element('span','shortcut-option');
      const control = button('',()=>start(row,id,values),{quiet:true});
      control.dataset.bindingId = id;
      control.dataset.shortcutEdit = '';
      control.ariaLabel = t('修改快捷键','Edit shortcut') + ' · ' + row.label + ' · ' + label;
      control.append(caps);
      const remove = button(t('移除此快捷键','Remove shortcut'),()=>{
        stop();
        update(row,asList(working[row.scope][row.command]).filter(shortcut=>!values.includes(shortcut)));
        render(row);
        row.controls.querySelector('[data-shortcut-add]').focus();
      },{glyph:'close',iconOnly:true});
      remove.className = 'shortcut-remove';
      remove.ariaLabel = t('移除此快捷键','Remove shortcut') + ' · ' + row.label + ' · ' + label;
      option.append(control,remove);
      alias.append(option);
      list.append(alias);
    }
    const add = button(t('添加快捷键','Add shortcut'),()=>start(row,'',[]),{glyph:'add',iconOnly:true});
    add.dataset.bindingId = '';
    add.dataset.shortcutAdd = '';
    add.ariaLabel = t('添加快捷键','Add shortcut') + ' · ' + row.label;
    row.controls.replaceChildren(list,add);
  }

  const sections = Object.entries(working).filter(([scope])=>scope!=='chordTimeoutMs').map(([scope,commands]) => {
    const group = element('details','shortcut-scope');
    group.open = true;
    group.dataset.settingsGroup = 'keybindings.' + scope;
    group.append(element('summary','',scopeLabel(scope)));
    for (const command of Object.keys(commands)) {
      const label = commandLabel(command);
      const controls = element('div','shortcut-controls');
      controls.toggleAttribute('data-mac-shortcuts',isMac);
      const root = element('div','shortcut-row');
      const id = 'shortcut-' + scope + '-' + command;
      root.dataset.setting = 'keybindings.' + scope + '.' + command;
      root.append(element('span','shortcut-name',label),controls);
      group.append(root);
      render({id,scope,command,label,controls});
    }
    return group;
  });

  return {sections,patch,commit() {
    if (!recording) return true;
    if (!recording.strokes.length) { stop(); return true; }
    if (recording.apply()) return true;
    recording.capture.focus();
    return false;
  }};
}
