import {Extension} from '@tiptap/core';
import {lineBoxAscent} from '../typesetting/layout-geometry.js';

export const NiceMatrixSource=Extension.create({
  name:'nicematrixSource',
  addGlobalAttributes(){return [{types:['table'],attributes:{nicematrix:{
    default:null,
    parseHTML:element=>{
      try{return JSON.parse(element.getAttribute('data-nicematrix-source'));}catch{return null;}
    },
    renderHTML:({nicematrix})=>nicematrix?{'data-nicematrix-source':JSON.stringify(nicematrix)}:{},
  }}}];},
});

export function niceMatrixLayers(table,selector,zoom,metadata){
  const {niceBlocks:blocks,niceOptions,hlines,vlines,niceBefore,niceAfter,dots}=metadata;
  if(!blocks.length&&!niceBefore.length&&!niceAfter.length&&!dots.length&&!hlines.some(Boolean)&&!vlines.some(Boolean))return [];
  const origin=table.parentElement.getBoundingClientRect();
  const box=table.getBoundingClientRect(),style=getComputedStyle(table);
  const weight=niceOptions.borderWidth;
  const stroke=weight*1.1;
  const color=value=>/^(?:#[0-9a-f]{6}|rgba?\([\d., %]+\))$/i.test(value??'')?value:
    /^rgba?\([\d., %]+\)$/.test(style.color)?style.color:'#000000';
  const ink=color(niceOptions.borderColor);
  const columns=[...table.querySelectorAll(':scope > colgroup > col')];
  const rows=[...table.rows];
  const x=columns.map((column,i)=>(column.getBoundingClientRect().left-origin.left)/zoom+(vlines[i]?weight/2:0));
  x.push((box.right-origin.left)/zoom-(vlines.at(-1)?weight/2:0));
  const y=rows.map((row,i)=>(row.getBoundingClientRect().top-origin.top)/zoom+(hlines[i]?weight/2:0));
  y.push((box.bottom-origin.top)/zoom+(hlines.at(-1)?weight/2:0));
  const before=[],after=[];
  const blockRules=[];
  if(metadata.colorDashNodes){
    const range=document.createRange();
    const positions=rows.map(row=>{
      let column=0;
      return new Map([...row.cells].map(cell=>{
        const start=column;
        column+=cell.colSpan;
        return [start,cell];
      }));
    });
    const contentEdges=cell=>{
      const paragraph=cell?.querySelector(':scope > p');
      if(!paragraph?.textContent.trim())return null;
      range.selectNodeContents(paragraph);
      return range.getBoundingClientRect();
    };
    for(const block of blocks){
      const {row,col,bottom,right}=block;
      const cell=positions[row].get(col);
      if(bottom!==row+1||right<=col+1||cell?.dataset.align!=='center')continue;
      const next=contentEdges(positions[row].get(right));
      const content=contentEdges(cell);
      if(!next||!content)continue;
      // With arydshln's colortbl preamble, the first ordinary cell after the
      // block also supplies a PGF node in the covered final column. NiceTabular
      // uses its east anchor when it computes the short block rectangle.
      const leftEdges=positions.flatMap(cells=>{
        const candidate=cells.get(col);
        const bounds=candidate?.colSpan===1?contentEdges(candidate):null;
        return bounds?[bounds.left]:[];
      });
      const rightEdges=positions.flatMap(cells=>{
        const candidate=cells.get(right-1);
        const bounds=candidate?.colSpan===1?contentEdges(candidate):null;
        return bounds?[bounds.right]:[];
      });
      const west=leftEdges.length?Math.min(...leftEdges):origin.left+x[col]*zoom;
      const east=Math.max(next.right,...rightEdges);
      const offset=(west+east-content.left-content.right)/(2*zoom);
      blockRules.push(selector+' > table > tbody > tr:nth-child('+(row+1)+') > :nth-child('+(cell.cellIndex+1)+') > p{translate:'+offset+'px '+(-weight/2)+'px}');
    }
  }
  const font=parseFloat(style.fontSize),radius=.53*96/72.27,spacing=.45*font;
  const inkBox=([row,col])=>{
    const cell=rows[row]?.cells[col];
    const paragraph=cell?.querySelector(':scope > p');
    if(!paragraph||paragraph.querySelector(':scope > math-field')&&paragraph.childNodes.length>1)return null;
    const field=paragraph.querySelector('math-field');
    const math=field?.shadowRoot?.querySelector('.ML__base');
    const range=document.createRange();
    range.selectNodeContents(math??paragraph);
    const {left,right,top,bottom}=range.getBoundingClientRect();
    const baseline=(paragraph.getBoundingClientRect().top-origin.top)/zoom+lineBoxAscent(paragraph);
    return {left:(left-origin.left)/zoom,right:(right-origin.left)/zoom,
      top:(top-origin.top)/zoom,bottom:(bottom-origin.top)/zoom,baseline};
  };
  for(const {kind,first,last} of dots){
    const a=inkBox(first),b=inkBox(last);
    if(!a||!b)continue;
    const center=range=>(range.left+range.right)/2;
    const start=kind==='Vdots'?[Math.max(center(a),center(b)),a.bottom]:
      kind==='Ddots'?[a.right,a.bottom]:kind==='Iddots'?[a.left,a.bottom]:
      [a.right,a.baseline-(kind==='Ldots'?radius:.5*font)];
    const end=kind==='Vdots'?[start[0],b.top]:
      kind==='Ddots'?[b.left,b.top]:kind==='Iddots'?[b.right,b.top]:
      [b.left,b.baseline-(kind==='Ldots'?radius:.5*font)];
    const dx=end[0]-start[0],dy=end[1]-start[1],distance=Math.hypot(dx,dy);
    const gaps=Math.round((distance-.6*font)/spacing);
    if(distance<=0||gaps<0||gaps>4096)continue;
    const firstDot=(distance-gaps*spacing)/2;
    for(let i=0;i<=gaps;i++){
      const along=(firstDot+i*spacing)/distance;
      after.push('<circle cx="'+(start[0]+dx*along)+'" cy="'+(start[1]+dy*along)+'" r="'+radius+
        '" fill="'+color(niceOptions.dotColor)+'"/>');
    }
  }
  const line=(x1,y1,x2,y2)=>'<path d="M'+x1+' '+y1+'L'+x2+' '+y2+
    '" fill="none" stroke="'+ink+'" stroke-linecap="square" stroke-width="'+stroke+'"/>';
  const rectangle=(range,fill,outline)=>{
    const {col,row,right,bottom,lineWidth}=range;
    return '<rect x="'+x[col]+'" y="'+y[row]+'" width="'+(x[right]-x[col])+'" height="'+(y[bottom]-y[row])+
      '" fill="'+fill+'" stroke="'+outline+'" stroke-width="'+(lineWidth??stroke)+'"/>';
  };
  const decoration=item=>item.type==='fill'?rectangle(item,color(item.fill),'none'):
    '<path d="M'+x[item.col]+' '+y[item.row]+'L'+x[item.toCol]+' '+y[item.toRow]+
      '" fill="none" stroke="'+color(item.ink)+'" stroke-width="'+item.weight+'"/>';
  before.push(...niceBefore.map(decoration));
  for(const block of blocks)if(block.fill)before.push(rectangle(block,color(block.fill),'none'));
  for(const [row,on] of hlines.entries()){
    if(!on)continue;
    let start=0;
    for(let col=0;col<x.length;col++){
      const cut=blocks.some(block=>col>=block.col&&col<block.right&&
        (row>block.row&&row<block.bottom||block.draw&&(row===block.row||row===block.bottom)));
      if(cut||col===x.length-1){
        if(start<col)after.push(line(x[start],y[row],x[col],y[row]));
        start=col+1;
      }
    }
  }
  for(const [col,on] of vlines.entries()){
    if(!on)continue;
    let start=0;
    for(let row=0;row<y.length;row++){
      const cut=blocks.some(block=>row>=block.row&&row<block.bottom&&
        (col>block.col&&col<block.right||block.draw&&(col===block.col||col===block.right)));
      if(cut||row===y.length-1){
        if(start<row)after.push(line(x[col],y[start],x[col],y[row]));
        start=row+1;
      }
    }
  }
  for(const block of blocks)if(block.draw)after.push(rectangle(block,'none',color(block.draw)));
  after.push(...niceAfter.map(decoration));
  const paint=(parts,pseudo)=>parts.length?selector+'::'+pseudo+
    '{content:"";position:absolute;inset:0;pointer-events:none;background:url("data:image/svg+xml,'+
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+(origin.width/zoom+stroke)+
      '" height="'+(origin.height/zoom+stroke)+'"><g transform="translate('+stroke/2+' '+stroke/2+')">'+parts.join('')+'</g></svg>')+
      '") '+(-stroke/2)+'px '+(-stroke/2)+'px no-repeat;'+
    (pseudo==='before'?'z-index:-1':'z-index:1')+'}':'';
  return [selector+'{position:relative;isolation:isolate}',paint(before,'before'),paint(after,'after'),...blockRules];
}
