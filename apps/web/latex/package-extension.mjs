// Literal forms only. The catalog, package option picker and argument editor
// share provider names. No expansion or implicit package loads.
import {alphaSequence} from './counter-profile.mjs';
import {documentCommandSignature} from './command-signature.mjs';

const text=['文本','Text'],options=['选项','Options'],name=['名称','Name'],value=['值','Value'];
const number=['数值','Number'],unit=['单位','Unit'],expression=['表达式','Expression'];
const label=['标签','Label'],key=['键','Key'],file=['文件','File'],width=['宽度','Width'];
const body=['内容','Contents'],counter=['计数器','Counter'],environment=['环境','Environment'];
const title=['标题','Title'],short=['短标题','Short title'],position=['位置','Position'];
const code=['代码','Code'],language=['语言','Language'],format=['格式','Format'];
const one=['m',text],note=['o m',['编号','Mark'],text],named=['m',name],labelled=['m',label];
const arithmetic=['m m m',['左操作数','Left operand'],['右操作数','Right operand'],['结果命令','Result command']];
const sides=['m m',['左缩进','Left indent'],['右缩进','Right indent']];
const saveNotes=['o m',['新环境','New environment'],environment];
const sub=['o o m',['首个题注','First caption'],['第二个题注','Second caption'],body];
const box=['o o o m m',width,['高度','Height'],position,['对象或题注','Object or caption'],['题注或对象','Caption or object']];
const stack=['o m m',['下方','Below'],['上方','Above'],['主体','Base']];
const branch=['m m',['草稿内容','Draft content'],['终稿内容','Final content']];
const element=['o m',['分隔符','Separator'],text];
const path=['s m m',['仅指定目录','Restrict search'],['目录','Directory'],file];
const year=['年','Year'],month=['月','Month'],day=['日','Day'];
const stringPart=['m m o',text,['字符数','Characters'],['结果命令','Result command']];
const date=['m m m',day,month,year],iso=['m',['日期','Date']];
const columns=['m',['列格式','Column specification']];
const scale=['缩放比例','Scale'],oldstyle=['旧式数字','Old-style figures'];

