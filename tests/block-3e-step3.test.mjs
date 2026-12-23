import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
  codeListing, serializeListing, listingsConfiguration,
} from '../apps/web/latex/code-listing.mjs';
import {
  parseListingOptionFields,
} from '../apps/web/latex/listings.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const defs = preamble => loadEnvironmentDefinitions(
  '\\documentclass{article}\n' + preamble + '\n');
const importSource = (source, definitions, options = {}) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions, ...options});
  assert.equal(nodes.length, 1);
  return nodes[0];
};
const profileOf = (body, option = '', preamble = '\\usepackage{listings}\n') => {
  const source = '\\begin{lstlisting}' + (option ? '[' + option + ']' : '') + '\n' + body + '\n\\end{lstlisting}';
  const node = importSource(source, defs(preamble));
  assert.equal(node.type, 'codeBlock', source);
  return node;
};
const findToken = (profile, text, type) =>
  profile.tokens.find(token => token.text === text && (!type || token.type === type));
const spanWith = (spans, needle, font = null) =>
  spans.find(span => span.text.includes(needle) && (!font || span.font.includes(font)));

test('listings option records preserve raw bytes, groups, duplicates and unknown keys', () => {
  const source = '\\begin{lstlisting}[ caption = {A, B {nested}}, language = Python , language=SQL, style={named}, unknown={x, y}, key = value ]\nx\n\\end{lstlisting}';
  const fields = parseListingOptionFields(source, source.indexOf('[') + 1, source.indexOf(']'));
  assert.deepEqual(fields.map(field => field.raw), [
    ' caption = {A, B {nested}}',
    ' language = Python ',
    ' language=SQL',
    ' style={named}',
    ' unknown={x, y}',
    ' key = value ',
  ]);
  for (const field of fields) assert.equal(source.slice(field.from, field.to), field.raw);
  assert.equal(fields[0].key, 'caption');
  assert.equal(fields[0].valueRaw, ' {A, B {nested}}');
  assert.equal(fields[1].key, 'language');
  assert.equal(fields[1].valueRaw, ' Python ');
  const listing = codeListing(source, {preamble: '\\documentclass{article}\n\\usepackage{listings}\n'});
  assert.equal(listing.structured, false);
  assert.deepEqual(listing.optionFields.map(field => field.key),
    ['caption', 'language', 'language', 'style', 'unknown', 'key']);
  assert.deepEqual(listing.optionFields.map(field => field.raw),
    fields.map(field => field.raw));
  assert.ok(listing.unsupported.some(item => item.key === 'unknown'));
  const node = importSource(source, defs('\\usepackage{listings}'));
  assert.equal(node.type, 'raw');
  assert.equal(node.attrs.source, source);
  assert.equal(serialize(node), source);
});

test('listings ordered config applies global, grouped, named style and environment overrides in order', () => {
  const preamble = String.raw`\usepackage{listings,xcolor}
\definecolor{baseblue}{RGB}{0,0,180}
\definecolor{overorange}{RGB}{220,100,0}
\lstdefinestyle{base}{keywordstyle=\color{baseblue}}
\lstdefinestyle{named}{style=base,commentstyle=\color{baseblue}}
\lstset{language=Python,basicstyle=\ttfamily\small,keywordstyle=\color{baseblue},keywordstyle=\color{red}}
{\lstset{keywordstyle=\color{purple}}}
{\lstdefinestyle{groupstyle}{keywordstyle=\color{overorange}}}
\lstdefinestyle{named}{keywordstyle=\color{overorange},style=base}
`;
  const config = listingsConfiguration('\\documentclass{article}\n' + preamble, {});
  assert.equal(config.declarations[0].kind, 'lstdefinestyle');
  assert.equal(config.declarations[1].kind, 'lstdefinestyle');
  const global = config.declarations.find(entry => entry.kind === 'lstset' && entry.scopeDepth === 0);
  assert.equal(global.fields.filter(field => field.key === 'keywordstyle').length, 2);
  assert.deepEqual(global.fields.filter(field => field.key === 'keywordstyle').map(field => field.raw),
    ['keywordstyle=\\color{baseblue}', 'keywordstyle=\\color{red}']);
  assert.ok(config.declarations.some(entry => entry.kind === 'lstset' && entry.scopeDepth === 1));
  assert.ok(config.styles.has('groupstyle'));

  const plain = profileOf('def f(x): # c', '', preamble);
  assert.equal(plain.attrs.language, 'Python');
  assert.equal(plain.attrs.dialect, '2');
  assert.equal(plain.attrs.listingProfile.styles.keyword.color, '#ff0000');
  assert.equal(plain.attrs.listingProfile.styles.keyword.weight, 'normal');
  assert.equal(plain.attrs.listingProfile.basicStyle.family, 'mono');
  assert.equal(plain.attrs.listingProfile.basicStyle.sizePt, 9);
  assert.equal(plain.attrs.listingProfile.basicStyle.baselinePt, 11);

  const groupStyle = profileOf('def f(x): # c', 'style=groupstyle', preamble);
  assert.equal(groupStyle.attrs.listingProfile.styles.keyword.color, '#dc6400');

  const styleThenKey = profileOf('def f(x): # c', 'style=named,keywordstyle=\\color{green}', preamble);
  assert.equal(styleThenKey.attrs.listingProfile.styles.keyword.color, '#00ff00');
  assert.equal(styleThenKey.attrs.listingProfile.styles.comment.color, '#000000');
  const keyThenStyle = profileOf('def f(x): # c', 'keywordstyle=\\color{green},style=named', preamble);
  assert.equal(keyThenStyle.attrs.listingProfile.styles.keyword.color, '#0000b4');
  assert.equal(keyThenStyle.attrs.listingProfile.styles.comment.color, '#000000');

  const dialectDefault = profileOf('async def f(): pass', 'language=Python', '\\usepackage{listings}\n\\lstset{defaultdialect=[3]Python}\n');
  assert.equal(dialectDefault.attrs.language, 'Python');
  assert.equal(dialectDefault.attrs.dialect, '3');
  const dialectExplicit = profileOf('async def f(): pass', 'language={[2]Python}', '\\usepackage{listings}\n\\lstset{defaultdialect=[3]Python}\n');
  assert.equal(dialectExplicit.attrs.dialect, '2');
  assert.equal(findToken(dialectExplicit.attrs.listingProfile, 'async', 'identifier')?.type, 'identifier');

  const duplicates = profileOf('SELECT 1', 'language=Python, language=SQL,language=SQL', preamble);
  assert.equal(duplicates.attrs.language, 'SQL');
  assert.equal(duplicates.attrs.listingProfile.tokens.find(token => token.type === 'keyword')?.text, 'SELECT');
  assert.equal(duplicates.attrs.listingProfile.fields.filter(field => field.key === 'language').length, 3);
});

