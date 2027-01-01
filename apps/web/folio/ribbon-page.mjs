import {geometryPass} from './settings.mjs';
import {minimalChange} from '../src/editor/source-eol.mjs';
import {readPageSetup,writePageSetup,MARGIN_PRESETS,xeLengthSp,pageMetrics} from '../latex/geometry.mjs';
import {classMatch,readGlobalColumns,writeGlobalColumns} from '../latex/columns.mjs';
import {readMulticolumnConfiguration,writeColumnLength} from '../latex/multicols.mjs';
import {packageDeclarations} from '../latex/packages.mjs';
import {documentOpening,staticCommands} from '../latex/source-structure.mjs';

const engine='lualatex';
const sides=['top','right','bottom','left'];
const openings=new Set(['article','report','book','ctexart','ctexrep','ctexbook','amsart','amsbook','amsproc']);

function read(preamble){
  if(!openings.has(classMatch(preamble)?.name.trim())||
      documentOpening(preamble)!==preamble.length-'\\begin{document}'.length)return null;
  const tokens=[...staticCommands(preamble)];
  const commands=tokens.map(t=>t.value);
  if(commands.filter(name=>name==='\\documentclass').length!==1)return null;
  // A child or a conditional package load cannot own a new geometry command.
  const geometry=packageDeclarations(preamble,{includeLoadInputs:true}).filter(p=>p.name==='geometry');
  if(geometryPass(preamble,geometry)||geometry.some(p=>p.opaque||p.scope!=='document'||!tokens.some(t=>t.index===p.from))||
     commands.includes('\\geometry')&&!geometry.some(p=>!p.passOptions))return null;
  const {paper,orientation,margins,margin}=readPageSetup(preamble,engine);
  const preset=Object.keys(MARGIN_PRESETS).find(k=>MARGIN_PRESETS[k]===margin)??'custom';
  const {px}=readMulticolumnConfiguration(preamble);
  const pt=key=>String(Math.round(px[key]*72.27/96*100)/100);
  return {paper,orientation,preset,...margins,columns:String(readGlobalColumns(preamble,engine)),
    columnsep:pt('columnsep'),columnseprule:pt('columnseprule')};
}

// The host compares state fields by identity. Reuse the same values through
// body edits, and never publish preamble text as part of the toolbar state.
let previous,settings;
export function pageControls(m){
  if(!m.doc.from||m.doc.inherited||Math.min(m.selection.anchor,m.selection.head)<m.doc.from)return null;
  const preamble=m.source.slice(0,m.doc.from);
  if(previous!==preamble){
    settings=Object.freeze(read(preamble));
    previous=preamble;
  }
  return settings;
}

export function pageEdit(m,{field,value}={}){
  const current=pageControls(m);
  if(!current)return;
  if(field!=='layout'){
    if(typeof value!=='string'||!Object.hasOwn(current,field))return;
    value=value.trim();
  }
  if(current[field]===value)return;
  const before=m.source.slice(0,m.doc.from);
  let after;
  if(field==='columns'){
    if(!['1','2'].includes(value))return;
    after=writeGlobalColumns(before,Number(value),engine);
  }else if(field==='columnsep'||field==='columnseprule'){
    if(!/^(?:\d+\.?\d*|\.\d+)$/.test(value)||Number(value)>(field==='columnsep'?72:5))return;
    // A tiny positive value can become 1e-7pt during serialization.
    if(/[1-9]/.test(value)&&!xeLengthSp(value+'pt'))return;
    after=writeColumnLength(before,field,Number(value));
  }else{
    const setup=readPageSetup(before,engine);
    if(field==='layout'){
      // A settings submission is one document edit, even if all four
      // margins and both page attributes changed together.
      if(!['a3','a4','a5','letter','legal',setup.paper].includes(value?.paper)||
          !['portrait','landscape'].includes(value.orientation)||
          !sides.every(side=>/^(?:\d+\.?\d*|\.\d+)(?:mm|cm|in|pt)$/.test(value.margins?.[side])))return;
      if(setup.paper!==value.paper)delete setup.customSize;
      setup.paper=value.paper;
      setup.orientation=value.orientation;
      for(const side of sides)setup.margins[side]=value.margins[side];
    }else if(field==='paper'&&['a4','a5','letter','legal'].includes(value)){
      setup.paper=value;
      delete setup.customSize;
    }
    else if(field==='orientation'&&['portrait','landscape'].includes(value))setup.orientation=value;
    else if(field==='preset'&&Object.hasOwn(MARGIN_PRESETS,value)){
      for(const side of sides)setup.margins[side]=MARGIN_PRESETS[value];
    }else if(sides.includes(field)&&/^(?:\d+\.?\d*|\.\d+)(?:mm|cm|in|pt)$/.test(value)){
      setup.margins[field]=value;
    }else return;
    const {width,height,margins}=pageMetrics(setup);
    if(sides.some(side=>xeLengthSp(margins[side])==null)||
        xeLengthSp(margins.left)+xeLengthSp(margins.right)>=xeLengthSp(width)||
        xeLengthSp(margins.top)+xeLengthSp(margins.bottom)>=xeLengthSp(height))return;
    after=writePageSetup(before,setup,engine);
    // Loading geometry for the first time resets implicit class margins.
    // Retain the unedited sides in the same package declaration.
    if(sides.includes(field)&&!packageDeclarations(before).some(p=>p.name==='geometry')){
      const load=packageDeclarations(after).find(p=>p.name==='geometry');
      if(load?.optionsFrom!=null){
        const preserved=sides.filter(side=>side!==field).map(side=>side+'='+margins[side]).join(',');
        after=after.slice(0,load.optionsFrom)+preserved+','+after.slice(load.optionsFrom);
      }
    }
  }
  if(before===after)return;
  if(readGlobalColumns(after,engine)===2){
    const {width,margins}=pageMetrics(readPageSetup(after,engine));
    const gap=readMulticolumnConfiguration(after).px.columnsep*72.27/96*65536;
    if(xeLengthSp(width)-xeLengthSp(margins.left)-xeLengthSp(margins.right)<=Math.round(gap))return;
  }
  const delta=after.length-before.length;
  const {anchor,head}=m.selection;
  return {edits:minimalChange(before,after),next:{anchor:anchor+delta,head:head+delta},preserveSourcePosition:true};
}
