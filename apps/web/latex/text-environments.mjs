import {sourceStructure,staticCommands} from './source-structure.mjs';
import {group,trivia,environmentEnd} from './tblr.mjs';
import {applyDeclaration,declarationEnvironments,neutralDeclaration} from './inline.mjs';
import {canonicalLanguage} from '../src/typesetting/paragraph-parameters.mjs';
import {environmentGroupContainer,environmentOwner,environmentDefinitionContainer,environmentWrapper,definitionEnvironmentDescriptor,exerciseEnvironmentOwner} from './environment-definitions.mjs';
import {isUnicodeLatex} from './packages.mjs';
import {fullwidthOptions} from './fullwidth.mjs';
import {framedBoxStyle} from './framed-boxes.mjs';
import {xeLengthSp} from './geometry.mjs';
import {supportedMathBody} from './math-environments.mjs';
import {bodyColorContext,colorHex,mixedColor,texColor} from './colors.mjs';
import {CUSTOM_LIST_ENVIRONMENTS} from './custom-lists.mjs';
import {FRAMED_ENVIRONMENTS,framedBodySupported,framedBoxConfiguration} from './framed-box.mjs';
import {MDFRAMED_ENVIRONMENTS,mdframedBodySupported,mdframedBoxConfiguration} from './mdframed-box.mjs';
import {tcolorboxBodySplit,tcolorboxBodySupported,tcolorboxCoreConfiguration} from './tcolorbox-core.mjs';

// Only the class files that define an environment may import it: article,
// report and the extsizes extarticle have abstract; the five non-minimal
// classes have titlepage. ctexbook/ctexrep arrive already mapped to book/report
// by documentClassFromSource, so the sets name the canonical classes only.
// A classless call keeps the legacy abstract import (existing callers and
// fragments have no class context) and rejects titlepage, which stays Raw.
//
// Every entry shares the source-backed container in this file. Steps that add
// an environment add one entry here and their own semantics elsewhere; they
// must not introduce a second patch format.
// Exact definitions from the owning file/class; a same-named local definition
// with different source keeps the environment Raw.
const canonicalDefinition=code=>String(code??'').replace(/%[^\r\n]*|\s+/g,'');
const ARTICLE_SIDE_DEFINITION=String.raw`blanker,sidebyside,sidebyside gap=5mm,sidebyside align=top seam,
  parbox=false,righthand width=6cm,
  goto/.style={finish={\node[above=-2pt,color=green!50!black] at (frame.south)
    {\slshape\scriptsize --- continued on page~\hypersetup{linkcolor=green!50!black}\pageref{myarticle-##1}\ \textcolor{green!50!black}{---}};}},
  from/.style={finish={\node[below=-1pt,color=green!50!black] at (frame.north)
    {\slshape\scriptsize --- continued from page~\hypersetup{linkcolor=green!50!black}\pageref{myarticle-##1}\ \textcolor{green!50!black}{---}};}},
  #1`;
// exam.cls:5061-5070 and memoir.cls:11305-11309.
const EXAM_FULLWIDTH_DEFINITION={
  begin:String.raw`\par\bigskip\vbox\bgroup
    % We entered internal vertical mode, and so we get \parshape=0.
    \leftskip=0pt \rightskip=0pt
    % We adjust \@totalleftmargin (and linewidth?) in case there's a
    % solution environment inside of the environment:
    \advance\linewidth\@totalleftmargin
    \@totalleftmargin=0pt`,
  end:String.raw`\egroup\nobreak`,
  arity:[],
};
const MEMOIR_VPLACE_DEFINITION={
  begin:String.raw`\par\vspace*{\stretch{#1}}`,
  end:String.raw`\vspace*{\stretch{1}}\par`,
  arity:['1','1'],
};

