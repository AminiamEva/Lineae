import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from '../apps/web/folio/parse.mjs';

const file=body=>['\\documentclass{article}','% \\begin{document}', '\\usepackage{graphicx}',
  '\\begin{document}',body,'\\end{document}','% unchanged',''].join('\r\n');
const view=part=>part.runs.map(r=>r.text??'('+r.type+')').join('');
const body=(s,owner)=>s.slice(owner.bodyFrom,owner.bodyTo);
const edit=(s,owner,text)=>s.slice(0,owner.bodyFrom)+text+s.slice(owner.bodyTo);

test('duplicate text, formatting, UTF-16 and comments retain distinct owners',()=>{
  const s=file('\\section*{😀标题}\r\n\r\nA \\textbf{B \\textit{A}}% keep\r\n  A \\\\ A\r\n\r\n中文字\r\n  符。');
  const doc=parse(s);
  assert.equal(body(s,{bodyFrom:doc.from,bodyTo:doc.to}).trim().startsWith('\\section*'),true);
  assert.equal(s.slice(doc.to),'\\end{document}\r\n% unchanged\r\n');
  const [title,words,han]=doc.blocks;
  assert.equal(title.type,'heading');
  assert.equal(title.level,1);
  assert.equal(view(title),'😀标题');
  assert.equal(title.bodyTo-title.bodyFrom,4);
  assert.equal(view(words),'A B AA \n A');
  assert.equal(view(han),'中文字符。');
  const selected=words.runs.find(t=>t.marks?.includes('italic'));
  assert.deepEqual(selected.marks,['bold','italic']);
  assert.equal(s.slice(selected.from,selected.to),'A');
  const changed=s.slice(0,selected.from)+'改'+s.slice(selected.to);
  assert.equal(changed,s.replace('\\textit{A}','\\textit{改}'));
  assert.equal(view(parse(changed).blocks[1]),'A B 改A \n A');
});

test('literal symbols, protected spaces and paragraph placeholders keep complete TeX ranges',()=>{
  const s=file('\\strut{}\r\n\r\n\\space{}a   b \\%\\&\\$\\_\\#\\{\\}\\textbackslash{}\\textasciicircum{}\\textasciitilde{}\\space{}');
  const [empty,text]=parse(s).blocks;
  assert.equal(empty.bodyFrom,empty.bodyTo);
  assert.equal(s.slice(empty.bodyFrom,empty.emptyTo),'\\strut{}');
  assert.equal(view(text),' a b %&$_#{}\\^~ ');
  for(const run of text.runs){
    if(s.slice(run.from,run.to)===run.text)continue;
    assert.deepEqual(run.offsets,[run.from,run.to]);
  }
  const emptyDoc=parse(file(''));
  assert.equal(emptyDoc.blocks.length,1);
  assert.equal(emptyDoc.blocks[0].bodyFrom,emptyDoc.to);
  assert.equal(parse('').blocks[0].bodyTo,0);
});

test('list item boundaries exclude following items and internal syntax',()=>{
  const s=file('\\begin{enumerate}\r\n\\item one \\custom{\\item fake}\r\n\\item $x$ one\r\n\\item \r\n\\end{enumerate}');
  const [list]=parse(s).blocks;
  assert.ok(list.ordered);
  assert.equal(list.items.length,3);
  assert.deepEqual(list.items.map(view),['one (raw)','(math) one','']);
  assert.equal(body(s,list.items[1]),'$x$ one');
  assert.equal(edit(s,list.items[2],'Two'),s.replace('\\item \r\n','\\item Two\r\n'));
  const removed=s.slice(0,list.items[0].from)+s.slice(list.items[0].to);
  assert.equal(view(parse(removed).blocks[0].items[0]),'(math) one');
  assert.ok(!parse(s.replaceAll('enumerate','itemize')).blocks[0].ordered);
});

test('cell edits cannot cross escaped separators, nested marks, comments, math or rules',()=>{
  const s=file('\\begin{table}[ht]\r\n\\centering\r\n\\begin{tabular}{|l|c|r|}\r\n\\hline\r\n'+
    'A\\&B & \\textbf{B} & $\\begin{matrix}x&y\\\\a&b\\end{matrix}$ \\\\ \\hline\r\n'+
    '% & \\\\ ignored\r\nD &  & F \\\\ \\hline\r\n\\end{tabular}\r\n\\caption{Table A}\r\n\\end{table}');
  const [t]=parse(s).blocks;
  assert.equal(t.type,'table');
  assert.equal(t.columns,'|l|c|r|');
  assert.deepEqual(t.align,['l','c','r']);
  assert.deepEqual(t.rows.map(row=>row.map(view)),[['A&B','B','(math)'],['D','','F']]);
  assert.equal(body(s,t.caption),'Table A');
  assert.equal(view(t.caption),'Table A');
  const update=edit(s,t.rows[1][1],'X');
  assert.equal(update,s.replace('D &  & F','D &X  & F'));
  const {from,to}=t.rowRanges[0];
  assert.ok(s.slice(from,to).endsWith('\\\\'));
  const shortened=s.slice(0,from)+s.slice(to);
  assert.deepEqual(parse(shortened).blocks[0].rows[0].map(view),['D','','F']);
  assert.ok(shortened.includes('% & \\\\ ignored'));
  let expanded=s;
  for(const row of t.rowRanges.toReversed())expanded=expanded.slice(0,row.bodyTo)+' & C'+expanded.slice(row.bodyTo);
  expanded=expanded.slice(0,t.columnTo)+'l|'+expanded.slice(t.columnTo);
  assert.deepEqual(parse(expanded).blocks[0].rows.map(row=>row.map(view)),
    [['A&B','B','(math)','C'],['D','','F','C']]);
});

