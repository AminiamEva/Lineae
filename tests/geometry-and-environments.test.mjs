import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {readGlobalColumns,writeGlobalColumns} from '../apps/web/latex/columns.mjs';
import {readPageSetup, writePageSetup} from '../apps/web/latex/geometry.mjs';
import {packageDeclarations,readOptionList} from '../apps/web/latex/packages.mjs';
import {typesetProfile,namedFontSizes} from '../apps/web/latex/typeset-layout.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';

test('optional and mandatory pagebreak arguments retain their TeX spelling and different boundaries',()=>{
  for(const engine of ['xelatex','lualatex']){
    for(const argument of ['', '[0]', ' [ 2 ]', '[3]', '[4]']){
      const command='\\pagebreak'+argument;
      const expected=['[0]',' [ 2 ]','[3]'].includes(argument)?'layoutCommand':'pageBreak';
      const source='First paragraph.\n\n'+command+'\n\nSecond paragraph.\n';
      const content=parseDocument(source,{fragment:true}).blocks.flatMap(block=>importBlocks(block,{engine}));
      assert.deepEqual(content.map(node=>node.type),['paragraph',expected,'paragraph'],engine);
      assert.equal(serialize({type:'doc',content}),source+'\n');
    }
    const inline='First \\pagebreak[2] paragraph.';
    const [protectedBlock]=importBlocks(inline,{engine});
    assert.equal(protectedBlock.type,'raw',engine);
    assert.equal(serialize(protectedBlock),inline);
  }
});

test('a clearpage node retains its authored command through serialization',()=>{
  for(const engine of ['xelatex','lualatex']){
    const [node]=importBlocks('\\clearpage',{engine});
    assert.equal(node.type,'pageBreak');
    assert.equal(serialize(node),'\\clearpage\n\n');
  }
});

test('Lua margin preset records the initial sheet and preserves existing geometry on later edits',()=>{
  const source='\\documentclass{article}\r\n\\begin{document}';
  const preset=(text,value)=>writePageSetup(text,{...readPageSetup(text,'lualatex'),
    margins:{left:value,right:value,top:value,bottom:value}},'lualatex');
  const narrow=preset(source,'1.27cm');
  assert.equal(narrow,source.replace('\\begin','\\usepackage[letterpaper,margin=1.27cm]{geometry}\r\n\\begin'));
  const imposed=narrow.replace('letterpaper','letterpaper,layout=a5paper,bindingoffset=5mm');
  assert.equal(preset(imposed,'2cm'),imposed.replace('1.27cm','2cm'));
});

const geometryReferences=JSON.parse(readFileSync(new URL('./fixtures/xe-geometry-options.json',import.meta.url),'utf8'));
for(const {id,options,driver,registers,lengths='',error} of geometryReferences.entries){
  test(id+' matches the XeLaTeX geometry registers and round-trips source',()=>{
    const optionText=options==='—'?'':'['+options+']';
    const source='\\documentclass{article}\r\n'+lengths.replace(/\n/g,'\r\n')+'\\usepackage'+optionText+'{geometry}\r\n\\begin{document}\r\n';
    const {geometry}=typesetProfile(source,undefined,'xelatex');
    if(error){assert.ok(geometry.diagnostics.length,error);return;}
    assert.deepEqual(geometry.diagnostics,[]);
    assert.equal(geometry.driver,driver);
    const actual=geometryReferences.registerNames.map(name=>geometry[name]);
    for(const [index,value] of actual.entries())assert.ok(Math.abs(value-registers[index])<=16,
      geometryReferences.registerNames[index]+': '+value+' vs '+registers[index]);
    const layout=readPageSetup(source,'xelatex');
    assert.equal(writePageSetup(source,layout,'xelatex'),source);
    assert.equal(packageDeclarations(source)[0].optionsRaw,options==='—'?null:options);
    if(id==='P843')assert.equal(geometry.showFrame,true);
    if(id==='P852')assert.equal(geometry.verbose,true);
  });
}

