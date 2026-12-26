// Step 1 caption truth: import, export and re-import every caption form from
// the real Fano / TikZ samples. A figure that loses its caption to `null` is a
// silent source-loss bug, independent of whether the math preview renders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importBlocks, serialize } from '../apps/web/src/editor/latex-codec.js';
import { parseDocument } from '../apps/web/latex/document.mjs';
import { captionConfiguration } from '../apps/web/latex/caption-model.mjs';

test('global caption setup excludes scoped and deferred settings', () => {
  const model=captionConfiguration(String.raw`\usepackage{caption}
\captionsetup{font=small,labelsep=quad}
\captionsetup[subfigure]{font=footnotesize}
\newcommand{\later}{\captionsetup{labelsep=colon}}`);
  assert.equal(model.font.size,'small');
  assert.equal(model.labelsep,'quad');
});

test('the final uncaptioned figure keeps a single outer label on round trip', () => {
  const source=readFileSync(new URL('./fixtures/optics-report/main.tex',import.meta.url),'utf8');
  const [group]=importBlocks(parseDocument(source).blocks.find(raw=>raw.includes('\\label{fig:bruh}')));
  assert.equal(group.type,'subfigures');
  assert.equal(group.attrs.captionEnabled,false);
  assert.equal(group.attrs.label,'fig:bruh');
  assert.equal(serialize(group).split('\\label{fig:bruh}').length,2);
});

function nodes(name) {
  const source = readFileSync(new URL(`./fixtures/chinese/${name}.tex`, import.meta.url), 'utf8');
  return parseDocument(source).blocks.flatMap(importBlocks)
    .filter(block => block.type === 'documentImage' || block.type === 'subfigures');
}

function roundtrip(node) {
  const text = serialize(node);
  const again = importBlocks(text);
  assert.equal(again.length, 1, `serialized block re-imported as ${again.length} blocks`);
  assert.equal(again[0].type, node.type);
  return { text, node: again[0] };
}

function assertCaption(node, caption) {
  assert.equal(node.attrs.captionEnabled, true, 'caption command is retained');
  assert.equal(node.attrs.caption, caption);
}

const RASTER_CAPTIONS = [
  '改变$R_1$的实验与理论曲线对比（$C_2=0.8\\,\\mu\\mathrm{F}$，$C=0.5\\,\\mu\\mathrm{F}$）。散点为实测数据，实线为理论曲线。',
  '本实验研究的参数空间散点图。横轴$\\gamma_1/g$，纵轴$\\gamma_2/g$；虚线为$\\gamma_1=\\gamma_2$的$\\mathcal{PT}$对称线。不同颜色代表不同的实验扫描方向。',
];

test('Fano raster captions keep their math and round-trip', () => {
  const figures = nodes('pr56-caption-raster-math');
  assert.equal(figures.length, 2);
  figures.forEach((figure, index) => {
    assert.equal(figure.type, 'documentImage');
    assertCaption(figure, RASTER_CAPTIONS[index]);
    assert.equal(figure.attrs.captionPosition, 'below');
    const result = roundtrip(figure);
    assertCaption(result.node, RASTER_CAPTIONS[index]);
  });
});

const TIKZ_CAPTIONS = [
  'Montgomery 接线示意：同一块 $a\\times b\\times c$ 长方体单晶上，\n\t电流经一对相对侧面注入/流出、在另一对侧面测电压；(a)(b) 两组构型各测一次，即可自洽分离 $\\rho_a$ 与 $\\rho_b$。',
  'van der Pauw 接线示意：四个小接触位于任意形状薄样品的周界上，\n\t两种电流/电压构型各测一次即可解出电阻率；加垂直磁场并正反场、正反电流平均可得霍尔载流子浓度与迁移率。',
];

