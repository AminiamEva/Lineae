import {paragraphColumnWidths} from './table-columns.mjs';

export function isResizableGrid(attrs){
  // Preserve author-defined column modifiers and source-backed environments.
  const paragraph=Boolean(paragraphColumnWidths(attrs.columns));
  return (attrs.borderMode==='grid'||paragraph)&&
    !attrs.tabularx&&!attrs.tblr&&!attrs.longtable&&!attrs.threeparttable&&
    !attrs.tabu&&!attrs.nicematrix&&!attrs.floatSource&&Number(attrs.tableScale)===1&&
    (paragraph||/^(?:[|l\s]|p\{\d+(?:\.\d+)?pt\})*$/.test(attrs.columns??''));
}

export function deleteTableKeepingScroll(editor) {
  return editor.chain().focus(undefined, { scrollIntoView: false }).command(({ state, tr }) => {
    const $pos = state.selection.$anchor;
    for (let depth = $pos.depth; depth > 0; depth--) {
      if ($pos.node(depth).type.spec.tableRole === 'table') {
        tr.delete($pos.before(depth), $pos.after(depth));
        return true;
      }
    }
    return false;
  }).run();
}
