import {registerPrintCommands} from './package-print.mjs';
import {textMathLetters} from './package-formulas.mjs';
import {extensionLabel} from './package-extension.mjs';
import {commandArguments,documentCommandSignature} from './command-signature.mjs';
import {amsmathProviders} from './packages.mjs';
import {sourceStructure,staticCommands} from './source-structure.mjs';

const number=['数值','Number'], units=['单位','Unit'], options=['选项','Options'];
const formula=['化学式','Formula'], quantity=['量值','Quantity'];
const start=['起始值','Start'],end=['结束值','End'],numbers=['数值列表','Numbers'];
const factors=['因数','Factors'],complex=['复数','Complex number'];
const text=['文本','Text'],file=['文件','File'],label=['标签','Label'];
const fraction=['o m m',['字体','Font'],['分子','Numerator'],['分母','Denominator']];
const expr=['表达式','Expression'],indices=['右指标','Right indices'],tight=['取消间隔','Suppress spacing'];
const steps=['级数','Size steps'], polynomial=['多项式','Polynomial'];
const sameSignature=(names,signature)=>Object.fromEntries(names.split(' ').map(name=>[name,signature]));
const arrow=['o m',['下标注','Below'],['上标注','Above']];
const upper=['上方','Above'],lower=['下方','Below'],base=['主体','Base'];
const thickness=['线宽','Rule thickness'],style=['数学样式','Math style'];
const pair=['m m',fraction[2],fraction[3]];
const letters=['字母','Letters'],model=['颜色模型','Color model'],color=['颜色','Color'];
const frame=['边框色','Frame color'],fill=['填充色','Fill color'];
const boxCaption=label=>['s o m o o m',['不编号','Unnumbered'],['短题注','Short caption'],label,
  ['宽度','Width'],['内部对齐','Inner alignment'],['内容','Contents']];
const quotation=['s m m',['内层引号','Inner quotes'],['语言','Language'],text];
const painted=['o m m',model,color,text];
const operator=['s m',['上下限','Limits'],['运算符','Operator']];
const fixed=['固定大小','Fixed size'],compact=['整体缩放','Scale as a whole'],alternate=['变体括号','Alternate parentheses'];
const leftState=['左态','Left state'],rightState=['右态','Right state'],observable=['算符','Operator'];
const rows=['行数','Rows'],columns=['列数','Columns'];
const variable=['变量','Variable'],order=['阶数','Order'],operand=['作用对象','Operand'];
const derivative=['s o m g d()',['斜式分数','Slash fraction'],order,['函数或变量','Function or variable'],variable,operand];
const brackets=[['花括号内容','Braced expression'],['方括号内容','Bracketed expression'],['圆括号内容','Parenthesized expression']];
const sizeTokens='t\\big t\\Big t\\bigg t\\Bigg';
const sizes=sizeTokens.split(' ').map(token=>[token.slice(1),token.slice(1)]);
const bars=['竖线内容','Expression between bars'];
const maxWidth=['最大宽度','Maximum width'],aspect=['最大高宽比 × 100','Max height/width × 100'];
const reference=['参照对象','Reference'],omit=['隐藏参照对象','Hide reference'];
const fences=[['左定界符','Left delimiter'],expr,['右定界符','Right delimiter']];
const orcid=['ORCID iD','ORCID iD'];
const boxPosition=[['垂直位置','Vertical position'],['高度','Height'],['内部对齐','Inner alignment']];
const equalTag=['等宽组','Width group'],align=['对齐','Alignment'],boxWidth=['宽度','Width'];
const placement=['浮动位置','Placement'],columnSpec=['列格式','Column specification'];
const spanWidth=['环绕宽度','Wrap width'],side=['环绕侧','Side'];
const wrapHeader=['o m o m',['环绕行数','Wrapped lines'],side,['伸出量','Overhang'],spanWidth];
const minipage=['o o o m',...boxPosition,boxWidth];
const columnHeader=['m o o',['栏数','Columns'],['跨栏前言','Spanning preface'],['最小剩余高度','Minimum space']];
const tableStyle=['o m',options,['表格设置','Table specification']];
const tableWidth=['m o m',boxWidth,['垂直对齐','Vertical alignment'],columnSpec];
const boxKeys=['o',options];
const alignHeader=['o',align];
const mathColumns=['m',['对齐组数','Alignment pairs']];
// Only the opening arguments participate in the edit. The environment body
// remains owned by the existing paragraph, table, math or source editor.
export const packageEnvironmentSignatures={
  amsmath:{
    ...sameSignature('alignat alignat* xalignat xalignat* xxalignat',mathColumns),
    ...sameSignature('aligned gathered',alignHeader),alignedat:['o m',align,mathColumns[1]],
    subarray:['m',columnSpec],
  },
  amsthm:{proof:['o',['证明标题','Proof heading']]},
  mathtools:sameSignature('matrix* pmatrix* bmatrix* Bmatrix* vmatrix* Vmatrix*',alignHeader),
  empheq:{empheq:['o m',options,['公式环境','Equation environment']]},
  array:{tabular:['o m',align,columnSpec],array:['o m',align,columnSpec],'tabular*':tableWidth},
  tabularx:{tabularx:tableWidth},xltabular:{xltabular:tableWidth},
  longtable:{longtable:['o m',['水平位置','Horizontal position'],columnSpec]},
  tabularray:sameSignature('tblr longtblr talltblr',tableStyle),
  threeparttable:{threeparttable:alignHeader,tablenotes:boxKeys},
  wrapfig:{wrapfigure:wrapHeader,wraptable:wrapHeader,wrapfloat:['m o m o m',['类型','Float type'],...wrapHeader.slice(1)]},
  subcaption:{subfigure:minipage,subtable:minipage},
  rotating:{...sameSignature('sidewaysfigure sidewaysfigure* sidewaystable sidewaystable*',['o',placement]),
    ...sameSignature('turn rotate',['m',['角度','Angle']])},
  adjustbox:{adjustbox:['m',options]},
  multicol:{multicols:columnHeader,'multicols*':columnHeader},
  setspace:{spacing:['m',['行距倍数','Line spacing']]},
  enumitem:sameSignature('enumerate itemize description',boxKeys),
  enumerate:{enumerate:['o',['编号模板','Label pattern']]},
  tcolorbox:{tcolorbox:boxKeys},mdframed:{mdframed:boxKeys},
  tikz:{tikzpicture:boxKeys,scope:boxKeys},'tikz-cd':{tikzcd:boxKeys},
  circuitikz:{circuitikz:boxKeys},pgfplots:sameSignature('axis semilogxaxis semilogyaxis loglogaxis',boxKeys),
  algorithm:sameSignature('algorithm algorithm*',['o',placement]),
  algorithm2e:sameSignature('algorithm algorithm* procedure procedure* function function*',['o',placement]),
  algorithmicx:{algorithmic:['o',['行号间隔','Line number interval']]},
  algpseudocode:{algorithmic:['o',['行号间隔','Line number interval']]},
  eqparbox:{eqminipage:['o o o m',...boxPosition,equalTag]},
};

