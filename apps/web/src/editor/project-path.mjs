import {projectPath} from '../project/paths.mjs';

export function safeProjectPath(path) {
  try { return projectPath(path)===path; }
  catch { return false; }
}
