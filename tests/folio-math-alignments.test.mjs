import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {formulaEdit} from '../apps/web/folio/math-edit.mjs';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {nativeDamage} from '../apps/web/folio/damage.mjs';

const tex=String.raw;
const document=(name,body,preamble='')=>'\\documentclass{article}\r\n\\usepackage{amsmath}\r\n'+preamble+
  '\\begin{document}\r\n\\begin{'+name+'}'+body+'\\end{'+name+'}\r\n\\end{document}';

test('Lua alignment fields own only their expression, never the outer environment or row annotations',()=>{
  for(const name of ['align','align*','alignat','alignat*','flalign','flalign*','gather','gather*','multline','multline*']){
    const split=name.includes('align'),arity=name.includes('alignat')?'{ 1 }':'';
    const body=arity+(split?'a&':'')+'=x% keep & \\\\ \r\n'+tex`\tag*{A}\label{eq:a}\\*[2pt]`;
    const source=document(name,body+(split?'b&':'')+tex`=\frac{1}{n}\notag`);
    const m=new Manuscript(source),[block]=m.doc.blocks;
    assert.equal(block.type,'raw','Draft retains the protected wrapper');
    assert.deepEqual(block.prose?.map(c=>source.slice(c.from,c.to)),split?
      ['a','=x','b',tex`=\frac{1}{n}`]:['=x',tex`=\frac{1}{n}`],name);
    const cell=block.prose.at(-1);
    const edit=formulaEdit(m,cell,tex`=\frac{1}{n}+z`);
    m.apply(edit.edits,edit.next);
    const changed=source.replace('{n}','{n}+z');
    assert.equal(m.source,changed);
    m.history(false);assert.equal(m.source,source);
    m.history(true);assert.equal(m.source,changed);
  }
});

test('mixed metadata, captured environments and intertext do not turn into editable math',()=>{
  for(const [body,preamble] of [
    [tex`a\label{x}b&=c\\d&=e`],
    [tex`a&=b\\\intertext{continued} c&=d`],
    [tex`a&=b\\c&=d`,tex`\renewenvironment{align}{}{}`],
    [tex`x&=a\tag{NOTE}`,tex`\renewcommand{\tag}[1]{#1}`],
    [tex`a&=\frac{\label{eq:x}x}{2}`],
    [tex`a&=b\tag{x}{extra}`],
    [tex`a&=\notag{next}`],
  ])assert.equal(new Manuscript(document('align',body,preamble)).doc.blocks[0].prose,undefined);
});

test('an expression can contain nested matrix rows, but cannot introduce outer separators or annotations',()=>{
  const source=document('align',tex`a&=b\\c&=d`),m=new Manuscript(source),cell=m.doc.blocks[0].prose[1];
  for(const body of [tex`a&b`,tex`c\\d`,tex`q\tag{a}`,tex`\frac{\label{a}x}{y}`])
    assert.equal(formulaEdit(m,cell,body),undefined);
  const body=tex`=\begin{pmatrix}a&b\\c&d\end{pmatrix}`;
  const op=formulaEdit(m,cell,body);
  m.apply(op.edits,op.next);
  assert.equal(m.source,source.replace('=b',body));
  assert.equal(m.doc.blocks[0].prose.length,4);
});

test('editing the first atom cannot turn it into a row option or part of a numbering switch',()=>{
  for(const [prefix,edit,expected] of [
    [tex`\\`,'*x','{*}x'],
    [tex`\\*`,'[1pt]x',tex`\lbrack{}1pt]x`],
    [tex`\\[2pt]`,'[1pt]x','[1pt]x'],
    [tex`\\\nonumber`,'xyz',' xyz'],
  ]){
    const source=document('align',tex`a&=b`+prefix+'+c&=d');
    const m=new Manuscript(source),cell=m.doc.blocks[0].prose[2],op=formulaEdit(m,cell,edit);
    m.apply(op.edits,op.next);
    assert.equal(m.source,source.replace('+c',expected));
    const atom=m.doc.blocks[0].prose[2];
    assert.equal(m.source.slice(atom.from,atom.to),expected.trimStart());
    m.history(false);assert.equal(m.source,source);
  }
});

test('Lua alignment mapping requires each physical row and cell including empty slots and nested surrounds',()=>{
  const source=document('align',tex`a&=b\tag*{Ta}\\&=c`);
  const glyph=x=>['g',1,97,0,x,0,1000],on=['m','on',50000],off=['m','off',40000];
  const first=[on,glyph(11000),off,on,on,glyph(12000),off,off,glyph(50000),glyph(50900)];
  const second=[on,off,on,glyph(12100),off];
  function read(...rows){
    const lines=rows.map((items,i)=>({x:10000,y:20000+i*15000,h:7500,d:1000,w:60000,items}));
    const placement={par_id:2,fragments:[{page:1,first_line:1,last_line:lines.length,
      xs:lines.map(l=>l.x),baselines:lines.map(l=>l.y)}]};
    return nativeRows({source,spans:[{id:2,kind:'Env',range:{start:0,end:source.length}}],
      layout:{compile:{state:'Ok'},convergence:{state:'Converged'},pages_total:1,
        pages_changed:[{page:1,dl:{page_width:200000,page_height:300000,lines}}],placements:[placement]}});
  }
  assert.deepEqual(read(first,second).map(l=>source.slice(l.from,l.to)),['a','=b','=c']);
  assert.deepEqual(read(first),[]);
  assert.deepEqual(read(first,second.slice(2)),[]);
  assert.deepEqual(read(first,second.slice(0,-1)),[]);
  assert.deepEqual(read(first,[...second,on,glyph(13000),off]),[]);
  assert.deepEqual(read(first.concat([['M']]),second),[]);
});

test('moving between native expressions repaints only the old and new rows',()=>{
  const part={type:'math',amsRow:0},row={part,page:1,y:120,height:22};
  const next={...row,part:{...part,amsRow:1},y:145};
  const views=[{height:800,scale:1},{height:800,scale:1}];
  const layout={views,lines:[row,next],fontSize:12,rules:[]},selection={anchor:0,head:0};
  const idle={layout,selection};
  const one={...idle,active:part,math:true,layout:{...layout,field:{row}}};
  const two={...one,active:next.part,layout:{...layout,field:{row:next},alignmentRows:[row]}};
  assert.deepEqual(nativeDamage(0,idle,one),[108,154]);
  assert.deepEqual(nativeDamage(0,one,two),[108,179]);
  assert.equal(nativeDamage(1,one,two),null);
  assert.equal(nativeDamage(0,two,two),null);
  assert.deepEqual(nativeDamage(0,two,idle),[108,179]);
  assert.deepEqual(nativeDamage(0,idle,{...one,active:{type:'math'}}),[0,800]);
});
