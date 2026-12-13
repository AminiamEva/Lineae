import {placeWindowClose} from '../ui/window-controls.mjs';
import { t } from '../ui/i18n.mjs';
import { popIn } from '../ui/motion.mjs';
import { icon } from '../editor/icons.js';
import {documentLanguageSelect,templateEdition,templateLanguages} from '../ui/template-editions.mjs';
import { texTemplateCard } from '../ui/tex-templates.mjs';

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export function openAddFilesDialog({
  base = '',
  createTextFile,
  uploadFile,
  importUrl,
  createFromTemplate,
  templates = [],
} = {}) {
  return new Promise(resolve => {
    const backdrop = document.createElement('div');
    backdrop.className = 'add-files-overlay';
    const dialog = document.createElement('form');
    dialog.className = 'add-files-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');

    const head = document.createElement('div');
    head.className = 'add-files-head';
    const title = document.createElement('strong');
    title.className = 'add-files-title';
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'add-files-close';
    closeButton.textContent = '×';
    closeButton.dataset.addFilesClose = '';
    head.append(title, closeButton);
    placeWindowClose(closeButton);

    const body = document.createElement('div');
    body.className = 'add-files-body';
    const rail = document.createElement('div');
    rail.className = 'add-files-rail';
    rail.setAttribute('role', 'tablist');
    const panelHost = document.createElement('div');
    panelHost.className = 'add-files-panels';

    const panels = {};
    const tabs = {};
    let active = 'new';
    let selectedUpload = null;
    let busy = false;

    function makeTab(name, label, iconName) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'add-files-tab';
      button.dataset.addFilesTab = name;
      button.setAttribute('role', 'tab');
      button.append(icon(iconName));
      const text = document.createElement('span');
      text.textContent = label;
      button.append(text);
      button.addEventListener('click', () => selectTab(name));
      tabs[name] = button;
      rail.append(button);
      return button;
    }

    function makePanel(name) {
      const panel = document.createElement('section');
      panel.className = 'add-files-panel';
      panel.dataset.addFilesPanel = name;
      panel.setAttribute('role', 'tabpanel');
      panel.hidden = name !== active;
      panels[name] = panel;
      panelHost.append(panel);
      return panel;
    }

    const newTab = makeTab('new', t('新建文件', 'New file'), 'sourceFile');
    const uploadTab = makeTab('upload', t('上传', 'Upload'), 'upload');
    const urlTab = makeTab('url', t('从外部链接', 'From external URL'), 'link');
    const templateTab = makeTab('template', t('从 TeX 模板', 'From TeX template'), 'template');

    const newPanel = makePanel('new');
    const newLabel = document.createElement('label');
    newLabel.className = 'add-files-label';
    newLabel.textContent = t('文件名', 'File Name');
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'add-files-input';
    nameInput.value = 'name.tex';
    nameInput.autocomplete = 'off';
    nameInput.spellcheck = false;
    nameInput.dataset.addFileName = '';
    const newHelp = document.createElement('p');
    newHelp.className = 'add-files-help';
    newHelp.textContent = t(
      '您也可以创建 .bib 参考文献文件和 .md 笔记文件。',
      'You can also create files such as .bib for references and .md for notes.',
    );
    newPanel.append(newLabel, nameInput, newHelp);

    const uploadPanel = makePanel('upload');
    const uploadLabel = document.createElement('label');
    uploadLabel.className = 'add-files-drop';
    const uploadInput = document.createElement('input');
    uploadInput.type = 'file';
    uploadInput.hidden = true;
    const uploadIcon = icon('upload');
    uploadIcon.classList.add('add-files-drop-icon');
    const uploadText = document.createElement('span');
    uploadText.className = 'add-files-drop-text';
    uploadText.textContent = t('选择要上传到项目的文件', 'Choose a file to upload to this project');
    const uploadName = document.createElement('span');
    uploadName.className = 'add-files-drop-name';
    uploadLabel.append(uploadInput, uploadIcon, uploadText, uploadName);
    uploadInput.addEventListener('change', () => {
      selectedUpload = uploadInput.files?.[0] ?? null;
      uploadName.textContent = selectedUpload?.name ?? '';
      uploadLabel.classList.toggle('has-file', Boolean(selectedUpload));
      clearError();
      updateCreateState();
    });
    uploadPanel.append(uploadLabel);

    const urlPanel = makePanel('url');
    const urlLabel = document.createElement('label');
    urlLabel.className = 'add-files-label';
    urlLabel.textContent = t('文件链接', 'File URL');
    const urlInput = document.createElement('input');
    urlInput.type = 'url';
    urlInput.className = 'add-files-input';
    urlInput.placeholder = 'https://example.com/file.tex';
    urlInput.autocomplete = 'off';
    urlInput.spellcheck = false;
    const urlNameLabel = document.createElement('label');
    urlNameLabel.className = 'add-files-label';
    urlNameLabel.textContent = t('文件名（可选）', 'File name (optional)');
    const urlNameInput = document.createElement('input');
    urlNameInput.type = 'text';
    urlNameInput.className = 'add-files-input';
    urlNameInput.placeholder = 'downloaded.tex';
    urlNameInput.autocomplete = 'off';
    urlNameInput.spellcheck = false;
    const urlHelp = document.createElement('p');
    urlHelp.className = 'add-files-help';
    urlHelp.textContent = t(
      '从可直接访问的链接导入文件；留空文件名时会从链接中推断。',
      'Import a directly accessible file; the filename is inferred from the URL when left empty.',
    );
    urlPanel.append(urlLabel, urlInput, urlNameLabel, urlNameInput, urlHelp);

    const templatePanel = makePanel('template');
    const templateGrid = document.createElement('div');
    templateGrid.className = 'add-files-templates';
    let templateLanguage;
    if (!templates.length) {
      const empty = document.createElement('p');
      empty.className = 'add-files-empty';
      empty.textContent = t('暂无可用模板。', 'No templates are available.');
      templatePanel.append(empty);
    } else {
      const codes=[...new Set(templates.flatMap(templateLanguages))];
      templateLanguage=documentLanguageSelect(codes,templateEdition(templates[0]).language);
      const label=document.createElement('label');
      label.className='add-files-label';
      label.append(t('文档语言','Document language'),templateLanguage);
      const render=()=>templateGrid.replaceChildren(...templates.filter(template=>templateLanguages(template).includes(templateLanguage.value))
        .map(template=>texTemplateCard(template,submitTemplate,templateLanguage.value)));
      templateLanguage.onchange=render;
      render();
      templatePanel.append(label,templateGrid);
    }

    const error = document.createElement('p');
    error.className = 'add-files-error';
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const foot = document.createElement('div');
    foot.className = 'add-files-foot';
    const actions = document.createElement('div');
    actions.className = 'add-files-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'add-files-cancel';
    cancel.textContent = t('取消', 'Cancel');
    const create = document.createElement('button');
    create.type = 'submit';
    create.className = 'add-files-create';
    create.dataset.addFileCreate = '';
    create.textContent = t('创建', 'Create');
    actions.append(cancel, create);
    foot.append(error, actions);

    body.append(rail, panelHost);
    dialog.append(head, body, foot);
    backdrop.append(dialog);
    document.body.append(backdrop);

    function clearError() {
      error.hidden = true;
      error.textContent = '';
    }

    function showError(message) {
      error.textContent = message;
      error.hidden = !message;
    }

    function setBusy(value) {
      busy = value;
      dialog.setAttribute('aria-busy', String(value));
      create.disabled = value;
      cancel.disabled = value;
      for (const tab of Object.values(tabs)) tab.disabled = value;
      if (templateLanguage) templateLanguage.disabled = value;
      for (const card of templateGrid.children) card.disabled = value;
    }

    function updateCreateState() {
      const templateMode = active === 'template';
      create.hidden = templateMode;
      if (active === 'new') create.disabled = busy || !nameInput.value.trim();
      else if (active === 'upload') create.disabled = busy || !selectedUpload;
      else if (active === 'url') create.disabled = busy || !urlInput.value.trim();
      else create.disabled = true;
    }

    function selectTab(name) {
      if (busy || !panels[name]) return;
      active = name;
      for (const [key, tab] of Object.entries(tabs)) {
        tab.setAttribute('aria-selected', String(key === name));
        tab.tabIndex = key === name ? 0 : -1;
      }
      for (const [key, panel] of Object.entries(panels)) panel.hidden = key !== name;
      clearError();
      updateCreateState();
      if (name === 'new') {
        nameInput.focus();
        nameInput.select();
      } else if (name === 'url') {
        urlInput.focus();
      }
    }

    function finish(result) {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      resolve(result);
    }

    function close() {
      if (busy) return;
      finish(false);
    }

    const onKey = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };

    async function submit() {
      if (busy) return;
      clearError();
      if (active === 'new') {
        const name = nameInput.value.trim();
        if (!name) {
          showError(t('请输入文件名。', 'Enter a file name.'));
          return;
        }
        setBusy(true);
        try {
          await createTextFile(base, name);
          finish(true);
        } catch (failure) {
          setBusy(false);
          showError(failure?.message || t('无法创建文件', 'Unable to create the file'));
        }
      } else if (active === 'upload') {
        if (!selectedUpload) return;
        setBusy(true);
        try {
          await uploadFile(base, selectedUpload);
          finish(true);
        } catch (failure) {
          setBusy(false);
          showError(failure?.message || t('无法上传文件', 'Unable to upload the file'));
        }
      } else if (active === 'url') {
        const value = urlInput.value.trim();
        if (!value) {
          showError(t('请输入文件链接。', 'Enter a file URL.'));
          return;
        }
        setBusy(true);
        try {
          await importUrl(base, value, urlNameInput.value.trim());
          finish(true);
        } catch (failure) {
          setBusy(false);
          showError(failure?.message || t('无法从链接导入文件', 'Unable to import the file from the URL'));
        }
      }
    }

    async function submitTemplate(template,language) {
      if (busy) return;
      setBusy(true);
      clearError();
      try {
        await createFromTemplate(base, template,language);
        finish(true);
      } catch (failure) {
        setBusy(false);
        showError(failure?.message || t('无法导入模板', 'Unable to import the template'));
      }
    }

    dialog.addEventListener('submit', event => {
      event.preventDefault();
      submit();
    });
    cancel.addEventListener('click', close);
    closeButton.addEventListener('click', close);
    backdrop.addEventListener('pointerdown', event => {
      if (event.target === backdrop) close();
    });
    document.addEventListener('keydown', onKey, true);
    nameInput.addEventListener('input', updateCreateState);
    urlInput.addEventListener('input', updateCreateState);
    urlNameInput.addEventListener('input', () => clearError());

    title.textContent = t('添加文件', 'Add files');
    closeButton.setAttribute('aria-label', t('关闭', 'Close'));
    uploadInput.setAttribute('aria-label', t('选择要上传的文件', 'Choose a file to upload'));
    urlInput.setAttribute('aria-label', t('文件链接', 'File URL'));
    urlNameInput.setAttribute('aria-label', t('文件名（可选）', 'File name (optional)'));
    rail.setAttribute('aria-label', t('添加文件方式', 'Add file methods'));
    selectTab('new');
    popIn(dialog, { prefersReducedMotion: reducedMotion() });
    nameInput.focus();
    nameInput.select();
  });
}
