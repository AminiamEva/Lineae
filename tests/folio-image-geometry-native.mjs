import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {editPicture} from '../apps/web/folio/image-edit.mjs';
import {imagePath} from '../apps/web/folio/files.mjs';
import {resizeImage} from '../apps/web/folio/operations.mjs';
import {startRtex} from '../scripts/folio-rtex-host.mjs';
import {completePageDeltas} from '../apps/web/src/typesetting/rtex/page-deltas.mjs';

// Use the same raster four times. One clipped PDF Form must neither consume
// another occurrence nor turn a literal TeX rule into an image.
const source=String.raw`\documentclass{article}
\usepackage{graphicx,subcaption,wrapfig}
\begin{document}
Before.

\includegraphics[width=2.5cm,clip,trim=2526076sp 0sp 0sp 0sp]{plot.png}

\includegraphics[width=2.5cm]{plot.png}

\rule{34pt}{18pt}

\begin{figure}[htbp]
\centering
\begin{subfigure}{0.35\textwidth}
\centering\includegraphics[width=\linewidth]{plot.png}
\caption{Left}\label{a}
\end{subfigure}\hfill
\begin{subfigure}[b]{0.4\textwidth}
\centering\includegraphics[width=\linewidth]{plot.png}
\caption{Right}\label{b}
\end{subfigure}
\end{figure}

After.
\end{document}`;