export function packageArgumentEnvironments(packages){
  const loaded=new Set(packages.filter(pkg=>!pkg.opaque).map(({name})=>name));
  if(loaded.has('algpseudocode'))loaded.delete('algorithmicx');
  if(amsmathProviders.some(name=>loaded.has(name)))loaded.add('amsmath');
  const entries=new Map();
  for(const provider of loaded){
    if(!Object.hasOwn(packageEnvironmentSignatures,provider))continue;
    for(const [name,[signature,...labels]] of Object.entries(packageEnvironmentSignatures[provider])){
      if(entries.has(name)){
        entries.set(name,null);
        continue;
      }
      const slots=documentCommandSignature(signature).map((slot,index)=>({...slot,label:labels[index]}));
      entries.set(name,{name,kind:'environment',package:provider,slots});
    }
  }
  return entries;
}

export const packageSignatures={
  babel:{foreignlanguage:['m m',['语言','Language'],['正文','Text']]},
  polyglossia:{textenglish:['m',['正文','Text']]},
  lipsum:sameSignature('lipsum unpacklipsum',['s o o',['切换段间距','Toggle paragraph breaks'],['段落范围','Paragraph range'],['句子范围','Sentence range']]),
  blindtext:{blindtext:['o',['重复次数','Repetitions']],Blindtext:['o o',['段落数','Paragraphs'],['重复次数','Repetitions']],
    parstart:['m',['段首','Paragraph prefix']],parend:['m',['段末','Paragraph suffix']]},
  ifthen:{ifthenelse:['m m m',['条件','Condition'],['成立','If true'],['不成立','If false']],
    whiledo:['m m',['条件','Condition'],['循环体','Loop body']],
    setboolean:['m m',['布尔变量','Boolean'],['赋值','Value']],equal:['m m',['左侧','Left'],['右侧','Right']]},
  calc:sameSignature('widthof heightof depthof totalheightof',['m',text]),
  nameref:sameSignature('nameref Nameref',['s m',['无链接','Unlinked'],label]),
  threeparttable:{tnote:['m',['注号','Note mark']]},
  array:{extracolsep:['m',['附加列间距','Extra column separation']]},
  tocloft:{cftsetindents:['m m m',['条目类型','Entry type'],['缩进','Indent'],['编号宽度','Number width']],
    cftdotfill:['m',['点距','Dot separation']]},
  setspace:{setstretch:['m',['行距倍数','Line spacing']]},
  comment:sameSignature('includecomment excludecomment',['m',['环境名','Environment name']]),
  xspace:{xspaceaddexceptions:['m',['例外标记','Exceptions']],xspaceremoveexception:['m',['例外标记','Exception']]},
  etoolbox:{
    ...sameSignature('iftoggle ifbool',['m m m',['开关名','Switch name'],['为真','If true'],['为假','If false']]),
    ifstrequal:['m m m m',['左侧','Left'],['右侧','Right'],['为真','If true'],['为假','If false']],
    ...sameSignature('ifboolexpr ifblank ifstrempty ifundef ifdefempty',['m m m',['测试项','Test'],['为真','If true'],['为假','If false']]),
  },
  accents:{
    ...sameSignature('accentset underaccent',['m m',['重音符','Accent'],base]),
    ...sameSignature('undertilde dddot ddddot',['m',base]),
  },
  centernot:{centernot:['m',['关系符','Relation']]},
  fancybox:sameSignature('shadowbox doublebox ovalbox Ovalbox',['m',text]),
  eqparbox:{
    eqparbox:['o o o m m',...boxPosition,equalTag,text],
    ...sameSignature('eqmakebox eqframebox',['o o m',equalTag,align,text]),
    eqsavebox:['m o o m',['盒子寄存器','Box register'],equalTag,align,text],
    eqboxwidth:['m',equalTag],
    ...sameSignature('eqsetminwidth eqsetmaxwidth',['m m',equalTag,boxWidth]),
    ...sameSignature('eqsetminwidthto eqsetmaxwidthto',['m m',equalTag,reference]),
  },
  pbox:{pbox:['o o o m m',...boxPosition,maxWidth,text],
    settominwidth:['o m m',maxWidth,['长度寄存器','Length register'],text],widthofpbox:['m',text]},
  makebox:{makebox:['s m o m',['按内容测宽','Measure reference'],reference,align,text]},
  dashrule:{hdashrule:['o o m m m',['垂直偏移','Raise'],align,boxWidth,thickness,['虚实间距','Dash pattern']]},
  bigdelim:sameSignature('ldelim rdelim',['m m o m o',['定界符','Delimiter'],['行数','Row span'],
    ['垂直偏移','Vertical shift'],boxWidth,label]),
  seqsplit:{seqsplit:['m',['序列','Sequence']]},
  nth:{nth:['m',number],ordinal:['m',['计数器','Counter']]},
  doi:{doi:['m',['DOI','DOI']]},
  bibentry:{bibentry:['m',['文献键','Citation key']],nobibliography:['m',['文献库','Bibliography files']]},
  fancyref:sameSignature('fref Fref',['o m',['引用格式','Reference format'],label]),
  hyphenat:sameSignature('nohyphens textnhtt',['m',text]),
  orcidlink:{
    ...sameSignature('orcidlink orcidlinkc orcidlinkf',['m',orcid]),
    orcidlinki:['m m',['作者','Author'],orcid],
    orcidlinkX:['m m m',['左侧文字','Text before'],orcid,['右侧文字','Text after']],
  },
  'fr-fancy':{wshadowbox:['m',text]},
  contract:sameSignature('Clause SubClause',['o',['条款选项','Clause options']]),
  scalerel:{
    scalerel:['s o m m',omit,maxWidth,expr,reference],stretchrel:['s o m m',omit,aspect,expr,reference],
    scaleto:['o m m',maxWidth,expr,['目标高度','Target height']],
    stretchto:['o m m',aspect,expr,['目标高度','Target height']],
    scaleleftright:['o m m m',maxWidth,...fences],stretchleftright:['o m m m',aspect,...fences],
    ...sameSignature('hstretch vstretch scaleobj',['m m',['倍率','Scale'],expr]),
    ThisStyle:['m',expr],
  },
  steinmetz:{phase:['o m',['数学样式','Math style'],['相角','Phase angle']]},
  eurosym:{EUR:['m',['金额','Amount']]},
  ifsym:{Cube:['m',['骰子点数','Die value']],textifsymbol:['o m',['符号字体','Symbol family'],['符号编号','Symbol number']]},
  hpstatement:sameSignature('hpnumber hpstatement',['o o m',['参数一','Parameter 1'],['参数二','Parameter 2'],
    ['声明编号','Statement code']]),
  calrsfs:{mathrsfs:['m',['大写字母','Capital letters']]},
  dutchcal:{mathbcal:['m',letters]},
  amstext:{text:['m',text]},
  amsbsy:{boldsymbol:['m',expr],pmb:['m',expr]},
  amsopn:{operatorname:operator},
  amsfonts:{mathbb:['m',letters],mathfrak:['m',letters]},
  eucal:{EuScript:['m',letters],CMcal:['m',letters]},
  eufrak:{EuFrak:['m',letters],mathfrak:['m',letters]},
  ulem:sameSignature('uline uuline uwave sout xout dotuline dashuline',['m',text]),
  soul:sameSignature('ul st so hl caps',['m',text]),
  csquotes:{enquote:['s m',['内层引号','Inner quotes'],text],foreignquote:quotation,hyphenquote:quotation},
  color:{textcolor:painted,colorbox:painted,fcolorbox:['o m m m',model,frame,fill,text]},
  xcolor:{textcolor:painted,colorbox:painted,fcolorbox:['o m o m m',model,frame,['填充颜色模型','Fill model'],fill,text]},
  tcolorbox:{tcbox:['o m',options,text]},
  subcaption:{subcaptionbox:boxCaption(['子题注','Subcaption'])},
  amsmath:{
    ...sameSignature('frac dfrac tfrac',pair),
    ...sameSignature('binom dbinom tbinom',['m m',['总数','Total'],['选取数','Chosen']]),
    cfrac:['o m m',['分子对齐','Numerator alignment'],...pair.slice(1)],
    genfrac:['m m m m m m',['左定界符','Left delimiter'],['右定界符','Right delimiter'],thickness,style,...pair.slice(1)],
    overset:['m m',upper,base],underset:['m m',lower,base],
    sideset:['m m m',['左指标','Left scripts'],['右指标','Right scripts'],['运算符','Operator']],
    xleftarrow:arrow,xrightarrow:arrow,boxed:['m',expr],substack:['m',['行','Rows']],
    intertext:['m',text],tag:['s m',['不加括号','Without parentheses'],['公式编号','Equation tag']],
    operatorname:operator,text:['m',text],boldsymbol:['m',expr],pmb:['m',expr],
  },
  mathtools:{
    ...sameSignature('xleftrightarrow xLeftarrow xRightarrow xLeftrightarrow xrightharpoondown xrightharpoonup '+
      'xleftharpoondown xleftharpoonup xleftrightharpoons xrightleftharpoons xlongrightarrow xlongleftarrow '+
      'xhookleftarrow xhookrightarrow xmapsto xLongrightarrow xLongleftarrow',arrow),
    ...sameSignature('overbracket underbracket',['o o m',thickness,['括号高度','Bracket height'],expr]),
    ...sameSignature('mathllap mathclap mathrlap cramped',['o m',style,expr]),
    prescript:['m m m',['左上标','Left superscript'],['左下标','Left subscript'],base],
    smashoperator:['o m',['侧边','Sides'],['运算符','Operator']],
    shortintertext:['m',text],Aboxed:['m',['等式','Equation']],
  },
  bm:{bm:['m',expr],hm:['m',expr],heavysymbol:['m',expr],boldsymbol:['m',expr]},
  'unicode-math':sameSignature('symup symit symbf symsf symtt symbb symfrak symcal symscr symbfit symbfup '+
    'symbfscr symbfcal symbffrak symsfup symsfit symbfsf symbfsfup symbfsfit symnormal',['m',expr]),
  mathrsfs:{mathscr:['m',['大写字母','Capital letters']]},
  booktabs:{
    ...sameSignature('toprule midrule bottomrule',['o',thickness]),
    cmidrule:['o d() m',thickness,['裁短','Trim'],['列范围','Column range']],
    addlinespace:['o',['行间距','Row spacing']],
    specialrule:['m m m',thickness,['上间距','Space above'],['下间距','Space below']]},
  multirow:{multirow:['o m o m o m',['垂直对齐','Vertical alignment'],['行数','Row span'],['支撑','Big struts'],
    ['宽度','Width'],['垂直偏移','Vertical shift'],['单元格','Cell']]},
  colortbl:{
    rowcolor:['o m o o',['颜色模型','Color model'],['行颜色','Row color'],['左侧外延','Left overhang'],['右侧外延','Right overhang']],
    cellcolor:['o m',['颜色模型','Color model'],['单元格颜色','Cell color']],
    arrayrulecolor:['o m',['颜色模型','Color model'],['线条颜色','Rule color']],
  },
  physics:{
    ...sameSignature('derivative dv functionalderivative fderivative fdv',derivative),
    ...sameSignature('partialderivative pderivative pdv',['s o m g g d()',...derivative.slice(1,-1),
      ['第二变量','Second variable'],operand]),
    ...sameSignature('differential dd variation var',['o g d()',order,variable,operand]),
    ...sameSignature('vectorbold vb vectorarrow va vectorunit vu',['s m',['粗斜体','Bold italic'],['向量','Vector']]),
    ...sameSignature('gradient grad divergence div curl laplacian',['g o d()',...brackets]),
    ...sameSignature('quantity qty',[sizeTokens+' g o d() d||',...sizes,...brackets,bars]),
    ...sameSignature('pqty bqty Bqty vqty absolutevalue abs norm order',['s '+sizeTokens+' m',fixed,...sizes,expr]),
    ...sameSignature('poissonbracket pb commutator comm anticommutator acommutator acomm',
      ['s '+sizeTokens+' m m',fixed,...sizes,['左操作数','Left operand'],['右操作数','Right operand']]),
    ...sameSignature('principalvalue pv PV Re Im',['g',expr]),
    ...sameSignature('qqtext qq',['s m',['省略前置间距','Omit leading space'],text]),
    ...sameSignature('innerproduct braket ip outerproduct dyad op ketbra',['s m g',fixed,leftState,rightState]),
    bra:['s m',fixed,leftState],ket:['s m',fixed,rightState],
    ...sameSignature('expectationvalue expval ev',['s s m g',fixed,compact,observable,['量子态','State']]),
    vev:['m',observable],
    ...sameSignature('matrixelement matrixel mel',['s s m m m',fixed,compact,leftState,observable,rightState]),
    ...sameSignature('matrixquantity mqty smallmatrixquantity smqty',['s g o d() d||',alternate,...brackets,bars]),
    ...sameSignature('pmqty Pmqty bmqty vmqty matrixdeterminant mdet spmqty sPmqty sbmqty svmqty smallmatrixdeterminant smdet',
      ['m',['矩阵内容','Matrix entries']]),
    ...sameSignature('identitymatrix imat',['m',['维数','Dimension']]),
    ...sameSignature('xmatrix xmat',['s m m m',['显示下标','Include indices'],['元素','Entry'],rows,columns]),
    ...sameSignature('zeromatrix zmat',['m g',rows,columns]),
    ...sameSignature('paulimatrix pmat',['m',['泡利矩阵索引','Pauli matrix index']]),
    ...sameSignature('diagonalmatrix dmat antidiagonalmatrix admat',['o m',['填充值','Fill value'],['对角元素','Diagonal entries']]),
    flatfrac:pair,
  },
  siunitx:{
    num:['o m',options,number],unit:['o m',options,units],qty:['o m m',options,number,units],
    numlist:['o m',options,numbers],qtylist:['o m m',options,numbers,units],
    numrange:['o m m',options,start,end],qtyrange:['o m m m',options,start,end,units],
    numproduct:['o m',options,factors],qtyproduct:['o m m',options,factors,units],
    complexnum:['o m',options,complex],complexqty:['o m m',options,complex,units],
    tablenum:['o m',options,number],
    SI:['o m o m',options,number,['前置单位','Preunit'],units],si:['o m',options,units],
    SIlist:['o m m',options,numbers,units],SIrange:['o m m m',options,start,end,units],
    ang:['o m',options,['角度','Angle']],
  },
  hologo:{hologo:['m',['标志名','Logo name']],Hologo:['m',['标志名','Logo name']]},
  todonotes:{todo:['o m',options,['待办事项','Task']],missingfigure:['o m',options,['图片说明','Description']]},
  pifont:{ding:['m',['符号编号','Symbol number']],Pisymbol:['m m',['字体','Font'],['符号编号','Symbol number']]},
  nicefrac:{nicefrac:fraction},
  faktor:{faktor:fraction},
  units:{unit:['o m',number,units],unitfrac:['o m m',number,['分子单位','Numerator unit'],['分母单位','Denominator unit']]},
  extarrows:sameSignature('xlongequal xLongleftrightarrow xlongleftrightarrow xLeftrightarrow xleftrightarrow '+
    'xLongleftarrow xLongrightarrow xlongleftarrow xlongrightarrow',arrow),
  polynom:{
    polylongdiv:['o m m',options,['被除式','Dividend'],['除式','Divisor']],
    polyhornerscheme:['o m',options,polynomial],
    polyprint:['m',polynomial],polyfactorize:['m',polynomial],
  },
  tensor:{
    tensor:['s o m m',tight,['左指标','Left indices'],['张量','Tensor'],indices],
    indices:['s m',tight,indices],
    nuclide:['o o m',['质量数','Mass number'],['原子序数','Atomic number'],['元素','Element']],
  },
  relsize:{
    textlarger:['o m',steps,text],textsmaller:['o m',steps,text],textscale:['m m',['倍率','Scale'],text],
    mathlarger:['m',expr],mathsmaller:['m',expr],
  },
  dsfont:{mathds:['m',['字母','Letters']]},
  bbold:{textbb:['m',text]},
  yhmath:{wideparen:['m',expr],widering:['m',expr]},
  cancel:{...sameSignature('cancel bcancel xcancel',['m',expr]),cancelto:['m m',['目标值','Target value'],expr]},
  braket:sameSignature('bra ket braket Bra Ket Braket set Set',['m',expr]),
  slashed:{slashed:['m',expr]},
  xfrac:{sfrac:['o m o m',['样式','Style'],['分子','Numerator'],['分隔符','Separator'],['分母','Denominator']]},
  adjustbox:{adjustbox:['m m',options,text]},
  graphicx:{
    rotatebox:['o m m',options,['角度','Angle'],text],
    resizebox:['s m m m',['总高','Total height'],['宽度','Width'],['高度','Height'],text],
    scalebox:['m o m',['水平倍率','Horizontal scale'],['垂直倍率','Vertical scale'],text],
    reflectbox:['m',text],
  },
  bookmark:{bookmark:['o m',options,['书签标题','Bookmark title']]},
  nomencl:{nomenclature:['o m m',['排序前缀','Sort prefix'],['符号','Symbol'],['释义','Description']]},
  subfiles:{subfile:['m',file],subfileinclude:['m',file]},
  needspace:{needspace:['m',['所需高度','Required height']],Needspace:['s m',['齐底','Flush bottom'],['所需高度','Required height']]},
  fancyvrb:{...sameSignature('UseVerbatim BUseVerbatim LUseVerbatim',['o m',options,['代码名称','Listing name']]),
    VerbatimInput:['o m',options,file],BVerbatimInput:['o m',options,file],LVerbatimInput:['o m',options,file]},
  svg:{includesvg:['o m',options,file],includeinkscape:['o m',options,file]},
  pdfpages:{includepdf:['o m',options,file],includepdfmerge:['o m',options,['文件与页码','Files and pages']]},
  caption:{captionbox:boxCaption(['题注','Caption']),captionof:['s m o m',['不编号','Unnumbered'],['类型','Type'],['短题注','Short caption'],text]},
  makecell:{makecell:['s o m',['加间距','Extra spacing'],['对齐','Alignment'],text],thead:['s o m',['加间距','Extra spacing'],['对齐','Alignment'],text]},
  cleveref:{crefrange:['s m m',['无链接','Unlinked'],start,end],Crefrange:['s m m',['无链接','Unlinked'],start,end]},
  hyperref:{hyperlink:['m m',label,text],hypertarget:['m m',label,text],texorpdfstring:['m m',text,['PDF 文字','PDF text']]},
  mhchem:{ce:['m',formula],cesplit:['m m',['分隔规则','Split rules'],formula]},
  chemfig:{chemfig:['o m',options,['分子结构','Molecular structure']]},
};

