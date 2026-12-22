import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {codeListing, serializeListing} from '../apps/web/latex/code-listing.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {layoutListingLineBoxes} from '../apps/web/src/typesetting/paragraph-layout.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const BASE_PREAMBLE = String.raw`\usepackage{listings,xcolor}
\lstset{basicstyle=\ttfamily\small}
\definecolor{mybg}{RGB}{255,238,170}
\definecolor{myred}{RGB}{200,0,0}
`;
const CJK_PREAMBLE = String.raw`\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{listings,xcolor}
\lstset{basicstyle=\ttfamily\small}
\definecolor{mybg}{RGB}{255,238,170}
\definecolor{myred}{RGB}{200,0,0}
`;
const defs = (preamble = BASE_PREAMBLE) => loadEnvironmentDefinitions(
  '\\documentclass{article}\n' + preamble + '\n');
const listingSource = (body, option = '') =>
  '\\begin{lstlisting}' + (option ? '[' + option + ']' : '') + '\n' + body + '\n\\end{lstlisting}';
const importNodes = (source, definitions) =>
  importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
const profileOf = (body, option = '', preamble = BASE_PREAMBLE) => {
  const source = listingSource(body, option);
  const nodes = importNodes(source, defs(preamble));
  assert.equal(nodes.length, 1, source);
  assert.equal(nodes[0].type, 'codeBlock', source);
  return {node: nodes[0], profile: nodes[0].attrs.listingProfile, source};
};
const rawSource = (body, option = '', preamble = BASE_PREAMBLE) => {
  const source = listingSource(body, option);
  const nodes = importNodes(source, defs(preamble));
  assert.equal(nodes.length, 1, source);
  assert.equal(nodes[0].type, 'raw', source);
  assert.equal(nodes[0].attrs.source, source);
  assert.equal(serialize(nodes[0]), source);
  return source;
};
const sourceWithPreamble = (body, preamble = BASE_PREAMBLE) =>
  '\\documentclass{article}\n' + preamble + '\\begin{document}\n' + body + '\n\\end{document}\n';
const importFixture = file => {
  const source = readFileSync(new URL('./fixtures/xelatex-3e/' + file, import.meta.url), 'utf8');
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  return {source, definitions, nodes, listings: nodes.filter(node => node.type === 'codeBlock')};
};

