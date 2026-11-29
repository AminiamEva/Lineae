import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveChineseProfile } from '../apps/web/latex/chinese-profile.mjs';

const CTEXART = '\\documentclass[a4paper,UTF8,scheme=chinese]{ctexart}\n\\begin{document}\n中文\n\\end{document}\n';
const ARTICLE_CTEX = '\\documentclass{article}\n\\usepackage[UTF8]{ctex}\n\\begin{document}\n中文\n\\end{document}\n';

test('ctex classes provide the Chinese default profile', () => {
  const profile = resolveChineseProfile({ preamble: CTEXART });
  assert.equal(profile.enabled, true);
  assert.equal(profile.scheme, 'chinese');
  assert.equal(profile.className, 'ctexart');
  assert.equal(profile.baseClassName, 'article');
  assert.equal(profile.names.figurename, '图');
  assert.equal(profile.names.tablename, '表');
  assert.equal(profile.names.contentsname, '目录');
  assert.equal(profile.names.listfigurename, '插图');
  assert.equal(profile.names.listtablename, '表格');
  assert.equal(profile.names.abstractname, '摘要');
  assert.equal(profile.names.indexname, '索引');
  assert.equal(profile.names.bibname, '参考文献');
  assert.equal(profile.names.refname, '参考文献');
  assert.equal(profile.names.appendixname, '附录');
  assert.equal(profile.names.proofname, '证明');
  assert.deepEqual(profile.part, { first: '第', last: '部分' });
  assert.deepEqual(profile.chapter, { first: '第', last: '章' });
  assert.equal(profile.heading, true);
  assert.equal(profile.zihao, '5');
  assert.equal(profile.linespread, 1.3);
  assert.equal(profile.autoindent, true);
  assert.equal(profile.punct, 'quanjiao');
  assert.equal(profile.space, 'auto');
  assert.equal(profile.fontset, 'auto');
});

test('standard classes plus ctex use the same profile', () => {
  const profile = resolveChineseProfile({ preamble: ARTICLE_CTEX });
  assert.equal(profile.enabled, true);
  assert.equal(profile.scheme, 'chinese');
  assert.equal(profile.names.figurename, '图');
  assert.equal(profile.names.tablename, '表');
  // Standard classes keep their own section layout by default; ctex only
  // supplies the Chinese names/fonts unless heading=true is requested.
  assert.equal(profile.heading, false);
  assert.equal(profile.headingStyles, null);
  assert.equal(profile.headingFace, 'hei');
});

test('plain scheme keeps English names unless explicitly overridden', () => {
  const plain = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=plain]{ctexart}\n' });
  assert.equal(plain.enabled, true);
  assert.equal(plain.scheme, 'plain');
  assert.equal(plain.names.figurename, 'Figure');
  assert.equal(plain.names.tablename, 'Table');
  assert.equal(plain.names.contentsname, 'Contents');
  assert.deepEqual(plain.part, { first: 'Part', last: '' });
  assert.deepEqual(plain.chapter, { first: 'Chapter', last: '' });

  const ctexset = resolveChineseProfile({ preamble: '\\usepackage[UTF8,scheme=chinese]{ctex}\n\\ctexset{scheme=plain}\n' });
  assert.equal(ctexset.scheme, 'plain');
  assert.equal(ctexset.names.figurename, 'Figure');

  const overridden = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=plain]{ctexart}\n\\renewcommand{\\figurename}{Figure X}\n' });
  assert.equal(overridden.names.figurename, 'Figure X');
});

test('non-ctex documents use the standard English profile', () => {
  const profile = resolveChineseProfile({ preamble: '\\documentclass{article}\n' });
  assert.equal(profile.enabled, false);
  assert.equal(profile.scheme, 'plain');
  assert.equal(profile.names.figurename, 'Figure');
  assert.equal(profile.names.appendixname, 'Appendix');
  assert.deepEqual(profile.chapter, { first: 'Chapter', last: '' });

  const xeCJK = resolveChineseProfile({ preamble: '\\documentclass{article}\n\\usepackage{xeCJK}\n' });
  assert.equal(xeCJK.enabled, false);
  assert.equal(xeCJK.hasOtherCjkProvider, true);
});