test('XeLaTeX geometry uses ordered literal declarations and preserves authored spelling',()=>{
  const source=[
    '\\documentclass{article}','% \\usepackage[a5paper]{geometry}',
    '\\usepackage % real load','  [a4paper,margin=1in, % comma, \\comment',
    '  left = 28mm,]{geometry}','\\geometry{top=20mm}','\\geometry{right = 30mm,}',
    '\\begin{document}','Body.','\\end{document}',
  ].join('\r\n');
  const [declaration]=packageDeclarations(source);
  const options=readOptionList(declaration.optionsRaw,declaration.optionsFrom);
  assert.deepEqual(options.map(option=>option.key),['a4paper','margin','left','']);
  assert.ok(options.every(option=>source.slice(option.from,option.to)===option.raw));
  const layout=readPageSetup(source,'xelatex');
  assert.equal(layout.paper,'a4');
  assert.deepEqual(layout.margins,{top:'20mm',right:'30mm',bottom:'1in',left:'28mm'});
  assert.equal(writePageSetup(source,layout,'xelatex'),source);
  const next=writePageSetup(source,{...layout,margins:{...layout.margins,right:'31mm'}},'xelatex');
  assert.equal(next,source.replace('right = 30mm','right = 31mm'));
  assert.equal(readPageSetup(next,'xelatex').margins.right,'31mm');
});

test('XeLaTeX geometry distinguishes the total body, text box and furniture',()=>{
  const source='\\documentclass[twoside,twocolumn]{article}\n'+
    '\\usepackage[a4paper,left=20mm,right=25mm,top=30mm,bottom=22mm,includeheadfoot,'+
    'headheight=14pt,headsep=18pt,footskip=27pt,columnsep=18pt]{geometry}';
  const {geometry,pageLayout}=typesetProfile(source,undefined,'xelatex');
  assert.deepEqual(geometry.diagnostics,[]);
  // TeX Live 2025 register dump in scaled points.
  const reference={paperWidth:39158276,paperHeight:55380990,textWidth:30767218,textHeight:41818032,
    left:3729359,right:4661699,top:7691191,headHeight:917504,headSep:1179648,footSkip:1769472,columnSep:1179648};
  for(const [name,sp] of Object.entries(reference))assert.ok(Math.abs(geometry[name]-sp)<=16,name);
  assert.equal(pageLayout.columnWidth,(geometry.textWidth-geometry.columnSep)/131072);
  assert.equal(pageLayout.textHeight,geometry.textHeight/65536);
});


test('literal page registers set after geometry affect the final body and furniture',()=>{
  const setup='\\documentclass{article}\r\n\\usepackage[margin=1in]{geometry}\r\n';
  const adjustments='\\setlength{\\headheight}{2.2cm}\r\n\\addtolength\\textheight{-1.62cm}\r\n';
  const original=typesetProfile(setup,undefined,'xelatex').geometry;
  const adjusted=typesetProfile(setup+adjustments,undefined,'xelatex').geometry;
  assert.deepEqual(adjusted.diagnostics,[]);
  // Independent TeX Live runs put the first line 50.407 bp lower and the
  // final textheight at 604.33669 pt, without moving the top of the head.
  const bp=sp=>sp/65536*72/72.27;
  assert.ok(Math.abs(bp(adjusted.top-original.top)-50.407)<.002);
  assert.ok(Math.abs(adjusted.textHeight/65536-604.33669)<.002);
  assert.equal(adjusted.top-adjusted.headHeight-adjusted.headSep,
    original.top-original.headHeight-original.headSep);
  assert.equal(adjusted.bottom,adjusted.paperHeight-adjusted.top-adjusted.textHeight);
  const runtime=typesetProfile(setup+adjustments+'\\geometry{margin=1in}\r\n',undefined,'xelatex').geometry;
  assert.equal(runtime.top,original.top);
  assert.equal(runtime.textHeight,original.textHeight);
  const authored=setup+adjustments+'\\begin{document}\r\n';
  assert.equal(writePageSetup(authored,readPageSetup(authored,'xelatex'),'xelatex'),authored);
});

