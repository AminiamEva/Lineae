import {engineFields} from './engine-panel.js';
import {t} from './i18n.mjs';
import {mergeConfig,parseYaml,toYaml} from '../editor/config.mjs';
import {createShortcutSettings} from './settings-shortcuts.js';
import {MARGIN_PRESETS} from '../../latex/geometry.mjs';
import {settingsProposal,layoutProposal} from './settings-values.mjs';

const LABELS = {
  typesetting:['排版','Typesetting'], defaultEngine:['全局默认引擎','Global default engine'],
  interface:['界面','Appearance'], editing:['编辑','Editing'], keybindings:['快捷键','Keyboard shortcuts'],
  language:['语言','Language'], theme:['主题','Theme'], zoom:['页面缩放 (%)','Page zoom (%)'],
  webFullWidthToolbar:['网页工具栏使用全部可用宽度','Use full web toolbar width'],
  desktopFullWidthToolbar:['桌面工具栏使用全部可用宽度','Use full desktop toolbar width'],
  desktopTitlebarExtraHeight:['桌面标题栏额外高度 (px)','Extra desktop title bar height (px)'],
  desktopToolbarCornerRadius:['桌面工具栏圆角 (px)','Desktop toolbar corner radius (px)'],
  documentScrollbarWidth:['文档滚动条宽度 (px)','Document scrollbar width (px)'],
  startPageLayout:['开始页布局','Start page layout'], startPageMotion:['开始页动画','Start page animation'],
  linkedWordOutlines:['Beta 中框选对应词并按词删除','Outline matching words and delete by word in Beta'],
  hidePageMargins:['折叠页间空白','Hide space between pages'],
  sourceFontSize:['源码字号 (px)','Source font size (px)'], toolbarAutoHide:['Document 自动折叠功能区','Auto-hide toolbar in Document'],
  sourceToolbarAutoHide:['代码界面自动折叠功能区','Auto-hide toolbar in Source and Split'],
  zoomOnCtrlWheel:['Ctrl+滚轮缩放','Ctrl+wheel zoom'], continuedTables:['跨页重复表头','Repeat table headers'],
  formattingMarks:['非打印标记','Formatting marks'], caretMotion:['光标和选区动画','Caret and selection animation'],
  suggestions:['显示建议','Show suggestions'],
  toolbar:['文件工具栏入口','File toolbar actions'], smartFences:['括号自动配对','Pair delimiters'],
  codeBlockAssistance:['代码块编辑辅助','Code block editing assistance'],
  autoReplaceLigatures:['自动替换连字','Replace ligatures'], indentOnSave:['保存时缩进','Indent on save'],
  ligatures:['连字规则','Ligature rules'], chordTimeoutMs:['组合快捷键等待时间 (ms)','Shortcut chord timeout (ms)'],
  sidebar:['侧栏分区','Sidebar sections'], files:['文件树','File tree'], includes:['文件引用','File includes'],
  outline:['大纲','Outline'], citations:['文献','Citations'], global:['全局','Global'], editor:['编辑器','Editor'],
  paragraph:['段落','Paragraph'], table:['表格','Table'], math:['公式','Math'],
  source:['源码','Source'], system:['剪贴板','Clipboard'],
};
const labelFor = key => LABELS[key] ? t(...LABELS[key]) : key;
function labeledRow(name, control) {
  const row = document.createElement('label');
  row.className = 'setting-row';
  const label = document.createElement('span');
  label.textContent = name;
  control.setAttribute('aria-label',name);
  row.append(label,control);
  return row;
}
function selectFrom(entries) {
  const control = document.createElement('select');
  for (const [value,label] of entries) control.append(new Option(label,value));
  return control;
}
function section(name) {
  const details = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = name;
  details.open = true;
  details.append(heading);
  return details;
}

