const assert = require('node:assert/strict');
const {chooseEngine} = require('./workspace-ui-helpers.cjs');

const formulaSelector = '.ProseMirror math-field';
const normalize = value => value.replace(/\s+/g, '');

function documentSource(formulas, setup = '') {
  return '\\documentclass{article}\n\\usepackage{amsmath,amssymb}\n' + setup +
    '\n\\begin{document}\n% Keep the authored setup and surrounding text.\n\n' +
    formulas.map(formula => '\\[\n' + formula + '\n\\]').join('\n\n') + '\n\\end{document}\n';
}

async function openFormulas(page, engine, source, count) {
  await page.locator('#file').setInputFiles({
    name: 'math-typesetting.tex', mimeType: 'text/plain', buffer: Buffer.from(source),
  });
  await chooseEngine(page, engine);
  await page.waitForFunction(({engine, count, selector}) => {
    const paper = document.querySelector('.document-page');
    const fields = [...document.querySelectorAll(selector)];
    return paper?.dataset.engine === engine && !paper.hasAttribute('data-pagination-measuring') &&
      fields.length === count && fields.every(field => field.shadowRoot?.querySelector('.ML__base'));
  }, {engine, count, selector: formulaSelector});
  return page.locator(formulaSelector);
}

async function boxDimensions(field) {
  return field.evaluate(async field => {
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    const root = field.shadowRoot;
    const top = root.querySelector('.ML__strut');
    const ascent = top.getBoundingClientRect();
    const depth = root.querySelector('.ML__strut--bottom').getBoundingClientRect().bottom - ascent.bottom;
    const texPt = parseFloat(getComputedStyle(top).height) / ascent.height * 72.27 / 96;
    return [root.querySelector('.ML__base').getBoundingClientRect().width, ascent.height, depth]
      .map(value => value * texPt);
  });
}

async function checkBoxes(fields, engine, expected) {
  for (const [index, reference] of expected.entries()) {
    const field = fields.nth(index);
    await field.scrollIntoViewIfNeeded();
    const rest = await boxDimensions(field);
    await field.click();
    const focused = await boxDimensions(field);
    assert.equal(await field.evaluate(field => field.matches(':focus-within')), true,
      engine + ' formula ' + (index + 1) + ' accepts focus');
    for (const actual of [rest, focused])
      assert.ok(reference.every((value, dim) => Math.abs(actual[dim] - value) < .5),
        engine + ' formula ' + (index + 1) + ' measured ' + actual + ', TeX ' + reference);
    await field.evaluate(field => field.blur());
  }
}

async function checkPlaceholders(page, engine, mod) {
  const placeholders = [
    '\\begin{pmatrix}a&\\placeholder{}\\\\c&d\\end{pmatrix}',
    '\\frac{a}{\\placeholder{}}',
    '\\sqrt[\\placeholder{}]{x}',
  ];
  const expected = [
    '\\begin{pmatrix}a&7\\\\c&d\\end{pmatrix}',
    '\\frac{a}{7}',
    '\\sqrt[7]{x}',
  ];
  const setup = '\\usepackage{unicode-math}\n\\setmathfont{Latin Modern Math}';
  const fields = await openFormulas(page, engine, documentSource(placeholders, setup), placeholders.length);
  for (const [index, tex] of expected.entries()) {
    const field = fields.nth(index);
    const placeholder = field.locator('.lineae-placeholder');
    await field.scrollIntoViewIfNeeded();
    const rest = await placeholder.boundingBox();
    assert.ok(rest?.width > 0 && rest.height > 0, engine + ' placeholder has a clickable box');
    // MathLive hit-tests the coordinate at the field. A fraction's visual
    // stacking span can be the pointer target above this nested box.
    await page.mouse.click(rest.x + rest.width / 2, rest.y + rest.height / 2);
    const focused = await placeholder.boundingBox();
    assert.ok(focused && Math.abs(focused.width - rest.width) < .5 &&
      Math.abs(focused.height - rest.height) < .5, engine + ' placeholder size is stable');
    await page.keyboard.type('7');
    assert.equal(normalize(await field.evaluate(field => field.value)), tex);
  }
  // Editing-only placeholders are not TeX source. Exercise document history
  // and serialization with the same structures in a compilable document.
  const formulas = [
    '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', '\\frac{a}{b}', '\\sqrt[3]{x}',
  ];
  const editable = await openFormulas(page, engine, documentSource(formulas, setup), formulas.length);
  for (const [index, tex] of expected.entries()) {
    const field = editable.nth(index);
    const value = () => field.evaluate(field => field.value).then(normalize);
    await field.click();
    await field.evaluate((field, symbol) => {
      const model = field._mathfield.model;
      for (let offset = 1; offset <= field.lastOffset; offset++) {
        if (model.at(offset)?.value !== symbol) continue;
        field.selection = {ranges: [[offset - 1, offset]]};
        return;
      }
      throw new Error('Editable atom is missing: ' + symbol);
    }, index === 2 ? '3' : 'b');
    await page.keyboard.type('7');
    assert.equal(await value(), tex);
    await page.keyboard.press(mod + '+z');
    assert.equal(await value(), normalize(formulas[index]));
    await page.keyboard.press(mod + '+Shift+z');
    assert.equal(await value(), tex);
  }
  await page.locator('[data-source-mode=source]').click();
  const saved = await page.locator('.tex-code .cm-content')
    .evaluate(node => node.cmView.view.state.doc.toString());
  assert.ok(saved.includes('% Keep the authored setup and surrounding text.'));
  assert.ok(saved.includes('\\setmathfont{Latin Modern Math}'));
  for (const tex of expected) assert.ok(normalize(saved).includes(tex), saved);
  await page.locator('[data-source-mode=body]').click();
}

