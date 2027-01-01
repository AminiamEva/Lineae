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

test('Xe odd/even fields and coloured rules use native fancyhdr with one reversible source edit',()=>{
  const before=source.replace('{article}','[11pt,oneside]{article}').replace('Here.',
    '\\thispagestyle{plain}\r\n\\markboth{Chapter}{Section}\r\nHere.\r\n\\newpage There.');
  const m=new Manuscript(before,{xe:true});
  m.selection={anchor:before.indexOf('There.')+5,head:before.indexOf('Here.')};
  const original=m.selection;
  const fields={oddEven:true,headerEnabled:true,headerWidth:'0.8pt',headerColor:'#228833',
    footerWidth:'1.5pt',footerColor:'#bd3465','header-left':'Odd \\leftmark','header-right-even':'Even \\rightmark',
    'footer-left':'Page \\thepage','footer-right-even':'\\thepage & total'};
  const draft=furnitureDraft(m);
  const op=draft.apply({...draft.values,...fields});
  assert.equal(op.edits.length,1);
  m.apply(op.edits,op.next);
  const after=m.source;
  assert.ok(after.startsWith('\\documentclass[11pt,twoside]{article}\r\n% Original layout\r\n'));
  assert.ok(after.endsWith(before.slice(before.indexOf('\\begin{document}'))));
  assert.equal(after.indexOf('There.')+5,m.selection.anchor);
  assert.equal(after.indexOf('Here.'),m.selection.head);
  assert.ok(!/(?<!\r)\n/.test(after));
  for(const expected of ['\\fancyhead[LO]{Odd \\leftmark}','\\fancyhead[RE]{Even \\rightmark}',
    '\\fancyfoot[LO]{Page \\thepage}','\\fancyfoot[RE]{\\thepage{} \\& total}',
    '\\renewcommand{\\headrulewidth}{0.8pt}','\\renewcommand{\\footrulewidth}{1.5pt}',
    '\\color[HTML]{228833}','\\color[HTML]{BD3465}'])assert.ok(after.includes(expected),expected);
  const again=furnitureDraft(m);
  for(const [key,value] of Object.entries(fields))assert.equal(again.values[key],value);
  assert.deepEqual(again.apply(again.values).edits,[]);
  assert.ok(m.history());assert.equal(m.source,before);assert.deepEqual(m.selection,original);
  assert.equal(draft.apply(draft.values),undefined);
  assert.ok(m.history(true));assert.equal(m.source,after);
  change(m,{headerEnabled:false});
  assert.equal(furnitureDraft(m).values['header-right-even'],'Even \\rightmark');
  change(m,{headerEnabled:true});
  assert.equal(m.source,after);
  change(m,{oddEven:false});
  assert.ok(m.source.includes('\\fancyhead[L]{Odd \\leftmark}'));
  assert.doesNotMatch(m.source,/\\fancy(?:head|foot)\[[LCR][OE]\]/);
  assert.ok(!furnitureDraft(m).values.oddEven);
});

test('Xe changing only the footer preserves the disabled default header and protects manually edited rules',()=>{
  const m=new Manuscript(source,{xe:true});
  change(m,{footerWidth:'1pt',footerColor:'#12589d'});
  const draft=furnitureDraft(m);
  assert.equal(draft.values.headerEnabled,false);
  assert.equal(draft.values.headerWidth,'0.4pt');
  change(m,{headerEnabled:true,'header-center':'A'});
  assert.ok(m.source.includes('\\renewcommand{\\headrulewidth}{0.4pt}'));
  assert.equal((m.source.match(/\\usepackage\{xcolor\}/g)??[]).length,1);
  const custom=m.source.replace('\\leaders\\hrule','\\kern2pt\\leaders\\hrule');
  assert.equal(furnitureDraft(new Manuscript(custom,{xe:true})),undefined);
});

test('Xe imports plain parity selectors but rejects custom definitions, unsafe widths, colors and even-page TeX',()=>{
  const supplied=source.replace('% Original layout',
    '\\usepackage{fancyhdr}\r\n\\pagestyle{fancy}\r\n\\fancyhead[LO,RE]{\\leftmark}');
  const m=new Manuscript(supplied,{xe:true});
  const draft=furnitureDraft(m);
  assert.equal(draft.values['header-left'],'\\leftmark');
  assert.equal(draft.values['header-right-even'],'\\leftmark');
  // Both profiles now own the same unambiguous odd/even slots.
  assert.equal(furnitureDraft(new Manuscript(supplied)).values['header-right-even'],'\\leftmark');
  assert.equal(furnitureDraft(new Manuscript(supplied.replace('\\leftmark','\\textbf{Bold}'),{xe:true})),undefined);
  for(const fields of [{headerWidth:'1pt}\\input{file}'},{footerColor:'#fff'},{'footer-left-even':'\\input{file}'}])
    assert.equal(draft.apply({...draft.values,...fields}),undefined);
  assert.equal(m.source,supplied);
});
