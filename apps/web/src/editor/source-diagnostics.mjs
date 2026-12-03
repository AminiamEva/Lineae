import {sourceStructure} from '../../latex/source-structure.mjs';

const alternatives = new Map([
  ['psmallmatrix', 'Use \\begin{pmatrix}…\\end{pmatrix} for an editable parenthesized matrix if the larger size is acceptable.'],
  ['subarray', 'For short conditions, use a single subscript such as \\sum_{i>0,\\,j>0}. Keep subarray if stacked conditions matter.'],
  ['CD', 'For a simple diagram, use \\begin{array}{ccc} A & \\rightarrow & B \\\\ \\downarrow & & \\downarrow \\\\ C & \\rightarrow & D \\end{array}. Keep CD if you need its diagram layout or arrow labels.'],
  ['mymatrix', 'If this custom environment is just a wrapper for pmatrix, use \\begin{pmatrix}…\\end{pmatrix} directly.'],
]);

export function sourceDiagnostics(source) {
  if (![...alternatives.keys()].some(name => source.includes('\\begin{' + name + '}'))) return [];
  const diagnostics = [];
  function scan(text, offset, inMath = false) {
    for (const token of sourceStructure(text)) {
      if (!inMath && token.kind === 'end' && token.value === '\\end{document}') break;
      if (token.kind === 'inlineMath' || token.kind === 'displayMath') {
        if (!inMath) scan(token.latex, offset + token.index + token.delimiter.length, true);
        continue;
      }
      const name = /^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
      if (!inMath && token.topLevel && name === 'document') diagnostics.length = 0;
      if (token.kind !== 'begin' && !inMath) continue;
      const alternative = alternatives.get(name);
      if (!alternative) continue;
      diagnostics.push({
        from: offset + token.index,
        to: offset + token.end,
        severity: 'warning',
        environment: name,
        message: 'Not supported in Lineae',
        detail: name === 'mymatrix'
          ? 'The custom environment mymatrix is preserved as source because Lineae cannot expand its definition. If you insist on using this environment, the rendered layout may not match the actual layout. ' + alternative
          : 'XeLaTeX can compile the environment ' + name + ' with its package. Lineae preserves it as source because its MathLive editor cannot edit it. If you insist on using this package, the rendered layout may not match the actual layout. ' + alternative,
      });
    }
  }
  scan(source, 0);
  return diagnostics;
}
