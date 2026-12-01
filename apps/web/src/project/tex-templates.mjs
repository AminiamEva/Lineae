import { t } from '../ui/i18n.mjs';

/**
 * Project templates shown in the Add files dialog.
 * @typedef {object} TexTemplate
 * @property {string} id
 * @property {{zh:string,en:string}} name
 * @property {string} filename
 * @property {string} cover
 * @property {()=>Promise<string>} loadSource
 */

async function readTemplate(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(t('无法读取模板', 'Unable to load the template') + ` (${response.status})`);
  return response.text();
}

/** @returns {TexTemplate[]} */
export function listTexTemplates() {
  return [
    {
      id: 'report-xetex',
      name: { zh: '报告模板（XeLaTeX）', en: 'Report (XeLaTeX)' },
      filename: 'report.tex',
      cover: 'assets/templates/report-xetex.svg',
      loadSource: () => readTemplate('templates/bare-report-xetex.tex'),
    },
    {
      id: 'book-xetex',
      name: { zh: '书籍模板（XeLaTeX）', en: 'Book (XeLaTeX)' },
      filename: 'book.tex',
      cover: 'assets/templates/book-xetex.svg',
      loadSource: () => readTemplate('templates/bare-book-xetex.tex'),
    },
  ];
}