const plot=await readFile('apps/web/assets/brand/lineae-logo.png');
const host=await startRtex({source,files:{'plot.png':plot}});
try{
  const result=await host.update(source);
  const rows=nativeRows(result);
  const images=rows.filter(row=>row.cells[0]?.atom?.type==='image');
  assert.equal(images.length,4);
  assert.equal(rows.filter(r=>r.clip).length,1);
  assert.ok(images[0].clip);
  assert.ok(Math.abs(images[0].width/images[0].height-.8)<.001);
  assert.ok(Math.abs(images[0].width-images[1].width)<.001);
  assert.ok(Math.abs(images[0].x-images[1].x)<.001);
  assert.ok(Math.abs(images[1].width-images[1].height)<.001);
  assert.ok(images[2].x+images[2].width<images[3].x);
  assert.ok(images[2].from<images[3].from);
  assert.equal(images[2].block,images[3].block);
  const {line,rule}=images[0].clip;
  line.items.push(rule);
  try{
    assert.equal(nativeRows(result).filter(r=>r.clip).length,0,'two rules are ambiguous');
  }finally{line.items.pop();}
  assert.equal(nativeRows(result).filter(r=>r.clip).length,1);
  const pdf=await host.exportPdf(result.revision);
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  const tiny='\\includegraphics[width=1cm]{plot.png}';
  const mixed=body=>source.slice(0,source.indexOf('\\includegraphics'))+body+'\n\nAfter.\n\\end{document}';
  const prose='An ordinary sentence following an image. '+'Word '.repeat(25);
  for(const body of ['Before '+tiny+' Next.', 'Before. '+tiny+' Near '+tiny+' End.', 'Before $x^2$ '+tiny+' Next.']){
    const text=mixed(body);
    const input=await host.update(text);
    const rows=nativeRows(input);
    const placed=rows.flatMap(r=>r.cells.filter(c=>c.atom?.type==='image'));
    assert.equal(placed.length,body.split(tiny).length-1,body);
    let start=text.indexOf(tiny);
    for(const cell of placed){
      assert.equal(cell.from,start);
      assert.equal(cell.to,start+tiny.length);
      assert.ok(Math.abs(cell.width-cell.height)<.001&&cell.width>35);
      start=text.indexOf(tiny,cell.to);
    }
    assert.ok(rows.some(r=>r.from===text.indexOf('After.')));
    const dl=input.events.findLast(e=>e.pages_changed?.length).pages_changed[0].dl;
    const image=Object.values(dl.images_info).find(i=>i.file==='plot.png');
    image.file='other.png';
    assert.ok(!nativeRows(input).some(r=>r.cells.some(c=>c.atom?.type==='image')),'never bind a raster from another file');
    image.file='plot.png';
    const line=dl.lines.find(l=>l.items.some(i=>i[0]==='i'));
    const glyph=line.items.find(i=>i[0]==='g');
    const saved=glyph[2];
    glyph[2]=90;
    assert.ok(!nativeRows(input).some(r=>r.cells.some(c=>c.atom?.type==='image')),'the entire surrounding prose must match');
    glyph[2]=saved;
  }
  const deltas=completePageDeltas();
  for(const side of ['l','r'])for(const gap of ['\n','\n\n']){
    const tex=mixed('\\begin{wrapfigure}{'+side+'}{2cm}\\centering'+tiny+'\\caption{Simple}\\end{wrapfigure}'+gap+prose);
    // The two source spellings can produce byte-identical pages. Replay
    // their deltas across revisions, as in the desktop editor.
    const {events,revision,spans}=await host.update(tex);
    let frame;
    for(const layout of events){
      if(layout.event!=='LayoutUpdate')continue;
      const pages=deltas.apply(layout,-1);
      if(pages)frame={source:tex,spans,sourceRevision:revision,layout,pages};
    }
    const rows=nativeRows(frame);
    const picture=rows.find(r=>r.block.type==='image');
    const paragraph=rows.find(r=>r.from===tex.indexOf('An ordinary'));
    assert.ok(picture&&paragraph,side+gap.length);
    assert.ok(side==='l'?picture.x+picture.width<=paragraph.x:picture.x>=paragraph.x+paragraph.width);
    const dl=frame.pages.get(1).dl;
    const line=dl.lines.find(l=>l.items.some(i=>i[0]==='i'));
    const image=line.items.find(i=>i[0]==='i');
    line.items.push(image);
    assert.ok(!nativeRows(frame).some(r=>r.block.type==='image'),'no ambiguous wrap attachment');
    line.items.pop();
  }
  const plain='\\includegraphics[width=2cm]{plot.png}';
  for(const graphic of [
    '\\begin{figure}[htbp]\\centering'+plain+'\\caption{Test}\\end{figure}',
    '\\begin{figure}[htbp]\\caption{Test}\\centering'+plain+'\\end{figure}',
    '\\begin{figure}[htbp]\\centering'+plain+'\\caption{}\\end{figure}',
    '\\begin{figure}[htbp]\\caption{}\\centering'+plain+'\\end{figure}',
    '\\reflectbox{'+plain+'}',plain.replace('width','angle=45,width'),
    '\\begin{wrapfigure}{r}{2.2cm}\\centering'+plain+'\\caption{Test}\\end{wrapfigure}',
  ]){
    const text=source.slice(0,source.indexOf('\\includegraphics'))+graphic+'\n\n'+
      'An ordinary sentence after the picture. '.repeat(4)+'\n\\end{document}';
    const rows=nativeRows(await host.update(text));
    assert.equal(rows.filter(r=>r.cells[0]?.atom?.type==='image').length,1,graphic);
    if(graphic.startsWith('\\begin{figure}'))assert.ok(rows.some(r=>r.part.type==='caption'),graphic);
    if(graphic.includes('\\caption{}')){
      const line=rows.find(r=>r.part.type==='caption');
      assert.equal(line.stops.length,1);
      assert.equal(line.stops[0].pos,text.indexOf('\\caption{}')+9);
      assert.equal(line.stops[0].x,line.x+line.width);
    }
  }
  const m=new Manuscript(source.slice(0,source.indexOf('\\includegraphics'))+
    '\\includegraphics[width=.3\\linewidth]{plot.png}\n\n'+
    'An ordinary sentence after the picture. '.repeat(10)+'\n\\end{document}');
  const image=()=>m.doc.blocks.find(b=>b.type==='image');
  const geometry=async()=>{
    const rows=nativeRows(await host.update(m.source));
    const row=rows.find(r=>r.block.type==='image');
    assert.ok(row&&rows.some(r=>r.from>row.to&&r.part.type==='paragraph'));
    return row.cells[0];
  };
  const apply=op=>m.apply(op.edits,op.next);
  m.selection={anchor:image().from,head:image().to};
  const first=await geometry();
  apply(editPicture(m,image(),'imageEdit',{wrap:true}));
  const wrapped=await geometry();
  assert.ok(Math.abs(wrapped.width-first.width)<.01);
  assert.ok(Math.abs(wrapped.measure-first.measure)<.01);
  apply(resizeImage(m,image(),.45));
  const resized=await geometry();
  assert.ok(Math.abs(resized.width-first.measure*.45)<.01);
  assert.ok(Math.abs(resized.measure-first.measure)<.01);
  m.selection={anchor:image().from,head:image().to};
  apply(editPicture(m,image(),'imageEdit',{width:'0.2\\linewidth'}));
  const smaller=await geometry();
  assert.ok(Math.abs(smaller.width-first.measure*.2)<.01);
  console.log('Lua image and caption geometry, repeated paths, crop isolation and grouping passed');
}finally{await host.close();}

// Lookup follows the master and its literal graphics path. A same-name
// raster from another directory must not become a target, even on its own.
const nested=source.replace('\\begin{document}','\\graphicspath{{images/}}\n\\begin{document}')
  .replace('Before.','Before \\includegraphics[width=1cm]{plot.png} in prose.');
const files={'book/images/plot.png':plot,'other/plot.png':plot};
const project={path:'book/main.tex',assets:new Map(Object.entries(files))};
const chapter=await startRtex({source:nested,mainFile:project.path,files});
try{
  const result=await chapter.update(nested);
  const input={...result,rasterPath:path=>imagePath(project,path,nested)};
  const pictures=()=>nativeRows(input).flatMap(r=>r.cells.filter(c=>c.atom?.type==='image'));
  assert.equal(pictures().length,5);
  const dl=result.events.findLast(e=>e.pages_changed?.length).pages_changed[0].dl;
  const info=Object.values(dl.images_info).find(i=>i.file==='book/images/plot.png');
  assert.ok(info);
  for(const file of ['other/plot.png','book/other/../images/plot.png']){
    info.file=file;
    assert.equal(pictures().length,0,file);
  }
  console.log('Lua nested project and namesake isolation passed');
}finally{await chapter.close();}
