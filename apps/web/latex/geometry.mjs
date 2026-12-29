import {classDeclaration} from './counter-profile.mjs';
import {eolAt} from './eol.mjs';
import {packageDeclarations,readOptionList} from './packages.mjs';
import {documentOpening,groupEnd,staticCommands} from './source-structure.mjs';
import {classPageRegisters} from './typearea.mjs';
import {examClassProfile} from './exam-class.mjs';

export const PAGE_PAPERS = Object.freeze({
  a3: { width: '297mm', height: '420mm' },
  a4: { width: '210mm', height: '297mm' },
  a5: { width: '148mm', height: '210mm' },
  letter: { width: '8.5in', height: '11in' },
  legal: { width: '8.5in', height: '14in' },
});

// Physical sheet and logical layout are independent in geometry. Keep
// imported formats out of the editor's small set of new-document presets.
const geometryPapers = new Map(Object.entries(PAGE_PAPERS).map(([key,size])=>[key+'paper',size]));
for(const [prefix,edges] of Object.entries({
  a:[1189,841,594,420,297,210,148,105],
  b:[1414,1000,707,500,353,250,176,125],
  c:[1297,917,648,458,324,229,162,114],
  jis:[1456,1030,728,515,364,257,182,128],
})){
  for(let i=0;i<7;i++){
    const key=prefix==='jis'?'b'+i+'j':prefix+i+'paper';
    geometryPapers.set(key,{width:edges[i+1]+'mm',height:edges[i]+'mm'});
  }
}
for(const [index,[w,h]] of [[8.5,11],[11,17],[17,22],[22,34],[34,44]].entries())
  geometryPapers.set('ansi'+'abcde'[index]+'paper',{width:w+'in',height:h+'in'});
geometryPapers.set('executivepaper',{width:'7.25in',height:'10.5in'});
geometryPapers.set('screen',{width:'225mm',height:'180mm'});

export const MARGIN_PRESETS = Object.freeze({
  normal: '2.2cm',
  narrow: '1.27cm',
  wide: '2.54cm',
});

const SIDES = ['top', 'right', 'bottom', 'left'];
const FALLBACK_MARGIN = MARGIN_PRESETS.normal;
const NATIVE_MARGINS = Object.freeze({
  // Standard 10 pt article.cls dimensions, converted from TeX points
  // (72.27 pt/in) to physical millimetres. These are intentionally not the
  // geometry package defaults: XeLaTeX uses the class layout when geometry is
  // absent.
  letter: Object.freeze({ top: '44.027mm', right: '47.456mm', bottom: '42.070mm', left: '47.191mm' }),
  a4: Object.freeze({ top: '44.379mm', right: '44.719mm', bottom: '42.448mm', left: '44.027mm' }),
  a5: Object.freeze({ top: '45.082mm', right: '25.597mm', bottom: '43.313mm', left: '25.400mm' }),
  legal: Object.freeze({ top: '44.379mm', right: '47.456mm', bottom: '42.003mm', left: '47.191mm' }),
});
// amsclass \calclayout: 30pc text block centred on the paper, with the 8pt+14pt
// head space taken out of textheight. Physical values come from the same TeX
// point dimensions as the gate above.
const AMS_NATIVE_MARGINS = Object.freeze({
  letter: Object.freeze({ top: '40.940mm', right: '44.691mm', bottom: '33.208mm', left: '44.691mm' }),
  a4: Object.freeze({ top: '41.305mm', right: '41.737mm', bottom: '33.573mm', left: '41.737mm' }),
});

// pdfLaTeX with Computer Modern (T1 encoding) uses the same article.cls layout
// as XeLaTeX with Latin Modern. The TeX point dimensions are identical; the
// rendering difference is purely in the font metrics (Computer Modern vs Latin
// Modern). We reuse the same native margins but apply a different font stack.
const PDFLATEX_NATIVE_MARGINS = NATIVE_MARGINS;

// geometry.sty defaults: hscale = vscale = 0.7, hratio = 1:1,
// vratio = 2:3 (top:bottom). The resulting body margins are 15% of the
// paper width on each side and 12%/18% of the paper height at top/bottom.
// These are the values XeLaTeX produces for \usepackage{geometry} with no
// margin-related options.
function geometryDefaultMargins(size, orientation) {
  const number = value => parseFloat(value)*({mm:1,cm:10,in:25.4,pt:25.4/72.27}[value.match(/[a-z]+$/)[0]]);
  const width = number(orientation === 'landscape' ? size.height : size.width);
  const height = number(orientation === 'landscape' ? size.width : size.height);
  const side = (width * 0.15).toFixed(3) + 'mm';
  return Object.freeze({
    top: (height * 0.12).toFixed(3) + 'mm',
    right: side,
    bottom: (height * 0.18).toFixed(3) + 'mm',
    left: side,
  });
}
export const DEFAULT_PAGE_SETUP = Object.freeze({
  paper: 'letter',
  orientation: 'portrait',
  margin: 'custom',
  margins: NATIVE_MARGINS.letter,
});

function normalizeMargin(value) {
  const text = String(value ?? '').trim();
  if (/^\d*(?:\.\d+)?(?:sp|bp|pc|dd|cc)$/.test(text)) {
    const amount=xeLengthSp(text);
    if(amount!==null)return (amount/SP*25.4/72.27).toFixed(3)+'mm';
  }
  return /^(?:\d+(?:\.\d*)?|\.\d+)(?:mm|cm|in|pt)$/.test(text) ? text : FALLBACK_MARGIN;
}

function normalizedMargins(setup) {
  const uniform = setup.margin === undefined ? undefined : normalizeMargin(setup.margin);
  const source = setup.margins ?? {};
  return Object.fromEntries(SIDES.map(side => [side, normalizeMargin(source[side] ?? uniform)]));
}

function commonMargin(margins) {
  return SIDES.every(side => margins[side] === margins.top) ? margins.top : 'custom';
}

function readBraceGroup(text, start) {
  if (text[start] !== '{') return null;
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === '{') depth++;
    else if (text[index] === '}' && --depth === 0) return { value: text.slice(start + 1, index), start: start + 1, end: index + 1 };
  }
  return null;
}

// geometry.sty also accepts a runtime \geometry{...} command, which overrides
// package options. Return the last one in the preamble.
function geometryCommand(preamble) {
  let found = null;
  for (const match of preamble.matchAll(/\\geometry(?![A-Za-z])\s*/g)) {
    const group = readBraceGroup(preamble, match.index + match[0].length);
    if (group) found = { ...group, commandStart: match.index };
  }
  return found;
}

