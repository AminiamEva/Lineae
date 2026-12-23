import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  FANCYVRB_ENVIRONMENTS, fancyvrbConfiguration, layoutFancyvrbLineBoxes,
} from '../apps/web/latex/fancyvrb.mjs';
import {codeListing, serializeListing} from '../apps/web/latex/code-listing.mjs';
import {
  environmentOwner, fancyvrbEnvironmentDescriptor, literalEnvironmentRecord,
  literalEnvironmentSafety, loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const BASE = '\\usepackage{fancyvrb}\n';
const defs = (preamble = BASE, options = {}) => loadEnvironmentDefinitions(
  '\\documentclass{article}\n' + preamble + '\n', options);
const defsWith = (local, {ctex = false} = {}) => defs(
  (ctex ? '\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}\n' : '') +
  BASE + '\\usepackage{xcolor}\n' + local);
const importOne = (source, definitions, options = {}) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions, ...options});
  assert.equal(nodes.length, 1, source);
  return nodes[0];
};
const envSource = (begin, lines, eol = '\n') => begin + eol + lines.join(eol) + eol + '\\end{' + begin.match(/\\begin\{([^}]+)\}/)[1] + '}';
const profileOf = (source, definitions) => {
  const node = importOne(source, definitions);
  assert.equal(node.type, 'codeBlock', source);
  assert.ok(node.attrs.listingProfile?.structured, JSON.stringify(node.attrs.listingProfile?.unsupported));
  return node;
};
const rawOf = (source, definitions) => {
  const node = importOne(source, definitions);
  assert.equal(node.type, 'raw', source);
  assert.equal(node.attrs.source, source);
  assert.equal(serialize(node), source);
  return node;
};
const boxOf = (profile, lineWidthPx = 456.57) => {
  const box = layoutFancyvrbLineBoxes(profile, {lineWidthPx});
  assert.ok(box);
  return box;
};
const pxPerPt = 96 / 72.27;
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);