export const extensionCommands={
  marginnote:{marginnote:['o m o',['左页边注','Left note'],['页边注','Margin note'],['垂直偏移','Vertical offset']]},
  endnotes:{endnote:note,endnotetext:note,endnotemark:['o',number],addtoendnotes:['m',code]},
  tablefootnote:{tablefootnote:note},
  lineno:{linenumbers:['o',['起始行号','First line']],linelabel:labelled,modulolinenumbers:['o',['间隔','Interval']]},
  fmtcount:{numberstringnum:['m o',number,['性别','Gender']],Numberstringnum:['m o',number,['性别','Gender']],
    ordinalnum:['m o',number,['性别','Gender']],binarynum:['m',number],hexadecimalnum:['m',number]},
  datetime2:{DTMdate:iso,DTMtime:['m',['时间','Time']],DTMsavedate:['m m',name,iso[1]],DTMusedate:named,
    DTMdisplaydate:['m m m m',year,month,day,['星期','Day of week']]},
  datetime:{formatdate:date,formattime:['m m m',['时','Hour'],['分','Minute'],['秒','Second']]},
  isodate:{printdate:iso,printdateTeX:iso},
  textcase:{MakeTextUppercase:one,MakeTextLowercase:one,NoCaseChange:one},
  mfirstuc:{makefirstuc:one,xmakefirstuc:one,emakefirstuc:one,capitalisewords:one},
  xstring:{StrLeft:stringPart,StrRight:stringPart,StrGobbleLeft:stringPart,StrGobbleRight:stringPart,
    StrLen:['m o',text,stringPart[3]]},
  xfp:{fpeval:['m',expression],inteval:['m',expression]},
  fp:{FPeval:['m m',['结果命令','Result command'],expression],FPprint:['m',number]},
  calculator:{MULTIPLY:arithmetic,ADD:arithmetic,SUBTRACT:arithmetic,DIVIDE:arithmetic},
  numprint:{numprint:['o m',unit,number]},
  xifthen:{ifthenelse:['m m m',['条件','Condition'],['成立','If true'],['不成立','If false']]},
  ifdraft:{ifdraft:branch,ifoptiondraft:branch},
  refcount:{setrefcountdefault:['m',value],getrefnumber:labelled,getpagerefnumber:labelled,
    setcounterref:['m m',counter,label],setcounterpageref:['m m',counter,label]},
  totcount:{total:['m',counter],totvalue:['m',counter],regtotcounter:['o m',options,counter]},
  'zref-user':{zref:['o m',['属性','Property'],label],zlabel:labelled},
  'zref-savepos':{zsavepos:labelled,zposx:labelled,zposy:labelled},
  translations:{GetTranslation:['m',key],GetTranslationFor:['m m',language,key]},
  translator:{translate:['o m',options,key]},
  contour:{contour:['o m m',['副本数','Copies'],['颜色','Color'],text],contourlength:['m',['轮廓宽度','Outline width']]},
  menukeys:{keys:element,menu:element,directory:element},
  ruby:{ruby:['m m',['正文','Base text'],['注音','Reading']]},
  scalefnt:{scalefont:['m',scale]},
  letterspace:{textls:['o m',['字距','Tracking'],text]},
  hanging:{hangpara:['m m',['缩进','Indent'],['起始行','Start line']]},
  tabto:{tabto:['s m',['允许向左','Allow backward movement'],position],TabPositions:['m',['制表位','Tab stops']],NumTabs:['m',number]},
  trimclip:{trimbox:['s m m',['指定边界框','Use bounding box'],['边距','Margins'],body],
    clipbox:['s m m',['指定边界框','Use bounding box'],['边距','Margins'],body]},
  collectbox:{collectbox:['o m o m',['前置代码','Before'],code,['后置代码','After'],body]},
  afterpage:{afterpage:['m',body]},
  'eso-pic':{AddToShipoutPictureFG:['s m',['仅当前页','Current page only'],code],
    AddToShipoutPictureBG:['s m',['仅当前页','Current page only'],code],AtPageCenter:['m',body]},
  everypage:{AddEverypageHook:['m',code],AddThispageHook:['m',code]},
  pagecolor:{newpagecolor:['m',['颜色','Color']]},
  multido:{multido:['m m m',['变量','Variables'],['次数','Iterations'],body]},
  dirtree:{dirtree:['m',['目录树','Directory tree']]},
  pgfmath:{pgfmathparse:['m',expression],pgfmathprintnumber:['o m',options,number]},
  pgf:{pgftext:['o m',options,text],pgfpoint:['m m',['横坐标','X'],['纵坐标','Y']]},
  pgfkeys:{pgfkeys:['m',options],pgfkeysvalueof:['m',key],pgfkeyssetvalue:['m m',key,value]},
  keyval:{setkeys:['m m',['键族','Family'],options]},
  'tikz-3dplot':{tdplotsetmaincoords:['m m',['极角','Polar angle'],['方位角','Azimuth']]},
  pgfplotstable:{pgfplotstabletypeset:['o m',options,['表格数据','Table data']]},
  datatool:{DTLread:['o m',options,file],DTLloadrawdb:['o m m',options,['数据库','Database'],file],
    DTLloaddb:['o m m',options,['数据库','Database'],file],DTLrowcount:['m',['数据库','Database']]},
  import:{import:path,subimport:path,inputfrom:path,subinputfrom:path,includefrom:path,subincludefrom:path},
  moreverb:{verbatimtabinput:['o m',['制表宽度','Tab size'],file],listinginput:['o m m',['间隔','Interval'],['起始行','First line'],file]},
  subfig:{subfloat:sub},subfigure:{subfigure:sub,subtable:sub},
  floatrow:{ffigbox:box,ttabbox:box,fcapside:box,floatsetup:['o m',['浮动体类型','Float type'],options]},
  topcapt:{topcaption:['o m',short,title]},
  bicaption:{bicaption:['o m o m',short,title,['第二短标题','Second short title'],['第二标题','Second title']]},
  bigstrut:{bigstrut:['o',position]},hhline:{hhline:['m',['横线格式','Rule pattern']]},
  forest:{forestset:['m',options]},
  bussproofs:{AxiomC:one,UnaryInfC:one,BinaryInfC:one,TrinaryInfC:one,LeftLabel:one,RightLabel:one},
  mdwlist:{suspend:['o m',name,environment],resume:['o m o',name,environment,options]},
  footnote:{makesavenoteenv:saveNotes},footnotehyper:{makesavenoteenv:saveNotes},
  aliascnt:{newaliascnt:['m m',['别名','Alias'],counter],aliascntresetthe:['m',counter]},
  chngcntr:{counterwithin:['s m m',['保留编号格式','Keep numbering format'],counter,['上级计数器','Parent counter']],
    counterwithout:['s m m',['保留编号格式','Keep numbering format'],counter,['上级计数器','Parent counter']]},
  titling:{pretitle:['m',code],posttitle:['m',code],preauthor:['m',code],postauthor:['m',code],predate:['m',code],postdate:['m',code]},
  titleps:{newpagestyle:['m o m',name,format,code],renewpagestyle:['m o m',name,format,code]},
  titletoc:{titlecontents:['m o m m m m o',['层级','Level'],['缩进','Indent'],['前置代码','Before'],
    ['有编号','Numbered'],['无编号','Unnumbered'],['页码','Page number'],['后置代码','After']]},
  newfloat:{DeclareFloatingEnvironment:['o m o o',options,name,['浮动体名称','Float name'],['目录标题','List title']]},
  amsxtra:{accentedsymbol:['m m',['符号命令','Symbol command'],expression]},
  euscript:{EuScript:['m',['字母','Letters']]},
  alphalph:{alphalph:['m',number],AlphAlph:['m',number]},
  stackrel:{stackrel:stack,stackbin:stack},
};