// Keep package-load options and later setup commands in source order. A
// conditional or macro-valued declaration stays in Source until TeX evaluates it.
function geometryInputs(preamble) {
  const records=packageDeclarations(preamble,{includeLoadInputs:true}).filter(record=>record.name==='geometry');
  const packages=records.filter(record=>!record.passOptions);
  const inputs=packages.filter(record=>!record.opaque||record.reason.startsWith('Options are not literal')).map(record=>({
    from:record.from, options:record.optionsRaw===null?[]:readOptionList(record.optionsRaw,record.optionsFrom),
  }));
  if(inputs.length){
    const forwarded=records.filter(record=>record.passOptions&&!record.opaque&&record.from<inputs[0].from);
    inputs[0].options.unshift(...forwarded.flatMap(record=>readOptionList(record.optionsRaw,record.optionsFrom)));
  }
  for(const token of staticCommands(preamble)){
    if(token.value==='\\endinput')break;
    if(token.value!=='\\geometry')continue;
    const start=token.end+/^(?:\s|%[^\r\n]*)*/.exec(preamble.slice(token.end))[0].length;
    const end=preamble[start]==='{'?groupEnd(preamble,start):-1;
    if(end>0)inputs.push({from:token.index,options:readOptionList(preamble.slice(start+1,end-1),start+1)});
  }
  return {packages,inputs:inputs.sort((a,b)=>a.from-b.from)};
}

// A geometry declaration sets the gap before later TeX assignments.
export function geometryColumnGap(preamble){
  if(!/columnsep\s*=/.test(preamble)||!preamble.includes('geometry'))return null;
  const {inputs}=geometryInputs(preamble);
  let gap=null;
  for(const {options} of inputs)for(const token of options){
    if(token.key==='reset'&&token.value!=='false')gap=null;
    if(token.key==='columnsep')gap=token.value;
  }
  return gap?{value:gap,from:inputs.at(-1).from}:null;
}

// A literal geometry onecolumn/twocolumn overrides the class option.
// Share the exact token with the Layout ribbon for a source-local edit.
export function geometryColumnOption(preamble){
  if(!preamble.includes('geometry')||!/(?:one|two)column/.test(preamble))return null;
  const {inputs,packages}=geometryInputs(preamble);
  if(!packages.length)return null;
  let column=null;
  for(const {options} of inputs)for(const token of options){
    if(token.key==='reset'&&token.value!=='false')column=null;
    if(!['onecolumn','twocolumn'].includes(token.key)||![null,'true','false'].includes(token.value))continue;
    const match=/(?:one|two)column/.exec(token.raw.replace(/%[^\r\n]*/g,text=>' '.repeat(text.length)));
    if(match)column={at:token.from+match.index,keyword:token.key,count:(token.key==='twocolumn')!==(token.value==='false')?2:1};
  }
  return column;
}

export function readPageSetup(preamble = '', engine) {
  const {rawClassName, classOptionsRaw} = classDeclaration(preamble);
  const classRecords = readOptionList(classOptionsRaw ?? '');
  const authoredLayout=engine==='xelatex'||engine==='lualatex';
  const classOptions = classRecords.map(option => option.semantic).filter(Boolean);
  const {inputs} = geometryInputs(preamble);
  const records = inputs.flatMap(input => input.options);
  const geometryRecords=records.slice(records.findLastIndex(o=>o.key==='reset'&&o.value!=='false')+1);
  const geometryOptions = geometryRecords.map(option =>
    ['landscape','portrait'].includes(option.key)&&[null,'true','false'].includes(option.value)
      ? ((option.key==='landscape')!==(option.value==='false')?'landscape':'portrait') :
    (option.key==='paper'||option.key==='papername')&&geometryPapers.has(option.value)?option.value:option.semantic).filter(Boolean);
  const geometryPresent = inputs.length > 0;
  const options = geometryPresent ? geometryRecords : classRecords;
  const exam = authoredLayout ? examClassProfile(rawClassName, classOptions) : null;
  const layoutOptions = [...(exam ? [exam.pageLayout.paper + 'paper'] : classOptions), ...geometryOptions];
  const standard = authoredLayout && !geometryPresent && /^(?:article|report|book|extarticle|extbook|amsart|amsbook|amsproc)$/.test(rawClassName);
  const ams = standard && /^ams(?:art|book|proc)$/.test(rawClassName);
  const paperOption = ams
    ? (classOptions.includes('letterpaper') || !classOptions.includes('a4paper') ? 'letterpaper' : 'a4paper')
    : standard ? standardClassPaper(classOptions)
    : layoutOptions.findLast(option => /^(?:a4|a5|letter|legal)paper$/.test(option)||(authoredLayout&&option==='a3paper'));
  const paper = paperOption?.replace('paper', '') ?? 'letter';
  const orientation = (standard ? classOptions.find(option=>option==='landscape')
    : layoutOptions.findLast(option => /^(?:landscape|portrait)$/.test(option))) ?? 'portrait';
  // KOMA-Script typearea, memoir, artikel3, mwrep and tufte-latex own the page
  // when no geometry package is loaded; the derived registers are the class
  // layout, so report them as the authored page setup instead of the native
  // article defaults. A class paper outside PAGE_PAPERS (tufte b5) carries its
  // own custom size.
  const sectionedKoma = /^(?:scrartcl|scrreprt|scrbook)$/.test(rawClassName);
  if (!geometryPresent && (authoredLayout || sectionedKoma)) {
    const mm = pt => (pt * 25.4 / 72.27).toFixed(3) + 'mm';
    if (exam) {
      const {paperHeight,textHeight,topMargin,rightMargin,leftMargin} = exam.pageLayout;
      return {paper, orientation, margin: 'custom', margins: {
        top: mm(topMargin), right: mm(rightMargin),
        bottom: mm(paperHeight - textHeight - topMargin), left: mm(leftMargin),
      }};
    }
    const registers = fullpageSetup(preamble,rawClassName,classOptions,paper,orientation) ?? classPageRegisters(preamble);
    const custom = registers?.paper === 'custom' ? registers.customSize : null;
    if (registers && !registers.diagnostics.length && (PAGE_PAPERS[registers.paper] || custom)) {
      return { paper: registers.paper, orientation: registers.orientation, margin: 'custom',
        margins: { top: mm(registers.top / 65536), right: mm(registers.right / 65536),
          bottom: mm(registers.bottom / 65536), left: mm(registers.left / 65536) },
        ...(custom && { customSize: custom }) };
    }
  }
  const native = ams ? AMS_NATIVE_MARGINS[paper] : NATIVE_MARGINS[paper];
  if (!geometryPresent && orientation === 'portrait' && native) {
    const margins = { ...native };
    return { paper, orientation, margin: 'custom', margins };
  }
  const size={...PAGE_PAPERS[paper]};
  let customSize={};
  for (const option of geometryOptions) {
    if(geometryPapers.has(option)){
      customSize=Object.hasOwn(PAGE_PAPERS,option.replace(/paper$/,''))?{}:{...geometryPapers.get(option)};
    }
    const pair=/^papersize\s*=\s*\{([^{}]+)\}$/.exec(option);
    if(pair){
      const [width,height=width]=pair[1].split(',').map(value=>value.replace(/\s/g,''));
      if([width,height].every(value=>/^(?:\d+(?:\.\d*)?|\.\d+)(?:mm|cm|in|pt)$/.test(value)&&parseFloat(value)>0))
        customSize={width,height};
    }
    const dimension=/^paper(width|height)\s*=\s*(\d+(?:\.\d+)?(?:mm|cm|in|pt))$/.exec(option);
    if(dimension && parseFloat(dimension[2])>0)customSize[dimension[1]]=dimension[2];
  }
  const defaults = geometryPresent ? geometryDefaultMargins({...size,...customSize}, orientation) : Object.fromEntries(
    SIDES.map(side => [side, FALLBACK_MARGIN]));
  // An option updates all the margins it names. A later uniform margin
  // therefore overrides an earlier explicit side as well as an earlier margin.
  const aliases = {left:['inner','lmargin','innermargin'],right:['outer','rmargin','outermargin'],top:['tmargin'],bottom:['bmargin']};
  const margins = Object.fromEntries(SIDES.map(side => {
    const horizontal = side === 'left' || side === 'right';
    const keys = [side, ...aliases[side], horizontal ? 'hmargin' : 'vmargin', 'margin'];
    const divideSlot = side==='left'||side==='top'?0:2;
    const divide = option=>option.key==='divide'||option.key===(horizontal?'hdivide':'vdivide');
    const record = options.findLast(option => {
      if(option.value===null)return false;
      if(!divide(option))return keys.includes(option.key);
      const slot=geometryPair(option.value)[divideSlot];
      return slot&&slot!=='*';
    });
    if (!record) return [side, defaults[side]];
    const pair = geometryPair(record.value);
    if(divide(record))return [side,pair[divideSlot]];
    const second = record.key === 'margin' ? !horizontal : record.key === 'hmargin' ? side === 'right' :
      record.key === 'vmargin' && side === 'bottom';
    const value = second ? pair[1] ?? pair[0] : pair[0];
    return [side, (value ?? '').replace(/\s+(?=[A-Za-z])/g,'')];
  }));
  const normalized = Object.fromEntries(SIDES.map(side => [side, normalizeMargin(margins[side])]));
  const custom=Object.keys(customSize).length>0;
  return {paper:authoredLayout&&custom?'custom':paper,orientation,margin:commonMargin(normalized),margins:normalized,
    ...(custom&&{customSize:authoredLayout?{...size,...customSize}:customSize})};
}

