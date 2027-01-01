// Only plain display formulas split with Enter own editable line breaks.
// Authored arrays and alignment cells have structural boundaries instead.
// Editing state owns the distinction. MathLive recreates array atoms on
// setValue, reconfiguration and history replay.
export function splitRows(model) {
  const array=model.root.body?.[1];
  return model.root.body?.length===2 && array?.environmentName==='gathered' &&
    array.colCount===1 ? array : null;
}

export function eraseArrayBoundary(field,backward,splitDisplay){
  const model=field._mathfield.model,caret=model.at(field.position);
  const array=caret?.parent;
  if (array?.type==='array' && Array.isArray(caret.parentBranch) &&
      (backward ? caret.type==='first' : !caret.rightSibling)) {
    // A row/cell boundary is not the boundary of the enclosing array. In
    // particular, backspacing through an empty middle row must not select all
    // the other rows and delete them on the next press.
    const [row,column]=caret.parentBranch;
    const emptyRow=array.rows[row].every(cell=>!cell ||
      cell.every(atom=>atom.type==='first'||atom.type==='placeholder'));
    const multiline=/^(?:align(?:at|ed)?|flalign|gather(?:ed)?|multline|eqnarray|split|lines)\*?$/.test(array.environmentName??'');
    // A generated empty line has a real boundary in either direction.
    // Only the authored-array path removes an entire empty row.
    const generated=splitDisplay && splitRows(model)===array;
    if (generated &&
        (backward ? row>0 : row+1<array.rowCount)) {
      const upper=backward?row-1:row;
      const left=array.getCell(upper,0),right=array.getCell(upper+1,0);
      const inputType=backward?'deleteContentBackward':'deleteContentForward';
      if (!model.contentWillChange({inputType})) return true;
      model.deferNotifications({content:true,selection:true,type:inputType},()=>{
        const joined=[...left.slice(1),...right.slice(1)];
        array.removeRow(upper+1);
        if(array.rowCount===1){
          const parent=array.parent,previous=array.leftSibling;
          parent.removeChild(array);
          parent.addChildrenAfter(joined,previous);
          field.position=model.offsetOf(left.length>1?left.at(-1):previous);
        }else{
          array.setCell(upper,0,joined);
          field.position=model.offsetOf(array.getCell(upper,0)[left.length-1]);
        }
      });
      field._mathfield.snapshot();
    } else if (!generated && multiline && emptyRow && array.rowCount>1) {
      const before=array.rows[row-1]?.filter(Boolean).at(-1)?.at(-1);
      const after=array.rows[row+1]?.find(Boolean)?.[0];
      const destination=backward ? before??after : after??before;
      const inputType=backward?'deleteContentBackward':'deleteContentForward';
      if (!model.contentWillChange({inputType})) return true;
      model.deferNotifications({content:true,selection:true,type:inputType},()=>{
        array.removeRow(row);
        field.position=model.offsetOf(destination);
      });
      field._mathfield.snapshot();
    } else {
      // Nonempty rows and matrix cells keep their contents and shape. Move to
      // the adjacent cell (or outside the array) rather than expanding selection.
      const cells=array.rows.flat().filter(Boolean);
      const adjacent=cells[cells.indexOf(array.getCell(row,column))+(backward?-1:1)];
      const destination=adjacent ? (backward?adjacent.at(-1):adjacent[0]) :
        (backward?array.leftSibling:array);
      if (destination && destination!==model.root) field.position=model.offsetOf(destination);
    }
    return true;
  }
  return false;
}

export function leaveEnvironment(field) {
  // Font commands can be represented as adjacent styled atoms rather than
  // a parent group. Move past that style run before using group navigation.
  const styleAt = offset => /^(\\(?:math(?:bf|rm|it|cal|bb|sf|tt|frak|scr)|boldsymbol|operatorname)\*?)\{/.exec(
    field.getValue(offset - 1, offset),
  )?.[1];
  const style = field.position > 0 && styleAt(field.position);
  if (style) {
    let end = field.position;
    while (end < field.lastOffset && styleAt(end + 1) === style) end++;
    field.position = end;
    field.applyStyle({ variant: 'normal', variantStyle: '' });
    return true;
  }
  const before = JSON.stringify(field.selection.ranges);
  if (field.mode === 'text') {
    let end = field.position;
    while (end < field.lastOffset && /^\\text\{/.test(field.getValue(end, end + 1))) end++;
    field.position = end;
    field.executeCommand(['switchMode', 'math']);
    return true;
  } else {
    field.executeCommand('moveAfterParent');
  }
  if (JSON.stringify(field.selection.ranges) === before) field.executeCommand('moveToNextGroup');
  return JSON.stringify(field.selection.ranges) !== before;
}

export function clearEmptyScripts(field, keepActive = false, preserve) {
  const model=field._mathfield?.model;
  if (!model) return;
  const active=new Map();
  if (keepActive) {
    for (let atom=model.at(field.position);atom?.parent;atom=atom.parent) {
      active.set(atom.parent,atom.parentBranch);
    }
  }
  const empty=[];
  for(let i=0;i<=field.lastOffset;i++) {
    const atom=model.at(i);
    if(atom?.type!=='first' || !['subscript','superscript'].includes(atom.parentBranch) ||
      active.get(atom.parent)===atom.parentBranch || preserve?.has(atom)) continue;
    const children=atom.parent.branch(atom.parentBranch).slice(1);
    if (children.every(child=>child.type==='placeholder')) empty.push([atom.parent,atom.parentBranch]);
  }
  if(!empty.length)return;
  model.deferNotifications({content:true,selection:true,type:'deleteContentBackward'},()=>{
    const caret=model.at(field.position);
    const fallback=caret?.parent;
    const previous=caret?.leftSibling ?? fallback?.leftSibling;
    for (const [owner,branch] of empty) owner.removeBranch(branch);
    for (const owner of new Set(empty.map(([owner])=>owner))) {
      // MathLive regards an explicit empty branch and a missing one as
      // equally empty. Removing their common owner can erase authored TeX.
      if (preserve && ['subscript','superscript'].some(name=>preserve.has(owner.branch(name)?.[0]))) continue;
      if (owner.type==='subsup' && owner.hasEmptyBranch('subscript') &&
          owner.hasEmptyBranch('superscript') && owner.parent) owner.parent.removeChild(owner);
    }
    const offset=model.offsetOf(caret);
    model.position=offset>=0 ? offset : Math.max(0,model.offsetOf(fallback),model.offsetOf(previous));
  });
  field.dispatchEvent(new Event('input',{bubbles:true}));
}
