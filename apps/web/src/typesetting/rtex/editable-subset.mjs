// PDF.js assigns private character codes to its in-memory OpenType subsets.
// Give the editable Unicode characters the same glyph indices. Never install,
// persist or modify an original font. Unknown encodings stay unsupported.
const pad=n=>(n+3)&~3;
const words=values=>{
  const data=new DataView(new ArrayBuffer(2*values.length));
  values.forEach((value,i)=>data.setUint16(2*i,value));
  return new Uint8Array(data.buffer);
};
function checksum(bytes){
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  let sum=0;
  for(let i=0;i<bytes.length;i+=4)sum=(sum+data.getUint32(i))>>>0;
  return sum;
}
function glyphIndex(data,at){
  const count=data.getUint16(at+2);
  for(let i=0;i<count;i++){
    const sub=at+data.getUint32(at+8+i*8);
    if(data.getUint16(sub)!==4)continue;
    const n=data.getUint16(sub+6)/2,end=sub+14,start=end+2*n+2;
    return code=>{
      for(let j=0;j<n;j++){
        if(data.getUint16(end+2*j)<code)continue;
        const first=data.getUint16(start+2*j);
        if(code<first)return 0;
        const delta=data.getInt16(start+2*n+2*j),p=start+4*n+2*j,offset=data.getUint16(p);
        if(!offset)return (code+delta)&65535;
        const id=data.getUint16(p+offset+2*(code-first));
        return id?(id+delta)&65535:0;
      }
      return 0;
    };
  }
}

function cmap(entries){
  const pairs=[...entries].filter(([code,id])=>id&&code<65535).sort(([a],[b])=>a-b);
  if(!pairs.length||pairs.length>8188)return null;
  pairs.push([65535,0]);
  const n=pairs.length,log=Math.floor(Math.log2(n)),size=2<<log;
  const codes=pairs.map(([code])=>code);
  return words([0,1,3,1,0,12, 4,16+8*n,0,2*n,size,log,2*n-size,
    ...codes,0,...codes,...pairs.map(([code,id])=>id-code),...pairs.map(()=>0)]);
}

// Reconstitute only ligatures actually shipped by the compiler. A split
// caret inside "fi" still addresses two characters in the same text node.
function substitutions(entries,ligatures){
  const groups=new Map();
  for(const [text,id] of ligatures){
    const ids=Array.from(text,c=>entries.get(c.codePointAt(0)));
    if(!id||ids.length<2||ids.length>4||ids.some(i=>!i))continue;
    const [first,...tail]=ids;
    if(!groups.has(first))groups.set(first,[]);
    groups.get(first).push([id,ids.length,...tail]);
  }
  if(!groups.size)return null;
  const keys=[...groups.keys()].sort((a,b)=>a-b);
  const sets=offsetList(keys.map(key=>offsetList(groups.get(key).sort((a,b)=>b.length-a.length),0)),4);
  return feature([0x6c69,0x6761],4,[],sets,keys);
}

function offsetList(items,base){
  const offsets=[];
  let offset=base+2*(items.length+1);
  for(const item of items){offsets.push(offset);offset+=item.length*2;}
  return [items.length,...offsets,...items.flat()];
}

function feature(tag,type,header,sets,keys){
  const coverage=4+2*(header.length+sets.length);
  if(coverage+4+keys.length*2>65535)return null;
  return words([1,0,10,30,44,
    1,0x4446,0x4c54,8, 4,0, 0,65535,1,0,
    1,...tag,8, 0,1,0,
    1,4, type,0,1,8, 1,coverage,...header,...sets,1,keys.length,...keys]);
}

// A PDF may adjust the same pair differently on different lines. Encode
// the common adjustment in the transient font. The run builder still
// checks each actual origin before retaining a pair in one text node.
function positioning(index,font,units){
  const groups=new Map();
  for(const [pair,values] of font.pairs){
    const [a,b]=Array.from(pair,c=>index(c.codePointAt(0)));
    if(!a||!b)continue;
    const delta=Math.round(values.sort((a,b)=>a-b)[values.length>>1]*units/100);
    if(!delta)continue;
    if(!groups.has(a))groups.set(a,new Map());
    groups.get(a).set(b,delta);
    font.kern.set(pair,delta*100/units);
  }
  if(!groups.size)return null;
  const keys=[...groups.keys()].sort((a,b)=>a-b);
  const sets=offsetList(keys.map(key=>{
    const pairs=groups.get(key);
    return [pairs.size,...[...pairs].sort(([a],[b])=>a-b).flat()];
  }),8);
  return feature([0x6b65,0x726e],2,[4,0],sets,keys);
}

export function editableSubset(bytes,font){
  const {chars}=font;
  if(!bytes?.length||bytes.length>32*1024*1024)return null;
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  const tables=new Map();
  for(let i=0;i<data.getUint16(4);i++){
    const dir=12+i*16,tag=data.getUint32(dir),start=data.getUint32(dir+8),size=data.getUint32(dir+12);
    if(start+size>bytes.length)return null;
    tables.set(tag,bytes.subarray(start,start+size));
  }
  const original=tables.get(0x636d6170);
  if(!original||!tables.has(0x68656164))return null;
  const index=glyphIndex(data,original.byteOffset-bytes.byteOffset);
  if(!index)return null;
  const entries=new Map(),ligatures=new Map();
  for(const [code,glyph] of chars){
    const id=index(code.codePointAt(0)),s=glyph.unicode;
    if(!id||!s)continue;
    entries.set(code.codePointAt(0),id);
    if(s.length===1)entries.set(s.charCodeAt(0),id);
    const text=s.normalize('NFKC');
    if(/^f[fil]{1,2}$/.test(text))ligatures.set(text,id);
  }
  const unicode=cmap(entries);
  if(!unicode)return null;
  tables.set(0x636d6170,unicode);
  const liga=substitutions(entries,ligatures);
  if(liga)tables.set(0x47535542,liga);
  const headTable=tables.get(0x68656164);
  const units=data.getUint16(headTable.byteOffset-bytes.byteOffset+18);
  const kern=positioning(index,font,units);
  if(kern)tables.set(0x47504f53,kern);
  else font.kern.clear();
  const n=tables.size,log=Math.floor(Math.log2(n)),range=16<<log;
  let offset=12+16*n,dir=12,head;
  const result=new Uint8Array(offset+[...tables.values()].reduce((sum,t)=>sum+pad(t.length),0));
  const view=new DataView(result.buffer);
  view.setUint32(0,data.getUint32(0));
  result.set(words([n,range,log,16*n-range]),4);
  for(const [tag,table] of [...tables].sort(([a],[b])=>a-b)){
    result.set(table,offset);
    if(tag===0x68656164){head=offset+8;view.setUint32(head,0);}
    const next=offset+pad(table.length);
    view.setUint32(dir,tag);
    view.setUint32(dir+4,checksum(result.subarray(offset,next)));
    view.setUint32(dir+8,offset);
    view.setUint32(dir+12,table.length);
    offset=next;dir+=16;
  }
  view.setUint32(head,(0xb1b0afba-checksum(result))>>>0);
  return result;
}