test('fancyvrb provider resolution is package/local-definition driven and keeps side-effect bases Raw', () => {
  const loaded = defs();
  for (const name of FANCYVRB_ENVIRONMENTS) {
    const owner = environmentOwner(name, loaded);
    assert.equal(owner.owner, 'package', name);
    assert.equal(owner.package, 'fancyvrb', name);
    assert.equal(literalEnvironmentSafety(name, loaded), 'safe-subset', name);
    const descriptor = fancyvrbEnvironmentDescriptor(name, loaded);
    assert.equal(descriptor.kind, 'fancyvrb', name);
    assert.equal(descriptor.baseType, name.replace(/\*$/, ''), name);
    assert.equal(descriptor.star, name.endsWith('*'), name);
  }
  const unloaded = loadEnvironmentDefinitions('\\documentclass{article}\n');
  for (const name of ['Verbatim', 'Verbatim*', 'BVerbatim', 'LVerbatim']) {
    assert.equal(environmentOwner(name, unloaded).owner, 'unresolved', name);
    assert.equal(literalEnvironmentSafety(name, unloaded), 'raw', name);
    rawOf(envSource('\\begin{' + name + '}', ['line']), unloaded);
  }
  const seminar = loadEnvironmentDefinitions('\\documentclass{tvz-user}\n');
  assert.equal(environmentOwner('LVerbatim', seminar).owner, 'unresolved');
  assert.equal(literalEnvironmentSafety('LVerbatim', seminar), 'raw');
  const seminarRecord = literalEnvironmentRecord('\\begin{LVerbatim}\nLR\n\\end{LVerbatim}', {
    environmentDefinitions: seminar,
  });
  assert.equal(seminarRecord.safety, 'raw');
  assert.equal(seminarRecord.provider.kind, 'unresolved');
  assert.equal(importOne('\\begin{LVerbatim}\nLR\n\\end{LVerbatim}', seminar).type, 'raw');
  assert.equal(importOne('\\begin{LVerbatim}\nLR\n\\end{LVerbatim}', loaded).type, 'codeBlock');

  const examples = defs('\\usepackage{fancyvrb-ex}\n');
  for (const name of ['Example', 'CenterExample', 'SideBySideExample', 'PCenterExample', 'PSideBySideExample']) {
    assert.equal(environmentOwner(name, examples).package, 'fancyvrb-ex', name);
    assert.equal(literalEnvironmentSafety(name, examples), 'raw', name);
    rawOf(envSource('\\begin{' + name + '}', ['\\begin{Verbatim}', 'x', '\\end{Verbatim}']), examples);
  }
  const onlyEx = defs('\\usepackage{fancyvrb-ex}\n');
  assert.equal(literalEnvironmentSafety('Verbatim', onlyEx), 'safe-subset',
    'fancyvrb-ex requires fancyvrb and proves that provider');

  for (const name of ['VerbatimOut', 'SaveVerbatim']) {
    rawOf(envSource('\\begin{' + name + '}{out.txt}', ['x']), loaded);
    assert.equal(literalEnvironmentSafety(name, loaded), 'raw', name);
  }
  const localSave = defsWith('\\DefineVerbatimEnvironment{Saved}{SaveVerbatim}{}\n');
  rawOf(envSource('\\begin{Saved}', ['x']), localSave);
  const localWrite = defsWith('\\DefineVerbatimEnvironment{Written}{VerbatimOut}{}\n');
  rawOf(envSource('\\begin{Written}', ['x']), localWrite);

  const xparse = defsWith(
    '\\begin{verbatim}\n\\NewDocumentEnvironment{MyVerbatim}{!O{\\ttfamily} c}{A}{B}\n\\end{verbatim}\n' +
    '\\NewDocumentEnvironment{MyVerbatim}{!O{\\ttfamily} c}{\\begin{center}#1#2\\end{center}}{}\n');
  assert.equal(environmentOwner('MyVerbatim', xparse).owner, 'document');
  assert.equal(literalEnvironmentSafety('MyVerbatim', xparse), 'raw');
  assert.equal(fancyvrbEnvironmentDescriptor('MyVerbatim', xparse), null);
  rawOf('\\begin{MyVerbatim}[\\ttfamily]\n$x$\n\\end{MyVerbatim}', xparse);
  const localNew = defsWith('\\newenvironment{Verbatim}{A}{B}\n');
  rawOf(envSource('\\begin{Verbatim}', ['x']), localNew);
  const packageOption = defs('\\usepackage[unknown]{fancyvrb}\n');
  rawOf(envSource('\\begin{Verbatim}', ['x']), packageOption);
});test('E075 Verbatim resolves defaults, ordered instance options and frame/number geometry', () => {
  const definitions = defsWith('');
  const plain = profileOf(envSource('\\begin{Verbatim}', ['\tabc']), definitions).attrs.listingProfile;
  assert.equal(plain.kind, 'fancyvrb');
  assert.equal(plain.literalType, 'Verbatim');
  assert.equal(plain.layout.showspaces, false);
  assert.equal(plain.layout.showtabs, false);
  assert.equal(plain.layout.obeytabs, false);
  assert.equal(plain.layout.tabsize, 8);
  assert.equal(plain.layout.gobble, 0);
  assert.equal(plain.layout.numbers, 'none');
  assert.equal(plain.layout.numbersep, 12);
  assert.equal(plain.layout.frame, 'none');
  assert.equal(plain.layout.framerule, 0.4);
  assert.equal(plain.layout.framesep, 3);
  assert.equal(plain.layout.xleftmargin, 0);
  assert.equal(plain.layout.xrightmargin, 0);
  assert.equal(plain.layout.fontSizePt, 10);
  assert.equal(plain.layout.baselinePt, 12);
  assert.equal(plain.basicStyle.family, 'mono');
  assert.deepEqual(plain.layout.frameParts, {top: false, bottom: false, left: false, right: false, shadow: false});

  const source = envSource(
    '\\begin{Verbatim}[numbers=left,numbersep=5pt,firstnumber=10,stepnumber=2,gobble=2,' +
    'showspaces=true,showtabs=true,obeytabs=true,tabsize=4,frame=single,framerule=1.2pt,' +
    'framesep=4pt,xleftmargin=6pt,xrightmargin=7pt]',
    ['  a\tb', '  second']);
  const node = profileOf(source, definitions);
  const profile = node.attrs.listingProfile;
  assert.equal(profile.layout.showspaces, true);
  assert.equal(profile.layout.showtabs, true);
  assert.equal(profile.layout.obeytabs, true);
  assert.equal(profile.layout.tabsize, 4);
  assert.equal(profile.layout.gobble, 2);
  assert.equal(profile.layout.numbers, 'left');
  assert.equal(profile.layout.numbersep, 5);
  assert.equal(profile.layout.firstnumber, 10);
  assert.equal(profile.layout.stepnumber, 2);
  assert.equal(profile.layout.frame, 'single');
  assert.equal(profile.layout.framerule, 1.2);
  assert.equal(profile.layout.framesep, 4);
  assert.equal(profile.layout.xleftmargin, 6);
  assert.equal(profile.layout.xrightmargin, 7);
  assert.deepEqual(profile.layout.frameParts, {top: true, bottom: true, left: true, right: true, shadow: false});
  assert.equal(profile.displayLines[0].text, 'a\u21e5b');
  assert.equal(profile.displayLines[0].segments[1].kind, 'tab-visible');
  assert.equal(profile.displayLines[0].segments[1].cells, 3,
    'obeytabs moves from column 1 to the next tabsize-4 stop');
  assert.deepEqual(profile.displayLines.map(line => line.visibleNumber), [null, 11],
    'stepnumber checks the source line counter while printed numbers increment from firstnumber');
  const box = boxOf(profile, 343.71 * pxPerPt);
  assert.equal(box.frame, 'single');
  assert.equal(box.lines[0].visibleNumber, null);
  assert.equal(box.lines[1].visibleNumber, 11);
  assert.ok(box.lines[1].numberX < box.frameGeometry.leftPx - box.numbersepPx);
  near(box.lines[1].numberX + box.lines[1].numberWidthPx + box.numbersepPx,
    box.frameGeometry.leftPx, 0.001, 'left number sits outside the frame gap');
  near(box.contentLeftPx, (6 * pxPerPt) + (4 * pxPerPt) + (1.2 * pxPerPt), 0.001,
    'frame=single insets framesep and framerule');
  assert.equal(serialize(node).trimEnd(), source.trimEnd());

  const obey = profileOf(envSource('\\begin{Verbatim}[obeytabs=true,tabsize=4]',
    ['a\tb\tcd', 'ab\tcd', 'abcd\tef']), definitions).attrs.listingProfile;
  assert.deepEqual(obey.displayLines.map(line => line.cells), [10, 6, 10]);
  assert.deepEqual(obey.displayLines[0].segments.filter(segment => segment.kind === 'tab').map(segment => segment.cells), [3, 3]);
  assert.deepEqual(obey.displayLines[2].segments.filter(segment => segment.kind === 'tab').map(segment => segment.cells), [4]);
  const fixed = profileOf(envSource('\\begin{Verbatim}[obeytabs=false,tabsize=4]',
    ['a\tb\tcd', 'ab\tcd']), definitions).attrs.listingProfile;
  assert.deepEqual(fixed.displayLines.map(line => line.cells), [12, 8]);
  assert.deepEqual(fixed.displayLines[0].segments.filter(segment => segment.kind === 'tab').map(segment => segment.cells), [4, 4]);
  const boxFixed = boxOf(fixed);
  for (const [index, line] of boxFixed.lines.entries())
    near(line.widthPx, fixed.displayLines[index].cells * boxFixed.baseWidthPx, 1e-9, 'fixed tab line width');

  const gobbledTab = profileOf(envSource('\\begin{Verbatim}[gobble=2]', ['\tabc']), definitions).attrs.listingProfile;
  assert.equal(gobbledTab.displayLines[0].text, 'bc',
    'gobble counts a tab as one character token, not tabsize columns');
  const gobbledOne = profileOf(envSource('\\begin{Verbatim}[gobble=1]', ['\tabc']), definitions).attrs.listingProfile;
  assert.equal(gobbledOne.displayLines[0].text, 'abc');

  for (const [frame, parts] of [
    ['none', [false, false, false, false]],
    ['leftline', [false, false, true, false]],
    ['topline', [true, false, false, false]],
    ['bottomline', [false, true, false, false]],
    ['lines', [true, true, false, false]],
    ['single', [true, true, true, true]],
  ]) {
    const result = profileOf(envSource('\\begin{Verbatim}[frame=' + frame + ']', ['x']), definitions).attrs.listingProfile;
    assert.equal(result.layout.frame, frame);
    assert.deepEqual([result.layout.frameParts.top, result.layout.frameParts.bottom,
      result.layout.frameParts.left, result.layout.frameParts.right], parts, frame);
  }
  for (const option of ['tabsize=0', 'tabsize=101', 'gobble=10', 'gobble=x', 'frame=double',
    'numbers=center', 'baseline=z', 'boxwidth=-1pt', 'framerule=-1pt', 'baselinestretch=-1',
    'firstnumber=last', 'numbersep=wide', 'unknownkey=1', 'commentchar=Z']) {
    rawOf(envSource('\\begin{Verbatim}[' + option + ']', ['x']), definitions);
  }
});

