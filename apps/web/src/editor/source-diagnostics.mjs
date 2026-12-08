import {sourceStructure} from '../../latex/source-structure.mjs';
import {parseDocument} from '../../latex/document.mjs';
import {packageReferenceIssue,packageReferences} from '../project/reference-paths.mjs';

const alternatives = new Map([
  ['psmallmatrix', 'Use \\begin{pmatrix}…\\end{pmatrix} for an editable parenthesized matrix if the larger size is acceptable.'],
  ['subarray', 'For short conditions, use a single subscript such as \\sum_{i>0,\\,j>0}. Keep subarray if stacked conditions matter.'],
  ['CD', 'For a simple diagram, use \\begin{array}{ccc} A & \\rightarrow & B \\\\ \\downarrow & & \\downarrow \\\\ C & \\rightarrow & D \\end{array}. Keep CD if you need its diagram layout or arrow labels.'],
  ['mymatrix', 'If this custom environment is just a wrapper for pmatrix, use \\begin{pmatrix}…\\end{pmatrix} directly.'],
]);
const resourceDetails = {
  'external-absolute':'Lineae only resolves project-relative resources. The host path stays in Source.',
  'placeholder-resource':'Replace the placeholder with a package name or project-relative path.',
  'template-resource':'Resolve the template with the authoring tool before opening the result.',
  'dynamic-resource':'The package name depends on a TeX macro or parameter.',
  'unsupported-import':'Project composition supports separate, literal input-style imports. Imports with page breaks or dynamic paths stay in Source.',
};

export function sourceDiagnostics(source, {suggestions=true} = {}) {
  const diagnostics = [];
  for (const {path,from,to} of packageReferences(source)) {
    const code=path==='import'?'unsupported-import':packageReferenceIssue(path);
    if(code) diagnostics.push({from,to,code,severity:'warning',
      message:code==='unsupported-import'?'Import support is limited':'Unresolved package reference',
      detail:resourceDetails[code]});
  }
  const spacingEntries=[];
  if(suggestions&&source.includes('\\vspace{')&&source.includes('\\baselineskip')){
    const {start,end}=parseDocument(source,{fragment:true});
    const body=source.slice(start.length,source.length-end.length);
    for(const token of sourceStructure(body)){
      if(!token.topLevel||token.kind!=='command'||token.value!=='\\vspace')continue;
      const spacing=/^\\vspace\{[1-9]\d{0,3}\\baselineskip\}/.exec(body.slice(token.index));
      if(spacing)spacingEntries.push({from:start.length+token.index,to:start.length+token.index+spacing[0].length,
        severity:'suggestion',code:'paragraph-spacing',message:'Paragraph spacing',
        messageZh:'段间距',detailZh:'在 LaTeX 中手动空出一行或多行并非常规做法。建议通过 \\setlength{\\parskip}{0.5\\baselineskip} 增大段间距。',
        detail:'It is not standard practice to use consecutive line breaks in LaTeX. It is suggested that you use code like \\setlength{\\parskip}{0.5\\baselineskip} to adjust paragraph spacing.'});
    }
  }
  if (![...alternatives.keys()].some(name => source.includes('\\begin{' + name + '}')) &&
      !/\\begin\{(?:comment|filecontents\*?)\}/.test(source)) return diagnostics.concat(spacingEntries).sort((a,b)=>a.from-b.from);
  const resourceCount=diagnostics.length;
  function scan(text, offset, inMath = false) {
    for (const token of sourceStructure(text)) {
      if (token.kind === 'opaque' && token.unbounded) {
        diagnostics.push({from:offset+token.index,to:offset+token.index+token.value.length,
          severity:'warning',code:'opaque-unbounded',environment:token.name,
          message:'Opaque region has no verified closing delimiter',
          detail:'The remainder stays in Source until the closing delimiter can be identified.'});
      }
      if (!inMath && token.kind === 'end' && token.value === '\\end{document}') break;
      if (token.kind === 'inlineMath' || token.kind === 'displayMath') {
        if (!inMath) scan(token.latex, offset + token.index + token.delimiter.length, true);
        continue;
      }
      const name = /^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
      if (!inMath && token.topLevel && name === 'document') diagnostics.length = resourceCount;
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
  return diagnostics.concat(spacingEntries).sort((a,b)=>a.from-b.from);
}
