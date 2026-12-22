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

// Slots and control sequences from mathbbol.sty. The bbgreekl option declares
// the lowercase letters only; \bbespilon keeps the upstream spelling. The six
// brackets and \Eins are always declared.
const blackboardGreek = [
  ['bbalpha', 'α'], ['bbbeta', 'β'], ['bbgamma', 'γ'], ['bbdelta', 'δ'],
  ['bbespilon', 'ε'], ['bbzeta', 'ζ'], ['bbeta', 'η'], ['bbtheta', 'θ'],
  ['bbiota', 'ι'], ['bbkappa', 'κ'], ['bblambda', 'λ'], ['bbmu', 'μ'],
  ['bbnu', 'ν'], ['bbxi', 'ξ'], ['bbpi', 'π'], ['bbrho', 'ρ'],
  ['bbsigma', 'σ'], ['bbtau', 'τ'], ['bbupsilon', 'υ'], ['bbphi', 'φ'],
  ['bbchi', 'χ'], ['bbpsi', 'ψ'], ['bbomega', 'ω'],
];
const blackboardGreekCommands = blackboardGreek.map(([command]) => command);
const blackboardSymbols = ['Lbrack', 'Rbrack', 'Langle', 'Rangle', 'Lparen', 'Rparen', 'Eins'];
const MATHBB_OWNER_PACKAGES = new Set(['amsfonts', 'amssymb', 'bbold', 'mathbbol']);

const alphabetPackages = new Map([
  ['mathrsfs', ['mathscr']],
  ['calrsfs', ['mathcal', 'mathrsfs']],
  ['dutchcal', ['mathcal', 'mathbcal']],
  ['mathalfa', ['mathcal', 'mathbfcal', 'mathbcal', 'mathscr', 'mathbfscr', 'mathbscr']],
  ['mathalpha', ['mathcal', 'mathbfcal', 'mathbcal', 'mathscr', 'mathbfscr', 'mathbscr']],
  ['bm', ['bm', 'boldsymbol', 'hm', 'heavysymbol']],
  ['bbm', ['mathbbm', 'mathbbmss', 'mathbbmtt']],
  ['dsfont', ['mathds']],
  ['bbold', ['mathbb']],
  ['mathbbol', ['mathbb', ...blackboardSymbols, ...blackboardGreekCommands]],
]);
const rsfs = {family: 'rsfs', regular: 'rsfs', bold: null};
const dutchcal = {family: 'dutchcal', regular: 'dutchcal-r', bold: 'dutchcal-b'};
const dsrom = {family: 'dsrom', regular: 'dsrom', bold: null};
const dsss = {family: 'dsss', regular: 'dsss', bold: null};
const bbold = {family: 'bbold', regular: 'bbold', bold: null};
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
      for (const command of alphabetPackages.get(name)) set(command, name, face);
    }
    if (name === 'dsfont') {
      // dsfont's only option selects the sans-serif face. An unresolved option
      // list or an unknown option cannot be proven to leave the default face.
      const options = configuration.providers.find(provider => provider.name === name)?.effectiveOptions;
      if (!options || options.some(option => option.key !== 'sans')) unresolved(name);
      else set('mathds', name, options.some(option => option.key === 'sans') ? dsss : dsrom);
    }
    if (name === 'mathbbol') {
      // \mathbb is resolved from the full package order below. The brackets are
      // declared unconditionally; the lowercase Greek letters need bbgreekl.
      for (const command of blackboardSymbols) set(command, name);
      const options = configuration.providers.find(provider => provider.name === name)?.effectiveOptions;
      if (options?.some(option => option.key === 'bbgreekl')) {
        for (const command of blackboardGreekCommands) set(command, name);
      }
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
  const mathbbOwner = configuration.mathbb?.owner;
  if (mathbbOwner === 'bbold' || mathbbOwner === 'mathbbol') {
    const provider = configuration.providers.find(entry => entry.name === mathbbOwner);
    const uncertain = configuration.mathbb?.uncertain || !provider ||
      provider.capability === 'diagnostic';
    set('mathbb', mathbbOwner, uncertain ? null : bbold);
  } else if (configuration.mathbb?.uncertain) {
    // A scoped or conditional bbold/mathbbol/amsfonts declaration can define
    // the alphabet globally. Do not claim the stock \mathbb meaning.
    set('mathbb', 'mathbb');
  }
  // A document class or local .sty can load the same package. The flattened
  // source resolver does not prove its font options or execution order.
  const directMathbb = new Set(configuration.mathbb?.direct ?? []);
  for (const load of resolvedPackages) {
    if (MATHBB_OWNER_PACKAGES.has(load.name) && !directMathbb.has(load.name))
      set('mathbb', load.name);
    if (!direct.has(load.name)) unresolved(load.name);
  }
  return commands;
}