test('literal column separation after geometry sets the active column stride',()=>{
  const setup='\\documentclass[twocolumn]{article}\r\n\\usepackage[margin=10mm,columnsep=18pt]{geometry}\r\n';
  const adjustments='\\setlength{\\columnsep}{12pt}\r\n\\addtolength\\columnsep{2pt}\r\n';
  for(const engine of ['xelatex','lualatex']){
    const {geometry,pageLayout}=typesetProfile(setup+adjustments,undefined,engine);
    assert.deepEqual(geometry.diagnostics,[]);
    assert.equal(geometry.columnSep,14*65536,engine);
    assert.equal(pageLayout.columnWidth,(geometry.textWidth-geometry.columnSep)/131072,engine);
    const reset=typesetProfile(setup+adjustments+'\\geometry{columnsep=18pt}\r\n',undefined,engine);
    assert.equal(reset.geometry.columnSep,18*65536,engine);
  }
});

test('XeLaTeX geometry derives asymmetric margins from an explicit text box',()=>{
  const source='\\documentclass[twoside,twocolumn]{article}\n'+
    '\\usepackage[a4paper,textwidth=125mm,textheight=185mm,includehead,headheight=14pt,'+
    'marginparwidth=40pt,marginparsep=10pt,footnotesep=0.4in]{geometry}';
  const {geometry}=typesetProfile(source,undefined,'xelatex');
  assert.deepEqual(geometry.diagnostics,[]);
  const reference={paperWidth:39158276,paperHeight:55380990,textWidth:23308497,textHeight:34496576,
    left:6339910,evenLeft:9509869,top:9887308,headHeight:917504,headSep:1638400,
    footSkip:1966080,marginparWidth:2621440,marginparSep:655360,columnSep:655360,footnoteSep:1894485};
  for(const [name,sp] of Object.entries(reference))assert.ok(Math.abs(geometry[name]-sp)<=16,name);
});

test('unresolved geometry providers and dimensions are reported without rewriting source',()=>{
  const inputs=[
    '\\ifdefined\\chooseLayout\\usepackage[margin=1in]{geometry}\\fi',
    '\\usepackage[hdivide={3cm,\\missinglength,}]{geometry}',
    '\\usepackage[badDriver]{geometry}',
  ];
  for(const input of inputs){
    const source='\\documentclass{article}\n'+input+'\n\\begin{document}\n';
    const {geometry}=typesetProfile(source,undefined,'xelatex');
    assert.ok(geometry.diagnostics.length,input);
    const layout=readPageSetup(source,'xelatex');
    assert.equal(writePageSetup(source,layout,'xelatex'),source);
  }
});

test('legacy page package registers follow the actual XeLaTeX load order',()=>{
  const full='\\usepackage{fullpage}',heads='\\usepackage[headings]{fullpage}',vmargin='\\usepackage{vmargin}';
  const a4='\\usepackage{a4}',geometry='\\usepackage[margin=22mm]{geometry}';
  const cases=[
    [full,[40258437,52099153,30785865,40660501,4736286,4736286,4736286,0,0,1966080]],
    [heads,[40258437,52099153,30785865,38235669,4736286,4736286,7161118,786432,1638400,1966080]],
    [vmargin,[39200231,55436930,28012153,44021826,6526379,4661699,6566938,786432,2051147,2051147]],
    [a4,[40258437,52099153,23681433,42336256,7341258,8288501,7161118,786432,1638400,1966080]],
    [full+'\n'+geometry,[40258437,52099153,32053847,43894563,4102295,4102295,4102295,0,0,1966080]],
    [heads+'\n'+geometry,[40258437,52099153,32053847,43894563,4102295,4102295,4102295,786432,1638400,1966080]],
    [vmargin+'\n'+geometry,[39200231,55436930,30995641,47232340,-633991,-633991,-633991,786432,2051147,2051147]],
    [a4+'\n'+geometry,[40258437,52099153,32053847,43894563,4102295,4102295,4102295,786432,1638400,1966080]],
  ];
  const keys=['paperWidth','paperHeight','textWidth','textHeight','left','evenLeft','top','headHeight','headSep','footSkip'];
  for(const [preamble,reference] of [...cases,...cases.slice(0,4).map(([p,r])=>[geometry+'\n'+p,r])]){
    const result=typesetProfile('\\documentclass[twoside]{article}\n'+preamble,undefined,'xelatex');
    for(const [index,key] of keys.entries())assert.ok(Math.abs(result.geometry[key]-reference[index])<=16,preamble+' '+key);
    assert.equal(result.pageStyle,preamble.includes(heads)?'headings':'plain');
  }
});

