import {extensionCatalog,extensionCommands,extensionSettings} from './package-extension.mjs';
import {BLOCK_3E_ENVIRONMENT_INFO,groupEnd,literalEnvironmentClose,literalEnvironmentOpening,sourceStructure,staticCommands} from './source-structure.mjs';
import {packageDeclarations} from './packages.mjs';
import {packageLibraries,packageSettings,setupTargets} from './package-settings.mjs';
import {validateReplacement} from './command-signature.mjs';
import {packageSignatures} from './package-commands.mjs';
import {eolAt} from './eol.mjs';
import {environmentEnd,trivia} from './tblr.mjs';
import {referenceAt} from './reference-commands.mjs';
import {environmentFields,moleculeFields,validateObjectField} from './module-object-fields.mjs';

const field=(kind,zh,en)=>({kind,label:[zh,en]});
const name=field('required','名称','Name');
const value=field('required','值','Value');
const options=field('optional','选项','Options');
const signature=field('required','参数签名','Argument signature');
const count=field('optional','参数个数','Arguments');
const defaultValue=field('optional','默认值','Default value');
const code=(zh,en)=>({...field('required',zh,en),long:true});
const opening=code('起始定义','Opening definition'),closing=code('结束定义','Closing definition');
const command=field('command','命令名','Command name');
const heading=field('required','标题','Title');

const packageGroups=[
  [['数学','Mathematics'],'amsmath amstext amsbsy amsopn amssymb amsthm amsfonts mathtools unicode-math bm mathrsfs eucal eufrak slashed siunitx physics empheq thmtools braket amscd stmaryrd bbm latexsym nicefrac cancel xfrac gensymb dsfont wasysym extarrows yhmath colonequals mathbbol units upgreek mathalfa polynom sansmath tensor bbold faktor mathalpha esint skull mathabx cmll mathdots mleftright MnSymbol old-arrows mathenv autobreak mathtext calrsfs dutchcal scalerel steinmetz accents centernot'],
  [['页面','Page layout'],'geometry fancyhdr setspace titlesec multicol tocloft footmisc parskip needspace fullpage ragged2e placeins'],
  [['字体与语言','Fonts and languages'],'fontspec ctex babel polyglossia microtype xeCJK fontenc inputenc lmodern textcomp hologo pifont pbsi relsize eurosym ifsym dingbat hieroglf phaistos hyphenat'],
  [['图片','Figures'],'graphicx float caption subcaption wrapfig svg adjustbox rotating graphics fr-fancy'],
  [['表格','Tables'],'booktabs array tabularx longtable multirow makecell threeparttable colortbl xltabular tabularray diagbox fr-longtable bigdelim'],
  [['绘图','Graphics'],'tikz pgfplots circuitikz tikz-cd chemfig mhchem'],
  [['引用','References'],'hyperref cleveref biblatex natbib xurl bookmark xr csquotes cite url nameref varioref biblatex-chicago amsrefs index jurabib europasscv-bibliography hicite doi bibentry fancyref'],
  [['代码','Code'],'listings minted minted2 algorithm2e algorithmicx algorithm algpseudocode fancyvrb verbatim upquote fancyvrb-ex'],
  [['长文档','Long documents'],'makeidx appendix imakeidx glossaries glossaries-extra nomencl acronym acro subfiles'],
  [['其他','Other'],'xcolor enumitem tcolorbox mdframed ulem pdfpages xparse etoolbox color enumerate comment lipsum framed blindtext calc ifthen xspace todonotes soul authblk orcidlink contract rsphrase hpstatement fancybox eqparbox pbox makebox dashrule seqsplit nth'],
];
export const packageCatalog=packageGroups.flatMap(([label,names])=>names.split(' ').map(name=>({name,label}))).concat(extensionCatalog);

