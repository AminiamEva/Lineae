import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateColor, hyperrefAppearance, hyperrefMetadata, plainMetadata, urlBreakPoints,
  hyperrefConfiguration,
} from '../apps/web/latex/packages.mjs';

test('step 9 evaluates named colors, xcolor mixing and bad values',()=>{
  assert.deepEqual(evaluateColor('blue'),{value:'#0000ff',diagnostic:null});
  assert.deepEqual(evaluateColor('Black'),{value:'#000000',diagnostic:null});
  assert.deepEqual(evaluateColor('blue!70!black'),{value:'#0000b3',diagnostic:null});
  assert.deepEqual(evaluateColor('blue!45!black'),{value:'#000073',diagnostic:null});
  assert.deepEqual(evaluateColor('green!45!black'),{value:'#007300',diagnostic:null});
  assert.deepEqual(evaluateColor('#AABBCC'),{value:'#aabbcc',diagnostic:null});
  assert.equal(evaluateColor('linkBlue').diagnostic,'unknown-color:linkblue');
  assert.equal(evaluateColor('-teal').diagnostic,'negative-color');
  assert.equal(evaluateColor('').diagnostic,'empty-color');
});

test('step 9 appearance honors later options, allcolors and hidelinks priority',()=>{
  const later=hyperrefAppearance(['colorlinks=true','linkcolor=blue','linkcolor=red']);
  assert.equal(later.colorlinks,true);
  assert.equal(later.colors.link,'#ff0000');
  const all=hyperrefAppearance(['colorlinks=true,allcolors=blue']);
  assert.deepEqual(all.colors,{link:'#0000ff',cite:'#0000ff',url:'#0000ff',file:'#0000ff',anchor:'#0000ff'});
  const hidden=hyperrefAppearance(['hidelinks,colorlinks=true,linkcolor=blue']);
  assert.equal(hidden.hidelinks,true);
  assert.equal(hidden.colorlinks,false);
  assert.equal(hidden.border,'0 0 0');
  const trailing=hyperrefAppearance(['colorlinks,']);
  assert.equal(trailing.colorlinks,true);
  assert.equal(hyperrefAppearance(['colorlinks=false, pdfborder={0 0 0}']).border,'0 0 0');
});

test('step 10 TOC/bookmark/backref/page-label flags track the exact options',()=>{
  const config=hyperrefAppearance(['bookmarks=true','bookmarksdepth=subsection','bookmarksnumbered=true',
    'bookmarksopen=true','bookmarksopenlevel=1','linktocpage','pagebackref=true','plainpages=false',
    'pdfpagelabels','hypertexnames=false','hyperindex=false']);
  assert.equal(config.bookmarks,true);
  assert.equal(config.bookmarksdepth,'subsection');
  assert.equal(config.bookmarksnumbered,true);
  assert.equal(config.bookmarksopen,true);
  assert.equal(config.bookmarksopenlevel,'1');
  assert.equal(config.linktocpage,true);
  assert.equal(config.pagebackref,true);
  assert.equal(config.plainpages,false);
  assert.equal(config.pdfpagelabels,true);
  assert.equal(config.hypertexnames,false);
  assert.equal(config.hyperindex,false);
  const p304=hyperrefAppearance(['raiselinks=true, bookmarks=true, bookmarksopenlevel=1, bookmarksopen=true, bookmarksnumbered=true, breaklinks, hyperindex=true, plainpages=false, pdfpagelabels=true, pdfborder={0 0 0.5}']);
  assert.equal(p304.border,'0 0 0.5');
  assert.equal(p304.pdfpagelabels,true);
  assert.equal(p304.hyperindex,true);
});

test('step 11 metadata, unicode, initial view and driver stay source-faithful',()=>{
  const metadata=hyperrefMetadata(['unicode=true','pdfencoding=unicode','pdfusetitle',
    'pdfstartview=FitH','pdfview=FitH','pdfstartpage=1','raiselinks=true',
    'pdfauthor={A. Author}','pdftitle={A Title}','pdfsubject={Sub}','pdfkeywords={one, two}','pdfcreator={LaTeX}']);
  assert.equal(metadata.unicode,true);
  assert.equal(metadata.encoding,'unicode');
  assert.equal(metadata.useTitle,true);
  assert.equal(metadata.startView,'FitH');
  assert.equal(metadata.view,'FitH');
  assert.equal(metadata.startPage,'1');
  assert.equal(metadata.raiseLinks,true);
  assert.equal(metadata.author,'{A. Author}');
  assert.equal(metadata.title,'{A Title}');
  assert.equal(metadata.keywords,'{one, two}');
  assert.equal(plainMetadata(metadata.author),'A. Author');
  assert.equal(plainMetadata(metadata.title),'A Title');
  const none=hyperrefMetadata([]);
  assert.deepEqual([none.unicode,none.author,none.startView],[false,null,null]);
});

test('step 12 URL break points widen with hyphens and xurl without touching the ends',()=>{
  const url='https://example.test/a-b_c?q=x#frag';
  const base=urlBreakPoints(url);
  assert.ok(base.includes(url.indexOf('/')));
  assert.ok(base.includes(url.indexOf('?')));
  assert.ok(!base.includes(url.indexOf('-')));
  assert.ok(!base.includes(0));
  assert.ok(!base.includes(url.length-1));
  assert.ok(urlBreakPoints(url,{hyphens:true}).includes(url.indexOf('-')));
  const xurl=urlBreakPoints(url,{xurl:true});
  assert.ok(xurl.length>=url.length-2);
});

test('hyperref driver conflict is reported through the package entry point',()=>{
  assert.equal(hyperrefConfiguration('\\usepackage[dvips]{hyperref}').conflict,true);
  const tex4ht=hyperrefConfiguration('\\usepackage[tex4ht]{hyperref}');
  assert.equal(tex4ht.driver,'tex4ht');
  assert.equal(tex4ht.conflict,false);
  assert.equal(hyperrefConfiguration('\\usepackage[xetex]{hyperref}').driver,'xetex');
});
