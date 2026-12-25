import {layoutScale} from '../typesetting/layout-geometry.js';
import { CellSelection } from '@tiptap/pm/tables';
import { t } from '../ui/i18n.mjs';

export function installTableHoverAddRow(editor, paper, installMove) {
  const tableButton = document.createElement('button');
  tableButton.type = 'button';
  tableButton.className = 'table-select-handle';
  tableButton.textContent = '⠿';
  tableButton.dataset.tooltipZh = '选择表格';
  tableButton.dataset.tooltipEn = 'Select table';
  tableButton.dataset.zhTitle = '选择表格';
  tableButton.dataset.enTitle = 'Select table';
  tableButton.setAttribute('aria-label', t('选择表格','Select table'));
  tableButton.hidden = true;
  document.body.append(tableButton);

  const rowButton = document.createElement('button');
  rowButton.type = 'button';
  rowButton.className = 'table-insert-row';
  rowButton.textContent = '+';
  rowButton.dataset.tooltipZh = '在下方插入行';
  rowButton.dataset.tooltipEn = 'Insert row below';
  rowButton.dataset.zhTitle = '在下方插入行';
  rowButton.dataset.enTitle = 'Insert row below';
  rowButton.setAttribute('aria-label', t('在下方插入行','Insert row below'));
  rowButton.hidden = true;
  document.body.append(rowButton);

  const columnButton = document.createElement('button');
  columnButton.type = 'button';
  columnButton.className = 'table-insert-column';
  columnButton.textContent = '+';
  columnButton.dataset.tooltipZh = '在右侧插入列';
  columnButton.dataset.tooltipEn = 'Insert column right';
  columnButton.dataset.zhTitle = '在右侧插入列';
  columnButton.dataset.enTitle = 'Insert column right';
  columnButton.setAttribute('aria-label', t('在右侧插入列','Insert column right'));
  columnButton.hidden = true;
  document.body.append(columnButton);

  let tableWrapper = null;
  let anchor = null;
  const hideInsert = () => {
    if (!anchor) return;
    rowButton.hidden = columnButton.hidden = true;
    anchor = null;
  };
  const hide = () => {
    if (!tableWrapper) return;
    hideInsert();
    tableButton.hidden = true;
    tableWrapper = null;
  };
  installMove?.(tableButton, () => tableWrapper?.querySelector('table'), hide);
  const page = paper.closest('.document-page');
  // Fixed controls use viewport pixels. WebKit can return unzoomed rects
  // for a zoomed document even though mouse coordinates include the zoom.
  function viewportScale() {
    const zoom = Number(page?.style.zoom) || 1;
    return zoom !== 1 && Math.abs(layoutScale(page) - 1) < .001 ? zoom : 1;
  }
  function showHandle(table, scale) {
    const rect = table.getBoundingClientRect();
    tableButton.style.left = rect.left * scale - 3 + 'px';
    tableButton.style.top = rect.top * scale - 3 + 'px';
    tableButton.hidden = false;
    return rect;
  }
  function showInsert(cell, button, tableRect, scale) {
    const row = button === rowButton;
    const rect = cell.getBoundingClientRect();
    anchor = cell;
    rowButton.hidden = !row;
    columnButton.hidden = row;
    button.style.left = (row ? tableRect.left * scale - 14 : rect.right * scale) + 'px';
    button.style.top = (row ? rect.bottom * scale : tableRect.top * scale - 14) + 'px';
  }
  const controller = new AbortController();
  const {signal} = controller;
  document.addEventListener('mousemove', event => {
    if (event.buttons) return;
    if (event.target === tableButton) return hideInsert();
    if (event.target === rowButton || event.target === columnButton) return;
    const x = event.clientX, y = event.clientY;
    let wrapper = event.target.closest?.('.tableWrapper') ?? tableWrapper;
    // Allow approaching a boundary from the paper side too. A column
    // resize grip can receive the pointer instead of the cell underneath.
    if (!wrapper && (event.target === editor.view.dom || event.target.matches('.table-column-resize'))) {
      wrapper = document.elementFromPoint(x+7,y-2)?.closest('.tableWrapper') ??
        document.elementFromPoint(x-2,y+7)?.closest('.tableWrapper');
    }
    const table = wrapper?.querySelector('table');
    if (!table || !paper.contains(table)) return hide();
    tableWrapper = wrapper;
    const scale = viewportScale();
    const rect = showHandle(table, scale);
    const dx = x - rect.left * scale, dy = y - rect.top * scale;
    // The gap between paper and controls must be traversable, including
    // the diagonal route from the first cell to the move handle.
    if (dx < -28 || dy < -28 || x > rect.right * scale + 7 || y > rect.bottom * scale + 7) return hide();
    if (dx <= 7 && dy > 0) {
      for (const row of table.rows) {
        const cell = row.cells[0];
        if (cell && Math.abs(cell.getBoundingClientRect().bottom * scale - y) <= 7)
          return showInsert(cell, rowButton, rect, scale);
      }
    }
    if (dy <= 7 && dx > 0 && table.rows.length) {
      for (const cell of table.rows[0].cells) {
        if (Math.abs(cell.getBoundingClientRect().right * scale - x) <= 7)
          return showInsert(cell, columnButton, rect, scale);
      }
    }
    hideInsert();
  }, {signal});
  document.addEventListener('mouseleave', hide, {signal});
  window.addEventListener('scroll', hide, { passive: true, capture: true, signal });
  window.addEventListener('resize', hide, {signal});
  editor.on('destroy', () => {
    controller.abort();
    tableButton.remove();
    rowButton.remove();
    columnButton.remove();
  });
  for (const button of [tableButton, rowButton, columnButton]) {
    button.addEventListener('mousedown', event => event.preventDefault());
  }
  tableButton.addEventListener('click', event => {
    if (event.defaultPrevented) return;
    const wrapper = tableWrapper;
    const table = wrapper?.querySelector('table');
    if (!table || !editor.view.dom.contains(table)) return;
    try {
      let tableNode = null;
      let tablePosition = null;
      editor.state.doc.descendants((node, position) => {
        if (tablePosition !== null || node.type.name !== 'table') return;
        const dom = editor.view.nodeDOM(position);
        const candidate = dom?.tagName === 'TABLE' ? dom : dom?.querySelector?.('table');
        if (candidate === table) {
          tableNode = node;
          tablePosition = position;
        }
      });
      if (!tableNode) return;
      let firstCell = null, lastCell = null;
      tableNode.descendants((node, position) => {
        if (!['tableCell', 'tableHeader'].includes(node.type.name)) return;
        const cellPosition = tablePosition + 1 + position;
        if (firstCell === null) firstCell = cellPosition;
        lastCell = cellPosition;
      });
      if (firstCell === null) return;
      editor.view.dispatch(editor.state.tr
        .setSelection(new CellSelection(editor.state.doc.resolve(firstCell), editor.state.doc.resolve(lastCell))));
      editor.commands.focus(undefined,{scrollIntoView:false});
    } finally {
      hide();
    }
  });
  function cellPosition(table, row, column) {
    let tableNode = null, tablePosition = null;
    editor.state.doc.descendants((node, position) => {
      if (tablePosition !== null || node.type.name !== 'table') return;
      const dom = editor.view.nodeDOM(position);
      const candidate = dom?.tagName === 'TABLE' ? dom : dom?.querySelector?.('table');
      if (candidate === table) {
        tableNode = node;
        tablePosition = position;
      }
    });
    if (!tableNode) return null;
    let found = null, rowIndex = 0;
    tableNode.forEach((rowNode, rowOffset) => {
      if (found !== null || rowIndex !== row) {
        rowIndex += 1;
        return;
      }
      let columnIndex = 0, position = tablePosition + 1 + rowOffset + 1;
      rowNode.forEach(cellNode => {
        if (found === null && columnIndex === column) found = position;
        columnIndex += 1;
        position += cellNode.nodeSize;
      });
      rowIndex += 1;
    });
    return found;
  }
  function insert(button) {
    const cell = anchor;
    if (button.hidden || !cell || !editor.view.dom.contains(cell)) return hide();
    const table = cell.closest('table');
    const row = cell.parentElement.rowIndex, column = cell.cellIndex;
    const position = cellPosition(table, row, column);
    if (position === null) return hide();
    const command = editor.chain().focus(undefined,{scrollIntoView:false})
      .setTextSelection(position+1);
    if (button === rowButton) command.addRowAfter().run();
    else command.addColumnAfter().run();
    // Re-resolve the preceding cell after the ProseMirror transaction.
    // This keeps repeated clicks on the same boundary usable.
    const update = () => {
      const next = table.rows[row]?.cells[column];
      if (!next || !editor.view.dom.contains(table)) return hide();
      const scale = viewportScale();
      showInsert(next, button, showHandle(table, scale), scale);
    };
    update();
    const previous = anchor;
    requestAnimationFrame(() => {
      if (previous && previous === anchor && !button.hidden) update();
    });
  }
  rowButton.addEventListener('click', () => insert(rowButton));
  columnButton.addEventListener('click', () => insert(columnButton));
  return hide;
}