const TEXT_ENVIRONMENTS=new Map([
  ['abstract',{classes:new Set(['article','report','extarticle','ctexart','amsart','amsbook','amsproc']),classless:true}],
  ['center',{}],
  ['quote',{blocksByDefault:false}],
  ['quotation',{}],
  ['verse',{}],
  ['altverse',{}],
  ['patverse',{}],
  ['titlepage',{classes:new Set(['article','report','book','extarticle','extbook','ctexart']),classless:false}],
  // titling.sty adds titlingpage; memoir provides the same environment from
  // the class. It is a distinct environment from titlepage: the provider must
  // be known and the imported node keeps its own name.
  ['titlingpage',{providerPackages:['titling'],classes:new Set(['memoir']),classless:false}],
  // scrlttr2 and letter.cls letter envs: \begin{letter}[options]{recipient}.
  // The recipient and letter keys stay in environmentSource; \opening/\closing/\setkomavar
  // paragraphs stay Raw (protected) and only blank-line-separated prose parts
  // become editable. No letter state machine is rebuilt here.
  ['letter',{classes:new Set(['scrlttr2','letter']),classless:false,optional:1,arguments:1}],
  // Beamer class environments are source-backed scopes: the overlay spec,
  // frame options/title and block/column parameters stay outside the editable
  // body and the exact begin/end bytes round-trip. No slide/overlay layout is
  // rebuilt in the browser.
  ['frame',{classes:new Set(['beamer']),classless:false,overlaySpec:true,optional:1,argumentsUpTo:2}],
  ['block',{classes:new Set(['beamer']),classless:false,overlaySpec:true,arguments:1}],
  ['alertblock',{classes:new Set(['beamer']),classless:false,overlaySpec:true,arguments:1}],
  ['exampleblock',{classes:new Set(['beamer']),classless:false,overlaySpec:true,arguments:1}],
  ['columns',{classes:new Set(['beamer']),classless:false,overlaySpec:true,optional:1}],
  ['column',{classes:new Set(['beamer']),classless:false,overlaySpec:true,optional:1,arguments:1}],
  ['beamercolorbox',{classes:new Set(['beamer']),classless:false,optional:1,arguments:1}],
  // exam.cls owns these source-backed scopes. The four question levels and
  // choice/solution containers stay byte-exact; numbering, points and answer
  // visibility are added by the dedicated exam model, not guessed here.
  ['questions',{classes:new Set(['exam','examjh']),classless:false}],
  ['parts',{classes:new Set(['exam','examjh']),classless:false}],
  ['subparts',{classes:new Set(['exam','examjh']),classless:false}],
  ['subsubparts',{classes:new Set(['exam','examjh']),classless:false}],
  ['choices',{classes:new Set(['exam','examjh']),classless:false}],
  ['checkboxes',{classes:new Set(['exam','examjh']),classless:false}],
  ['oneparchoices',{classes:new Set(['exam','examjh']),classless:false}],
  ['oneparcheckboxes',{classes:new Set(['exam','examjh']),classless:false}],
  ['solution',{exerciseProviders:[{class:'exam'},{class:'examjh'},{package:'xsim'},{package:'exsheets'},{package:'probsoln'}],classless:false,optional:1}],
  ['exercise',{exerciseProviders:[{package:'xsim'}],classless:false,optional:1}],
  ['question',{exerciseProviders:[{package:'exsheets'}],classless:false,optional:1,optionalBraced:1}],
  ['defproblem',{exerciseProviders:[{package:'probsoln'}],classless:false,optional:2,arguments:1,postOptional:1}],
  ['onlyproblem',{exerciseProviders:[{package:'probsoln'}],classless:false,optional:1}],
  ['onlysolution',{exerciseProviders:[{package:'probsoln'}],classless:false,optional:1}],
  ['exercises',{exerciseProviders:[{package:'bookans'},{package:'answerjh'}],classless:false}],
  ['ans',{exerciseProviders:[{package:'bookans'},{package:'answerjh'}],classless:false,arguments:1}],
  ['exparts',{exerciseProviders:[{package:'answerjh'}],classless:false}],
  ['exparts*',{exerciseProviders:[{package:'answerjh'}],classless:false}],
  ['sol',{exerciseProviders:[{class:'examjh'}],classless:false}],
  ['TheSolution',{classes:new Set(['exam','examjh']),classless:false}],
  ['solutionbox',{classes:new Set(['exam','examjh']),classless:false,arguments:1}],
  // \list has two mandatory arguments; trivlist has none. Both keep their
  // source and only the body becomes editable, never a guessed <ul>.
  ['list',{arguments:2}],
  ['trivlist',{}],
  ['flushleft',{}],
  ['flushright',{}],
  ['centering',{}],
  ['raggedleft',{}],
  ['raggedright',{}],
  ['sloppypar',{}],
  ['samepage',{}],
  // minipage/varwidth take [outer-pos][height][inner-pos]{width}. The
  // arguments stay outside the editable body and the box never splits.
  ['minipage',{optional:3,arguments:1,atomic:true}],
  ['varwidth',{optional:3,arguments:1,atomic:true,provider:'varwidth'}],
  ['spacing',{arguments:1,provider:'setspace'}],
  ['doublespace',{provider:'setspace'}],
  ['fullwidth',{optional:1,provider:'fullwidth'}],
  ['adjustwidth',{arguments:2,provider:'changepage'}],
  ['adjustwidth*',{arguments:2,provider:'changepage'}],
  // The appendix package's environment is a scope, not a permanent \appendix.
  // Its begin/end bytes stay in environmentSource; only the body is editable.
  // memoir defines the same environment in the class (memoir.cls:4355-4393).
  ['appendices',{provider:'appendix',requiresPackage:'appendix',classProvider:'memoir'}],
  // memoir's subappendices only adds a local \thesection spelling; the body is
  // an ordinary editable text scope (memoir.cls:4357-4385).
  ['subappendices',{classProvider:'memoir',classes:new Set(['memoir']),classless:false}],
  // textpos absolute/overlay boxes: the width, reference point and module
  // position stay outside the editable body. A package without both
  // absolute and overlay keeps the whole construct Raw (no guessed layout).
  ['textblock',{provider:'textpos',requiresPackage:'textpos',textpos:true}],
  ['textblock*',{provider:'textpos',requiresPackage:'textpos',textpos:true}],
  ['center*',{definition:'center'}],
  ['tightcenter',{definition:'tightcenter'}],
  ['color',{optional:1,arguments:1,color:true}],
  ['colormixin',{arguments:1,color:true}],
  // Step 14: custom environments whose real definition is read from the
  // project. Each entry keeps its begin/end bytes and only opens editing when
  // the defining file (or preamble) proves the argument count.
  ['subsec',{definitionEnvironment:true,beginIncludes:['\\refstepcounter{equation}']}],
  ['subsect',{definitionCommand:'subsect',outline:{command:'subsection',numbered:false},commandIncludes:['\\FCLAsubsectionlevel']}],
  ['showtitle',{providerPackages:['memsty'],arguments:0,beginIncludes:['\\begin{boxminipage}']}],
  ['heading',{definition:'heading'}],
  // memoir's \KeepFromToc is a local list-of/TOC switch, not a section scope.
  ['KeepFromToc',{definitionCommand:'KeepFromToc',listTocSuppressor:true}],
  // babel language scopes: otherlanguage must name a known language, otherwise
  // it stays Raw like any unsupported environment.
  ['english',{}],
  ['otherlanguage',{optional:1,arguments:1,language:true}],
  // rotating.sty's box environments rotate their contents only: no float,
  // counter or paper change. The angle stays a literal number; anything the
  // frontend cannot evaluate stays Raw. Landscape is a page-range scope owned
  // by the actually loaded lscape/pdflscape package.
  ['sideways',{providerPackages:['rotating'],rotation:{kind:'sideways',angle:90,noSpace:false}}],
  ['turn',{providerPackages:['rotating'],arguments:1,rotation:{kind:'turn',noSpace:false}}],
  ['rotate',{providerPackages:['rotating'],arguments:1,rotation:{kind:'rotate',noSpace:true}}],
  ['landscape',{providerPackages:['lscape','pdflscape'],landscape:true}],
  // open-logic.sty's maxwidth only adds a centered adjustbox with a maximum
  // width. The outer scope is verifiable from its definition; its body may be
  // a TikZ diagram that stays opaque.
  ['maxwidth',{definition:'maxwidth'}],
  // tcolorbox's articleside is only the documented side-by-side box: the
  // definition must match tcolorbox.doc.magazine.tex exactly, only before/after
  // skip literal dimensions are accepted as options, and \tcblower splits the
  // two editable sides. The box array consumption commands stay Raw.
  ['articleside',{tcolorboxDefinition:true,optional:1,optionalDefaults:[''],atomic:true,
    sidebyside:{rightWidth:'6cm',gap:'5mm'}}],
  // exam.cls EnvFullwidth: unbreakable vbox that resets list indentation.
  ['EnvFullwidth',{classes:new Set(['exam']),classless:false,classProvider:'exam',
    classDefinition:EXAM_FULLWIDTH_DEFINITION,atomic:true,fullwidthBox:true}],
  // memoir vplace: editable body between two elastic \vspace* stretches.
  ['vplace',{classes:new Set(['memoir']),classless:false,classProvider:'memoir',
    classDefinition:MEMOIR_VPLACE_DEFINITION,optional:1,optionalDefaults:['1'],verticalRatio:true}],
]);
// \begin{small}, \begin{em}, ... are groups around the same font declaration
// the inline parser already understands.
for(const name of declarationEnvironments.keys())TEXT_ENVIRONMENTS.set(name,{});

