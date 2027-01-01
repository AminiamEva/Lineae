import assert from 'node:assert/strict';
import test from 'node:test';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {parse} from '../apps/web/folio/parse.mjs';

const file=body=>['\\documentclass{article}','\\usepackage[normalem]{ulem}','\\begin{document}',body,'\\end{document}',''].join('\n');
const text=line=>line.cells.map(c=>c.text).join('');
function project({command='uwave',name='lasy6',cp=58,y=23000,gid=null,word='AB:C'}={}){
  const source=file('A\\'+command+'{B:}C'),doc=parse(source);
  const line={x:20000,y:20000,w:180000,h:7000,d:3000,
    items:Array.from(word,(ch,i)=>['g',1,ch.codePointAt(0),1,20000+i*5000,20000,5000])};
  line.items.splice(1,0,['g',2,cp,gid,24800,y,5000]);
  const dl={page_width:300000,page_height:400000,lines:[line],fonts:{2:{name}}};
  const spans=[{id:2,kind:'Body',range:{start:doc.from,end:doc.to}}];
  const layout={compile:{state:'Ok'},convergence:{state:'Converged'},pages_total:1,
    pages_changed:[{page:1,dl}],placements:[{par_id:2,fragments:[
      {page:1,first_line:1,last_line:1,xs:[line.x],baselines:[line.y],approximate:false}]}]};
  const original=structuredClone(dl);
  const rows=nativeRows({source,doc,layout,spans});
  assert.deepEqual(dl,original);
  return rows;
}
test('only lowered lasy6 wave leaders are excluded, literal punctuation still has its own glyph',()=>{
  assert.deepEqual(project().map(text),['AB:C']);
  for(const error of [{name:'lmroman10'},{cp:59},{y:20000},{gid:3},{command:'uuline'},{word:'AB:Z'}])
    assert.deepEqual(project(error),[],JSON.stringify(error));
});
test('real ulem keeps sibling words, punctuation and editable letters at native coordinates',
  {skip:!process.env.LINEAE_RTEX_PATH,timeout:60000},async()=>{
    const {startRtex}=await import('../scripts/folio-rtex-host.mjs');
    const commands=['underline','uuline','uwave','uline'];
    const source=file(commands.map(c=>'Left \\'+c+'{A Pig line} after.').join('\n\n'));
    const host=await startRtex({source});
    try{
      const rows=nativeRows(await host.update(source));
      assert.deepEqual(rows.map(text),commands.map(()=>'Left A Pig line after.'));
      for(const row of rows)for(const cell of row.cells){
        assert.equal(source.slice(cell.from,cell.to),cell.text);
        assert.ok(cell.width>=0);
      }
    }finally{await host.close();}
  });
