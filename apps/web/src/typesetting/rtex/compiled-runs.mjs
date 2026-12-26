// The DOM and the compiler have different token boundaries. Bind only
// sequences which can be placed unambiguously in both streams. Spaces have
// no glyph and discretionary hyphens can be present only at shipout.
function normalized(s){
  return s.normalize('NFKC').replace(/[\s\u00ad\u200b]/gu,'').replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/[‐‑−]/g,'-').toLowerCase();
}
function uniqueSlices(text,length) {
  const index=new Map();
  for(let i=0;i+length<=text.length;i++){
    const part=text.slice(i,i+length);
    index.set(part,index.has(part)?-1:i);
  }
  return index;
}
function bindText(doc,glyphs) {
  const nodes=[],input=[],paper=[];
  let source='',output='';
  doc.descendants((node,pos)=>{
    if(!node.isText)return !node.isAtom;
    let index=0;
    const record={pos,node,from:source.length};
    for(const ch of node.text){
      const text=normalized(ch);
      const item={record,pos:pos+index,to:pos+index+ch.length};
      for(let k=0;k<text.length;k++)input.push(item);
      source+=text;
      index+=ch.length;
    }
    record.to=source.length;
    nodes.push(record);
  });
  for(const glyph of glyphs){
    const text=normalized(glyph.unicode);
    for(let i=0;i<text.length;i++)paper.push(glyph);
    output+=text;
  }
  const positions=new Int32Array(source.length).fill(-1),owners=new Int32Array(output.length).fill(-1);
  function bind(i,j){
    positions[i]=j;
    owners[j]=i;
  }
  function extend(i,j,step){
    for(;i>=0&&j>=0&&i<input.length&&j<paper.length&&positions[i]===-1&&owners[j]===-1;i+=step,j+=step){
      if(source[i]!==output[j]){
        if(output[j]!=='-'||output[j+step]!==source[i]||owners[j+step]!==-1||
          paper[j+1]?.y===paper[j].y&&paper[j+1]?.page===paper[j].page)break;
        j+=step;
      }
      bind(i,j);
    }
  }
  const n=12;
  const idx=uniqueSlices(output,n);
  for(const [part,i] of uniqueSlices(source,n)){
    const j=idx.get(part);
    if(i<0||!(j>=0)||positions[i]!==-1||owners[j]!==-1)continue;
    extend(i,j,1);extend(i-1,j-1,-1);
  }
  // Narrow gaps flanked by two known text ranges. Only infer an alignment
  // if the complete missing text is present in that window.
  for(let i=0;i<input.length;){
    if(positions[i]!==-1){i++;continue;}
    let end=i+1;
    while(end<input.length&&positions[end]===-1)end++;
    const start=i===0?0:positions[i-1]+1,limit=end===input.length?output.length:positions[end];
    if(limit>start&&limit-start<=8192){
      const region=output.slice(start,limit);
      for(let a=i;a<end;){
        const b=Math.min(input[a].record.to,end);
        const part=source.slice(a,b);
        const j=region.indexOf(part);
        const anchored=i>0&&end<input.length;
        if(j!==-1&&j===region.lastIndexOf(part)&&(anchored||part.length>=n||region===part)){
          for(let k=0;k<part.length;k++)if(owners[start+j+k]===-1)bind(a+k,start+j+k);
        }
        a=b;
      }
    }
    i=end;
  }
  return {input,paper,positions,owners,nodes};
}

// A placement never edits the PM document. Generated labels, math and
// unbound fragments stay noneditable rather than inventing source offsets.
function sameRun(run,g,width){
  const first=run.first;
  return first.font===g.font&&first.page===g.page&&first.color===g.color&&first.alpha===g.alpha&&
    first.a===g.a&&first.b===g.b&&first.c===g.c&&first.d===g.d&&
    Math.abs(first.x+width*g.a-g.x)<.015&&Math.abs(first.y+width*g.b-g.y)<.015;
}

export function compiledRuns(doc,glyphs){
  const {input,paper,positions,owners,nodes}=bindText(doc,glyphs);
  const bindings=new Map();
  for(let j=0;j<paper.length;){
    let k=j+1;
    while(k<paper.length&&paper[k]===paper[j])k++;
    const i=owners[j];
    if(i>=0&&i+k-j<=input.length){
      const first=input[i],last=input[i+k-j-1];
      const from=first.pos,to=last.to,record=first.record;
      const text=record.node.text.slice(from-record.pos,to-record.pos);
      // Do not turn case folding, accent aliases or an incomplete ligature
      // into a claimed editable glyph.
      if(record===last.record&&positions[i+k-j-1]===k-1&&
          (k-j===1?text===paper[j].unicode:
            /^f(?:f[il]|[fil])$/.test(text)&&text===paper[j].unicode.normalize('NFKC')))
        bindings.set(paper[j],{from,to,record});
    }
    j=k;
  }
  const runs=[],editable=[];
  for(const g of glyphs){
    const bound=bindings.get(g);
    const run=runs.at(-1);
    const width=run&&run.width+(g.font.kern.get(run.last+g.code)??0);
    if(run&&sameRun(run,g,width)&&run.record===bound?.record&&run.to===bound?.from){
      run.to=bound?.to;
      run.width=width+g.advance;
      run.last=g.code;
      run.codes+=g.code;
      run.label+=g.unicode;
    }else{
      const next={...bound,first:g,last:g.code,width:g.advance,codes:g.code,label:g.unicode};
      runs.push(next);
      if(bound)editable.push(next);
    }
  }
  const gaps=[];
  editable.sort((a,b)=>a.from-b.from);
  let index=0;
  for(const record of nodes){
    let start=record.pos;
    const gap=to=>{
      if(to<=start)return;
      const text=record.node.text.slice(start-record.pos,to-record.pos);
      const previous=editable[index-1];
      if(/^\s+$/.test(text)&&previous?.record===record)previous.to=to;
      else gaps.push({from:start,to});
    };
    while(index<editable.length&&editable[index].record===record){
      const run=editable[index];
      gap(run.from);start=run.to;index++;
    }
    gap(record.pos+record.node.text.length);
  }
  return {runs,editable,gaps};
}