// Only literal document-level declarations establish a preview. An input,
// hook, conditional assignment or local redefinition may change state.
function literalFlags(preamble){
  const flags=new Map();
  let loaded=false;
  for(const t of sourceStructure(preamble)){
    if(t.kind==='begin'&&t.topLevel&&t.value==='\\begin{document}')break;
    if(t.kind==='group'||t.kind==='comment'||t.kind==='blank')continue;
    if(!t.topLevel||t.kind!=='command')return;
    if(t.value==='\\documentclass')continue;
    if(t.value==='\\usepackage'||t.value==='\\RequirePackage'){
      const list=/^\s*\{([a-zA-Z, -]+)\}/.exec(preamble.slice(t.end));
      if(list?.[1].split(',').some(n=>n.trim()==='etoolbox'))loaded=true;
      continue;
    }
    const action=/^\\(new)?(toggle|bool)(true|false)?$/.exec(t.value);
    const key=/^\s*\{([a-zA-Z][a-zA-Z0-9]*)\}/.exec(preamble.slice(t.end));
    if(!loaded||!action||!key||Boolean(action[1])===Boolean(action[3]))return;
    const name='if'+action[2]+':'+key[1];
    if(flags.has(name)===!!action[1])return;
    flags.set(name,action[3]==='true');
  }
  return flags;
}

