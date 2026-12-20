export const mathSymbols = [
  'alpha','beta','gamma','delta','epsilon','varepsilon','zeta','eta','theta','vartheta','iota','kappa','varkappa','lambda','mu','nu','xi','omicron','pi','varpi','rho','varrho','sigma','varsigma','tau','upsilon','phi','varphi','chi','psi','omega','digamma',
  'Alpha','Beta','Gamma','Delta','Epsilon','Zeta','Eta','Theta','Iota','Kappa','Lambda','Mu','Nu','Xi','Omicron','Pi','Rho','Sigma','Tau','Upsilon','Phi','Chi','Psi','Omega',
  'leq','le','geq','ge','neq','ne','approx','approxeq','equiv','sim','simeq','backsimeq','cong','propto','varpropto','ll','lll','gg','ggg','prec','succ','preceq','succeq','precsim','succsim','precapprox','succapprox','lesssim','gtrsim','lessgtr','gtrless','lesseqgtr','gtreqless','leqq','geqq','leqslant','geqslant','nleq','ngeq','nless','ngtr','nleqq','ngeqq','lneq','gneq','lneqq','gneqq','nsim','ncong','asymp','doteq','doteqdot','fallingdotseq','risingdotseq','eqcirc','circeq','triangleq','bumpeq','Bumpeq','between','pitchfork','shortmid','shortparallel','mid','parallel','nmid','nparallel','perp','models','vdash','dashv','vDash','Vdash','Vvdash','nvdash','nvDash','smile','frown','bowtie','Join','subset','supset','subseteq','supseteq','subsetneq','supsetneq','subseteqq','supseteqq','nsubseteq','nsupseteq','nsubset','nsupset','sqsubset','sqsupset','sqsubseteq','sqsupseteq','in','notin','ni','owns','notni','emptyset','varnothing','complement','setminus','smallsetminus','forall','exists','nexists','neg','lnot','land','wedge','lor','vee','barwedge','veebar','curlywedge','curlyvee','nor','therefore','because','models','top','bot','angle','measuredangle','sphericalangle','triangle','triangledown','triangleleft','triangleright','trianglelefteq','trianglerighteq','bigtriangleup','bigtriangledown','square','Box','blacksquare','diamond','Diamond','lozenge','blacklozenge','bigcirc','circledS','circledR','clubsuit','diamondsuit','heartsuit','spadesuit','checkmark','maltese','infty','partial','nabla','prime','backprime','hbar','hslash','ell','wp','Re','Im','aleph','beth','gimel','daleth','eth','mho','Finv','Game','Bbbk','imath','jmath',
  'pm','mp','times','div','cdot','cdotp','ast','star','circ','bullet','centerdot','oplus','ominus','otimes','oslash','odot','circleddash','circledast','circledcirc','boxplus','boxminus','boxtimes','boxdot','cup','cap','uplus','sqcup','sqcap','wr','amalg','dagger','ddagger','intercal','dotplus','divideontimes','ltimes','rtimes','leftthreetimes','rightthreetimes','doublebarwedge',
  'to','rightarrow','leftarrow','leftrightarrow','Rightarrow','Leftarrow','Leftrightarrow','mapsto','longmapsto','uparrow','downarrow','updownarrow','Uparrow','Downarrow','Updownarrow','nearrow','searrow','swarrow','nwarrow','hookrightarrow','hookleftarrow','rightharpoonup','rightharpoondown','leftharpoonup','leftharpoondown','rightleftharpoons','leftrightharpoons','longrightarrow','longleftarrow','longleftrightarrow','Longrightarrow','Longleftarrow','Longleftrightarrow','implies','impliedby','twoheadrightarrow','twoheadleftarrow','rightrightarrows','leftleftarrows','upuparrows','downdownarrows','rightsquigarrow','leftrightsquigarrow','leadsto','multimap','nrightarrow','nleftarrow','nleftrightarrow','nRightarrow','nLeftarrow','nLeftrightarrow','curvearrowright','curvearrowleft','circlearrowright','circlearrowleft','looparrowright','looparrowleft','Rrightarrow','Lleftarrow','Lsh','Rsh','restriction',
  'sum','prod','coprod','int','iint','iiint','oint','oiint','oiiint','smallint','bigcup','bigcap','bigvee','bigwedge','bigoplus','bigotimes','bigodot','biguplus','bigsqcup','Cap','Cup','doublecap','doublecup','sqcup','sqcap','uplus',
  'sin','cos','tan','cot','sec','csc','sinh','cosh','tanh','coth','arcsin','arccos','arctan','log','ln','lg','exp','lim','limsup','liminf','sup','inf','max','min','det','gcd','dim','ker','hom','arg','Pr','mod','bmod','pmod',
  'hat','check','tilde','acute','grave','dot','ddot','dddot','ddddot','breve','bar','vec','overline','underline','overrightarrow','overleftarrow','overleftrightarrow','widehat','widetilde','overbrace','underbrace','overparen','underparen','underrightarrow','underleftarrow','underleftrightarrow','mathring',
  'langle','rangle','lfloor','rfloor','lceil','rceil','lbrace','rbrace','vert','Vert','lvert','rvert','lVert','rVert','lparen','rparen','lbrack','rbrack','lgroup','rgroup','lmoustache','rmoustache','llbracket','rrbracket',
  'ldots','cdots','vdots','ddots','dotsb','dotsc','dotsi','dotsm','dotso','mathellipsis',
  'quad','qquad','enspace','enskip','space',',',';',':','!',' ',
  'mathbf','mathrm','mathit','mathsf','mathtt','mathcal','mathbb','mathfrak','mathscr','boldsymbol','bm','text','textrm','textnormal','operatorname','operatorname*','color','textcolor',
];