test('fullpage 1.1 load options and inspector match Xe and Lua native page boxes',()=>{
  // Scaled-point registers from both engines, article on letter paper. The
  // styles with running heads share a rectangle but have different marks.
  const reference={
    in:{width:30785865,left:4736286,plain:[40660501,4736286],empty:[42626581,4736286],heads:[38235669,7161118]},
    cm:{width:34664399,left:2797019,plain:[44539035,2797019],empty:[46505115,2797019],heads:[42114203,5221851]},
  };
  for(const engine of ['xelatex','lualatex']){
    for(const unit of ['','in','cm'])for(const style of ['','plain','empty','headings','myheadings']){
      const flags=[unit,style].filter(Boolean).join(',');
      const input='\\documentclass{article}\n\\usepackage'+(flags?'['+flags+']':'')+'{fullpage}';
      const profile=typesetProfile(input,undefined,engine);
      const {geometry:g}=profile;
      const ref=reference[unit||'in'],[height,top]=ref[style||'plain']??ref.heads;
      assert.equal(profile.pageStyle,style||'plain');
      assert.deepEqual(g.diagnostics,[]);
      for(const [key,value] of Object.entries({left:ref.left,evenLeft:ref.left,textWidth:ref.width,textHeight:height,top,
        footSkip:style==='empty'?0:1966080,headHeight:style.endsWith('headings')?786432:0,headSep:style.endsWith('headings')?1638400:0}))
        assert.ok(Math.abs(g[key]-value)<=16,engine+' '+key+' '+flags);
      const margins=readPageSetup(input,engine).margins;
      assert.equal(margins.left,unit==='cm'?'15.000mm':'25.400mm');
      assert.equal(margins.right,margins.left);
      if(style==='empty')assert.equal(margins.bottom,margins.left);
    }
    const load='\\usepackage{fullpage}',pass='\\PassOptionsToPackage{cm,empty}{fullpage}';
    const profile=input=>typesetProfile('\\documentclass{article}\n'+input,undefined,engine);
    const heading='\\usepackage[cm,headings]{fullpage}';
    const header='\\setlength{\\headsep}{18pt}';
    const before=profile(header+'\n'+heading).geometry;
    const after=profile(heading+'\n'+header).geometry;
    assert.equal(before.headSep,18*65536);
    assert.equal(before.textHeight-after.textHeight,7*65536);
    assert.equal(profile(header+'\n'+load).geometry.headSep,0);
    assert.equal(profile(pass+'\n'+load).pageStyle,'empty');
    assert.equal(profile(load+'\n'+pass+'\n'+load).pageStyle,'plain');
    assert.equal(profile(pass+'\n\\usepackage[in,headings]{fullpage}').geometry.left,4736286);
    assert.equal(profile(load+'\n\\setlength{\\textwidth}{230pt}').geometry.textWidth,15073280);
    assert.equal(typesetProfile('\\documentclass[cm,empty]{article}\n'+load,undefined,engine).geometry.left,2797019);
    const book=typesetProfile('\\documentclass[12pt,a4paper]{book}\n\\usepackage[cm,myheadings]{fullpage}',undefined,engine);
    assert.equal(book.geometry.headSep,1302449);
    assert.ok(Math.abs(book.geometry.textHeight-45731991)<=16);
  }
});

