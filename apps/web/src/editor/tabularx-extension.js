import {Extension} from '@tiptap/core';
import {lineBoxAscent} from '../typesetting/layout-geometry.js';

function cssWidth(value) {
  return typeof value==='string'&&/^(?:\d+(?:\.\d+)?|\.\d+)(?:%|px|pt|cm|mm|in|em|ex)$/.test(value)?value:'';
}

export const TabularxSource=Extension.create({
  name:'tabularxSource',
  addGlobalAttributes(){return [{types:['table'],attributes:{atomicTabular:{
    default:false,parseHTML:element=>element.hasAttribute('data-atomic-tabular'),
    renderHTML:({atomicTabular})=>atomicTabular?{'data-atomic-tabular':''}:{},
  },longtable:{
    default:null,
    parseHTML:element=>{try{return JSON.parse(element.dataset.longtableSource);}catch{return null;}},
    renderHTML:({longtable})=>longtable?{'data-longtable-source':JSON.stringify(longtable)}:{},
  },tabularx:{
    default:null,
    parseHTML:element=>{try{return JSON.parse(element.getAttribute('data-tabularx-source'));}catch{return null;}},
    renderHTML:({tabularx})=>tabularx?{'data-tabularx':'','data-tabularx-source':JSON.stringify(tabularx),
      style:tabularx.environment?'table-layout:auto;width:max-content':
        'table-layout:fixed;'+(cssWidth(tabularx.widthCSS)?'width:'+cssWidth(tabularx.widthCSS):'')}:{},
  },tabu:{
    default:null,
    parseHTML:element=>{try{return JSON.parse(element.getAttribute('data-tabu-source'));}catch{return null;}},
    renderHTML:({tabu})=>tabu?{'data-tabu':'','data-tabu-source':JSON.stringify(tabu)}:{},
  }}}];},
});

// Tiptap's resizable TableView owns the colgroup. Apply parsed column widths to
// that existing view; X columns use the remaining width, without a new NodeView.
export function syncTabularxWidths(table,metadata) {
  table.toggleAttribute('data-delarray-display',metadata?.environment==='array');
  if(Number.isFinite(metadata?.tabcolsep)&&metadata.tabcolsep>=0)
    table.style.setProperty('--tabcolsep',metadata.tabcolsep+'px');
  else table.style.removeProperty('--tabcolsep');
  if(!metadata){
    table.lineaeStandardTable=null;
    table.lineaeTabularx=null;
    table.lineaeTabu=null;
    table.removeAttribute('data-tabu');
    if(table.hasAttribute('data-tabularx')) {
      table.style.removeProperty('width');table.style.removeProperty('table-layout');
      table.querySelectorAll(':scope > colgroup > col').forEach(col=>col.style.removeProperty('width'));
    }
    delete table.dataset.tabularx;delete table.dataset.standardTabular;delete table.dataset.tabularxTrial;return;
  }
  const tabu=metadata.environment==='tabu'||metadata.environment==='longtabu';
  table.toggleAttribute('data-tabu',tabu);
  table.lineaeTabu=tabu?metadata:null;
  table.dataset.tabularx='';table.style.tableLayout=metadata.environment?'auto':'fixed';
  table.style.width=metadata.environment?'max-content':cssWidth(metadata.widthCSS);
  table.lineaeStandardTable=metadata.environment||metadata.target?metadata:null;
  table.lineaeTabularx=metadata.target&&!tabu?metadata:null;
  table.toggleAttribute('data-standard-tabular',Boolean(metadata.environment));
  if(tabu||!metadata.target)delete table.dataset.tabularxTrial;
  [...table.querySelectorAll(':scope > colgroup > col')].forEach((col,i)=>{
    // The document stylesheet resets col widths with !important for ordinary
    // tables. Source-declared tabularx widths must override that reset locally.
    col.style.setProperty('width',cssWidth(metadata.specs?.[i]?.widthCSS)||'auto','important');
  });
}

export function fitTabularx(table,lineWidth,textWidth,zoom) {
  const metadata=table.lineaeTabularx;
  if(!metadata)return;
  const declared=metadata.target;
  const target=declared.px??declared.fraction*(declared.register==='textwidth'?textWidth:lineWidth);
  const tolerance=.1*96/72.27; // tabularx uses the default TeX \hfuzz.
  const cells=[...table.rows].flatMap(row=>[...row.cells]).filter(cell=>cell.style.getPropertyValue('--tabularx-x-weight'));
  const apply=width=>{
    table.style.setProperty('--tabularx-trial-width',width+'px');
    return table.getBoundingClientRect().width/zoom;
  };
  if(!Number.isFinite(target)||target<=0)return;
  table.dataset.tabularxTrial='';
  if(!cells.length)return;
  let active=metadata.specs.filter(spec=>spec.type==='X').length;
  let width=target,previousWidth=width,previousTableWidth=Infinity;
  // The package drops one X from the divisor per unsuccessful trial because a
  // multicolumn can hide an X. A repeated table width restores the last trial.
  for(let attempts=active+1;attempts>0;attempts--){
    const measured=apply(width);
    if(Math.abs(measured-previousTableWidth)<.015625){apply(previousWidth);return;}
    const surplus=measured-target;
    if(surplus<tolerance)return;
    const next=width-surplus/active;
    if(next<0){apply(parseFloat(getComputedStyle(table).fontSize));return;}
    previousTableWidth=measured;
    previousWidth=width;
    width=next;
    active=Math.max(1,active-1);
  }
}

export function fitDescriptionTable(table,lineWidth){
  const {indent}=table.lineaeStandardTable.description;
  const columns=table.querySelectorAll(':scope > colgroup > col');
  const first='calc('+indent+' + 2 * var(--tabcolsep))';
  columns[0]?.style.setProperty('width',first,'important');
  columns[1]?.style.setProperty('width','calc('+lineWidth+'px - '+first+')','important');
  table.style.setProperty('width',lineWidth+'px','important');
  table.style.setProperty('table-layout','fixed','important');
}

function cellStyle(cell){
  try{return JSON.parse(cell.dataset.tblrStyle);}catch{return null;}
}