// The layout inspector and pagination must use the same text rectangle.
// Restrict this stock-paper path to classes whose page metrics are known.
function fullpageSetup(preamble,name,options,paper,orientation){
  if(!preamble.includes('fullpage')||!PAGE_PAPERS[paper]||
    !['article','report','book','extarticle','extbook'].includes(name))return null;
  const size=Number(options.findLast(option=>/^(8|9|10|11|12|14|17|20)pt$/.test(option))?.slice(0,-2)??10);
  const metrics=classPageMetrics(name,size);
  if(!metrics)return null;
  const {width,height}=PAGE_PAPERS[paper];
  const [w,h]=orientation==='landscape'?[height,width]:[width,height];
  const layout=xeGeometryRegisters(preamble,{...metrics,paper,orientation,classSize:size,
    paperWidth:xeLengthSp(w)/SP,paperHeight:xeLengthSp(h)/SP});
  return layout?.styleFrom!=null?layout:null;
}

export function standardClassPaper(options) {
  return ['a4paper','a5paper','letterpaper','legalpaper'].findLast(option=>options.includes(option));
}

const SP=65536;
const POINTS={sp:1/SP,pt:1,bp:72.27/72,in:72.27,cm:72.27/2.54,mm:72.27/25.4,pc:12,
  dd:1238/1157,cc:12*1238/1157};
