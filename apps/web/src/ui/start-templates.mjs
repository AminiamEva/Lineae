/**
 * @typedef {object} DocumentTemplate
 * @property {string} id Stable identifier.
 * @property {{zh:string,en:string}} name Name shown in the template library.
 * @property {()=>string|Promise<string>} loadSource LaTeX source for a new unsaved document.
 */

/** @returns {DocumentTemplate[]} */
export function listDocumentTemplates() {
  return [];
}
