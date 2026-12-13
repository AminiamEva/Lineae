import test from 'node:test';
import assert from 'node:assert/strict';
import {
  imageBoxGeometry, parseGraphicsOptions, parseImageBlock, serializeImage,
} from '../apps/web/latex/images.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const node = source => parseImageBlock(source);
const roundtrip = source => {
  const parsed = importBlocks(source);
  assert.equal(parsed.length, 1);
  assert.equal(serialize(parsed[0]), source);
  return parsed[0];
};
const pxPerPt = 96 / 72.27;
const pxPerBp = 96 / 72;
const natural = {width: 100 * pxPerBp, height: 50 * pxPerBp};
const context = {ex: 4.30554 * pxPerPt, baselineskip: 12 * pxPerPt};
const boxPt = attrs => {
  const geometry = imageBoxGeometry(attrs, natural, context);
  return {width: geometry.width / pxPerPt, height: geometry.height / pxPerPt,
    depth: geometry.depth / pxPerPt, total: geometry.totalHeight / pxPerPt};
};
const close = (actual, expected, label, tolerance = 0.02) =>
  assert.ok(Math.abs(actual - expected) < tolerance,
    `${label}: expected ${expected}, got ${actual}`);

test('graphics keyvals use a balanced scan and preserve order, unknowns and comments', () => {
  const source = String.raw`\includegraphics[width={0.5\textwidth},height={2cm},totalheight=3cm,scale={2}{0.5},keepaspectratio,angle=30,origin=bl,trim=1 2 3 4,clip,viewport=0 0 10 10,bb=0 0 20 20,align=c,unknown={a,b}]{a.png}`;
  const parsed = node(source);
  assert.equal(parsed.type, 'documentImage');
  assert.deepEqual(parsed.attrs.graphicsOptions.map(entry => entry.key),
    ['width', 'height', 'totalheight', 'scale', 'keepaspectratio', 'angle', 'origin',
      'trim', 'clip', 'viewport', 'bb', 'align', 'unknown']);
  assert.equal(parsed.attrs.graphicsOptions.at(-1).value, 'a,b');
  assert.equal(parsed.attrs.width, String.raw`0.5\textwidth`);
  assert.equal(parsed.attrs.height, '2cm');
  assert.equal(parsed.attrs.totalheight, '3cm');
  assert.deepEqual(parsed.attrs.trim, ['1', '2', '3', '4']);
  assert.deepEqual(parsed.attrs.viewport, ['0', '0', '10', '10']);
  assert.deepEqual(parsed.attrs.bb, ['0', '0', '20', '20']);
  assert.equal(parsed.attrs.clip, true);
  assert.equal(parsed.attrs.graphboxAlign, 'c');
  assert.equal(serializeImage(parsed.attrs), source);
  roundtrip(source);
});

test('a comment inside a braced value survives local width replacement', () => {
  const source = '\\begin{figure}[H]\n\\includegraphics[width={ 0.5\\linewidth % keep this comment\r\n}]{a.png}\n\\end{figure}';
  const parsed = node(source);
  parsed.attrs.width = '\\textwidth';
  assert.equal(serializeImage(parsed.attrs), source.replace('0.5\\linewidth', '\\textwidth'));
});

test('keyval commas inside braces do not split values', () => {
  const parsed = parseGraphicsOptions('font={small,color=lredblack},width=3cm');
  assert.equal(parsed.graphicsOptions.length, 2);
  assert.equal(parsed.graphicsOptions[0].value, 'small,color=lredblack');
  assert.equal(parsed.width, '3cm');
});

test('geometry distinguishes natural size, one-axis scaling, two-axis stretching and keepaspectratio', () => {
  close(boxPt({}).width, 100.37474, 'natural width');
  close(boxPt({}).height, 50.18736, 'natural height');
  close(boxPt({width: '2cm'}).width, 56.9055, 'width request');
  close(boxPt({width: '2cm'}).height, 28.45323, 'width preserves aspect');
  close(boxPt({height: '2cm'}).width, 113.81909, 'height request');
  close(boxPt({height: '2cm'}).height, 56.9055, 'height request value');
  const stretch = boxPt({width: '4cm', height: '2cm'});
  close(stretch.width, 113.81909, 'two-axis width');
  close(stretch.height, 56.90953, 'two-axis height');
  const keep = boxPt({width: '3cm', height: '1cm', keepAspect: true});
  close(keep.width, 56.90648, 'keepaspectratio width');
  close(keep.height, 28.45323, 'keepaspectratio height');
  const total = boxPt({totalheight: '3cm'});
  close(total.height + total.depth, 85.35826, 'totalheight');
});

test('trim uses left/bottom/right/top order and viewport/bb stay separate', () => {
  close(boxPt({trim: ['10', '5', '20', '5'], clip: true}).width, 70.26236, 'trim width');
  close(boxPt({trim: ['10', '5', '20', '5'], clip: true}).height, 40.14995, 'trim height');
  close(boxPt({viewport: ['10', '5', '90', '45'], clip: true}).width, 80.3, 'viewport width');
  close(boxPt({viewport: ['10', '5', '90', '45'], clip: true}).height, 40.15001, 'viewport height');
  close(boxPt({bb: ['0', '0', '200', '100']}).width, 200.75, 'bb width');
  close(boxPt({bb: ['0', '0', '200', '100']}).height, 100.375, 'bb height');
  const parsed = node('\\includegraphics[trim=1 2 3 4,viewport=0 0 10 10]{a.png}');
  assert.deepEqual(parsed.attrs.trim, ['1', '2', '3', '4']);
  assert.deepEqual(parsed.attrs.viewport, ['0', '0', '10', '10']);
});