test('E650 Verbatim* defaults to visible spaces while instance options override in order', () => {
  const definitions = defs();
  const star = profileOf(envSource('\\begin{Verbatim*}', ['x  y\tz']), definitions).attrs.listingProfile;
  assert.equal(star.literalType, 'Verbatim');
  assert.equal(star.star, true);
  assert.equal(star.layout.showspaces, true);
  assert.equal(star.layout.showtabs, false);
  assert.equal(star.displayLines[0].text, 'x\u2423\u2423y z');
  assert.deepEqual(star.displayLines[0].segments.map(segment => segment.kind),
    ['text', 'visible-space', 'visible-space', 'text', 'tab', 'text']);
  assert.equal(star.displayLines[0].segments[4].cells, 8);
  const off = profileOf(envSource('\\begin{Verbatim*}[showspaces=false]', ['x  y\tz']), definitions).attrs.listingProfile;
  assert.equal(off.layout.showspaces, false);
  assert.equal(off.displayLines[0].text, 'x  y z');
  assert.deepEqual(off.displayLines[0].segments.map(segment => segment.kind),
    ['text', 'space', 'space', 'text', 'tab', 'text']);
  const tabs = profileOf(envSource('\\begin{Verbatim*}[showtabs=true,tabsize=4]', ['a\tb']), definitions).attrs.listingProfile;
  assert.equal(tabs.layout.showspaces, true);
  assert.equal(tabs.layout.showtabs, true);
  assert.equal(tabs.displayLines[0].segments[1].kind, 'tab-visible');
  assert.equal(tabs.displayLines[0].segments[1].cells, 4);
  const plain = profileOf(envSource('\\begin{Verbatim}', ['x  y']), definitions).attrs.listingProfile;
  assert.equal(plain.layout.showspaces, false, 'star default does not leak into Verbatim');
  assert.equal(plain.displayLines[0].segments.filter(segment => segment.kind === 'visible-space').length, 0);
});test('E454 BVerbatim models box width, baseline anchors, long lines and unbreakable page units', () => {
  const definitions = defsWith('', {ctex: true});
  const auto = profileOf(envSource('\\begin{BVerbatim}', ['L1', 'L2']), definitions).attrs.listingProfile;
  assert.equal(auto.literalType, 'BVerbatim');
  assert.equal(auto.layout.literalMode, 'box');
  assert.equal(auto.layout.breakable, false);
  assert.equal(auto.layout.atomic, true);
  assert.equal(auto.layout.numbers, 'none');
  assert.equal(auto.layout.frame, 'none');
  const boxAuto = boxOf(auto);
  assert.equal(boxAuto.boxWidthMode, 'auto');
  near(boxAuto.boxWidthPx, 2 * 0.525 * 10 * pxPerPt, 0.001, 'auto box width is the longest line width');
  assert.equal(boxAuto.breakable, false);
  assert.equal(boxAuto.atomic, true);

  for (const baseline of ['b', 'c', 't']) {
    const profile = profileOf(envSource('\\begin{BVerbatim}[boxwidth=3cm,baseline=' + baseline + ']',
      ['L1', 'L2']), definitions).attrs.listingProfile;
    assert.equal(profile.layout.baseline, baseline);
    const box = boxOf(profile);
    assert.equal(box.boxWidthMode, 'fixed');
    near(box.boxWidthPx, 3 * 72.27 / 2.54 * pxPerPt, 0.001, `boxwidth 3cm ${baseline}`);
  }
  const top = boxOf(profileOf(envSource('\\begin{BVerbatim}[baseline=t]', ['L1', 'L2']), definitions).attrs.listingProfile);
  const center = boxOf(profileOf(envSource('\\begin{BVerbatim}[baseline=c]', ['L1', 'L2']), definitions).attrs.listingProfile);
  const bottom = boxOf(profileOf(envSource('\\begin{BVerbatim}[baseline=b]', ['L1', 'L2']), definitions).attrs.listingProfile);
  assert.ok(top.boxBaselinePx < center.boxBaselinePx && center.boxBaselinePx < bottom.boxBaselinePx);
  near(top.boxBaselinePx, top.lines[0].topPx + top.lines[0].ascentPx, 0.001, 'baseline=t anchors top line');
  near(bottom.boxBaselinePx, bottom.lines[1].topPx + bottom.lines[1].ascentPx, 0.001, 'baseline=b anchors last line');
  near(center.boxBaselinePx, center.boxHeightPx / 2 + 0.25 * 10 * pxPerPt, 0.001,
    'baseline=c centers on the math axis');

  const longProfile = profileOf(envSource('\\begin{BVerbatim}[boxwidth=2.5cm]',
    ['Long line exceeding box 1234567890']), definitions).attrs.listingProfile;
  const longBox = boxOf(longProfile);
  assert.equal(longBox.lines.length, 1, 'BVerbatim never wraps long lines');
  assert.ok(longBox.lines[0].widthPx > longBox.boxWidthPx + 10);
  assert.equal(longBox.lines[0].overfull, true);
  near(longBox.boxWidthPx, 2.5 * 72.27 / 2.54 * pxPerPt, 0.001, 'fixed box width stays fixed under overfull line');
  const wide = boxOf(profileOf(envSource('\\begin{BVerbatim}[boxwidth=9cm]',
    ['Short']), definitions).attrs.listingProfile);
  assert.equal(wide.lines[0].overfull, false);

  const mixed = profileOf(envSource('\\begin{BVerbatim}[boxwidth=4cm]',
    ['中文 mixed']), definitions).attrs.listingProfile;
  const mixedBox = boxOf(mixed);
  const emPx = 10 * pxPerPt;
  near(mixedBox.lines[0].widthPx, 2 * emPx + 0.525 * emPx + 5 * 0.525 * emPx, 0.001,
    'CJK glyphs are 1em and Latin monospace glyphs 0.525em');

  const ignored = profileOf(envSource(
    '\\begin{BVerbatim}[numbers=left,frame=single,framerule=2pt,showspaces=true]',
    ['a b']), definitions).attrs.listingProfile;
  assert.equal(ignored.layout.numbers, 'none');
  assert.equal(ignored.layout.frame, 'none');
  assert.equal(ignored.layout.requestedNumbers, 'left');
  assert.equal(ignored.layout.requestedFrame, 'single');
  assert.equal(ignored.layout.showspaces, true);
  assert.equal(ignored.displayLines[0].text, 'a\u2423b');
  assert.deepEqual(ignored.layout.ignoredOptions, {frame: true, numbers: true});
});

