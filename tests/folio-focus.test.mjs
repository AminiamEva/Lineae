import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {focusAt,focusHit} from '../apps/web/folio/focus.mjs';

const engine=new Compositor({
  glyph:text=>({width:10,height:18,ascent:14,text}),pair:()=>0,
  math:()=>({width:50,height:30,ascent:23}),image:()=>.4,raw:()=>40
});
function sample(source){
  const m=new Manuscript(source);
  const layout=engine.layout(source,m.doc);
  function hover(pos){
    const c=layout.lines.flatMap(line=>line.cells).find(c=>c.from===pos);
    return focusHit(layout,c.x+c.width*.8,c.y+c.height/2);
  }
  const text=result=>result.ranges.map(({from,to})=>source.slice(from,to));
  return {layout,hover,text};
}

test('one rendered word across nested markup retains separate exact TeX spans',()=>{
  const source='alpha\r\n\r\n'+String.raw`al\textbf{ph\emph{a}}.`;
  const {layout,hover,text}=sample(source),start=source.lastIndexOf('al');
  const word=hover(start);
  assert.deepEqual(text(word),['al','ph','a']);
  assert.equal(word.rects.length,1);
  assert.equal(word.rects[0].width,50);
  assert.equal(word.ranges[0].from,start);
  assert.equal(focusAt(layout,source.indexOf('{a}')+1),word);
  assert.deepEqual(text(focusAt(layout,source.indexOf('emph'),0)),['\\emph{a}']);
  assert.equal(focusAt(layout,source.indexOf('\r')+1,0),null);
});

test('CJK dictionary words, escaped characters, composite graphemes and boundary affinity',()=>{
  const source='中文。 中文 \\& e\u0301lan 🪷 apple, pear';
  const {layout,hover,text}=sample(source);
  const second=source.lastIndexOf('中文');
  assert.deepEqual(hover(second+1).ranges,[{from:second,to:second+2}]);
  assert.deepEqual(text(focusAt(layout,second)),['中文']);
  assert.deepEqual(text(hover(source.indexOf('\\'))),['\\&']);
  assert.deepEqual(text(hover(source.indexOf('e'))),['e\u0301lan']);
  assert.deepEqual(text(focusAt(layout,source.indexOf('🪷')+1)),['🪷']);
  const comma=source.indexOf(',');
  assert.deepEqual(text(focusAt(layout,comma)),['apple']);
  assert.deepEqual(text(focusAt(layout,comma,0)),[',']);
  assert.equal(focusAt(layout,comma+1,0),null);
  assert.equal(focusHit(layout,5,5),null);
});

test('a soft-wrapped word spans two paper lines and a single source interval',()=>{
  const source='a'.repeat(90);
  const {layout,hover}=sample(source);
  const word=hover(84);
  assert.equal(word.rects.length,2);
  assert.deepEqual(word.ranges,[{from:0,to:90}]);
  assert.equal(focusAt(layout,layout.lines[1].from),word);
  const shorter=sample('a'.repeat(5));
  assert.equal(shorter.hover(1).rects.length,1);
});

test('table area includes padding and empty cells, with precedence for a formula',()=>{
  const source=String.raw`\begin{tabular}{ll}
  one word & $x$ \\
 & two \\
\end{tabular}`;
  const {layout,hover,text}=sample(source);
  assert.equal(layout.areas.length,4);
  for(const [i,a] of layout.areas.entries()){
    const target=focusHit(layout,a.x+1,a.y+1);
    assert.deepEqual(text(target),[['one word'],['$x$'],[''],['two']][i]);
    if(i!==1)assert.deepEqual(target,focusAt(layout,a.part.bodyFrom));
  }
  const formula=hover(source.indexOf('$'));
  assert.deepEqual(formula,focusAt(layout,source.indexOf('x')));
  assert.equal(formula.rects[0].width,50);
});

test('list markers, duplicate inline objects, display math and image paths map by occurrence',()=>{
  const source=String.raw`\begin{itemize}
\item $x$ $x$
\end{itemize}

\[a+b\]

\includegraphics{photo.png}`;
  const {layout,hover,text}=sample(source);
  const first=layout.lines[0];
  const item=focusHit(layout,first.x-19,first.y+5);
  assert.deepEqual(text(item),['\\item']);
  assert.deepEqual(item,focusAt(layout,source.indexOf('item $')));
  assert.equal(layout.objects.length,4);
  for(const c of layout.objects){
    assert.deepEqual(hover(c.from),focusAt(layout,c.from+2,0));
    assert.deepEqual(hover(c.from).ranges,[{from:c.from,to:c.to}]);
  }
  assert.deepEqual(text(focusAt(layout,source.indexOf('photo'))),['\\includegraphics{photo.png}']);
});