test('rotation follows graphics.sty origin and clamps TeX box depth', () => {
  close(boxPt({angle: '90'}).width, 50.18736, '90 degree width');
  close(boxPt({angle: '90'}).height, 100.37474, '90 degree height');
  const default30 = boxPt({angle: '30'});
  close(default30.width, 112.01869, '30 degree default width');
  close(default30.height, 93.64871, '30 degree default height');
  const topLeft = boxPt({angle: '30', origin: 'tl'});
  close(topLeft.width, 112.01869, 'top-left width');
  close(topLeft.height, 100.3732, 'top-left height');
  close(topLeft.depth, 0, 'top-left depth is clamped');
  const bottomRight = boxPt({angle: '30', origin: 'br'});
  close(bottomRight.height, 43.46288, 'bottom-right height');
  close(bottomRight.depth, 50.18584, 'bottom-right depth');
});

test('graphics keys are evaluated left-to-right like \\setkeys{Gin}', () => {
  const order = source => boxPt(node(source).attrs);
  const angleThenWidth = order('\\includegraphics[angle=30,width=3cm]{a.png}');
  close(angleThenWidth.width, 85.3592, 'angle then width width');
  close(angleThenWidth.height, 71.36113, 'angle then width height');
  const widthThenAngle = order('\\includegraphics[width=3cm,angle=30]{a.png}');
  close(widthThenAngle.width, 95.26155, 'width then angle width');
  close(widthThenAngle.height, 79.64076, 'width then angle height');
  const totalThenAngle = order('\\includegraphics[totalheight=3cm,angle=90]{a.png}');
  close(totalThenAngle.width, 85.35826, 'totalheight then angle width', 0.05);
  close(totalThenAngle.height, 170.74243, 'totalheight then angle height', 0.05);
  const angleThenTotal = order('\\includegraphics[angle=90,totalheight=3cm]{a.png}');
  close(angleThenTotal.width, 42.68176, 'angle then totalheight width', 0.05);
  close(angleThenTotal.height, 85.36356, 'angle then totalheight height', 0.05);
});

test('adjustbox scaling, max size, trim, valign and raise share the box layer', () => {
  const max = node('\\adjustbox{max width=2cm}{\\includegraphics{a.png}}');
  close(boxPt(max.attrs).width, 56.90648, 'max width');
  const stretch = node('\\adjustbox{scale={2}{0.5}}{\\includegraphics{a.png}}');
  close(boxPt(stretch.attrs).width, 200.74948, 'two-axis adjustbox width');
  close(boxPt(stretch.attrs).height, 25.09367, 'two-axis adjustbox height');
  const trim = node('\\adjustbox{trim=10bp 5bp 20bp 5bp,clip}{\\includegraphics{a.png}}');
  close(boxPt(trim.attrs).width, 70.26236, 'adjustbox trim width');
  close(boxPt(trim.attrs).height, 40.14995, 'adjustbox trim height');
  const valign = node('\\adjustbox{valign=t}{\\includegraphics{a.png}}');
  close(boxPt(valign.attrs).height, 8.39996, 'valign=t height');
  close(boxPt(valign.attrs).depth, 41.7874, 'valign=t depth');
  const raised = node('\\adjustbox{raise=10pt}{\\includegraphics{a.png}}');
  close(boxPt(raised.attrs).height, 60.18736, 'raise height');
  close(boxPt(raised.attrs).depth, 0, 'raise depth is clamped');
  assert.equal(serializeImage(raised.attrs),
    '\\adjustbox{raise=10pt}{\\includegraphics{a.png}}');
});

test('graphbox align keys stay in the ordered AST and update baseline geometry', () => {
  const source = '\\includegraphics[align=c,lmargin=2pt]{a.png}';
  const parsed = node(source);
  assert.deepEqual(parsed.attrs.graphicsOptions.map(entry => entry.key), ['align', 'lmargin']);
  assert.equal(parsed.attrs.graphboxAlign, 'c');
  const centered = boxPt(parsed.attrs);
  close(centered.height, 27.59625, 'graphbox center height');
  close(centered.depth, 22.59111, 'graphbox center depth');
  assert.equal(serializeImage(parsed.attrs), source);
  const top = boxPt({graphboxAlign: 't'});
  close(top.height, 5.00513, 'graphbox top height');
  close(top.depth, 45.18224, 'graphbox top depth');
});

test('unsafe constructs and the adjustbox environment stay Raw', () => {
  for (const source of [
    '\\begin{adjustbox}{max width=\\textwidth}Arbitrary \\textbf{content}\\end{adjustbox}',
    '\\includegraphics[0,0][10,10]{a.png}',
    '\\begin{figure}\\begin{minipage}{.5\\linewidth}\\includegraphics{a.png}\\end{minipage}\\end{figure}',
  ]) {
    const parsed = importBlocks(source)[0];
    assert.equal(parsed.type, 'raw', source);
    assert.equal(serialize(parsed), source);
  }
});

test('local edits patch only their key and leave all other source bytes intact', () => {
  const source = '\\begin{figure}[H]\\centering\\includegraphics[angle=30,origin=br,unknown={x,y},width=3cm]{a.png}\\caption{Cap}\\label{f}\\end{figure}';
  const parsed = node(source);
  parsed.attrs.angle = '45';
  assert.equal(serializeImage(parsed.attrs),
    source.replace('angle=30', 'angle=45'));
  parsed.attrs.width = null;
  assert.equal(serializeImage(parsed.attrs),
    source.replace('angle=30', 'angle=45').replace(',width=3cm', ''));
});