export function packageCommands(packages,preamble=''){
  const loaded=new Set(packages.map(pkg=>pkg.name));
  if(amsmathProviders.some(pkg=>loaded.has(pkg)))loaded.add('amsmath');
  if(loaded.has('units'))loaded.add('nicefrac');
  if(loaded.has('subcaption'))loaded.add('caption');
  if(loaded.has('amssymb'))loaded.add('amsfonts');
  if(loaded.has('xcolor'))loaded.delete('color');
  const commands=new Map();
  registerPrintCommands(commands,loaded);
  const glyphs=(owner,labels)=>{
    for(const [name,glyph] of Object.entries(labels))commands.set(name,{name,package:owner,slots:[],glyph});
  };
  if(loaded.has('xspace')&&!/\\(?:xspaceaddexceptions|xspaceremoveexception|catcode|let)\b/.test(preamble))
    commands.set('xspace',{name:'xspace',package:'xspace',slots:[]});
  if(loaded.has('orcidlink'))glyphs('orcidlink',{orcidlogo:'iD'});
  if(loaded.has('dingbat')){
    glyphs('dingbat',{eye:'👁︎',smallpencil:'✎',largepencil:'✐',carriagereturn:'↵',rightpointleft:'☜',leftpointright:'☞'});
    if(!loaded.has('amssymb'))glyphs('dingbat',{checkmark:'✓'});
  }
  if(loaded.has('mathtext'))for(const [name,letter] of textMathLetters(preamble))
    commands.set(name,{name,package:'mathtext',slots:[],glyph:letter});
  if(loaded.has('minted')!==loaded.has('minted2')){
    for(const name of ['mint','mintinline'])
      commands.set(name,{name,slots:[],literalCode:true,package:loaded.has('minted')?'minted':'minted2'});
  }
  for(const [name,key] of [['listings','lstinline'],['fancyvrb','Verb']]){
    if(!loaded.has(name))continue;
    const options=packages.find(pkg=>pkg.name===name)?.options??[];
    const simple=!options.length&&!/\\(?:lstset|fvset|RecustomVerbatimCommand|lstMakeShortInline)\b/.test(preamble);
    if(simple||name==='listings'&&!/\\(?:lstset|lstMakeShortInline)\b/.test(preamble))commands.set(key,{name:key,package:name,slots:[],
      ...(simple&&{kind:'literal'}),...(name==='listings'&&{literalCode:true})});
  }
  for(const name of loaded){
    if(!Object.hasOwn(packageSignatures,name))continue;
    const options=packages.find(pkg=>pkg.name===name)?.options??[];
    if(name==='eucal'&&loaded.has('euscript'))continue;
    if(name==='ifsym'){
      if(options.includes('misc'))glyphs(name,{Letter:'✉',Telephone:'☎'});
      if(options.includes('weather'))glyphs(name,{Sun:'☀',Cloud:'☁',SunCloud:'⛅︎',RainCloud:'🌧︎',SnowCloud:'🌨︎'});
    }
    const money=name==='eurosym'&&options.every(option=>['left','right','official'].includes(option))&&
      !(options.includes('left')&&options.includes('right'))&&
      !loaded.has('euro')&&!loaded.has('german')&&!loaded.has('ngerman')&&
      !/\\(?:umlauthigh|PassOptionsToPackage|let|renewcommand|def)\b/.test(preamble);
    if(money)commands.set('euro',{name:'euro',package:name,slots:[],money:true});
    if(name==='polyglossia'){
      const languages=[...staticCommands(preamble)].filter(token=>/^\\set(?:default|main)language$/.test(token.value));
      if(languages.length!==1||!preamble.startsWith('{english}',languages[0].end)||loaded.has('babel'))continue;
    }
    if(name==='babel'&&(!options.includes('english')||loaded.has('polyglossia')))continue;
    if(name==='subcaption'&&(loaded.has('subfig')||loaded.has('subfigure')))continue;
    const customUnits=name==='siunitx'&&(options.length||loaded.has('babel')||loaded.has('polyglossia')||
      /\\(?:sisetup|DeclareSIUnit|DeclareSIPrefix|PassOptionsToPackage)\b/.test(preamble));
    for(const [command,[signature,...labels]] of Object.entries(packageSignatures[name])){
      if(command==='Cube'&&!options.includes('misc'))continue;
      if(command==='widering'&&packages.some(pkg=>pkg.name==='yhmath'&&pkg.options?.includes('nowidering')))continue;
      // The optional arguments have different meanings across providers.
      if((command==='qty'&&loaded.has('physics')&&loaded.has('siunitx'))||(command==='unit'&&loaded.has('units')&&loaded.has('siunitx'))||
        (name==='braket'&&loaded.has('physics'))||
        (name==='physics'&&loaded.has('braket')&&Object.hasOwn(packageSignatures.braket,command))||
        (name==='mathrsfs'&&['unicode-math','mathalpha','mathalfa','eucal','euscript'].some(pkg=>loaded.has(pkg))))continue;
      const slots=documentCommandSignature(signature).map((slot,index)=>({...slot,label:labels[index]}));
      if(name==='makebox')slots[0].required=true;
      if(name==='bigdelim')slots[0].singleToken=true;
      commands.set(command,{name:command,slots,package:name,...(customUnits&&{customUnits:true}),
        ...(money&&{money:true,right:options.includes('right')}),
        ...(name==='nth'&&{options:packages.find(pkg=>pkg.name===name)?.options??[]})});
    }
  }
  if(loaded.has('etoolbox')){
    const flags=literalFlags(preamble);
    for(const name of ['iftoggle','ifbool'])commands.get(name).flags=flags;
  }
  // Keep the argument editor for imported MathJax material. Native mhchem
  // does not define \pu, so this compatibility form is not a package export.
  if(loaded.has('mhchem'))commands.set('pu',{name:'pu',package:'mhchem',slots:[{kind:'m',label:quantity}]});
  return commands;
}

