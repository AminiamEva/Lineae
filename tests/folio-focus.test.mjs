import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {focusAt,focusHit,wordRangesAt} from '../apps/web/folio/focus.mjs';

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

test('word gestures retain dictionary boundaries and occurrence across a Chinese chapter',()=>{
  const prose=[
    '微分几何研究曲线与曲面的局部性质。为了说明坐标变换，我们先考虑二维平面上的一个简单例子。'+
      '沿着光滑曲线移动一个向量时，可以比较它在不同位置的方向。',
    '当用户在一段很长的中文正文中选择一个单词时，编辑器应当准确识别当前光标所在的位置。'+
      '打开文档以后，按下键盘上的方向键，观察光标沿着段落移动。'
  ].join('\r\n\r\n');
  const source=Array(20).fill(prose).join('\r\n\r\n');
  const {layout}=sample(source);
  assert.ok(layout.pages>1);
  for(const token of ['曲线','曲面','局部','性质','二维','平面','光滑','向量','中文','单词',
    '编辑器','准确','识别','光标','位置','文档','方向键','段落']){
    for(let i=source.indexOf(token);i!==-1;i=source.indexOf(token,i+token.length)){
      for(let k=0;k<token.length;k++)
        assert.deepEqual(wordRangesAt(layout,i+k,0),[{from:i,to:i+token.length}],token+' @ '+i);
    }
  }
  const edge=source.lastIndexOf('光滑曲线')+2;
  assert.deepEqual(wordRangesAt(layout,edge,-1),[{from:edge-2,to:edge}]);
  assert.deepEqual(wordRangesAt(layout,edge,1),[{from:edge,to:edge+2}]);
});

test('word ranges cross nested styles and omitted CJK line breaks without touching syntax',()=>{
  const source='在\\textbf{编\\emph{辑}}器中移动光\r\n标。x $y$';
  const {layout}=sample(source);
  const parts=pos=>wordRangesAt(layout,pos,0)?.map(({from,to})=>source.slice(from,to));
  assert.deepEqual(parts(source.indexOf('辑')),['编','辑','器']);
  assert.deepEqual(parts(source.indexOf('标')),['光','标']);
  for(const token of ['。',' ','y','textbf'])assert.equal(wordRangesAt(layout,source.indexOf(token),0),null);
  const copy=wordRangesAt(layout,source.indexOf('辑'));
  copy[0].to=source.length;
  assert.deepEqual(parts(source.indexOf('辑')),['编','辑','器']);
});

test('table and list word queries stay in the exact cell or item',()=>{
  const source='\\begin{tabular}{ll}\n中文排版 & 中文排版 \\\\\n\\end{tabular}\n\n'+
    '\\begin{enumerate}\n\\item 中文排版\n\\item 中文排版\n\\end{enumerate}';
  const {layout}=sample(source);
  assert.equal(layout.areas.length,2);
  for(const match of source.matchAll(/排版/g)){
    assert.deepEqual(wordRangesAt(layout,match.index,1),[{from:match.index,to:match.index+2}]);
  }
  assert.equal(focusAt(layout,source.indexOf('排版')).isWordLike,undefined);
});

test('the two sides of a word gap follow the nearer glyph instead of a distant caret',()=>{
  const source='initial second third',gap=source.lastIndexOf(' ');
  const {layout,text}=sample(source),space=layout.lines[0].cells.find(c=>c.from===gap);
  const at=ratio=>text(focusHit(layout,space.x+ratio*space.width,space.y+5));
  assert.deepEqual(at(.25),['second']);
  assert.deepEqual(at(.75),['third']);
});
