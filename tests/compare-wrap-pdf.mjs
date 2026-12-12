// Compare probe-mixed.cjs output against independently extracted PDF coordinates.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

// The acceptance thresholds shared by the wrap, placement and fixed-point PDF
// gates: text/page equality, width and left edge <1px, relative baseline
// <0.5px and every float bound component <1px.
export const WRAP_PDF_THRESHOLDS = Object.freeze({
  width: 1,
  left: 1,
  relativeBaseline: 0.5,
  floatBounds: 1,
});

export function lineWithinThresholds(actual, pdf, {firstActual = 0, firstPdf = 0} = {}) {
  return actual.text === pdf.text && actual.page === pdf.page &&
    Math.abs((actual.right - actual.left) - (pdf.right - pdf.x)) < WRAP_PDF_THRESHOLDS.width &&
    Math.abs(actual.left - pdf.x) < WRAP_PDF_THRESHOLDS.left &&
    Math.abs((actual.baseline - firstActual) - (pdf.baseline - firstPdf)) < WRAP_PDF_THRESHOLDS.relativeBaseline;
}

export function boxWithinThresholds(actual, pdf) {
  return ['x', 'y', 'width', 'height']
    .every(key => Math.abs(actual[key] - pdf[key]) < WRAP_PDF_THRESHOLDS.floatBounds);
}

async function main() {
  const [previewPath, referencePath] = process.argv.slice(2);
  const read = async path => JSON.parse(await readFile(path, 'utf8'));
  const preview = await read(previewPath);
  const reference = await read(referencePath);
  assert.equal(preview.engine, reference.engine);
  const lines = preview.textLines.flat();
  const expected = reference.pdfLines.filter(line => !/^\d+$/.test(line.text));
  assert.equal(lines.length, expected.length, 'body line count');
  const comparisons = lines.map((line, i) => {
    const pdf = expected[i];
    return {line:i+1, expected:pdf.text, actual:line.text, same:line.text===pdf.text && line.page===pdf.page,
      width:(line.right-line.left)-(pdf.right-pdf.x), left:line.left-pdf.x,
      baseline:line.baseline-pdf.baseline,
      relative:(line.baseline-lines[0].baseline)-(pdf.baseline-expected[0].baseline)};
  });
  const box = preview.imageBox ?? preview.ruleCandidates[0]?.box;
  const pdfBox = reference.bounds[1];
  const boxDelta = Object.fromEntries(['x','y','width','height'].map(key => [key,box[key]-pdfBox[key]]));
  console.log(JSON.stringify({engine:preview.engine, comparisons,boxDelta},null,2));
  assert.ok(comparisons.every(r => r.same && Math.abs(r.width)<WRAP_PDF_THRESHOLDS.width &&
    Math.abs(r.left)<WRAP_PDF_THRESHOLDS.left &&
    Math.abs(r.relative)<WRAP_PDF_THRESHOLDS.relativeBaseline), 'body text, break, left edge, width or relative baseline');
  assert.ok(Object.values(boxDelta).every(d=>Math.abs(d)<WRAP_PDF_THRESHOLDS.floatBounds),'float bounds');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
