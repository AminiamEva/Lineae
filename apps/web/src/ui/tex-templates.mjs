import { t } from './i18n.mjs';

/**
 * Templates shared by the Start page and Add files dialog.
 * @typedef {object} TexTemplate
 * @property {string} id
 * @property {{zh:string,en:string}} name
 * @property {string} category
 * @property {string} subcategory
 * @property {string[]} scenes
 * @property {'a4'|'a5'|'letter'|'custom'|'default'} paper
 * @property {'single'|'double'|'landscape'} layout
 * @property {{zh:string,en:string}} [warning]
 * @property {string[]} tags
 * @property {string} language
 * @property {string} engine
 * @property {{zh:string,en:string}} description
 * @property {{zh:string,en:string}} editingNote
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
      category: 'reports',
      subcategory: 'general-reports',
      scenes: ['university', 'business', 'engineering'],
      paper: 'default',
      layout: 'single',
      tags: ['实验报告', '课程报告', '摘要', '占位图', 'lab report', 'course report', 'abstract', 'figure', '报告', '英文', 'XeLaTeX', '英文报告', 'report'],
      language: 'en',
      engine: 'xelatex',
      description: { zh: '含摘要、目录、章节、占位图和参考文献的英文报告。', en: 'English report with an abstract, table of contents, chapters, a figure placeholder and references.' },
      editingNote: { zh: '目录和交叉引用由 XeLaTeX 编译生成。', en: 'XeLaTeX generates the table of contents and cross-references.' },
      filename: 'report.tex',
      cover: 'assets/templates/report-xetex.png',
      loadSource: () => readTemplate('templates/bare-report-xetex.tex'),
    },
    {
      id: 'book-xetex',
      name: { zh: '书籍模板（XeLaTeX）', en: 'Book (XeLaTeX)' },
      category: 'books',
      subcategory: 'general-manuscripts',
      scenes: ['publishing', 'university'],
      paper: 'default',
      layout: 'single',
      tags: ['书稿', '书籍排版', '序言', '附录', 'manuscript', 'book layout', 'preface', 'appendix', '书籍', '英文', 'XeLaTeX', '英文书稿', 'book manuscript'],
      language: 'en',
      engine: 'xelatex',
      description: { zh: '含序言、目录、正文、附录和参考文献的英文书稿。', en: 'English manuscript with a preface, table of contents, chapters, an appendix and references.' },
      editingNote: { zh: '目录由 XeLaTeX 编译生成。', en: 'XeLaTeX generates the table of contents.' },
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
