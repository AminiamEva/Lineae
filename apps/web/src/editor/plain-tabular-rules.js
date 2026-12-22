// Plain array.sty tabular: a single `|` rule has net width zero and is
// painted at the column boundary; each extra `|` in a run adds
// \doublerulesep; \hline adds \arrayrulewidth to the row box. Borders in
// CSS cannot model the overhanging single rules or the double-rule width.
export function plainTabularCss({selector, boundaries, rowRules, trailingRules, ruleWidth, doubleSep}) {
  const n = value => Number(value.toFixed(4));
  if (!Array.isArray(boundaries) || boundaries.length < 2 || !(ruleWidth > 0) || !(doubleSep >= 0)) return null;
  if (!Array.isArray(rowRules) || !Array.isArray(trailingRules)) return null;
  const valid = list => Array.isArray(list) && list.every(rule => rule === '\\hline');
  if (!rowRules.every(valid) || !valid(trailingRules)) return null;
  for (const boundary of boundaries) {
    if (!boundary || !Number.isInteger(boundary.rules) || boundary.rules < 0 ||
        boundary.tabcolsep === false || boundary.at || boundary.bang) return null;
  }
  const count = list => list.filter(rule => rule === '\\hline').length;
  const cells = selector + ' > table > tbody > tr > :is(td,th)';
  const rules = [selector + ' > table{border:0}', cells + '{border:0}'];
  const linePaint = k => k <= 1 ? 'currentColor' :
    doubleSep > ruleWidth
      ? 'repeating-linear-gradient(to right,currentColor 0 ' + n(ruleWidth) + 'px,transparent ' +
        n(ruleWidth) + 'px ' + n(doubleSep) + 'px)'
      : 'currentColor';
  const boundaryPaint = (boundary, pseudo, columnSelector) => {
    const k = boundary.rules;
    if (!k) return;
    const width = (k - 1) * doubleSep + ruleWidth;
    rules.push(columnSelector + pseudo + '{content:"";position:absolute;top:0;bottom:0;left:' +
      (pseudo === '::before' ? n(-ruleWidth / 2) + 'px' : 'calc(100% - ' + n(ruleWidth / 2) + 'px)') +
      ';width:' + n(width) + 'px;background:' + linePaint(k) + ';pointer-events:none}');
  };
  const columns = boundaries.length - 1;
  for (let column = 0; column < columns; column++) {
    const columnSelector = selector + ' > table > tbody > tr > :nth-child(' + (column + 1) + ')';
    const left = column === 0 ? boundaries[0] : null;
    if (left) {
      const extra = Math.max(0, left.rules - 1) * doubleSep;
      if (extra) rules.push(columnSelector + '{padding-left:calc(var(--tabcolsep) + ' + n(extra) + 'px)}');
      boundaryPaint(left, '::before', columnSelector);
    }
    const right = boundaries[column + 1];
    const extra = Math.max(0, right.rules - 1) * doubleSep;
    if (extra) rules.push(columnSelector + '{padding-right:calc(var(--tabcolsep) + ' + n(extra) + 'px)}');
    boundaryPaint(right, '::after', columnSelector);
  }
  rowRules.forEach((list, index) => {
    const top = count(list) * ruleWidth;
    const bottom = index === rowRules.length - 1 ? count(trailingRules) * ruleWidth : 0;
    if (!top && !bottom) return;
    const rowCells = selector + ' > table > tbody > tr:nth-child(' + (index + 1) + ') > :is(td,th)';
    const stroke = 'linear-gradient(currentColor,currentColor)';
    let style = '';
    if (top) style += 'padding-top:' + n(top) + 'px;';
    if (bottom) style += 'padding-bottom:' + n(bottom) + 'px;';
    const positions = [], sizes = [];
    if (top) { positions.push('0 0'); sizes.push('100% ' + n(top) + 'px'); }
    if (bottom) { positions.push('0 100%'); sizes.push('100% ' + n(bottom) + 'px'); }
    style += 'background-image:' + Array(positions.length).fill(stroke).join(',') +
      ';background-repeat:no-repeat;background-size:' + sizes.join(',') +
      ';background-position:' + positions.join(',');
    rules.push(rowCells + '{' + style + '}');
  });
  return rules;
}