async function checkTexMathRendering(page, mod) {
  // XeLaTeX 10pt article + amsmath. \setbox0=\hbox{$...$}, then
  // \wd0, \ht0 and \dp0. Inline and display differ at the inner surd.
  const radicals = [
    '\\sqrt{\\frac{\\sqrt[\\frac13]{\\frac15}}{2}}',
    '\\sqrt{x}', '\\sqrt{\\sqrt{x}}', '\\sqrt[\\frac13]{\\frac15}',
    '\\sqrt{\\sqrt{\\sqrt{x}}}',
  ];
  const pairs = radicals.map(x => 'Text $' + x + '$.\n\n\\[' + x + '\\]').join('\n\n');
  const sample = documentSource([]).replace('\\end{document}', pairs + '\n\\end{document}');
  await checkBoxes(await openFormulas(page, 'xelatex', sample, 10), 'Xe radical', [
    [30.063,18.092,6.308], [32.367,27.059,9.342],
    [14.049,8.003,2.397], [14.049,8.491,1.909],
    [24.049,9.653,2.747], [24.049,13.629,4.771],
    [19.411,12.350,6.050], [20.425,16.513,7.887],
    [34.049,13.303,5.097], [34.049,17.767,6.633],
  ]);
  await checkBoxes(await openFormulas(page, 'lualatex', sample, 10), 'Lua radical', [
    [29.591,19.146,5.254], [32.367,27.059,9.342],
    [14.049,8.003,2.397], [14.049,8.491,1.909],
    [24.049,9.653,2.747], [24.049,13.629,4.771],
    [19.411,12.350,6.050], [20.425,16.513,7.887],
    [34.049,13.303,5.097], [34.049,17.767,6.633],
  ]);
  const matrix = '\\begin{pmatrix} a_{11} & \\dfrac{b}{c} \\\\ \\sqrt{x} & d^k \\end{pmatrix}';
  const aligned = '\\begin{aligned}\\dfrac{a}{b}&=c\\\\\\dfrac{d}{e}&=f\\end{aligned}';
  for (const engine of ['xelatex', 'lualatex']) {
    const source = documentSource([
      matrix, aligned, '\\sqrt[3]{\\frac{1+\\sqrt{1+x^2}}{1-\\frac{x^2}{4}}}',
      '\\operatorname*{arg\\,min}_{x\\in\\mathbb{R}}\\left\\{\\frac12x^2+\\lambda|x|\\right\\}',
      '\\iint_{\\Omega}\\frac{e^{-x^2-y^2}}{\\sqrt{1+x^2+y^2}}\\,\\mathrm{d}x\\,\\mathrm{d}y',
      '\\iiint', '\\iint\\limits_0^1',
      '\\begin{aligned}d(\\alpha\\smile\\beta)&=d\\alpha\\smile\\beta+(-1)^{|\\alpha|}\\alpha\\smile d\\beta\\\\d^2&=0\\end{aligned}',
    ]);
    // Native XeLaTeX and LuaLaTeX report the same widths, heights and depths
    // for these expressions in a display-style \hbox.
    await checkBoxes(await openFormulas(page, engine, source, 8), engine, [
      [50.007, 18.830, 13.830], [26.991, 23.750, 18.750], [66.004, 18.534, 11.867],
      [95.983, 14.500, 9.963], [107.312, 16.634, 11.300], [23.334, 13.611, 8.611],
      [16.667, 21.122, 15.789], [164.473, 17.110, 12.110],
    ]);
    const customized = documentSource([matrix, aligned],
      '\\setlength{\\arraycolsep}{2.5pt}\n\\setlength{\\jot}{0pt}');
    await checkBoxes(await openFormulas(page, engine, customized, 2), engine,
      [[45.007, 18.830, 13.830], [26.991, 22.250, 17.250]]);
    const openType = documentSource([
      '\\int_0^{\\infty}\\frac{t^{k+1}}{1+t^2}\\,\\mathrm{d}t+\\mathbb{R}',
      '\\begin{pmatrix}\\frac ab&\\Gamma(s)\\\\\\operatorname{im} d&\\sqrt[3]{t}\\end{pmatrix}',
    ], '\\usepackage{unicode-math}\n\\setmathfont{Latin Modern Math}');
    const fontFields = await openFormulas(page, engine, openType, 2);
    await page.waitForFunction(selector => {
      const fields = [...document.querySelectorAll(selector)];
      return fields.length === 2 && fields.every(field =>
        field.shadowRoot?.querySelector('.ML__base [style*="Latin Modern Math"]') &&
        field.shadowRoot?.querySelector('.ML__base svg path')) &&
        [...document.fonts].some(face => face.family.includes('Latin Modern Math') && face.status === 'loaded');
    }, formulaSelector);
    await checkBoxes(fontFields, engine, engine === 'xelatex'
      ? [[77.299, 15.259, 10.150], [61.657, 14.763, 9.762]]
      : [[77.418, 15.258, 10.750], [61.657, 14.763, 9.763]]);
    await checkPlaceholders(page, engine, mod);
  }
}

module.exports = {checkTexMathRendering};
