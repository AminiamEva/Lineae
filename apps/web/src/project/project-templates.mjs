import {t} from '../ui/i18n.mjs';

/**
 * Project templates listed by `templates/projects/catalog.json`.
 *
 * A template is a complete, self-contained LaTeX project: every file is copied
 * into the new project and nothing refers back to this directory afterwards.
 *
 * @typedef {object} ProjectTemplate
 * @property {string} id
 * @property {{zh:string,en:string}} name
 * @property {string} category
 * @property {{zh:string,en:string}} description
 * @property {string} language
 * @property {'lualatex'|'xelatex'} engine
 * @property {string} entry
 * @property {string} version
 * @property {string} license
 * @property {string[]} dependencies
 * @property {string[]} files
 * @property {string} preview
 * @property {{native:string,browser:string,note:{zh:string,en:string}}} compatibility
 */

const CATALOG_URL = 'templates/projects/catalog.json';
const CATEGORY_LABELS = {
  academic: ['学术论文','Academic'],
  report: ['实验报告','Report'],
  thesis: ['学位论文','Thesis'],
  homework: ['作业习题','Homework'],
};

export function templateCategoryLabel(category) {
  const label = CATEGORY_LABELS[category];
  return label ? t(label[0], label[1]) : '';
}

async function readText(url) {
  const response = await fetch(url, {cache: 'no-cache'});
  if (!response.ok) {
    throw new Error(t('无法读取模板，请检查应用文件是否完整', 'Unable to load templates; check that the application files are complete') + ` (${response.status})`);
  }
  return response.text();
}

let catalog;

/** @returns {Promise<ProjectTemplate[]>} */
export function listProjectTemplates() {
  catalog ??= readText(CATALOG_URL).then(text => {
    const parsed = JSON.parse(text);
    if (parsed?.schemaVersion !== 1 || !Array.isArray(parsed.templates)) {
      throw new TypeError('Unsupported template catalog');
    }
    return parsed.templates;
  }).catch(error => {
    catalog = undefined;
    throw error;
  });
  return catalog;
}

/**
 * Read every file of a template. The returned `files` replace the catalog's
 * path list with `{path, text}` entries ready for the project model.
 * @param {string} id
 */
export async function loadProjectTemplate(id) {
  const template = (await listProjectTemplates()).find(entry => entry.id === id);
  if (!template) throw new Error(t('模板不存在','Unknown template') + ': ' + id);
  const files = await Promise.all(template.files.map(async path => ({
    path,
    text: await readText(`templates/projects/${template.id}/${path}`),
  })));
  if (!files.some(file => file.path === template.entry)) {
    throw new Error(t('模板缺少主文档','Template has no entry file') + ': ' + template.entry);
  }
  return {...template, files};
}
