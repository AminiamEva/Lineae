function lineIndent(text, position) {
  const start=text.lastIndexOf('\n',position-1)+1;
  return /^[ \t]*/.exec(text.slice(start))[0];
}

function openingBrace(text, position) {
  const stack=[];
  for(let index=0;index<position;index++){
    if(text[index]==='{')stack.push(index);
    if(text[index]==='}')stack.pop();
  }
  return stack.at(-1);
}

// Positions are relative to one code block. Pasted text bypasses this handler.
export function codeBraceEdit(text, from, to, key, width=4) {
  const indent=lineIndent(text,from),unit=' '.repeat(width);
  if(key==='{')return {from,to,insert:'{'+text.slice(from,to)+'}',anchor:from+1,head:to+1};
  if(from!==to)return null;
  if(key==='Enter'){
    if(from===text.length&&text.endsWith('\n\n')&&openingBrace(text,from)===undefined)return null;
    const before=text.slice(0,from),after=text.slice(to);
    const opens=before.trimEnd().endsWith('{');
    const inner=indent+(opens?unit:'');
    const closes=opens&&/^[ \t]*}/.test(after);
    const insert='\n'+inner+(closes?'\n'+indent:'');
    return {from,to:closes?to+/^[ \t]*/.exec(after)[0].length:to,insert,
      anchor:from+1+inner.length,head:from+1+inner.length};
  }
  if(key==='Backspace'&&text.slice(from-1,from+1)==='{}')
    return {from:from-1,to:from+1,insert:'',anchor:from-1,head:from-1};
  const open=openingBrace(text,from);
  if(key==='Backspace'&&open!==undefined&&/^\n[ \t]*$/.test(text.slice(open+1,from))&&
      /^\n[ \t]*}/.test(text.slice(from))){
    const end=from+/^\n[ \t]*}/.exec(text.slice(from))[0].length;
    return {from:open,to:end,insert:'',anchor:open,head:open};
  }
  if(key==='}'&&open!==undefined){
    const lineStart=text.lastIndexOf('\n',from-1)+1;
    const ownLine=/^[ \t]*$/.test(text.slice(lineStart,from));
    const closing=/^[ \t]*\n[ \t]*}/.exec(text.slice(from));
    if(ownLine&&closing)return {anchor:from+closing[0].length,head:from+closing[0].length};
    if(ownLine){
      const insert=lineIndent(text,open)+'}';
      return {from:lineStart,to:to+(text[to]==='}'?1:0),insert,
        anchor:lineStart+insert.length,head:lineStart+insert.length};
    }
    if(text[from]==='}')return {anchor:from+1,head:from+1};
  }
  return null;
}

export function installCodeBraceInput(input, width=4) {
  input.addEventListener('keydown',event=>{
    if(event.isComposing || event.keyCode===229 || event.ctrlKey || event.metaKey || event.altKey)return;
    const edit=codeBraceEdit(input.value,input.selectionStart,input.selectionEnd,event.key,width);
    if(!edit)return;
    event.preventDefault();
    if(edit.insert!==undefined){
      input.setSelectionRange(edit.from,edit.to);
      // Use the same browser history as ordinary textarea typing.
      document.execCommand(edit.insert ? 'insertText' : 'delete',false,edit.insert);
    }
    input.setSelectionRange(edit.anchor,edit.head);
  });
}