test('listings falls back to Raw for unknown or visibly unmodelled configuration', () => {
  const definitions = defs('\\usepackage{listings,xcolor}');
  const cases = [
    '\\begin{lstlisting}[language=Python,unknown=value]\nx\n\\end{lstlisting}',
    '\\begin{lstlisting}[language=Python,numbers=middle]\nx\n\\end{lstlisting}',
    '\\begin{lstlisting}[language=Python,frame=exotic]\nx\n\\end{lstlisting}',
    '\\begin{lstlisting}[language=Python,breaklines=maybe]\nx\n\\end{lstlisting}',
    '\\begin{lstlisting}[language=Python,style=missing]\nx\n\\end{lstlisting}',
    '\\begin{lstlisting}[language=NoSuchLanguage]\nx\n\\end{lstlisting}',
    '\\begin{lstlisting}[language=Python,keywordstyle=\\unknownmacro]\nx\n\\end{lstlisting}',
  ];
  for (const source of cases) {
    const node = importSource(source, definitions);
    assert.equal(node.type, 'raw', source);
    assert.equal(node.attrs.source, source);
    assert.equal(serialize(node), source);
    assert.deepEqual(importBlocks(serialize(node), {engine: 'xelatex', environmentDefinitions: definitions}), [node]);
  }
  const neutral = importSource('\\begin{lstlisting}[language=Python,numbers=none,frame=none,breaklines=false,showspaces=false]\nx\n\\end{lstlisting}', definitions);
  assert.equal(neutral.type, 'codeBlock');
  const notLoaded = importSource('\\begin{lstlisting}[language=Python]\nx\n\\end{lstlisting}',
    loadEnvironmentDefinitions('\\documentclass{article}\n'));
  assert.equal(notLoaded.type, 'raw');
  const packageOption = importSource('\\begin{lstlisting}[language=Python]\nx\n\\end{lstlisting}',
    loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[noaspects]{listings}\n'));
  assert.equal(packageOption.type, 'raw');
  const neutralPackageOption = importSource('\\begin{lstlisting}[language=Python]\nx\n\\end{lstlisting}',
    defs('\\usepackage[savemem]{listings}'));
  assert.equal(neutralPackageOption.type, 'codeBlock');
  const unknownPreamble = importSource('\\begin{lstlisting}[language=Python]\ndef f(): pass\n\\end{lstlisting}',
    defs('\\usepackage{listings}\n\\lstset{badkey=1}\n'));
  assert.equal(unknownPreamble.type, 'raw');
});

test('listings tokenizes every supported language with dialect, keywords, strings, comments and escapes', () => {
  const python = profileOf('def Foo(x):\n    # line comment\n    return "a \\" b" # tail\nDEF = 1', 'language=Python');
  const pProfile = python.attrs.listingProfile;
  assert.equal(pProfile.language, 'Python');
  assert.equal(pProfile.dialect, '2');
  assert.equal(findToken(pProfile, 'def', 'keyword')?.styleSlot, 'keyword');
  assert.equal(findToken(pProfile, 'Foo', 'identifier')?.styleSlot, 'identifier');
  assert.equal(findToken(pProfile, '# line comment', 'comment')?.commentType, 'l');
  assert.equal(findToken(pProfile, '# tail', 'comment')?.commentType, 'l');
  const pString = findToken(pProfile, '"a \\" b"', 'string');
  assert.ok(pString && pString.closed && pString.visibleSpaces === true);
  assert.equal(findToken(pProfile, 'DEF', 'identifier')?.type, 'identifier');
  assert.equal(findToken(pProfile, 'DEF', 'keyword'), undefined);

  const python3 = profileOf('async def f(x):\n    return f"hi {x}" # c\nprint(x)', 'language={[3]Python}');
  const p3 = python3.attrs.listingProfile;
  assert.equal(p3.dialect, '3');
  assert.equal(findToken(p3, 'async', 'keyword')?.type, 'keyword');
  assert.equal(findToken(p3, 'f"hi {x}"', 'string')?.stringType, 's');
  assert.equal(findToken(p3, 'print', 'keyword'), undefined);

  const c = profileOf('#include <stdio.h>\nint Main = 1; // line\n/* block\ncomment */\nchar *s = "a \\" b";', 'language=C');
  const cProfile = c.attrs.listingProfile;
  assert.equal(cProfile.dialect, 'ANSI');
  assert.equal(findToken(cProfile, '#include', 'directive')?.keywordClass, 1);
  assert.equal(findToken(cProfile, 'int', 'keyword')?.styleSlot, 'keyword');
  assert.equal(findToken(cProfile, 'Main', 'identifier')?.type, 'identifier');
  assert.equal(findToken(cProfile, '// line', 'comment')?.commentType, 'l');
  assert.equal(findToken(cProfile, '/* block\ncomment */', 'comment')?.commentType, 's');
  assert.ok(findToken(cProfile, '"a \\" b"', 'string')?.closed);

  const cppIso = profileOf('class Widget { public: int x; };\nauto f() { return nullptr; }', 'language=C++');
  assert.equal(cppIso.attrs.dialect, 'ISO');
  assert.equal(findToken(cppIso.attrs.listingProfile, 'class', 'keyword')?.type, 'keyword');
  assert.equal(findToken(cppIso.attrs.listingProfile, 'nullptr', 'keyword'), undefined);
  const cpp11 = profileOf('auto f() -> decltype(auto) { return nullptr; }', 'language={[11]C++}');
  assert.equal(cpp11.attrs.dialect, '11');
  assert.equal(findToken(cpp11.attrs.listingProfile, 'auto', 'keyword')?.type, 'keyword');
  assert.equal(findToken(cpp11.attrs.listingProfile, 'nullptr', 'keyword')?.type, 'keyword');

  const java = profileOf('public class Main { String s = "a \\" b"; /* block */ // line\n}', 'language=Java');
  assert.equal(findToken(java.attrs.listingProfile, 'public', 'keyword')?.type, 'keyword');
  assert.equal(findToken(java.attrs.listingProfile, 'Public', 'keyword'), undefined);
  assert.equal(findToken(java.attrs.listingProfile, 'String', 'identifier')?.type, 'identifier');
  assert.ok(findToken(java.attrs.listingProfile, '"a \\" b"', 'string'));
  assert.equal(findToken(java.attrs.listingProfile, '/* block */', 'comment')?.type, 'comment');
  assert.equal(findToken(java.attrs.listingProfile, '// line', 'comment')?.type, 'comment');

  const sql = profileOf('select INT, Name from T -- line\n/* block */ where s = \'a\'', 'language=SQL');
  const sqlProfile = sql.attrs.listingProfile;
  assert.equal(sqlProfile.dialect, '');
  assert.equal(findToken(sqlProfile, 'select', 'keyword')?.keywordClass, 1);
  assert.equal(findToken(sqlProfile, 'INT', 'keyword')?.keywordClass, 2);
  assert.equal(findToken(sqlProfile, 'INT', 'keyword')?.styleSlot, 'keyword2');
  assert.equal(findToken(sqlProfile, 'Name', 'identifier')?.type, 'identifier');
  assert.equal(findToken(sqlProfile, '-- line', 'comment')?.type, 'comment');
  assert.equal(findToken(sqlProfile, '/* block */', 'comment')?.type, 'comment');
  assert.ok(findToken(sqlProfile, "'a'", 'string'));

  const sh = profileOf('# line\necho "a \\\\ b"', 'language=sh');
  assert.equal(sh.attrs.listingProfile.dialect, '');
  assert.equal(findToken(sh.attrs.listingProfile, 'echo', 'keyword')?.type, 'keyword');
  assert.equal(findToken(sh.attrs.listingProfile, '# line', 'comment')?.type, 'comment');
  assert.ok(findToken(sh.attrs.listingProfile, '"a \\\\ b"', 'string'));
  const bash = profileOf('# line\nlocal X="Mixed Case"; function Foo() { return 0; }', 'language=bash');
  assert.equal(bash.attrs.listingProfile.dialect, '');
  assert.equal(findToken(bash.attrs.listingProfile, 'local', 'keyword')?.type, 'keyword');
  assert.equal(findToken(bash.attrs.listingProfile, 'function', 'keyword')?.type, 'keyword');
  assert.equal(findToken(bash.attrs.listingProfile, 'echo', 'keyword'), undefined);
  assert.equal(findToken(bash.attrs.listingProfile, '# line', 'comment')?.type, 'comment');

  const tex = profileOf('\\input{foo} % line\n\\section{x}', 'language=TeX');
  assert.equal(tex.attrs.dialect, 'plain');
  assert.equal(findToken(tex.attrs.listingProfile, 'input', 'texcs')?.type, 'texcs');
  assert.equal(findToken(tex.attrs.listingProfile, '% line', 'comment')?.type, 'comment');
  const latex = profileOf('\\begin{document}\\section{x} % line', 'language={[LaTeX]TeX}');
  assert.equal(latex.attrs.dialect, 'LaTeX');
  assert.equal(findToken(latex.attrs.listingProfile, 'section', 'texcs')?.type, 'texcs');
  const starred = profileOf('\\input{foo} % line', 'language={[LaTeX]TeX},texcsstyle=*\\color{orange}', '\\usepackage{listings,xcolor}\n');
  assert.ok(starred.attrs.listingProfile.tokens.some(token => token.type === 'texcs' && token.text === '\\input'));
  assert.equal(starred.attrs.listingProfile.styles.texcs.color, '#ff8000');
});

test('listings token style resolution and line/column source mapping cover CRLF, UTF-8 and spaces', () => {
  const preamble = String.raw`\usepackage{listings,xcolor}
\lstset{language=Python,basicstyle=\ttfamily\small,keywordstyle=\bfseries\color{blue},commentstyle=\itshape\color{green},stringstyle=\normalfont\color{red},showstringspaces=false}
`;
  const profile = profileOf('def 中文(x):\r\n    # note\r\n    return "a  b"', '', preamble);
  const p = profile.attrs.listingProfile;
  assert.equal(p.basicStyle.family, 'mono');
  assert.equal(p.basicStyle.sizePt, 9);
  assert.equal(p.basicStyle.baselinePt, 11);
  assert.equal(p.styles.keyword.weight, 'bold');
  assert.equal(p.styles.keyword.color, '#0000ff');
  assert.equal(p.styles.comment.shape, 'italic');
  assert.equal(p.styles.comment.color, '#00ff00');
  assert.equal(p.styles.string.family, 'roman');
  assert.equal(p.styles.string.weight, 'normal');
  assert.equal(p.styles.string.shape, 'normal');
  assert.equal(p.styles.string.color, '#ff0000');
  assert.equal(p.styles.string.sizePt, 9);
  assert.equal(p.showStringSpaces, false);
  const stringToken = findToken(p, '"a  b"', 'string');
  assert.ok(stringToken && stringToken.visibleSpaces === false);
  const defToken = findToken(p, 'def', 'keyword');
  assert.equal(defToken.line, 1);
  assert.equal(defToken.column, 1);
  assert.equal(defToken.sourceLine, 2);
  assert.equal(defToken.sourceColumn, 1);
  assert.equal(profile.attrs.listingSource.slice(defToken.sourceFrom, defToken.sourceTo), 'def');
  const commentToken = findToken(p, '# note', 'comment');
  assert.equal(commentToken.line, 2);
  assert.equal(commentToken.column, 5);
  assert.equal(p.lines.length, 3);
  assert.equal(p.lines[1].text, '    # note');
  const rawSource = profile.attrs.listingSource;
  assert.equal(rawSource.slice(0, 41).includes('\r\n'), true);
  assert.ok(p.tokens.some(token => token.type === 'newline' && token.text === '\r\n'));
  assert.ok(p.tokens.some(token => token.type === 'identifier' && token.text.includes('中文')));
});

test('listings local body/language/caption/label edits patch only targeted bytes and round-trip', () => {
  const preamble = '\\documentclass{article}\n\\usepackage{listings,xcolor}\n\\lstset{language=Python,basicstyle=\\ttfamily\\small}\n';
  const header = '\\begin{lstlisting}[caption={中文题注 $x^2$ mixed English},language=Python, language = Python ,label={lst:one},showstringspaces=false]';
  const source = [header, 'def f(x):', '    return "a \\" b"', '\\end{lstlisting}'].join('\r\n');
  const definitions = loadEnvironmentDefinitions(preamble);
  const node = importSource(source, definitions);
  assert.equal(node.type, 'codeBlock');
  assert.equal(node.attrs.language, 'Python');
  assert.equal(node.attrs.caption, '中文题注 $x^2$ mixed English');
  assert.equal(node.attrs.label, 'lst:one');
  assert.equal(serialize(node).trimEnd(), source.trimEnd());
  const body = 'def f(x):\r\n    return "a \\" B"';
  const editedBody = serialize({...node, content: [{type: 'text', text: body}]}).trimEnd();
  assert.equal(editedBody, source.replace('return "a \\" b"', 'return "a \\" B"').trimEnd());
  assert.ok(editedBody.includes('\r\n'));

  const editedLanguage = serialize({...node, attrs: {...node.attrs, language: 'Java'}}).trimEnd();
  assert.equal(editedLanguage, source.replace('language = Python ', 'language = Java ').trimEnd());
  assert.ok(editedLanguage.includes('language=Python, language = Java '));
  const editedDialect = serialize({...node, attrs: {...node.attrs, dialect: '3'}}).trimEnd();
  assert.equal(editedDialect, source.replace(' language = Python ', ' language = {[3]Python} ').trimEnd());
  const plainDialectNode = importSource('\\begin{lstlisting}[language=Python]\ndef f(): pass\n\\end{lstlisting}', definitions);
  const editedPlainDialect = importSource('\\begin{lstlisting}[language=Python]\ndef f(): pass\n\\end{lstlisting}', definitions);
  assert.equal(serialize({...plainDialectNode, attrs: {...plainDialectNode.attrs, dialect: '3'}}).trimEnd(),
    '\\begin{lstlisting}[language={[3]Python}]\ndef f(): pass\n\\end{lstlisting}');
  assert.equal(profileOf('async def f(): pass', 'language={[3]Python}').attrs.dialect, '3');

  const newCaption = '新版 Caption $y_1+\\alpha$ English';
  const editedCaption = serialize({...node, attrs: {...node.attrs, caption: newCaption}}).trimEnd();
  assert.equal(editedCaption, source.replace('中文题注 $x^2$ mixed English', newCaption).trimEnd());
  assert.ok(editedCaption.includes('label={lst:one}'));
  const editedBoth = serialize({...node, attrs: {...node.attrs, caption: newCaption, label: 'lst:two'}}).trimEnd();
  assert.equal(editedBoth,
    source.replace('中文题注 $x^2$ mixed English', newCaption).replace('label={lst:one}', 'label={lst:two}').trimEnd());
  const removed = serialize({...node, attrs: {...node.attrs, caption: null, label: null}}).trimEnd();
  assert.equal(removed,
    source.replace('caption={中文题注 $x^2$ mixed English},', '').replace(',label={lst:one}', '').trimEnd());

  const globalSource = '\\begin{lstlisting}\ndef f(): pass\n\\end{lstlisting}';
  const globalNode = importSource(globalSource, definitions);
  assert.equal(globalNode.attrs.language, 'Python');
  const addedLanguage = serialize({...globalNode, attrs: {...globalNode.attrs, language: 'Java'}}).trimEnd();
  assert.equal(addedLanguage, globalSource.replace('\\begin{lstlisting}', '\\begin{lstlisting}[language=Java]').trimEnd());
  const addedCaption = serialize({...globalNode, attrs: {...globalNode.attrs, caption: 'New $x$'}}).trimEnd();
  assert.equal(addedCaption, globalSource.replace('\\begin{lstlisting}', '\\begin{lstlisting}[caption={New $x$}]').trimEnd());
});

test('listings source projection keeps local edits narrow and undo/redo restores exact bytes', () => {
  const preamble = '\\documentclass{article}\n\\usepackage{listings,xcolor}\n\\lstset{language=Python,basicstyle=\\ttfamily\\small,keywordstyle=\\color{blue}}\n';
  const listing = String.raw`\begin{lstlisting}[caption={中文题注 $x^2$ mixed},label={lst:one}]
def f(x):
    # comment
    return "a \" b"
\end{lstlisting}`;
  const source = preamble + '\\begin{document}\n' + listing + '\n\\end{document}\n';
  const definitions = loadEnvironmentDefinitions(preamble);
  const parsed = parseDocument(source);
  const doc = {type: 'doc', content: parsed.blocks.flatMap(raw =>
    importBlocks(raw, {engine: 'xelatex', environmentDefinitions: definitions}))};
  const projection = sourceProjection(source, doc);
  assert.ok(projection);
  assert.equal(projection.blocks.find(block => block.raw.trim() === listing)?.editable, true);
  const apply = (text, changes) => changes.reduceRight((value, change) =>
    value.slice(0, change.from) + change.insert + value.slice(change.to), text);
  const roundtrip = (mutate, expectedEdit) => {
    const after = structuredClone(doc);
    mutate(after.content[0]);
    const changes = richSourceChanges(projection, after);
    assert.ok(changes?.length, 'changes exist');
    const draft = apply(source, changes);
    assert.equal(draft, expectedEdit, 'narrow edit');
    const undoProjection = sourceProjection(draft, after);
    const undo = richSourceChanges(undoProjection, doc);
    assert.ok(undo?.length, 'undo changes exist');
    assert.equal(apply(draft, undo), source, 'undo restores exact source');
    const redo = richSourceChanges(undoProjection, after);
    assert.equal(apply(draft, redo), draft, 'redo keeps edited source');
  };
  roundtrip(node => { node.content[0].text = node.content[0].text.replace('return "a \\" b"', 'return "a \\" B"'); },
    source.replace('return "a \\" b"', 'return "a \\" B"'));
  roundtrip(node => { node.attrs.caption = '新版 Caption $y_1+\\alpha$ English'; },
    source.replace('中文题注 $x^2$ mixed', '新版 Caption $y_1+\\alpha$ English'));
  roundtrip(node => { node.attrs.label = 'lst:two'; },
    source.replace('lst:one', 'lst:two'));
  roundtrip(node => { node.attrs.language = 'Java'; },
    source.replace('label={lst:one}]', 'label={lst:one},language=Java]'));
});

const have = command => {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const skipPdf = !have('xelatex') ? 'xelatex not available'
  : !havePyMuPDF() ? 'PyMuPDF not available' : false;
const pdfEnv = {...process.env, PYTHONIOENCODING: 'utf-8'};
const runPdf = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
  maxBuffer: 32 * 1024 * 1024, env: pdfEnv,
});
const probe = String.raw`
import json, os, sys
import pymupdf
root, name = sys.argv[1], sys.argv[2]
doc = pymupdf.open(os.path.join(root, name + '.pdf'))
pages = []
for page in doc:
    spans = []
    for block in page.get_text('dict')['blocks']:
        if block.get('type') != 0:
            continue
        for line in block.get('lines', []):
            for span in line.get('spans', []):
                spans.append({
                    'text': span.get('text', ''),
                    'font': span.get('font'),
                    'size': round(span.get('size', 0), 4),
                    'color': '#%06x' % span.get('color', 0),
                    'origin': [round(span['origin'][0], 3), round(span['origin'][1], 3)],
                    'bbox': [round(x, 3) for x in span['bbox']],
                })
    pages.append({'width': page.rect.width, 'height': page.rect.height, 'spans': spans})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;
function compilePdfFixture(fixtureName, name) {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step3-pdf-'));
  const source = readFileSync(new URL('./fixtures/xelatex-3e/' + fixtureName, import.meta.url), 'utf8');
  writeFileSync(join(root, `${name}.tex`), source);
  runPdf('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  runPdf('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  const fonts = runPdf('pdffonts', [join(root, `${name}.pdf`)], root);
  writeFileSync(join(root, 'probe.py'), probe);
  const pdf = JSON.parse(runPdf('python', ['probe.py', root, name], root));
  return {root, source, log, fonts, spans: pdf.pages.flatMap(page => page.spans), pages: pdf.pages};
}
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);

test('real XeLaTeX PDF matches listings fonts, colors, geometry, captions, labels and dialect', {skip: skipPdf}, () => {
  let result;
  try {
    result = compilePdfFixture('listings-zh.tex', 'main');
    const fixture = readFileSync(new URL('./fixtures/xelatex-3e/listings-zh.tex', import.meta.url), 'utf8');
    const parsed = parseDocument(fixture);
    const definitions = loadEnvironmentDefinitions(parsed.start);
    const nodes = parsed.blocks.flatMap(raw =>
      importBlocks(raw, {engine: 'xelatex', environmentDefinitions: definitions})).filter(node => node.type === 'codeBlock');
    assert.equal(nodes.length, 3);
    const [first, second, third] = nodes;
    const firstProfile = first.attrs.listingProfile;
    const secondProfile = second.attrs.listingProfile;
    const thirdProfile = third.attrs.listingProfile;
    assert.equal(first.attrs.language, 'Python');
    assert.equal(first.attrs.dialect, '2');
    assert.equal(first.attrs.caption, 'English caption $x^2$');
    assert.equal(first.attrs.label, 'lst:one');
    assert.equal(firstProfile.basicStyle.family, 'mono');
    assert.equal(firstProfile.basicStyle.sizePt, 9);
    assert.equal(firstProfile.basicStyle.baselinePt, 11);
    assert.equal(firstProfile.styles.keyword.weight, 'bold');
    assert.equal(firstProfile.styles.keyword.color, '#0000b4');
    assert.equal(firstProfile.styles.comment.color, '#008000');
    assert.equal(firstProfile.styles.comment.shape, 'italic');
    assert.equal(firstProfile.styles.string.color, '#b40000');
    assert.equal(firstProfile.captionStyle.family, 'roman');
    assert.equal(firstProfile.captionStyle.sizePt, 10);
    assert.ok(findToken(firstProfile, '"a \\" b"', 'string'));
    assert.equal(second.attrs.language, 'SQL');
    assert.equal(second.attrs.caption, '中文题注 mixed English $y_1+\\alpha$');
    assert.equal(second.attrs.label, 'lst:two');
    assert.equal(secondProfile.styles.keyword.color, '#dc6400');
    assert.equal(secondProfile.styles.keyword.weight, 'bold');
    assert.equal(secondProfile.styles.keyword2.color, '#008000');
    assert.equal(secondProfile.styles.keyword2.weight, 'normal');
    assert.equal(secondProfile.captionStyle.sizePt, 10);
    assert.equal(third.attrs.language, 'C++');
    assert.equal(third.attrs.dialect, '11');
    assert.ok(third.attrs.listingSource.includes('language=Python,language={[11]C++}'));
    assert.equal(findToken(thirdProfile, 'auto', 'keyword')?.type, 'keyword');
    assert.equal(findToken(thirdProfile, 'nullptr', 'keyword')?.type, 'keyword');

    for (const font of ['LMMono9-Regular', 'LMMonoLt10-Bold', 'LMMono10-Italic',
      'LMRoman10-Regular', 'FandolSong-Regular', 'CMMI10', 'CMR7', 'CMR10']) {
      assert.ok(result.fonts.includes(font) || result.spans.some(span => span.font?.includes(font)),
        `PDF font ${font}`);
    }
    const defSpan = spanWith(result.spans, 'def', 'LMMonoLt10-Bold');
    const returnSpan = spanWith(result.spans, 'return', 'LMMonoLt10-Bold');
    const commentSpan = spanWith(result.spans, 'line', 'LMMono10-Italic');
    const stringSpan = spanWith(result.spans, 'b"', 'LMMono9-Regular');
    const selectSpan = spanWith(result.spans, 'select', 'LMMonoLt10-Bold');
    const intSpan = spanWith(result.spans, 'INT', 'LMMono9-Regular');
    const secondCommentSpan = spanWith(result.spans, 'comment', 'LMMono10-Italic');
    const autoSpan = spanWith(result.spans, 'auto', 'LMMonoLt10-Bold');
    const nullptrSpan = spanWith(result.spans, 'nullptr', 'LMMonoLt10-Bold');
    for (const [label, span] of Object.entries({defSpan, returnSpan, commentSpan, stringSpan,
      selectSpan, intSpan, secondCommentSpan, autoSpan, nullptrSpan}))
      assert.ok(span, `PDF span ${label}`);
    assert.equal(defSpan.color, firstProfile.styles.keyword.color);
    assert.equal(returnSpan.color, firstProfile.styles.keyword.color);
    assert.equal(commentSpan.color, firstProfile.styles.comment.color);
    assert.equal(stringSpan.color, firstProfile.styles.string.color);
    assert.equal(selectSpan.color, secondProfile.styles.keyword.color);
    assert.equal(intSpan.color, secondProfile.styles.keyword2.color);
    assert.equal(secondCommentSpan.color, secondProfile.styles.comment.color);
    assert.equal(autoSpan.color, thirdProfile.styles.keyword.color);
    assert.equal(nullptrSpan.color, thirdProfile.styles.keyword.color);
    const pdfScale = 72 / 72.27;
    near(defSpan.size, firstProfile.basicStyle.sizePt * pdfScale, 0.06, 'listing font size');
    near(commentSpan.size, firstProfile.basicStyle.sizePt * pdfScale, 0.06, 'comment font size');
    const lineDiff = Math.abs((returnSpan.origin[1] - commentSpan.origin[1]) - firstProfile.basicStyle.baselinePt * pdfScale);
    assert.ok(lineDiff < 0.2, `listing baseline ${lineDiff}`);
    const captionSpan = spanWith(result.spans, 'English', 'LMRoman10-Regular');
    assert.ok(captionSpan, 'English caption span');
    near(captionSpan.size, firstProfile.captionStyle.sizePt * pdfScale, 0.06, 'caption font size');
    assert.ok(captionSpan.origin[1] < defSpan.origin[1], 'caption above listing');
    const chineseCaption = result.spans.find(span => span.text.includes('中文题注'));
    assert.ok(chineseCaption?.font.includes('FandolSong'), 'Chinese caption font');
    const mathCaption = result.spans.filter(span => Math.abs(span.origin[1] - chineseCaption.origin[1]) < 3);
    assert.ok(mathCaption.some(span => span.font.includes('CMMI10') && span.text.includes('y')));
    assert.ok(mathCaption.some(span => span.font.includes('CMR7') && span.text.includes('1')));
    const captionLine = result.spans.filter(span =>
      Math.abs(span.origin[1] - chineseCaption.origin[1]) < 0.6 && span.bbox[1] > chineseCaption.bbox[1] - 2);
    const captionLeft = Math.min(...captionLine.map(span => span.bbox[0]));
    const captionRight = Math.max(...captionLine.map(span => span.bbox[2]));
    const page = result.pages[0];
    near((captionLeft + captionRight) / 2, page.width / 2, 1.5, 'caption centered');
    const firstListingLines = result.spans.filter(span =>
      span.origin[1] > defSpan.origin[1] - 5 && span.origin[1] < returnSpan.origin[1] + 5);
    const codeLeft = Math.min(...firstListingLines.map(span => span.bbox[0]));
    assert.ok(codeLeft > 120 && codeLeft < 145, `listing starts at text margin: ${codeLeft}`);
    const pageText = result.spans.map(span => span.text).join('');
    assert.match(pageText, /Labels:\s*1\s*and\s*2\./);
  } finally {
    if (result?.root) rmSync(result.root, {recursive: true, force: true});
  }
});

test('real XeLaTeX PDF compiles every supported language sample with expected token colors', {skip: skipPdf}, () => {
  let result;
  try {
    result = compilePdfFixture('listings-languages.tex', 'languages');
    const pageText = result.spans.map(span => span.text).join('');
    for (const needle of ['Foo', 'Bar', 'Main', 'Widget', 'select', 'INT', 'echo', 'local', 'Mixed', 'section'])
      assert.ok(pageText.includes(needle), `PDF contains ${needle}`);
    assert.ok(result.spans.some(span => span.text.includes('def') && span.color === '#0000b4' &&
      span.font.includes('LMMonoLt10-Bold')), 'Python keyword');
    assert.ok(result.spans.some(span => (span.text.includes('line') || span.text.includes('comment')) &&
      span.color === '#008000' && span.font.includes('LMMono10-Italic')), 'line comment');
    assert.ok(result.spans.some(span => span.text.includes('nullptr') && span.color === '#0000b4' &&
      span.font.includes('LMMonoLt10-Bold')), 'C++11 keyword');
    assert.ok(result.spans.some(span => span.text.includes('select') && span.color === '#0000b4'), 'SQL keyword');
    assert.ok(result.spans.some(span => span.text.includes('echo') && span.color === '#0000b4'), 'sh keyword');
    assert.ok(result.spans.some(span => span.text.includes('section') && span.color === '#0000b4' ||
      span.text.includes('\\section')), 'TeX texcs');
  } finally {
    if (result?.root) rmSync(result.root, {recursive: true, force: true});
  }
});

test('penalty-only heading patches preserve the adjacent listings source mapping',()=>{
  const patch=String.raw`\usepackage{etoolbox,listings}