test('changepage imports editable body only when the package provides the environment',()=>{
  const environment='\\begin{adjustwidth*}{2cm}{-4mm}\r\n中文 mixed Latin $x$.\r\n\\end{adjustwidth*}';
  const environmentDefinitions=loadEnvironmentDefinitions('\\usepackage{changepage}');
  const [node]=importBlocks(environment,{engine:'xelatex',environmentDefinitions});
  assert.equal(node.type,'blockquote');
  assert.deepEqual(node.attrs.environmentParameters,['2cm','-4mm']);
  assert.equal(serialize(node).trim(),environment);
  assert.equal(importBlocks(environment)[0].type,'raw');
  node.content[0].content[0].text='Edited 中文 ';
  assert.equal(serialize(node).trim(),environment.replace('中文 mixed Latin ','Edited 中文 '));
});

test('titlesec keeps spacing, shape, label and explicit title code separate',()=>{
  const source=String.raw`\documentclass{article}
\usepackage[sf,bf,compact,topmarks,calcwidth,pagestyles,explicit,nobottomtitles]{titlesec}
\titleformat{\section}[hang]{\sffamily\bfseries\Large}{\thesection}{8pt}{#1}
\titlespacing*{\section}{10pt}{20pt}{8pt}
\titleformat{\subsection}[runin]{\bfseries}{\thesubsection}{8pt}{#1}`;
  const {titleStyles,headingParameters}=typesetProfile(source,undefined,'xelatex');
  assert.deepEqual(titleStyles.diagnostics,[]);
  assert.equal(titleStyles.bottomTitleSpace,.2);
  for(const key of ['topmarks','calcwidth','pagestyles','explicit'])assert.equal(titleStyles[key],true);
  assert.deepEqual([headingParameters.section.shape,headingParameters.section.family,headingParameters.section.series,
    headingParameters.section.labelSep,headingParameters.section.left,headingParameters.section.before,headingParameters.section.after,
    headingParameters.section.afterIndent,headingParameters.section.beforeCode],
  ['hang','sffamily','bold','8pt','10pt','20pt','8pt',false,'#1']);
  assert.equal(headingParameters.subsection.shape,'runin');
  assert.equal(headingParameters.subsection.family,'rmfamily');
  assert.equal(headingParameters.subsubsection.before,'1ex');
  assert.deepEqual(typesetProfile(source,undefined,'lualatex').titleStyles,titleStyles);
});

test('titlesec medium keeps the class part size and titlelabel preserves counters',()=>{
  const source=String.raw`\documentclass{book}
\usepackage[medium]{titlesec}
\titleformat*{\section}{\bfseries}
\titlespacing*{\section}{0pt}{*2}{*1.5}
\titlelabel{}`;
  const normal=typesetProfile(String.raw`\documentclass{book}`,undefined,'xelatex').headingParameters;
  const styles=typesetProfile(source,undefined,'xelatex').headingParameters;
  assert.equal(styles.part.size,normal.part.size);
  assert.equal(styles.chapter.size,normal.chapter.labelSize);
  assert.equal(parseFloat(styles.chapter.labelSep),.8*styles.chapter.labelBaseline);
  assert.equal(styles.section.label,'');
  assert.deepEqual([styles.section.before,styles.section.after],['2ex','1.5ex']);
  assert.equal(styles.chapter.label,undefined);
});

test('titleps and titlesec pagestyles report XeLaTeX package order conflicts',()=>{
  const profile=(...packages)=>typesetProfile(['\\documentclass{article}',...packages].join('\n'),undefined,'xelatex').titleStyles;
  const titleps='\\usepackage{titleps}', fancy='\\usepackage{fancyhdr}', titlesec='\\usepackage[pagestyles]{titlesec}';
  assert.deepEqual(profile(titleps,fancy).diagnostics,[]);
  assert.deepEqual(profile(titlesec,fancy).diagnostics,[]);
  assert.match(profile(fancy,titleps).diagnostics[0],/headrule/);
  assert.match(profile(fancy,titlesec).diagnostics[0],/pagestyles/);
  assert.match(profile(titleps,titlesec).diagnostics[0],/pagestyles/);
});