test('step 4 defaults and every supported key resolve in the P044/E044 profile', () => {
  const defaults = profileOf('x').profile.layout;
  assert.equal(defaults.tabsize, 8);
  assert.equal(defaults.showspaces, false);
  assert.equal(defaults.showtabs, false);
  assert.equal(defaults.keepspaces, false);
  assert.equal(defaults.columns, 'fixed');
  assert.equal(defaults.columnPosition, 'c');
  assert.equal(defaults.gobble, 0);
  assert.equal(defaults.breaklines, false);
  assert.equal(defaults.breakatwhitespace, false);
  assert.equal(defaults.prebreak, '');
  assert.equal(defaults.postbreak, '');
  assert.equal(defaults.numbers, 'none');
  assert.equal(defaults.stepnumber, 1);
  assert.equal(defaults.firstnumber, 1);
  assert.equal(defaults.numbersep, 10);
  assert.equal(defaults.xleftmargin, 0);
  assert.equal(defaults.xrightmargin, 0);
  assert.equal(defaults.frame, 'none');
  assert.equal(defaults.framerule, 0.4);
  assert.equal(defaults.framesep, 3);
  assert.equal(defaults.rulesep, 2);
  assert.equal(defaults.backgroundColor, null);
  assert.equal(defaults.captionPosition, 'top');
  assert.deepEqual(defaults.captionPositions, {top: true, bottom: false});
  assert.equal(defaults.escapechar, null);
  assert.equal(defaults.escapeinside, null);
  assert.equal(defaults.mathescape, false);
  assert.equal(defaults.texcl, false);
  assert.deepEqual(defaults.literate, []);

  const option = [
    'tabsize=4', 'showspaces=true', 'showtabs=true', 'keepspaces=true',
    'columns={[r]flexible}', 'gobble=2', 'breaklines=true', 'breakatwhitespace=true',
    'prebreak=\\space', 'postbreak=\\mbox{\\tiny$\\rightarrow$}',
    'numbers=right', 'stepnumber=-2', 'firstnumber=10',
    'numberstyle=\\tiny\\color{myred}', 'numbersep=3pt',
    'xleftmargin=4pt', 'xrightmargin=5pt', 'linewidth=3cm',
    'frame=shadowbox', 'framerule=0.8pt', 'backgroundcolor=\\color{mybg}',
    'captionpos=b', 'mathescape=true', 'texcl=true',
  ].join(',');
  const {node, profile, source} = profileOf('  ab\n  cdef', option);
  assert.deepEqual(profile.unsupported, []);
  assert.equal(profile.structured, true);
  assert.equal(profile.layout.tabsize, 4);
  assert.equal(profile.layout.showspaces, true);
  assert.equal(profile.layout.showtabs, true);
  assert.equal(profile.layout.keepspaces, true);
  assert.equal(profile.layout.columns, 'flexible');
  assert.equal(profile.layout.columnPosition, 'r');
  assert.equal(profile.layout.basewidthEm, 0.45);
  assert.equal(profile.layout.gobble, 2);
  assert.equal(profile.layout.breaklines, true);
  assert.equal(profile.layout.breakatwhitespace, true);
  assert.equal(profile.layout.prebreak, '\\space');
  assert.equal(profile.layout.postbreak, '\\mbox{\\tiny$\\rightarrow$}');
  assert.equal(profile.layout.prebreakNodes[0].textCommand, 'space');
  assert.equal(profile.layout.postbreakNodes[0].attribute, 'size');
  assert.equal(profile.layout.numbers, 'right');
  assert.equal(profile.layout.stepnumber, -2);
  assert.equal(profile.layout.firstnumber, 10);
  assert.equal(profile.layout.numberStyle.sizePt, 5);
  assert.equal(profile.layout.numberStyle.color, '#c80000');
  assert.equal(profile.layout.numbersep, 3);
  assert.equal(profile.layout.xleftmargin, 4);
  assert.equal(profile.layout.xrightmargin, 5);
  assert.ok(Math.abs(profile.layout.linewidth - 3 * 72.27 / 2.54) < 1e-9);
  assert.equal(profile.layout.frame, 'shadowbox');
  assert.deepEqual(profile.layout.frameParts, {top: true, bottom: true, left: true, right: true, shadow: true});
  assert.equal(profile.layout.framerule, 0.8);
  assert.equal(profile.layout.backgroundColor, '#ffeeaa');
  assert.equal(profile.layout.captionpos, 'b');
  assert.equal(profile.layout.captionPosition, 'bottom');
  assert.equal(profile.layout.mathescape, true);
  assert.equal(profile.layout.texcl, true);
  assert.equal(serialize(node).trimEnd(), source.trimEnd());
  const [box] = [layoutListingLineBoxes(profile, {lineWidthPx: 400})];
  assert.equal(box.frame, 'shadowbox');
  assert.equal(box.background, '#ffeeaa');
  assert.equal(box.lines[0].text, 'ab');
  assert.equal(box.xleftmarginPx, 4 * 96 / 72.27);
});

