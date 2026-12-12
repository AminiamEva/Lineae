import test from 'node:test';
import assert from 'node:assert/strict';

import {
  readPageFurniture, writePageFurniture, pageFurnitureText, furnitureSlots, furnitureTextKey, explicitMarks, titlepsPageMarks,
  PAGE_FIELD, LEFTMARK_FIELD, RIGHTMARK_FIELD,
} from '../apps/web/latex/page-furniture.mjs';

test('titleps uses the selected named style and TeX page marks',()=>{
  const source=[
    '\\documentclass[twoside]{article}',
    '\\usepackage{titleps}',
    '\\newpagestyle{custom}[\\small\\sffamily\\slshape]{\\sethead[Even: \\sectiontitle][][\\thesection]{Odd: \\sectiontitle}{}{\\thesection}\\setfoot{}{Page \\usepage}{}}',
    '\\pagestyle{custom}',
  ].join('\n');
  const headings=['Alpha','Beta','Gamma','Delta'].map((text,index)=>
    ({command:'section',page:Math.floor(index/2),number:String(index+1),text}));
  const furniture=readPageFurniture(source,'','xelatex');
  assert.equal(furniture.style,'titleps');
  assert.deepEqual(furniture.titlepsFont,{size:9,baseline:11,sans:true,oblique:true,bold:false});
  const parity=index=>index%2?'even':'odd';
  const selected=titlepsPageMarks(headings,3,furniture.titlepsMarks,true,parity);
  const left=selected.map((titleps,index)=>
    pageFurnitureText(furnitureSlots(furniture,'header',index+1).left,index+1,{titleps}));
  assert.deepEqual(left,['Odd: Alpha','Even: Delta','Odd: Delta']);
  const top=titlepsPageMarks(headings,3,'topmarks',true,parity);
  assert.deepEqual(top.map(marks=>marks.section.text),['Alpha','Beta','Delta']);
  assert.equal(pageFurnitureText(furnitureSlots(furniture,'footer',2).center,2),'Page 2');
});

test('only literal top-level furniture slots are ignored in the body layout key',()=>{
  const source=String.raw`\fancyhead[L]{Chapter \leftmark}\setlength{\headheight}{16pt}`;
  assert.equal(furnitureTextKey(source),furnitureTextKey(source.replace('Chapter','Section')));
  assert.notEqual(furnitureTextKey(source),furnitureTextKey(source.replace('16pt','18pt')));
  assert.notEqual(furnitureTextKey(source),furnitureTextKey(source.replace('Chapter',String.raw`\newgeometry{margin=1in}`)));
  const hidden=String.raw`\ifdefined\x \fancyhead[L]{Chapter}\fi`;
  assert.notEqual(furnitureTextKey(hidden),furnitureTextKey(hidden.replace('Chapter','Section')));
});

test('reads plain and empty page styles', () => {
  const plain = readPageFurniture('\\documentclass{article}');
  assert.equal(plain.style, 'plain');
  assert.equal(plain.headerEnabled, false);
  assert.equal(plain.footerEnabled, true);
  assert.equal(pageFurnitureText(plain.footer.center.odd, 1), '1');
  const empty = readPageFurniture('\\documentclass{article}\n\\pagestyle{empty}');
  assert.equal(empty.style, 'empty');
  assert.equal(empty.headerEnabled, false);
  assert.equal(empty.footerEnabled, false);
});

test('reads and writes all twelve fancyhdr slots', () => {
  const source = [
    '\\documentclass[a4paper]{article}',
    '\\usepackage{fancyhdr}',
    '\\pagestyle{fancy}',
    '\\fancyhf{}',
    '\\fancyhead[LE]{Even left}',
    '\\fancyhead[RO]{Odd right}',
    '\\fancyfoot[CO]{Page \\thepage}',
    '\\renewcommand{\\headrulewidth}{0.8pt}',
  ].join('\n');
  const state = readPageFurniture(source);
  assert.equal(state.oddEven, true);
  assert.equal(state.header.left.even, 'Even left');
  assert.equal(state.header.right.odd, 'Odd right');
  assert.equal(pageFurnitureText(state.footer.center.odd, 4), 'Page 4');
  assert.equal(furnitureSlots(state, 'header', 2).left, 'Even left');
  assert.equal(state.rules.headWidth, '0.8pt');

  const written = writePageFurniture(source, state);
  assert.match(written, /\\documentclass\[a4paper, twoside\]\{article\}/);
  assert.match(written, /\\fancyhead\[LE\]\{Even left\}/);
  assert.match(written, /\\fancyhead\[RO\]\{Odd right\}/);
  assert.match(written, /\\fancyfoot\[CO\]\{Page \\thepage\}/);
  assert.doesNotMatch(written, /@@lineae-page@@/);
  const readBack = readPageFurniture(written);
  assert.equal(readBack.header.left.even, 'Even left');
  assert.equal(readBack.header.right.odd, 'Odd right');
});

