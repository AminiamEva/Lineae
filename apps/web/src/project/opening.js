import {projectPath,fileKind} from './paths.mjs';
import {DEFAULT_DOCUMENT_SOURCE} from '../editor/default-document.mjs';
import {t} from '../ui/i18n.mjs';

export async function newProjectIntent(adapter, mode) {
  if (!mode) return false;
  const empty = (await adapter.list()).length === 0;
  if (mode === 'create' && !empty) throw new Error(t('新建工程请选择空目录','Choose an empty folder for a new project'));
  return empty;
}

function templateDirectories(files) {
  const directories = new Set();
  for (const file of files) {
    const parts = file.path.split('/').slice(0, -1);
    for (let depth = 1; depth <= parts.length; depth++) directories.add(parts.slice(0, depth).join('/'));
  }
  return directories;
}

async function seedTemplate(project, template) {
  const files = template?.files;
  if (!Array.isArray(files) || !files.length) throw new TypeError('Template has no files');
  // Validate the complete template before making the first disk change.
  const directories=templateDirectories(files);
  const targets=new Set([...directories].map(path=>path.toLowerCase()));
  for(const {path,text} of files){
    if(projectPath(path)!==path||typeof text!=='string'||targets.has(path.toLowerCase()))
      throw new TypeError('Invalid template file: '+path);
    targets.add(path.toLowerCase());
  }
  if(!files.some(file=>file.path===template.entry&&fileKind(file.path)==='tex'))
    throw new Error(t('模板缺少主文档','Template has no entry file') + ': ' + template.entry);
  for (const directory of directories) await project.mkdir(directory);
  let main = null;
  for (const file of files) {
    const created = await project.create(file.path, file.text);
    if (file.path === template.entry) main = created;
  }
  if (template.engine === 'lualatex' || template.engine === 'xelatex') project.setEngineChoice(template.engine);
  project.setMain(main.id);
  project.activate(main.id);
}

export async function seedNewProject(project, requested, template = null) {
  if (!requested) return;
  if (project.diskRecovery.length || project.recoveryVersions.length || project.diskRecoveryError) return;
  if (project.files.size || project.directories.length) throw new Error(t('目录在打开期间发生变化，请重新打开工程','Directory changed while opening; open the project again'));
  if (template) return seedTemplate(project, template);
  const main = await project.create('main.tex',DEFAULT_DOCUMENT_SOURCE);
  project.setMain(main.id);
  project.activate(main.id);
}