// Measure with MathLive on the web; desktop keeps the compiled TeX geometry.
const packageMath={
  slashed:{slashed:'\\cancel{#1}'},
  bm:{bm:'\\boldsymbol{#1}'},
  mathtools:{mathclap:'\\class{lineae-math-clap}{\\mathrlap{#1}}'},
  'unicode-math':{
    symbb:'\\mathbb{#1}',symbf:'\\mathbf{#1}',symbfit:'\\boldsymbol{#1}',
    symit:'\\mathit{#1}',symup:'\\mathrm{#1}',symfrak:'\\mathfrak{#1}',
    symscr:'\\mathscr{#1}',symcal:'\\mathcal{#1}',symsf:'\\mathsf{#1}',symtt:'\\mathtt{#1}',
  },
};

export function packageMathMacros(packages){
  const macros=Object.create(null);
  for(const {name} of packages){
    for(const [command,def] of Object.entries(packageMath[name]??{}))
      macros[command]={args:1,def,captureSelection:false};
  }
  return macros;
}

const derivatives={dv:'\\mathrm{d}',pdv:'\\partial',fdv:'\\delta'};
const derivativeAlias={derivative:'dv',partialderivative:'pdv',pderivative:'pdv',functionalderivative:'fdv',fderivative:'fdv'};
export function verifiedPhysicsProvider(configuration,physics,preamble){
  return physics.loads.length===1&&!physics.owner?.opaque&&
      physics.owner?.scope==='document'&&!physics.diagnostics.length&&!configuration.optionClashes.length&&
      physics.effectiveOptions?.every(({key,value})=>value===null&&['italicdiff','uprightdiff','arrowdel','trig','notrig','bolddel'].includes(key))&&
      !/\\(?:let|[egx]?def|renewcommand|DeclareDocumentCommand|RenewDocumentCommand)\b/.test(preamble);
}

