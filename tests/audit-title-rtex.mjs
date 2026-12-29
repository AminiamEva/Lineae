// Controlled local source, real bundled rtex. Keep the final title edit only.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {startRtex} from '../scripts/folio-rtex-host.mjs';

const body=Array.from({length:40},(_,i)=>'P'+i+' '+ 'Convergence requires the most recent revision. '.repeat(12)).join('\n\n');
const source=title=>['\\documentclass{article}','\\title{'+title+'}','\\author{Test}','\\date{}',
  '\\begin{document}','\\maketitle',body,'\\end{document}',''].join('\n');
const host=await startRtex({source:source('Initial')});
try{
  const first=await host.update(source('Initial'));
  const seen=[];
  let last=first;
  const titles=['Rev','Revision','Revision A','Only Latest'];
  for(const title of titles){
    const ack=await host.edit(source(title),{onEvent:event=>{
      if(event.event==='LayoutUpdate')seen.push(event.versions.source_revision);
    }});
    assert.ok(last.revision<ack.revision);
    assert.ok(ack.source===source(title));
    last=ack;
  }
  const settled=await host.update(last.source);
  const final=settled.events.findLast(e=>e.event==='LayoutUpdate');
  assert.equal(final.versions.source_revision,last.revision);
  assert.equal(final.convergence.state,'Converged');
  await assert.rejects(host.exportPdf(first.revision),{code:'revision_mismatch'});
  const pdf=await host.exportPdf(last.revision);
  assert.equal(pdf.toString('ascii',0,5),'%PDF-');
  if(process.env.AUDIT_SHOTS)await writeFile(process.env.AUDIT_SHOTS+'/title.pdf',pdf);
  console.log('Title edits',titles.length,'streamed revisions',seen,'final',last.revision,'PDF bytes',pdf.length);
}finally{await host.close();}