// dcolumn aligns the leading edge of the separator, not the whole word. Measure
// the rendered separator (or the integer end when the entry has no decimal
// part) and move only that cell's paragraph; the source bytes stay untouched.
export function decimalRules(table,selector,zoom){
  const rules=[],context=document.createElement('canvas').getContext('2d');
  for(const [rowIndex,row] of [...table.rows].entries()){
    for(const cell of row.cells){
      if(cell.colSpan!==1)continue;
      const decimal=cellStyle(cell)?.decimal;
      if(!decimal)continue;
      const paragraph=cell.querySelector(':scope > p'),node=paragraph?.firstChild;
      if(!paragraph||node?.nodeType!==Node.TEXT_NODE||!node.textContent.trim())continue;
      const text=node.textContent,index=text.indexOf(decimal.sepTex);
      const style=getComputedStyle(paragraph),range=document.createRange();
      let anchor;
      if(index>=0){
        range.setStart(node,index);range.setEnd(node,index+decimal.sepTex.length);
        anchor=range.getBoundingClientRect().left;
      }else{
        range.setStart(node,text.length-1);range.setEnd(node,text.length);
        anchor=range.getBoundingClientRect().right;
      }
      const box=paragraph.getBoundingClientRect();
      const width=box.width/zoom,current=(anchor-box.left)/zoom;
      context.font=[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');
      const digit=context.measureText('0').width;
      const separator=context.measureText(decimal.sepTex).width;
      if(!(width>0&&digit>0))continue;
      let target;
      if(decimal.mode==='center')target=width/2;
      else if(decimal.mode==='right')target=width-(decimal.places*digit+separator);
      else target=width/2+(decimal.left-decimal.right)*digit/2-separator/2;
      const shift=target-current;
      if(!Number.isFinite(shift))continue;
      rules.push(selector+' > table > tbody > tr:nth-child('+(row.sectionRowIndex+1)+
        ') > :nth-child('+(cell.cellIndex+1)+') > p{position:relative;left:'+shift.toFixed(3)+
        'px;font-variant-numeric:tabular-nums}');
    }
  }
  return rules;
}

// A known collectcell display macro wraps the whole cell. fbox keeps the TeX
// box around the untouched source text; the other built-ins only change display.
const delimiterGlyphs=new Map([
  ['(', '('],[')', ')'],['[', '['],[']', ']'],['|', '|'],['<', '<'],['>', '>'],
  ['\\{', '{'],['\\}', '}'],['\\langle', '\u27e8'],['\\rangle', '\u27e9'],
  ['\\lvert', '|'],['\\rvert', '|'],['\\lVert', '\u2016'],['\\rVert', '\u2016'],
]);

// delarray applies the delimiters to the already positioned alignment. The
// delimiter ink therefore spans the table height; [t]/[b] put its edge on the
// table edge instead of wrapping the whole box the way \left/\right would.
export function delimiterRules(table,selector,zoom,metadata){
  const delimiters=metadata?.delimiters;
  if(!delimiters)return [];
  const wrapper=table.parentElement,tableRect=table.getBoundingClientRect(),wrapperRect=wrapper.getBoundingClientRect();
  const style=getComputedStyle(table),fontSize=parseFloat(style.fontSize),fontFamily=style.fontFamily;
  const height=tableRect.height/zoom;
  if(!(height>0&&fontSize>0))return [];
  const desired=height+.5*fontSize,position=delimiters.position??'c';
  const top=(tableRect.top-wrapperRect.top)/zoom;
  const targetTop=position==='t'?top:position==='b'?top+height-desired:top+(height-desired)/2;
  const context=document.createElement('canvas').getContext('2d');
  const measure=glyph=>{
    const probe=100;
    context.font=probe+'px '+fontFamily;
    const metrics=context.measureText(glyph);
    const ink=metrics.actualBoundingBoxAscent+metrics.actualBoundingBoxDescent;
    if(!(ink>0))return null;
    const scale=desired/ink;
    return {size:probe*scale,ascent:metrics.actualBoundingBoxAscent*scale,
      left:metrics.actualBoundingBoxLeft*scale,right:metrics.actualBoundingBoxRight*scale};
  };
  const rules=[];
  const draw=(side,token)=>{
    if(!token||token==='.')return;
    const glyph=delimiterGlyphs.get(token)??token;
    const metrics=measure(glyph);
    if(!metrics)return;
    const left=(tableRect.left-wrapperRect.left)/zoom,right=(tableRect.right-wrapperRect.left)/zoom;
    const x=side==='left'?left+metrics.left:right-metrics.right;
    rules.push(selector+'::'+side+'{content:'+JSON.stringify(glyph)+
      ';position:absolute;left:'+x.toFixed(3)+'px;top:'+(targetTop+metrics.ascent).toFixed(3)+
      'px;font-family:'+fontFamily+';font-size:'+metrics.size.toFixed(3)+
      'px;line-height:0;pointer-events:none}');
  };
  draw('before',delimiters.left);
  draw('after',delimiters.right);
  if(rules.length)rules.unshift(selector+'{position:relative}');
  return rules;
}

export function fitLongtable(table,zoom,lineWidth) {
  const metadata=table.lineaeLongtable;
  if(!['longtable','xtabular'].includes(metadata?.environment))return;
  const columns=[...table.querySelectorAll(':scope > colgroup > col')];
  if(columns.length!==metadata.specs.length)return;
  for(const col of columns)col.style.removeProperty('width');
  table.dataset.texLongtableState='measure';
  const widths=Array(columns.length).fill(0),occupied=Array(columns.length).fill(0),spans=[];
  const range=document.createRange();
  for(const [rowIndex,row] of [...table.rows].entries()){
    if(row.hasAttribute('data-longtable-caption'))continue;
    let column=0;
    for(const cell of row.cells){
      while(occupied[column]>rowIndex)column++;
      const end=column+cell.colSpan;
      if(end>columns.length)break;
      occupied.fill(rowIndex+cell.rowSpan,column,end);
      if(cell.colSpan===1){
        widths[column]=Math.max(widths[column],cell.getBoundingClientRect().width/zoom);
      }else{
        const style=getComputedStyle(cell);
        const paragraph=cell.querySelector(':scope > p');
        range.selectNodeContents(paragraph);
        const declared=/^[\d.]+px$/.test(cell.style.width)?parseFloat(cell.style.width):null;
        const content=declared??range.getBoundingClientRect().width/zoom;
        const space=parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+
          (parseFloat(style.borderLeftWidth)+parseFloat(style.borderRightWidth))/2;
        spans.push({start:column,end,width:content+space});
      }
      column=end;
    }
  }
  // The alignment allocates the unmet width of a spanning entry to its last
  // column. Using every chunk and head/foot at once gives the converged widths.
  for(const {start,end,width} of spans.sort((a,b)=>(a.end-a.start)-(b.end-b.start))){
    const available=widths.slice(start,end).reduce((sum,value)=>sum+value,0);
    widths[end-1]+=Math.max(0,width-available);
  }
  const width=widths.reduce((sum,column)=>sum+column,0);
  if(width>0){
    columns.forEach((col,column)=>col.style.setProperty('width',widths[column]+'px','important'));
    table.style.setProperty('--tex-longtable-width',width+'px');
    table.style.setProperty('--tex-longtable-caption-width',(metadata.xtab?lineWidth:metadata.longtableCaptionWidth??384)+'px');
  }
  table.dataset.texLongtableState=width>0?'fit':'';
}

function tabuTargetPixels(metadata,lineWidth,textWidth){
  const value=metadata.target;
  if(!value)return null;
  return value.px??value.fraction*(value.register==='textwidth'?textWidth:lineWidth);
}

// tabu X columns scale from a coefficient base, but negative coefficients are
// capped by the natural column width. Measure the natural content first, then publish concrete column
// widths through the same fixed-layout path longtable uses.
export function fitTabu(table,lineWidth,textWidth,zoom){
  const metadata=table.lineaeTabu;
  if(!metadata)return;
  const specs=metadata.specs??[],columns=[...table.querySelectorAll(':scope > colgroup > col')];
  if(columns.length!==specs.length)return;
  table.dataset.texLongtableState='measure';
  table.style.removeProperty('--tex-longtable-width');
  for(const col of columns)col.style.removeProperty('width');
  table.getBoundingClientRect();
  const widths=Array(columns.length).fill(0),content=Array(columns.length).fill(0);
  const extras=Array(columns.length).fill(0),occupied=Array(columns.length).fill(0),spans=[];
  const range=document.createRange();
  const measureContent=cell=>{
    let width=0;
    const paragraphs=[...cell.querySelectorAll(':scope > p')];
    if(paragraphs.length){
      for(const paragraph of paragraphs){
        range.selectNodeContents(paragraph);
        width=Math.max(width,range.getBoundingClientRect().width/zoom);
      }
    }else{
      range.selectNodeContents(cell);
      width=range.getBoundingClientRect().width/zoom;
    }
    return width;
  };
  for(const [rowIndex,row] of [...table.rows].entries()){
    if(row.hasAttribute('data-longtable-caption'))continue;
    let column=0;
    for(const cell of row.cells){
      while(occupied[column]>rowIndex)column++;
      const end=column+cell.colSpan;
      if(end>columns.length)break;
      occupied.fill(rowIndex+cell.rowSpan,column,end);
      if(cell.colSpan===1){
        const box=cell.getBoundingClientRect().width/zoom;
        const natural=measureContent(cell);
        widths[column]=Math.max(widths[column],box);
        content[column]=Math.max(content[column],natural);
        extras[column]=Math.max(extras[column],Math.max(0,box-natural));
      }else{
        const style=getComputedStyle(cell);
        const space=parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+
          (parseFloat(style.borderLeftWidth)+parseFloat(style.borderRightWidth))/2;
        spans.push({start:column,end,width:measureContent(cell)+space});
      }
      column=end;
    }
  }
  for(const {start,end,width} of spans.sort((a,b)=>(a.end-a.start)-(b.end-b.start))){
    const available=widths.slice(start,end).reduce((sum,value)=>sum+value,0);
    widths[end-1]+=Math.max(0,width-available);
  }
  const desired=tabuTargetPixels(metadata,lineWidth,textWidth);
  if(!Number.isFinite(desired)||desired<=0){
    delete table.dataset.texLongtableState;
    for(const [index,col] of columns.entries()){
      const declared=specs[index]?.widthCSS;
      if(declared)col.style.setProperty('width',declared,'important');
    }
    return;
  }
  const xColumns=specs.map((spec,index)=>spec.type==='X'?index:-1).filter(index=>index>=0);
  if(!xColumns.length){
    columns.forEach((col,index)=>col.style.setProperty('width',widths[index]+'px','important'));
    table.style.setProperty('--tex-longtable-width',desired+'px');
    table.dataset.texLongtableState='fit';
    return;
  }
  const overhead=extras.reduce((sum,value)=>sum+value,0);
  const nonXContent=specs.reduce((sum,spec,index)=>sum+(spec.type==='X'?0:content[index]),0);
  const budget=Math.max(0,desired-overhead-nonXContent);
  const weights=xColumns.map(index=>Math.abs(specs[index].xWeight??1));
  const sumWeights=weights.reduce((sum,value)=>sum+value,0)||1;
  const xContent=new Map();
  for(const [position,index] of xColumns.entries()){
    const share=budget*weights[position]/sumWeights;
    xContent.set(index,specs[index].xWeight<0?Math.min(content[index],share):share);
  }
  columns.forEach((col,index)=>{
    const width=specs[index]?.type==='X'?xContent.get(index)+extras[index]:widths[index];
    col.style.setProperty('width',Math.max(0,width)+'px','important');
  });
  table.style.setProperty('--tex-longtable-width',desired+'px');
  table.dataset.texLongtableState='fit';
}

// tabu's vertical spacing is a strut minimum, not a fixed padding. Compare each
// row's ink box with the 0.7/0.3 line strut before adding \tabulinesep and
// \extrarowsep; this keeps the browser pitch close to the TeX PDF.
export function tabuRowRules(table,selector,zoom,inkMetrics){
  const spacing=table.lineaeTabu?.tabuSpacing;
  if(!spacing)return [];
  const above=spacing.above??0,below=spacing.below??0;
  const extraTop=spacing.extrarowheight??0,extraBottom=spacing.extrarowdepth??0;
  const rules=[];
  for(const row of table.rows){
    if(!row.cells.length)continue;
    let ascent=0,depth=0,baseline=0;
    for(const cell of row.cells){
      const style=getComputedStyle(cell);
      baseline=Math.max(baseline,parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.2||0);
      for(const paragraph of cell.querySelectorAll(':scope > p')){
        const ink=inkMetrics(paragraph.textContent,getComputedStyle(paragraph));
        if(ink){ascent=Math.max(ascent,ink.a);depth=Math.max(depth,ink.d);}
      }
    }
    const strutAscent=.7*baseline,strutDepth=.3*baseline;
    const top=extraTop+Math.max(0,above-Math.max(0,strutAscent-ascent));
    const bottom=extraBottom+Math.max(0,below-Math.max(0,strutDepth-depth));
    rules.push(selector+' > table > tbody > tr:nth-child('+(row.sectionRowIndex+1)+
      ') > :is(td,th){padding-top:'+top+'px;padding-bottom:'+bottom+'px}');
  }
  return rules;
}

export function multirowRules(table,selector,zoom) {
  const rules=[];
  const rows=table.rows;
  for(const cell of table.querySelectorAll('[data-tex-multirow]')){
    if(cell.closest('table')!==table)continue;
    const data=JSON.parse(cell.dataset.texMultirow);
    const paragraph=cell.querySelector(':scope > p');
    if(!paragraph)continue;
    const {count,vpos,offset,struts,topStrut,bottomStrut,jot}=data;
    const row=cell.parentElement;
    const source=count<0?rows[row.rowIndex+cell.rowSpan-1]:row;
    if(!source)continue;
    const lineHeight=parseFloat(getComputedStyle(paragraph).lineHeight);
    const ascent=.7*lineHeight+(table.lineaeStandardTable?.extrarowheight??0);
    const depth=.3*lineHeight;
    const boxHeight=Math.abs(count)*(ascent+depth)+struts*jot;
    const rect=paragraph.getBoundingClientRect();
    const slack=Math.max(0,boxHeight-rect.height/zoom);
    const contentAscent=.7*lineHeight;
    const topExtra=topStrut?jot:0,bottomExtra=bottomStrut?jot:0;
    let back;
    if(count>0)back=vpos==='t'?contentAscent:ascent+topExtra+(vpos==='b'?depth+bottomExtra:0);
    else back=boxHeight-(vpos==='b'?0:depth+bottomExtra)-
      (vpos==='t'?ascent+topExtra-contentAscent:0);
    // With a leading vfill and no trailing vfill, the vtop retains the
    // depth of its final strut outside the requested height.
    const glue=vpos==='t'?0:vpos==='b'?Math.max(0,boxHeight-rect.height/zoom+depth):slack/2;
    const originAscent=parseFloat(getComputedStyle(source).getPropertyValue('--tex-table-row-ascent'))||ascent;
    const top=source.getBoundingClientRect().top/zoom+originAscent-back+glue-offset+
      contentAscent-lineBoxAscent(paragraph);
    if(Number.isFinite(top)){
      rules.push(selector+' > table > tbody > tr:nth-child('+(row.sectionRowIndex+1)+') > :nth-child('+
        (cell.cellIndex+1)+'){--tex-multirow-shift:'+(top-rect.top/zoom)+'px}');
    }
  }
  return rules;
}

function dashedSegments(span,dash,gap){
  if(span<=0)return [];
  if(!dash||!gap||span<=dash)return [[0,span]];
  const cycle=dash+gap;
  const room=span-cycle;
  const count=Math.max(0,Math.min(4096,Math.floor(room/cycle)));
  const stretch=(room-count*cycle)/(count+1);
  return [[0,dash/2],...Array.from({length:count},(_,index)=>
    [dash/2+(index+1)*(gap+stretch)+index*dash,dash]),[span-dash/2,dash/2]];
}

const ruleGradient=(x,y,w,h,color)=>
  'linear-gradient('+color+','+color+') '+x+'px '+y+'px / '+w+'px '+h+'px no-repeat';

export function dashContinuationPaint(rule,width,font) {
  const length=value=>typeof value==='number'?value:parseFloat(value)*(value.endsWith('ex')?font*.431:font);
  return [...dashedSegments(width,...rule.patternDash.map(length)).map(([x,w])=>
    ruleGradient(x,0,w,rule.thickness,rule.color??'currentColor')),
    ...(rule.dashColor?[ruleGradient(0,0,width,rule.thickness,rule.dashColor)]:[])].join(',');
}

export function tableRuleLayers(table,wrapper,selector,zoom,metadata) {
  const groups=new Map();
  const longtable=table.hasAttribute('data-longtable');
  for(const rule of metadata.rules){
    if(metadata.tabls&&rule.name==='hline')continue;
    if(rule.thickness===undefined&&!rule.pattern)continue;
    const end=longtable&&(rule.sectionEnd||rule.boundary===table.rows.length);
    const group=2*rule.boundary+(end?1:0);
    if(!groups.has(group))groups.set(group,[]);
    groups.get(group).push(rule);
  }
  if(!groups.size)return {rules:[],height:0};
  const css=[],layers=[];
  const style=getComputedStyle(table);
  const fontSize=style.getPropertyValue('--tex-font-size').trim();
  const em=fontSize.endsWith('pt')?parseFloat(fontSize)*96/72:parseFloat(style.fontSize);
  const ex=parseFloat(style.getPropertyValue('--tex-booktabs-ex'));
  const length=value=>typeof value==='number'?value:parseFloat(value)*(value.endsWith('ex')?ex:em);
  const tableRect=table.getBoundingClientRect(),wrapperRect=wrapper.getBoundingClientRect();
  const columns=[...table.querySelectorAll(':scope > colgroup > col')].map(col=>col.getBoundingClientRect());
  const fullRow=[...table.rows].find(row=>row.cells.length===metadata.specs.length&&
    [...row.cells].every(cell=>cell.colSpan===1&&cell.getBoundingClientRect().width>0));
  const leftEdge=(tableRect.left-wrapperRect.left)/zoom;
  const rightEdge=(tableRect.right-wrapperRect.left)/zoom;
  const edge=column=>column===0?leftEdge:column===metadata.specs.length?rightEdge:
    ((fullRow?.cells[column]?.getBoundingClientRect().left??columns[column]?.left??tableRect.left)-wrapperRect.left)/zoom;
  let height=0,bottom=0;
  const gradient=({x,y,width,weight,color},vertical=y+'px')=>
    'linear-gradient('+color+','+color+') '+x+'px '+vertical+' / '+width+'px '+weight+'px no-repeat';
  for(const [index,group] of groups){
    const boundary=Math.floor(index/2),end=index%2===1;
    const row=table.rows[boundary];
    const top=longtable?0:((row?.getBoundingClientRect().top??tableRect.bottom)-wrapperRect.top)/zoom+height;
    const firstLayer=layers.length;
    let space=0,previous=0;
    const paint=(x,y,width,weight,color='currentColor')=>{
      if(weight>0&&width>0)layers.push({x,y,width,weight,color});
    };
    for(const [index,rule] of group.entries()){
      const {name}=rule;
      const next=group[index+1]?.name;
      if(name==='hhline'){
        const weight=.4*96/72.27,gap=2*96/72.27;
        const amount=/[=tb#:]/.test(rule.pattern)?2*weight+gap:rule.pattern.includes('-')?weight:0;
        let column=0,jointWidth=0;
        for(const [index,token] of [...rule.pattern].entries()){
          const x=edge(column),y=top+space;
          const slice=column===metadata.specs.length?x-weight:x+jointWidth;
          const last=column+1===metadata.specs.length;
          const end=edge(column+1)-(last&&/[|:#]/.test(rule.pattern.slice(index+1,index+2))?weight:0);
          const span=end-x-jointWidth;
          const draw=(x,y,w,h)=>paint(x,y,w,h,rule.color);
          switch(token){
            case '-':draw(x+jointWidth,y+amount-weight,span,weight);column++;jointWidth=0;break;
            case '=':
              draw(x+jointWidth,y,span,weight);
              draw(x+jointWidth,y+amount-weight,span,weight);
              if(rule.gapColor)paint(x+jointWidth,y+weight,span,gap,rule.gapColor);
              column++;jointWidth=0;
              break;
            case '~':column++;jointWidth=0;break;
            case '|':draw(slice,y,weight,amount);jointWidth+=weight;break;
            case ':':
              draw(slice,y,weight,weight);draw(slice,y+amount-weight,weight,weight);jointWidth+=weight;
              break;
            case '#':
              draw(slice,y,weight,amount);draw(slice+gap+weight,y,weight,amount);
              draw(slice+weight,y,gap,weight);draw(slice+weight,y+amount-weight,gap,weight);
              jointWidth+=gap+2*weight;
              break;
            case 't':draw(slice,y,gap,weight);break;
            case 'b':draw(slice,y+amount-weight,gap,weight);break;
          }
        }
        space+=amount;
        previous=0;
        continue;
      }
      const weight=length(rule.thickness);
      const adl=metadata.dashlines;
      if(adl&&(name==='hline'||rule.patternDash)&&/^(?:hline|hdashline)$/.test(group[index-1]?.name)){
        if(name!=='cdashline'){
          if(rule.gapColor)paint(leftEdge,top+space,rightEdge-leftEdge,adl.separation,rule.gapColor);
          space+=adl.separation;
        }
      }
      if(rule.patternDash){
        const leading=rule.from&&adl?.verticalRows[boundary]?.find(item=>item.column===rule.from&&item.attachment==='left');
        const count=leading?.rules?.length??0;
        const x=edge(rule.from)+(count?count*adl.weight+(count-1)*adl.separation:0),width=edge(rule.to)-x;
        for(const [offset,run] of dashedSegments(width,...rule.patternDash.map(length)))
          paint(x+offset,top+space,run,weight,rule.color);
        if(rule.dashColor)paint(x,top+space,width,weight,rule.dashColor);
        if(name==='hdashline')space+=weight;
        previous=0;
        continue;
      }
      if(name==='morecmidrules'){space+=2*96/72.27;continue;}
      const special=name==='addlinespace'||name==='specialrule';
      if(name==='cmidrule')space+=previous===0?length(rule.above):0;
      else space+=special||previous===0?length(rule.above):previous===1?2*96/72.27:0;
      const x=edge(rule.from)+length(rule.left),width=edge(rule.to)-length(rule.right)-x;
      if(rule.paint!==false)paint(x,top+space,width,weight,rule.color);
      if(name!=='cmidrule'||next!=='cmidrule')space+=weight;
      if(special||!next||name==='cmidrule'&&next!=='cmidrule'&&next!=='morecmidrules')space+=length(rule.below);
      previous=name==='cmidrule'&&next!=='cmidrule'&&next!=='morecmidrules'?0:special?2:1;
    }
    height+=space;
    if(longtable){
      const side=end?'bottom':'top',x=boundary+(end?0:1);
      const paint=layers.splice(firstLayer).map(layer=>gradient(layer,end?
        'calc(100% - '+(space-layer.y-layer.weight)+'px)':
        'calc(var(--tex-table-page-padding,0px) + '+layer.y+'px)')).join(',')||'none';
      css.push(selector+' > table > tbody > tr:nth-child('+x+')'+
        '{--tex-table-rule-'+side+':'+space+'px;--tex-table-rule-'+side+'-paint:'+paint+'}');
    }else if(row)css.push(selector+' > table > tbody > tr:nth-child('+(boundary+1)+')'+
      '{--tex-table-rule-space:'+space+'px}');
    else bottom=space;
  }
  if(!longtable)css.push(selector+'{position:relative;padding-bottom:'+bottom+'px}');
  if(layers.length)css.push(selector+'::before{content:"";position:absolute;inset:0;pointer-events:none;background:'+layers.map(layer=>gradient(layer)).join(',')+'}');
  return {rules:css,height};
}

export function dashColumnPaint(table,zoom,metadata,rows,originX,originY,drawingSide=null) {
  const {verticalRows,weight,separation}=metadata.dashlines;
  const rect=table.getBoundingClientRect(),style=getComputedStyle(table);
  const font=parseFloat(style.fontSize);
  const length=value=>typeof value==='number'?value:parseFloat(value)*(value.endsWith('ex')?font*.431:font);
  const edges=[...table.querySelectorAll(':scope > colgroup > col')].map(col=>col.getBoundingClientRect().left);
  edges.push(rect.right);
  const cuts=new Map();
  for(const rule of metadata.rules){
    if(rule.sectionEnd||!/^(?:hline|hdashline)$/.test(rule.name))continue;
    const at=cuts.get(rule.boundary)??[];
    at.push(rule);
    cuts.set(rule.boundary,at);
  }
  const boundaries=new Set();
  const breaks=new Map();
  for(const [index,row] of rows.entries()){
    const rules=cuts.get(row.sourceIndex);
    const previous=rows[index-1];
    if(previous&&Math.abs(previous.bottom-row.top)>.1)boundaries.add(index);
    if(rules?.length>1){
      const end=row.top+rules[0].thickness;
      breaks.set(index,{end,start:end+(rules.length-1)*(separation+weight)-weight});
    }
  }
  const open=new Map(),runs=[];
  for(const [index,row] of rows.entries()){
    const next=new Map();
    if(row.bottom>row.top)for(const item of verticalRows[row.sourceIndex]??[]){
      if(drawingSide&&item.drawingSide!==drawingSide)continue;
      const {attachment,column,rules,color,dashColor}=item;
      const left=(edges[column]-rect.left)/zoom-(attachment==='right'?
        Math.max(0,rules.length*weight+(rules.length-1)*separation):0);
      for(const [i,rule] of rules.entries()){
        const pattern=rule.pattern?.map(length)??[0,0],x=left+i*(weight+separation);
        const key=JSON.stringify([x,pattern,color,dashColor,i]);
        const previous=open.get(key);
        const run=previous&&previous.end===index&&!breaks.has(index)&&!boundaries.has(index)?previous:
          {start:index,end:index,x,pattern,color,dashColor};
        run.end++;
        next.set(key,run);
      }
    }
    for(const [key,run] of open)if(next.get(key)!==run)runs.push(run);
    open.clear();
    for(const [key,run] of next)open.set(key,run);
  }
  runs.push(...open.values());
  const paint=[];
  for(const {start,end,x,pattern,color='currentColor',dashColor} of runs){
    if(!Number.isFinite(x))continue;
    const y=breaks.get(start)?.start??rows[start].top;
    const bottom=breaks.get(end)?.end??rows[end-1].bottom;
    const height=bottom-y;
    const segments=dashedSegments(height,...pattern);
    const layers=segments.map(([offset,run])=>({top:y+offset,bottom:y+offset+run,color}));
    if(dashColor&&pattern[1]>0)layers.push({top:y,bottom:y+height,color:dashColor});
    for(const layer of layers)paint.push(ruleGradient(x+rect.left/zoom-originX,layer.top-originY,
      weight,layer.bottom-layer.top,layer.color));
  }
  return paint.join(',');
}

export function dashColumnRules(table,selector,zoom,metadata) {
  const wrapper=table.parentElement,origin=wrapper.getBoundingClientRect();
  const rows=[...table.rows].map(row=>{
    const rect=row.getBoundingClientRect();
    return {sourceIndex:row.rowIndex,top:rect.top/zoom,bottom:rect.bottom/zoom};
  });
  rows.at(-1).bottom+=parseFloat(getComputedStyle(wrapper).paddingBottom)||0;
  const paint=dashColumnPaint(table,zoom,metadata,rows,origin.left/zoom,origin.top/zoom);
  return paint?[selector+'{position:relative}'+selector+
    '::after{content:"";position:absolute;inset:0;pointer-events:none;background:'+paint+'}']:[];
}

export function dashRuleLayers(wrapper,selector,zoom) {
  const styles=[];
  const segments=pattern=>{
    const intervals=[];
    let span=0;
    for(const [index,size] of pattern.entries()){
      if(index%2===0&&size)intervals.push([span,size]);
      span+=size;
    }
    return {span,intervals,tail:pattern.length%2===0?pattern.at(-1):0};
  };
  for(const cell of wrapper.querySelectorAll(':scope > table > tbody > tr > [style*="--tex-dash-width"]')){
    const {horizontal,vertical,leader}=JSON.parse(cell.dataset.texDashRule);
    const x=segments(horizontal),y=segments(vertical);
    const paragraph=cell.querySelector(':scope > p');
    const width=paragraph.getBoundingClientRect().width/zoom;
    const usable=leader==='s'?width+x.tail:width;
    const count=leader===null?1:Math.min(4096,Math.floor(usable/x.span));
    const remainder=usable-count*x.span;
    const gap=leader==='x'||leader==='s'?remainder/(count+1):0;
    const start=leader==='c'?remainder/2:leader==='s'?gap-x.tail/2:gap;
    const layers=[];
    for(let copy=0;copy<count&&layers.length<4096;copy++){
      for(const [dx,w] of x.intervals)for(const [dy,h] of y.intervals){
        layers.push('linear-gradient(currentColor,currentColor) '+(start+copy*(x.span+gap)+dx+x.tail/2)+
          'px '+(dy+y.tail/2)+'px / '+w+'px '+h+'px no-repeat');
      }
    }
    if(layers.length){
      styles.push(selector+' > table > tbody > tr:nth-child('+(cell.parentElement.sectionRowIndex+1)+
        ') > :nth-child('+(cell.cellIndex+1)+'){--tex-dash-background:'+layers.join(',')+'}');
    }
  }
  return styles;
}

export function spanPanelRules(table,selector,zoom) {
  const styles=[];
  const tableStyle=getComputedStyle(table);
  const separation=tableStyle.getPropertyValue('--tabcolsep').trim();
  const tabcolsep=parseFloat(separation)*(separation.endsWith('pt')?96/72:1);
  const ex=parseFloat(tableStyle.getPropertyValue('--tex-booktabs-ex'));
  const em=parseFloat(tableStyle.fontSize);
  const length=value=>value===null?tabcolsep:typeof value==='number'?value:
    parseFloat(value)*(value.endsWith('ex')?ex:em);
  const padding=value=>value===undefined?tabcolsep:value.startsWith('calc(')?
    tabcolsep+Number(/\+ ([\d.]+)px/.exec(value)?.[1]??0):parseFloat(value);
  for(const cell of table.querySelectorAll('[data-tex-span-panels]')){
    if(cell.closest('table')!==table)continue;
    const {column,columns,panels}=JSON.parse(cell.dataset.texSpanPanels);
    const row=cell.parentElement,rect=cell.getBoundingClientRect();
    if(!rect.width)continue;
    const full=[...table.rows].find(row=>row.cells.length===columns&&
      [...row.cells].every(cell=>cell.colSpan===1&&cell.getBoundingClientRect().width>0));
    const edge=index=>index===column?rect.left:index===column+cell.colSpan?rect.right:
      full?.cells[index]?.getBoundingClientRect().left;
    const boxes=panels.flatMap(panel=>{
      const origin=table.rows[panel.row];
      if(!origin)return [];
      const left=edge(panel.column),right=edge(panel.column+panel.span);
      if(left===undefined||right===undefined)return [];
      const box=origin.getBoundingClientRect();
      const style=getComputedStyle(origin);
      const property=name=>parseFloat(style.getPropertyValue(name))||0;
      const before=property('--tex-table-rule-space')+property('--tex-table-rule-top');
      const after=property('--tex-table-rule-bottom');
      const x=(left-rect.left)/zoom+padding(panel.paddingLeft)-length(panel.left);
      const y=(box.top-rect.top)/zoom+before;
      const width=(right-rect.left)/zoom-padding(panel.paddingRight)+length(panel.right)-x;
      const height=box.height/zoom-before-after;
      return width>0&&height>0?[{x,y,width,height,color:panel.color}]:[];
    });
    if(!boxes.length)continue;
    const start=Math.min(...boxes.map(box=>box.x));
    const width=Math.max(...boxes.map(box=>box.x+box.width))-start;
    const layers=boxes.toReversed().map(({x,y,width,height,color})=>
      'linear-gradient('+color+','+color+') '+(x-start)+'px '+y+'px / '+width+'px '+height+'px no-repeat');
    styles.push(selector+' > table > tbody > tr:nth-child('+(row.sectionRowIndex+1)+') > :nth-child('+(cell.cellIndex+1)+
      '){--tex-span-panel-left:'+start+'px;--tex-span-panel-width:'+width+'px;--tex-span-panels:'+layers.join(',')+'}');
  }
  return styles;
}

const texPoint=96/72.27;

export function measureDiagonalCells(editable,zoom,inkMetrics) {
  const measurements=new Map(),range=document.createRange();
  for(const cell of editable.querySelectorAll('[data-tex-diagonal]')){
    const {diagonal:box,gaps}=JSON.parse(cell.dataset.texCellBox);
    const paragraphs=[...cell.querySelectorAll(':scope > p')];
    const style=getComputedStyle(cell),font=parseFloat(style.fontSize),baseline=parseFloat(style.lineHeight);
    const tableStyle=getComputedStyle(cell.closest('table'));
    const declaredSep=tableStyle.getPropertyValue('--tabcolsep').trim();
    const sep=declaredSep.endsWith('pt')?parseFloat(declaredSep)*4/3:
      (parseFloat(declaredSep)||0);
    const axis=font/4;
    const size=(value,fallback=0)=>value===null||value===undefined?fallback:typeof value==='number'?value:
      parseFloat(value)*(value.endsWith('line')?baseline:value.endsWith('ex')?font*.431:font);
    const left=size(box.left,sep),right=size(box.right,sep);
    const outerLeft=size(box.outerLeft,-sep),outerRight=size(box.outerRight,-sep);
    const descending=box.dir==='NW'||box.dir==='SE';
    const middleLeft=box.dir==='NW'||box.dir==='SW';
    const parts=[];
    let index=0;
    for(const [label,count] of box.counts.entries()){
      const onLeft=label===0||label===1&&box.counts.length===3&&middleLeft;
      const bottom=label===0?descending:label===box.counts.length-1?!descending:box.dir.startsWith('S');
      const lines=paragraphs.slice(index,index+count).map((paragraph,local)=>{
        range.selectNodeContents(paragraph);
        const metrics=inkMetrics(paragraph.textContent,getComputedStyle(paragraph));
        return {width:range.getBoundingClientRect().width/zoom,ascent:metrics?.a??0,depth:metrics?.d??0,
          gap:size(gaps[index+local]),baseline:.7*baseline-lineBoxAscent(paragraph)};
      });
      const width=Math.max(...lines.map(line=>line.width))+(onLeft?left:right);
      let height=lines.length*baseline+lines.reduce((sum,line)=>sum+line.gap,0);
      let offset=0;
      if(box.legacy){
        // shortstack uses a 3pt line gap. Its last baseline is then
        // surrounded by the ordinary strut before the two boxes are stacked.
        const descent=Math.max(.3*baseline,lines.at(-1).depth);
        let above=0;
        for(const [i,line] of lines.entries()){
          above+=line.ascent+(i===lines.length-1?0:line.depth+3*texPoint+line.gap);
        }
        height=Math.max(.7*baseline,above)+descent;
        offset=Math.max(0,.7*baseline-above);
      }
      parts.push({onLeft,bottom,lines,width,height,offset});
      index+=count;
    }
    const a=parts[0],b=parts.at(-1),m=parts.length===3?parts[1]:null;
    let width=size(box.width),height=size(box.height);
    if(box.widthInsets)width+=size(box.widthInsets[0],sep)+size(box.widthInsets[1],sep);
    if(box.legacy){
      const requested=Math.max(width,a.width+b.width-outerLeft-outerRight);
      height=a.height+b.height;
      const steps=Math.ceil(requested/height);
      if(steps>6){width=requested;height=requested/6;}
      else width=height*Math.max(1,steps);
    }else if(!m){
      if(!width)width=2*Math.max(a.width,b.width)+left+right;
      if(!height)height=a.height+b.height;
    }else{
      const s=b.width+m.width,t=a.height+m.height;
      const u=a.width*m.height-m.width*b.height,v=s*t-a.width*b.height;
      const root=Math.sqrt((u+v)**2+4*a.width*(t-b.height)*(m.width*(b.height-m.height)-b.width*m.height));
      if(!width){
        const result=(u+v+root)/(2*(t-b.height));
        width=t>b.height&&result>0?result:2*(Math.max(a.width,b.width)+m.width);
      }
      if(!height){
        const result=(u-v-root)/(2*(a.width-s));
        height=a.width<s&&result>0?result:2*(Math.max(a.height,b.height)+m.height);
      }
    }
    if(!(width>0&&height>0))continue;
    const lines=m?{
      NW:[[0,m.height,width,height],[m.width,0,width,height]],
      NE:[[0,height,width-m.width,0],[0,height,width,m.height]],
      SW:[[0,height-m.height,width,0],[m.width,height,width,0]],
      SE:[[0,0,width-m.width,height],[0,0,width,height-m.height]],
    }[box.dir]:[[0,descending?0:height,width,descending?height:0]];
    const contentWidth=Math.max(0,width+outerLeft+outerRight);
    measurements.set(cell,{box,parts,width,height,lines,contentWidth,outerLeft,left,right,
      baseline,ascent:height/2+axis,depth:height/2-axis,stroke:size(box.stroke,.4*texPoint),
      ink:box.ink??style.color});
  }
  return measurements;
}

export function diagonalWidthRules(table,selector,measurements) {
  return [...table.rows].flatMap(row=>[...row.cells].flatMap(cell=>{
    const measured=measurements.get(cell);
    if(!measured)return [];
    const target=selector+' > table > tbody > tr:nth-child('+(row.sectionRowIndex+1)+') > :nth-child('+(cell.cellIndex+1)+')';
    return [target+'{--tex-diagonal-width:'+measured.contentWidth+'px}'];
  }));
}

function diagonalCellRules(metric,selector,top){
  const {box,parts,width,height,lines,contentWidth,outerLeft,left,right,baseline,stroke,ink}=metric;
  const color=/^(?:#[0-9a-f]{6}|rgba?\([\d., %]+\))$/i.test(ink)?ink:'#000000';
  const shape=lines.map(([x1,y1,x2,y2])=>'<path d="M'+x1+' '+y1+'L'+x2+' '+y2+'"/>').join('');
  const image='<svg xmlns="http://www.w3.org/2000/svg" width="'+(width+stroke)+'" height="'+(height+stroke)+
    '"><g transform="translate('+stroke/2+' '+stroke/2+')" fill="none" stroke="'+color+'" stroke-width="'+stroke+
    '" stroke-linecap="square">'+shape+'</g></svg>';
  const style=getComputedStyle(metric.cell);
  const paddingLeft=parseFloat(style.paddingLeft),paddingRight=parseFloat(style.paddingRight);
  const align=style.textAlign;
  const horizontal=align==='right'||align==='end'?'calc(100% - '+(paddingRight+contentWidth)+'px)':
    align==='center'?'calc(50% + '+((paddingLeft-paddingRight-contentWidth)/2)+'px)':paddingLeft+'px';
  const offset=x=>'calc('+horizontal+' + '+(outerLeft+x)+'px)';
  const y='calc('+top+'px + var(--tex-table-rule-space,0px) + var(--tex-table-rule-top,0px))';
  const rules=[selector+'{height:'+height+'px;--tex-diagonal-image:url("data:image/svg+xml,'+encodeURIComponent(image)+
    '");--tex-diagonal-image-width:'+(width+stroke)+'px;--tex-diagonal-image-height:'+(height+stroke)+'px}'];
  let index=0;
  for(const part of parts){
    let down=(part.bottom?height-part.height:0)+part.offset;
    for(const line of part.lines){
      const x=part.onLeft?left:width-right-line.width;
      const ascent=box.legacy?line.ascent:.7*baseline;
      const baselineCorrection=line.baseline+ascent-.7*baseline;
      rules.push(selector+' > p:nth-child('+(++index)+'){position:absolute;top:calc('+y+' + '+
        (down+baselineCorrection)+'px);left:'+offset(x)+';min-width:0;margin:0;text-align:left'+
        (index===1?';--tex-diagonal-image-x:'+(-x-stroke/2)+'px;--tex-diagonal-image-y:'+
        (-down-baselineCorrection-stroke/2)+'px':'')+'}');
      down+=box.legacy?line.ascent+line.depth+3*texPoint+line.gap:baseline+line.gap;
    }
  }
  return rules;
}

export function cellBoxRules(table,selector,zoom,inkMetrics,diagonals) {
  const rules=[],range=document.createRange();
  const metadata=table.lineaeStandardTable??table.lineaeLongtable;
  const tabls=metadata?.tabls;
  const hlines=new Map(tabls?metadata.rules.filter(rule=>rule.name==='hline').map(rule=>[rule.boundary,rule]):[]);
  const visualRules=[];
  const tableRect=table.getBoundingClientRect();
  const wrapperRect=table.parentElement.getBoundingClientRect();
  let added=0;
  const measureInk=(paragraph)=> {
    const text=[...paragraph.childNodes].filter(node=>node.nodeType===Node.TEXT_NODE).map(node=>node.textContent).join('');
    const ink=inkMetrics(text,getComputedStyle(paragraph));
    let ascent=ink?.a??0,depth=ink?.d??0;
    for(const field of paragraph.querySelectorAll('math-field')){
      const root=field.shadowRoot?.querySelector('.ML__base');
      if(!root)continue;
      const probe=document.createElement('i');
      probe.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
      root.append(probe);
      const glyphs=[...root.querySelectorAll('.ML__mathit,.ML__cmr,.ML__mathsym,.ML__text')].flatMap(glyph=>{
        if(glyph.childElementCount||!glyph.textContent)return [];
        const marker=probe.cloneNode();
        glyph.append(marker);
        return [{glyph,marker}];
      });
      const base=probe.getBoundingClientRect().top;
      for(const {glyph,marker} of glyphs){
        const ink=inkMetrics(glyph.textContent,getComputedStyle(glyph));
        if(!ink)continue;
        const shift=(base-marker.getBoundingClientRect().top)/zoom;
        ascent=Math.max(ascent,shift+ink.a);
        depth=Math.max(depth,ink.d-shift);
      }
      for(const {marker} of glyphs)marker.remove();
      probe.remove();
    }
    return {ascent,depth};
  };
  const paintRule=(rule,y)=>{
    const left=(tableRect.left-wrapperRect.left)/zoom;
    visualRules.push('linear-gradient('+(rule.color??'currentColor')+','+(rule.color??'currentColor')+') '+
      left+'px '+(y-rule.thickness/2)+'px / '+tableRect.width/zoom+'px '+rule.thickness+'px no-repeat');
  };
  for(const row of table.rows){
    if(!tabls&&!row.querySelector('[data-tex-cell-box],[data-tex-bigstrut]'))continue;
    const rowSelector=selector+' > table > tbody > tr:nth-child('+(row.sectionRowIndex+1)+')';
    const cells=[...row.cells].map(cell=>{
      const paragraphs=[...cell.querySelectorAll(':scope > p')];
      const first=paragraphs[0],last=paragraphs.at(-1);
      const baseline=parseFloat(getComputedStyle(cell).lineHeight);
      const strut=cell.dataset.texBigstrut?JSON.parse(cell.dataset.texBigstrut):null;
      const box=cell.dataset.texCellBox?JSON.parse(cell.dataset.texCellBox):null;
      const diagonal=diagonals?.get(cell);
      if(diagonal)return {...diagonal,cell,diagonal:true,top:strut?.top??0,bottom:strut?.bottom??0};
      const contentHeight=paragraphs.reduce((sum,p)=>sum+p.getBoundingClientRect().height/zoom,0);
      if(!box){
        let ascent=first&&tabls?lineBoxAscent(first)+(parseFloat(getComputedStyle(first).top)||0):.7*baseline;
        if(first&&cell.dataset.texCollectBox==='fbox'){
          const frame=getComputedStyle(first);
          ascent+=parseFloat(frame.paddingTop)+parseFloat(frame.borderTopWidth);
        }
        const painted=tabls&&first?measureInk(first):null;
        const depth=Math.max(.3*baseline,contentHeight-ascent);
        return {cell,ascent,depth,top:strut?.top??0,bottom:strut?.bottom??0,
          tablsAscent:painted?Math.max(.7*baseline-tabls.lines/2,painted.ascent)+tabls.lines/2:ascent,
          tablsDepth:painted?Math.max(.3*baseline-tabls.lines/2,painted.depth)+tabls.lines/2:depth};
      }
      const firstBaseline=.7*parseFloat(getComputedStyle(first).lineHeight);
      const lastDepth=.3*parseFloat(getComputedStyle(last).lineHeight);
      const width=box.width??Math.max(...paragraphs.map(paragraph=>{
        if(box.angle)return paragraph.getBoundingClientRect().width/zoom;
        range.selectNodeContents(paragraph);
        return range.getBoundingClientRect().width/zoom;
      }));
      const height=contentHeight+box.gaps.reduce((sum,gap)=>sum+gap,0);
      const axis=parseFloat(getComputedStyle(first).fontSize)/4;
      if(box.angle){
        // The rotating form is a centered footnote-size thead with an empty
        // first row, a -.65 baseline skip, and a strut depth on the turned row.
        const baseline=parseFloat(getComputedStyle(first).lineHeight);
        const rotatedHeight=width+.65*baseline;
        return {cell,box,paragraphs,width,height,rotatedHeight,beforeTurn:.35*baseline,
          ascent:rotatedHeight/2+axis,depth:rotatedHeight/2-axis,top:box.top,bottom:box.bottom};
      }
      const ascent=box.vertical==='t'?firstBaseline:box.vertical==='b'?height-lastDepth:height/2+axis;
      return {cell,box,paragraphs,width,height,ascent,depth:height-ascent,
        top:box.top+(strut?.top??0),bottom:box.bottom+(strut?.bottom??0)};
    });
    const above=hlines.get(row.rowIndex),below=hlines.get(row.rowIndex+1);
    const ascent=Math.max(...cells.map(cell=>(cell.tablsAscent??cell.ascent)+cell.top))+
      (above?Math.max(0,tabls.rules+above.thickness/2+above.below):0);
    const depth=Math.max(...cells.map(cell=>(cell.tablsDepth??cell.depth)+cell.bottom))+
      (below?Math.max(0,tabls.rules+below.thickness/2):0);
    if(tabls){
      const rect=row.getBoundingClientRect();
      if(above)paintRule(above,(rect.top-wrapperRect.top)/zoom+added);
      added+=ascent+depth-rect.height/zoom;
    }
    rules.push(rowSelector+'{--tex-table-row-ascent:'+ascent+'px}');
    for(const metric of cells){
      const {cell,box,paragraphs}=metric;
      const cellSelector=rowSelector+' > :nth-child('+(cell.cellIndex+1)+')';
      const top=Math.max(0,ascent-metric.ascent),bottom=Math.max(0,depth-metric.depth);
      rules.push(cellSelector+'{vertical-align:top!important;padding-top:calc('+top+
        'px + var(--tex-table-rule-space,0px) + var(--tex-table-rule-top,0px));padding-bottom:calc('+
        bottom+'px + var(--tex-table-rule-bottom,0px))'+(box?.angle?';width:'+metric.height+'px':'')+'}');
      if(metric.diagonal){
        rules.push(...diagonalCellRules(metric,cellSelector,top));
        continue;
      }
      if(!box)continue;
      rules.push(cellSelector+'{--tex-cellbox-natural-width:'+metric.width+'px}');
      let down=0;
      const style=getComputedStyle(cell);
      const sideDifference=parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
      for(const [index,paragraph] of paragraphs.entries()){
        const ascent=.7*parseFloat(getComputedStyle(paragraph).lineHeight);
        const offset=ascent-lineBoxAscent(paragraph);
        const anchor=cellSelector+' > p:nth-child('+(index+1)+')';
        if(box.angle){
          const x=(sideDifference-metric.height)/2+down+offset;
          rules.push(anchor+'{position:absolute;top:'+ (top+metric.beforeTurn+metric.width)+
            'px;left:calc(50% + '+x+'px);transform-origin:top left;transform:rotate(-90deg);margin:0;width:'+metric.width+'px}');
          down+=paragraph.getBoundingClientRect().height/zoom+box.gaps[index];
        }else rules.push(anchor+'{position:relative;top:'+offset+'px;margin-block-end:'+box.gaps[index]+'px}');
      }
      if(box.angle)rules.push(cellSelector+'{height:'+metric.rotatedHeight+'px}');
    }
  }
  const final=hlines.get(table.rows.length);
  if(final)paintRule(final,(tableRect.bottom-wrapperRect.top)/zoom+added);
  if(visualRules.length)rules.push(selector+'{position:relative}'+selector+
    '::after{content:"";position:absolute;inset:0;pointer-events:none;background:'+visualRules.join(',')+'}');
  return rules;
}
