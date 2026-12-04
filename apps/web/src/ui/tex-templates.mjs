import { t } from './i18n.mjs';

/**
 * Templates shared by the Start page and Add files dialog.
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
      cover: 'assets/templates/report-xetex.png',
      loadSource: () => readTemplate('templates/bare-report-xetex.tex'),
    },
    {
      id: 'book-xetex',
      name: { zh: '书籍模板（XeLaTeX）', en: 'Book (XeLaTeX)' },
      filename: 'book.tex',
      cover: 'assets/templates/book-xetex.png',
      loadSource: () => readTemplate('templates/bare-book-xetex.tex'),
    },
  ];
}

export function texTemplateCard(template, select) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'tex-template';
  card.dataset.templateId = template.id;
  const cover = document.createElement('img');
  cover.className = 'tex-template-cover';
  cover.src = template.cover;
  cover.alt = '';
  const name = document.createElement('span');
  name.className = 'tex-template-name';
  name.textContent = t(template.name.zh, template.name.en);
  card.append(cover, name);
  card.addEventListener('click', () => select(template));
  return card;
}