// Only the literal forms below can be constructed by the package panel.
// More elaborate definitions keep their exact source.
const delimiters=[field('required','左侧','Left delimiter'),field('required','右侧','Right delimiter')];
const delimiterBody=code('定界符内的表达式','Delimited expression');
export const packageDefinitions=[
  {packages:['thmtools'],command:'declaretheorem',label:['定理环境','Theorem environments'],
    fields:[{...options,optionList:true},field('required','环境名','Environment name')],
    choices:[['name',['标题','Heading'],'{Theorem}'],['style',['样式','Style'],'plain'],
      ['numberwithin',['父计数器','Number within'],'section'],['sibling',['共用计数器','Share counter'],'theorem'],
      ['numbered',['编号','Numbered'],'no']]},
  {packages:['xr'],command:'externaldocument',label:['外部文档','External documents'],
    fields:[field('optional','前缀','Label prefix'),field('optional','引用模式','Citation mode'),
      field('required','辅助文件基名','Auxiliary file stem'),field('optional','文档网址','Document URL')]},
  {packages:['index'],command:'newindex',label:['分类索引','Named indexes'],
    fields:[field('optional','页码计数器','Page counter'),field('required','索引键','Index key'),
      field('required','原始扩展名','Raw extension'),field('required','排序后扩展名','Sorted extension'),
      field('required','标题','Title')]},
  {packages:['europasscv-bibliography'],command:'ecvbibhighlight',label:['突出作者','Highlight author'],singleton:true,
    fields:[field('required','姓','Family name'),field('required','名','Given name'),field('required','缩写','Initials')]},
  {packages:['mathtext'],command:'DeclareTextMathSymbol',label:['文本与数学符号','Text and math symbols'],
    fields:[command,field('required','文本编码','Text encoding'),field('required','数学类别','Math class'),
      field('required','符号字体','Symbol font'),field('required','字符编号','Character slot')]},
  {packages:['array','tabularx','xltabular'],command:'newcolumntype',label:['列类型','Column types'],
    fields:[field('required','列标识','Column letter'),count,code('列格式','Column format')],
    examples:[['左对齐段落','Left paragraph','1','>{\\raggedright\\arraybackslash}p{#1}'],
      ['居中段落','Centered paragraph','1','>{\\centering\\arraybackslash}m{#1}'],
      ['右对齐段落','Right paragraph','1','>{\\raggedleft\\arraybackslash}p{#1}']]},
  {packages:['mathtools'],command:'DeclarePairedDelimiter',label:['成对定界符','Paired delimiters'],
    fields:[command,...delimiters],
    examples:[['绝对值','Absolute value','\\lvert','\\rvert'],['范数','Norm','\\lVert','\\rVert'],
      ['向上取整','Ceiling','\\lceil','\\rceil'],['向下取整','Floor','\\lfloor','\\rfloor'],
      ['内积','Inner product','\\langle','\\rangle']]},
  {packages:['mathtools'],command:'DeclarePairedDelimiterX',label:['多参数定界符','Multi-argument delimiters'],
    fields:[command,count,...delimiters,delimiterBody]},
  {packages:['mathtools'],command:'DeclarePairedDelimiterXPP',label:['带前后缀的定界符','Delimiters with prefixes and suffixes'],
    fields:[command,count,{...field('required','前缀','Prefix'),allowEmpty:true},...delimiters,
      {...field('required','后缀','Suffix'),allowEmpty:true},delimiterBody]},
  {packages:['listings'],command:'lstdefinestyle',label:['代码样式','Listing styles'],
    fields:[field('required','样式名称','Style name'),{...value,optionList:true}]},
  {packages:['siunitx'],command:'DeclareSIUnit',label:['自定义单位','Custom units'],
    fields:[{...options,optionList:true},command,field('required','单位符号','Unit symbol')]},
];
const module=(id,labels,icon,commands)=>({id,labels,icon,commands});
const controls={
  usepackage:[options,field('required','宏包','Packages')],
  RequirePackage:[options,field('required','宏包','Packages')],
  PassOptionsToPackage:[field('required','选项','Options'),field('required','宏包','Packages')],
};
const packageSetup=Object.fromEntries(Object.entries(extensionSettings).flatMap(([pkg,commands])=>
  commands.map(command=>{
    const [signature,...labels]=extensionCommands[pkg][command];
    const fields=signature.split(' ').flatMap((kind,i)=>kind==='s'?[]:[
      {...field(kind==='o'?'optional':'required',...labels[i]),long:true},
    ]);
    return [command,fields];
  })));
