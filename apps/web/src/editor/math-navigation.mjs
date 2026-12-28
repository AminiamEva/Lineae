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
      if (owner.type==='subsup' && owner.hasEmptyBranch('subscript') &&
          owner.hasEmptyBranch('superscript') && owner.parent) owner.parent.removeChild(owner);
    }
    const offset=model.offsetOf(caret);
    model.position=offset>=0 ? offset : Math.max(0,model.offsetOf(fallback),model.offsetOf(previous));
  });
  field.dispatchEvent(new Event('input',{bubbles:true}));
}
