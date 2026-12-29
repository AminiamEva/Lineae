import test from 'node:test';
import assert from 'node:assert/strict';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {readPageSetup,writePageSetup,pageMetrics} from '../apps/web/latex/geometry.mjs';
import {readGlobalColumns,writeGlobalColumns} from '../apps/web/latex/columns.mjs';

import {readMulticolumnConfiguration,writeColumnLength} from '../apps/web/latex/multicols.mjs';
import {displayPageNumber} from '../apps/web/latex/document-numbering.mjs';
import {layoutTransactionPreamble} from '../apps/web/src/editor/page-layout-history.js';

const tex=String.raw;
function source(options,before='',after='',cls=''){
  return [tex`\documentclass[${cls}]{article}`,before,tex`\usepackage[${options}]{geometry}`,after,tex`\begin{document}`].join('\r\n');
}
for(const engine of ['xelatex','lualatex']){
  function setup(input){
    const page=readPageSetup(input,engine);
    assert.equal(writePageSetup(input,page,engine),input);
    return page;
  }
  // Native TeX registers in points, including the physical one-inch origin.
  function check(input,expected){
    const {geometry}=typesetProfile(input,undefined,engine);
    assert.deepEqual(geometry.diagnostics,[]);
    for(const [key,value] of Object.entries(expected))
      assert.ok(Math.abs(geometry[key]/65536-value)<.01,key+' '+geometry[key]/65536+' vs '+value);
    setup(input);
  }

  test(engine+' boolean orientation updates the inspector',()=>{
    assert.equal(setup(source('portrait=false')).orientation,'landscape');
    assert.equal(setup(source('landscape=false','','','landscape')).orientation,'portrait');
  });
  test(engine+' empty divide slots preserve prior margin declarations',()=>{
    for(const slot of ['*',''])check(source('margin=2cm,hdivide={'+slot+',120mm,20mm}'),{left:56.906,textWidth:500.484});
  });
  test(engine+' geometry reads paper and text registers at the start of each setup',()=>{
    check(source(tex`a5paper,textwidth=.6\paperwidth`),{textWidth:368.58});
    check(source('textwidth=100mm','',tex`\geometry{textwidth=.5\textwidth}`),{textWidth:142.26});
    check(source('a5paper','',tex`\geometry{textwidth=.6\paperwidth}`),{textWidth:252.66});
  });
  test(engine+' geometry inherits live head and column lengths',()=>{
    check(source('includehead,margin=2cm',tex`\setlength{\headheight}{30pt}`),{headHeight:30,top:111.906});
    check(source('twocolumn,margin=2cm',tex`\setlength{\columnsep}{24pt}`),{columnSep:24});
    check(source('margin=2cm','',tex`\setlength{\headsep}{19pt}\geometry{includehead}`),{headSep:19});
  });
  test(engine+' page offsets and TeX margins move the physical origin',()=>{
    check(source('margin=2cm,twoside','',tex`\addtolength{\oddsidemargin}{10pt}\addtolength{\evensidemargin}{5pt}\addtolength{\voffset}{3pt}\addtolength{\topmargin}{7pt}`),
      {left:66.906,evenLeft:61.906,top:66.906});
    check(source('margin=2cm,hoffset=8pt','',tex`\setlength{\hoffset}{20pt}`),{left:76.906});
    check(source('margin=2cm,hoffset=2pt,voffset=5pt','',tex`\setlength{\oddsidemargin}{10pt}\setlength{\topmargin}{8pt}`),
      {left:84.27,top:122.27});
  });
  test(engine+' forwarded geometry options affect paper and preserve editable token offsets',()=>{
    const pass=tex`\PassOptionsToPackage{a5paper,landscape,twocolumn}{geometry}`;
    const input=source('margin=2cm',pass);
    check(input,{paperWidth:597.51,paperHeight:421.10});
    assert.equal(setup(input).paper,'a5');
    assert.equal(readGlobalColumns(input,engine),2);
    assert.equal(writeGlobalColumns(input,1,engine),input.replace('twocolumn','onecolumn'));
    assert.equal(setup(source('letterpaper',pass)).paper,'letter');
    assert.equal(setup(source('margin=2cm','',pass)).paper,'letter');
  });
  test(engine+' later length changes do not resize earlier geometry',()=>{
    const before=tex`\newlength{\mymarg}\setlength{\mymarg}{1cm}`;
    const change=tex`\setlength{\mymarg}{2cm}`;
    check(source(tex`margin=\mymarg`,before,change+tex`\geometry{top=1cm}`),{left:28.453});
    check(source(tex`margin=\mymarg`,before,change+tex`\geometry{left=\mymarg}`),{left:56.906,right:28.453});
  });
  test(engine+' margin edit after reset leaves discarded declarations intact',()=>{
    const input=source('left=27mm,reset,top=3cm'), page=setup(input);
    const edit=writePageSetup(input,{...page,margins:{...page.margins,left:'1cm'}},engine);
    assert.ok(edit.includes('left=27mm,reset'));
    assert.equal(setup(edit).margins.left,'1cm');
  });
  test(engine+' custom sheet dimensions survive import and can be switched to Letter',()=>{
    const input=source('papersize={160mm,240mm}'), page=setup(input);
    assert.equal(pageMetrics(page).width,'160mm');
    assert.equal(pageMetrics(page).height,'240mm');
    const edit=writePageSetup(input,{...page,paper:'letter'},engine);
    assert.equal(pageMetrics(setup(edit)).width,'8.5in');
  });
  test(engine+' divide margins are reflected in page controls',()=>{
    assert.deepEqual(setup(source('margin=2cm,hdivide={12mm,*,21mm},vdivide={*,*,22mm}')).margins,
      {left:'12mm',right:'21mm',top:'2cm',bottom:'22mm'});
  });
  test(engine+' explicit TeX units keep their physical length in the inspector',()=>{
    const page=setup(source('margin=18bp'));
    assert.equal(page.margin,'6.350mm');
  });
}