const setupCommands=Object.fromEntries(Object.values(packageSettings).map(({command,title})=>{
  const keys=field('required',...title);
  return [command,Object.hasOwn(setupTargets,command)?[field('optional','作用对象','Applies to'),keys]:[keys]];
}));
const scientificCalls=Object.fromEntries(['siunitx','mhchem'].flatMap(provider=>
  Object.entries(packageSignatures[provider]).map(([command,[signature,...labels]])=>
    [command,signature.split(' ').map((kind,index)=>kind==='o'&&index===0?
      {...options,optionList:true}:field(kind==='o'?'optional':'required',...labels[index]))])));
export const configurationModules=[
  module('author-blocks',['作者与单位','Authors and affiliations'],'sourceFile',{
    author:[field('optional','标记','Mark'),field('required','作者','Author')],
    affil:[field('optional','标记','Mark'),field('required','单位','Affiliation')],
  }),
  module('package-definitions',['宏包定义','Package definitions'],'code',
    Object.fromEntries(packageDefinitions.map(({command,fields})=>[command,fields]))),
  module('package-libraries',['扩展库','Libraries'],'code',
    Object.fromEntries(Object.values(packageLibraries).map(({command,title})=>[command,[field('required',...title)]]))),
  module('package-settings',['宏包设置','Package settings'],'template',setupCommands),
  module('package-setup',['宏包设置','Package settings'],'template',packageSetup),
  module('package-manager',['宏包管理器','Package Manager'],'template',controls),
  module('environment-manager',['自定义环境','Custom Environments'],'code',{
    newenvironment:[name,count,defaultValue,opening,closing],
    renewenvironment:[name,count,defaultValue,opening,closing],
    provideenvironment:[name,count,defaultValue,opening,closing],
    NewDocumentEnvironment:[name,signature,opening,closing],
    RenewDocumentEnvironment:[name,signature,opening,closing],
    ProvideDocumentEnvironment:[name,signature,opening,closing],
    DeclareDocumentEnvironment:[name,signature,opening,closing],
    newtcolorbox:[options,name,count,defaultValue,code('定义','Definition')],
  }),
  module('term-manager',['术语与缩写','Terms and acronyms'],'code',{
    newglossaryentry:[name,{...value,properties:true}],
    newacronym:[options,name,field('required','缩写','Short form'),field('required','全称','Long form')],
    newabbreviation:[options,name,field('required','缩写','Short form'),field('required','全称','Long form')],
    DeclareAcronym:[name,{...value,properties:true}],
    acrodef:[name,field('optional','缩写','Short form'),field('required','全称','Long form')],
  }),
  module('theorem-manager',['定理','Theorems'],'font',{
    newtheorem:[name,field('optional','共用计数器','Shared counter'),field('required','显示名称','Printed name'),field('optional','随其编号','Number within')],
    theoremstyle:[field('required','样式','Style')],
    numberwithin:[field('required','计数器','Counter'),field('required','上级计数器','Parent counter')],
  }),
  module('color-manager',['颜色','Colors'],'highlight',{
    definecolor:[name,field('required','颜色模型','Color model'),field('required','颜色值','Color value')],
    providecolor:[name,field('required','颜色模型','Color model'),field('required','颜色值','Color value')],
    colorlet:[name,options,field('required','颜色表达式','Color expression')],
  }),
  module('register-manager',['长度与计数器','Lengths and Counters'],'subscript',{
    newlength:[command],setlength:[command,value],addtolength:[command,value],
    newcounter:[name,field('optional','上级计数器','Parent counter')],setcounter:[name,value],addtocounter:[name,value],
    counterwithin:[name,field('required','上级计数器','Parent counter')],
    counterwithout:[name,field('required','上级计数器','Parent counter')],
  }),
  module('document-properties',['文档属性','Document Properties'],'sourceFile',{
    documentclass:[options,field('required','文档类','Document class')],
    title:[heading],author:[field('required','作者','Author')],date:[field('required','日期','Date')],
    subtitle:[heading],subject:[field('required','主题','Subject')],keywords:[field('required','关键词','Keywords')],
    hypersetup:[code('PDF 元数据与链接属性','PDF metadata and link options')],
  }),
  module('page-layout-manager',['页面布局','Page Layout'],'layout',{
    geometry:[code('页面选项','Page options')],setstretch:[field('required','行距倍率','Line spacing')],
    linespread:[field('required','行距倍率','Line spacing')],pagestyle:[field('required','页面样式','Page style')],
    setlength:[command,value],
  }),
  module('font-manager',['字体','Fonts'],'font',{
    setmainfont:[options,name,options],setsansfont:[options,name,options],setmonofont:[options,name,options],
    setmathfont:[options,name,options],setCJKmainfont:[options,name,options],setCJKsansfont:[options,name,options],
    setCJKmonofont:[options,name,options],defaultfontfeatures:[options,field('required','字体属性','Font features')],
    newfontfamily:[command,options,name,options],newCJKfontfamily:[command,options,name,options],
  }),
  {...module('language-manager',['语言与微排版','Languages and Microtypography'],'font',{
    setmainlanguage:[options,name],setdefaultlanguage:[options,name],setotherlanguage:[options,name],
    setotherlanguages:[field('required','语言','Languages')],selectlanguage:[name],
    babelprovide:[options,name],babelfont:[options,field('required','字体族','Font family'),options,name],
    foreignlanguage:[options,name,code('内容','Content')],
    microtypesetup:[code('微排版选项','Microtypography options')],
    SetProtrusion:[options,code('字体条件','Font conditions'),code('悬挂值','Protrusion values')],
    SetExpansion:[options,code('字体条件','Font conditions'),code('字形伸缩值','Expansion values')],
    DeclareMicrotypeSet:[options,name,code('字体条件','Font conditions')],
    UseMicrotypeSet:[options,name],
  }),documentWide:true,allowCreate:true,bodyCommands:new Set(['selectlanguage','foreignlanguage'])},
  module('heading-styles',['标题样式','Heading Styles'],'styles',{
    titleformat:[command,field('optional','形状','Shape'),code('格式','Format'),field('required','标签','Label'),
      field('required','间距','Separation'),code('标题前置内容','Before title'),field('optional','标题后置内容','After title')],
    titlespacing:[command,field('required','左间距','Left spacing'),field('required','段前','Space before'),
      field('required','段后','Space after'),field('optional','右间距','Right spacing')],
  }),
  module('page-furniture-manager',['页眉与页脚','Headers and Footers'],'layout',{
    fancyhf:[field('optional','位置','Position'),code('内容','Content')],
    fancyhead:[field('optional','位置','Position'),code('页眉内容','Header content')],
    fancyfoot:[field('optional','位置','Position'),code('页脚内容','Footer content')],
    pagestyle:[field('required','页面样式','Page style')],
    fancypagestyle:[name,options,code('定义','Definition')],
  }),
  {...module('resource-manager',['资源','Resources'],'folderOpen',{
    graphicspath:[code('图片目录','Graphics directories')],DeclareGraphicsExtensions:[field('required','扩展名','Extensions')],
    includeonly:[field('required','文件','Files')],addbibresource:[options,field('required','文件','File')],
    includegraphics:[options,field('required','图片','Image file')],include:[field('required','文件','File')],
    input:[field('required','文件','File')],includepdf:[options,field('required','文件','File')],
    inputminted:[options,field('required','语言','Language'),field('required','文件','File')],
    lstinputlisting:[options,field('required','文件','File')],
    ...Object.fromEntries(['includesvg','includeinkscape','VerbatimInput','BVerbatimInput','LVerbatimInput']
      .map(name=>[name,[options,field('required','文件','File')]])),
    loadglsentries:[field('optional','类型','Type'),field('required','文件','File')],
    ...Object.fromEntries(['subfile','subfileinclude','verbatiminput']
      .map(name=>[name,[field('required','文件','File')]])),
  }),documentWide:true},
  {...module('label-manager',['标签','Labels'],'label',{
    label:[field('required','标签键','Label key')],linelabel:[field('required','标签键','Label key')],
    zlabel:[field('required','标签键','Label key')],
  }),documentWide:true},
  {...module('diagram-manager',['图形与电路','Diagrams and Circuits'],'drawing',{
    chemfig:[options,code('分子结构','Molecular structure')],
  }),documentWide:true,environments:new Set(['tikzpicture','circuitikz','tikzcd','axis','semilogxaxis','semilogyaxis','loglogaxis'])},
  {...module('task-settings',['任务','Tasks'],'list',{}),documentWide:true},
  {...module('argument-manager',['命令参数','Command arguments'],'code',{}),documentWide:true},
  {...module('listing-manager',['代码清单','Code listings'],'code',{}),documentWide:true,
    environments:new Set(['verbatim','verbatim*','lstlisting','minted','Verbatim','Verbatim*','BVerbatim','LVerbatim','SaveVerbatim','VerbatimOut',
      ...[...BLOCK_3E_ENVIRONMENT_INFO].filter(([,info])=>info.packages?.includes('fancyvrb-ex')).map(([name])=>name)])},
  {...module('algorithm-manager',['算法','Algorithms'],'code',{}),documentWide:true,
    environments:new Set(['algorithm','algorithm*','algorithmic'])},
  {...module('frame-manager',['文本框','Text Boxes'],'layout',{
    tcbset:[code('文本框选项','Box options')],mdfsetup:[code('边框选项','Frame options')],
  }),documentWide:true,environments:new Set(['tcolorbox','mdframed'])},
  {...module('figure-settings',['图形与题注','Figures and Captions'],'figure',{
    caption:[field('optional','短标题','Short caption'),code('题注','Caption')],
    subcaption:[field('optional','短标题','Short caption'),code('子题注','Subcaption')],
    captionsetup:[field('optional','作用对象','Target'),code('题注选项','Caption options')],
    floatstyle:[field('required','浮动体样式','Float style')],
    floatplacement:[field('required','浮动体类型','Float type'),field('required','位置','Placement')],
    newfloat:[field('required','浮动体类型','Float type'),field('required','位置','Placement'),
      field('required','目录扩展名','List extension'),field('optional','编号上级','Number within')],
  }),documentWide:true,allowCreate:true,bodyCommands:new Set(['caption','subcaption'])},
  {...module('scientific-manager',['单位与反应式','Units and Reactions'],'subscript',{
    sisetup:[code('单位选项','Unit options')],
    DeclareSIUnit:packageDefinitions.find(item=>item.command==='DeclareSIUnit').fields,
    DeclareSIPrefix:[command,field('required','符号','Symbol'),field('required','指数','Exponent')],
    DeclareSIQualifier:[command,field('required','限定符','Qualifier')],
    DeclareSIPower:[command,command,field('required','幂','Power')],
    ...scientificCalls,
    pu:[field('required','量值','Quantity')],
  }),documentWide:true,allowCreate:true,bodyCommands:new Set([...Object.keys(scientificCalls),'pu'])},
  {...module('tex-conditions',['条件与开关','Conditions and Toggles'],'code',{
    newtoggle:[name],toggletrue:[name],togglefalse:[name],
    iftoggle:[name,code('为真时','When true'),code('为假时','When false')],
    newbool:[name],booltrue:[name],boolfalse:[name],
    ifbool:[name,code('为真时','When true'),code('为假时','When false')],
  }),documentWide:true,allowCreate:true,bodyCommands:new Set(['iftoggle','ifbool'])},
];

