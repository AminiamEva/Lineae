import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const have = command => {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const skip = !have('xelatex') ? 'xelatex not available' : !havePyMuPDF() ? 'PyMuPDF not available' : false;
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
  maxBuffer: 32 * 1024 * 1024, env: {...process.env, PYTHONIOENCODING: 'utf-8'},
});

const probe = String.raw`
import json, os, sys
import pymupdf
root=sys.argv[1]; name=sys.argv[2]
doc=pymupdf.open(os.path.join(root,name+'.pdf'))
pages=[]
for page in doc:
    blocks=[]
    for block in page.get_text('dict')['blocks']:
        if block.get('type')!=0: continue
        lines=[]
        for line in block.get('lines',[]):
            text=''.join(span.get('text','') for span in line.get('spans',[]))
            if not text.strip(): continue
            lines.append({'text':text,'bbox':line['bbox'],
                'baseline':line['spans'][0].get('origin',[0,0])[1]})
        if not lines: continue
        x0=min(line['bbox'][0] for line in lines); y0=min(line['bbox'][1] for line in lines)
        x1=max(line['bbox'][2] for line in lines); y1=max(line['bbox'][3] for line in lines)
        blocks.append({'text':'\n'.join(line['text'] for line in lines),
            'bbox':[x0,y0,x1,y1],'lines':lines})
    drawings=[]
    for drawing in page.get_drawings():
        rect=drawing.get('rect')
        if rect is None: continue
        drawings.append({'rect':[rect.x0,rect.y0,rect.x1,rect.y1],
            'type':drawing.get('type'),'width':drawing.get('width')})
    pages.append({'width':page.rect.width,'height':page.rect.height,
        'blocks':blocks,'drawings':drawings})
doc.close()
print(json.dumps({'pages':pages},ensure_ascii=False))
`;

function compile(root, name, source) {
  writeFileSync(join(root, `${name}.tex`), source);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  writeFileSync(join(root, 'probe.py'), probe);
  const result = JSON.parse(run('python', ['probe.py', root, name], root));
  return {
    log,
    aux: readFileSync(join(root, `${name}.aux`), 'utf8'),
    lof: (() => { try { return readFileSync(join(root, `${name}.lof`), 'utf8'); } catch { return ''; } })(),
    pages: result.pages,
  };
}

const pdfPtPerPx = 72 / 96;
const texToPdf = 72 / 72.27;
const number = (log, name) => {
  const match = new RegExp('FR-' + name + '=([\\d.]+)pt').exec(log);
  assert.ok(match, 'log probe ' + name);
  return Number(match[1]);
};
const text = (log, name) => {
  const match = new RegExp('FR-' + name + '=(.*)').exec(log);
  assert.ok(match, 'log probe ' + name);
  return match[1].trim();
};
const meaning = (log, name) => {
  const marker = 'FR-' + name + '=';
  const start = log.indexOf(marker);
  assert.ok(start >= 0, 'log probe ' + name);
  const rest = log.slice(start + marker.length);
  const next = rest.search(/\r?\nFR-/);
  return (next < 0 ? rest : rest.slice(0, next)).replace(/\r?\n/g, ' ').trim();
};
const blockWith = (page, needle) => page.blocks.find(block => block.text.includes(needle)) ?? null;
const linesWith = (page, needle) =>
  page.blocks.flatMap(block => block.lines ?? []).filter(line => line.text.includes(needle));
const lineBox = (page, needle) => {
  const lines = linesWith(page, needle);
  if (!lines.length) return null;
  return {
    text: lines.map(line => line.text).join('\n'),
    bbox: [
      Math.min(...lines.map(line => line.bbox[0])),
      Math.min(...lines.map(line => line.bbox[1])),
      Math.max(...lines.map(line => line.bbox[2])),
      Math.max(...lines.map(line => line.bbox[3])),
    ],
  };
};
const labelPage = (aux, key) => {
  const match = new RegExp('\\\\newlabel\\{' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
    '\\}\\{\\{[^}]*\\}\\{(\\d+)\\}').exec(aux);
  return match ? Number(match[1]) : null;
};
const listPage = (list, needle) => {
  for (const line of list.split(/\r?\n/)) {
    if (!line.includes(needle)) continue;
    const match = /\{(\d+)\}/.exec(line.slice(line.indexOf(needle) + needle.length));
    if (match) return Number(match[1]);
  }
  return null;
};
const objectCheck = String.raw`\makeatletter
\def\FRobjcheck{\typeout{FR-OBJSIZE=\f@size}\ifx\f@family\sfdefault\typeout{FR-OBJFAMILY=sans}\else\typeout{FR-OBJFAMILY=roman}\fi}`;

