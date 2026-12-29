import test from 'node:test';
import assert from 'node:assert/strict';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {layoutListingLineBoxes} from '../apps/web/src/typesetting/paragraph-layout.js';

const preamble=String.raw`\documentclass{article}
\usepackage{listings,fancyvrb}
`;
const environmentDefinitions=loadEnvironmentDefinitions(preamble);
function block(options,body='A',env='lstlisting'){
  const source=['\\begin{'+env+'}['+options+']',body,'\\end{'+env+'}'].join('\r\n');
  const [node]=importBlocks(source,{engine:'xelatex',environmentDefinitions});
  assert.equal(node.type,'codeBlock');
  assert.equal(serialize(node).trimEnd(),source);
  return {node,source,profile:node.attrs.listingProfile};
}
test('listing caption positions independently reserve top and bottom space',()=>{
  const box=pos=>layoutListingLineBoxes(block('caption={Title},captionpos='+pos).profile,{lineWidthPx:400});
  const none=box('{}'),top=box('t'),bottom=box('b');
  assert.equal(none.caption,null);
  for(const pos of ['tb','bt']){
    const both=box(pos);
    assert.equal(both.lines[0].topPx,top.lines[0].topPx);
    assert.ok(Math.abs(both.heightPx-top.heightPx-bottom.heightPx+none.heightPx)<.001);
  }
});

test('narrow listing linewidth does not wrap a caption that fits its container',()=>{
  const profile=block('caption={Title at full width},linewidth=60pt').profile;
  const box=layoutListingLineBoxes(profile,{lineWidthPx:400});
  assert.equal(box.caption.lines.length,1);
  assert.ok(box.lineWidthPx<100);
});

test('long caption edits preserve the optional short caption and label bytes',()=>{
  for(const caption of ['[Short]Long caption','[]Long caption','[Short]{Long caption}','[S {A}]  {Long caption}']){
    const {node,source}=block('caption = {'+caption+'},\r\n label=lst:first');
    const edited=serialize({...node,attrs:{...node.attrs,caption:'Revised'}}).trimEnd();
    assert.equal(edited,source.replace('Long caption','Revised'));
  }
});

test('fancyvrb blank lines suppress counter steps, not physical stepnumber slots',()=>{
  const labels=(body,extra='')=>block('numbers=left,firstnumber=32,numberblanklines=false'+extra,body,'Verbatim')
    .profile.displayLines.map(line=>line.visibleNumber);
  assert.deepEqual(labels('one\n\ntwo\n\nthree'),[32,null,33,null,34]);
  assert.deepEqual(labels('\none\n   \ntwo'),[null,32,null,33]);
  assert.deepEqual(labels('one\ntwo\n\nthree\nfour\nfive',',stepnumber=-2'),[null,33,null,34,null,36]);
  assert.deepEqual(labels('XX\nXXone\nXXtwo\n\nXXthree',',gobble=2'),[null,33,34,null,35]);
});