export const extensionEnvironments={
  supertabular:{supertabular:columns},blkarray:{blockarray:['o m',position,columns[1]]},
  varwidth:{varwidth:['o o o m',position,['高度','Height'],['内部对齐','Inner position'],width]},
  changepage:{adjustwidth:sides,'adjustwidth*':sides},
  paralist:{compactenum:['o',label],asparaenum:['o',label],inparaenum:['o',label]},
  tasks:{tasks:['o',options]},xsim:{exercise:['o',options]},
  exsheets:{question:['o o',options,['分值','Points']]},
  'thm-restate':{restatable:['o m m',title,environment,['重述命令','Restatement command']]},
  thmbox:{thmbox:['o m',options,title]},ocgx2:{ocg:['o m m m',options,name,['标识符','Identifier'],['初始可见性','Initial visibility']]},
  scrextend:{addmargin:['o m',['左边距','Left margin'],['边距','Margin']]},
};

export const extensionPresets={
  preview:[['active',['启用预览','Activate preview']],['displaymath',['独立公式','Display math']]],
  typearea:[['DIV',['版面分割数','Page divisions'],'10'],['BCOR',['装订补偿','Binding correction'],'5mm']],
  'scrlayer-scrpage':[['headsepline',['页眉分隔线','Header rule']],['footsepline',['页脚分隔线','Footer rule']]],
  textpos:[['showboxes',['显示边框','Show boxes']],['absolute',['绝对定位','Absolute positioning']]],
  ntheorem:[['thmmarks',['定理结束标记','End marks']]],
  footnotebackref:[['numberlinked',['链接脚注编号','Link footnote numbers'],'true']],
  hypcap:[['all',['全部浮动体','All floats']]],
  showkeys:[['notref',['隐藏引用键','Hide reference keys']]],
  mathpazo:[['slantedGreek',['倾斜希腊字母','Slanted Greek letters']]],helvet:[['scaled',scale,'0.92']],
  newtxtext:[['oldstyle',oldstyle]],newpxtext:[['oldstyle',oldstyle]],
  newtxmath:[['upint',['直立积分号','Upright integrals']]],newpxmath:[['upint',['直立积分号','Upright integrals']]],
  inconsolata:[['scaled',scale,'0.9']],tgpagella:[['scale',scale,'0.95']],tgheros:[['scale',scale,'0.95']],
  beramono:[['scaled',scale,'0.9']],eulervm:[['euler-digits',['欧拉数字','Euler digits']]],
};

// Only these declarations are also editable in the preamble. In particular,
// a body-only call or a control sequence inside a definition is not a default.
export const extensionSettings={
  titling:['pretitle','posttitle','preauthor','postauthor','predate','postdate'],
  titleps:['newpagestyle','renewpagestyle'],titletoc:['titlecontents'],
  newfloat:['DeclareFloatingEnvironment'],amsxtra:['accentedsymbol'],forest:['forestset'],
  aliascnt:['newaliascnt'],totcount:['regtotcounter'],footnote:['makesavenoteenv'],
  footnotehyper:['makesavenoteenv'],datetime2:['DTMsavedate'],contour:['contourlength'],
  floatrow:['floatsetup'],chngcntr:['counterwithin','counterwithout'],
};

