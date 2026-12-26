// Only for newly entered prose. Imported whitespace belongs to the source
// codec; marking it here would rewrite the author's TeX on the next edit.
export function proseInput(schema,text,marks=[]){
  if(!schema.marks.typedSpace || marks.some(mark=>mark.type.name==='code') || !text.includes(' '))
    return [schema.text(text,marks)];
  const explicit=schema.marks.typedSpace.create().addToSet(marks);
  const result=[];
  let start=0;
  for(const match of text.matchAll(/ +/g)){
    const index=match.index,spaces=match[0];
    const end=index+spaces.length;
    // Keep normal word separators in one text run for long pastes.
    if(spaces.length===1 && index && end<text.length &&
       (/[A-Za-z0-9]/.test(text[index-1]) || /[A-Za-z0-9]/.test(text[end])))continue;
    if(index>start)result.push(schema.text(text.slice(start,index),marks));
    result.push(schema.text(spaces,explicit));
    start=end;
  }
  if(start<text.length)result.push(schema.text(text.slice(start),marks));
  return result;
}
