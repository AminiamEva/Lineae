import {CSS_PER_SP} from './page-pixels.mjs';

// Use the same box/glue/penalty indices as the predictive paragraph renderer.
// A native row boundary inside an unverified shaping cluster has no mapping.
export function nativeProseLinePlan(paragraph, page, items) {
  const {entry, rows, stops} = paragraph;
  if (!page?.exact || !stops || !rows.length || !(page.dl.page_width > 0)) return null;
  const starts = [];
  let previous = null;
  for (const [offset, stop] of stops) {
    if (stop.row === previous) continue;
    if (stop.row !== rows[starts.length] || stop.row.page !== page.page ||
        !stop.row.glyphs.length || stop.row.rules.length) return null;
    starts.push(offset);
    previous = stop.row;
  }
  if (starts.length !== rows.length) return null;

  const lines = [];
  let start = 0;
  for (const [i, row] of rows.entries()) {
    const offset = starts[i + 1];
    const last = offset === undefined;
    let end = items.length - 1;
    if (!last) {
      const position = entry.position + 1 + offset;
      const hyphen = row.glyphs.at(-1).char === '-' && !entry.text.slice(0, offset).trimEnd().endsWith('-');
      end = start;
      while (end < items.length && items[end].from <= position) {
        const item = items[end];
        if (item.to === position && Boolean(item.hyphen) === hyphen &&
            (item.type === 'glue' || (item.type === 'penalty' && item.cost < 10000))) break;
        end++;
      }
      if (end === items.length || items[end].from > position) return null;
    }
    let natural = items[end].type === 'penalty' ? items[end].width : 0, stretch = 0, shrink = 0;
    let hasInk = false;
    for (let k = start; k < end; k++) {
      const item = items[k];
      if (item.type === 'penalty') continue;
      if (item.type === 'box') hasInk = true;
      natural += item.width;
      stretch += item.stretch ?? 0;
      shrink += item.shrink ?? 0;
    }
    if (!hasInk) return null;
    const delta = (row.right - row.left) * page.dl.page_width * CSS_PER_SP - natural;
    if (!Number.isFinite(delta)) return null;
    const glue = delta < 0 ? shrink : stretch;
    lines.push({start, end, ratio:last || !glue ? 0 : Math.max(-1, delta / glue)});
    start = end + 1;
    while (start < items.length && items[start].type !== 'box') start++;
  }
  // A single CSS line-height can represent uniform baseline spacing.
  const steps = rows.slice(1).map((row, i) =>
    (row.baseline - rows[i].baseline) * page.dl.page_height * CSS_PER_SP);
  const lineHeight = steps[0];
  return {lines, lineHeight:lineHeight > 0 && steps.every(step =>
    Math.abs(step - lineHeight) < 1 / 64) ? lineHeight : null};
}