const physicsGroups={
  norm:{args:1,def:'\\left\\Vert #1\\right\\Vert'},
  braket:{args:2,def:'\\left\\langle #1\\middle|#2\\right\\rangle'},
};
const verbs=/^\\(?:norm|braket|qty|quantity|[fp]?dv|(?:partial|functional|[fp])?derivative)$/;

export function physicsMathMacros(latex,declared,{siunitx=false,italicdiff=false,groups=false}={}){
  if(!/\\(?:norm|braket|qty|quantity|[fp]?dv|(?:partial|functional|[fp])?derivative)/.test(latex))return null;
  const macros=Object.create(null), arities=new Map();
  for(const token of sourceStructure(latex,{groupMath:false})){
    if(token.kind!=='command'||!verbs.test(token.value))continue;
    const name=token.value.slice(1);
    if(declared.has(name)||name==='qty'&&siunitx)continue;
    const tail=latex.slice(token.index);
    if(orderedDerivative.test(tail))continue;
    const prefix=/^[ \t]*(.)/.exec(latex.slice(token.end))?.[1];
    const slots=Array.from({length:3},()=>({kind:'m'}));
    const read=count=>commandArguments(tail,{name,slots:slots.slice(0,count)},{requireEnd:false});
    let count=null;
    const kind=derivativeAlias[name]??name;
    if(physicsGroups[name]){
      if(!groups)continue;
      const {args}=physicsGroups[name];
      if(read(args))count=args;
    }else if(derivatives[kind]){
      if(kind==='pdv'&&read(3))count=3;
      else if(read(2))count=2;
      else if(read(1))count=1;
    }else if(prefix==='{'&&read(1))count=1;
    else if(/[([|]/.test(prefix??''))count=0;
    arities.set(name,!arities.has(name)||arities.get(name)===count?count:null);
  }
  for(const [name,args] of arities){
    if(args===null)continue;
    const kind=derivativeAlias[name]??name;
    if(physicsGroups[name]){
      macros[name]={...physicsGroups[name],captureSelection:false};
      continue;
    }
    const symbol=kind==='dv'&&italicdiff?'d':derivatives[kind];
    const def=args===3?'\\frac{\\partial^2 #1}{\\partial #2\\partial #3}':symbol
      ? '\\frac{'+symbol+(args===2?' #1':'')+'}{'+symbol+' #'+args+'}'
      : args===1?'\\left\\{#1\\right\\}':'';
    macros[name]={args,def,captureSelection:false};
  }
  return macros;
}

const scientific=/^([+\-]?(?:\d+(?:\.\d*)?|\.\d+))(?:[eE]([+\-]?\d+))?$/;
function numericString(value,latex=false){
  const parsed=scientific.exec(value.trim());
  if(!parsed)return null;
  const [,mantissa,power]=parsed;
  const [integer,fraction='']=mantissa.replace(/^[+-]/,'').split('.');
  const digits=integer.replace(/^0+/,'')||'0';
  const space=latex?'\\,':'\u202f';
  const sign=mantissa.startsWith('-')&&/[1-9]/.test(mantissa)?'-':'';
  const first=digits.length%3||3;
  const whole=digits.length<5?digits:digits.slice(0,first)+space+digits.slice(first).match(/\d{3}/g).join(space);
  const decimal=fraction.length<5?fraction:fraction.match(/\d{1,3}/g).join(space);
  const coefficient=sign+whole+(decimal?'.'+decimal:'');
  if(!power||!/[1-9]/.test(power))return coefficient;
  const exponent=(power.startsWith('-')?'-':'')+power.replace(/^[+-]?0*/,'');
  return coefficient+(latex?'\\times10^{'+exponent+'}':' × 10'+exponent.replace(/[-0-9]/g,digit=>'⁻⁰¹²³⁴⁵⁶⁷⁸⁹'['-0123456789'.indexOf(digit)]));
}

const siPrefixes={
  quetta:'Q',ronna:'R',yotta:'Y',zetta:'Z',exa:'E',peta:'P',tera:'T',
  deca:'da',deka:'da',femto:'f',atto:'a',zepto:'z',yocto:'y',ronto:'r',quecto:'q',
  giga:'G',mega:'M',kilo:'k',hecto:'h',deci:'d',centi:'c',milli:'m',micro:'μ',nano:'n',pico:'p'};
const abbreviations=(
  'A pA nA uA mA kA Hz mHz kHz MHz GHz THz mol fmol pmol nmol umol mmol kmol V pV nV uV mV kV '+
  'hl l ml ul hL L mL uL fg pg ng ug mg g kg W nW uW mW kW MW GW J uJ mJ kJ eV meV keV MeV GeV TeV '+
  'm pm nm um mm cm dm km K dB F fF pF nF uF mF H fH pH nH uH mH C nC uC mC T uT mT N mN kN MN '+
  'Pa kPa MPa GPa mohm kohm Mohm s as fs ps ns us ms'
).split(' ');
const siSymbols={
  ...Object.fromEntries(abbreviations.map(key=>[key,key.replace(/^u/,'μ').replace(/ohm$/,'Ω')])),
  metre:'m',meter:'m',second:'s',gram:'g',kilogram:'kg',ampere:'A',kelvin:'K',mole:'mol',candela:'cd',
  hertz:'Hz',newton:'N',pascal:'Pa',joule:'J',watt:'W',coulomb:'C',volt:'V',ohm:'Ω',siemens:'S',
  farad:'F',weber:'Wb',tesla:'T',henry:'H',radian:'rad',steradian:'sr',litre:'L',liter:'L',
  becquerel:'Bq',gray:'Gy',sievert:'Sv',katal:'kat',hectare:'ha',tonne:'t',dalton:'Da',
  arcminute:'′',arcsecond:'″',astronomicalunit:'au',decibel:'dB',neper:'Np',bel:'B',
  minute:'min',hour:'h',day:'d',degree:'°',degreeCelsius:'°C',electronvolt:'eV',percent:'%',
};

function unitString(value){
  if(/^[\w°Ωμ%/.·\s]+$/u.test(value.trim())&&value.trim())return value.trim();
  const parts=value.match(/\\[A-Za-z]+/g)??[];
  if(!parts.length||parts.join('')!==value.replace(/\s+/g,''))return null;
  const terms=[];
  let prefix='',inverse=false,power='';
  for(const part of parts){
    const key=part.slice(1);
    if(key==='per'&&!inverse&&!prefix&&!power)inverse=true;
    else if((key==='square'||key==='cubic')&&!prefix&&!power)power=key==='square'?'²':'³';
    else if(Object.hasOwn(siPrefixes,key)&&!prefix)prefix=siPrefixes[key];
    else if(Object.hasOwn(siSymbols,key)){
      terms.push({symbol:prefix+siSymbols[key],inverse,power});
      // By default \per applies only to the next unit, even in a product.
      prefix=power='';
      inverse=false;
    }else if((key==='squared'||key==='cubed')&&terms.length&&!prefix&&!inverse&&!power&&!terms.at(-1).power){
      terms.at(-1).power=key==='squared'?'²':'³';
    }else return null;
  }
  if(prefix||inverse||power)return null;
  return terms.map(({symbol,inverse,power})=>symbol+(inverse?'⁻'+(power||'¹'):power)).join('·');
}

function reactionLabel(value){
  // For simple reactions the source editor can display the conventional
  // glyphs immediately, while the TeX engine keeps the chemical grammar.
  const formula=/(?:[A-Z][a-z]?\d*)+/;
  const compound='(?:\\d+\\s*)?'+formula.source;
  const operators='(?:\\+|<=>|<->|->|<-)';
  const reaction=new RegExp('^'+compound+'(?:\\s*'+operators+'\\s*'+compound+')*$');
  if(!reaction.test(value.trim()))return null;
  return value.trim().replace(/\s*(<=>|<->|->|<-|\+)\s*/g,(_,operator)=>
    ' '+({'<=>':'⇌','<->':'↔','->':'→','<-':'←','+':'+'}[operator])+' ')
    .replace(/(^| )(\d+)\s*(?=[A-Z])/g,'$1$2\u202f')
    .replace(/([A-Za-z])(\d+)/g,(_,letter,count)=>letter+count.replace(/\d/g,digit=>'₀₁₂₃₄₅₆₇₈₉'[Number(digit)]));
}

export function packageCommandLabel(command,call){
  const value=call.slots[0]?.value;
  if(command.package==='ifsym'&&command.name==='Cube'&&/^[1-6]$/.test(value))
    return '⚀⚁⚂⚃⚄⚅'[Number(value)-1];
  if(command.package==='hologo'&&/^(?:LaTeX|TeX|XeTeX|XeLaTeX|LuaTeX|LuaLaTeX|BibTeX|pdfTeX|pdfLaTeX)$/.test(value))
    return value;
  if(command.package==='bbold'&&command.name==='textbb'&&/^[A-Za-z0-9]+$/.test(value)){
    const exceptions={C:'ℂ',H:'ℍ',N:'ℕ',P:'ℙ',Q:'ℚ',R:'ℝ',Z:'ℤ'};
    return value.replace(/./g,c=>exceptions[c]??String.fromCodePoint(c.charCodeAt(0)+
      (c<'A'?0x1d7d8-48:c<'a'?0x1d538-65:0x1d552-97)));
  }
  if(command.package==='orcidlink'){
    const args=call.slots.map(s=>s.value);
    const id=args[command.name==='orcidlinki'||command.name==='orcidlinkX'?1:0];
    if(!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(id)||args.some(s=>/[\\{}%#$&^_~]/.test(s)))return null;
    const before=command.name==='orcidlinki'||command.name==='orcidlinkX'?value:'';
    const after=command.name==='orcidlinkf'?'https://orcid.org/'+id:command.name==='orcidlinkc'?id:args[2];
    return [before,'iD',after].filter(Boolean).join('\u2009');
  }
  if(command.package==='nth'&&command.name==='nth'&&/^-?\d{1,9}$/.test(value)){
    const n=Number(value),last=Math.abs(n)%100;
    const regular=n<0&&!command.options.includes('negative')||last>=11&&last<=13;
    const suffix=regular?'th':(['th','st','nd','rd'][last%10]??'th');
    const raised={th:'ᵗʰ',st:'ˢᵗ',nd:'ⁿᵈ',rd:'ʳᵈ'};
    return String(n).replace('-','−')+(command.options.includes('super')?raised[suffix]:suffix);
  }
  if(command.package==='eurosym'&&command.money){
    if(command.name==='euro')return '€';
    if(/^\d+(?:[,.]\d+)?$/.test(value))return command.right?value+'\u2009€':'€\u2009'+value;
  }
  if(command.package==='pifont'&&command.name==='ding'&&/^(?:51|52|55|56)$/.test(value))
    return {51:'✓',52:'✔',55:'✗',56:'✘'}[value];
  if(command.package==='doi'&&/^10\.\d+\/[^\s\\{}%]+$/.test(value))return 'doi:'+value;
  if(['seqsplit','hyphenat'].includes(command.package)&&value&&!/[\\{}%$#^&_~]/.test(value))return value;
  if(command.package==='babel'||command.package==='polyglossia'){
    if(command.package==='babel'&&call.slots[0].value!=='english')return null;
    const text=call.slots.at(-1).value;
    return /^[a-zA-Z0-9]+(?:[ -][a-zA-Z0-9]+)*[.!?]?$/.test(text)?text:null;
  }
  if(command.package==='mhchem'&&command.name==='ce')return reactionLabel(call.slots[0].value);
  if(command.package!=='siunitx')return extensionLabel(command,call);
  if(command.customUnits)return null;
  if(command.name==='qtyrange'||command.name==='numrange'){
    const [options,from,to,units]=call.slots;
    const phrase=options.present?/^\s*range-phrase\s*=\s*\{( [a-zA-Z]+ )\}\s*$/.exec(options.value)?.[1]:' to ';
    const a=numericString(from.value),b=numericString(to.value);
    const unit=units?unitString(units.value):'';
    if(!phrase||!a||!b||units&&!unit)return null;
    const suffix=unit?'\u202f'+unit:'';
    return a+suffix+phrase+b+suffix;
  }
  if(call.slots[0]?.present)return null;
  const [,first,second]=call.slots;
  const name=command.name;
  if(name==='unit'||name==='si')return unitString(first.value);
  if(name==='ang'){
    const parts=first.value.split(';');
    if(parts.length>3||parts.some(part=>part.trim()&&!/^[+-]?\d+(?:\.\d+)?$/.test(part.trim())))return null;
    return parts.map((part,index)=>part.trim()?part.trim()+'°′″'[index]:'').join('')||null;
  }
  if(name==='SI'&&second.present)return null;
  let values=[first.value],separator='';
  if(name.endsWith('range')){
    values.push(second.value);
    separator=' – ';
  }else if(name.endsWith('list')||name.endsWith('product')){
    const product=name.endsWith('product');
    values=first.value.split(product?'x':';');
    separator=product?' × ':', ';
  }
  const quantities=values.map(value=>numericString(value));
  if(quantities.some(value=>!value))return null;
  if(!['qty','SI','qtylist','SIlist','qtyrange','SIrange','qtyproduct','complexqty'].includes(name))
    return quantities.join(separator);
  const unit=unitString(call.slots.at(-1).value);
  if(!unit)return null;
  return quantities.map(value=>value+'\u202f'+unit).join(separator);
}

// MathLive accepts mandatory macro arguments. Give each verified optional
// order and arity its own spelling and leave the braced arguments editable.
const orderedDerivative=/^\\(dv|pdv|fdv|derivative|pderivative|fderivative|partialderivative|functionalderivative)[ \t]*\[([0-9]+|[A-Za-z])\]/;
const derivativeSlots=documentCommandSignature('o m g g');
function orderedCall(source,physics){
  const header=orderedDerivative.exec(source);
  if(!header||physics.declared.has(header[1]))return null;
  const [,name,order]=header,kind=derivativeAlias[name]??name;
  const call=commandArguments(source,{name,slots:derivativeSlots},{requireEnd:false});
  if(!call||call.slots[3].present||call.slots.some(slot=>slot.present&&!slot.value.trim()))return null;
  const args=call.slots[2].present?2:1;
  const d=kind==='dv'&&physics.italicdiff?'d':derivatives[kind];
  const power='^{'+order+'}';
  const def='\\frac{'+d+power+(args===2?' #1':'')+'}{'+d+' #'+args+power+'}';
  return {args,def,end:header[0].length};
}

// Accept derivatives, norms and two-state inner products with literal arguments.
// Keep unrelated commands and unsupported delimiters on the source surface.
export function verifiedDerivativeFormula(latex,declared){
  if(/\\lineaeDerivative|[^\\A-Za-z0-9{}\[\]+=\- \t^]|\^(?![0-9])/.test(latex))return false;
  const physics={declared};
  const projection=scientificFormulaProjection(latex,{siunitx:false,physics});
  const plain=physicsMathMacros(latex,declared,{groups:true});
  const projected=projection?.project(latex)??latex;
  if(/[\[\]]/.test(projected))return false;
  let seen=false;
  for(const token of sourceStructure(projected,{groupMath:false})){
    if(token.kind!=='command')continue;
    const name=token.value.slice(1);
    if(!projection?.macros[name]&&!((derivatives[derivativeAlias[name]??name]||physicsGroups[name])&&plain?.[name]))return false;
    seen=true;
  }
  return seen;
}

const scientificAlias=/\\(?:lineaeNumericValue[A-Z]+(?![A-Za-z@])(?:\{\})?|lineae(?:Derivative|Package)[A-Z]+(?![A-Za-z@]))/g;
export function scientificFormulaProjection(latex,{siunitx=true,physics=null,prefixes=null}={}){
  if(!(prefixes?.size||physics&&latex.includes('[')||siunitx&&latex.includes('\\num')))return null;
  if(/\\lineae(?:NumericValue|Derivative|Package)/.test(latex))return null;
  const bySource=new Map(),authored=new Map(),macros=Object.create(null);
  function calls(source,visit){
    let skip=0;
    for(const token of sourceStructure(source,{groupMath:false})){
      if(token.kind!=='command'||token.index<skip)continue;
      if(prefixes?.size){
        const special=[...prefixes.values()].find(({prefix})=>source.startsWith(prefix,token.index));
        if(special){
          skip=token.index+special.prefix.length;
          visit(token.index,skip,special.args,special.def,true);
          continue;
        }
      }
      if(siunitx&&token.value==='\\num'){
        const call=commandArguments(source.slice(token.index),{name:'num',slots:[{kind:'o'},{kind:'m'}]},{requireEnd:false});
        const def=call&&!call.slots[0].present&&numericString(call.slots[1].value,true);
        if(!def)return false;
        visit(token.index,token.index+call.end,0,def);
      }else if(physics&&verbs.test(token.value)){
        const call=orderedCall(source.slice(token.index),physics);
        if(call)visit(token.index,token.index+call.end,call.args,call.def);
      }
    }
    return true;
  }
  const complete=calls(latex,(from,to,args,def,custom)=>{
    const source=latex.slice(from,to),key=args+source;
    if(bySource.has(key))return;
    const suffix=String(bySource.size).replace(/\d/g,digit=>String.fromCharCode(65+Number(digit)));
    const name=(custom?'lineaePackage':args?'lineaeDerivative':'lineaeNumericValue')+suffix;
    bySource.set(key,'\\'+name+(args?'':'{}'));
    authored.set('\\'+name,source);
    macros[name]={args,def,captureSelection:!args};
  });
  if(!complete||!authored.size)return null;
  return {macros,project(source){
    let start=0,projected='';
    calls(source,(from,to,args)=>{
      const alias=bySource.get(args+source.slice(from,to));
      if(alias){projected+=source.slice(start,from)+alias;start=to;}
    });
    return projected+source.slice(start);
  },restore(source){
    return source.replace(scientificAlias,alias=>authored.get(alias.replace(/\{\}$/,''))??alias);
  }};
}
