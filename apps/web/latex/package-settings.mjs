import {groupEnd, skipTrivia, staticCommands} from './source-structure.mjs';

// An option declaration describes a load flag. Never evaluate its TeX body.
export function projectPackageOptions(name,source){
  const choices=new Map();
  for(const token of staticCommands(source)){
    if(token.value==='\\endinput'||token.value==='\\ProcessOptions')break;
    const start=skipTrivia(source,token.end);
    if(token.value==='\\ProvidesPackage'&&name==='pbsifont'&&
      /^\{pbsifont\}\s*\[2001\/06\/19\s+Set whether pbsi font is invoked \(JH\)\]/.test(source.slice(start))){
      return {switches:[[['笔刷字体（外部定义优先）','Brush script (external setting wins)'],[
        ['yes',['启用','On']],['no',['关闭','Off']],
      ]]]};
    }
    if(!['\\DeclareOption','\\DeclareVoidOption'].includes(token.value)||source[start]!=='{')continue;
    const end=groupEnd(source,start);
    if(end<0)break;
    const option=source.slice(start+1,end-1);
    const body=skipTrivia(source,end);
    if(/^[a-zA-Z0-9_.:-]+$/.test(option)&&source[body]==='{'&&groupEnd(source,body)>0)
      choices.set(option,[option,[option,option]]);
  }
  return {choices:[...choices.values()]};
}

// A single key/value group, optionally preceded by a target.
// Load options and declarations have separate ranges and different lifetimes.
const setting=(command,zh,en,choices)=>({command,title:[zh,en],choices});
const key=(name,zh,en,value)=>[name,[zh,en],value];
// A selector owns one mutually exclusive flag family. These affect loading,
// independent of any later setup command in the same preamble.
const limits=(prefix,zh,en)=>[[zh,en],[
  key(prefix+'limits','上下','Above and below'),key('no'+prefix+'limits','右侧','At the side'),
]];
const output=[['输出','Output'],[key('draft','草稿','Draft'),key('final','最终稿','Final')]];
const graphics=[output,[['设置页面大小','Set page size'],[
  key('setpagesize','是','Yes'),key('nosetpagesize','否','No'),
]]];
export const packageSwitches={
  authblk:[
    [['单位排版','Affiliations'],[key('blocks','分组','Blocks'),key('noblocks','脚注','Footnotes'),
      ...[2,3,4,5,6].map(n=>key('max'+n,'最多 '+n+' 个分组','Up to '+n+' blocks'))]],
    [['作者字体','Author font'],[key('auth-sc','小型大写','Small caps'),key('auth-sc-lg','大号小型大写','Large small caps'),
      key('auth-lg','大号','Large')]],
  ],
  fancyref:[
    [['引用语言','Reference language'],[key('english','英语','English'),key('german','德语','German')]],
    [['引用格式','Reference format'],[key('plain','简洁','Plain'),key('vario','含相对页码','Relative page')]],
    [['间隔','Spacing'],[key('loose','宽松','Loose'),key('tight','紧凑','Tight')]],
  ],
  'biblatex-chicago':[[['引文体系','Citation system'],[
    key('notes','注释与书目','Notes and bibliography'),key('authordate','作者与年份','Author and date'),
    key('authordate-trad','传统作者年份','Traditional author and date'),
    key('notes16','注释（第 16 版）','Notes (16th ed.)'),key('authordate16','作者年份（第 16 版）','Author and date (16th ed.)'),
    key('authordate-trad16','传统作者年份（第 16 版）','Traditional author and date (16th ed.)'),
  ]]],
  amsrefs:[[['标签格式','Label format'],[
    key('numeric','数字','Numeric'),key('alphabetic','字母','Alphabetic'),
    key('shortalphabetic','短字母','Short alphabetic'),key('author-year','作者与年份','Author and year'),
  ]]],
  hicite:[[['文书格式','Document style'],[
    key('review','法学评论','Law review'),key('journal','期刊','Journal'),
    key('memo','备忘录','Memorandum'),key('brief','诉讼文书','Brief'),
  ]]],
  eurosym:[
    [['符号位置','Symbol position'],[key('left','金额前','Before amount'),key('right','金额后','After amount')]],
    [['欧元符号','Euro symbol'],[key('official','标准','Official'),key('gen','合成','Generated'),
      key('gennarrow','窄体','Narrow'),key('genwide','宽体','Wide')]],
  ],
  'old-arrows':[[['箭头字形','Arrow glyphs'],[key('old','旧式','Old'),key('new','新式','New')]]],
  physics:[
    [['微分符号','Differential d'],[key('uprightdiff','正体','Upright'),key('italicdiff','斜体','Italic')]],
    [['梯度符号','Nabla'],[key('bolddel','粗体','Bold'),key('arrowdel','带箭头','With arrow')]],
    [['三角函数','Trigonometric functions'],[key('trig','宏包格式','Physics'),key('notrig','原始格式','Original')]],
  ],
  amsmath:[
    [['公式编号','Equation numbers'],[key('leqno','左侧','Left'),key('reqno','右侧','Right')]],
    [['拆分公式编号','Split equation tags'],[key('centertags','居中','Centered'),key('tbtags','首行或末行','First or last line')]],
    limits('int','积分限','Integral limits'),limits('sum','求和限','Sum limits'),limits('name','具名算子上下限','Named operator limits'),
    [['对齐环境左间距','Space before aligned math'],[key('alignedleftspaceyes','始终','Always'),
      key('alignedleftspaceno','从不','Never'),key('alignedleftspaceyesifneg','仅负间距后','After negative space')]],
  ],
  fullpage:[
    [['页边距','Margins'],[key('in','1 英寸','1 inch'),key('cm','1.5 厘米','1.5 cm')]],
    [['页面样式','Page style'],[key('plain','仅页码','Page number'),key('empty','空白','Empty'),
      key('headings','自动页眉','Running headings'),key('myheadings','自定义页眉','Custom headings')]],
  ],
  ulem:[
    [['强调','Emphasis'],[key('normalem','原始样式','Original'),key('ULforem','下划线','Underline')]],
    [['粗体','Bold text'],[key('normalbf','原始样式','Original'),key('UWforbf','波浪线','Wavy underline')]],
  ],
  graphicx:graphics,graphics,pdfpages:[output],
  units:[[['单位间距','Unit spacing'],[key('tight','紧凑','Tight'),key('loose','宽松','Loose')]]],
  nicefrac:[[['分数形式','Fraction style'],[key('nice','斜式','Diagonal'),key('ugly','普通','Ordinary')]]],
  esint:[limits('int','积分限','Integral limits')],
  eucal:[[['书法体命令','Script alphabet'],[key('mathcal','\\mathcal','\\mathcal'),key('mathscr','\\mathscr','\\mathscr')]]],
};