function environmentAllowed(name,documentClass) {
  const config=TEXT_ENVIRONMENTS.get(name);
  if(!config?.classes)return true;
  if(!documentClass)return Boolean(config.classless);
  return config.classes.has(String(documentClass).toLowerCase());
}

// \newenvironment{name}[n][default] and \newcommand{\name}[n] both record the
// declared argument count in arity[0]; a second bracketed value is the default
// for the first (optional) argument and is not a mandatory argument.
function declaredArguments(entry) {
  const first = entry?.arity?.[0];
  const match = /^(\d+)$/.exec(String(first ?? '').trim());
  if (!match) return 0;
  return Math.max(0, Number(match[1]) - (entry.arity.length > 1 ? 1 : 0));
}

// Block 3D shares one source-backed text-container boundary. Later steps add
// provider families here; none of them may bypass the parameter/body intervals
// or the protected-Raw child rules implemented by this single importer.
export const BOX_ENVIRONMENTS=new Map();
for(const name of FRAMED_ENVIRONMENTS)BOX_ENVIRONMENTS.set(name,{family:'framed'});
for(const name of MDFRAMED_ENVIRONMENTS)BOX_ENVIRONMENTS.set(name,{family:'mdframed'});
BOX_ENVIRONMENTS.set('tcolorbox',{family:'tcolorbox'});

function tcolorboxDeclaredArity(definition){
  const first=definition?.arity?.[0];
  if(first===undefined||first===null)return 0;
  const value=String(first).trim();
  if(!/^\d+$/.test(value))return null;
  return Math.max(0,Number(value)-(definition.arity.length>1?1:0));
}

// A project definition that is exactly \begin{quote}...\end{quote} (or
// quotation) with no arguments is a verifiable text box for this step. It is
// not a guessed alias: the definition is read from the current project/class
// and any other body keeps the environment Raw.
function definitionBoxContainer(name,environmentDefinitions){
  const entry=environmentDefinitions?.definitions?.get(name);
  if(!entry||entry.kind!=='environment'||declaredArguments(entry)!==0)return null;
  const wrapped=environmentWrapper(name,environmentDefinitions);
  if(!wrapped||wrapped.chain?.length!==1)return null;
  if(!['quote','quotation'].includes(wrapped.base))return null;
  if((wrapped.options??[]).length)return null;
  return {kind:'definition',provider:'document',wrapper:wrapped.base,definition:entry};
}

export function boxEnvironmentAdmission(name,environmentDefinitions,{colors=null}={}){
  const declared=environmentDefinitions?.definitions?.get(name);
  if(declared?.kind==='tcolorbox'&&name!=='tcolorbox'){
    if(tcolorboxDeclaredArity(declared)!==0||String(declared.init??'').trim())return null;
    return {family:'tcolorbox',declared:true,optional:0,arguments:0};
  }
  const family=BOX_ENVIRONMENTS.get(name);
  if(family?.family==='framed'){
    // Only the actually loaded framed package owns these names. memoir's
    // same-named class environments fall through to their own definition
    // path, and a project definition is never treated as framed semantics.
    const owner=environmentOwner(name,environmentDefinitions);
    if(owner.owner==='package'&&owner.package==='framed'){
      const configuration=framedBoxConfiguration(environmentDefinitions?.preamble??'',
        {name,colors,definitions:environmentDefinitions});
      if(!configuration?.supported)return null;
      return {...configuration,optional:0,arguments:0};
    }
  }else if(family?.family==='mdframed'){
    const owner=environmentOwner(name,environmentDefinitions);
    if(owner.owner==='package'&&owner.package==='mdframed'){
      // Geometry depends on the environment's optional key list, which is
      // parsed below; this is the family marker only.
      return {family:'mdframed',optional:1,arguments:0};
    }
  }else if(family?.family==='tcolorbox'){
    if(name==='tcolorbox'){
      const owner=environmentOwner(name,environmentDefinitions);
      if(owner.owner==='package'&&owner.package==='tcolorbox'){
        return {family:'tcolorbox',optional:1,arguments:0};
      }
    }else{
      const definition=environmentDefinitions?.definitions?.get(name);
      if(definition?.kind==='tcolorbox'&&tcolorboxDeclaredArity(definition)===0&&
          !String(definition.init??'').trim()){
        return {family:'tcolorbox',declared:true,optional:0,arguments:0};
      }
    }
  }else if(family){
    return family;
  }
  const definition=definitionBoxContainer(name,environmentDefinitions);
  return definition?{...definition,optional:0,arguments:0}:null;
}