test('\\ctexset names, tuples and settings override ctex defaults in order', () => {
  const source = [
    '\\documentclass[a4paper,UTF8,scheme=chinese]{ctexart}',
    '\\ctexset{figurename=图A, chapter/name={第,篇}, zihao=-4, autoindent=false, linespread=1.5, punct=banjiao, space=true, fontset=windows}',
    '\\renewcommand{\\figurename}{图B}',
    '',
  ].join('\n');
  const profile = resolveChineseProfile({ preamble: source });
  assert.equal(profile.names.figurename, '图B', 'explicit renew wins over ctexset');
  assert.deepEqual(profile.chapter, { first: '第', last: '篇' });
  assert.equal(profile.zihao, '-4');
  assert.equal(profile.autoindent, false);
  assert.equal(profile.linespread, 1.5);
  assert.equal(profile.punct, 'banjiao');
  assert.equal(profile.space, 'true');
  assert.equal(profile.fontset, 'windows');
});

test('heading styles parse ctex defaults and declarative overrides', () => {
  const ctex = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese]{ctexart}' });
  assert.equal(ctex.headingStyles.section.align, 'center');
  assert.equal(ctex.headingStyles.section.size, '1.44em');
  assert.equal(ctex.headingStyles.section.weight, 700);
  assert.equal(ctex.headingStyles.section.afterName, '1em');
  assert.equal(ctex.headingStyles.section.afterIndent, true);
  assert.equal(ctex.headingStyles.subsection.align, 'left');
  assert.equal(ctex.headingStyles.subsection.size, '1.2em');
  assert.equal(ctex.headingStyles.part.size, '1.44em');
  assert.equal(ctex.headingStyles.chapter, undefined, 'article has no chapter style');
  const book = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese]{ctexbook}' });
  assert.equal(book.headingStyles.chapter.align, 'center');
  assert.equal(book.headingStyles.chapter.size, '2.07em');
  assert.equal(book.headingStyles.chapter.afterIndent, true);
  assert.equal(book.headingStyles.part.size, '2.07em');
  assert.equal(book.headingStyles.section.align, 'left');
  const standardBook = resolveChineseProfile({ preamble: '\\documentclass{book}\\usepackage[UTF8]{ctex}' });
  assert.equal(standardBook.headingStyles, null, 'standard book + ctex keeps the standard chapter block');

  const custom = resolveChineseProfile({ preamble: [
    '\\documentclass[UTF8,scheme=chinese]{ctexart}',
    '\\ctexset{section/format=\\raggedright\\large\\bfseries, section/aftername=\\hspace{.3em}, section/beforeskip=2ex plus 1ex, section/afterskip=-1em, section/afterindent=false}',
  ].join('\n') });
  assert.equal(custom.headingStyles.section.align, 'left');
  assert.equal(custom.headingStyles.section.size, '1.2em');
  assert.equal(custom.headingStyles.section.afterName, '.3em');
  assert.equal(custom.headingStyles.section.before, '2ex');
  assert.equal(custom.headingStyles.section.after, '0');
  assert.equal(custom.headingStyles.section.runin, true);
  assert.equal(custom.headingStyles.section.afterIndent, false);
  // Without an explicit fontset, ctex selects the platform fontset; on
  // Windows \bfseries maps the main CJK face to SimHei, so headings are Hei.
  assert.equal(ctex.headingStyles.section.cjkFace, 'hei');
  assert.equal(ctex.headingStyles.subsection.cjkFace, 'hei');
  assert.equal(book.headingStyles.chapter.cjkFace, 'hei');
  // Explicit fontset=fandol keeps the main font's serif BoldFont.
  const fandol = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese,fontset=fandol]{ctexart}' });
  assert.equal(fandol.headingStyles.section.cjkFace, 'song');
  assert.equal(fandol.headingStyles.subsection.cjkFace, 'song');
  // headingFace mirrors the ctex bold mapping for headings that keep the
  // standard classes' own layout (no headingStyles object).
  assert.equal(ctex.headingFace, 'hei');
  assert.equal(book.headingFace, 'hei');
  assert.equal(fandol.headingFace, 'song');
  assert.equal(resolveChineseProfile({ preamble: '\\documentclass[fontset=mac]{ctexart}' }).headingFace, 'song');
  assert.equal(resolveChineseProfile({ preamble: '\\documentclass[fontset=windows]{ctexart}' }).headingFace, 'hei');
  assert.equal(resolveChineseProfile({ preamble: '\\documentclass[fontset=none]{ctexart}' }).headingFace, 'main');
  const song = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese]{ctexart}\n\\ctexset{section/format=\\Large\\songti}' });
  assert.equal(song.headingStyles.section.cjkFace, 'song');
  const kai = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese]{ctexart}\n\\ctexset{section/format=\\Large\\CJKfamily{zhkai}}' });
  assert.equal(kai.headingStyles.section.cjkFace, 'kai');
  // An explicit format replaces the default, so an omitted \bfseries or
  // \centering yields normalfont/left rather than inheriting ctexart's bold
  // and centered section defaults.
  assert.equal(song.headingStyles.section.weight, 400);
  assert.equal(song.headingStyles.section.style, 'normal');
  assert.equal(song.headingStyles.section.align, 'left');
  const hei = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese]{ctexart}\n\\ctexset{section/format=\\Large\\heiti}' });
  assert.equal(hei.headingStyles.section.cjkFace, 'hei');
  assert.equal(hei.headingStyles.section.weight, 400);
  assert.equal(hei.headingStyles.section.align, 'left');
  const boldSong = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese]{ctexart}\n\\ctexset{section/format=\\Large\\bfseries\\songti}' });
  assert.equal(boldSong.headingStyles.section.cjkFace, 'song');
  assert.equal(boldSong.headingStyles.section.weight, 700);
  assert.equal(boldSong.headingStyles.section.align, 'left');
  const boldHei = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese]{ctexart}\n\\ctexset{section/format=\\Large\\bfseries\\heiti}' });
  assert.equal(boldHei.headingStyles.section.cjkFace, 'hei');
  assert.equal(boldHei.headingStyles.section.weight, 700);
  const centeredHei = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese]{ctexart}\n\\ctexset{section/format=\\Large\\bfseries\\centering\\heiti}' });
  assert.equal(centeredHei.headingStyles.section.align, 'center');
  assert.equal(centeredHei.headingStyles.section.cjkFace, 'hei');
  const raggedLast = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese]{ctexart}\n\\ctexset{section/format=\\Large\\centering\\raggedright}' });
  assert.equal(raggedLast.headingStyles.section.align, 'left');
  const centeredLast = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese]{ctexart}\n\\ctexset{section/format=\\Large\\raggedright\\centering}' });
  assert.equal(centeredLast.headingStyles.section.align, 'center');
  // nameformat/numberformat/titleformat stack on top of the resolved format.
  const layered = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese]{ctexart}\n\\ctexset{section/format=\\Large\\songti, section/nameformat=\\bfseries\\heiti}' });
  assert.equal(layered.headingStyles.section.align, 'left');
  assert.equal(layered.headingStyles.section.weight, 700);
  assert.equal(layered.headingStyles.section.cjkFace, 'hei');
  // ctex classes ignore heading=; only their scheme selects the heading layout.
  const ctexClass = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=chinese,heading=false]{ctexart}' });
  assert.equal(ctexClass.heading, true);
  assert.equal(ctexClass.headingStyles.section.align, 'center');
  const plainScope = resolveChineseProfile({ preamble: '\\documentclass[UTF8,scheme=plain]{ctexart}' });
  assert.equal(plainScope.heading, false);
  assert.equal(plainScope.headingStyles, null);

  // Standard classes default to their own headings and honor heading=true.
  const standardDefault = resolveChineseProfile({ preamble: '\\documentclass{article}\n\\usepackage[UTF8]{ctex}' });
  assert.equal(standardDefault.heading, false);
  assert.equal(standardDefault.headingStyles, null);
  const standardTrue = resolveChineseProfile({ preamble: '\\documentclass{article}\n\\usepackage[UTF8,heading=true]{ctex}' });
  assert.equal(standardTrue.heading, true);
  assert.equal(standardTrue.headingStyles.section.align, 'center');
  const standardFalse = resolveChineseProfile({ preamble: '\\documentclass{article}\n\\usepackage[UTF8,heading=false]{ctex}' });
  assert.equal(standardFalse.heading, false);
  assert.equal(standardFalse.headingStyles, null);
});

test('comments do not declare ctex or names', () => {
  const profile = resolveChineseProfile({ preamble: '% \\documentclass{ctexart}\n% \\usepackage[UTF8]{ctex}\n% \\ctexset{figurename=图A}\n\\documentclass{article}\n' });
  assert.equal(profile.enabled, false);
  assert.equal(profile.names.figurename, 'Figure');
});
