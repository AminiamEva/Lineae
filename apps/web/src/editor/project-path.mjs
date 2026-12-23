export function safeProjectPath(path) {
  return typeof path==='string' && !/[\\:\u0000-\u001f]/.test(path)
    && path.split('/').every(part=>part && part!=='.' && part!=='..');
}
