import {mountDocumentFormulas} from '../editor/math-field-style.js';

export function captureRichSession(editor,composition,source) {
  return {richState:editor.state,richSource:source,composition};
}
export function restoreRichSession(editor,session,file,project,documentSession) {
  if (!session?.richState || session.richSource !== file.draft) return false;
  // The composition owns its source versions and resolution bindings.
  // Unrelated drafts should not discard undo history; a newly shadowed
  // include must invalidate the cached projection even if no bytes changed.
  if (session.composition && !documentSession.current(project,session.composition)) return false;
  documentSession.composition = session.composition ?? null;
  mountDocumentFormulas(editor,()=>editor.view.updateState(session.richState));
  return true;
}
export function copyModeHistory(entry,commits,redos) {
  return {entry,commits:[...commits],redos:[...redos]};
}
export function readModeHistory(history) {
  return {entry:history?.entry,commits:[...(history?.commits ?? [])],redos:[...(history?.redos ?? [])]};
}
