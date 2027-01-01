// This exercises the CLI built with Lineae's patch, including the background
// preamble split. An unpatched 0.0.9 binary cannot run the two fixtures.
import assert from 'node:assert/strict';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {startRtex} from '../scripts/folio-rtex-host.mjs';

for(const [kind,prefix,gap] of [
  ['inactive','\\iffalse\\iftrue\\begin{document}Dead\\end{document}\\fi\\fi',''],
  ['comment','',' % boundary\r\n  '],
  ['combined','\\iffalse\\begin{document}Dead\\end{document}\\fi','\r\n  '],
]){
  const source=['\\documentclass{article}','% 注释 \\begin{document}',prefix,
    '\\begin'+gap+'{document}','Hello world.','\\end'+gap+'{document}',''].join('\r\n');
  const host=await startRtex({source});
  try{
    for(const word of ['Hello','Jello','Hello']){
      const next=source.replace('Hello',word);
      const frame=await host.update(next);
      assert.equal(frame.source,next);
      const rows=nativeRows(frame);
      assert.equal(rows.length,1,kind);
      const [row]=rows;
      assert.equal(row.cells[0].from,next.indexOf(word));
      assert.equal(row.cells.map(c=>c.text).join(''),word+' world.');
      assert.equal(row.cells.at(-1).to,next.indexOf('world.')+6);
    }
    const pdf=await host.exportPdf((await host.update(source)).revision);
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    console.log(kind,'native open, edit, restore and PDF',pdf.length);
  }finally{await host.close();}
}