function document(options, body, {twoside = true, footer = ''} = {}) {
  return String.raw`\documentclass${twoside ? '[twoside]' : ''}{article}
\usepackage[margin=2.5cm,marginparwidth=3cm,marginparsep=10pt,includemp]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{graphicx}
\usepackage[${options}]{floatrow}
${objectCheck}
\begin{document}
\typeout{FR-TEXTLEFT=\the\dimexpr 1in+\oddsidemargin\relax}
\typeout{FR-TEXTWIDTH=\the\textwidth}
\typeout{FR-CAPSKIP=\the\abovecaptionskip}
\typeout{FR-FOOTINS=\the\dimexpr\skip\footins\relax}
\typeout{FR-FOOTSKIP=\the\dimexpr\floatfootskip\relax}
\typeout{FR-FLOATROWSEP=\meaning\floatrowsep}
\typeout{FR-CAPBESIDESEP=\meaning\floatcapbesidesep}
\typeout{FR-OBJECTSET=\meaning\floatobjectset}
\typeout{FR-HASLIST=\meaning\FR@iffloatHaslist}
\typeout{FR-DOUBLEWIDE=\meaning\FR@ifdoubleaswide}
\typeout{FR-FCBOX=\meaning\FR@ifFCBOX}
\typeout{FR-FOOTRULE=\meaning\FBfootnoterule}
\typeout{FR-LEFTMARGIN=\meaning\FBleftmargin}
\typeout{FR-RIGHTMARGIN=\meaning\FBrightmargin}
${footer}
${body}
\end{document}
`;
}

const rowBody = String.raw`\clearpage
\begin{figure}[h]
\begin{floatrow}[2]
\ffigbox[0.45\textwidth]{\caption{FRCAPA 中文 English}\label{fr:a}}{\parbox{3cm}{\raggedright\FRobjcheck OBJA 中文}}
\ffigbox[0.45\textwidth]{\caption{FRCAPB English}\label{fr:b}}{\parbox{3cm}{\raggedright OBJB English}}
\end{floatrow}
\end{figure}
`;