const alphabetPackages = new Map([
  ['mathrsfs', ['mathscr']],
  ['calrsfs', ['mathcal', 'mathrsfs']],
  ['dutchcal', ['mathcal', 'mathbcal']],
  ['mathalfa', ['mathcal', 'mathbfcal', 'mathbcal', 'mathscr', 'mathbfscr', 'mathbscr']],
  ['mathalpha', ['mathcal', 'mathbfcal', 'mathbcal', 'mathscr', 'mathbfscr', 'mathbscr']],
  ['bm', ['bm', 'boldsymbol', 'hm', 'heavysymbol']],
]);
const rsfs = {family: 'rsfs', regular: 'rsfs', bold: null};
const dutchcal = {family: 'dutchcal', regular: 'dutchcal-r', bold: 'dutchcal-b'};
const mathalphaAlphabets = {
  cal: new Map([
    ['boondoxo', {family: 'BOONDOX-calo', regular: 'BOONDOX-r-calo', bold: 'BOONDOX-b-calo'}],
    ['zapfc', {family: 'urwchancal', regular: 'urwchancal', bold: null}],
  ]),
  scr: new Map([
    ['boondox', {family: 'BOONDOX-scr', regular: 'BOONDOX-r-cal', bold: 'BOONDOX-b-cal'}],
  ]),
};

export function scientificMathAlphabets(configuration, resolvedPackages = []) {
  const commands = new Map();
  const diagnostic = new Set(configuration.providers
    .filter(provider => provider.capability === 'diagnostic').map(provider => provider.name));
  function set(name, owner, face = null, scale = 1, series = 'regular') {
    commands.set(name, {owner, face, scale, series});
  }
  function unresolved(name) {
    for (const command of alphabetPackages.get(name) ?? []) set(command, name);
  }
  const direct = new Set();
  for (const load of configuration.declarations) {
    const {name} = load;
    if (!alphabetPackages.has(name)) continue;
    if (load.scope !== 'document' || load.opaque) {
      unresolved(name);
      continue;
    }
    if (direct.has(name)) continue;
    direct.add(name);
    if (diagnostic.has(name) || name === 'mathalfa' && diagnostic.has('mathalpha')) {
      unresolved(name);
      continue;
    }
    if (name === 'mathrsfs') set('mathscr', name, rsfs);
    if (name === 'calrsfs') {
      set('mathcal', name, rsfs);
      set('mathrsfs', name, rsfs);
    }
    if (name === 'dutchcal') {
      set('mathcal', name, dutchcal);
      set('mathbcal', name, dutchcal, 1, 'bold');
    }
    if (name === 'bm') {
      const face = {family: 'cmmib', regular: 'cmmib', bold: null};
      set('bm', name, face);
      set('boldsymbol', name, face);
      set('hm', name);
      set('heavysymbol', name);
    }
    const alpha = configuration.mathalpha;
    if (alpha?.owner.index !== load.index) continue;
    if (!alpha.effectiveOptions) { unresolved(name); continue; }
    const options = new Map(alpha.effectiveOptions.map(option => [option.key, option.value]));
    if ([...options.keys()].some(key => !['cal', 'calscaled', 'scr', 'scrscaled', 'oldbold'].includes(key))) {
      unresolved(name);
      continue;
    }
    for (const [key, normal, bold, oldBold] of [
      ['cal', 'mathcal', 'mathbfcal', 'mathbcal'], ['scr', 'mathscr', 'mathbfscr', 'mathbscr'],
    ]) {
      if (!options.has(key)) continue;
      const face = mathalphaAlphabets[key].get(options.get(key)) ?? null;
      const scale = Number(options.get(key + 'scaled') ?? 1);
      set(normal, name, scale > 0 ? face : null, scale);
      set(bold, name, face?.bold ? face : null, scale, 'bold');
      if (options.has('oldbold')) set(oldBold, name, face?.bold ? face : null, scale, 'bold');
    }
  }
  // A document class or local .sty can load the same package. The flattened
  // source resolver does not prove its font options or execution order.
  for (const load of resolvedPackages) {
    if (!direct.has(load.name)) unresolved(load.name);
  }
  return commands;
}