const textOf = node => node?.text ?? node?.content?.map(textOf).join('') ?? '';

test('\\geometry{...} sets the paper and all four margins', () => {
  const source = String.raw`\documentclass{article}
\usepackage{geometry}
\geometry{a4paper, left=1.2cm, right=1.2cm, top=1.2cm, bottom=1.8cm}
\begin{document}
Body.
\end{document}
`;
  assert.deepEqual(readPageSetup(source), {
    paper: 'a4',
    orientation: 'portrait',
    margin: 'custom',
    margins: { top: '1.2cm', right: '1.2cm', bottom: '1.8cm', left: '1.2cm' },
  });
});

test('runtime \\geometry overrides package options and writePageSetup keeps it', () => {
  const source = String.raw`\documentclass{article}
\usepackage[a4paper,left=2cm,top=2cm]{geometry}
\geometry{a4paper, left=1.2cm, right=1.2cm, top=1.2cm, bottom=1.8cm}
\begin{document}
Body.
\end{document}
`;
  const setup = readPageSetup(source);
  assert.equal(setup.paper, 'a4');
  assert.deepEqual(setup.margins, { top: '1.2cm', right: '1.2cm', bottom: '1.8cm', left: '1.2cm' });

  const updated = writePageSetup(source, {
    paper: 'letter',
    orientation: 'portrait',
    margins: { top: '2cm', right: '2cm', bottom: '2cm', left: '2cm' },
  });
  assert.ok(updated.includes('\\geometry{letterpaper, left=2cm, right=2cm, top=2cm, bottom=2cm}'), updated);
  assert.ok(updated.includes('\\usepackage[a4paper,left=2cm,top=2cm]{geometry}'), 'package line is untouched');
  assert.deepEqual(readPageSetup(updated).margins, { top: '2cm', right: '2cm', bottom: '2cm', left: '2cm' });
});

test('editing one margin preserves the other geometry options byte for byte', () => {
  const source = String.raw`\documentclass[a4paper,landscape]{article}
\usepackage[a4paper, includehead, left = 18mm, papersize={210mm,297mm}, heightrounded, bottom=23mm]{geometry}
\begin{document}
`;
  const setup = readPageSetup(source);
  const updated = writePageSetup(source, {...setup, margins: {...setup.margins, left:'20mm'}});
  assert.equal(updated, source.replace('18mm','20mm'));
  assert.equal(writePageSetup(source, setup), source);
  const portrait = writePageSetup(updated, {...readPageSetup(updated), orientation:'portrait'});
  assert.equal(readPageSetup(portrait).orientation,'portrait');
  assert.match(portrait,/papersize=\{210mm,297mm\}/);
});

test('adding a geometry package uses the line ending at the document opener', () => {
  const source = '\\documentclass{article}\r\n\\begin{document}\r\n';
  assert.equal(writePageSetup(source,{paper:'a4',margin:'2cm'}),
    '\\documentclass{article}\r\n\\usepackage[a4paper,margin=2cm]{geometry}\r\n\\begin{document}\r\n');
});

test('text directly before an environment is split without a blank line', () => {
  const source = String.raw`\documentclass{article}
\begin{document}
Text before
\begin{itemize}
\item One
\item Two
\end{itemize}
After
\end{document}
`;
  const nodes = parseDocument(source).blocks.flatMap(importBlocks);
  assert.deepEqual(nodes.map(node => node.type), ['paragraph', 'bulletList', 'paragraph']);
  assert.equal(textOf(nodes[0]), 'Text before');
  assert.equal(textOf(nodes[2]), 'After');
  assert.deepEqual(nodes[1].content.map(item => textOf(item)), ['One', 'Two']);
});