function findFields(source,token,specs){
  const fields=[];
  let end=token.index+token.value.length;
  if(source[end]==='*')end++;
  for(const spec of specs){
    const from=trivia(source,end),first=source[from];
    if(spec.kind==='command'&&first==='\\'){
      const match=/^\\[A-Za-z@]+/.exec(source.slice(from));
      if(!match)return null;
      end=from+match[0].length;
      fields.push({...spec,from,to:end,value:match[0],bare:true});
      continue;
    }
    const open=spec.kind==='optional'?'[':'{';
    if(first!==open){
      if(spec.kind!=='optional')return null;
      fields.push({...spec,from:end,to:end,value:'',missing:true});
      continue;
    }
    end=groupEnd(source,from);
    if(end<0)return null;
    fields.push({...spec,from:from+1,to:end-1,value:source.slice(from+1,end-1)});
  }
  return {from:token.index,to:end,fields};
}

function literalReferences(source){
  const references=[];
  for(const token of sourceStructure(source,{groupMath:false})){
    if(token.kind!=='command')continue;
    const reference=referenceAt(source,token.index);
    if(reference?.kind==='ref'||reference?.kind==='label')references.push(reference);
  }
  return references;
}

function renameLabel(source,record,value){
  const key=record.label,next=value.trim();
  if(next===key)return {from:record.from,to:record.to,insert:record.source};
  if(!/^[^\s\\,{}%#]+$/.test(next))throw new Error('name');
  const references=literalReferences(source);
  if(references.some(ref=>ref.kind==='label'&&ref.key===next))throw new Error('label');
  const updates=references.filter(ref=>ref.keys?ref.keys.split(',').map(key=>key.trim()).includes(key):ref.key===key);
  if(updates.filter(ref=>ref.kind==='label').length!==1)throw new Error('label');
  const from=updates[0].keyFrom,to=updates.at(-1).keyTo;
  let cursor=from,insert='';
  for(const ref of updates){
    const raw=source.slice(ref.keyFrom,ref.keyTo);
    if(raw.includes('%'))throw new Error('group');
    insert+=source.slice(cursor,ref.keyFrom)+raw.split(',').map(part=>part.trim()===key?part.replace(key,next):part).join(',');
    cursor=ref.keyTo;
  }
  return {from,to,insert};
}
export function moduleEnvironmentEnd(source,start,name){
  const found=environmentEnd(source,start,name);
  if(found)return found;
  const open='\\begin{'+name+'}';
  if(!source.startsWith(open,start))return null;
  const close=literalEnvironmentClose(source,name,start+open.length);
  return close&&!close.unbounded?{start:close.index,end:close.end}:null;
}
function listingRecord(source,token,name,literalEnvironments){
  const from=token.index,config=!/^verbatim\*?$/.test(name);
  const hasOptions=config&&(name==='minted'?source[trivia(source,token.end)]==='[':/^[ \t]*\[/.test(source.slice(token.end)));
  const named=name==='VerbatimOut'||name==='SaveVerbatim';
  const opening=literalEnvironmentOpening(source,from,name,{optional:Number(hasOptions),required:Number(named||name==='minted')});
  if(opening?.bodyStart==null)return null;
  const close=literalEnvironmentClose(source,name,opening.bodyStart,false,literalEnvironments);
  if(!close||close.unbounded)return null;
  const specs=hasOptions?[options]:[];
  if(name==='minted')specs.push({...field('required','语言','Language'),lexer:true});
  if(named)specs.push({kind:'required',fixed:true,label:name==='VerbatimOut'?['输出文件','Output file']:['代码名称','Listing name']});
  const header=findFields(source,token,specs);
  if(!header||header.to!==opening.cursor)return null;
  if(config&&!hasOptions)header.fields.unshift({...options,from:token.end,to:token.end,value:'',missing:true});
  const start=opening.bodyStart;
  const compact=start===close.index;
  const end=compact?start:close.index-(source.slice(close.index-2,close.index)==='\r\n'?2:1);
  const body={...code('代码','Code'),kind:'environment',from:start,to:end,value:source.slice(start,end),
    listing:true,compact,allowEmpty:true};
  return {from,to:close.end,environment:true,label:name,command:name,fields:[...header.fields,body],
    source:source.slice(from,close.end)};
}

export function moduleDeclarations(preamble,descriptor,literalEnvironments){
  const records=[];
  const packages=descriptor.id==='package-manager'?packageDeclarations(preamble):null;
  const tokens=descriptor.documentWide?sourceStructure(preamble,{groupMath:false,literalEnvironments}):staticCommands(preamble);
  const references=descriptor.id==='label-manager'?literalReferences(preamble):null;
  for(const token of tokens){
    if(token.listing&&descriptor.id==='listing-manager'){
      const {name,optionAt,options:range,lexer,from,to,end}=token.listing;
      const item=(spec,span)=>({...spec,...span,value:preamble.slice(span.from,span.to)});
      const fields=[range?item(options,range):{...options,from:optionAt,to:optionAt,value:'',missing:true}];
      if(lexer)fields.push(item({...field('required','语言','Language'),lexer:true},lexer));
      fields.push(item({...code('代码','Code'),kind:'environment',listing:true,allowEmpty:true},{from,to}));
      records.push({from:token.index,to:end,command:name,label:name,fields,inlineListing:true,source:preamble.slice(token.index,end)});
      continue;
    }
    if(token.kind==='begin'&&descriptor.environments){
      const name=token.value.slice(7,-1);
      if(!descriptor.environments.has(name))continue;
      if(descriptor.id==='listing-manager'){
        const listing=listingRecord(preamble,token,name,literalEnvironments);
        if(listing)records.push(listing);
        continue;
      }
      const close=moduleEnvironmentEnd(preamble,token.index,name);
      if(!close)continue;
      records.push({from:token.index,to:close.end,label:'\\begin{'+name+'}',command:name,environment:true,
        source:preamble.slice(token.index,close.end),fields:environmentFields(preamble,name,token.end,close.start)});
      continue;
    }
    if(token.kind!=='command')continue;
    const command=token.value.slice(1),spec=descriptor.commands[command];
    if(!Object.hasOwn(descriptor.commands,command))continue;
    const record=findFields(preamble,token,spec);
    if(!record)continue;
    const group=packages?.filter(item=>item.from===record.from);
    if(group?.length){
      // A trailing release request belongs to the load. Retain it on option
      // edits, and do not strand it when removing the last package.
      const after=trivia(preamble,record.to);
      if(preamble[after]==='['){
        const end=groupEnd(preamble,after);
        if(end<0)continue;
        record.release=preamble.slice(after+1,end-1);
        record.to=end;
      }
    }
    const values=record.fields.filter(item=>item.kind!=='optional');
    const label=group?.map(item=>item.name).join(', ')||values[0]?.value.trim()||command;
    if(command==='chemfig'&&values[0]){
      const atoms=moleculeFields(preamble,values[0].from,values[0].to);
      if(atoms)record.fields.splice(1,1,...atoms);
    }
    records.push({...record,label,command,starred:preamble[record.from+command.length+1]==='*',source:preamble.slice(record.from,record.to),
      readOnly:Boolean(group?.some(item=>item.opaque||item.scope!=='document')||
        references&&references.filter(ref=>ref.kind==='label'&&ref.key===label).length!==1),
      references:references?.filter(ref=>ref.kind==='ref'&&
        (ref.keys?ref.keys.split(',').map(key=>key.trim()).includes(label):ref.key===label)).length});
  }
  if(packages){
    for(const item of packages){
      if(records.some(record=>record.from===item.from))continue;
      records.push({from:item.from,to:item.to,label:item.name,command:'usepackage',
        source:preamble.slice(item.from,item.to),fields:[],readOnly:true});
    }
    records.sort((a,b)=>a.from-b.from);
  }
  return records;
}

function wrap(value,kind){
  const result=kind==='optional'?'['+value+']':'{'+value+'}';
  if(groupEnd(result,0)!==result.length)throw new Error('group');
  return result;
}

export function declarationEdit(preamble,descriptor,{record,command,values,remove=false,starred=record?.starred}){
  if(!record?.environment&&!record?.inlineListing&&!Object.hasOwn(descriptor.commands,command)||!record&&descriptor.bodyCommands?.has(command))throw new Error('command');
  if(record&&(record.readOnly||preamble.slice(record.from,record.to)!==record.source))throw new Error('stale');
  if(!remove&&/^(?:usepackage|RequirePackage|PassOptionsToPackage)$/.test(command)){
    const names=values[1].split(',').map(name=>name.trim());
    if(names.some(name=>!name||/[{}%\\\s]/.test(name)))throw new Error('name');
    if(!record&&packageDeclarations(preamble).some(item=>names.includes(item.name)))throw new Error('package');
  }
  if(!remove&&/^(?:new|renew|provide)environment$/.test(command)&&values[2]&& !/^[1-9]$/.test(values[1]))
    throw new Error('group');
  if(!remove&&/^DeclarePairedDelimiterX(?:PP)?$/.test(command)){
    if(!/^[1-9]$/.test(values[1]??'')||record&&values[1]!==record.fields[1].value)throw new Error('arguments');
    for(const value of values.slice(2))validateReplacement(value,Number(values[1]));
  }
  if(!remove&&command==='newtheorem'&&values[1]&&values[3])throw new Error('group');
  if(record){
    if(descriptor.id==='label-manager')return renameLabel(preamble,record,values[0]);
    if(remove)return {from:record.from,to:record.to,insert:''};
    let insert='',cursor=record.from;
    for(const [index,field] of record.fields.entries()){
      const value=values[index];
      // xr reads [prefix][nocite]. A missing prefix must become [] when
      // the second bracket is introduced, or "nocite" becomes the prefix.
      const emptyPrefix=command==='externaldocument'&&index===0&&field.missing&&values[1]!=null;
      if(value===field.value&&!emptyPrefix)continue;
      if(value===null&&field.kind==='optional'){
        if(!field.missing){insert+=preamble.slice(cursor,field.from-1);cursor=field.to+1;}
        continue;
      }
      if(field.fixed)throw new Error('command');
      if(!validateObjectField(field,value))throw new Error('group');
      if(field.lexer&&!/^[A-Za-z0-9+_.#-]+$/.test(value))throw new Error('name');
      if(field.kind==='command'&&!/^\\[A-Za-z@]+$/.test(value))throw new Error('name');
      insert+=preamble.slice(cursor,field.from);
      if(field.listing)insert+=value+(field.compact&&value?eolAt(preamble,field.from):'');
      else if(field.bare)insert+=value;
      else if(field.missing)insert+=wrap(value,field.kind);
      else if(field.kind==='new-arrow')insert+=value.trim()?' \\arrow'+wrap(value,'optional'):'';
      else {
        if(field.kind!=='environment')wrap(value,field.kind);
        insert+=value;
      }
      cursor=field.to;
    }
    insert+=preamble.slice(cursor,record.to);
    if(command==='newtheorem'&&starred!==record.starred){
      const boundary=command.length+1;
      insert=insert.slice(0,boundary)+(starred?'*':'')+insert.slice(boundary+Number(record.starred));
    }
    if(descriptor.id==='listing-manager'){
      // An inserted terminator must never move following literal lines into live TeX.
      const [edited]=moduleDeclarations(insert,descriptor,BLOCK_3E_ENVIRONMENT_INFO);
      if(edited?.to!==insert.length||edited.fields.at(-1).value!==values.at(-1))throw new Error('group');
    }else if(record.environment&&moduleEnvironmentEnd(insert,0,record.command)?.end!==insert.length)throw new Error('group');
    return {from:record.from,to:record.to,insert};
  }
  const opener=/^[ \t]*\\begin\{document\}/m.exec(preamble);
  if(!opener)throw new Error('document');
  const insert='\\'+command+(command==='newtheorem'&&starred?'*':'')+descriptor.commands[command].map((spec,index)=>{
    const value=values[index];
    if(spec.kind==='command'&&!/^\\[A-Za-z@]+$/.test(value))throw new Error('name');
    const emptyPrefix=command==='externaldocument'&&index===0&&values[1];
    return spec.kind==='optional'&&!value&&!emptyPrefix?'':wrap(value,spec.kind);
  }).join('')+eolAt(preamble,opener.index);
  return {from:opener.index,to:opener.index,insert};
}
