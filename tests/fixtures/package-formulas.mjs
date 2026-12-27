import {commonPackageSpecimens} from './common-package-specimens.mjs';
import {specimens} from './package-extension.mjs';

// A short expression with a visible glyph and a separate sample exercising
// the document's package options, neighbouring commands and punctuation.
const formulas={
  amsmath:['\\genfrac{[}{]}{0pt}{}{a}{b}','a'],mathtools:['\\prescript{a}{b}{X}','X'],
  mathtext:['\\exampleletter','A'],
  braket:['\\bra{a}','⟨'], cancel:['\\cancel{x}','x'], centernot:['\\centernot{\\Longrightarrow}','⟹'],
  relsize:['\\mathlarger{X}','X'],amsbsy:['\\pmb{x}','x'],eucal:['\\EuScript{A}','A'],
  eufrak:['\\EuFrak{g}','g'],euscript:['\\EuScript{A}','A'],dsfont:['\\mathds{R}','R'],
  bbm:['\\mathbbm{1}','𝟙'],bm:['\\hm{x}','x'],gensymb:['25\\celsius','∘'],
  'unicode-math':['\\symbfup{A}','A'],upgreek:['\\upalpha','α'],mathdots:['\\iddots','⋰'],
  mathrsfs:['\\mathscr{A}','A'],calrsfs:['\\mathcal{A}','A'],dutchcal:['\\mathcal{A}','A'],
  mathalpha:['\\mathcal{F}','F'],mathalfa:['\\mathcal{F}','F'],stmaryrd:['\\llbracket x\\rrbracket','⟦'],
  wasysym:['\\male','♂'],cmll:['\\parr','⅋'],skull:['\\skull','☠'],
  'old-arrows':['A\\varto B','→'],nicefrac:['\\nicefrac{1}{2}','/'],faktor:['\\faktor{A}{B}','/'],
  yhmath:['\\widering{AB}','A'],extarrows:['\\xLongleftarrow{f}','f'],accents:['\\undertilde{X}','X'],
  amsxtra:['\\myaccent','x'],colonequals:['A\\colonequals B','≔'],mleftright:['\\mleft(a\\mright)','a'],
  esint:['\\oiint','∯'],latexsym:['\\Box','□'],mathabx:['\\boxplus','⊞'],MnSymbol:['\\medsquare','□'],
  tensor:['\\tensor{T}{^a_b}','T'],steinmetz:['\\phase{30}','3'],scalerel:['\\scaleobj{2}{X}','X'],
};

export const formulaExamples=Object.entries(formulas).flatMap(([name,[formula,glyph]])=>{
  const sample=commonPackageSpecimens[name]??specimens.find(s=>s.name===name);
  const simple='$'+formula+'$';
  const combo=sample.body.includes(simple)?sample.body.replace(simple,'$'+formula+'+1$'):sample.body;
  return [simple,combo].map((body,index)=>({...sample,name,options:sample.opt??sample.options,
    body,formula:true,combined:!!index,glyph}));
});
