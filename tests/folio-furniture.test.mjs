import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {furnitureDraft} from '../apps/web/folio/furniture.mjs';

const source=['\\documentclass{article}','% Original layout','\\begin{document}','Here.','\\end{document}',''].join('\r\n');
const change=(m,fields)=>{
  const draft=furnitureDraft(m);
  const op=draft.apply({...draft.values,...fields});
  assert.ok(op);
  m.apply(op.edits,op.next);
};

test('six page slots, rules and disabled drafts preserve the exact body, history and CRLF',()=>{
  const m=new Manuscript(source),old=m.selection;
  const settings={headerEnabled:true,'header-left':'A & B','header-center':'Section','header-right':'Page \\thepage',
    'footer-left':'Left','footer-center':'2_3','footer-right':'50%',headerRule:false,footerRule:true};
  change(m,settings);
  const edited=m.source;
  assert.ok(edited.endsWith(source.slice(source.indexOf('\\begin{document}'))));
  assert.match(edited,/\\fancyhead\[L\]\{A \\& B\}/);
  assert.match(edited,/\\fancyfoot\[R\]\{50\\%\}/);
  assert.equal(edited.indexOf('Here.'),m.selection.head);
  assert.ok(!/(?<!\r)\n/.test(edited));
  assert.ok(edited.includes('% Original layout\r\n'));
  const draft=furnitureDraft(m);
  assert.deepEqual(draft.apply(draft.values).edits,[]);
  for(const [key,value] of Object.entries(settings))assert.equal(draft.values[key],value);
  change(m,{headerEnabled:false});
  assert.equal(furnitureDraft(m).values['header-left'],'A & B');
  change(m,{headerEnabled:true});
  assert.equal(m.source,edited);
  m.history();m.history();m.history();
  assert.equal(m.source,source);assert.deepEqual(m.selection,old);
  m.history(true);assert.equal(m.source,edited);
  assert.equal(draft.apply(draft.values),undefined,'stale dialog cannot write after undo/redo');
});

test('reject unsupported styles, ambiguous markup, manual edits and commands in text fields',()=>{
  for(const directive of ['\\pagestyle{custom}','\\fancyhead[L]{\\textbf{Bold}}',
    '\\fancyhead[RE]{Odd}', '\\fancypagestyle{custom}{}','% lineae:furniture:start']){
    assert.equal(furnitureDraft(new Manuscript(source.replace('% Original layout',directive))),undefined);
  }
  const m=new Manuscript(source);
  const draft=furnitureDraft(m);
  for(const value of ['\\input{unexpected}','x%\\par','@@lineae-page@@','a\nb'])
    assert.equal(draft.apply({...draft.values,headerEnabled:true,'header-left':value}),undefined);
  change(m,{headerEnabled:true,'header-left':'A'});
  assert.equal(furnitureDraft(new Manuscript(m.source.replace('\\pagestyle{fancy}','\\pagestyle{fancy}% custom'))),undefined);
});

test('disabling the last custom slot keeps the named style and odd/even settings until restored',()=>{
  for(const separate of [true,false]){
    const m=new Manuscript(source);
    change(m,{scope:'section',oddEven:true,headerEnabled:true,'header-left':'Odd','header-left-even':separate?'Even':'Odd'});
    const enabled=m.source;
    change(m,{headerEnabled:false});
    assert.doesNotMatch(m.source,/\\usepackage\{fancyhdr\}/);
    const reopened=new Manuscript(m.source);
    const draft=furnitureDraft(reopened);
    assert.equal(draft.values.scope,'section');
    assert.equal(draft.values.oddEven,true);
    change(reopened,{headerEnabled:true});
    assert.equal(reopened.source,enabled);
  }
});

for(const scope of ['document','section']){
  test('odd and even running fields, marks and coloured rules round-trip in '+scope+' style',()=>{
    const m=new Manuscript(source.replace('{article}','[oneside,a4paper]{article}'));
    const before=m.source;
    const values={scope,oddEven:true,headerEnabled:true,headerRule:true,headerWidth:'0.8pt',headerColor:'#397235',
      'header-left':'Odd & \\thepage','header-left-even':'Even \\leftmark','header-right-even':'\\rightmark 页',
      footerRule:true,footerWidth:'1pt',footerColor:'#204080'};
    change(m,values);
    assert.match(m.source,/\\documentclass\[twoside,a4paper\]\{article\}/);
    assert.match(m.source,/\\fancyhead\[LE\]\{Even \\leftmark\}/);
    assert.match(m.source,/\\fancyhead\[RE\]\{\\rightmark\{\} 页\}/);
    assert.match(m.source,/\\renewcommand\{\\headrulewidth\}\{0.8pt\}/);
    assert.match(m.source,/\\color\[HTML\]\{204080\}/);
    const after=m.source;
    const reopened=furnitureDraft(new Manuscript(after));
    for(const [key,value] of Object.entries(values))assert.equal(reopened.values[key],value,key);
    assert.equal(m.selection.head,m.source.indexOf('Here.'));
    assert.ok(!/(?<!\r)\n/.test(after));
    for(const invalid of [{headerWidth:'1\\input{file}'},{headerColor:'red'},{'header-left-even':'\\input{}'}])
      assert.equal(reopened.apply({...reopened.values,...invalid}),undefined);
    m.history();assert.equal(m.source,before);
    m.history(true);assert.equal(m.source,after);
    change(m,{oddEven:false});
    assert.match(m.source,/\\fancyhead\[L\]\{Odd \\& \\thepage\}/);
    assert.doesNotMatch(m.source,/\\fancyhead\[LE\]/);
  });
}