export function installSettingsPanel({config,isMac,isWindows,ctexControl,shortcutPriority,onApply,onImport,onExport,getDocument,applyDocument,getEngine,applyEngine,onClose}) {
  const dialog = document.createElement('dialog');
  dialog.id = 'settings-panel';
  dialog.className = 'settings-panel';
  const heading = document.createElement('h2');
  heading.id = 'settings-title';
  dialog.setAttribute('aria-labelledby',heading.id);
  const form = document.createElement('form');
  const workspace = document.createElement('div');
  workspace.className = 'settings-workspace';
  const navigation = document.createElement('nav');
  navigation.className = 'settings-nav';
  const fields = document.createElement('div');
  fields.className = 'settings-fields';
  const footer = document.createElement('div');
  footer.className = 'settings-footer';
  const error = document.createElement('p');
  error.setAttribute('role','alert');
  const actions = document.createElement('div');
  actions.className = 'settings-actions';
  let destinations = [];
  function select(target) {
    for (const {group,button} of destinations) button.setAttribute('aria-current',String(group===target));
  }
  fields.addEventListener('scroll',() => {
    const cursor = fields.scrollTop + 18;
    const bottom = fields.scrollHeight > fields.clientHeight &&
      fields.scrollTop + fields.clientHeight >= fields.scrollHeight - 2;
    const match = bottom ? destinations.at(-1) : destinations.findLast(({group})=>group.offsetTop<=cursor);
    select((match ?? destinations[0])?.group);
  });
  const makeButton = (id,type,action) => {
    const button = document.createElement('button');
    button.id = id;
    button.type = type;
    button.dataset.uiControl = 'button';
    if (action) button.addEventListener('click',action);
    actions.append(button);
    return button;
  };
  const importButton = makeButton('settings-import','button',onImport);
  const exportButton = makeButton('settings-export','button',onExport);
  function close() {
    dialog.close();
    onClose();
  }
  dialog.addEventListener('cancel',event=>{event.preventDefault(); close();});
  dialog.addEventListener('wheel',event=>{
    if (Math.abs(event.deltaX)>Math.abs(event.deltaY)) event.preventDefault();
  },{passive:false});
  const closeButton = makeButton('settings-close','button',close);
  const applyButton = makeButton('settings-apply','submit');
  applyButton.dataset.uiPrimary = '';
  workspace.append(navigation,fields);
  footer.append(error,actions);
  form.append(workspace,footer);
  dialog.append(heading,form);
  document.body.append(dialog);
  let engine;
  let controls = [];
  let layoutControls = null;
  let originalLayout = null;
  let yaml;
  let yamlChanged = false;
  let shortcuts;
  function proposal() {
    const base = yamlChanged ? parseYaml(yaml.value) : settingsProposal(config.value,controls);
    return mergeConfig(base,{keybindings:shortcuts.patch});
  }

  function inputFor(path, value) {
    const id = path.join('.');
    let control;
    if (id === 'interface.language') control = selectFrom([
      ['auto',t('跟随系统','System')],['en','English'],['zh-CN','简体中文'],['zh-Hant','繁體中文'],
    ]);
    else if (id === 'typesetting.defaultEngine') control = selectFrom([['lualatex','LuaLaTeX'],['xelatex','XeLaTeX'],['pdflatex','pdfLaTeX']]);
    else if (id === 'interface.startPageLayout') control = selectFrom([['auto',t('跟随平台','Platform default')],['window',t('居中窗口','Centered window')],['full',t('全窗口','Full window')]]);
    else if (id === 'interface.theme') control = selectFrom([
      ['system',t('跟随系统','System')],['light',t('浅色','Light')],['dark',t('深色','Dark')],
    ]);
    else {
      control = document.createElement('input');
      control.type = typeof value === 'boolean' ? 'checkbox' : typeof value === 'number' ? 'number' : 'text';
    }
    if (typeof value === 'boolean') control.checked = value;
    else control.value = typeof value === 'string' || typeof value === 'number' ? value : JSON.stringify(value);
    control.dataset.setting = id;
    controls.push({input:control,path,value});
    return control;
  }
  function configFields(mapping, parent, path = []) {
    for (const [key,value] of Object.entries(mapping)) {
      if (!path.length && key === 'version') continue;
      const currentPath = [...path,key];
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const group = section(labelFor(key));
        group.dataset.settingsGroup = currentPath.join('.');
        if (key === 'keybindings' && !path.length) {
          group.append(shortcutPriority.button,shortcutPriority.message,
            labeledRow(labelFor('chordTimeoutMs'),inputFor([...currentPath,'chordTimeoutMs'],value.chordTimeoutMs)),
            ...shortcuts.sections);
          parent.append(group);
          continue;
        }
        configFields(value,group,currentPath);
        if (group.dataset.settingsGroup === 'typesetting') {
          engine = engineFields(group,group.querySelector('[data-setting="typesetting.defaultEngine"]'),getEngine);
          group.querySelector('summary').after(labeledRow(t('CTeX 中文排版','CTeX Chinese typesetting'),ctexControl.input));
        }
        parent.append(group);
      } else parent.append(labeledRow(labelFor(key),inputFor(currentPath,value)));
    }
  }
  function documentFields(layout) {
    layoutControls = {};
    const group = section(t('当前文档：页面布局','Current document: page layout'));
    const preset = selectFrom([
      ['normal',t('常规','Normal')],['narrow',t('窄','Narrow')],['wide',t('宽','Wide')],['custom',t('自定义','Custom')],
    ]);
    preset.dataset.documentSetting = 'marginPreset';
    preset.value = Object.keys(MARGIN_PRESETS).find(key => Object.values(layout.margins).every(value => value === MARGIN_PRESETS[key])) ?? 'custom';
    group.append(labeledRow(t('页边距','Margins'),preset));
    const rows = [
      ['paper',t('纸张','Paper'),selectFrom(['a3','a4','a5','letter','legal'].map(value => [value,value.toUpperCase()]))],
      ['orientation',t('方向','Orientation'),selectFrom([['portrait',t('纵向','Portrait')],['landscape',t('横向','Landscape')]])],
    ];
    for (const [side,zh] of [['top','上边距'],['right','右边距'],['bottom','下边距'],['left','左边距']]) {
      const input = document.createElement('input');
      input.type = 'text';
      input.addEventListener('input',() => { preset.value = 'custom'; });
      rows.push([side,t(zh,side + ' margin'),input]);
    }
    for (const [key,label,control] of rows) {
      control.dataset.documentSetting = key;
      control.value = layout[key] ?? layout.margins[key];
      layoutControls[key] = control;
      group.append(labeledRow(label,control));
    }
    preset.addEventListener('change',() => {
      const margin = MARGIN_PRESETS[preset.value];
      if (margin) for (const side of ['top','right','bottom','left']) layoutControls[side].value = margin;
    });
    fields.append(group);
  }
  function render() {
    const scroll = dialog.open ? fields.scrollTop : 0;
    heading.textContent = t('设置','Settings');
    importButton.textContent = t('导入 YAML','Import YAML');
    exportButton.textContent = t('导出 YAML','Export YAML');
    closeButton.textContent = t('关闭','Close');
    applyButton.textContent = t('应用','Apply');
    controls = [];
    fields.replaceChildren();
    error.textContent = '';
    navigation.setAttribute('aria-label',t('设置分类','Settings categories'));
    shortcuts = createShortcutSettings(config.value.keybindings,{
      isMac,isWindows,scopeLabel:labelFor,
      onChange() { if (!yamlChanged) yaml.value = toYaml(proposal()); },
    });
    configFields(config.value,fields);
    ctexControl.refresh();
    originalLayout = getDocument?.() ?? null;
    layoutControls = null;
    if (originalLayout) documentFields(originalLayout);
    const advanced = section(t('高级 YAML','Advanced YAML'));
    yaml = document.createElement('textarea');
    yaml.dataset.settingsYaml = '';
    yaml.rows = 16;
    yaml.value = config.exportYaml();
    yamlChanged = false;
    yaml.addEventListener('input',() => { yamlChanged = true; });
    advanced.append(yaml);
    fields.append(advanced);
    destinations = [...fields.children].map((group,index) => {
      group.id = 'settings-section-' + (group.dataset.settingsGroup ?? index);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = group.querySelector('summary').textContent;
      button.setAttribute('aria-controls',group.id);
      button.onclick = () => {
        group.open = true;
        fields.scrollTop = group.offsetTop - 10;
        select(group);
      };
      return {group,button};
    });
    navigation.replaceChildren(...destinations.map(item=>item.button));
    fields.scrollTop = scroll;
    select(destinations.findLast(({group})=>group.offsetTop<=scroll+18)?.group ?? destinations[0]?.group);
  }
  form.addEventListener('submit',event => {
    event.preventDefault();
    try {
      if (!shortcuts.commit()) return;
      const layout = layoutProposal(originalLayout,layoutControls);
      const profile = toYaml(proposal());
      const configChanged = yamlChanged || profile !== toYaml(config.value);
      if (configChanged) config.importYaml(profile);
      if (engine.choice !== undefined) applyEngine(engine.choice);
      if (layout) applyDocument(layout);
      if (configChanged) onApply();
      render();
    } catch (failure) { error.textContent = failure.message; }
  });
  dialog.addEventListener('click',event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
  });
  return {
    dialog,
    refreshEngine() { if (dialog.open) engine.update(); },
    show() {
      render();
      if (!dialog.open) {
        dialog.showModal();
        ctexControl.refresh();
      }
    },
    relocalize() { if (dialog.open) render(); },
  };
}
