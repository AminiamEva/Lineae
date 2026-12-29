import assert from 'node:assert/strict';
import {test} from 'node:test';
import {folioControl} from '../apps/web/src/ui/folio-ribbon.mjs';
import {proseCommandEdit} from '../apps/web/folio/commands.mjs';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';

const control=(group,sourceAction,state)=>folioControl(group,{dataset:{sourceAction}},{},state);

test('page commands use the paper selection and a single reversible TeX edit',()=>{
  for(const key of ['newpage','appendix']){
    const state={kind:'paragraph',hasSelection:false};
    for(const blocked of [{hasSelection:true},{kind:'table'},{math:true}])
      assert.ok(control('insert',key,{...state,...blocked}).disabled);
    const command=control('insert',key,state);
    assert.equal(command.disabled,false);
    const source='Before\r\n\r\nAfter';
    const m=new Manuscript(source);
    m.selection=caret(6);
    const op=proseCommandEdit(m,command.key);
    m.apply(op.edits,op.next);
    assert.ok(m.source.includes('\\'+key+'\r\n'));
    assert.equal(m.source.slice(m.selection.head,m.selection.head+8),'\\strut{}');
    const edited=m.source;
    m.history();
    assert.equal(m.source,source);
    assert.deepEqual(m.selection,caret(6));
    m.history(true);
    assert.equal(m.source,edited);
  }
});
