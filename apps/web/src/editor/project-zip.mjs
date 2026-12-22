import {maskOpaqueSource,sourceStructure} from '../../latex/source-structure.mjs';
import {group,trivia} from '../../latex/tblr.mjs';

const utf8 = new TextEncoder();

function crc32(bytes) {
  let crc=0xffffffff;
  for(const byte of bytes) {
    crc^=byte;
    for(let bit=0;bit<8;bit++) crc=(crc>>>1)^(crc&1?0xedb88320:0);
  }
  return (crc^0xffffffff)>>>0;
}

export function safeProjectPath(path) {
  return typeof path==='string' && !/[\\:\u0000-\u001f]/.test(path)
    && path.split('/').every(part=>part && part!=='.' && part!=='..');
}

const resourceCommands=new Set(['includegraphics','addbibresource','bibliography','input','include',
  'includepdf','includesvg','includeinkscape','externaldocument',
  'inputminted','lstinputlisting','pgfplotstableread','addplot','addplot3']);
export function* projectResourceReferences(authored) {
  const source=maskOpaqueSource(authored);
  for(const token of sourceStructure(source,{groupMath:false})){
    if(token.kind!=='command')continue;
    const command=token.value.slice(1);
    if(!resourceCommands.has(command))continue;
    let at=trivia(source,token.end+(source[token.end]==='*'?1:0));
    const plot=command==='addplot'||command==='addplot3';
    if(plot&&source[at]==='+')at=trivia(source,at+1);
    let options='';
    if(source[at]==='['){
      const argument=group(source,at,'[',']');
      if(!argument)continue;
      options=argument.value;
      at=trivia(source,argument.end);
    }
    if(plot){
      const table=/^table(?![A-Za-z])/.exec(source.slice(at));
      if(!table)continue;
      at=trivia(source,at+table[0].length);
      if(source[at]==='['){
        const options=group(source,at,'[',']');
        if(!options)continue;
        at=trivia(source,options.end);
      }
    }
    const first=group(source,at);
    const value=command==='inputminted'&&first?group(source,trivia(source,first.end)):first;
    if(!value||/[{}\\%\r\n]/.test(value.value))continue;
    if((plot||command==='pgfplotstableread')&&!/\.[A-Za-z0-9]+$/.test(value.value.trim()))continue;
    const names=command==='bibliography'?value.value.split(','):[value.value];
    for(const raw of names){
      let path=raw.trim();
      if(!path)continue;
      if(command==='bibliography'&&!path.endsWith('.bib'))path+='.bib';
      if(command==='externaldocument')path+='.aux';
      if(!/\.[^/]+$/.test(path)){
        if(command==='input'||command==='include')path+='.tex';
        if(command==='includepdf')path+='.pdf';
        if(command==='includesvg')path+='.svg';
      }
      yield {command,path,options};
    }
  }
}

export function projectDependencies(authored) {
  return Array.from(projectResourceReferences(authored),reference=>reference.path);
}

export async function buildProjectZip(entries) {
  const local=[], central=[];
  const seen=new Set();
  let offset=0, directorySize=0;
  if(entries.length>65535)throw new RangeError('Too many ZIP entries');
  for(const [path,value] of entries) {
    if(!safeProjectPath(path)||seen.has(path))throw new TypeError('Invalid ZIP entry: '+path);
    seen.add(path);
    const name=utf8.encode(path);
    const bytes=typeof value==='string'?utf8.encode(value):new Uint8Array(await value.arrayBuffer());
    if(name.length>65535 || offset+bytes.length+name.length+76>0xffffffff)throw new RangeError('ZIP entry too large');
    const crc=crc32(bytes);
    const header=new DataView(new ArrayBuffer(30));
    header.setUint32(0,0x04034b50,true);header.setUint16(4,20,true);header.setUint16(6,0x800,true);
    header.setUint16(12,33,true);header.setUint32(14,crc,true);header.setUint32(18,bytes.length,true);
    header.setUint32(22,bytes.length,true);header.setUint16(26,name.length,true);
    const record=new DataView(new ArrayBuffer(46));
    record.setUint32(0,0x02014b50,true);record.setUint16(4,20,true);record.setUint16(6,20,true);
    record.setUint16(8,0x800,true);record.setUint16(14,33,true);record.setUint32(16,crc,true);
    record.setUint32(20,bytes.length,true);record.setUint32(24,bytes.length,true);record.setUint16(28,name.length,true);
    record.setUint32(42,offset,true);
    local.push(header.buffer,name,bytes);central.push(record.buffer,name);
    offset+=30+name.length+bytes.length;directorySize+=46+name.length;
  }
  if(offset+directorySize+22>0xffffffff)throw new RangeError('ZIP archive too large');
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);
  end.setUint32(12,directorySize,true);end.setUint32(16,offset,true);
  return new Blob([...local,...central,end.buffer],{type:'application/zip'});
}
