import {packObservedMath,unpackObservedMath} from '../native-math/source.mjs';

// Structured cloning the original graph would copy an entire .tex string for
// every paragraph and formula, plus a second object for every glyph in the map.
export function packObservation({source,kind,nextTag,owners,paragraphs,formulas}){
  const sources=[],sourceIds=new Map(),characters=[],charIds=new Map(),buffers=[];
  function sourceId(value){
    if(!sourceIds.has(value)){sourceIds.set(value,sources.length);sources.push(value);}
    return sourceIds.get(value);
  }
  function glyphId(glyph){
    if(!glyph.char)return glyph.terminal?1:0;
    if(!charIds.has(glyph.char)){charIds.set(glyph.char,characters.length+2);characters.push(glyph.char);}
    return charIds.get(glyph.char);
  }
  function attributed({source,...rest}){
    return {...rest,sourceId:sourceId(source)};
  }
  const prose=paragraphs.map(({glyphs,...paragraph})=>{
    const ranges=new Uint32Array(glyphs.length*4);
    for(const [i,glyph] of glyphs.entries()){
      const start=i*4;
      ranges[start]=glyph.tag;ranges[start+1]=glyph.from16;ranges[start+2]=glyph.to16;ranges[start+3]=glyphId(glyph);
    }
    buffers.push(ranges.buffer);
    return {...attributed(paragraph),ranges};
  });
  const math=formulas.map(({math,...formula})=>({...attributed(formula),math:packObservedMath(math)}));
  const extras=[],drawings=new Map();
  for(const [tag,entry] of owners){
    if(entry.reference)extras.push([tag,{reference:attributed(entry.reference)}]);
    else if(entry.drawing){
      if(!drawings.has(entry.drawing))drawings.set(entry.drawing,attributed(entry.drawing));
      extras.push([tag,{corner:entry.corner,drawing:drawings.get(entry.drawing)}]);
    }
  }
  const data={sourceId:sourceId(source),sources,characters,kind,nextTag,prose,math,extras};
  return {data,buffers};
}

const nextTurn=()=>globalThis.scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0));
export async function unpackObservation(data,current=()=>true){
  const {sources,characters,kind,nextTag}=data;
  const owners=new Map(),paragraphs=[],formulas=[],drawings=new Map();
  function attributed({sourceId,...rest}){return {...rest,source:sources[sourceId]};}
  let start=performance.now();
  async function yieldInput(){await nextTurn();start=performance.now();return current();}
  for(const {ranges,...entry} of data.prose){
    const paragraph={...attributed(entry),glyphs:[]};
    paragraphs.push(paragraph);
    for(let i=0;i<ranges.length;i+=4){
      if(i%1024===0&&performance.now()-start>=6&&!await yieldInput())return null;
      const tag=ranges[i],value=ranges[i+3];
      const glyph={tag,from16:ranges[i+1],to16:ranges[i+2],char:value<2?'':characters[value-2]};
      if(value===1)glyph.terminal=true;
      paragraph.glyphs.push(glyph);
      owners.set(tag,{paragraph,glyph});
    }
  }
  for(const {math,...entry} of data.math){
    if(performance.now()-start>=6&&!await yieldInput())return null;
    const formula={...attributed(entry),math:unpackObservedMath(math)};
    formulas.push(formula);
    for(const atom of formula.math.atoms)owners.set(atom.tag,{formula,atom});
  }
  for(const [tag,entry] of data.extras){
    if(entry.reference)owners.set(tag,{reference:attributed(entry.reference)});
    else{
      if(!drawings.has(entry.drawing))drawings.set(entry.drawing,attributed(entry.drawing));
      owners.set(tag,{drawing:drawings.get(entry.drawing),corner:entry.corner});
    }
  }
  return current()?{source:sources[data.sourceId],kind,nextTag,paragraphs,formulas,owners}:null;
}