test('E163 LVerbatim keeps list-mode margins only when fancyvrb is the actual provider', () => {
  const definitions = defs();
  const source = envSource('\\begin{LVerbatim}[numbers=left,frame=lines]', ['LR1', 'LR2']);
  const node = profileOf(source, definitions);
  const profile = node.attrs.listingProfile;
  assert.equal(profile.literalType, 'LVerbatim');
  assert.equal(profile.layout.literalMode, 'list');
  assert.equal(profile.layout.listLeftMarginEm, 2.5);
  assert.equal(profile.layout.frame, 'lines');
  assert.equal(profile.layout.numbers, 'left');
  const box = boxOf(profile, 343.71 * pxPerPt);
  const verbatim = boxOf(profileOf(envSource('\\begin{Verbatim}', ['V1']), definitions).attrs.listingProfile, 343.71 * pxPerPt);
  near(box.xleftmarginPx - verbatim.xleftmarginPx, 2.5 * 10 * pxPerPt, 0.001,
    'LVerbatim keeps the top-level list left margin; Verbatim resets it');
  assert.ok(box.lines[0].leftPx > verbatim.lines[0].leftPx);
  assert.equal(serialize(node).trimEnd(), source.trimEnd());
  const unresolved = loadEnvironmentDefinitions('\\documentclass{tvz-user}\n');
  rawOf(source, unresolved);
});

