import {Extension} from '@tiptap/core';

function read(element,key) {
  try{return JSON.parse(element.getAttribute(key));}catch{return null;}
}
function cellCSS(style) {
  const css=[];
  for(const [key,value] of Object.entries(style??{})) {
    if(key==='xWeight'){
      if(Number.isFinite(value)&&value>0)css.push('--tabularx-x-weight:'+value);
      continue;
    }
    if(key==='multirow'){
      if(Number.isFinite(value?.width)&&value.width>=0)css.push('--tex-multirow-width:'+value.width+'px');
      continue;
    }
    if(key==='dashRule'){
      const sum=values=>Array.isArray(values)&&values.every(Number.isFinite)?values.reduce((total,item)=>total+item,0):0;
      if(value.leader===null||value.retained){
        css.push('--tex-dash-width:'+(value.leader!==null?'100%':sum(value.horizontal)+'px'),
          '--tex-dash-height:'+sum(value.vertical)+'px','--tex-dash-raise:'+value.raise+'px');
      }
      continue;
    }
    if(key==='arrayEdges'){
      const weight=.4*96/72.27+'px',zero='0px';
      const width=edge=>Number.isFinite(edge)?Math.max(0,edge)+'px':edge?weight:zero;
      css.push('--tex-array-left:'+width(value.left),'--tex-array-right:'+width(value.right));
      if(value.paint===false)css.push('--tex-array-ink:transparent');
      if(/^#[\da-f]{6}$/i.test(value.color??''))css.push('--tex-array-ink:'+value.color);
      continue;
    }
    if(key==='colorPanel'){
      const length=width=>Number.isFinite(width)&&width>=0?width+'px':
        /^(?:\d+(?:\.\d*)?|\.\d+)(?:em|ex)$/.test(width)?width:'var(--tabcolsep)';
      css.push('--tex-panel-left:'+length(value.left),'--tex-panel-right:'+length(value.right));
      continue;
    }
    if(key==='cellBox'){
      if(Number.isFinite(value.width)&&value.width>0)css.push('--tex-cellbox-width:'+value.width+'px');
      if(['left','right','center'].includes(value.align))css.push('--tex-cellbox-align:'+value.align);
      continue;
    }
    if(key==='niceBlock'){
      if(/^#[\da-f]{6}$/i.test(value.color??''))css.push('--nice-block-ink:'+value.color);
      continue;
    }
    const valid=key==='verticalAlign'?['baseline','top','middle','bottom'].includes(value)
      :key==='backgroundColor'?/^#[\da-f]{6}$/i.test(value)
      :key==='fontWeight'?['400','700'].includes(value)
      :key==='fontStyle'?['normal','italic'].includes(value)
      :key==='width'?/^(?:\d+(?:\.\d+)?|\.\d+)(?:%|px|pt|cm|mm|in|em|ex)$/.test(value)
      :['paddingLeft','paddingRight'].includes(key)?/^(?:\d+(?:\.\d+)?px|calc\(var\(--tabcolsep\) \+ \d+(?:\.\d+)?px\))$/.test(value)
      :/^border(Top|Bottom|Left|Right)$/.test(key)&&/^(?:\d+(?:\.\d+)?|\.\d+)(?:px|pt|em) (?:solid|dashed|dotted) (?:currentColor|black|white|red|blue|green|gray|#[\da-f]{6})$/i.test(value);
    // Inherited table fonts are layout, not inline marks. Direct font-weight
    // styles would be consumed as bold marks by ProseMirror's HTML parser.
    if(valid){
      const property=key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
      if(key==='backgroundColor'&&style.spanPanels)continue;
      if(key==='backgroundColor'&&style.colorPanel)css.push('--tex-panel-fill:'+value);
      else if(key.startsWith('font'))css.push('--tblr-'+property+':'+value);
      else if(key.startsWith('padding')&&(style.colorPanel||style.arrayEdges)){
        css.push('--tex-array-'+property+':'+value);
        if(!style.arrayEdges)css.push(property+':'+value);
      }else css.push(property+':'+value);
    }
  }
  return css.join(';');
}

// Extend existing Table/Cell nodes without replacing their schema or node views.
export const TblrSource=Extension.create({
  name:'tblrSource',
  addGlobalAttributes(){return [{types:['tableRow'],attributes:{longtableRow:{
    default:null,
    parseHTML:element=>read(element,'data-longtable-row'),
    renderHTML:({longtableRow})=>longtableRow?{'data-longtable-row':JSON.stringify(longtableRow),
      ...(longtableRow.kill&&{'data-longtable-kill':''}),
      ...(longtableRow.caption!==undefined&&{'data-longtable-caption':'',contenteditable:'false'}),
      ...(longtableRow.noBreak&&{'data-longtable-keep-next':''})}:{},
  }}},{types:['table'],attributes:{tblr:{
    default:null,
    parseHTML:element=>read(element,'data-tblr-source'),
    renderHTML:({tblr})=>tblr?{'data-tblr':'','data-tblr-source':JSON.stringify(tblr)}:{},
  },threeparttable:{
    default:null,
    parseHTML:element=>read(element,'data-threeparttable-source'),
    renderHTML:({threeparttable})=>threeparttable?{'data-threeparttable-source':JSON.stringify(threeparttable)}:{},
  }}},{types:['tableCell','tableHeader'],attributes:{
    spanTemplate:{default:null,parseHTML:()=>null,
      renderHTML:({spanTemplate})=>spanTemplate?.verticalRules!=null?{'data-span-rules':spanTemplate.verticalRules}:{}},
    tblrStyle:{
    default:null,
    parseHTML:element=>read(element,'data-tblr-style'),
    renderHTML:({tblrStyle})=>tblrStyle?{'data-tblr-style':JSON.stringify(tblrStyle),style:cellCSS(tblrStyle),
      ...(tblrStyle.multirow&&{'data-tex-multirow':JSON.stringify(tblrStyle.multirow)}),
      ...(tblrStyle.spanPanels&&{'data-tex-span-panels':JSON.stringify(tblrStyle.spanPanels)}),
      ...(tblrStyle.niceBlock&&{'data-nice-block':tblrStyle.niceBlock.vertical,
        ...(tblrStyle.niceBlock.overlay&&{'data-nice-block-overlay':''})}),
      ...(tblrStyle.niceDots&&{contenteditable:'false'}),
      ...(tblrStyle.cellBox&&{'data-tex-cell-box':JSON.stringify(tblrStyle.cellBox),
        'data-tex-cell-box-align':tblrStyle.cellBox.align,
        ...(tblrStyle.cellBox.diagonal&&{'data-tex-diagonal':''}),
        ...(tblrStyle.cellBox.angle&&{'data-tex-cell-box-rotated':''}),
        ...(tblrStyle.cellBox.trailingAt&&{'data-tex-cell-box-at':''}),
        ...(tblrStyle.cellBox.font&&{'data-tex-cell-box-font':tblrStyle.cellBox.font})}),
      ...(tblrStyle.collectBox&&{'data-tex-collect-box':tblrStyle.collectBox.macro}),
      ...(tblrStyle.bigstrut&&{'data-tex-bigstrut':JSON.stringify(tblrStyle.bigstrut)}),
      ...(tblrStyle.dashRule&&{'data-tex-dash-rule':JSON.stringify(tblrStyle.dashRule),contenteditable:'false'})}:{},
  }}}];},
});