test('enumerate and quote also split from preceding text', () => {
  const source = String.raw`\documentclass{article}
\begin{document}
Intro
\begin{enumerate}
\item First
\item Second
\end{enumerate}
Quote intro
\begin{quote}
Quoted text.
\end{quote}
Tail
\end{document}
`;
  const nodes = parseDocument(source).blocks.flatMap(importBlocks);
  assert.deepEqual(nodes.map(node => node.type), ['paragraph', 'orderedList', 'paragraph', 'blockquote', 'paragraph']);
  assert.deepEqual(nodes[1].content.map(item => textOf(item)), ['First', 'Second']);
  assert.equal(textOf(nodes[3]), 'Quoted text.');
});

test('geometry solves the logical layout before placement on the physical sheet',()=>{
  // Native XeLaTeX and LuaLaTeX register readings in TeX points.
  const cases=[
    ['a3paper,landscape,layout=a4paper,margin=2cm',{paperWidth:1195.016,textWidth:483.697,textHeight:731.236}],
    ['layoutoffset=13mm,margin=2cm',{leftMargin:93.894,topMargin:93.894}],
    ['asymmetric,bindingoffset=12mm,margin=20mm',{leftMargin:91.049,evenLeft:56.906,textWidth:466.341}],
    ['includemp,reversemarginpar,twoside',{leftMargin:149.716,evenLeft:110.574,textWidth:354.005}],
    ['lines=34,textheight=440pt',{topMargin:155.588,textHeight:406}],
    ['top=8ex',{topMargin:34.48}],
    ['textwidth=325pt,marginpar=32pt,includemp',{leftMargin:123.147,textWidth:325}],
    ['twocolumn,columnsep=3em,textwidth=38em',{columnWidth:175,textWidth:380}],
    ['a4paper,margin=2cm,resetpaper',{paperWidth:614.295,textWidth:483.697}],
    ['width=0.8\\paperwidth',{textWidth:491.438}],
  ];
  for(const engine of ['xelatex','lualatex']){
    for(const [options,expected] of cases){
      const source='\\documentclass{article}\n\\usepackage['+options+']{geometry}\n';
      const {pageLayout,geometry}=typesetProfile(source,undefined,engine);
      assert.deepEqual(geometry.diagnostics,[],options);
      for(const [key,pt] of Object.entries(expected)){
        const actual=key==='evenLeft'?geometry.evenLeft/65536:pageLayout[key];
        assert.ok(Math.abs(actual-pt)<.01,options+' '+key+' '+actual);
      }
    }
    const source='\\documentclass[twocolumn]{article}\r\n\\usepackage[b5j,onecolumn=true,margin=1in]{geometry}\r\n';
    assert.equal(readGlobalColumns(source,engine),1);
    assert.equal(writeGlobalColumns(source,2,engine),source.replace('onecolumn','twocolumn'));
    assert.deepEqual(readPageSetup(source,engine).customSize,{width:'182mm',height:'257mm'});
    assert.ok(typesetProfile(source.replace('1in','\\unknown'),undefined,engine).geometry.diagnostics.length);
  }
});

test('class layout and named font steps use the loaded class size',()=>{
  for(const name of ['ctexart','ctexrep','ctexbook']){
    const {pageLayout}=typesetProfile('\\documentclass[zihao=-4]{'+name+'}');
    assert.equal(pageLayout.textWidth,390);
    assert.equal(pageLayout.textHeight,548.5);
    const eleven=typesetProfile('\\documentclass[11pt]{'+name+'}');
    assert.ok(Math.abs(parseFloat(eleven.fontSize)*72.27/72-10.95)<.001);
    assert.ok(Math.abs(parseFloat(eleven.paragraphIndent)*72.27/72-21.9)<.001);
  }
  for(const [size,small,large,baseline] of [[8,7,10.95,12],[9,8,10.95,13],[14,12,20.74,25],[17,14.4,24.88,30],[20,17.28,29.86,35]]){
    const steps=namedFontSizes('\\documentclass['+size+'pt]{extarticle}');
    assert.deepEqual([steps.small,steps.Large,steps.baselines.Large],[small,large,baseline]);
  }
  assert.equal(typesetProfile('\\documentclass{amsart}').pageLayout.footSkip,12);
  assert.equal(typesetProfile('\\documentclass{amsbook}').pageLayout.footSkip,18);
});
