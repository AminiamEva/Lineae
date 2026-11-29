// Step 1 XeLaTeX truth for the PR #56 heading fixtures. These assertions read
// the machine-readable snapshots produced by tests/chinese-xelatex.spec.mjs:
// the expected alignment, embedded CJK font and page-number corner are derived
// from real pdftotext/pdffonts output, not from ctex documentation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const expectedDir = new URL('./fixtures/chinese/expected/', import.meta.url);
const expectedErrorsDir = new URL('./fixtures/chinese/expected-errors/', import.meta.url);

function load(name) {
  return JSON.parse(readFileSync(new URL(`${name}.json`, expectedDir), 'utf8'));
}

function loadError(name) {
  return JSON.parse(readFileSync(new URL(`${name}.json`, expectedErrorsDir), 'utf8'));
}

function headingWord(data) {
  const page = data.pages[0];
  return page.words.find(word => word.text.startsWith('中文标题') && word.y > 50);
}

function bodyWord(data) {
  return data.pages[0].words.find(word => word.text.startsWith('中文正文'));
}

function headingFont(data) {
  const spans = data.spans?.[0] ?? [];
  const bold = spans.filter(span => span.bold && span.y > 50 && /^Fandol/.test(span.font));
  assert.ok(bold.length, `${data.name} has no bold CJK heading span`);
  const fonts = new Set(bold.map(span => span.font));
  assert.equal(fonts.size, 1, `${data.name} heading mixes fonts: ${[...fonts].join(', ')}`);
  return [...fonts][0];
}

export function headingTruth(name) {
  const data = load(name);
  assert.equal(data.ok, true, `${name} did not compile`);
  const title = headingWord(data);
  const body = bodyWord(data);
  assert.ok(title && body, `${name} lacks heading or body coordinates`);
  return {
    align: title.x - body.x > 50 ? 'center' : 'left',
    font: headingFont(data),
    title,
  };
}

const CASES = {
  'pr56-heading-article-ctex': { align: 'left', font: 'FandolSong-Bold' },
  'pr56-heading-ctexart': { align: 'center', font: 'FandolSong-Bold' },
  'pr56-heading-true': { align: 'center', font: 'FandolSong-Bold' },
  'pr56-heading-article-false': { align: 'left', font: 'FandolSong-Bold' },
  'pr56-heading-false': { align: 'center', font: 'FandolSong-Bold' },
  'pr56-heading-scheme-plain': { align: 'left', font: 'FandolSong-Bold' },
  'pr56-heading-heiti': { align: 'center', font: 'FandolHei-Bold' },
};

for (const [name, expected] of Object.entries(CASES)) {
  test(`${name} heading truth (${expected.align}, ${expected.font})`, () => {
    assert.deepEqual(
      { align: headingTruth(name).align, font: headingTruth(name).font },
      expected,
    );
  });
}

test('ctex 2.5.10 rejects \\ctexset{heading=false}', () => {
  const data = loadError('pr56-heading-ctexset-false');
  assert.equal(data.ok, false);
  assert.match(data.error, /key 'ctex\/heading' is unknown/);
});

test('article+ctex keeps the standard article page style, ctexart uses headings', () => {
  const article = load('pr56-heading-article-ctex');
  const ctexart = load('pr56-heading-ctexart');
  const articleNumber = article.pages[0].words.find(word => word.text === '1' && word.y > 780);
  const ctexartNumber = ctexart.pages[0].words.find(word => word.text === '1' && word.y < 60 && word.x > 450);
  assert.ok(articleNumber, 'article+ctex page number belongs to the footer');
  assert.ok(ctexartNumber, 'ctexart page number belongs to the top-right header');
});