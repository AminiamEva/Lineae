import {portablePathKey,validateProjectText} from '../project/paths.mjs';
import {safeProjectPath} from './project-path.mjs';
export {safeProjectPath};
export {projectDependencies} from '../project/resource-references.mjs';

const utf8 = new TextEncoder();

function crc32(bytes) {
  let crc=0xffffffff;
  for(const byte of bytes) {
    crc^=byte;
    for(let bit=0;bit<8;bit++) crc=(crc>>>1)^(crc&1?0xedb88320:0);
  }
  return (crc^0xffffffff)>>>0;
}

export async function buildProjectZip(entries) {
  const local=[], central=[];
  // Freeze membership before asynchronous Blob reads. A portable archive
  // cannot contain two files that extract to the same Windows path.
  entries=Array.from(entries,([path,value])=>[path,value]);
  const seen=new Set(),directories=new Set();
  let offset=0, directorySize=0;
  if(entries.length>65535)throw new RangeError('Too many ZIP entries');
  for(const [path,value] of entries) {
    if(!safeProjectPath(path))throw new TypeError('Invalid ZIP entry: '+path);
    const key=portablePathKey(path);
    if(seen.has(key)||directories.has(key))throw new TypeError('Conflicting ZIP entry: '+path);
    for(let i=key.indexOf('/');i>=0;i=key.indexOf('/',i+1)){
      const parent=key.slice(0,i);
      if(seen.has(parent))throw new TypeError('Conflicting ZIP folder: '+parent);
      directories.add(parent);
    }
    seen.add(key);
    if(typeof value==='string')validateProjectText(value);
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