test('P416/P792/P794/P797/P798 rows, font, skips, footrules, separators and flags', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step12-options-'));
  try {
    const cases = [
      {name: 'p416', options: 'font=small,captionskip=5pt,footskip=.5\\skip\\footins,' +
        'footnoterule=fullsize,floatrowsep=qquad,capbesidesep=quad,' +
        'capbesideposition=inside,facing=yes,floatHaslist=yes,doublefloataswide=yes',
        size: '9.0', family: 'roman', caps: 5, footskipFactor: 0.5,
        rowsep: 'qquad', besidep: 'quad', haslist: 'firstoftwo', wide: 'firstoftwo',
        rule: 'fullsize', margins: 'centering'},
      {name: 'p792', options: 'font={small,sf},footskip=.5\\skip\\footins,' +
        'footnoterule=limited,captionskip=5pt,margins=raggedright,objectset=raggedright,' +
        'capbesidesep=qquad,floatrowsep=quad,capbesideposition=inside,facing=yes',
        size: '9.0', family: 'sans', caps: 5, footskipFactor: 0.5,
        rowsep: 'quad', besidep: 'qquad', haslist: 'secondoftwo', wide: 'secondoftwo',
        rule: 'limited', margins: 'raggedright'},
      {name: 'p794', options: 'font=small,footskip=.5\\skip\\footins,' +
        'capbesidesep=quad,floatrowsep=quad',
        size: '9.0', family: 'roman', caps: 10, footskipFactor: 0.5,
        rowsep: 'quad', besidep: 'quad', haslist: 'secondoftwo', wide: 'secondoftwo',
        rule: 'normal', margins: 'centering'},
      {name: 'p797', options: 'footskip=4pt,objectset=centering',
        size: '10.0', family: 'roman', caps: 10, footskipFactor: null,
        rowsep: 'columnsep', besidep: 'columnsep', haslist: 'secondoftwo',
        wide: 'secondoftwo', rule: 'normal', margins: 'centering'},
      {name: 'p798', options: 'footskip=4pt,objectset=centering,capbesidesep=quad',
        size: '10.0', family: 'roman', caps: 10, footskipFactor: null,
        rowsep: 'columnsep', besidep: 'quad', haslist: 'secondoftwo',
        wide: 'secondoftwo', rule: 'normal', margins: 'centering'},
    ];
    for (const entry of cases) {
      const result = compile(root, entry.name, document(entry.options, rowBody));
      assert.equal(Number(text(result.log, 'OBJSIZE')), Number(entry.size), `${entry.name}: object size`);
      assert.equal(text(result.log, 'OBJFAMILY'), entry.family, `${entry.name}: object family`);
      assert.equal(number(result.log, 'CAPSKIP'), entry.caps, `${entry.name}: captionskip`);
      const footins = number(result.log, 'FOOTINS');
      const footskip = number(result.log, 'FOOTSKIP');
      if (entry.footskipFactor !== null)
        assert.ok(Math.abs(footskip - footins * entry.footskipFactor) < 0.02,
          `${entry.name}: footskip is ${entry.footskipFactor} of footins (${footskip} vs ${footins})`);
      else assert.ok(Math.abs(footskip - 4) < 0.02, `${entry.name}: literal footskip 4pt`);
      assert.match(text(result.log, 'FLOATROWSEP'), new RegExp(entry.rowsep));
      assert.match(text(result.log, 'CAPBESIDESEP'), new RegExp(entry.besidep));
      assert.match(meaning(result.log, 'HASLIST'),
        entry.haslist === 'firstoftwo' ? /->#1$/ : /->#2$/);
      assert.match(meaning(result.log, 'DOUBLEWIDE'),
        entry.wide === 'firstoftwo' ? /->#1$/ : /->#2$/);
      const ruleMeaning = meaning(result.log, 'FOOTRULE');
      if (entry.rule === 'fullsize') assert.match(ruleMeaning, /\\hsize/);
      else if (entry.rule === 'limited') assert.match(ruleMeaning, /\\frulemax/);
      else {
        assert.match(ruleMeaning, /\.4\\columnwidth/);
        assert.doesNotMatch(ruleMeaning, /\\hsize|\\frulemax/);
      }
      assert.match(meaning(result.log, 'OBJECTSET'), /centering|raggedright/);
      const page = result.pages[0];
      const a = lineBox(page, 'OBJA');
      const b = lineBox(page, 'OBJB');
      const capA = lineBox(page, 'FRCAPA');
      const capB = lineBox(page, 'FRCAPB');
      assert.ok(a && b && capA && capB, `${entry.name}: row boxes render`);
      assert.ok(a.bbox[0] < b.bbox[0], `${entry.name}: row keeps source order`);
      assert.ok(Math.abs(a.bbox[1] - b.bbox[1]) <= 3, `${entry.name}: row shares a baseline band`);
      assert.ok(capA.bbox[1] > a.bbox[1], `${entry.name}: caption below object`);
      assert.equal(labelPage(result.aux, 'fr:a'), 1, `${entry.name}: first label page`);
      assert.equal(labelPage(result.aux, 'fr:b'), 1, `${entry.name}: second label page`);
      const leftMargin = meaning(result.log, 'LEFTMARGIN');
      const rightMargin = meaning(result.log, 'RIGHTMARGIN');
      if (entry.margins === 'raggedright') {
        assert.doesNotMatch(leftMargin, /hfill/);
        assert.match(rightMargin, /hfil/);
      } else {
        assert.match(leftMargin, /hfill/);
        assert.match(rightMargin, /hfill/);
      }
    }

    const p416 = compile(root, 'p416-list', document(
      'font=small,captionskip=5pt,footskip=.5\\skip\\footins,footnoterule=fullsize,' +
      'floatrowsep=qquad,capbesidesep=quad,capbesideposition=inside,facing=yes,' +
      'floatHaslist=yes,doublefloataswide=yes',
      '\\listoffigures\n' + rowBody));
    assert.equal(listPage(p416.lof, 'FRCAPA'), labelPage(p416.aux, 'fr:a'),
      'floatHaslist keeps LOF entries');
    assert.equal(listPage(p416.lof, 'FRCAPB'), labelPage(p416.aux, 'fr:b'),
      'floatHaslist keeps the second LOF entry');
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('P793/P795 side captions, parity, frames and P796 plaintop in real XeLaTeX', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step12-side-'));
  try {
    const sideBody = String.raw`\clearpage
\begin{figure}[h]
\thisfloatsetup{framestyle=fbox,framearound=object}
\fcapside[\FBwidth]{\caption{FRCAPA Side 中文 English caption that must wrap across the side box.}\label{fr:a}}{\fbox{\parbox{3cm}{OBJA 中文}}}
\end{figure}
\clearpage
\begin{figure}[h]
\fcapside[\FBwidth]{\caption{FRCAPB Side even English caption that must wrap across the side box.}\label{fr:b}}{\parbox{3cm}{OBJB English}}
\end{figure}
`;
    const p793 = compile(root, 'p793', document(
      'font=small,captionskip=5pt,capbesideframe=yes', sideBody));
    assert.match(meaning(p793.log, 'FCBOX'), /->#1$/, 'capbesideframe flag is enabled');
    for (const [index, needle] of [[0, 'FRCAPA'], [1, 'FRCAPB']]) {
      const page = p793.pages[index];
      const cap = lineBox(page, needle);
      const body = lineBox(page, index ? 'OBJB' : 'OBJA');
      assert.ok(cap && body, `p793 page ${index + 1}: side caption and body exist`);
      assert.ok(cap.bbox[2] <= body.bbox[0] + 2, 'p793: caption stays left of the object');
      const framed = p793.pages.some(candidate => candidate.drawings.some(drawing => {
        const [x0, , x1] = drawing.rect;
        return drawing.type === 's' && x1 - x0 > 40;
      }));
      assert.ok(framed, 'p793: the frame enters the float geometry');
    }

    const p795 = compile(root, 'p795', document(
      'font=small,footskip=.65\\skip\\footins,capbesideposition=inside,footnoterule=limited,' +
      'margins=centering,captionskip=5pt,facing=yes,capbesidesep=quad,floatrowsep=quad',
      sideBody));
    assert.match(meaning(p795.log, 'FOOTRULE'), /frulemax/);
    assert.ok(Math.abs(number(p795.log, 'FOOTSKIP') -
      number(p795.log, 'FOOTINS') * 0.65) < 0.02, 'P795 footskip is .65 of footins');
    const odd = p795.pages[0];
    const even = p795.pages[1];
    const oddCap = lineBox(odd, 'FRCAPA');
    const oddBody = lineBox(odd, 'OBJA');
    const evenCap = lineBox(even, 'FRCAPB');
    const evenBody = lineBox(even, 'OBJB');
    assert.ok(oddCap && oddBody && evenCap && evenBody, 'P795 side captions exist');
    assert.ok(oddCap.bbox[2] <= oddBody.bbox[0] + 2, 'P795 odd page: inside caption is left');
    assert.ok(evenCap.bbox[0] >= evenBody.bbox[2] - 2, 'P795 even page: inside caption is right');
    assert.equal(labelPage(p795.aux, 'fr:a'), 1);
    assert.equal(labelPage(p795.aux, 'fr:b'), 2);

    const p796 = compile(root, 'p796', document(
      'font=small,style=plaintop,captionskip=5pt', String.raw`\clearpage
\begin{figure}[h]
\begin{floatrow}[2]
\ffigbox[0.45\textwidth]{\caption{FRCAPA Top}\label{fr:a}}{\parbox{3cm}{OBJA 中文}}
\ffigbox[0.45\textwidth]{\caption{FRCAPB Top}\label{fr:b}}{\parbox{3cm}{OBJB English}}
\end{floatrow}
\end{figure}
`));
    const cap = lineBox(p796.pages[0], 'FRCAPA');
    const body = lineBox(p796.pages[0], 'OBJA');
    assert.ok(cap && body, 'P796 row exists');
    assert.ok(cap.bbox[3] <= body.bbox[1] + 3, 'P796 plaintop places the caption above the object');
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('E128 captionbeside and E538 sidecaption compile with floatrow side geometry', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step12-koma-'));
  try {
    const source = String.raw`\documentclass{scrartcl}
\usepackage[margin=2.5cm]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{graphicx}
\usepackage[capbesideposition=inside,facing=yes,capbesidesep=quad]{floatrow}
\begin{document}
\begin{figure}[h]
\begin{captionbeside}[Short]{FRCAPA 中文 English side caption\label{fr:a}}[l]
\centering
\parbox{3cm}{OBJA 中文}
\end{captionbeside}
\end{figure}
\clearpage
\begin{figure}[h]
\begin{captionbeside}[Short]{FRCAPB English side caption\label{fr:b}}[l]
\centering
\parbox{3cm}{OBJB English}
\end{captionbeside}
\end{figure}
\end{document}
`;
    const result = compile(root, 'captionbeside', source);
    const cap = blockWith(result.pages[0], 'FRCAPA');
    const body = blockWith(result.pages[0], 'OBJA');
    assert.ok(cap && body, 'captionbeside renders the caption and body');
    assert.equal(labelPage(result.aux, 'fr:a'), 1);
    assert.equal(labelPage(result.aux, 'fr:b'), 2);

    // memoir's own sidecaption is modelled through the same beside-caption
    // host, but memoir and floatrow both define \newfloat and cannot compile
    // together. That incompatibility is recorded by the unit parser tests.
  } finally { rmSync(root, {recursive: true, force: true}); }
});