test('plain footer toggles without adding fancyhdr', () => {
  const source = '\\documentclass{article}\r\n\\begin{document}\r\n';
  const state = readPageFurniture(source);
  assert.equal(writePageFurniture(source, state), source);
  const empty = writePageFurniture(source, {...state, footerEnabled: false});
  assert.match(empty, /\\pagestyle\{empty\}/);
  assert.doesNotMatch(empty, /fancy/);
  assert.equal(readPageFurniture(empty).footerEnabled, false);
  assert.equal(writePageFurniture(empty, state), source);
});

test('custom header inherits the default footer and can be toggled independently', () => {
  const source = '\\documentclass{article}\n\\begin{document}\n';
  const state = readPageFurniture(source);
  state.headerEnabled = true;
  state.header.left.odd = state.header.left.even = 'Draft heading';
  const custom = writePageFurniture(source, state);
  assert.match(custom, /\\usepackage\{fancyhdr\}/);
  assert.doesNotMatch(custom, /\\fancyfoot/);
  const readBack = readPageFurniture(custom);
  assert.equal(readBack.headerEnabled, true);
  assert.equal(readBack.footerEnabled, true);
  const headerOnly = writePageFurniture(custom, {...readBack, footerEnabled: false});
  assert.match(headerOnly, /\\fancyfoot\{\}/);
  assert.equal(readPageFurniture(headerOnly).footerEnabled, false);
  const plain = writePageFurniture(custom, {...readBack, headerEnabled: false});
  assert.doesNotMatch(plain, /\\usepackage\{fancyhdr\}|\\fancyfoot/);
  const restored = readPageFurniture(plain);
  assert.equal(restored.headerEnabled, false);
  assert.equal(restored.header.left.odd, 'Draft heading');
  assert.equal(restored.footerEnabled, true);
});

test('the last pagestyle wins and thispagestyle comes from the body', () => {
  const state = readPageFurniture('\\pagestyle{headings}\n\\pagestyle{plain}');
  assert.equal(state.style, 'plain');
  assert.equal(state.headerEnabled, false);
  assert.equal(state.footerEnabled, true);

  const first = readPageFurniture('\\pagestyle{headings}', '\\thispagestyle{empty}\n\\section{棣栭〉}');
  assert.equal(first.firstPage, 'empty');
  assert.equal(readPageFurniture('\\pagestyle{headings}').firstPage, '');
});

test('amsclass running heads centre the mark and keep the page number in the margin', () => {
  // amsclass executes \ExecuteOptions{...,twoside,...}.
  const twoside = readPageFurniture('\\documentclass{amsart}\\pagestyle{headings}');
  assert.equal(twoside.style, 'headings');
  assert.equal(twoside.headerEnabled, true);
  assert.equal(twoside.header.center.odd, RIGHTMARK_FIELD);
  assert.equal(twoside.header.center.even, LEFTMARK_FIELD);
  // A oneside class uses the odd head on every page.
  const oneside = readPageFurniture('\\documentclass[oneside]{amsart}\\pagestyle{headings}');
  assert.equal(oneside.header.center.odd, RIGHTMARK_FIELD);
  assert.equal(oneside.header.center.even, RIGHTMARK_FIELD);
  // article keeps the plain page-number header.
  const article = readPageFurniture('\\documentclass{article}\\pagestyle{headings}');
  assert.equal(article.header.right.odd, PAGE_FIELD);
  assert.equal(article.header.center.odd, '');
});

test('myheadings takes its marks only from explicit commands', () => {
  assert.deepEqual(explicitMarks('Body\\markboth{Left side}{Right side}more'),
    {left: 'Left side', right: 'Right side'});
  assert.deepEqual(explicitMarks('\\markright{Only right}'), {left: '', right: 'Only right'});
  assert.equal(explicitMarks('no marks'), null);
  assert.equal(explicitMarks('\\section{Heading}'), null);
});

test('toggling either region preserves formatting in the other authored fancyhdr region', () => {
  const source = '\\usepackage{fancyhdr}\n\\pagestyle{fancy}\n\\fancyhead[L]{\\textbf{Heading}}\n\\fancyfoot[C]{\\textit{Footer}}\n\\begin{document}\n';
  const original = readPageFurniture(source);
  const headerOnly = writePageFurniture(source,{...original,footerEnabled:false});
  const footerOnly = writePageFurniture(source,{...original,headerEnabled:false});
  assert.doesNotMatch(headerOnly.slice(source.indexOf('\\begin{document}')), /\\fancyhead/);
  assert.doesNotMatch(footerOnly.slice(source.indexOf('\\begin{document}')), /\\fancyfoot/);
  assert.equal(readPageFurniture(headerOnly).footerEnabled,false);
  assert.equal(readPageFurniture(footerOnly).headerEnabled,false);
});