test('TikZ multiline captions are imported instead of becoming null', () => {
  const figures = nodes('pr56-caption-tikz-multiline');
  assert.equal(figures.length, 2);
  figures.forEach((figure, index) => {
    assert.equal(figure.attrs.tikzSource !== undefined, true, 'TikZ drawing source is kept');
    assertCaption(figure, TIKZ_CAPTIONS[index]);
    assert.equal(figure.attrs.captionNumbered, true);
    const result = roundtrip(figure);
    assertCaption(result.node, TIKZ_CAPTIONS[index]);
    assert.ok(result.text.includes(TIKZ_CAPTIONS[index]), 'caption bytes including source newlines survive');
    assert.match(result.text, index === 0
      ? /\\caption\{Montgomery[\s\S]*\$a\\times b\\times c\$[\s\S]*\\rho_b/
      : /\\caption\{van der Pauw[\s\S]*迁移率/);
    const before = figure.attrs.tikzSource;
    assert.equal(result.node.attrs.tikzSource, before, 'TikZ body survives the round trip');
  });
});

const SOFT = '源码软换行\n在这里折叠为空格。';
const LONG = '这是一段很长的纯文本题注，用来检验浏览器在有限版心宽度下是否按照实际渲染宽度自动折行，而不是根据原始 LaTeX 字符串的长度做出错误判断。题注继续扩展，包含实验条件、样品编号、测量温度与拟合参数的说明，并重复若干次以超过一行：样品编号 A1、A2、A3，测量温度 300K、250K、200K、150K，拟合参数 $\\alpha$ 与 $\\beta$，重复测量三次后取平均。';
const FORMS_CAPTIONS = [
  '',
  '标题在图形上方。',
  '星号标题 $x_1$。',
  SOFT,
  '第一行\\\\第二行',
  '价格 \\$5 与行内 \\(y^2\\)。',
  '环绕图第一行\n第二行 $w_1$',
  '短题注 $C_2=0.8\\,\\mu\\mathrm{F}$ 与 $R_1$。',
  '题注 $C_2=0.8\\,\\mu\\mathrm{F}$、$R_1=10\\,\\mathrm{k\\Omega}$、$L_1=2\\,\\mathrm{mH}$、$f=1\\,\\mathrm{kHz}$。',
  LONG,
];

test('every supported caption form keeps its exact source text', () => {
  const figures = nodes('pr56-caption-forms');
  const images = figures.filter(figure => figure.type === 'documentImage');
  assert.equal(images.length, FORMS_CAPTIONS.length, 'all raster caption fixtures are structured figures');
  images.forEach((figure, index) => {
    assertCaption(figure, FORMS_CAPTIONS[index]);
    const result = roundtrip(figure);
    assertCaption(result.node, FORMS_CAPTIONS[index]);
    assert.match(result.text, /\\caption\*?\{/);
  });
  assert.equal(images[0].attrs.caption, '', 'empty caption stays enabled with an empty argument');
  assert.equal(images[1].attrs.captionPosition, 'above');
  assert.equal(images[2].attrs.captionNumbered, false);
  assert.equal(images[3].attrs.caption, SOFT, 'source soft newline is preserved in the attribute');
});

test('subfigure and wrapfigure multiline captions stay structured', () => {
  const figures = nodes('pr56-caption-forms');
  const subfigures = figures.find(figure => figure.type === 'subfigures');
  assert.ok(subfigures, 'subfigure group is structured');
  assertCaption(subfigures, '总标题 $\\mathcal{PT}$。');
  const [child] = subfigures.content;
  assertCaption(child, '子图一\n$a_1$');
  const subResult = roundtrip(subfigures);
  assertCaption(subResult.node, '总标题 $\\mathcal{PT}$。');
  assertCaption(subResult.node.content[0], '子图一\n$a_1$');
  assert.match(subResult.text, /\\caption\{总标题 \$\\mathcal\{PT\}\$。\}/);

  const wrap = figures.find(figure => figure.attrs?.wrap);
  assert.ok(wrap, 'wrapfigure is structured');
  assertCaption(wrap, '环绕图第一行\n第二行 $w_1$');
  const wrapResult = roundtrip(wrap);
  assertCaption(wrapResult.node, '环绕图第一行\n第二行 $w_1$');
  assert.match(wrapResult.text, /\\caption\{环绕图第一行\n第二行 \$w_1\$\}/);
});

test('no structured figure silently drops a caption to null', () => {
  for (const name of ['pr56-caption-raster-math', 'pr56-caption-tikz-multiline', 'pr56-caption-forms']) {
    for (const figure of nodes(name)) {
      assert.notEqual(figure.attrs.caption, null, `${name} ${figure.type} lost its caption`);
    }
  }
});