\makeatletter
\patchcmd{\@afterheading} % separable argument trivia
  {\clubpenalty\@M}{\clubpenalties 2 \@M \@M}{}{}
\patchcmd{\@afterheading}
  {\clubpenalty\@clubpenalty}{\clubpenalties 1 \@clubpenalty}{}{}
\makeatother`;
  const body=String.raw`\subsubsection{Example}
\leavevmode
\begin{lstlisting}
Initial code.
\end{lstlisting}`;
  for(const engine of ['xelatex','lualatex']){
    const importWith=preamble=>importBlocks(body,{engine,documentClass:'article',
      environmentDefinitions:loadEnvironmentDefinitions('\\documentclass{article}\n'+preamble+'\n\\begin{document}\n',{engine})});
    const nodes=importWith(patch);
    assert.deepEqual(nodes.map(node=>node.type),['heading','layoutCommand','codeBlock'],engine);
    assert.equal(nodes[1].attrs.command,'\\leavevmode');
    assert.ok(importWith(patch.replace('{}{}',()=>'{\\leavevmode}{}')).some(node=>node.type==='raw'));
    assert.ok(importWith(patch.replace('\\clubpenalties 2 \\@M \\@M',()=> '\\everypar{}')).some(node=>node.type==='raw'));
  }
});

test('after a stock subsubsection, leavevmode keeps the following listings body editable',()=>{
  const preamble='\\documentclass{article}\r\n\\usepackage{listings}\r\n\\begin{document}\r\n';
  const listing=['\\begin{lstlisting}','MarkerLine','\\end{lstlisting}'].join('\r\n');
  const body=['\\subsubsection{Proof}','\\leavevmode',listing].join('\r\n');
  const source=preamble+body+'\r\n\\end{document}\r\n';
  for(const engine of ['xelatex','lualatex']){
    const definitions=loadEnvironmentDefinitions(preamble,{engine});
    const options={engine,documentClass:'article',environmentDefinitions:definitions};
    const content=importBlocks(body,options);
    assert.deepEqual(content.map(node=>node.type),['heading','layoutCommand','codeBlock']);
    assert.equal(content[1].attrs.command,'\\leavevmode');
    const doc={type:'doc',content};
    const projection=sourceProjection(source,doc);
    assert.ok(projection);
    const edited=structuredClone(doc);
    edited.content[2].content[0].text='ChangedLine';
    const changes=richSourceChanges(projection,edited);
    assert.ok(changes);
    const draft=changes.reduceRight((text,{from,to,insert})=>text.slice(0,from)+insert+text.slice(to),source);
    assert.equal(draft,source.replace('MarkerLine','ChangedLine'));
    assert.equal(importBlocks('\\leavevmode\r\n'+listing,options)[0].type,'raw');
    const shaped=loadEnvironmentDefinitions(preamble.replace('\\begin{document}','\\usepackage{titlesec}\r\n\\begin{document}'),{engine});
    assert.ok(importBlocks(body,{...options,environmentDefinitions:shaped}).some(node=>node.type==='raw'));
  }
});