test('E528 MyVerbatim expands only its own document DefineVerbatimEnvironment defaults', () => {
  const local = '\\DefineVerbatimEnvironment{MyVerbatim}{Verbatim}' +
    '{gobble=2,numbers=left,numbersep=2mm,frame=lines,framerule=0.8mm}\n';
  const definitions = defsWith(local);
  const source = envSource('\\begin{MyVerbatim}', ['  First verbatim line.', '  Second verbatim line.']);
  const node = profileOf(source, definitions);
  const profile = node.attrs.listingProfile;
  assert.equal(profile.environment, 'MyVerbatim');
  assert.equal(profile.literalType, 'Verbatim');
  assert.equal(profile.definition.kind, 'fancyvrb');
  assert.equal(profile.definition.provider.kind, 'document');
  assert.equal(profile.layout.gobble, 2);
  assert.equal(profile.layout.numbers, 'left');
  near(profile.layout.numbersep, 2 * 72.27 / 25.4, 0.001, 'numbersep 2mm');
  assert.equal(profile.layout.frame, 'lines');
  near(profile.layout.framerule, 0.8 * 72.27 / 25.4, 0.001, 'framerule 0.8mm');
  assert.deepEqual(profile.displayLines.map(line => line.text), ['First verbatim line.', 'Second verbatim line.']);
  assert.deepEqual(profile.displayLines.map(line => line.visibleNumber), [1, 2]);
  assert.equal(serialize(node).trimEnd(), source.trimEnd());

  const overrideSource = envSource('\\begin{MyVerbatim}[numbers=none,framerule=1pt]',
    ['  First verbatim line.', '  Second verbatim line.']);
  const override = profileOf(overrideSource, definitions).attrs.listingProfile;
  assert.equal(override.layout.numbers, 'none');
  assert.equal(override.layout.framerule, 1);
  near(override.layout.numbersep, 2 * 72.27 / 25.4, 0.001, 'non-overridden default numbersep remains');
  assert.equal(override.layout.frame, 'lines');
  assert.equal(override.layout.gobble, 2);
  assert.deepEqual(override.displayLines.map(line => line.visibleNumber), [null, null]);
  assert.equal(override.definition.defaultsRaw, 'gobble=2,numbers=left,numbersep=2mm,frame=lines,framerule=0.8mm');

  const star = profileOf(envSource('\\begin{MyVerbatim*}', ['  space  line']), definitions).attrs.listingProfile;
  assert.equal(star.star, true);
  assert.equal(star.layout.showspaces, true);
  assert.equal(star.displayLines[0].text, 'space\u2423\u2423line');

  const otherDefinition = defsWith(
    '\\DefineVerbatimEnvironment{MyVerbatim}{Verbatim}' +
    '{gobble=4,numbers=right,numbersep=3pt,frame=single,framerule=2pt}\n');
  const other = profileOf(envSource('\\begin{MyVerbatim}', ['    Other line.']), otherDefinition).attrs.listingProfile;
  assert.equal(other.layout.gobble, 4);
  assert.equal(other.layout.numbers, 'right');
  assert.equal(other.layout.numbersep, 3);
  assert.equal(other.layout.frame, 'single');
  assert.equal(other.layout.framerule, 2);
  assert.notEqual(other.layout.frame, profile.layout.frame, 'definitions never leak across documents');

  const global = defsWith(
    '\\fvset{numbers=right,frame=single,gobble=1}\n' +
    '\\DefineVerbatimEnvironment{MyVerbatim}{Verbatim}{gobble=2,numbers=left,frame=lines}\n' +
    '\\fvset{framerule=1.5pt}\n');
  const globalProfile = profileOf(envSource('\\begin{MyVerbatim}', ['  text']), global).attrs.listingProfile;
  assert.equal(globalProfile.layout.gobble, 2, 'definition defaults override earlier fvset');
  assert.equal(globalProfile.layout.numbers, 'left');
  assert.equal(globalProfile.layout.frame, 'lines');
  assert.equal(globalProfile.layout.framerule, 1.5, 'later global fvset supplies non-overridden key at use time');
  const globalOther = profileOf(envSource('\\begin{Verbatim}', ['x']), global).attrs.listingProfile;
  assert.equal(globalOther.layout.numbers, 'right');
  assert.equal(globalOther.layout.frame, 'single');
  assert.equal(globalOther.layout.gobble, 1);
  assert.equal(globalOther.layout.framerule, 1.5);

  const inlineDefinition = defsWith(
    '\\begin{SideBySideExample}\n\\DefineVerbatimEnvironment{MyVerbatim}{Verbatim}{gobble=2}\n\\end{SideBySideExample}\n');
  assert.equal(environmentOwner('MyVerbatim', inlineDefinition).owner, 'unresolved');
  rawOf(envSource('\\begin{MyVerbatim}', ['  x']), inlineDefinition);

  const usrguide = defsWith(
    '\\NewDocumentEnvironment{MyVerbatim}{!O{\\ttfamily} c}{\\begin{center}#1#2\\end{center}}{}\n');
  rawOf('\\begin{MyVerbatim}[\\ttfamily\\itshape]\n$x$\n\\end{MyVerbatim}', usrguide);
});test('fancyvrb commandchars, codes and formatcom stay within existing safe text and math', () => {
  const definitions = defsWith('', {ctex: true});
  const cmd = '\\begin{Verbatim}[commandchars=\\\\\\{\\},numbers=left]\n' +
    '\\textit{This is a comment}\n' +
    '\\textbf{bold} \\textcolor{red}{red}\n' +
    '\\end{Verbatim}';
  const node = profileOf(cmd, definitions);
  const profile = node.attrs.listingProfile;
  assert.equal(profile.escapes.length, 3);
  assert.deepEqual(profile.escapes.map(escape => escape.kind), ['commandchars', 'commandchars', 'commandchars']);
  assert.deepEqual(profile.displayLines.map(line => line.text), ['This is a comment', 'bold red']);
  const flat = nodes => nodes.flatMap(node => typeof node === 'string'
    ? [node] : [node, ...(node.children ? flat(node.children) : [])]);
  const escaped = profile.escapes.flatMap(escape => flat(escape.nodes));
  assert.ok(escaped.includes('This is a comment'));
  assert.ok(escaped.includes('bold'));
  assert.ok(escaped.includes('red'));
  assert.ok(escaped.some(item => item?.latexStyle?.color === '#ff0000'));
  assert.equal(serialize(node).trimEnd(), cmd.trimEnd());

  const mathSource = '\\begin{Verbatim}[commandchars=\\\\\\{\\},codes={\\catcode`$=3\\catcode`^=7\\catcode`_=8}]\n' +
    'x=1 ! $\\frac{1}{\\sqrt{z^2}} + y_1$\n\\end{Verbatim}';
  const mathNode = profileOf(mathSource, definitions);
  const mathProfile = mathNode.attrs.listingProfile;
  assert.equal(mathProfile.escapes.length, 1);
  assert.equal(mathProfile.escapes[0].kind, 'math');
  assert.equal(mathProfile.escapes[0].latex, '\\frac{1}{\\sqrt{z^2}} + y_1');
  assert.equal(mathProfile.escapes[0].nodes[0].math, '\\frac{1}{\\sqrt{z^2}} + y_1');
  assert.equal(mathProfile.layout.codes.math, true);
  assert.equal(mathProfile.displayLines[0].text, 'x=1 ! \\frac{1}{\\sqrt{z^2}} + y_1');
  assert.equal(serialize(mathNode).trimEnd(), mathSource.trimEnd());

  const format = profileOf('\\begin{Verbatim}[formatcom=\\color{red}\\itshape]\nabc\n\\end{Verbatim}', definitions)
    .attrs.listingProfile;
  assert.equal(format.basicStyle.color, '#ff0000');
  assert.equal(format.basicStyle.shape, 'italic');
  assert.equal(format.layout.formatStyle.color, '#ff0000');
  const formatSize = profileOf('\\begin{Verbatim}[formatcom=\\small]\nabc\n\\end{Verbatim}', definitions)
    .attrs.listingProfile;
  assert.equal(formatSize.basicStyle.sizePt, 9);
  assert.equal(formatSize.basicStyle.baselinePt, 11);
  const appended = profileOf('\\begin{Verbatim}[formatcom=\\bfseries,formatcom*=\\itshape]\nabc\n\\end{Verbatim}', definitions)
    .attrs.listingProfile;
  assert.equal(appended.basicStyle.weight, 'bold');
  assert.equal(appended.basicStyle.shape, 'italic');

  const unsafe = [
    '\\begin{Verbatim}[commandchars=\\\\\\{\\}]\\n\\unknown{x}\\n\\end{Verbatim}',
    '\\begin{Verbatim}[commandchars=\\\\\\{\\}]\\n\\label{x}\\n\\end{Verbatim}',
    '\\begin{Verbatim}[commandchars=\\\\\\{\\}]\\nstray }\\n\\end{Verbatim}',
    '\\begin{Verbatim}[commandchars=\\\\\\{\\},codes={\\catcode`$=3\\catcode`^=7}]\\nx $y^2_1$\\n\\end{Verbatim}',
    '\\begin{Verbatim}[codes={\\catcode`$=3\\unknown}]\\n$x$\\n\\end{Verbatim}',
    '\\begin{Verbatim}[codes={\\catcode`a=3}]\\n$x$\\n\\end{Verbatim}',
    '\\begin{Verbatim}[formatcom=\\unknown]\\nabc\\n\\end{Verbatim}',
    '\\begin{Verbatim}[formatcom=\\input{x}]\\nabc\\n\\end{Verbatim}',
  ];
  for (const source of unsafe) rawOf(source.replaceAll('\\n', '\n'), definitions);
});