function textEnvironmentAt(source,start,includeQuote,documentClass,environmentDefinitions,engine,colors) {
  const open=/^\\begin\{([^{}\r\n]+)\}/.exec(source.slice(start));
  if(!open)return null;
  let config=TEXT_ENVIRONMENTS.get(open[1]);
  // memoir provides appendices/subappendices from the class file itself; the
  // package and definition-owner gates must not reject that provider.
  const classProvided=Boolean(config?.classProvider&&
    String(documentClass??'').toLowerCase()===config.classProvider);
  // A document/class/style definition that only opens a local group around its
  // body (LyryxMathStyle's enumialphparenastyle, for example) uses the same
  // source-backed container. It is not treated as a list or a package alias.
  if(!config&&isUnicodeLatex(engine)&&environmentGroupContainer(open[1],environmentDefinitions))
    config={definitionGroup:true};
  if(!config&&isUnicodeLatex(engine)&&environmentDefinitionContainer(open[1],environmentDefinitions))
    config={definitionFill:true};
  if(!config&&isUnicodeLatex(engine)&&environmentDefinitions){
    const definition=definitionEnvironmentDescriptor(open[1],environmentDefinitions);
    if(definition&&['minipage','paragraph','box'].includes(definition.definitionType))
      config={definitionContainer:definition,optional:0,arguments:0,atomic:Boolean(definition.atomic)};
  }
  if(!config&&isUnicodeLatex(engine)){
    const box=boxEnvironmentAdmission(open[1],environmentDefinitions,{colors});
    if(box)config={box,optional:box.optional??0};
  }
  if(!config&&(open[1]==='tcolorbox'||open[1]==='mdframed')&&environmentDefinitions){
    const owner=environmentOwner(open[1],environmentDefinitions);
    if(owner.owner==='package'&&owner.package===open[1])
      config={optional:1,provider:open[1],frame:true};
  }
  const exerciseOwner=isUnicodeLatex(engine)&&environmentDefinitions
    ? exerciseEnvironmentOwner(open[1],environmentDefinitions) : null;
  if(exerciseOwner?.packageIssue)return null;
  // qhas question/Mquestion are local \NewEnviron definitions. Their body is
  // ordinary text/math; the tcolorbox wrapper of Mquestion stays an opaque
  // definition fact and is not rebuilt here.
  if(exerciseOwner?.localProvider==='qhas'&&['question','Mquestion'].includes(open[1]))
    config={exerciseDefinition:true,optional:1,arguments:0};
  // A declared xsim/exsheets/probsoln question pair (or any other exercise
  // declaration) reuses the same source-backed container. Associations and
  // verbatim/external bodies stay on their code/Raw paths.
  if(!config&&exerciseOwner?.owner==='raw'&&exerciseOwner.facts){
    const fact=exerciseOwner.facts;
    if(fact.capture!=='verbatim'&&!fact.external)
      config={exerciseDeclaration:true,optional:fact.optional??0,
        optionalBraced:fact.required??0,arguments:0};
  }
  if(!config)return null;
  // exam question levels are item lists owned by blocks.mjs. The generic text
  // container must not swallow a malformed or locally redefined instance.
  if(isUnicodeLatex(engine)&&['questions','parts','subparts','subsubparts',
     'choices','checkboxes','oneparchoices','oneparcheckboxes'].includes(open[1]))return null;
  if(config.exerciseProviders&&isUnicodeLatex(engine)){
    // A real local definition/theorem owns the name; never apply package
    // defaults over it. qhas local definitions are handled above as text.
    if(exerciseOwner?.owner==='document'&&exerciseOwner.localProvider!=='qhas')return null;
    const classes=new Set((environmentDefinitions?.documentClasses??[]).map(value=>typeof value==='string'?value:value?.name));
    const packages=new Set((environmentDefinitions?.packages??[]).map(value=>value?.name));
    const provided=config.exerciseProviders.some(provider=>provider.class?classes.has(provider.class):packages.has(provider.package));
    if(!provided||environmentDefinitions?.definitions?.has(open[1])){
      const fact=exerciseOwner?.owner==='raw'?exerciseOwner.facts:null;
      if(!provided&&fact&&fact.capture!=='verbatim'&&!fact.external)
        config={exerciseDeclaration:true,optional:fact.optional??0,
          optionalBraced:fact.required??0,arguments:0};
      else return null;
    }
  }
  if(!includeQuote&&config.blocksByDefault===false)return null;
  // These environments need the Unicode engines' class layout.
  if((config.sidebyside||config.classDefinition)&&!isUnicodeLatex(engine))return null;
  if(config.providerPackages){
    // Provider-aware: titlingpage is only importable when the preamble loads
    // titling, the class provides it (memoir), or the project defines it.
    const providedByPackage=config.providerPackages.some(name=>
      (environmentDefinitions?.packages??[]).some(pkg=>pkg.name===name));
    const providedByClass=Boolean(documentClass&&config.classes?.has(String(documentClass).toLowerCase()));
    const providedByDefinition=Boolean(environmentDefinitions?.definitions?.has(open[1]));
    if(!providedByPackage&&!providedByClass&&!providedByDefinition)return null;
  }else if(!environmentAllowed(open[1],documentClass)&&!classProvided)return null;
  if(config.requiresPackage&&!classProvided&&!(environmentDefinitions?.packages??[]).some(pkg=>pkg.name===config.requiresPackage))return null;
  // A local \newenvironment of the same name owns the meaning; never apply the
  // package semantics to a document-defined landscape/rotation box.
  if((config.rotation||config.landscape)&&environmentDefinitions?.definitions?.get(open[1])?.origin==='document')return null;
  if(config.definitionEnvironment&&!environmentDefinitions?.definitions?.has(open[1]))return null;
  if(config.tcolorboxDefinition){
    const definition=environmentDefinitions?.definitions?.get(open[1]);
    if(!definition||definition.kind!=='tcolorbox'||
       canonicalDefinition(definition.begin)!==canonicalDefinition(ARTICLE_SIDE_DEFINITION)||
       canonicalDefinition(definition.end)!=='')return null;
    const arity=(definition.arity??[]).map(value=>String(value).trim());
    if(arity.length!==2||arity[0]!=='1'||arity[1]!=='')return null;
  }
  if(config.classDefinition){
    if(!environmentDefinitions||!classProvided)return null;
    const definition=environmentDefinitions.definitions?.get(open[1]);
    if(definition){
      const expected=config.classDefinition;
      const arity=(definition.arity??[]).map(value=>String(value).trim());
      if(definition.kind!=='environment'||
         canonicalDefinition(definition.begin)!==canonicalDefinition(expected.begin)||
         canonicalDefinition(definition.end)!==canonicalDefinition(expected.end)||
         arity.length!==expected.arity.length||
         arity.some((value,index)=>value!==expected.arity[index]))return null;
    }
  }
  if(config.definitionCommand&&!environmentDefinitions?.commands?.has(open[1])){
    const classProvided=config.definitionCommand==='KeepFromToc'&&String(documentClass??'').toLowerCase()==='memoir';
    if(!classProvided)return null;
  }
  if(config.frame&&(!environmentDefinitions||environmentDefinitions.definitions?.has(open[1])))return null;
  const owner=(config.provider||config.definition)&&environmentOwner(open[1],environmentDefinitions);
  if(config.provider&&environmentDefinitions&&!classProvided&&owner.package!==config.provider)return null;
  if(config.definition){
    const definition=owner?.definition;
    if(!definition)return null;
    const canonical=canonicalDefinition;
    const expected=config.definition==='center'
      ? ['\\bgroup\\centering','\\egroup']
      : config.definition==='heading'
        ? ['\\begin{center}','\\end{center}\\medskip']
        : config.definition==='maxwidth'
          ? ['\\begin{center}\\begin{adjustbox}{maxwidth=\\textwidth}','\\end{adjustbox}\\end{center}']
          : ['\\topsep=0.25\\onelineskip\\trivlist\\centering\\item\\relax','\\endtrivlist'];
    if(canonical(definition.begin)!==expected[0]||canonical(definition.end)!==expected[1])return null;
  }
  const definition = environmentDefinitions?.definitions?.get(open[1]);
  if(config.beginIncludes && definition &&
      !config.beginIncludes.every(token => definition.begin.includes(token))) return null;
  const command = environmentDefinitions?.commands?.get(open[1]);
  if(config.commandIncludes && command &&
      !config.commandIncludes.every(token => command.body.includes(token))) return null;
  let bodyStart=start+open[0].length;
  const parameters=[];
  if(config.textpos){
    // Page-object overlays belong to the XeLaTeX page audit; other engines
    // keep the construct Raw instead of growing a second layout path.
    if(!isUnicodeLatex(engine))return null;
    // textpos.sty: \begin{textblock}{hsize}[hdir,vdir](hpos,vpos)
    // The package only takes the block out of the flow when both absolute and
    // overlay are selected; otherwise the construct keeps its source as Raw.
    const packageRecord=environmentDefinitions?.packages?.find(pkg=>pkg.name==='textpos');
    const options=(packageRecord?.options??[]).join(',').split(',').map(value=>value.trim().toLowerCase()).filter(Boolean);
    let absolute=false,overlay=false;
    for(const option of options){
      if(option==='absolute')absolute=true;
      else if(option==='relative')absolute=false;
      else if(option==='overlay')overlay=true;
    }
    if(!absolute||!overlay)return null;
    const width=group(source,trivia(source,bodyStart));
    if(!width)return null;
    let cursor=trivia(source,width.end),reference='0,0';
    if(source[cursor]==='['){
      const option=group(source,cursor,'[',']');
      if(!option)return null;
      reference=option.value;
      cursor=trivia(source,option.end);
    }
    const position=group(source,cursor,'(',')');
    if(!position)return null;
    // Module counts and literal dimensions are both literal here; a macro or
    // grouping means the frontend cannot preserve the box parameters.
    const literal=value=>value.trim()!==''&&!/[\\{}#]/.test(value)&&!/[\r\n]/.test(value);
    if(![width.value,reference,position.value].every(literal))return null;
    if(reference.split(',').length!==2||position.value.split(',').length!==2)return null;
    bodyStart=position.end;
    parameters.push(width.value,reference,position.value,open[1].endsWith('*')?'*':'');
  }
  let overlay=null;
  if(config.overlaySpec){
    const at=trivia(source,bodyStart);
    if(source[at]==='<'){
      const end=source.indexOf('>',at+1);
      if(end<0)return null;
      overlay=source.slice(at+1,end);
      if(/[\\{}\r\n]/.test(overlay))return null;
      parameters.push(source.slice(at,end+1));
      bodyStart=end+1;
    }
  }
  for(let i=0;i<(config.optional??0);i++){
    const at=trivia(source,bodyStart);
    if(source[at]!=='[')break;
    const option=group(source,at,'[',']');
    if(!option)return null;
    parameters.push(option.value);
    bodyStart=option.end;
  }
  // exsheets' point argument is written in braces but may be omitted. It stays
  // a preserved parameter, not a mandatory argument of the environment.
  for(let i=0;i<(config.optionalBraced??0);i++){
    const at=trivia(source,bodyStart);
    if(source[at]!=='{')break;
    const option=group(source,at);
    if(!option)return null;
    parameters.push(option.value);
    bodyStart=option.end;
  }
  if(config.optionalDefaults)
    for(let i=parameters.length;i<config.optionalDefaults.length;i++)parameters.push(config.optionalDefaults[i]);
  const declared=config.definitionEnvironment
    ? declaredArguments(environmentDefinitions?.definitions?.get(open[1]))
    : config.definitionCommand
      ? declaredArguments(environmentDefinitions?.commands?.get(open[1]))
      : 0;
  const argumentCount=config.definitionEnvironment||config.definitionCommand
    ? declared : (config.arguments??0);
  for(let i=0;i<argumentCount;i++){
    const argument=group(source,trivia(source,bodyStart));
    if(!argument)return null;
    parameters.push(argument.value);
    bodyStart=argument.end;
  }
  for(let i=0;i<(config.postOptional??0);i++){
    const at=trivia(source,bodyStart);
    if(source[at]!=='[')break;
    const option=group(source,at,'[',']');
    if(!option)return null;
    parameters.push(option.value);
    bodyStart=option.end;
  }
  let boxConfig=config.box??null;
  if(boxConfig?.family==='mdframed'){
    const finalized=mdframedBoxConfiguration(environmentDefinitions?.preamble??'',{
      optionsRaw:parameters[0]??null,colors,definitions:environmentDefinitions});
    if(!finalized?.supported)return null;
    boxConfig={...finalized,optional:1,arguments:0};
  }else if(boxConfig?.family==='tcolorbox'){
    const finalized=tcolorboxCoreConfiguration(environmentDefinitions?.preamble??'',{
      name:open[1],optionsRaw:parameters[0]??null,colors,definitions:environmentDefinitions});
    if(finalized?.supported){
      boxConfig={...finalized,optional:0,arguments:0};
    }else{
      const frameStyle=framedBoxStyle(open[1],parameters[0]??'',colors);
      if(!frameStyle)return null;
      boxConfig=null;
      config={...config,box:null,optional:1,provider:open[1],frame:true};
    }
  }
  // Beamer frame takes zero to two leading groups as title and subtitle,
  // matching \beamer@checkframetitle; any remaining group is frame body.
  for(let i=0;i<(config.argumentsUpTo??0);i++){
    const argument=group(source,trivia(source,bodyStart));
    if(!argument)break;
    parameters.push(argument.value);
    bodyStart=argument.end;
  }
  const close=environmentEnd(source,start,open[1]);
  let boxSplit=null;
  if((boxConfig?.kind==='tcolorbox'||config.frame&&open[1]==='tcolorbox')&&close){
    boxSplit=tcolorboxBodySplit(source,bodyStart,close.start);
    if(!boxSplit)return null;
  }
  const language=open[1]==='english'?'english':config.language?canonicalLanguage(parameters.at(-1)??''):null;
  if(config.language&&!language)return null;
  let rotation=null;
  if(config.rotation){
    const value=config.rotation.angle!==undefined?config.rotation.angle:parameters.at(-1);
    if(config.rotation.angle===undefined&&!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(String(value??'').trim()))return null;
    rotation={kind:config.rotation.kind,angle:Number(value),origin:null,noSpace:Boolean(config.rotation.noSpace)};
    if(!Number.isFinite(rotation.angle))return null;
  }
  let landscape=null;
  if(config.landscape){
    const names=(environmentDefinitions?.packages??[]).map(entry=>entry.name);
    const provider=names.includes('pdflscape')?'pdflscape':names.includes('lscape')?'lscape':null;
    if(!provider)return null;
    landscape={provider,angle:90,origin:null,noSpace:false,pageRotate:provider==='pdflscape'?90:null};
  }
  return close?{name:open[1],language,bodyStart,bodyEnd:close.start,end:close.end,atomic:Boolean(config.atomic),
    exerciseOwner,
    rotation,landscape,fill:Boolean(config.definitionFill),
    sidebyside:config.sidebyside??null,verticalRatio:Boolean(config.verticalRatio),
    fullwidthBox:Boolean(config.fullwidthBox),frame:Boolean(config.frame),
    outline:config.outline??null,listTocSuppressor:Boolean(config.listTocSuppressor),
    box:boxConfig,boxSplit,definitionContainer:config.definitionContainer??null,
    ...((config.provider||config.atomic||config.color||config.definitionEnvironment||config.definitionCommand||config.outline||config.rotation||config.landscape||config.box||config.sidebyside||config.verticalRatio||config.optional||config.optionalBraced||config.arguments||config.postOptional)&&{parameters})}:null;
}

export function savedBoxRegisters(preamble){
  const registers=new Set();
  for(const token of staticCommands(preamble)){
    if(token.value!=='\\newsavebox')continue;
    const name=group(preamble,trivia(preamble,token.index+token.value.length))?.value.trim();
    if(name&&/^\\[A-Za-z]+$/.test(name))registers.add(name);
  }
  return registers;
}

export function savedBoxCommand(source){
  const text=source.trim();
  const register=/^\\newsavebox\s*\{\s*(\\[A-Za-z]+)\s*\}$/.exec(text);
  if(register)return {name:register[1],register:true};
  const use=/^\\usebox\s*\{\s*(\\[A-Za-z]+)\s*\}$/.exec(text);
  if(use)return {name:use[1]};
  const open=/^\\begin\{lrbox\}\s*\{\s*(\\[A-Za-z]+)\s*\}/.exec(text);
  if(!open||!text.endsWith('\\end{lrbox}'))return null;
  const body=text.slice(open[0].length,-'\\end{lrbox}'.length).trim(),parts=[];
  let end=0;
  const append=value=>{
    if(/[\\{}%$&#_^~]|(?:\r\n|\r|\n)[ \t]*(?:\r\n|\r|\n)/.test(value))return false;
    if(value)parts.push({text:value.replace(/\s+/g,' ')});
    return true;
  };
  for(const token of sourceStructure(body)){
    if(token.kind!=='inlineMath'||!supportedMathBody(token.latex)||!append(body.slice(end,token.index)))return {name:open[1],unsupported:true};
    parts.push({math:token.latex});
    end=token.end;
  }
  return append(body.slice(end))?{name:open[1],parts}:{name:open[1],unsupported:true};
}

export function textEnvironmentNames() {
  return [...TEXT_ENVIRONMENTS.keys(), ...CUSTOM_LIST_ENVIRONMENTS.keys(),
    ...BOX_ENVIRONMENTS.keys(), 'tcbraster'];
}

// These declarations are retained in the source, not approximated as CSS.
// Only leading declarations are separated from a paragraph. A declaration in
// the middle of unsupported text keeps that entire fragment Raw. The size
// declarations among them are reported as steps so the paragraph can carry
// their effect; the rest (\zihao, lengths, vspace) stay layout-only bytes.
const strippedDeclaration=/^\\(zihao\*?|setlength|addtolength|fontsize|selectfont|vspace\*?|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)(?![A-Za-z])/;
const sizeName=/^(tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)$/;
// Leading numeric line-breaking assignments take effect for this part only; the
// names match paragraphParameters keys so the layout can overlay them.
const lineBreakingDeclaration=/^\\(pretolerance|tolerance|linepenalty|hyphenpenalty|exhyphenpenalty|adjdemerits|doublehyphendemerits|finalhyphendemerits|lefthyphenmin|righthyphenmin)(?![A-Za-z])\s*(?:=\s*)?(-?\d+)/;
const PARAMETER_KEYS={pretolerance:'pretolerance',tolerance:'tolerance',linepenalty:'linePenalty',hyphenpenalty:'hyphenPenalty',exhyphenpenalty:'exHyphenPenalty',adjdemerits:'adjDemerits',doublehyphendemerits:'doubleHyphenDemerits',finalhyphendemerits:'finalHyphenDemerits',lefthyphenmin:'leftHyphenMin',righthyphenmin:'rightHyphenMin'};
function contentStart(source,start,end) {
  let cursor=trivia(source,start);
  const steps=[],parameters={};
  while(cursor<end) {
    const parameter=lineBreakingDeclaration.exec(source.slice(cursor));
    if(parameter){
      parameters[PARAMETER_KEYS[parameter[1]]]=Number(parameter[2]);
      cursor=trivia(source,cursor+parameter[0].length);
      continue;
    }
    const command=strippedDeclaration.exec(source.slice(cursor));
    if(!command)break;
    let next=trivia(source,cursor+command[0].length);
    const count=/^(setlength|addtolength|fontsize)$/.test(command[1])?2:/^(zihao|vspace)/.test(command[1])?1:0;
    let valid=true;
    for(let i=0;i<count;i++){const arg=group(source,next);if(!arg||arg.end>end){valid=false;break;}next=trivia(source,arg.end);}
    if(!valid)break;
    if(sizeName.test(command[1]))steps.push({size:{name:command[1]}});
    else if(command[1]==='selectfont')steps.push({selectfont:true});
    else if(command[1]==='fontsize'){
      // \fontsize alone selects nothing; only a following \selectfont does.
      const sizeArg=group(source,trivia(source,cursor+command[0].length));
      const baselineArg=sizeArg&&group(source,trivia(source,sizeArg.end));
      const select=/^\\selectfont(?![A-Za-z])/.exec(source.slice(next));
      if(baselineArg&&select&&next+select[0].length<=end) {
        steps.push({size:{pt:Number.parseFloat(sizeArg.value),baseline:Number.parseFloat(baselineArg.value)}});
        next=trivia(source,next+select[0].length);
      }
    }
    cursor=next;
  }
  return {start:Math.min(cursor,end),steps,parameters};
}

// articleside accepts only the literal before/after skip dimensions of the
// tcolorbox before/after skip styles; every other key or macro keeps Raw.
export function articleSideOptions(raw){
  const value=String(raw??'').trim();
  if(!value)return {beforeSkip:null,afterSkip:null};
  if(/[\\{}%]|[\r\n]/.test(value))return null;
  const options={beforeSkip:null,afterSkip:null};
  for(const item of value.split(',')){
    const match=/^(before skip|after skip)\s*=\s*(.+)$/.exec(item.trim());
    if(!match)return null;
    const dimension=match[2].trim();
    if(xeLengthSp(dimension)===null)return null;
    if(match[1]==='before skip')options.beforeSkip=dimension;
    else options.afterSkip=dimension;
  }
  return options;
}

export function importTextEnvironment(source,importChildren,{includeQuote=false,documentClass=null,declaration=null,environmentDefinitions,colors,engine}={}) {
  const start=source.length-source.trimStart().length,env=textEnvironmentAt(source,start,includeQuote,documentClass,environmentDefinitions,engine,colors);
  if(!env || source.slice(env.end).trim() || [...sourceStructure(source)].some(t=>t.kind==='invalid'))return null;
  if(env.box?.kind==='framed'&&!framedBodySupported(source,env.bodyStart,env.bodyEnd))return null;
  if(env.box?.kind==='mdframed'&&!mdframedBodySupported(source,env.bodyStart,env.bodyEnd))return null;
  if(env.box?.kind==='tcolorbox'&&!tcolorboxBodySupported(source,env.bodyStart,env.bodyEnd))return null;
  if(env.name==='spacing'&&!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(env.parameters[0]?.trim()))return null;
  if(env.name==='fullwidth'&&fullwidthOptions(env.parameters[0])===null)return null;
  const frame=(env.frame||(env.box&&(env.name==='tcolorbox'||env.name==='mdframed')))
    ?framedBoxStyle(env.name,env.parameters?.[0]??'',colors):null;
  if(env.frame&&!frame)return null;
  if(env.sidebyside&&articleSideOptions(env.parameters[0])===null)return null;
  if(env.verticalRatio&&!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test((env.parameters[0]??'1').trim()))return null;
  if(env.name.startsWith('adjustwidth')&&(!isUnicodeLatex(engine)||!environmentDefinitions||
      env.parameters.some(value=>value.trim()&&xeLengthSp(value)===null)))return null;
  const step=declarationEnvironments.get(env.name);
  const childDeclaration=step?applyDeclaration(declaration??neutralDeclaration(),step):declaration;
  let ink=null,scope=colors;
  if(env.name==='color'||env.name==='colormixin'){
    if(!scope||env.name==='colormixin'&&!scope.xxcolor||environmentDefinitions?.definitions.has(env.name))return null;
    if(env.name==='colormixin')scope={...scope,alternateExtension:'!'+env.parameters[0]+scope.alternateExtension};
    else {
      const color=texColor(env.parameters.at(-1),scope,env.parameters.length===2?env.parameters[0]:null);
      if(!color)return null;
      scope={...scope,current:color};
    }
    ink=colorHex(mixedColor(scope.current,scope));
    if(!ink)return null;
  }
  const content=[],parts=[];
  const append=(from,to,layout=true)=>{
    let partDeclaration=childDeclaration,parameters=null;
    if(layout){const stripped=contentStart(source,from,to);from=stripped.start;
      partDeclaration=stripped.steps.reduce((state,delta)=>applyDeclaration(state,delta),childDeclaration);
      if(Object.keys(stripped.parameters).length)parameters=stripped.parameters;}
    if(!source.slice(from,to).trim())return;
    const raw=source.slice(from,to);
    const nodes=importChildren(raw,partDeclaration??undefined,scope??undefined);
    scope=bodyColorContext(raw,scope);
    if(!nodes.length)return;
    // Snapshot values, never aliases into the editable AST. A nested container
    // already owns its source; storing its full snapshot again grows exponentially.
    const original=nodes.map(n=>n.attrs?.environmentSource?{type:'raw',attrs:{source:n.attrs.environmentSource.source}}:structuredClone(n));
    parts.push({from,to,index:content.length,count:nodes.length,nodes:original,protected:nodes.some(n=>n.type==='raw'),...(parameters&&{parameters})});content.push(...nodes);
  };
  const body=source.slice(env.bodyStart,env.bodyEnd);
  let cursor=env.bodyStart,lowerIndex=null,cblowerIndex=-1;
  for(const token of sourceStructure(body)) {
    const from=env.bodyStart+token.index,to=env.bodyStart+token.end;
    if(!token.topLevel || from<cursor)continue;
    if(env.boxSplit?.separator && from===env.boxSplit.separator.from){
      append(cursor,from);lowerIndex=content.length;cursor=to;continue;
    }
    if(env.sidebyside && token.kind==='command' && token.value==='\\tcblower'){
      if(cblowerIndex!==-1)return null;
      append(cursor,from);
      cblowerIndex=content.length;
      cursor=to;
      continue;
    }
    if(token.kind==='blank' || token.value==='\\par') {
      append(cursor,from);cursor=to;
    } else if(token.kind==='displayMath') {
      append(cursor,from);append(from,to,false);cursor=to;
    } else if(token.kind==='begin') {
      const name=/^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
      const close=name?environmentEnd(source,from,name):null;
      // Literal environments have no emitted close token; conservatively keep
      // that remainder as one opaque child instead of guessing its boundary.
      if(!close || close.end>env.bodyEnd)break;
      append(cursor,from);append(from,close.end,false);cursor=close.end;
    }
  }
  append(cursor,env.bodyEnd);
  if(env.sidebyside&&cblowerIndex===-1)return null;
  if(!content.length)content.push({type:'paragraph'});
  const outline=env.outline&&env.parameters
    ? {command:env.outline.command,numbered:env.outline.numbered,
      title:env.parameters.filter(Boolean).join(' ').trim(),
      acronym:env.parameters[0]??''}
    : null;
  const environmentHeading=outline?.title ?? (env.name==='subsec'?env.parameters?.[0]:null);
  const definition=env.definitionContainer;
  const definitionParameters=definition?.definitionType==='minipage'
    ? [definition.minipage.position,definition.minipage.width]:null;
  const sideOptions=env.sidebyside?articleSideOptions(env.parameters[0]):null;
  const sidebyside=env.sidebyside?{...env.sidebyside,...sideOptions,split:cblowerIndex}:null;
  const verticalRatio=env.verticalRatio?(()=>{
    const parameter=(env.parameters[0]??'1').trim();
    return {provider:'memoir',parameter,ratio:Number(parameter),
      before:'\\vspace*{\\stretch{'+parameter+'}}',after:'\\vspace*{\\stretch{1}}'};
  })():null;
  const fullwidthBox=env.fullwidthBox
    ? {provider:'exam',before:'\\bigskip',after:'\\nobreak',leftSkip:'0pt',rightSkip:'0pt'}
    : null;
  return {type:'blockquote',attrs:{latexEnvironment:env.name,
    ...(env.box&&{boxContainer:true,boxKind:env.box.kind,boxProvider:env.box.provider,
      ...(env.box.wrapper&&{boxWrapper:env.box.wrapper}),
      ...(env.box.optionsRaw!=null&&{boxOptionsRaw:env.box.optionsRaw}),
      ...(env.box.geometry&&{boxGeometry:env.box.geometry})}),
    ...(definition?.definitionType==='minipage'&&{boxContainer:true,boxKind:'minipage',
      boxProvider:definition.provider.kind,boxWrapper:'minipage'}),
    ...(definition?.definitionType==='box'&&{boxContainer:true,boxKind:'definition',
      boxProvider:definition.provider.kind,boxWrapper:definition.wrapper??'minipage'}),
    ...(definitionParameters&&{environmentParameters:definitionParameters}),
    ...(frame&&{environmentFrame:frame}),
    ...(env.atomic&&{atomicBox:true}),
    ...(sidebyside&&{sidebysideSplit:sidebyside.split}),
    ...(env.rotation&&{boxRotation:true,rotationEnvironment:env.name,
      rotationAngle:env.rotation.angle,rotationOrigin:env.rotation.origin,
      rotationNoSpace:env.rotation.noSpace}),
    ...(env.landscape&&{landscape:true,landscapeProvider:env.landscape.provider,
      landscapeAngle:env.landscape.angle,landscapePageRotate:env.landscape.pageRotate}),
    ...(env.parameters&&!definitionParameters&&{environmentParameters:env.parameters}),...(ink&&{environmentColor:ink}),
    ...(outline&&{environmentOutline:outline}),
    ...(environmentHeading&&{environmentHeading}),
    ...(env.listTocSuppressor&&{listTocSuppressor:true}),
    ...(env.fill&&{verticalFill:true,environmentFill:'center'}),
    ...(env.boxSplit?.separator&&{boxSeparatorSource:source.slice(
      env.boxSplit.separator.from,env.boxSplit.separator.to),boxLowerIndex:lowerIndex??content.length}),
    environmentSource:{source,name:env.name,...(env.language&&{language:env.language}),
      ...(env.exerciseOwner&&{exerciseOwner:env.exerciseOwner.owner,
        ...(env.exerciseOwner.provider&&{exerciseProvider:env.exerciseOwner.provider}),
        ...(env.exerciseOwner.localProvider&&{exerciseProvider:env.exerciseOwner.localProvider}),
        ...(env.exerciseOwner.facts&&{exerciseKind:env.exerciseOwner.facts.kind,
          exerciseRole:env.exerciseOwner.facts.role,
          capture:env.exerciseOwner.facts.capture,conditional:Boolean(env.exerciseOwner.facts.conditional),
          external:Boolean(env.exerciseOwner.facts.external),
          ...(env.exerciseOwner.facts.uses||{})})}),
      ...(sidebyside&&{sidebyside}),...(verticalRatio&&{verticalRatio}),
      ...(fullwidthBox&&{fullwidthBox}),parts,count:content.length}},content};
}

export function serializeTextEnvironment(node,serialize) {
  const saved=node.attrs?.environmentSource;
  if(!saved || node.content?.length!==saved.count)return null;
  if(node.type==='theoremBlock'){
    if(saved.name!==node.attrs.kind || saved.begin!==node.attrs.begin)return null;
  }else if(node.type!=='blockquote'||node.attrs.latexEnvironment!==saved.name)return null;
  if(!saved.parts.length)return node.content.every(n=>n.type==='paragraph'&&!n.content?.length)?saved.source:null;
  const edits=[];
  for(const part of saved.parts) {
    const current=node.content.slice(part.index,part.index+part.count);
    const before=part.nodes.map(serialize).join('').trim(),after=current.map(serialize).join('').trim();
    if(before===after)continue;
    if(part.protected || current.some(n=>n.type==='raw'))return null;
    const raw=saved.source.slice(part.from,part.to);
    // A noncanonical spelling is still displayed and exported losslessly, but
    // must be edited in Source mode until a safe mapping is available.
    if(raw.trim()!==before)return null;
    const leading=raw.match(/^\s*/)[0],trailing=raw.slice(leading.length).match(/\s*$/)[0];
    edits.push({from:part.from,to:part.to,value:leading+after+trailing});
  }
  return edits.reverse().reduce((s,e)=>s.slice(0,e.from)+e.value+s.slice(e.to),saved.source);
}

