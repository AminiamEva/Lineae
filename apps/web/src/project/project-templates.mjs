import {templateEdition} from '../ui/template-editions.mjs';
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
 * @property {string} subcategory
 * @property {string[]} scenes
 * @property {'a4'|'a5'|'letter'|'custom'|'default'} paper
 * @property {'single'|'double'|'landscape'} layout
 * @property {{zh:string,en:string}} [warning]
 * @property {{zh:string,en:string}} description
 * @property {string[]} tags
 * @property {string} language
 * @property {string[]} [translations]
 * @property {'lualatex'|'xelatex'} engine
 * @property {string} entry
 * @property {string} version
 * @property {string} license
 * @property {string} [licenseUrl]
 * @property {{author:string,package:string,version:string,file:string,url:string,copyright:string,modified:boolean}} [source]
 * @property {string} [directory] Source directory for third-party templates.
 * @property {string} [officialClass] Publisher document class used by this template.
 * @property {string[]} dependencies
 * @property {string[]} files
 * @property {string} preview
 * @property {{native:string,browser:string,note:{zh:string,en:string}}} compatibility
 */

const CATALOG_URL = 'templates/projects/catalog.json';
export const TEMPLATE_CATEGORIES = {
  papers: ['论文', 'Papers'],
  reports: ['报告', 'Reports'],
  books: ['书籍与出版', 'Books and publishing'],
  education: ['教学与学习', 'Teaching and learning'],
  applications: ['简历与申请', 'Résumés and applications'],
  business: ['商务与办公', 'Business and office'],
  technical: ['技术文档', 'Technical documentation'],
  letters: ['信函与公文', 'Letters and official documents'],
  notes: ['笔记与规划', 'Notes and planning'],
  writing: ['文学与个人写作', 'Literature and personal writing'],
  poster: ['海报', 'Posters'],
  presentation: ['演示文稿', 'Presentations'],
};

export const TEMPLATE_SUBCATEGORIES = {
  'journal-conference-preprints': ['期刊、会议与预印本', 'Journal articles, conference papers and preprints'],
  theses: ['学位论文', 'Theses'],
  'research-studies': ['专题研究', 'Research studies'],
  'competition-papers': ['竞赛论文', 'Competition papers'],
  'lab-reports': ['实验报告', 'Lab reports'],
  'technical-reports': ['技术报告', 'Technical reports'],
  'research-project-reports': ['科研与项目报告', 'Research and project reports'],
  'competition-reports': ['竞赛报告', 'Competition reports'],
  'general-reports': ['通用报告', 'General reports'],
  'literary-manuscripts': ['文学书稿', 'Literary manuscripts'],
  textbooks: ['教材与读本', 'Textbooks and readers'],
  'general-manuscripts': ['通用书稿', 'General manuscripts'],
  coursework: ['课程作业', 'Course assignments'],
  'lecture-notes': ['课程讲义', 'Lecture notes'],
  'practice-solutions': ['练习与解析', 'Exercises and worked solutions'],
  exams: ['考试与测验', 'Exams and quizzes'],
  resumes: ['简历', 'Résumés'],
  'application-materials': ['申请材料', 'Application materials'],
  'project-plans': ['项目计划与提案', 'Project plans and proposals'],
  'meeting-minutes': ['会议记录', 'Meeting minutes'],
  manuals: ['操作手册', 'Operating manuals'],
  'formal-letters': ['正式信函', 'Formal letters'],
  'reading-notes': ['阅读笔记', 'Reading notes'],
};

export const TEMPLATE_SCENES = {
  research: ['学术研究', 'Academic research'],
  university: ['高等教育', 'Higher education'],
  school: ['基础教育', 'School education'],
  business: ['商务办公', 'Business and office'],
  engineering: ['工程技术', 'Engineering'],
  career: ['求职升学', 'Jobs and admissions'],
  publishing: ['出版创作', 'Writing and publishing'],
  competition: ['竞赛活动', 'Competitions'],
  public: ['公共事务', 'Public affairs'],
  personal: ['个人生活', 'Personal life'],
};

export const TEMPLATE_PAPERS = {
  a4: ['A4', 'A4'],
  a5: ['A5', 'A5'],
  letter: ['Letter', 'Letter'],
  custom: ['自定义', 'Custom'],
  default: ['默认纸张', 'Default paper size'],
};

export const TEMPLATE_LAYOUTS = {
  single: ['单栏', 'Single column'],
  double: ['双栏', 'Two columns'],
  landscape: ['横向', 'Landscape'],
};

export function templateCategoryLabel(category) {
  const label = TEMPLATE_CATEGORIES[category];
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
 * @param {string} [language]
 */
export async function loadProjectTemplate(id,language) {
  const template = (await listProjectTemplates()).find(entry => entry.id === id);
  if (!template) throw new Error(t('模板不存在','Unknown template') + ': ' + id);
  const edition = templateEdition(template,language ?? template.language);
  const files = await Promise.all(template.files.map(async path => ({
    path,
    text: await readText(`${edition.directory}/${path}`),
  })));
  if (!files.some(file => file.path === template.entry)) {
    throw new Error(t('模板缺少主文档','Template has no entry file') + ': ' + template.entry);
  }
  const dependencies = [...template.dependencies];
  if (edition.language==='zh' && !dependencies.includes('ctex')) dependencies.push('ctex');
  return {...template, language:edition.language, preview:edition.cover, dependencies, files};
}