test('formula ranges exclude their matching delimiters and preserve identical neighbors',()=>{
  const s=file('Left $x$ and \\(x\\) and \\ensuremath{x}.\r\n\\[x\\]\r\n$$x$$\r\n\\begin{equation*}x\\end{equation*}');
  const [p,...display]=parse(s).blocks;
  const inline=p.runs.filter(t=>t.type==='math');
  assert.equal(inline.length,3);
  assert.equal(display.length,3);
  for(const node of [...inline,...display]){
    assert.equal(body(s,node),'x');
    assert.equal(node.display,display.includes(node));
    const revised=edit(s,node,'x+1');
    assert.equal(revised.replace('x+1','x'),s);
  }
  assert.equal(edit(s,inline[1],'q'),s.replace('\\(x\\)','\\(q\\)'));
});

test('image path, option and complete command have separate ranges',()=>{
  const s=file('\\begin{figure}[h]\\centering\\includegraphics[width=.5\\linewidth,angle=0]{图/one.png}'+
    '\\caption{Cap}\\label{one}\\end{figure}\r\n\r\nMore \\includegraphics{two.png} here.');
  const [figure,p]=parse(s).blocks;
  assert.equal(figure.type,'image');
  assert.equal(figure.width,'.5\\linewidth');
  assert.equal(figure.path,'图/one.png');
  assert.equal(s.slice(figure.optionsFrom,figure.optionsTo),'width=.5\\linewidth,angle=0');
  assert.equal(edit(s,figure,'new.png'),s.replace('图/one.png','new.png'));
  assert.equal(body(s,figure.caption),'Cap');
  assert.equal(view(figure.caption),'Cap');
  assert.equal(edit(s,figure.caption,'New'),s.replace('{Cap}','{New}'));
  const image=p.runs.find(r=>r.type==='image');
  assert.equal(image.optionsFrom,null);
  const sized=s.slice(0,image.optionAt)+'[width=2cm]'+s.slice(image.optionAt);
  assert.ok(sized.includes('\\includegraphics[width=2cm]{two.png}'));
});


test('styles own only their visible arguments, including a URL with a literal percent',()=>{
  const s=file('\\textcolor{red}{\\textbf{Blue}} \\href{https://example.org/x%20y#frag}{\\textsf{Label}} '+
    '\\sout{No} \\textsc{Case} \\texttt{mono} \\textcolor{brand}{Unknown} \\textcolor[rgb]{0,1,1}{RGB}');
  const [p]=parse(s).blocks;
  assert.equal(view(p),'Blue Label No Case mono (raw) (raw)');
  const labels=p.runs.filter(r=>r.type==='text'&&r.text!==' ');
  assert.deepEqual(labels.map(r=>r.marks),[['color:red','bold'],['underline','sans'],['strike'],['smallcaps'],['mono']]);
  assert.deepEqual(labels[1].scopes.map(t=>s.slice(t.from,t.bodyFrom)),
    ['\\href{https://example.org/x%20y#frag}{','\\textsf{']);
  for(const {from,to,text} of labels){
    assert.equal(s.slice(from,to),text);
    const updated=s.slice(0,from)+'changed'+s.slice(to);
    assert.equal(updated,s.replace('{'+text+'}','{changed}'));
    assert.ok(view(parse(updated).blocks[0]).includes('changed'));
  }
});


test('separator comments do not merge paragraphs or move when the next one is edited',()=>{
  const s=file('% first\r\nA% joined\r\n  B% separator\r\n  \r\n% next\r\nC% trailing');
  const [first,next]=parse(s).blocks;
  assert.equal(view(first),'AB');
  assert.equal(view(next),'C');
  assert.equal(edit(s,next,'D'),s.replace('C% trailing','D% trailing'));
});

test('a partially typed equation or list cannot own the document terminator',()=>{
  for(const tail of ['$unfinished','\\begin{itemize}\\item text','\\textbf{unfinished']){
    const s=file('Before.\r\n\r\n'+tail);
    const {blocks,to}=parse(s);
    assert.equal(s.slice(to),'\\end{document}\r\n% unchanged\r\n');
    assert.equal(view(blocks[0]),'Before.');
    assert.ok(blocks.every(b=>b.to<=to));
  }
});

test('literal and opaque material cannot lend ownership to inner markup',()=>{
  const s=file('Before \\verb|\\item $x$| after.\r\n\\begin{verbatim}\r\n\\end{document}\r\n\\end{verbatim}\r\n\r\n'+
    '\\begin{tabular}{ll}irregular\\\\\\end{tabular}\r\n\\begin{unknown}A\\section{fake}\\end{unknown}\r\nTail.');
  const blocks=parse(s).blocks;
  assert.deepEqual(blocks.map(b=>b.type),['paragraph','raw','raw','raw','paragraph']);
  assert.equal(view(blocks.at(-1)),'Tail.');
});