const width=key('width','宽度','Width','8cm');
const height=key('height','高度','Height','5cm');
const numbers=key('numbers','行号位置','Line numbers','left');
const breaklines=key('breaklines','自动折行','Wrap long lines','true');
const frame=key('frame','边框','Frame','single');
const caption=[
  key('font','字号','Caption font','small'),key('labelfont','标签样式','Label font','bf'),
  key('position','位置','Position','bottom'),key('skip','与正文间距','Separation','6pt'),
];
const code=[numbers,frame,key('tabsize','制表宽度','Tab width','4')];
export const setupTargets={
  setlist:['itemize','enumerate','description'].flatMap(type=>[type,...[1,2,3,4].map(n=>type+','+n)]),
  captionsetup:['figure','table','subfigure','subtable'],
  setminted:['python','javascript','c','cpp','java','rust','bash','latex'],
  ExecuteBibliographyOptions:['article','book','inproceedings','online','thesis'],
};

// Library imports are ordered lists of names. They are not key/value defaults.
export const packageLibraries={
  tikz:{command:'usetikzlibrary',title:['TikZ 库','TikZ libraries'],
    names:['arrows.meta','positioning','calc','fit','backgrounds','patterns','shapes.geometric','matrix',
      'decorations.pathmorphing','decorations.markings','intersections','angles','quotes','graphs','trees']},
  pgfplots:{command:'usepgfplotslibrary',title:['绘图库','Plot libraries'],
    names:['groupplots','fillbetween','statistics','polar','ternary','dateplot','units','colormaps']},
  tcolorbox:{command:'tcbuselibrary',title:['文本框库','Box libraries'],
    names:['breakable','skins','theorems','listings','raster','fitting','hooks','xparse','documentation']},
};

const mintedDefaults=setting('setminted','高亮代码','Highlighted code',[
    key('linenos','显示行号','Show line numbers'),breaklines,frame,key('style','配色方案','Highlight style','default'),
    key('tabsize','制表位宽度','Tab size','4'),key('firstnumber','起始行号','First line number','1'),
    key('firstline','首行','First line','1'),key('lastline','末行','Last line','10'),
    key('escapeinside','转义符','Escape delimiters','||'),key('mathescape','数学转义','Math escape'),
    key('autogobble','移除公共缩进','Remove common indentation'),
  ]);