const dimensionSp=(value,unit)=>Math.sign(value)*Math.trunc(Math.round(Math.abs(value)*SP)*POINTS[unit]);
// Keep both geometry commands in the same source range. The restoring
// command starts a new page, so following text belongs to a separate owner.
export function literalGeometryScope(source,definitions){
  if(!definitions?.packageConfiguration?.packages.some(p=>p.name==='geometry'&&!p.opaque)||
     definitions.files?.includes('geometry.sty')||
     ['newgeometry','restoregeometry'].some(k=>definitions.commands.has(k)||definitions.aliases?.has(k)))return;
  const scope=/^\s*(\\newgeometry\{left\s*=\s*(\d+(?:\.\d+)?(?:pt|cm|mm|in))\}\s*([^\\{}$%&#^_~\r\n]+?)\\restoregeometry)(?:\s+([^\\{}$%&#^_~\r\n]+?))?\s*$/.exec(source);
  if(!scope||!scope[3].trim())return;
  const left=xeLengthSp(scope[2]);
  if(!left||left>400*65536)return;
  return {source:scope[1],left:left/65536*96/72.27,text:scope[3].trim(),following:scope[4]};
}

export function xeLengthSp(value) {
  const match=/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:true\s*)?(sp|pt|bp|in|cm|mm|pc|dd|cc)$/.exec(value.trim());
  if(!match)return null;
  const result=dimensionSp(Number(match[1]),match[2]);
  return Math.abs(result)<2**30?result:null;
}

const STANDARD_PAGE_METRICS = {
  10: { cap: 345, topSkip: 10, headHeight: 12, headSep: 25, footSkip: 30 },
  11: { cap: 360, topSkip: 11, headHeight: 12, headSep: 25, footSkip: 30 },
  12: { cap: 390, topSkip: 12, headHeight: 12, headSep: 25, footSkip: 30 },
};
// TeX rounds the fractional part before converting inches to points.
const bookLength=value=>xeLengthSp(value+'in')/SP;
const BOOK_PAGE_METRICS = {
  10: { cap: 345, topSkip: 10, headHeight: 12, headSep: bookLength(.25), footSkip: bookLength(.35) },
  11: { cap: 360, topSkip: 11, headHeight: 12, headSep: bookLength(.275), footSkip: bookLength(.38) },
  12: { cap: 390, topSkip: 12, headHeight: 12, headSep: bookLength(.275), footSkip: 30 },
};
const EXT_PAGE_METRICS = {
  8: { cap: 330, topSkip: 9, headHeight: 12, headSep: 25, footSkip: 30 },
  9: { cap: 330, topSkip: 9, headHeight: 12, headSep: 25, footSkip: 30 },
  10: STANDARD_PAGE_METRICS[10],
  11: STANDARD_PAGE_METRICS[11],
  12: STANDARD_PAGE_METRICS[12],
  14: { cap: 430, topSkip: 14, headHeight: 14, headSep: 25, footSkip: 30 },
  17: { cap: 480, topSkip: 17, headHeight: 17, headSep: 30, footSkip: 35 },
  20: { cap: 480, topSkip: 20, headHeight: 20, headSep: 30, footSkip: 35 },
};

// extbook loads book's bk1x.clo for 10/11/12pt and extsizes size*.clo for the
// other sizes.
export function classPageMetrics(baseClassName, size) {
  if (baseClassName === 'book') return BOOK_PAGE_METRICS[size] ?? null;
  if (baseClassName === 'extbook') return (BOOK_PAGE_METRICS[size] ?? EXT_PAGE_METRICS[size]) ?? null;
  if (baseClassName === 'extarticle') return EXT_PAGE_METRICS[size] ?? null;
  return STANDARD_PAGE_METRICS[size] ?? null;
}

export function xeGeometryRegisters(preamble, stock) {
  const {inputs}=geometryInputs(preamble);
  const records=packageDeclarations(preamble,{includeLoadInputs:true});
  const providers=records.filter(record=>!record.passOptions&&!record.opaque&&['fullpage','vmargin','a4'].includes(record.name));
  if(!providers.length)return applyPageLengths(preamble,inputs.at(-1)?.from,geometryRegisters(preamble,stock));
  let page=stock,frame=null,lastSetup;
  const spKeys=['paperWidth','paperHeight','textWidth','textHeight','headHeight','headSep','footSkip',
    'marginparWidth','marginparSep','footnoteSep','columnSep'];
  const pt=registers=>Object.fromEntries(spKeys.filter(key=>registers[key]!=null).map(key=>[key,registers[key]/SP]));
  const providersAndGeometry=[...providers,...(inputs.length?[{name:'geometry',from:inputs.at(-1).from}]:[])].sort((a,b)=>a.from-b.from);
  for(const provider of providersAndGeometry){
    if(provider.name==='fullpage'&&frame?.styleFrom!=null)continue;
    const previous=lastSetup??-1;
    lastSetup=provider.from;
    if(provider.name==='geometry'){
      const calculated=geometryRegisters(preamble,page);
      frame={...frame,...calculated};
      page={...page,paper:frame.paper,orientation:frame.orientation,twoside:frame.twoside,...pt(frame)};
      continue;
    }
    const options=readOptionList(provider.optionsRaw??'').map(option=>option.semantic).filter(Boolean);
    const sp=value=>dimensionSp(value,'pt');
    const inch=value=>dimensionSp(value,'in');
    const mm=value=>dimensionSp(value,'mm');
    const current=Object.fromEntries(spKeys.map(key=>[key,page[key]==null?null:sp(page[key])]));
    let {paperWidth,paperHeight,textWidth,textHeight,headHeight,headSep,footSkip,marginparWidth}=current;
    let paper=page.paper,orientation=page.orientation,left,evenLeft,top,style=frame?.style,styleFrom=frame?.styleFrom;
    let originOffset=page.originOffset??0;
    const diagnostics=[...(frame?.diagnostics??[])];
    if(provider.name==='fullpage'){
      // ProcessOptions* reads class flags first. Only options forwarded
      // before the first load participate in that load.
      const forwarded=records.filter(record=>record.passOptions&&!record.opaque&&
        record.name==='fullpage'&&record.from<provider.from);
      options.unshift(...classDeclaration(preamble).options,
        ...forwarded.flatMap(record=>readOptionList(record.optionsRaw).map(option=>option.semantic)));
      style=options.findLast(option=>['plain','empty','headings','myheadings'].includes(option))??'plain';
      styleFrom=provider.from;
      const unit=options.findLast(option=>option==='cm'||option==='in')==='cm'?mm(15):inch(1);
      const heads=style==='headings'||style==='myheadings';
      const retained={columnsep:current.columnSep,...(heads?{headheight:headHeight,headsep:headSep}:{}),
        ...(style==='empty'?{}:{footskip:footSkip})};
      updateRegisters(preamble,previous,provider.from,retained,diagnostics);
      headHeight=retained.headheight??0;headSep=retained.headsep??0;
      footSkip=retained.footskip??0;current.columnSep=retained.columnsep;
      left=evenLeft=unit;top=unit+headHeight+headSep;
      textWidth=paperWidth-2*unit;
      textHeight=paperHeight-top-unit-footSkip;
    }else if(provider.name==='vmargin'){
      paper='a4';orientation='portrait';
      // vmargin obtains A4 by halving and swapping its A0 registers four times.
      paperWidth=Math.trunc(mm(840.9)/4);paperHeight=Math.trunc(mm(1189.2)/4);
      originOffset=-inch(1);
      left=mm(35);evenLeft=mm(25);top=mm(20)+sp(12)+mm(11);
      textWidth=paperWidth-left-evenLeft;
      textHeight=paperHeight-top-mm(15)-mm(11);
      headHeight=sp(12);headSep=mm(11);footSkip=mm(11);
      if(options.length||[...staticCommands(preamble)].some(command=>/^\\(?:setpapersize|setmargins\w*|shiftmargins)$/.test(command.value)))
        diagnostics.push('Unresolved vmargin commands or options');
    }else{
      const classSize=page.classSize;
      const sizes={10:[53,5,1.55,1.75,1],11:[46,5.2,1.45,1.65,1],12:[42,5.7,1.2,1.4,.8]};
      const [lines,width,odd,even,notes]=sizes[classSize]??sizes[10];
      if(!sizes[classSize]||options.length)diagnostics.push('Unresolved a4 package class size or options');
      textWidth=inch(width);left=inch(odd);evenLeft=page.twoside?inch(even):left;
      textHeight=lines*sp(page.baseline)+sp(page.topSkip);
      top=inch(1)+headHeight+headSep;
      marginparWidth=inch(notes);
    }
    frame={...current,...frame,paper,orientation,twoside:page.twoside,paperWidth,paperHeight,textWidth,textHeight,
      headHeight,headSep,footSkip,marginparWidth,left,evenLeft,top,right:paperWidth-left-textWidth,
      bottom:paperHeight-top-textHeight,diagnostics,style,styleFrom};
    page={...page,paper,orientation,originOffset,legacyPaper:page.legacyPaper||provider.name==='vmargin',...pt(frame)};
  }
  return applyPageLengths(preamble,lastSetup,frame);
}

const LENGTH_ASSIGNMENT=/^\s*(?:\{\s*(\\[A-Za-z]+)\s*\}|(\\[A-Za-z]+))\s*\{([^{}]*)\}/;

function updateRegisters(preamble,after,until,values,diagnostics){
  if(/\\(?:setlength|addtolength|columnsep)\b/.test(preamble)){
    for(const token of staticCommands(preamble)){
      if(token.index>=until||token.value==='\\endinput')break;
      if(token.index<=after)continue;
      if(token.value==='\\columnsep'&&Object.hasOwn(values,'columnsep')){
        const literal=/^\s*=?\s*([+-]?[\d.]+\s*[a-z]+)\b/.exec(preamble.slice(token.end));
        const amount=literal&&xeLengthSp(literal[1]);
        if(amount!==null)values.columnsep=amount;
      }
      if(!['\\setlength','\\addtolength'].includes(token.value))continue;
      const assignment=LENGTH_ASSIGNMENT.exec(preamble.slice(token.end));
      const name=(assignment?.[1]??assignment?.[2])?.slice(1);
      if(!Object.hasOwn(values,name))continue;
      const amount=xeLengthSp(assignment[3]);
      if(amount===null){
        diagnostics.push('Unresolved geometry register '+name);
        continue;
      }
      const next=token.value==='\\addtolength'?values[name]+amount:amount;
      if(Math.abs(next)>=2**30)diagnostics.push('Unresolved geometry register '+name);
      else values[name]=next;
    }
  }
}

function applyPageLengths(preamble,lastSetup,frame){
  if(!frame)return null;
  const {diagnostics}=frame;
  const inch=xeLengthSp('1in');
  const hoffset=frame.hoffset??0,voffset=frame.voffset??0;
  const finalLengths={hoffset,voffset,oddsidemargin:frame.left-inch-hoffset,
    evensidemargin:frame.evenLeft-inch-hoffset,topmargin:frame.top-inch-voffset-frame.headHeight-frame.headSep,
    headheight:frame.headHeight,headsep:frame.headSep,footskip:frame.footSkip,
    textheight:frame.textHeight,textwidth:frame.textWidth,columnsep:frame.columnSep};
  // These assignments change live TeX registers after geometry has solved
  // the page. They do not rerun the solver or move the top of the header.
  updateRegisters(preamble,lastSetup,preamble.length,finalLengths,diagnostics);
  if(frame.paperWidth<=0||frame.paperHeight<=0||finalLengths.textwidth<=0||finalLengths.textheight<=0)
    diagnostics.push('Non-positive geometry paper or text box');
  const left=inch+finalLengths.hoffset+finalLengths.oddsidemargin;
  const evenLeft=inch+finalLengths.hoffset+finalLengths.evensidemargin;
  const top=inch+finalLengths.voffset+finalLengths.topmargin+finalLengths.headheight+finalLengths.headsep;
  if((left<0||evenLeft<0||top<0)&&frame.driver)diagnostics.push('Geometry text origin is outside the paper');
  return {...frame,left,evenLeft,top,headHeight:finalLengths.headheight,headSep:finalLengths.headsep,footSkip:finalLengths.footskip,
    textHeight:finalLengths.textheight,textWidth:finalLengths.textwidth,columnSep:finalLengths.columnsep,
    right:frame.paperWidth-left-finalLengths.textwidth,bottom:frame.paperHeight-top-finalLengths.textheight};
}

function geometryPair(value){
  return readOptionList(value.replace(/^\{([\s\S]*)\}$/,'$1')).map(option=>option.semantic);
}

// Geometry solves the total body before subtracting included furniture.
function geometryRegisters(preamble, stock) {
  const {packages,inputs}=geometryInputs(preamble);
  if(!packages.length&&!inputs.length)return null;
  const diagnostics=packages.filter(record=>record.opaque&&!record.reason.startsWith('Options are not literal')).map(record=>record.reason);
  if(!packages.length)diagnostics.push('Geometry setup has no literal geometry provider');
  // Length expressions use the registers in force when this particular
  // declaration is read. Later changes must not resize an earlier layout.
  const inherited={headheight:stock.headHeight*SP,headsep:stock.headSep*SP,footskip:stock.footSkip*SP,
    columnsep:stock.columnSep*SP,hoffset:0,voffset:0};
  updateRegisters(preamble,-1,inputs.at(-1)?.from??0,inherited,diagnostics);
  const ordered=[];
  const lengths=new Map();
  const declarations=inputs.some(input=>input.options.some(option=>option.value?.includes('\\')))
    ?[...staticCommands(preamble)]:[];
  let cursor=0;
  for(const {from,options} of inputs){
    while(cursor<declarations.length&&declarations[cursor].index<from){
      const token=declarations[cursor++];
      const rest=preamble.slice(token.end);
      if(token.value==='\\newlength'){
        const name=/^\s*(?:\{\s*)?(\\[A-Za-z]+)/.exec(rest)?.[1];
        if(name)lengths.set(name,0);
      }else if(token.value==='\\setlength'||token.value==='\\addtolength'){
        const assignment=LENGTH_ASSIGNMENT.exec(rest);
        const name=assignment?.[1]??assignment?.[2];
        if(!lengths.has(name))continue;
        const amount=xeLengthSp(assignment[3]);
        const previous=token.value==='\\addtolength'?lengths.get(name):0;
        lengths.set(name,previous===null||amount===null?null:previous+amount);
      }
    }
    // A later setup can refer to the text box from the preceding setup.
    // Only solve the intermediate box if this command actually reads it.
    const previous=ordered.length&&options.some(o=>/\\(?:paper|text)(?:width|height)\b/.test(o.value))
      ?solveGeometry(ordered,stock,[],inherited):null;
    if(previous){
      lengths.set('\\paperwidth',previous.paperWidth);
      lengths.set('\\paperheight',previous.paperHeight);
      lengths.set('\\textwidth',previous.textWidth);
      lengths.set('\\textheight',previous.textHeight);
    }
    for(const option of options){
      if(!option.value?.includes('\\')){ordered.push(option);continue;}
      const value=option.value.replace(/([+-]?(?:\d+(?:\.\d*)?|\.\d+)?)\s*(\\[a-zA-Z]+)/g,(raw,factor,name)=>{
        const unit=lengths.get(name);
        if(unit==null)return raw;
        const scale=Number(/^[+-]?$/.test(factor)?factor+'1':factor);
        return Math.trunc(unit*Math.round(scale*SP)/SP)+'sp';
      });
      ordered.push({...option,value});
    }
  }
  return solveGeometry(ordered,stock,diagnostics,inherited);
}

function solveGeometry(ordered,stock,diagnostics,inherited){
  const values=new Map();
  const put=(key,value)=>values.set(key,value);
  const pair=geometryPair;
  const aliases={inner:'left',outer:'right',lmargin:'left',rmargin:'right',tmargin:'top',bmargin:'bottom',
    innermargin:'left',outermargin:'right',head:'headheight',foot:'footskip',marginpar:'marginparwidth',
    hratio:'hmarginratio',vratio:'vmarginratio',ratio:'marginratio',text:'body',reversemarginpar:'reversemp',
    totalwidth:'width',totalheight:'height',papername:'paper',layoutname:'layout'};
  const included={includehead:['head'],includefoot:['foot'],includemp:['mp'],
    includeheadfoot:['head','foot'],includeall:['head','foot','mp'],
    ignorehead:['head'],ignorefoot:['foot'],ignoremp:['mp'],ignoreheadfoot:['head','foot'],ignoreall:['head','foot','mp']};
  const zeroed={nohead:['headheight','headsep'],nofoot:['footskip'],noheadfoot:['headheight','headsep','footskip'],
    nomarginpar:['marginparwidth','marginparsep']};
  const known=/^(?:left|right|top|bottom|paperwidth|paperheight|width|height|textwidth|textheight|headheight|headsep|footskip|footnotesep|marginparwidth|marginparsep|columnsep|hmarginratio|vmarginratio|hscale|vscale|layoutwidth|layoutheight|bindingoffset|layouthoffset|layoutvoffset|hoffset|voffset|lines|reversemp|resetpaper|heightrounded|showframe|verbose|xetex|pdftex|luatex|dvips|dvipdfm|vtex|none|driver)$/;
  let paper=stock.paper;
  for(const {key:name,value} of ordered){
    const key=Object.hasOwn(aliases,name)?aliases[name]:name;
    const paperKey=key==='paper'||key==='layout'?value:key;
    const size=geometryPapers.get(paperKey);
    if(size){
      const prefix=key==='layout'?'layout':'paper';
      put(prefix+'width',size.width);
      put(prefix+'height',size.height);
      if(prefix==='paper')paper=paperKey.replace(/paper$/,'');
    }else if(key==='reset'){
      if(value!=='false'){values.clear();paper=stock.paper;}
    }else if(key==='asymmetric'){
      if(value!=='false'){put('twoside',true);put('asymmetric',true);}
    }else if(key==='twoside'){
      put('twoside',value!=='false');put('asymmetric',false);
    }else if(key==='onecolumn'||key==='twocolumn'){
      put('twocolumn',(key==='twocolumn')!==(value==='false'));
    }else if(key==='landscape'||key==='portrait'){
      put('landscape',(key==='landscape')!==(value==='false'));
    }else if(Object.hasOwn(included,key)){
      const show=key.startsWith('include')?value!=='false':value==='false';
      for(const part of included[key])put('include'+part,show);
    }else if(Object.hasOwn(zeroed,key)){
      if(value!=='false')for(const name of zeroed[key])put(name,'0pt');
    }else if(key==='hdivide'||key==='vdivide'||key==='divide'){
      const slots=pair(value??'');
      for(const [axis,keys] of [['h',['left','width','right']],['v',['top','height','bottom']]]){
        if(key!=='divide'&&key[0]!==axis)continue;
        keys.forEach((name,index)=>{
          if(index>=slots.length)return;
          if(slots[index]&&slots[index]!=='*')put(name,slots[index]);
        });
      }
    }else if(key==='centering'||key==='hcentering'||key==='vcentering'){
      if(value!=='false'){
        if(key!=='vcentering')put('hmarginratio','1:1');
        if(key!=='hcentering')put('vmarginratio','1:1');
      }
    }else if(key==='marginratio'||key==='scale'){
      const [first,second=first]=pair(value??'');
      put('h'+key,first);
      put('v'+key,second);
    }else if(key==='margin'||key==='hmargin'||key==='vmargin'){
      const [first,second=first]=pair(value??'');
      if(key!=='vmargin'){put('left',first);put('right',key==='margin'?first:second);}
      if(key!=='hmargin'){put('top',key==='margin'?second:first);put('bottom',second);}
    }else if(['papersize','layoutsize','offset','layoutoffset','total','body'].includes(key)){
      const [first,second=first]=pair(value??'');
      const prefix={papersize:'paper',layoutsize:'layout',offset:'',layoutoffset:'layout',total:'',body:'text'}[key];
      if(key.endsWith('offset')){
        put(prefix+'hoffset',first);put(prefix+'voffset',second);
      }else{
        put(prefix+'width',first);put(prefix+'height',second);
      }
    }else if(known.test(key))put(key,value??true);
    else if(key)diagnostics.push('Unresolved geometry option '+key);
  }
  const sp=points=>Math.round(points*SP);
  // Resolve only a numeric TeX factor times an established length, never
  // expand user commands. Dimensions are read before geometry assigns the
  // final text block, so a reference to textwidth means the class width.
  const registers=new Map([['\\textwidth',stock.textWidth],['\\textheight',stock.textHeight],
    ['\\paperwidth',stock.paperWidth],['\\paperheight',stock.paperHeight],['\\baselineskip',stock.baseline],
    ['em',stock.em],['ex',stock.ex]]);
  const dimension=(key,fallback)=>{
    if(!values.has(key))return fallback;
    const raw=values.get(key);
    const expr=String(raw).trim();
    const match=/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)?)\s*(\\[a-z]+|em|ex)$/.exec(expr);
    const unit=match&&registers.get(match[2]);
    let length=xeLengthSp(expr);
    if(Number.isFinite(unit)){
      const factor=Number(/^[+-]?$/.test(match[1])?match[1]+'1':match[1]);
      const scaled=Math.trunc(sp(unit)*sp(factor)/SP);
      if(Math.abs(scaled)<2**30)length=scaled;
    }
    if(length===null){diagnostics.push('Unresolved geometry dimension '+key+'='+raw);return fallback;}
    return length;
  };
  const flag=key=>values.has(key)&&values.get(key)!==false&&values.get(key)!=='false';
  const twoside=values.has('twoside')?flag('twoside'):stock.twoside;
  const twocolumn=values.has('twocolumn')?flag('twocolumn'):stock.twocolumn;
  const mirrored=twoside&&!flag('asymmetric');
  const headHeight=dimension('headheight',Math.round(inherited.headheight));
  const headSep=dimension('headsep',Math.round(inherited.headsep));
  const footSkip=dimension('footskip',Math.round(inherited.footskip));
  const marginparWidth=dimension('marginparwidth',stock.marginparWidth==null?null:sp(stock.marginparWidth));
  const marginparSep=dimension('marginparsep',stock.marginparSep==null?null:sp(stock.marginparSep));
  const columnSep=dimension('columnsep',Math.round(inherited.columnsep));
  const footnoteSep=dimension('footnotesep',stock.footnoteSep==null?null:sp(stock.footnoteSep));
  const includeNotes=flag('includemp');
  if(includeNotes&&(marginparWidth===null||marginparSep===null))diagnostics.push('Class marginal note registers are unresolved');
  const horizontalFurniture=includeNotes?((marginparWidth??0)+(marginparSep??0))*(twocolumn?2:1):0;
  const includedHead=flag('includehead')?headHeight+headSep:0;
  const includedFoot=flag('includefoot')?footSkip:0;
  const paperSize=stock.legacyPaper?null:PAGE_PAPERS[paper];
  const nominal=value=>dimensionSp(parseFloat(value),value.match(/[a-z]+$/)[0]);
  let paperWidth=dimension('paperwidth',paperSize?nominal(paperSize.width):sp(stock.paperWidth));
  let paperHeight=dimension('paperheight',paperSize?nominal(paperSize.height):sp(stock.paperHeight));
  const orientation=values.has('landscape')?(flag('landscape')?'landscape':'portrait'):stock.orientation;
  if(orientation==='landscape'&&(paperSize||values.has('paperwidth')||values.has('paperheight')))
    [paperWidth,paperHeight]=[paperHeight,paperWidth];

  const binding=dimension('bindingoffset',0);
  const layoutWidth=dimension('layoutwidth',paperWidth)-binding;
  const layoutHeight=dimension('layoutheight',paperHeight);
  const hoffset=dimension('hoffset',inherited.hoffset),voffset=dimension('voffset',inherited.voffset);
  const dx=dimension('layouthoffset',0)+hoffset;
  const dy=dimension('layoutvoffset',0)+voffset;
  if(layoutWidth<=0||layoutHeight<=0)diagnostics.push('Non-positive geometry layout');
  if(values.has('lines')){
    const count=values.get('lines');
    if(typeof count==='string'&&/^\d+$/.test(count)&&Number(count)>0&&stock.baseline>0){
      const height=Math.max(sp(stock.topSkip),Math.round(sp(stock.baseline)*.7))+(count-1)*sp(stock.baseline);
      put('textheight',height+'sp');
    }else diagnostics.push('Unresolved geometry line count');
  }
  const axis=(size,startKey,endKey,bodyKey,furniture,defaultRatio)=>{
    const ratioKey=bodyKey==='width'?'hmarginratio':'vmarginratio';
    const ratioValue=values.get(ratioKey);
    const ratio=typeof ratioValue==='string'?ratioValue.match(/^([1-9]\d*):([1-9]\d*)$/):null;
    const weights=ratio?[Number(ratio[1]),Number(ratio[2])]:defaultRatio;
    if(ratioValue!==undefined&&!ratio)diagnostics.push('Unresolved geometry ratio '+ratioKey+'='+ratioValue);
    let start=dimension(startKey,null),end=dimension(endKey,null);
    const text=dimension('text'+bodyKey,null);
    const explicit=dimension(bodyKey,null);
    const scaleValue=values.get(bodyKey==='width'?'hscale':'vscale');
    const scale=scaleValue===undefined?null:Number(scaleValue);
    if(scale!==null&&(!Number.isFinite(scale)||scale<=0))diagnostics.push('Unresolved geometry scale '+scaleValue);
    let total=text===null?explicit??(scale>0?Math.trunc(size*Math.round(scale*SP)/SP):null):text+furniture;
    if(total===null&&(start===null||end===null)){
      if(ratio&&(start!==null||end!==null)){
        if(start===null)start=Math.trunc(end*weights[0]/weights[1]);
        else end=Math.trunc(start*weights[1]/weights[0]);
      }else{
        const defaultTotal=Math.trunc(size*Math.round(.7*SP)/SP);
        const defaultStart=Math.trunc((size-defaultTotal)*weights[0]/(weights[0]+weights[1]));
        if(start!==null)end=defaultStart;
        else if(end!==null)start=defaultStart;
        else total=defaultTotal;
      }
    }
    if(start!==null&&end!==null)total=size-start-end;
    else if(start!==null)end=size-start-total;
    else if(end!==null)start=size-end-total;
    else {
      start=Math.trunc((size-total)*weights[0]/(weights[0]+weights[1]));
      end=size-total-start;
    }
    return {start,end,text:total-furniture};
  };
  const h=axis(layoutWidth,'left','right','width',horizontalFurniture,twoside?[2,3]:[1,1]);
  const v=axis(layoutHeight,'top','bottom','height',includedHead+includedFoot,[2,3]);
  if(flag('heightrounded')){
    const topSkip=sp(stock.topSkip),baseline=sp(stock.baseline),height=v.text-topSkip;
    const lines=Math.trunc(height/baseline);
    v.text=topSkip+(lines+(2*(height-lines*baseline)>baseline?1:0))*baseline;
  }
  const driverOption=ordered.findLast(option=>/^(?:xetex|pdftex|luatex|dvips|dvipdfm|vtex|none|driver)$/.test(option.key));
  const driver=driverOption?.value??driverOption?.key??'xetex';
  if(!['xetex','pdftex'].includes(driver))diagnostics.push('Unverified geometry driver '+driver);
  // resetpaper keeps the calculated type area but ships it on the class
  // sheet. The PDF MediaBox can therefore differ from TeX's paperwidth.
  if(flag('resetpaper')){
    paper=stock.paper;
    paperWidth=sp(stock.paperWidth);
    paperHeight=sp(stock.paperHeight);
  }
  const notes=includeNotes?(marginparWidth??0)+(marginparSep??0):0;
  const originOffset=stock.originOffset??0;
  const oddInset=twocolumn||flag('reversemp')?notes:0;
  const evenInset=twocolumn||!flag('reversemp')?notes:0;
  const left=h.start+oddInset+originOffset+dx+binding;
  const evenLeft=(mirrored?h.end+evenInset:h.start+oddInset)+originOffset+dx;
  const top=v.start+includedHead+originOffset+dy;
  return {diagnostics,driver,hoffset,voffset,showFrame:flag('showframe'),verbose:flag('verbose'),paper,orientation,twoside,twocolumn,paperWidth,paperHeight,evenLeft,
    textWidth:h.text,textHeight:v.text,left,right:paperWidth-left-h.text,top,bottom:paperHeight-top-v.text,
    headHeight,headSep,footSkip,marginparWidth,marginparSep,footnoteSep,columnSep};
}

export function writePageSetup(preamble, setup = {}, engine) {
  if(engine==='xelatex'||engine==='lualatex'){
    const current=readPageSetup(preamble,engine);
    const wanted={...current,...setup,margins:normalizedMargins(setup)};
    const changes=SIDES.filter(side=>current.margins[side]!==wanted.margins[side]);
    const edits=[];
    if(wanted.paper!==current.paper&&PAGE_PAPERS[wanted.paper])edits.push(wanted.paper+'paper');
    if(wanted.orientation!==current.orientation)edits.push(wanted.orientation==='landscape'?'landscape':'portrait');
    if(changes.length===SIDES.length&&commonMargin(wanted.margins)!=='custom')edits.push('margin='+wanted.margins.top);
    else for(const side of changes)edits.push(side+'='+wanted.margins[side]);
    if(!edits.length)return preamble;
    const {packages,inputs}=geometryInputs(preamble);
    if(packages.length&&!inputs.length)return preamble;
    const optionsList=inputs.at(-1)?.options??[];
    const tokens=optionsList.slice(optionsList.findLastIndex(option=>option.key==='reset'&&option.value!=='false')+1);
    const patches=[];
    const overrides={
      left:['inner','lmargin','innermargin','hmargin','margin','hdivide','divide'],
      right:['outer','rmargin','outermargin','hmargin','margin','hdivide','divide'],
      top:['tmargin','vmargin','margin','vdivide','divide'],
      bottom:['bmargin','vmargin','margin','vdivide','divide'],
    };
    const pending=edits.filter(edit=>{
      const key=edit.split('=')[0];
      const token=tokens.findLast(option=>option.key===key);
      const later=tokens.slice(tokens.indexOf(token)+1);
      const superseded=(overrides[key]??[]).some(name=>later.some(option=>option.key===name))||
        key==='margin'&&later.some(option=>Object.keys(overrides).includes(option.key)||
          Object.values(overrides).some(keys=>keys.includes(option.key)));
      if(!token?.value||/[\\%#{}]/.test(token.raw)||superseded)return true;
      const offset=token.raw.indexOf('=')+1;
      const valueStart=token.from+offset+token.raw.slice(offset).search(/\S/);
      patches.push({from:valueStart,to:valueStart+token.value.length,insert:edit.slice(key.length+1)});
      return false;
    });
    let source=preamble;
    for(const {from,to,insert} of patches.sort((a,b)=>b.from-a.from))source=source.slice(0,from)+insert+source.slice(to);
    if(!pending.length)return source;
    const offset=documentOpening(source);
    if(offset<0)return preamble;
    // A first Lua geometry load also fixes the paper size. Otherwise the
    // driver default can change the sheet during a margin-only edit.
    if(engine==='lualatex'&&!inputs.length&&wanted.paper===current.paper&&PAGE_PAPERS[wanted.paper])
      pending.unshift(wanted.paper+'paper');
    const options=pending.join(',');
    const command=inputs.length?'\\geometry{'+options+'}':'\\usepackage['+options+']{geometry}';
    const start=offset-(/[ \t]*$/.exec(source.slice(0,offset))[0].length);
    const eol=eolAt(source,offset);
    const prefix=source.slice(0,start);
    return prefix+(prefix&&!/[\r\n]$/.test(prefix)?eol:'')+command+eol+source.slice(start);
  }
  const paper = PAGE_PAPERS[setup.paper] ? setup.paper : 'a4';
  const orientation = setup.orientation === 'landscape' ? 'landscape' : 'portrait';
  const margins = normalizedMargins(setup);
  const match = /\\usepackage(?:\[([^\]]*)\])?\{geometry\}/.exec(preamble);
  const command = geometryCommand(preamble);
  const uniform = commonMargin(margins);
  if (!command && !match) {
    const marginOptions = uniform === 'custom' ? SIDES.map(side => side + '=' + margins[side]) : ['margin=' + uniform];
    const options = [paper + 'paper', orientation === 'landscape' ? 'landscape' : '', ...marginOptions]
      .filter(Boolean).join(',');
    return preamble.replace(/^[ \t]*\\begin\{document\}/m, (opener, offset) =>
      '\\usepackage[' + options + ']{geometry}' + eolAt(preamble, offset) + opener);
  }
  const value = command?.value ?? match?.[1] ?? '';
  const parts = splitGeometryOptions(value);
  const optionsStart = command?.start ?? (match[1] === undefined
    ? match.index + match[0].indexOf('{') : match.index + match[0].indexOf('[') + 1);
  const render = () => {
    const options = parts.join(',');
    const replacement = !command && match[1] === undefined ? '[' + options + ']' : options;
    return preamble.slice(0, optionsStart) + replacement + preamble.slice(optionsStart + value.length);
  };
  const setOption = (pattern, replacement) => {
    const index = parts.findLastIndex(part => pattern.test(part.trim()));
    if (index < 0) parts.push(replacement);
    else parts[index] = parts[index].replace(/\S(?:[\s\S]*\S)?/, () => replacement);
  };
  const setMargin = (key, amount) => {
    const prefix = new RegExp('^' + key + '\\s*=\\s*');
    const authored = parts.findLast(part => prefix.test(part.trim()))?.trim().match(prefix)?.[0];
    setOption(prefix, (authored ?? key + '=') + amount);
  };

  const original = readPageSetup(preamble);
  if (original.paper !== paper) setOption(/^(?:a4|a5|letter|legal)paper$/, paper + 'paper');
  if (original.orientation !== orientation) setOption(/^(?:landscape|portrait)$/, orientation);
  let current = readPageSetup(parts.join(',') === value ? preamble : render()).margins;
  const changes = SIDES.filter(side => current[side] !== margins[side]);
  const originalOptions = [...splitGeometryOptions(match?.[1] ?? ''), ...splitGeometryOptions(command?.value ?? '')];
  const hasSideMargins = originalOptions.some(option => /^(?:top|right|bottom|left|inner|outer|hmargin|vmargin)\s*=/.test(option.trim()));
  if (changes.length === SIDES.length && uniform !== 'custom' && !hasSideMargins) {
    setMargin('margin', uniform);
    current = readPageSetup(render()).margins;
  }
  for (const side of changes) {
    if (current[side] !== margins[side]) setMargin(side, margins[side]);
  }
  return parts.join(',') === value ? preamble : render();
}

function splitGeometryOptions(value) {
  if (!value) return [];
  const options = [];
  let start = 0, depth = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\\') i++;
    else if (value[i] === '{') depth++;
    else if (value[i] === '}') depth--;
    else if (value[i] === ',' && depth === 0) {
      options.push(value.slice(start, i));
      start = i + 1;
    }
  }
  options.push(value.slice(start));
  return options;
}

export function pageMetrics(setup = DEFAULT_PAGE_SETUP) {
  const paper = PAGE_PAPERS[setup.paper] ? setup.paper : 'a4';
  const orientation = setup.orientation === 'landscape' ? 'landscape' : 'portrait';
  const margins = normalizedMargins(setup);
  const size = {...PAGE_PAPERS[paper],...setup.customSize};
  return orientation === 'landscape'
    ? { width: size.height, height: size.width, margin: commonMargin(margins), margins }
    : { width: size.width, height: size.height, margin: commonMargin(margins), margins };
}