test('fancyvrb local edits, round-trip and source projection preserve case, star, options, CRLF and history', () => {
  const preamble = '\\documentclass{article}\r\n' +
    '\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}\r\n' +
    '\\usepackage{fancyvrb}\r\n' +
    '\\DefineVerbatimEnvironment{MyVerbatim}{Verbatim}{gobble=2,numbers=left,numbersep=2mm,frame=lines,framerule=0.8mm}\r\n';
  const source = preamble + '\\begin{document}\r\n' +
    '\\begin{MyVerbatim}[numbers=none,framerule=1pt]\r\n' +
    '  First verbatim line.\r\n' +
    '  Second verbatim $x$ % literal.\r\n' +
    '\\end{MyVerbatim}\r\n\\end{document}\r\n';
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const doc = {type: 'doc', content: parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}))};
  const node = doc.content.find(item => item.type === 'codeBlock');
  assert.ok(node);
  const profile = node.attrs.listingProfile;
  assert.equal(profile.environment, 'MyVerbatim');
  assert.equal(profile.layout.numbers, 'none');
  assert.equal(profile.layout.framerule, 1);
  assert.equal(profile.layout.gobble, 2);
  assert.ok(node.content[0].text.includes('Second verbatim $x$ % literal.'));
  const expectedEnvironment = source.slice(
    source.indexOf('\\begin{MyVerbatim}'),
    source.indexOf('\\end{MyVerbatim}') + '\\end{MyVerbatim}'.length);
  assert.equal(serialize(node).trimEnd(), expectedEnvironment.trimEnd());
  const exported = source.slice(0, source.indexOf('\\begin{document}')) +
    '\\begin{document}\r\n' + serialize(node).trimEnd() + '\r\n\\end{document}\r\n';
  const reparsed = parseDocument(exported);
  assert.ok(reparsed);
  assert.equal(reparsed.start + reparsed.blocks.join('') + reparsed.end, exported);
  const reimported = reparsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: loadEnvironmentDefinitions(reparsed.start)}));
  const reimportedNode = reimported.find(item => item.type === 'codeBlock');
  assert.deepEqual(streamlit(reimportedNode), streamlit(node));

  const projection = sourceProjection(source, doc);
  assert.ok(projection);
  assert.equal(projection.blocks.find(block => block.raw.trim().startsWith('\\begin{MyVerbatim}'))?.editable, true);
  const apply = (text, changes) => changes.reduceRight((value, change) =>
    value.slice(0, change.from) + change.insert + value.slice(change.to), text);
  const roundtrip = (mutate, expectedEdit) => {
    const after = structuredClone(doc);
    mutate(after.content[0]);
    const changes = richSourceChanges(projection, after);
    assert.ok(changes?.length);
    const draft = apply(source, changes);
    assert.equal(draft, expectedEdit);
    assert.ok(draft.includes('\\begin{MyVerbatim}[numbers=none,framerule=1pt]\r\n'));
    assert.ok(draft.includes('\r\n\\end{MyVerbatim}'));
    const undoProjection = sourceProjection(draft, after);
    const undo = richSourceChanges(undoProjection, doc);
    assert.ok(undo?.length);
    assert.equal(apply(draft, undo), source);
    const redo = richSourceChanges(undoProjection, after);
    assert.equal(apply(draft, redo), draft);
  };
  roundtrip(item => { item.content[0].text = item.content[0].text.replace('First', 'FIRST'); },
    source.replace('First', 'FIRST'));
  roundtrip(item => { item.content[0].text = item.content[0].text.replace('$x$', '$y^2$'); },
    source.replace('$x$', '$y^2$'));
  const starSource = '\\begin{Verbatim*}[showspaces=true,showtabs=true]\r\nx  y\tz\r\n\\end{Verbatim*}';
  const star = codeListing(starSource, {preamble: '\\documentclass{article}\n' + BASE, environmentDefinitions: defs()});
  assert.equal(star.profile.structured, true);
  const starEdited = serializeListing(starSource, star, null, 'x  y\tZ').trimEnd();
  assert.equal(starEdited, starSource.replace('z\r\n\\end', 'Z\r\n\\end').trimEnd());
  assert.ok(starEdited.startsWith('\\begin{Verbatim*}[showspaces=true,showtabs=true]\r\n'));
});