test('column-gap ribbon edits change the class line measure even without geometry',()=>{
  const initial=tex`\documentclass[twocolumn]{article}
\begin{document}`;
  for(const engine of ['xelatex','lualatex']){
    const {pageLayout}=typesetProfile(writeColumnLength(initial,'columnsep',24),undefined,engine);
    assert.equal(pageLayout.columnSep,24);
    assert.equal(pageLayout.columnWidth,222.5);
    const direct=typesetProfile(source('margin=2cm','',tex`\columnsep=26pt`,'twocolumn'),undefined,engine);
    assert.equal(direct.pageLayout.columnSep,26);
  }
});

test('multicols uses the same column gap as the layout panel and global columns',()=>{
  const input=source('columnsep=21pt','',tex`\addtolength{\columnsep}{3pt}`,'twocolumn');
  assert.equal(readMulticolumnConfiguration(input).columnsep,'24pt');
  assert.equal(readMulticolumnConfiguration(source('columnsep=25pt')).columnsep,'25pt');
  assert.equal(readMulticolumnConfiguration(writeColumnLength(input,'columnsep',14)).columnsep,'14pt');
});

test('each page uses the most recent titlepage reset, including intervening text',()=>{
  const numbers=Array.from({length:6},(_,index)=>displayPageNumber(index,{pageReset:'2,4'}).value);
  assert.deepEqual(numbers,[1,2,1,2,1,2]);
});

test('layout history preserves concurrent source and unrelated margin changes',()=>{
  const before=source('margin=2cm',tex`% \geometry{left=9mm}`);
  const after=before.replace(tex`\begin`,tex`\geometry{left=1cm}
\begin`);
  const current=before.replace('margin=2cm','margin=2cm,right=3cm').replace('article','report');
  for(const engine of ['xelatex','lualatex']){
    const edited=layoutTransactionPreamble(current,before,after,engine);
    assert.ok(edited.includes(tex`% \geometry{left=9mm}`));
    assert.ok(edited.includes('{report}'));
    assert.deepEqual(readPageSetup(edited,engine).margins,{top:'2cm',bottom:'2cm',left:'1cm',right:'3cm'});
    assert.equal(layoutTransactionPreamble(current,before,before,engine),current);
    assert.equal(layoutTransactionPreamble(after,after,before,engine),before);
  }
});
