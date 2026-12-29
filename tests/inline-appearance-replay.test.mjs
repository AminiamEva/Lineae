import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {xcolorMaps} from '../apps/web/latex/color-map.mjs';
import {parseInline} from '../apps/web/latex/inline.mjs';

const tex=String.raw;
const preamble=tex`\usepackage{xcolor}
\definecolor{Red}{HTML}{193BCD}
\definecolor{green}{HTML}{F58225}`;
const paragraph=(body)=>importBlocks(body,{colors:xcolorMaps(preamble).context})[0];
const styles=(body)=>paragraph(body).content.map(part=>part.marks?.find(mark=>mark.type==='textStyle')?.attrs);
const marked=(body,key)=>paragraph(body).content.map(part=>part.marks?.some(mark=>mark.type===key));
test('soul highlights preserve case-sensitive and redefined names',()=>{
  const body=tex`{\sethlcolor{Red}\hl{One}} {\sethlcolor{green}\hl{Two}} {\sethlcolor{red}\hl{Three}}`;
  assert.deepEqual(styles(body).filter(Boolean).map(style=>style.backgroundColor.toLowerCase()),['#193bcd','#f58225','#ff0000']);
  assert.equal(serialize(paragraph(body)).trim(),body);
});
test('nested HTML textcolor supplies the current color without escaping its group',()=>{
  const body=tex`\textcolor{blue}{Blue \textcolor[HTML]{FF0000}{Red \textcolor{.}{Current}} Blue}`;
  const block=paragraph(body);
  assert.deepEqual(block.content.map(node=>node.marks.find(m=>m.type==='latexStyle').attrs.stack.at(-1).color),['#0000ff','#ff0000','#ff0000','#0000ff']);
  assert.equal(serialize(block).trim(),body);
  assert.equal(styles(tex`\textcolor[HTML]{AABBDD}{simple}`)[0].color,'#AABBDD');
});
test('math uses active package options and only reuses the same current preamble',()=>{
  const source=tex`\usepackage[dvipsnames,svgnames,x11names]{xcolor}`;
  const enabled=xcolorMaps(source);
  assert.equal(enabled.resolve('AntiqueWhite2'),'#eedfcc');
  assert.ok(enabled.resolve('RubineRed'));
  assert.equal(xcolorMaps(source),enabled);
  assert.equal(xcolorMaps('').resolve('AntiqueWhite2'),null);
  assert.equal(xcolorMaps(source).resolve('AntiqueWhite2'),'#eedfcc');
});
test('weight and shape resets only override their own axis',()=>{
  const body=tex`\textbf{A\textit{B\textmd{C}\textup{D}}E}`;
  assert.deepEqual(marked(body,'bold'),[true,true,false,true,true]);
  assert.deepEqual(marked(body,'italic'),[false,true,true,false,false]);
});
test('emphasis toggles italic and keeps ulem mode',()=>{
  for(const body of [tex`\textit{A\emph{B}C}`,tex`{\itshape A\emph{B}C}`,tex`\emph{A\emph{B}C}`]){
    assert.deepEqual(marked(body,'italic'),[true,false,true]);
  }
  assert.equal(parseInline(tex`\emph{Test}`,0,{ulem:'ulforem'})[0].latexStyle.ulforem,true);
});
test('textnormal resets the font family without cancelling Large',()=>{
  const body=tex`{\Large \texttt{A\textnormal{B}C}}`;
  assert.deepEqual(marked(body,'code'),[true,false,true]);
  assert.deepEqual(styles(body).map(s=>s.fontSize),['14.4pt','14.4pt','14.4pt']);
  assert.deepEqual(marked(tex`{\ttfamily A\textnormal{B}C}`,'code'),[true,false,true]);
});
