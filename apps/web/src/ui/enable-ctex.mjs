import { t } from './i18n.mjs';
import { analyzeCtexSource, hasHanDocumentText } from '../../latex/ctex-source.mjs';

// Derive the setting from the source so imports, edits and undo stay in sync.
export function installEnableCtex({ getSource, setEnabled }) {
  const input = document.createElement('input');
  input.id = 'enable-ctex';
  input.type = 'checkbox';

  function refresh() {
    if (!input.closest('dialog[open]')) return;
    const source = getSource();
    const { enabled, documentClass } = analyzeCtexSource(source);
    const needsCtex = enabled && hasHanDocumentText(source);
    input.checked = enabled;
    input.disabled = !documentClass || needsCtex;
    input.title = needsCtex ? t('文档包含中文时保留 CTeX', 'CTeX stays enabled while the document contains Chinese text') : '';
  }

  input.addEventListener('change', () => {
    setEnabled(input.checked);
    refresh();
  });

  return { input, refresh };
}