test('fancyvrb step 5 fixtures import structured profiles and match the box/text models', () => {
  const importFixture = file => {
    const source = readFileSync(new URL('./fixtures/xelatex-3e/' + file, import.meta.url), 'utf8');
    const parsed = parseDocument(source);
    const definitions = loadEnvironmentDefinitions(parsed.start);
    const nodes = parsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
    return {source, definitions, nodes, blocks: nodes.filter(node => node.type === 'codeBlock')};
  };
  const verbatim = importFixture('fancyvrb-step5-verbatim.tex');
  assert.equal(verbatim.blocks.length, 8);
  assert.ok(verbatim.blocks.every(node => node.attrs.listingProfile.structured));
  const profiles = verbatim.blocks.map(node => node.attrs.listingProfile);
  assert.deepEqual(profiles.map(profile => [profile.environment, profile.layout.gobble,
    profile.layout.showtabs, profile.layout.obeytabs, profile.layout.tabsize,
    profile.layout.numbers, profile.layout.frame]),
    [
      ['Verbatim', 2, true, false, 4, 'left', 'none'],
      ['Verbatim*', 0, false, false, 8, 'none', 'none'],
      ['Verbatim*', 0, false, false, 8, 'none', 'none'],
      ['Verbatim', 0, false, true, 4, 'none', 'none'],
      ['Verbatim', 0, false, false, 4, 'none', 'none'],
      ['Verbatim', 2, false, false, 8, 'left', 'single'],
      ['Verbatim', 0, false, false, 8, 'right', 'lines'],
      ['Verbatim', 0, false, false, 8, 'none', 'none'],
    ]);
  assert.equal(profiles[1].layout.showspaces, true);
  assert.equal(profiles[2].layout.showspaces, false);
  assert.equal(profiles[0].displayLines[0].text, 'a\u21e5b\u21e5c');
  assert.deepEqual(profiles[6].displayLines.map(line => line.visibleNumber), [null, 11, null, 13]);

  const box = importFixture('fancyvrb-step5-box.tex');
  assert.equal(box.blocks.length, 4);
  const boxProfiles = box.blocks.map(node => node.attrs.listingProfile);
  assert.deepEqual(boxProfiles.map(profile => [profile.environment, profile.literalType,
    profile.layout.baseline, profile.layout.boxwidth]),
    [
      ['BVerbatim', 'BVerbatim', 't', Number((3 * 72.27 / 2.54).toFixed(4))],
      ['BVerbatim', 'BVerbatim', 'b', Number((2.5 * 72.27 / 2.54).toFixed(4))],
      ['LVerbatim', 'LVerbatim', 'b', null],
      ['Verbatim', 'Verbatim', 'b', null],
    ]);
  const boxed = boxOf(boxProfiles[0]);
  assert.equal(boxed.boxWidthMode, 'fixed');
  assert.equal(boxed.lines[0].overfull, false);
  const longBox = boxOf(boxProfiles[1]);
  assert.equal(longBox.lines[0].overfull, true);
  assert.ok(longBox.lines[0].widthPx > longBox.boxWidthPx);

  const my = importFixture('fancyvrb-step5-myverbatim.tex');
  assert.equal(my.blocks.length, 5);
  const myProfiles = my.blocks.map(node => node.attrs.listingProfile);
  assert.deepEqual(myProfiles.map(profile => [profile.environment, profile.layout.gobble,
    profile.layout.numbers, profile.layout.frame, profile.layout.framerule]),
    [
      ['MyVerbatim', 2, 'left', 'lines', Number((0.8 * 72.27 / 25.4).toFixed(4))],
      ['MyVerbatim', 2, 'none', 'lines', 1],
      ['OtherVerbatim', 4, 'right', 'single', 2],
      ['MyVerbatim*', 2, 'left', 'lines', Number((0.8 * 72.27 / 25.4).toFixed(4))],
      ['MyVerbatim', 2, 'left', 'lines', Number((0.8 * 72.27 / 25.4).toFixed(4))],
    ]);
  assert.equal(myProfiles[3].layout.showspaces, true);
  assert.equal(myProfiles[0].displayLines[0].text, 'First verbatim line.');
  assert.equal(myProfiles[0].displayLines[0].visibleNumber, 1);
  assert.equal(myProfiles[4].displayLines[0].text, '中文 mixed Latin 123');
});

function streamlit(node) {
  return JSON.parse(JSON.stringify({
    type: node.type,
    attrs: {
      language: node.attrs.language ?? null,
      listingSource: node.attrs.listingSource,
      listingProfile: node.attrs.listingProfile,
    },
    content: node.content,
  }));
}