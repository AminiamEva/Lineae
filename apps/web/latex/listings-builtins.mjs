// Keyword, comment, string and texcs definitions transcribed from the
// TeX Live 2025 listings drivers (lstlang1/2/3.sty), which are distributed
// under the LaTeX Project Public License. Only language facts are kept here;
// comments and package source code are not copied.
export const BUILTIN_LISTING_DEFINITIONS = {
 "Python$2": {
  "name": "Python",
  "dialect": "2",
  "base": null,
  "fields": [
   "morekeywords={and, as, assert, break, class, continue, def, del, elif,\n    else, except, exec, finally, for, from, global, if, import, in, is,\n    lambda, not, or, pass, print, raise, return, try, while, with, yield}",
   "morekeywords=[2]{abs, all, any, basestring, bin, bool, bytearray,\n    callable, chr, classmethod, cmp, compile, complex, delattr, dict, dir,\n    divmod, enumerate, eval, execfile, file, filter, float, format,\n    frozenset, getattr, globals, hasattr, hash, help, hex, id, input, int,\n    isinstance, issubclass, iter, len, list, locals, long, map, max,\n    memoryview, min, next, object, oct, open, ord, pow, property, range,\n    raw_input, reduce, reload, repr, reversed, round, set, setattr, slice,\n    sorted, staticmethod, str, sum, super, tuple, type, unichr, unicode,\n    vars, xrange, zip, __import__, apply, buffer, coerce, intern}",
   "sensitive=true",
   "morecomment=[l]\\#",
   "morestring=[s]{'''}{'''}",
   "morestring=[s]{\"\"\"}{\"\"\"}",
   "morestring=[b]'",
   "morestring=[b]\""
  ]
 },
 "Python$3": {
  "name": "Python",
  "dialect": "3",
  "base": {
   "dialect": "2",
   "name": "Python"
  },
  "fields": [
   "deletekeywords={exec, print}",
   "morekeywords={False, None, True, async, await, nonlocal,\n                match, case}",
   "deletekeywords=[2]{apply, basestring, buffer, cmp, coerce, execfile, \n    file, intern, long, raw_input, reduce, reload, unichr, unicode, xrange}",
   "morekeywords=[2]{aiter, anext, ascii, breakpoint, bytes, exec}",
   "morestring=[s]{r'}{'}",
   "morestring=[s]{r\"}{\"}",
   "morestring=[s]{r'''}{'''}",
   "morestring=[s]{r\"\"\"}{\"\"\"}",
   "morestring=[s]{R'}{'}",
   "morestring=[s]{R\"}{\"}",
   "morestring=[s]{R'''}{'''}",
   "morestring=[s]{R\"\"\"}{\"\"\"}",
   "morestring=[s]{u'}{'}",
   "morestring=[s]{u\"}{\"}",
   "morestring=[s]{u'''}{'''}",
   "morestring=[s]{u\"\"\"}{\"\"\"}",
   "morestring=[s]{U'}{'}",
   "morestring=[s]{U\"}{\"}",
   "morestring=[s]{U'''}{'''}",
   "morestring=[s]{U\"\"\"}{\"\"\"}",
   "morestring=[s]{f'}{'}",
   "morestring=[s]{f\"}{\"}",
   "morestring=[s]{f'''}{'''}",
   "morestring=[s]{f\"\"\"}{\"\"\"}",
   "morestring=[s]{F'}{'}",
   "morestring=[s]{F\"}{\"}",
   "morestring=[s]{F'''}{'''}",
   "morestring=[s]{F\"\"\"}{\"\"\"}",
   "morestring=[s]{b'}{'}",
   "morestring=[s]{b\"}{\"}",
   "morestring=[s]{b'''}{'''}",
   "morestring=[s]{b\"\"\"}{\"\"\"}",
   "morestring=[s]{B'}{'}",
   "morestring=[s]{B\"}{\"}",
   "morestring=[s]{B'''}{'''}",
   "morestring=[s]{B\"\"\"}{\"\"\"}"
  ]
 },
 "C$ANSI": {
  "name": "C",
  "dialect": "ANSI",
  "base": null,
  "fields": [
   "morekeywords={auto,break,case,char,const,continue,default,do,double,\n      else,enum,extern,float,for,goto,if,int,long,register,return,\n      short,signed,sizeof,static,struct,switch,typedef,union,unsigned,\n      void,volatile,while}",
   "sensitive",
   "morecomment=[s]{/*}{*/}",
   "morecomment=[l]//",
   "morestring=[b]\"",
   "morestring=[b]'",
   "moredelim=*[directive]\\#",
   "moredirectives={define,elif,else,endif,error,if,ifdef,ifndef,line,\n      include,pragma,undef,warning}"
  ]
 },
 "C++$ISO": {
  "name": "C++",
  "dialect": "ISO",
  "base": {
   "dialect": "ANSI",
   "name": "C"
  },
  "fields": [
   "morekeywords={and,and_eq,asm,bad_cast,bad_typeid,bitand,bitor,bool,\n      catch,class,compl,const_cast,delete,dynamic_cast,explicit,export,\n      false,friend,inline,mutable,namespace,new,not,not_eq,operator,or,\n      or_eq,private,protected,public,reinterpret_cast,static_cast,\n      template,this,throw,true,try,typeid,type_info,typename,using,\n      virtual,wchar_t,xor,xor_eq}"
  ]
 },
 "C++$11": {
  "name": "C++",
  "dialect": "11",
  "base": {
   "dialect": "ISO",
   "name": "C++"
  },
  "fields": [
   "morekeywords={alignas,alignof,char16_t,char32_t,constexpr,\n      decltype,noexcept,nullptr,static_assert,thread_local}"
  ]
 },
 "Java$": {
  "name": "Java",
  "dialect": "",
  "base": null,
  "fields": [
   "morekeywords={abstract,boolean,break,byte,case,catch,char,class,\n      const,continue,default,do,double,else,extends,false,final,\n      finally,float,for,goto,if,implements,import,instanceof,int,\n      interface,label,long,native,new,null,package,private,protected,\n      public,return,short,static,super,switch,synchronized,this,throw,\n      throws,transient,true,try,void,volatile,while}",
   "sensitive",
   "morecomment=[l]//",
   "morecomment=[s]{/*}{*/}",
   "morestring=[b]\"",
   "morestring=[b]'"
  ]
 },
 "SQL$": {
  "name": "SQL",
  "dialect": "",
  "base": null,
  "fields": [
   "morekeywords={ABSOLUTE,ACTION,ADD,ALLOCATE,ALTER,ARE,AS,ASSERTION,\n      AT,BEGIN,BETWEEN,BIT_LENGTH,BOTH,BY,CASCADE,CASCADED,CASE,CAST,\n      CATALOG,CHAR_LENGTH,CHARACTER_LENGTH,CLUSTER,COALESCE,\n      COLLATE,COLLATION,COLUMN,CONNECT,CONNECTION,CONSTRAINT,\n      CONSTRAINTS,CONVERT,CORRESPONDING,CREATE,CROSS,CURRENT_DATE,\n      CURRENT_TIME,CURRENT_TIMESTAMP,CURRENT_USER,DAY,DEALLOCATE,\n      DEC,DEFERRABLE,DEFERED,DESCRIBE,DESCRIPTOR,DIAGNOSTICS,\n      DISCONNECT,DOMAIN,DROP,ELSE,END,EXEC,EXCEPT,EXCEPTION,EXECUTE,\n      EXTERNAL,EXTRACT,FALSE,FIRST,FOREIGN,FROM,FULL,GET,GLOBAL,\n      GRAPHIC,HAVING,HOUR,IDENTITY,IMMEDIATE,INDEX,INITIALLY,INNER,\n      INPUT,INSENSITIVE,INSERT,INTO,INTERSECT,INTERVAL,\n      ISOLATION,JOIN,KEY,LAST,LEADING,LEFT,LEVEL,LIMIT,LOCAL,LOWER,\n      MATCH,MINUTE,MONTH,NAMES,NATIONAL,NATURAL,NCHAR,NEXT,NO,NOT,NULL,\n      NULLIF,OCTET_LENGTH,ON,ONLY,ORDER,ORDERED,OUTER,OUTPUT,OVERLAPS,\n      PAD,PARTIAL,POSITION,PREPARE,PRESERVE,PRIMARY,PRIOR,READ,\n      RELATIVE,RESTRICT,REVOKE,RIGHT,ROWS,SCROLL,SECOND,SELECT,SESSION,\n      SESSION_USER,SIZE,SPACE,SQLSTATE,SUBSTRING,SYSTEM_USER,\n      TABLE,TEMPORARY,THEN,TIMEZONE_HOUR,\n      TIMEZONE_MINUTE,TRAILING,TRANSACTION,TRANSLATE,TRANSLATION,TRIM,\n      TRUE,UNIQUE,UNKNOWN,UPPER,USAGE,USING,VALUE,VALUES,\n      VARGRAPHIC,VARYING,WHEN,WHERE,WRITE,YEAR,ZONE,\n      AND,ASC,avg,CHECK,COMMIT,count,DECODE,DESC,DISTINCT,GROUP,IN,\n      LIKE,NUMBER,ROLLBACK,SUBSTR,sum,VARCHAR2,\n      MIN,MAX,UNION,UPDATE,\n      ALL,ANY,CUBE,CUBE,DEFAULT,DELETE,EXISTS,GRANT,OR,RECURSIVE,\n      ROLE,ROLLUP,SET,SOME,TRIGGER,VIEW}",
   "morendkeywords={BIT,BLOB,CHAR,CHARACTER,CLOB,DATE,DECIMAL,FLOAT,\n      INT,INTEGER,NUMERIC,SMALLINT,TIME,TIMESTAMP,VARCHAR}",
   "sensitive=false",
   "morecomment=[l]--",
   "morecomment=[s]{/*}{*/}",
   "morestring=[d]'",
   "morestring=[d]\""
  ]
 },
 "sh$": {
  "name": "sh",
  "dialect": "",
  "base": null,
  "fields": [
   "morekeywords={awk,break,case,cat,cd,continue,do,done,echo,elif,else,\n      env,esac,eval,exec,exit,export,expr,false,fi,for,function,getopts,\n      hash,history,if,in,kill,login,newgrp,nice,nohup,ps,pwd,read,\n      readonly,return,set,sed,shift,test,then,times,trap,true,type,\n      ulimit,umask,unset,until,wait,while}",
   "morecomment=[l]\\#",
   "morestring=[d]\"",
   "morestring=[d]'"
  ]
 },
 "bash$": {
  "name": "bash",
  "dialect": "",
  "base": {
   "dialect": "",
   "name": "sh"
  },
  "fields": [
   "morekeywords={alias,bg,bind,builtin,caller,command,compgen,compopt,\n      complete,coproc,declare,disown,dirs,enable,fc,fg,help,history,\n      jobs,let,local,logout,mapfile,printf,pushd,popd,readarray,select,\n      set,suspend,shopt,source,times,type,typeset,ulimit,unalias,wait}"
  ]
 },
 "TeX$primitive": {
  "name": "TeX",
  "dialect": "primitive",
  "base": null,
  "fields": [
   "moretexcs={above,abovedisplayshortskip,abovedisplayskip,aftergroup,\n      abovewithdelims,accent,adjdemerits,advance,afterassignment,atop,\n      atopwithdelims,badness,baselineskip,batchmode,begingroup,\n      belowdisplayshortskip,belowdisplayskip,binoppenalty,botmark,box,\n      boxmaxdepth,brokenpenalty,catcode,char,chardef,cleaders,closein,\n      closeout,clubpenalty,copy,count,countdef,cr,crcr,csname,day,\n      deadcycles,def,defaulthyphenchar,defaultskewchar,delcode,\n      delimiter,delimiterfactor,delimitershortfall,dimen,dimendef,\n      discretionary,displayindent,displaylimits,displaystyle,\n      displaywidowpenalty,displaywidth,divide,doublehyphendemerits,dp,\n      edef,else,emergencystretch,end,endcsname,endgroup,endinput,\n      endlinechar,eqno,errhelp,errmessage,errorcontextlines,\n      errorstopmode,escapechar,everycr,everydisplay,everyhbox,everyjob,\n      everymath,everypar,everyvbox,exhyphenpenalty,expandafter,fam,fi,\n      finalhypendemerits,firstmark,floatingpenalty,font,fontdimen,\n      fontname,futurelet,gdef,global,globaldefs,halign,hangafter,\n      hangindent,hbadness,hbox,hfil,hfill,hfilneg,hfuzz,hoffset,\n      holdinginserts,hrule,hsize,hskip,hss,ht,hyphenation,hyphenchar,\n      hyphenpenalty,if,ifcase,ifcat,ifdim,ifeof,iffalse,ifhbox,ifhmode,\n      ifinner,ifmmode,ifnum,ifodd,iftrue,ifvbox,ifvmode,ifvoid,ifx,\n      ignorespaces,immediate,indent,input,insert,insertpenalties,\n      interlinepenalty,jobname,kern,language,lastbox,lastkern,\n      lastpenalty,lastskip,lccode,leaders,left,lefthyphenmin,leftskip,\n      leqno,let,limits,linepenalty,lineskip,lineskiplimit,long,\n      looseness,lower,lowercase,mag,mark,mathaccent,mathbin,mathchar,\n      mathchardef,mathchoice,mathclose,mathcode,mathinner,mathop,\n      mathopen,mathord,mathpunct,mathrel,mathsurround,maxdeadcycles,\n      maxdepth,meaning,medmuskip,message,mkern,month,moveleft,\n      moveright,mskip,multiply,muskip,muskipdef,newlinechar,noalign,\n      noboundary,noexpand,noindent,nolimits,nonscript,nonstopmode,\n      nulldelimiterspace,nullfont,number,omit,openin,openout,or,outer,\n      output,outputpenalty,over,overfullrule,overline,overwithdelims,\n      pagedepth,pagefilllstretch,pagefillstretch,pagefilstretch,\n      pagegoal,pageshrink,pagestretch,pagetotal,par,parfillskip,\n      parindent,parshape,parskip,patterns,pausing,penalty,\n      postdisplaypenalty,predisplaypenalty,predisplaysize,pretolerance,\n      prevdepth,prevgraf,radical,raise,read,relax,relpenalty,right,\n      righthyphenmin,rightskip,romannumeral,scriptfont,\n      scriptscriptfont,scriptscriptstyle,scriptspace,scriptstyle,\n      scrollmode,setbox,setlanguage,sfcode,shipout,show,showbox,\n      showboxbreadth,showboxdepth,showlists,showthe,skewchar,skip,\n      skipdef,spacefactor,spaceskip,span,special,splitbotmark,\n      splitfirstmark,splitmaxdepth,splittopskip,string,tabskip,\n      textfont,textstyle,the,thickmuskip,thinmuskip,time,toks,toksdef,\n      tolerance,topmark,topskip,tracingcommands,tracinglostchars,\n      tracingmacros,tracingonline,tracingoutput,tracingpages,\n      tracingparagraphs,tracingrestores,tracingstats,uccode,uchyph,\n      underline,unhbox,unhcopy,unkern,unpenalty,unskip,unvbox,unvcopy,\n      uppercase,vadjust,valign,vbadness,vbox,vcenter,vfil,vfill,\n      vfilneg,vfuzz,voffset,vrule,vsize,vskip,vsplit,vss,vtop,wd,\n      widowpenalty,write,xdef,xleaders,xspaceskip,year}",
   "sensitive",
   "alsoother={0123456789$_}",
   "morecomment=[l]\\%"
  ]
 },
 "TeX$common": {
  "name": "TeX",
  "dialect": "common",
  "base": {
   "dialect": "primitive",
   "name": "TeX"
  },
  "fields": [
   "moretexcs={active,acute,ae,AE,aleph,allocationnumber,allowbreak,\n      alpha,amalg,angle,approx,arccos,arcsin,arctan,arg,arrowvert,\n      Arrowvert,ast,asymp,b,backslash,bar,beta,bgroup,big,Big,bigbreak,\n      bigcap,bigcirc,bigcup,bigg,Bigg,biggl,Biggl,biggm,Biggm,biggr,\n      Biggr,bigl,Bigl,bigm,Bigm,bigodot,bigoplus,bigotimes,bigr,Bigr,\n      bigskip,bigskipamount,bigsqcup,bigtriangledown,bigtriangleup,\n      biguplus,bigvee,bigwedge,bmod,bordermatrix,bot,bowtie,brace,\n      braceld,bracelu,bracerd,braceru,bracevert,brack,break,breve,\n      buildrel,bullet,c,cap,cases,cdot,cdotp,cdots,centering,\n      centerline,check,chi,choose,circ,clubsuit,colon,cong,coprod,\n      copyright,cos,cosh,cot,coth,csc,cup,d,dag,dagger,dashv,ddag,\n      ddagger,ddot,ddots,deg,delta,Delta,det,diamond,diamondsuit,dim,\n      displaylines,div,do,dospecials,dot,doteq,dotfill,dots,downarrow,\n      Downarrow,downbracefill,egroup,eject,ell,empty,emptyset,endgraf,\n      endline,enskip,enspace,epsilon,equiv,eta,exists,exp,filbreak,\n      flat,fmtname,fmtversion,footins,footnote,footnoterule,forall,\n      frenchspacing,frown,gamma,Gamma,gcd,ge,geq,gets,gg,goodbreak,\n      grave,H,hat,hbar,heartsuit,hglue,hideskip,hidewidth,hom,\n      hookleftarrow,hookrightarrow,hphantom,hrulefill,i,ialign,iff,Im,\n      imath,in,inf,infty,int,interdisplaylinepenalty,\n      interfootnotelinepenalty,intop,iota,item,j,jmath,joinrel,jot,\n      kappa,ker,l,L,lambda,Lambda,land,langle,lbrace,lbrack,lceil,\n      ldotp,ldots,le,leavevmode,leftarrow,Leftarrow,leftarrowfill,\n      leftharpoondown,leftharpoonup,leftline,leftrightarrow,\n      Leftrightarrow,leq,lfloor,lg,lgroup,lhook,lim,liminf,limsup,line,\n      ll,llap,lmoustache,ln,lnot,log,longleftarrow,Longleftarrow,\n      longleftrightarrow,Longleftrightarrow,longmapsto,longrightarrow,\n      Longrightarrow,loop,lor,lq,magstep,magstep,magstephalf,mapsto,\n      mapstochar,mathhexbox,mathpalette,mathstrut,matrix,max,maxdimen,\n      medbreak,medskip,medskipamount,mid,min,models,mp,mu,multispan,\n      nabla,narrower,natural,ne,nearrow,neg,negthinspace,neq,newbox,\n      newcount,newdimen,newfam,newif,newinsert,newlanguage,newmuskip,\n      newread,newskip,newtoks,newwrite,next,ni,nobreak,nointerlineskip,\n      nonfrenchspacing,normalbaselines,normalbaselineskip,\n      normallineskip,normallineskiplimit,not,notin,nu,null,nwarrow,o,O,\n      oalign,obeylines,obeyspaces,odot,oe,OE,offinterlineskip,oint,\n      ointop,omega,Omega,ominus,ooalign,openup,oplus,oslash,otimes,\n      overbrace,overleftarrow,overrightarrow,owns,P,parallel,partial,\n      perp,phantom,phi,Phi,pi,Pi,pm,pmatrix,pmod,Pr,prec,preceq,prime,\n      prod,propto,psi,Psi,qquad,quad,raggedbottom,raggedright,rangle,\n      rbrace,rbrack,rceil,Re,relbar,Relbar,removelastskip,repeat,\n      rfloor,rgroup,rho,rhook,rightarrow,Rightarrow,rightarrowfill,\n      rightharpoondown,rightharpoonup,rightleftharpoons,rightline,rlap,\n      rmoustache,root,rq,S,sb,searrow,sec,setminus,sharp,showhyphens,\n      sigma,Sigma,sim,simeq,sin,sinh,skew,slash,smallbreak,smallint,\n      smallskip,smallskipamount,smash,smile,sp,space,spadesuit,sqcap,\n      sqcup,sqrt,sqsubseteq,sqsupseteq,ss,star,strut,strutbox,subset,\n      subseteq,succ,succeq,sum,sup,supset,supseteq,surd,swarrow,t,tan,\n      tanh,tau,TeX,theta,Theta,thinspace,tilde,times,to,top,tracingall,\n      triangle,triangleleft,triangleright,u,underbar,underbrace,\n      uparrow,Uparrow,upbracefill,updownarrow,Updownarrow,uplus,\n      upsilon,Upsilon,v,varepsilon,varphi,varpi,varrho,varsigma,\n      vartheta,vdash,vdots,vec,vee,vert,Vert,vglue,vphantom,wedge,\n      widehat,widetilde,wlog,wp,wr,xi,Xi,zeta}"
  ]
 },
 "TeX$plain": {
  "name": "TeX",
  "dialect": "plain",
  "base": {
   "dialect": "common",
   "name": "TeX"
  },
  "fields": [
   "moretexcs={advancepageno,beginsection,bf,bffam,bye,cal,cleartabs,\n      columns,dosupereject,endinsert,eqalign,eqalignno,fiverm,fivebf,\n      fivei,fivesy,folio,footline,hang,headline,it,itemitem,itfam,\n      leqalignno,magnification,makefootline,makeheadline,midinsert,mit,\n      mscount,nopagenumbers,normalbottom,of,oldstyle,pagebody,\n      pagecontents,pageinsert,pageno,plainoutput,preloaded,proclaim,rm,\n      settabs,sevenbf,seveni,sevensy,sevenrm,sl,slfam,supereject,\n      tabalign,tabs,tabsdone,tabsyet,tenbf,tenex,teni,tenit,tenrm,\n      tensl,tensy,tentt,textindent,topglue,topins,topinsert,tt,ttfam,\n      ttraggedright,vfootnote}"
  ]
 },
 "TeX$LaTeX": {
  "name": "TeX",
  "dialect": "LaTeX",
  "base": {
   "dialect": "common",
   "name": "TeX"
  },
  "fields": [
   "moretexcs={a,AA,aa,addcontentsline,addpenalty,addtocontents,\n      addtocounter,addtolength,addtoversion,addvspace,alph,Alph,and,\n      arabic,array,arraycolsep,arrayrulewidth,arraystretch,author,\n      baselinestretch,begin,bezier,bfseries,bibcite,bibdata,bibitem,\n      bibliography,bibliographystyle,bibstyle,bigskip,boldmath,\n      botfigrule,bottomfraction,Box,caption,center,CheckCommand,circle,\n      citation,cite,cleardoublepage,clearpage,cline,columnsep,\n      columnseprule,columnwidth,contentsline,dashbox,date,dblfigrule,\n      dblfloatpagefraction,dblfloatsep,dbltextfloatsep,dbltopfraction,\n      defaultscriptratio,defaultscriptscriptratio,depth,Diamond,\n      displaymath,document,documentclass,documentstyle,doublerulesep,\n      em,emph,endarray,endcenter,enddisplaymath,enddocument,\n      endenumerate,endeqnarray,endequation,endflushleft,endflushright,\n      enditemize,endlist,endlrbox,endmath,endminipage,endpicture,\n      endsloppypar,endtabbing,endtabular,endtrivlist,endverbatim,\n      enlargethispage,ensuremath,enumerate,eqnarray,equation,\n      evensidemargin,extracolsep,fbox,fboxrule,fboxsep,filecontents,\n      fill,floatpagefraction,floatsep,flushbottom,flushleft,flushright,\n      fnsymbol,fontencoding,fontfamily,fontseries,fontshape,fontsize,\n      fontsubfuzz,footnotemark,footnotesep,footnotetext,footskip,frac,\n      frame,framebox,fussy,glossary,headheight,headsep,height,hline,\n      hspace,I,include,includeonly,index,inputlineno,intextsep,\n      itemindent,itemize,itemsep,iterate,itshape,Join,kill,label,\n      labelsep,labelwidth,LaTeX,LaTeXe,leadsto,lefteqn,leftmargin,\n      leftmargini,leftmarginii,leftmarginiii,leftmarginiv,leftmarginv,\n      leftmarginvi,leftmark,lhd,lim,linebreak,linespread,linethickness,\n      linewidth,list,listfiles,listfiles,listparindent,lrbox,\n      makeatletter,makeatother,makebox,makeglossary,makeindex,\n      makelabel,MakeLowercase,MakeUppercase,marginpar,marginparpush,\n      marginparsep,marginparwidth,markboth,markright,math,mathbf,\n      mathellipsis,mathgroup,mathit,mathrm,mathsf,mathsterling,mathtt,\n      mathunderscore,mathversion,mbox,mdseries,mho,minipage,\n      multicolumn,multiput,NeedsTeXFormat,newcommand,newcounter,\n      newenvironment,newfont,newhelp,newlabel,newlength,newline,\n      newmathalphabet,newpage,newsavebox,newtheorem,nobreakspace,\n      nobreakspace,nocite,nocorr,nocorrlist,nofiles,nolinebreak,\n      nonumber,nopagebreak,normalcolor,normalfont,normalmarginpar,\n      numberline,obeycr,oddsidemargin,oldstylenums,onecolumn,oval,\n      pagebreak,pagenumbering,pageref,pagestyle,paperheight,paperwidth,\n      paragraphmark,parbox,parsep,partopsep,picture,poptabs,pounds,\n      protect,pushtabs,put,qbezier,qbeziermax,r,raggedleft,raisebox,\n      ref,refstepcounter,renewcommand,renewenvironment,restorecr,\n      reversemarginpar,rhd,rightmargin,rightmark,rmfamily,roman,Roman,\n      rootbox,rule,samepage,sbox,scshape,secdef,section,sectionmark,\n      selectfont,setcounter,settodepth,settoheight,settowidth,sffamily,\n      shortstack,showoutput,showoverfull,sloppy,sloppypar,slshape,\n      smallskip,sqsubset,sqsupset,SS,stackrel,stepcounter,stop,stretch,\n      subparagraphmark,subsectionmark,subsubsectionmark,sum,\n      suppressfloats,symbol,tabbing,tabbingsep,tabcolsep,tabular,\n      tabularnewline,textasciicircum,textasciitilde,textbackslash,\n      textbar,textbf,textbraceleft,textbraceright,textbullet,\n      textcircled,textcompwordmark,textdagger,textdaggerdbl,textdollar,\n      textellipsis,textemdash,textendash,textexclamdown,textfloatsep,\n      textfraction,textgreater,textheight,textit,textless,textmd,\n      textnormal,textparagraph,textperiodcentered,textquestiondown,\n      textquotedblleft,textquotedblright,textquoteleft,textquoteright,\n      textregistered,textrm,textsc,textsection,textsf,textsl,\n      textsterling,textsuperscript,texttrademark,texttt,textunderscore,\n      textup,textvisiblespace,textwidth,thanks,thefootnote,thempfn,\n      thempfn,thempfootnote,thepage,thepage,thicklines,thinlines,\n      thispagestyle,title,today,topfigrule,topfraction,topmargin,\n      topsep,totalheight,tracingfonts,trivlist,ttfamily,twocolumn,\n      typein,typeout,unboldmath,unitlength,unlhd,unrhd,upshape,usebox,\n      usecounter,usefont,usepackage,value,vector,verb,verbatim,vline,\n      vspace,width,\n      normalsize,small,footnotesize,scriptsize,tiny,large,Large,LARGE,\n      huge,Huge}"
  ]
 },
 "TeX$AlLaTeX": {
  "name": "TeX",
  "dialect": "AlLaTeX",
  "base": {
   "dialect": "LaTeX",
   "name": "TeX"
  },
  "fields": [
   "moretexcs={AtBeginDocument,AtBeginDvi,AtEndDocument,AtEndOfClass,\n      AtEndOfPackage,ClassError,ClassInfo,ClassWarning,\n      ClassWarningNoLine,CurrentOption,DeclareErrorFont,\n      DeclareFixedFont,DeclareFontEncoding,DeclareFontEncodingDefaults,\n      DeclareFontFamily,DeclareFontShape,DeclareFontSubstitution,\n      DeclareMathAccent,DeclareMathAlphabet,DeclareMathAlphabet,\n      DeclareMathDelimiter,DeclareMathRadical,DeclareMathSizes,\n      DeclareMathSymbol,DeclareMathVersion,DeclareOldFontCommand,\n      DeclareOption,DeclarePreloadSizes,DeclareRobustCommand,\n      DeclareSizeFunction,DeclareSymbolFont,DeclareSymbolFontAlphabet,\n      DeclareTextAccent,DeclareTextAccentDefault,DeclareTextCommand,\n      DeclareTextCommandDefault,DeclareTextComposite,\n      DeclareTextCompositeCommand,DeclareTextFontCommand,\n      DeclareTextSymbol,DeclareTextSymbolDefault,ExecuteOptions,\n      GenericError,GenericInfo,GenericWarning,IfFileExists,\n      InputIfFileExists,LoadClass,LoadClassWithOptions,MessageBreak,\n      OptionNotUsed,PackageError,PackageInfo,PackageWarning,\n      PackageWarningNoLine,PassOptionsToClass,PassOptionsToPackage,\n      ProcessOptionsProvidesClass,ProvidesFile,ProvidesFile,\n      ProvidesPackage,ProvideTextCommand,RequirePackage,\n      RequirePackageWithOptions,SetMathAlphabet,SetSymbolFont,\n      TextSymbolUnavailable,UseTextAccent,UseTextSymbol}",
   "morekeywords={array,center,displaymath,document,enumerate,eqnarray,\n      equation,flushleft,flushright,itemize,list,lrbox,math,minipage,\n      picture,sloppypar,tabbing,tabular,trivlist,verbatim}"
  ]
 }
};
export const BUILTIN_LISTING_DEFAULTS = {
 "Python": "2",
 "C": "ANSI",
 "C++": "ISO",
 "TeX": "plain"
};