const areas=[
  [['注释与引用','Notes and references'],'marginnote endnotes tablefootnote lineno refcount totcount zref-user zref-savepos footnotebackref footnote footnotehyper hypcap showkeys'],
  [['数字与日期','Numbers and dates'],'fmtcount datetime2 datetime isodate numprint alphalph calculator xfp fp'],
  [['文本与语言','Text and languages'],'textcase mfirstuc xstring translations translator contour menukeys ruby letterspace hanging tabto'],
  [['排版与字体','Typography and fonts'],'scalefnt euscript amsxtra mathpazo helvet newtxtext newpxtext newtxmath newpxmath inconsolata tgpagella tgheros beramono eulervm stackrel'],
  [['页面与页眉','Pages and headers'],'afterpage eso-pic everypage pagecolor changepage textpos preview typearea scrlayer-scrpage scrextend titling titleps titletoc'],
  [['绘图与数据','Drawing and data'],'dirtree pgfmath pgf pgfkeys tikz-3dplot pgfplotstable datatool forest bussproofs ocgx2'],
  [['浮动体与表格','Floats and tables'],'subfig subfigure floatrow topcapt bicaption bigstrut hhline supertabular blkarray varwidth newfloat trimclip collectbox'],
  [['习题与列表','Exercises and lists'],'paralist tasks xsim exsheets thm-restate thmbox mdwlist ntheorem'],
  [['文档工具','Document utilities'],'xifthen ifdraft multido keyval import moreverb aliascnt chngcntr'],
];
export const extensionCatalog=areas.flatMap(([label,names])=>names.split(' ').map(name=>({name,label})));

const conflicts=[
  ['subfig','subfigure','subcaption'],['footnote','footnotehyper'],['datetime','datetime2'],
  ['keyval','xkeyval'],['floatrow','float'],['xsim','exsheets'],
  ['euscript','eucal','mathalfa','mathalpha','unicode-math'],['ntheorem','amsthm'],
];

// Use the same argument reader as document-defined commands. Built-in
// package signatures never grant permission to edit an unbraced token.
export function extensionArguments(packages,kind,allPackages){
  if(!packages.length)return new Map();
  const providers=kind==='environment'?extensionEnvironments:extensionCommands;
  const loaded=new Set(allPackages.map(pkg=>pkg.name));
  const result=new Map();
  for(const {name:pkg} of packages){
    if(!Object.hasOwn(providers,pkg))continue;
    if(conflicts.some(group=>group.includes(pkg)&&group.some(other=>other!==pkg&&loaded.has(other))))continue;
    if(pkg==='menukeys'&&packages.some(p=>p.name===pkg&&p.options.some(v=>/definemenumacros\s*=\s*false/.test(v))))continue;
    for(const [name,[signature,...labels]] of Object.entries(providers[pkg])){
      const slots=documentCommandSignature(signature).map((slot,index)=>({...slot,label:labels[index]}));
      result.set(name,{name,kind,slots,package:pkg});
    }
  }
  return result;
}

// TeX arguments may be token lists. Only project plain ASCII words and
// decimal constants, and never display an assignment as printed output.
export function extensionLabel(command,{slots}){
  const first=slots[0]?.value;
  if(command.package==='alphalph'&&/^[1-9][0-9]{0,8}$/.test(first))
    return alphaSequence(Number(first),command.name==='AlphAlph');
  if(command.package==='textcase'&&/^[a-zA-Z]+$/.test(first)){
    if(command.name==='MakeTextUppercase')return first.toUpperCase();
    if(command.name==='MakeTextLowercase')return first.toLowerCase();
  }
  if(command.package!=='xstring'||slots.at(-1).present)return null;
  const word=first;
  if(!/^[a-zA-Z0-9]+$/.test(word))return null;
  if(command.name==='StrLen')return String(word.length);
  if(!/^[1-9][0-9]{0,8}$/.test(slots[1].value))return null;
  const size=Number(slots[1].value);
  if(command.name==='StrLeft')return word.slice(0,size);
  if(command.name==='StrRight')return word.slice(-size);
  if(command.name==='StrGobbleLeft')return word.slice(size)||null;
  if(command.name==='StrGobbleRight')return word.slice(0,-size)||null;
  return null;
}