test('unsupported step 4 values and combinations keep the whole listing Raw', () => {
  const cases = [
    ['x', 'tabsize=0'], ['x', 'tabsize=abc'], ['x', 'gobble=-1'],
    ['x', 'columns=square'], ['x', 'columns={[x]fixed}'],
    ['x', 'frame=double'], ['x', 'framerule=-1pt'],
    ['x', 'numbers=center'], ['x', 'stepnumber=one'], ['x', 'firstnumber=last'],
    ['x', 'numberstyle=\\unknownmacro'], ['x', 'numbersep=wide'],
    ['x', 'xleftmargin=2\\baselineskip'],
    ['x', 'backgroundcolor=\\color{missingcolor}'],
    ['x', 'backgroundcolor=yellow'], ['x', 'captionpos=x'], ['x', 'captionpos=tt'],
    ['x', 'prebreak=\\unknownmacro'], ['x', 'postbreak=\\input{x}'],
    ['x', 'escapechar=ab'], ['x', 'escapeinside={(*@}'],
    ['x', 'mathescape=maybe'], ['x', 'showspaces=maybe'],
    ['x', 'literate={a}{\\input{x}}1'], ['x', 'literate={a}{\\def\\x{1}}1'],
    ['x', 'literate={a}{\\unknown}1'], ['x', 'literate={a}{b}x'],
    ['x', 'literate={a}{b}1,escapeinside={(*@}{@*)}'],
    ['x', 'literate={a}{b}1,mathescape=true'],
    ['$x', 'mathescape=true'],
    ['a (*@ $x$ b', 'escapeinside={(*@}{@*)}'],
    ['a (*@ \\input{x} @*) b', 'escapeinside={(*@}{@*)}'],
    ['a (*@ $\\input{x}$ @*) b', 'escapeinside={(*@}{@*)}'],
    ['a (*@ \\def\\x{1} @*) b', 'escapeinside={(*@}{@*)}'],
    ['a (*@ \\unknown{x} @*) b', 'escapeinside={(*@}{@*)}'],
  ];
  for (const [body, option] of cases) rawSource(body, option);
  // xrightmargin=1em is valid; keep the negative assertion focused on the
  // parse failure that cannot be represented. Confirm valid dimensions work.
  const valid = profileOf('x', 'xrightmargin=1em,framerule=1em');
  assert.equal(valid.profile.layout.xrightmargin, 10);
  assert.equal(valid.profile.layout.framerule, 10);

  const packageOption = importNodes(listingSource('x', 'language=Python'),
    loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[noaspects]{listings}\n'));
  assert.equal(packageOption[0].type, 'raw');
});

test('tabs, spaces, columns and gobble produce deterministic display cells', () => {
  const flat = profileOf('a\tb').profile;
  assert.equal(flat.layout.tabsize, 8);
  const tab = flat.displayLines[0].segments.find(segment => segment.kind.startsWith('tab'));
  assert.equal(tab.cells, 7);
  assert.equal(flat.displayLines[0].cells, 9);
  const tabBox = layoutListingLineBoxes(flat, {lineWidthPx: 400});
  assert.equal(tabBox.lines[0].widthPx, 9 * tabBox.baseWidthPx);

  const tabsize4 = profileOf('ab\tc', 'tabsize=4').profile;
  assert.equal(tabsize4.displayLines[0].segments.find(segment => segment.kind.startsWith('tab')).cells, 2);
  assert.equal(tabsize4.displayLines[0].cells, 5);

  const visible = profileOf('a \tb', 'tabsize=4,showspaces=true,showtabs=true').profile;
  assert.deepEqual(visible.displayLines[0].segments.map(segment => segment.kind),
    ['text', 'visible-space', 'tab-visible', 'text']);
  assert.equal(visible.displayLines[0].segments[2].cells, 2);
  assert.equal(visible.displayLines[0].text, 'a\u2423 b');

  const spacesOnly = profileOf('x\ty', 'tabsize=4,showspaces=true').profile;
  assert.equal(spacesOnly.layout.showspaces, true);
  assert.equal(spacesOnly.layout.keepspaces, true);
  const tabSpaces = spacesOnly.displayLines[0].segments.find(segment => segment.kind === 'tab-visible-spaces');
  assert.equal(tabSpaces.cells, 3);
  assert.equal(tabSpaces.text, '\u2423\u2423\u2423');
  assert.equal(spacesOnly.displayLines[0].text, 'x\u2423\u2423\u2423y');

  const keep = profileOf('a  b', 'keepspaces=true').profile;
  assert.equal(keep.displayLines[0].segments.length, 4);
  assert.equal(keep.displayLines[0].cells, 4);
  const collapsed = profileOf('a  b', 'columns=fullflexible').profile;
  assert.equal(collapsed.displayLines[0].segments.filter(segment => segment.kind === 'space').length, 1);
  assert.equal(collapsed.displayLines[0].hidden.length, 1);

  const flexible = profileOf('i m', 'columns=flexible').profile;
  assert.equal(flexible.layout.columns, 'flexible');
  assert.equal(flexible.layout.basewidthEm, 0.45);
  const spaceFlexible = profileOf('i m', 'columns=spaceflexible').profile;
  assert.equal(spaceFlexible.layout.columns, 'spaceflexible');
  const fixedRight = profileOf('i m', 'columns={[r]fixed}').profile;
  assert.equal(fixedRight.layout.columnPosition, 'r');

  const gobbled = profileOf('    ab\n      cd\n    ef', 'gobble=4').profile;
  assert.deepEqual(gobbled.displayLines.map(line => line.text), ['ab', '  cd', 'ef']);
  assert.equal(gobbled.lines[0].text, '    ab', 'source lines remain available for source mapping');
  const tabGobble = profileOf('\tfoo', 'gobble=3,tabsize=4').profile;
  assert.equal(tabGobble.displayLines[0].segments[0].cells, 1);
  assert.equal(tabGobble.displayLines[0].text, ' foo');
});

test('breaklines and breakatwhitespace have distinct token and whitespace breakpoints', () => {
  const body = [
    'aaaa.bbbb.cccc.dddd.eeee.ffff.gggg',
    'one two three four five six',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  ].join('\n');
  const any = profileOf(body,
    'breaklines=true,prebreak=\\mbox{\\tiny$\\hookrightarrow$},postbreak=\\mbox{\\tiny$\\rightarrow$},linewidth=3cm');
  assert.equal(any.profile.structured, true);
  const anyBox = layoutListingLineBoxes(any.profile, {lineWidthPx: 500});
  assert.deepEqual(anyBox.lines.map(line => line.text), [
    'aaaa.bbbb.cccc', '.dddd.', 'eeee.ffff', '.gggg',
    'one two three', 'four five', ' six',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  ]);
  assert.deepEqual(anyBox.lines.map(line => line.continuation),
    [false, true, true, true, false, true, true, false]);
  assert.equal(anyBox.lines[1].prebreakNodes.length, 1);
  assert.equal(anyBox.lines[0].prebreakNodes.length, 1);
  assert.equal(anyBox.lines[3].prebreakNodes.length, 0);
  assert.equal(anyBox.lines[1].postbreakNodes.length, 1);
  assert.ok(anyBox.lines[1].indentPx > anyBox.continuationIndentPx);
  assert.ok(anyBox.lines[0].widthPx + anyBox.lines[0].prebreakWidthPx <=
    any.profile.layout.linewidth * 96 / 72.27 + 0.01);
  assert.equal(anyBox.lines.at(-1).overfull, true, 'unbreakable identifier stays overfull');

  const whitespace = profileOf(body,
    'breaklines=true,breakatwhitespace=true,linewidth=3cm');
  const whitespaceBox = layoutListingLineBoxes(whitespace.profile, {lineWidthPx: 500});
  assert.deepEqual(whitespaceBox.lines.map(line => line.text), [
    'aaaa.bbbb.cccc.dddd.eeee.ffff.gggg',
    'one two three', 'four five', 'six',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  ]);
  assert.equal(whitespaceBox.lines[0].overfull, true,
    'breakatwhitespace does not break a dotted identifier');
  assert.equal(whitespaceBox.lines[0].continuation, false);
  assert.equal(whitespaceBox.lines.at(-1).overfull, true);

  const off = profileOf(body, 'breaklines=false,linewidth=3cm');
  const offBox = layoutListingLineBoxes(off.profile, {lineWidthPx: 500});
  assert.deepEqual(offBox.lines.map(line => line.text), body.split('\n'));
  assert.ok(offBox.lines.every(line => !line.continuation));
  assert.ok(offBox.lines.every(line => line.overfull));

  const flexible = profileOf('i mmm', 'columns=flexible,breaklines=true,linewidth=2cm');
  const measured = layoutListingLineBoxes(flexible.profile, {
    lineWidthPx: 500,
    measure: (text, style) => Array.from(text).reduce((sum, char) =>
      sum + (char === 'i' ? 4 : char === ' ' ? 3 : 12), 0) * parseFloat(style.fontSize) / 12,
  });
  assert.ok(measured.lines.every(line => line.text.length > 0));
});

test('line numbers, frames, margins, colors and captionpos stay independent', () => {
  const numbered = profileOf('alpha\nbeta\ngamma\ndelta', [
    'numbers=left', 'firstnumber=98', 'stepnumber=2',
    'numberstyle=\\tiny\\color{myred}', 'numbersep=5pt', 'xleftmargin=10pt',
    'frame=single', 'framerule=0.8pt', 'backgroundcolor=\\color{mybg}',
    'captionpos=b', 'caption={Bottom caption}', 'label={lst:bottom}',
  ].join(','));
  assert.equal(numbered.node.attrs.caption, 'Bottom caption');
  assert.equal(numbered.node.attrs.label, 'lst:bottom');
  const layout = numbered.profile.layout;
  assert.equal(layout.numbers, 'left');
  assert.equal(layout.firstnumber, 98);
  assert.equal(layout.stepnumber, 2);
  assert.equal(layout.numberStyle.sizePt, 5);
  assert.equal(layout.numberStyle.color, '#c80000');
  assert.equal(layout.numbersep, 5);
  assert.equal(layout.xleftmargin, 10);
  assert.equal(layout.frame, 'single');
  assert.deepEqual(layout.frameParts, {top: true, bottom: true, left: true, right: true, shadow: false});
  assert.equal(layout.framerule, 0.8);
  assert.equal(layout.backgroundColor, '#ffeeaa');
  assert.equal(layout.captionPosition, 'bottom');
  const box = layoutListingLineBoxes(numbered.profile, {lineWidthPx: 400});
  assert.deepEqual(box.lines.map(line => line.visibleNumber), [98, null, 100, null]);
  assert.deepEqual(box.lines.map(line => line.lineNumber), [98, 99, 100, 101]);
  assert.equal(box.lines.length, 4);

  const right = profileOf('right-a\nright-b', 'numbers=right,firstnumber=7,numbersep=4pt,xrightmargin=15pt');
  assert.equal(right.profile.layout.numbers, 'right');
  assert.deepEqual(right.profile.displayLines.map(line => line.visibleNumber), [7, 8]);
  assert.equal(right.profile.layout.frame, 'none', 'numbers do not imply a frame');
  assert.equal(right.profile.layout.xrightmargin, 15);

  const frameOnly = profileOf('x', 'frame=lines,framerule=1.2pt');
  assert.equal(frameOnly.profile.layout.numbers, 'none');
  assert.deepEqual(frameOnly.profile.layout.frameParts, {top: true, bottom: true, left: false, right: false, shadow: false});
  for (const [value, expected] of [['none', 'none'], ['leftline', 'leftline'],
    ['topline', 'topline'], ['bottomline', 'bottomline'], ['lines', 'lines'],
    ['single', 'single'], ['shadowbox', 'shadowbox']]) {
    assert.equal(profileOf('x', `frame=${value}`).profile.layout.frame, expected);
  }

  const negative = profileOf('a\nb\nc\nd', 'numbers=left,firstnumber=10,stepnumber=-2').profile;
  assert.deepEqual(negative.displayLines.map(line => line.visibleNumber), [10, null, 8, null]);
  const zero = profileOf('a\nb', 'numbers=left,stepnumber=0').profile;
  assert.deepEqual(zero.displayLines.map(line => line.visibleNumber), [null, null]);
  const blank = profileOf('a\n\nb', 'numbers=left').profile;
  assert.deepEqual(blank.displayLines.map(line => line.visibleNumber), [1, 2, 3]);

  for (const [value, position, positions] of [
    ['t', 'top', {top: true, bottom: false}],
    ['b', 'bottom', {top: false, bottom: true}],
    ['tb', 'both', {top: true, bottom: true}],
    ['bt', 'both', {top: true, bottom: true}],
  ]) {
    const result = profileOf('x', `captionpos=${value},caption={C}`).profile;
    assert.equal(result.layout.captionPosition, position);
    assert.deepEqual(result.layout.captionPositions, positions);
  }
});

test('escapechar, escapeinside, mathescape and texcl reuse the inline/math parser', () => {
  const inside = profileOf('x = 1 (*@ $a^2+\\alpha$ \\textbf{Hi} @*) 中文',
    'escapeinside={(*@}{@*)}', CJK_PREAMBLE);
  assert.deepEqual(inside.profile.unsupported, []);
  assert.equal(inside.profile.escapes.length, 1);
  const escape = inside.profile.escapes[0];
  assert.equal(escape.kind, 'escapeinside');
  assert.equal(escape.latex, ' $a^2+\\alpha$ \\textbf{Hi} ');
  assert.equal(escape.nodes.some(node => node.math === 'a^2+\\alpha'), true);
  assert.equal(escape.nodes.some(node => node.tag === 'strong'), true);
  assert.equal(inside.profile.diagnostics.length, 0);
  assert.equal(serialize(inside.node).trimEnd(), inside.source.trimEnd());

  const charEscape = profileOf('calc %$x+y$% end', 'escapechar=\\%');
  assert.equal(charEscape.profile.escapes[0].kind, 'escapechar');
  assert.equal(charEscape.profile.escapes[0].latex, '$x+y$');
  assert.equal(charEscape.profile.escapes[0].nodes[0].math, 'x+y');
  assert.equal(charEscape.profile.layout.escapechar, '%');
  assert.equal(serialize(charEscape.node).trimEnd(), charEscape.source.trimEnd());

  const math = profileOf('y = $a+b$\n# note $z^2$', 'mathescape=true,language=Python');
  assert.equal(math.profile.layout.mathescape, true);
  assert.deepEqual(math.profile.escapes.map(item => [item.kind, item.latex]), [
    ['mathescape', 'a+b'], ['mathescape', 'z^2'],
  ]);
  assert.equal(math.profile.escapes[0].nodes[0].math, 'a+b');

  const texcl = profileOf('# \\upshape comment $x^2+1$ 中文',
    'texcl=true,language=Python', CJK_PREAMBLE);
  assert.equal(texcl.profile.layout.texcl, true);
  assert.equal(texcl.profile.escapes.length, 1);
  assert.equal(texcl.profile.escapes[0].kind, 'texcl');
  assert.equal(texcl.profile.escapes[0].styleSlot, 'comment');
  assert.match(texcl.profile.escapes[0].latex, /\$x\^2\+1\$/);
  assert.equal(texcl.profile.escapes[0].nodes.some(node => node.math === 'x^2+1'), true);
  const comment = texcl.profile.tokens.find(token => token.type === 'comment');
  assert.equal(comment.delimiter, '#');
  assert.equal(serialize(texcl.node).trimEnd(), texcl.source.trimEnd());
});

test('literate replacements are parsed safely and preserve source bytes', () => {
  const literate = profileOf('if a <= b >= c\nx := 1',
    'literate={<=}{{$\\leq$}}1 {>=}{{$\\geq$}}1 {:=}{{$\\gets$}}2');
  assert.deepEqual(literate.profile.unsupported, []);
  const items = literate.profile.layout.literate;
  assert.deepEqual(items.map(item => [item.replace, item.replacement, item.length]), [
    ['<=', '{$\\leq$}', 1], ['>=', '{$\\geq$}', 1], [':=', '{$\\gets$}', 2],
  ]);
  assert.equal(items[0].nodes[0].math, '\\leq');
  assert.equal(items[2].nodes[0].math, '\\gets');
  const segments = literate.profile.displayLines.flatMap(line => line.segments)
    .filter(segment => segment.kind === 'literate');
  assert.equal(segments.length, 3);
  assert.deepEqual(segments.map(segment => segment.literate.length), [1, 1, 2]);
  assert.equal(literate.profile.displayLines[0].hidden.length, 2);
  assert.equal(serialize(literate.node).trimEnd(), literate.source.trimEnd());

  const literalOnly = profileOf('"<=" <=', 'literate=*{<=}{{$\\leq$}}1,language=Python');
  const onlySegments = literalOnly.profile.displayLines[0].segments.filter(segment => segment.kind === 'literate');
  assert.equal(onlySegments.length, 1, 'star literate skips strings');

  const unsafe = [
    'literate={a}{\\input{x}}1', 'literate={a}{\\def\\x{1}}1',
    'literate={a}{\\unknownmacro}1', 'literate={a}{b}',
    'literate={a}{b}1,escapechar=\\%', 'literate={a}{b}1,texcl=true',
  ];
  for (const option of unsafe) rawSource('a', option);
});

test('roundtrip and undo keep listing options and escaped math as source, never permanent text', () => {
  const preamble = '\\documentclass{article}\n\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}\n' +
    '\\usepackage{listings}\n\\lstset{basicstyle=\\ttfamily\\small}\n';
  const listing = String.raw`\begin{lstlisting}[escapeinside={(*@}{@*)},numbers=left,firstnumber=3,frame=lines]
def f(x):  # (*@ $a^2+\alpha$ \textbf{Hi} @*)
    return $y_1$
\end{lstlisting}`;
  const source = preamble + '\\begin{document}\n' + listing + '\n\\end{document}\n';
  const definitions = loadEnvironmentDefinitions(preamble);
  const parsed = parseDocument(source);
  const doc = {type: 'doc', content: parsed.blocks.flatMap(raw =>
    importBlocks(raw, {engine: 'xelatex', environmentDefinitions: definitions}))};
  const node = doc.content.find(item => item.type === 'codeBlock');
  assert.ok(node);
  assert.equal(node.attrs.listingProfile.escapes[0].latex, ' $a^2+\\alpha$ \\textbf{Hi} ');
  assert.equal(source.includes('(*@ $a^2+\\alpha$ \\textbf{Hi} @*)'), true);
  assert.equal(serialize(node).trimEnd(), listing);
  const projection = sourceProjection(source, doc);
  assert.ok(projection);
  const apply = (text, changes) => changes.reduceRight((value, change) =>
    value.slice(0, change.from) + change.insert + value.slice(change.to), text);
  const roundtrip = (mutate, expectedEdit) => {
    const after = structuredClone(doc);
    mutate(after.content[0]);
    const changes = richSourceChanges(projection, after);
    assert.ok(changes?.length);
    const draft = apply(source, changes);
    assert.equal(draft, expectedEdit);
    assert.ok(draft.includes('(*@ $a^3+\\alpha$ \\textbf{Hi} @*)') ||
      draft === expectedEdit, 'escape delimiters and math remain source bytes');
    const undoProjection = sourceProjection(draft, after);
    const undo = richSourceChanges(undoProjection, doc);
    assert.ok(undo?.length);
    assert.equal(apply(draft, undo), source);
    const redo = richSourceChanges(undoProjection, after);
    assert.equal(apply(draft, redo), draft);
  };
  roundtrip(item => { item.content[0].text = item.content[0].text.replace('$a^2+\\alpha$', '$a^3+\\alpha$'); },
    source.replace('$a^2+\\alpha$', '$a^3+\\alpha$'));
  roundtrip(item => { item.content[0].text = item.content[0].text.replace('return $y_1$', 'return $y_2$'); },
    source.replace('return $y_1$', 'return $y_2$'));
  assert.ok(serialize(node).includes('(*@ $a^2+\\alpha$ \\textbf{Hi} @*)'));
  assert.ok(!source.includes('a3+'));
});

test('direct CJK exposes the real XeLaTeX limitation as a diagnostic and keeps source bytes', () => {
  const direct = profileOf('中文 mixed Latin 123');
  assert.equal(direct.node.type, 'codeBlock');
  const diagnostics = direct.profile.diagnostics;
  assert.deepEqual(diagnostics.map(item => item.char), ['中', '文']);
  assert.ok(diagnostics.every(item => item.code === 'listings-cjk-direct' && item.severity === 'warning'));
  assert.match(diagnostics[0].message, /Missing character/);
  assert.equal(serialize(direct.node).trimEnd(), direct.source.trimEnd());

  const cjkPackage = profileOf('中文 mixed Latin 123', '', CJK_PREAMBLE);
  assert.equal(cjkPackage.profile.diagnostics.length, 0);
  const escaped = profileOf('x (*@ 中文 @*)', 'escapeinside={(*@}{@*)}');
  assert.equal(escaped.profile.diagnostics.length, 0);
});

test('listings step 4 fixtures import structured profiles, Raw safety and diagnostics', () => {
  const layout = importFixture('listings-step4-layout.tex');
  assert.equal(layout.listings.length, 13);
  assert.equal(layout.nodes.filter(node => node.type === 'raw').length, 0);
  const profiles = layout.listings.map(node => node.attrs.listingProfile);
  assert.ok(profiles.every(profile => profile.structured && profile.unsupported.length === 0));
  assert.equal(profiles[0].layout.tabsize, 8);
  assert.equal(profiles[1].layout.tabsize, 4);
  assert.equal(profiles[1].layout.showspaces, true);
  assert.equal(profiles[1].layout.showtabs, true);
  assert.equal(profiles[4].layout.columns, 'flexible');
  assert.equal(profiles[5].layout.gobble, 4);
  assert.equal(profiles[6].layout.breaklines, true);
  assert.equal(profiles[6].layout.breakatwhitespace, false);
  assert.equal(profiles[7].layout.breakatwhitespace, true);
  assert.equal(profiles[8].layout.numbers, 'left');
  assert.equal(profiles[8].layout.firstnumber, 98);
  assert.equal(profiles[8].layout.stepnumber, 2);
  assert.equal(profiles[8].layout.frame, 'single');
  assert.equal(profiles[8].layout.captionPosition, 'bottom');
  assert.equal(profiles[8].layout.backgroundColor, '#ffeeaa');
  assert.equal(profiles[9].layout.numbers, 'right');
  assert.equal(profiles[9].layout.frame, 'none');
  assert.equal(profiles[9].layout.xrightmargin, 15);
  assert.equal(profiles[10].layout.captionPosition, 'top');
  assert.equal(profiles[10].layout.frame, 'lines');
  assert.equal(profiles[11].layout.numbers, 'left');
  assert.equal(profiles[11].layout.frame, 'none');
  assert.equal(profiles[12].layout.frame, 'single');
  assert.equal(profiles[12].layout.lineCount, 60);

  const escapes = importFixture('listings-step4-escapes.tex');
  assert.equal(escapes.listings.length, 6);
  assert.ok(escapes.listings.every(node => node.attrs.listingProfile.structured));
  assert.deepEqual(escapes.listings.map(node =>
    node.attrs.listingProfile.escapes.map(item => item.kind)), [
    ['escapeinside'], ['escapechar'], ['mathescape', 'mathescape'],
    ['texcl'], [], ['mathescape'],
  ]);
  assert.deepEqual(escapes.listings[4].attrs.listingProfile.layout.literate
    .map(item => item.replace), ['<=', '>=', ':=']);

  const direct = importFixture('listings-step4-cjk-direct.tex');
  assert.equal(direct.listings.length, 1);
  assert.equal(direct.listings[0].attrs.listingProfile.diagnostics[0].code, 'listings-cjk-direct');
  assert.equal(direct.listings[0].content[0].text, '中文 mixed Latin 123');
  const begin = direct.source.indexOf('\\begin{lstlisting}');
  const end = direct.source.indexOf('\\end{lstlisting}') + '\\end{lstlisting}'.length;
  assert.equal(serialize(direct.listings[0]).trimEnd(), direct.source.slice(begin, end).trimEnd());
});

test('serializeListing still patches only body bytes for step 4 listings', () => {
  const source = [
    '\\begin{lstlisting}[tabsize=4,numbers=left,frame=single,escapeinside={(*@}{@*)}]',
    'a\tb (*@ $x^2$ @*)',
    '\\end{lstlisting}',
  ].join('\r\n');
  const listing = codeListing(source, {preamble: '\\documentclass{article}\n\\usepackage{listings,xcolor}\n'});
  assert.equal(listing.structured, true);
  const edited = serializeListing(source, listing, null, 'a\tb (*@ $x^3$ @*)').trimEnd();
  assert.equal(edited, source.replace('$x^2$', '$x^3$').trimEnd());
  assert.ok(edited.includes('\r\n'));
  assert.ok(edited.includes('tabsize=4,numbers=left,frame=single,escapeinside={(*@}{@*)}'));
});