test('a named fancypagestyle does not clear the document style', () => {
  const preamble = [
    '\\usepackage{fancyhdr}',
    '\\pagestyle{fancy}',
    '\\fancyhf{}',
    '\\fancyhead[RO,LE]{\\thepage}',
    '\\renewcommand{\\headrulewidth}{0.4pt}',
    '\\fancypagestyle{firstpage}',
    '{',
    '  \\fancyhf{}',
    '  \\renewcommand{\\headrulewidth}{0pt}',
    '}',
  ].join('\n');
  const state = readPageFurniture(preamble, '\\thispagestyle{firstpage}\nTitle');
  assert.equal(pageFurnitureText(state.header.right.odd, 2), '2');
  assert.equal(pageFurnitureText(state.header.left.even, 2), '2');
  assert.equal(state.footer.center.odd, '');
  assert.equal(state.firstPage, 'empty');
});

test('LastPage resolves to the final page and fancyheadings aliases fancyhdr',()=>{
  const source='\\documentclass{article}\n\\usepackage{fancyheadings}\n\\pagestyle{fancy}\n\\fancyfoot[C]{Page \\thepage\\ of \\pageref{LastPage}}';
  const state=readPageFurniture(source,'','xelatex');
  assert.equal(state.footer.center.odd,'Page @@lineae-page@@ of @@lineae-lastpage@@');
  assert.equal(pageFurnitureText(state.footer.center.odd,2,{total:9}),'Page 2 of 9');
  const written=writePageFurniture(source,state,'xelatex');
  assert.match(written,/\\pageref\{LastPage\}/);
  assert.doesNotMatch(written,/\\usepackage\{fancyhdr\}/);
  assert.equal(readPageFurniture(written,'','xelatex').footer.center.odd,state.footer.center.odd);
});

test('named pagestyles and emptypage are available to the page window',()=>{
  const source=String.raw`\documentclass{article}
\usepackage{fancyhdr,emptypage}
\pagestyle{fancy}
\fancypagestyle{stamped}{\fancyhead[L]{Draft}\renewcommand{\headrulewidth}{0pt}}
\fancyfoot[C]{Page \thepage}`;
  const state=readPageFurniture(source,'','xelatex');
  assert.equal(state.emptyPage,true);
  assert.equal(state.namedStyles.stamped.header.left.odd,'Draft');
  assert.equal(state.namedStyles.stamped.rules.headWidth,'0pt');
  assert.equal(state.namedStyles.stamped.headerEnabled,true);
  assert.equal(state.footer.center.odd,'Page @@lineae-page@@');
  const plain=readPageFurniture('\\documentclass{article}','','xelatex');
  assert.equal(plain.emptyPage,false);
  assert.deepEqual(plain.namedStyles,{});
});

test('titleps footers keep LastPage instead of dropping nested braces',()=>{
  const source=String.raw`\documentclass[twoside]{article}
\usepackage{titleps}
\newpagestyle{custom}{\sethead{}{}{\thesection}\setfoot{}{Page \usepage\ of \pageref{LastPage}}{}}
\pagestyle{custom}`;
  const furniture=readPageFurniture(source,'','xelatex');
  assert.equal(furniture.style,'titleps');
  assert.equal(furniture.footer.center.odd,'Page @@lineae-page@@ of @@lineae-lastpage@@');
  assert.equal(pageFurnitureText(furniture.footer.center.odd,3,{total:12}),'Page 3 of 12');
});

test('writing a titleps page style keeps titleps, not fancyhdr',()=>{
  const source=String.raw`\documentclass[twoside]{article}
\usepackage{titleps}
\newpagestyle{custom}{\sethead{}{}{\thesection}\setfoot{}{Page \usepage\ of \pageref{LastPage}}{}}
\pagestyle{custom}
\begin{document}
Body.
\end{document}`;
  const state=readPageFurniture(source,'','xelatex');
  state.header.left.odd=state.header.left.even='Draft';
  const written=writePageFurniture(source,state,'xelatex');
  assert.doesNotMatch(written,/fancyhdr|\\fancyhead|\\fancyfoot/);
  assert.match(written,/\\newpagestyle\{lineaeTitleps\}/);
  assert.match(written,/\\sethead\[Draft\]/);
  assert.match(written,/\\setfoot\[\]\[Page \\usepage of \\pageref\{LastPage\}\]/);
  const readBack=readPageFurniture(written,'','xelatex');
  assert.equal(readBack.style,'titleps');
  assert.equal(readBack.header.left.odd,'Draft');
  assert.equal(pageFurnitureText(readBack.footer.center.odd,4,{total:9}),'Page 4 of 9');
});
