import {cellMetrics,markerPattern} from './xe-table-metrics.mjs';
import {SP_PER_BP} from '../src/typesetting/rtex/page-pixels.mjs';

const utf8=new TextDecoder('utf-8',{fatal:true});
const utf16=new TextDecoder('utf-16be',{fatal:true,ignoreBOM:true});
const origin=72*SP_PER_BP;
const marker=new RegExp('^pdf:content /'+markerPattern+' BMC EMC$');
const paper=/^pdf:pagesize width (\d+(?:\.\d+)?)pt height (\d+(?:\.\d+)?)pt$/;

// A single, self-contained XDV7 page. The host checks the preamble and
// supplies definitions inherited from earlier shipouts. The DVI registers
// are signed TeX scaled points relative to a one-inch paper origin.
export function xeXdv(bytes,{width,height}){
  const data=ArrayBuffer.isView(bytes)?new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength):new Uint8Array(bytes);
  let at=0;
  function check(ok){
    if(!ok)throw Error('Unsupported or incomplete XeTeX page at byte '+at);
  }
  function take(n){
    check(at+n<=data.length);
    const start=at;at+=n;
    return data.subarray(start,at);
  }
  function read(n,signed=false){
    check(at+n<=data.length);
    let v=signed&&data[at]>=128?-1:0;
    while(n--)v=v*256+data[at++];
    return v;
  }
  check(Number.isFinite(width+height)&&width>0&&height>0);
  check(data.length<=2*1024*1024&&read(1)===139);
  take(44); // ten page counters and the previous BOP offset
  const fonts=new Map(),stack=[],ink=[],marks=[],limits=[];
  let s={h:0,v:0,w:0,x:0,y:0,z:0},font;
  function define(){
    const id=read(4),sizeSp=read(4,true),flags=read(2);
    // No vertical layout, synthetic transformations or colour changes.
    check(flags===0&&sizeSp>0&&!fonts.has(id)&&fonts.size<64);
    const filename=utf8.decode(take(read(1))).split(/[\\/]/).at(-1);
    const subfont=read(4);
    check(/^[^:\x00-\x1f]+\.(?:otf|ttf|ttc|otc)$/i.test(filename));
    fonts.set(id,{filename,subfont,sizeSp,font:filename+'#'+subfont,em:sizeSp/SP_PER_BP});
  }
  function glyphs(){
    check(font);
    const text=utf16.decode(take(2*read(2)));
    const advance=read(4,true),count=read(2);
    check(text&&count&&advance>0&&at+10*count<=data.length);
    // XDV 254 stores all (dx,dy) pairs before the glyph ids. A run carries
    // one advance. Its exact caret boundaries are the next glyph origins.
    const positions=at;
    at+=8*count;
    const coords=new DataView(data.buffer,data.byteOffset+positions,8*count);
    const chars=[...text];
    for(let i=0;i<count;i++){
      const dx=coords.getInt32(i*8),dy=coords.getInt32(i*8+4);
      const next=i+1===count?advance:coords.getInt32(i*8+8);
      const gid=read(2),xSp=origin+s.h+dx,ySp=origin+s.v+dy;
      check(gid&&next>dx);
      // A many-to-one ligature is one editable unit. For a longer run
      // containing ligatures, only the real font can resolve the clusters.
      const value=count===1?text:chars.length===count?chars[i]:null;
      const g={...font,gid,xSp:Math.round(xSp),ySp:Math.round(ySp),x:xSp/SP_PER_BP,
        y:ySp/SP_PER_BP,width:(next-dx)/SP_PER_BP,text:value,invalid:false};
      if(value===null)g.cluster={text,index:i,count};
      ink.push(g);
    }
    s.h+=advance;
  }
  function special(value){
    // A driver default has no dimensions of its own. width and height
    // always come from the calibrated PDF for this preamble.
    if(value==='pdf:pagesize default')return;
    const size=paper.exec(value);
    if(size){
      // xdvipdfmx can round MediaBox to two decimal places, even though
      // the glyph transforms retain their finer precision.
      check(Math.abs(width-size[1]*65536/SP_PER_BP)<=.005&&Math.abs(height-size[2]*65536/SP_PER_BP)<=.005);
      return;
    }
    if(value==='pdf:content /LnxStart BMC EMC'||value==='pdf:content /LnxStop BMC EMC'){
      const name=value.split(' ')[1].slice(1);
      check(limits.length<2&&name===(limits.length?'LnxStop':'LnxStart'));
      limits.push({name,at:ink.length,mark:marks.length});
      return;
    }
    const m=marker.exec(value);
    check(m);
    const [up,down,em,measure]=m.slice(3,7).map(v=>v/SP_PER_BP);
    check(Number.isFinite(up+down+em+measure)&&up+down>0&&em>0&&measure>0);
    marks.push({key:m[1]+m[2],at:ink.length,rule:0,x:(origin+s.h)/SP_PER_BP,
      y:(origin+s.v)/SP_PER_BP,up,down,em,width:measure,...(m[7]?{grid:cellMetrics(m)}:{})});
  }
  for(;;){
    const op=read(1);
    if(op===140){
      check(at===data.length&&!stack.length&&limits.length!==1);
      return {width,height,ink,marks,rules:[],limits};
    }
    if(op===138)continue;
    if(op===141){check(stack.length<65535);stack.push({...s});}
    else if(op===142){check(stack.length);s=stack.pop();}
    else if(op>=143&&op<=170){
      // right1..4, w0..4, x0..4 and their vertical counterparts.
      const horizontal=op<157,offset=op-(horizontal?143:157),axis=horizontal?'h':'v';
      if(offset<4)s[axis]+=read(offset+1,true);
      else{
        const reg=(horizontal?'wx':'yz')[offset<9?0:1],n=(offset-4)%5;
        if(n)s[reg]=read(n,true);
        s[axis]+=s[reg];
      }
    }else if(op>=171&&op<=238){
      font=fonts.get(op<235?op-171:read(op-234));
      check(font);
    }else if(op>=239&&op<=242)special(utf8.decode(take(read(op-238))));
    else if(op===252)define();
    else if(op===254)glyphs();
    else check(false); // 253 has no ActualText. Rules and classic DVI are out of scope.
  }
}