export const packageSettings={
  hpstatement:setting('hpsetup','声明版本','Statement edition',[
    key('date','版本日期','Edition date','2021-01-01'),
  ]),
  polynom:setting('polyset','多项式计算','Polynomial calculations',[
    key('vars','变量','Variables','Xx'),key('style','长除法布局','Division style','A'),
    key('stage','显示步骤数','Steps to display','3'),key('showbase','求值点位置','Base position','middle'),
    key('showvar','显示变量','Show variable','true'),key('showmiddlerow','中间行','Middle row','true'),
    key('tutor','显示推导','Show working','true'),key('equalcolwidths','等宽列','Equal columns','true'),
    key('arraycolsep','列间距','Column separation','4pt'),
  ]),
  mathtools:setting('mathtoolsset','公式编号与对齐','Equation tags and alignment',[
    key('showonlyrefs','仅标记被引用的公式','Tag referenced equations only','true'),
    key('showmanualtags','保留手动编号','Keep manual tags','true'),
    key('centercolon','冒号居中','Center colons','true'),
  ]),
  enumitem:setting('setlist','列表间距与缩进','List spacing and indentation',[
    key('nosep','紧凑排列','Compact spacing'),key('leftmargin','左缩进','Left margin','*'),
    key('itemsep','项目间距','Item spacing','3pt'),key('topsep','列表上下间距','Space around list','4pt'),
    key('labelsep','标签间距','Label separation','0.5em'),key('parsep','段间距','Paragraph spacing','0pt'),
  ]),
  listings:setting('lstset','代码清单','Code listings',[
    key('language','语言','Language','Python'),...code,breaklines,key('basicstyle','字体样式','Base style','\\ttfamily\\small'),
    key('showstringspaces','标记字符串空格','Mark string spaces','false'),
  ]),
  fancyvrb:setting('fvset','逐字文本','Verbatim text',[...code,key('fontsize','字号','Font size','\\small')]),
  minted:mintedDefaults, minted2:mintedDefaults,
  tikz:setting('tikzset','绘图样式','Drawing styles',[
    key('every node/.style','节点样式','Node style','{draw,rounded corners}'),
    key('every path/.style','路径样式','Path style','{line width=0.6pt}'),
    key('every picture/.style','画布样式','Picture style','{scale=1}'),
  ]),
  'tikz-cd':setting('tikzcdset','交换图','Commutative diagrams',[
    key('row sep','行间距','Row separation','large'),key('column sep','列间距','Column separation','large'),
    key('arrows','箭头样式','Arrow style','{dashed}'),
  ]),
  pgfplots:setting('pgfplotsset','坐标轴与曲线','Axes and plots',[
    key('compat','兼容版本','Compatibility','1.18'),width,height,
    key('grid','网格','Grid','major'),key('samples','采样数','Samples','100'),
    key('legend pos','图例位置','Legend position','north east'),
  ]),
  circuitikz:setting('ctikzset','电路元件','Circuit components',[
    key('bipoles/length','元件长度','Bipole length','1.4cm'),
    key('label distance','标签间距','Label distance','2pt'),
  ]),
  chemfig:setting('setchemfig','分子结构','Molecular structure',[
    key('atom sep','原子间距','Atom separation','2em'),key('bond style','化学键样式','Bond style','{line width=0.6pt}'),
    key('angle increment','角度步长','Angle increment','45'),
  ]),
  mhchem:setting('mhchemoptions','化学式','Chemical formulas',[
    key('arrows','反应箭头','Reaction arrows','font'),key('version','语法版本','Syntax version','4'),
  ]),
  tcolorbox:setting('tcbset','文本框样式','Box style',[
    key('colback','填充色','Fill color','white'),key('colframe','边框色','Border color','black'),
    key('boxrule','线宽','Rule width','0.5pt'),key('arc','圆角','Corner radius','2mm'),width,
  ]),
  mdframed:setting('mdfsetup','边框与间距','Frame and spacing',[
    key('linecolor','线条颜色','Line color','black'),key('linewidth','线宽','Line width','0.5pt'),
    key('backgroundcolor','背景色','Background color','white'),key('innerleftmargin','左内边距','Inner left margin','8pt'),
  ]),
  caption:setting('captionsetup','题注样式','Caption style',caption),
  subcaption:setting('subcaptionsetup','子题注样式','Subcaption style',caption),
  pdfpages:setting('includepdfset','PDF 拼版','PDF page layout',[
    key('pages','页面范围','Page range','-'),key('nup','每张页数','Pages per sheet','2x1'),
    key('landscape','横向','Landscape','true'),key('scale','缩放','Scale','0.9'),
    key('pagecommand','逐页命令','Page command','{\\thispagestyle{empty}}'),
  ]),
  svg:setting('svgsetup','矢量图','SVG graphics',[width,height,
    key('inkscape','外部转换','Inkscape conversion','false'),key('inkscapelatex','TeX 文字层','TeX text overlay','false')]),
  adjustbox:setting('adjustboxset','尺寸限制与对齐','Size limits and alignment',[
    key('max width','最大宽度','Maximum width','\\linewidth'),key('max height','最大高度','Maximum height','0.8\\textheight'),
    key('valign','垂直对齐','Vertical alignment','c'),
  ]),
  hyperref:setting('hypersetup','链接与 PDF 属性','Links and PDF properties',[
    key('colorlinks','文字着色','Color link text','true'),key('linkcolor','内部链接','Internal link color','black'),
    key('citecolor','引用颜色','Citation color','blue'),key('urlcolor','网址颜色','URL color','blue'),
    key('bookmarksopen','展开书签','Expand bookmarks','true'),key('pdftitle','标题','PDF title','{}'),
  ]),
  bookmark:setting('bookmarksetup','目录书签','PDF bookmarks',[
    key('open','展开书签','Expand bookmarks','true'),key('numbered','包含编号','Include numbering','true'),
    key('depth','书签深度','Depth','3'),
  ]),
  biblatex:setting('ExecuteBibliographyOptions','参考文献与引文','Bibliography and citations',[
    key('sorting','排序规则','Sort order','nyt'),key('maxnames','姓名上限','Maximum names','3'),
    key('minnames','截断后姓名数','Names after truncation','1'),key('doi','显示 DOI','Include DOI','true'),
    key('url','显示网址','Include URLs','true'),
  ]),
  'biblatex-chicago':setting('ExecuteBibliographyOptions','书目链接','Bibliography links',[
    key('doi','显示 DOI','Include DOI','true'),key('url','显示网址','Include URLs','true'),
  ]),
  jurabib:setting('jurabibsetup','法律引文','Legal citations',[
    key('commabeforerest','后注前加逗号','Comma before postnote'),key('titleformat','标题格式','Title format','commasep'),
  ]),
  natbib:setting('setcitestyle','引文标点','Citation punctuation',[
    key('numbers','数字编号','Numeric citations'),key('authoryear','作者与年份','Author and year'),
    key('square','方括号','Square brackets'),key('round','圆括号','Parentheses'),
    key('citesep','分隔符','Separator','{;}'),
  ]),
  microtype:setting('microtypesetup','微排版','Microtypography',[
    key('protrusion','标点悬挂','Protrusion','true'),key('tracking','字距调整','Tracking','true'),
  ]),
  fontspec:setting('defaultfontfeatures','默认字体特性','Default font features',[
    key('Ligatures','连字','Ligatures','TeX'),key('Scale','缩放','Scale','MatchLowercase'),
    key('Numbers','数字样式','Numeral style','OldStyle'),
  ]),
  'unicode-math':setting('unimathsetup','数学字体样式','Math alphabet style',[
    key('math-style','字母样式','Letter style','ISO'),key('bold-style','粗体样式','Bold style','ISO'),
    key('sans-style','无衬线样式','Sans serif style','upright'),
  ]),
  ctex:setting('ctexset','中文格式','Chinese typography',[
    key('today','日期格式','Date format','small'),key('autoindent','首行缩进','First-line indentation','true'),
    key('contentsname','目录标题','Contents title','{目录}'),
  ]),
  xeCJK:setting('xeCJKsetup','中文间距与标点','CJK spacing and punctuation',[
    key('PunctStyle','标点样式','Punctuation style','quanjiao'),key('CJKglue','汉字间距','CJK glue','{\\hskip 0pt plus 0.08em}'),
  ]),
  siunitx:setting('sisetup','数值格式','Number formatting',[
    key('per-mode','单位相除','Division style','symbol'),key('round-mode','舍入方式','Rounding mode','places'),
    key('round-precision','精度','Precision','2'),key('group-digits','数字分组','Digit grouping','integer'),
    key('output-decimal-marker','小数点','Decimal marker','{.}'),
  ]),
};
