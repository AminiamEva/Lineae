import {environmentOwner} from './environment-definitions.mjs';

// Block 2E step 13. These names are only meaningful when the current document,
// class or style file actually defines them. The table is a registration of the
// definitions this audit read from the corpus, not a global alias list: an
// unverified name never acquires a structure or counter from here.
const canonical = code => String(code ?? '').replace(/%[^\r\n]*|\s+/g, '');

const has = (value, needle) => String(value ?? '').includes(needle);

export const CUSTOM_ENVIRONMENT_AUDIT = Object.freeze([
  {id:'E048', name:'efig', ownerFile:'data/books/github/clp3/latex/textbook/clp_boxes_theorems.sty',
    needle:'\\newenvironment{efig}', outcome:'raw', reason:'lrbox/minipage/center/TikZ chain is not modelled',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\begin{lrbox}') && has(definition.begin, '\\begin{minipage}') &&
      has(definition.end, '\\begin{tikzpicture}')},
  {id:'E124', name:'nfig', ownerFile:'data/books/github/clp3/latex/textbook/clp_boxes_theorems.sty',
    needle:'\\newenvironment{nfig}', outcome:'raw', reason:'lrbox/minipage/center/TikZ chain is not modelled',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\begin{lrbox}') && has(definition.begin, '\\begin{minipage}') &&
      has(definition.end, '\\begin{tikzpicture}')},
  {id:'E150', name:'wfig', ownerFile:'data/books/github/clp3/latex/textbook/clp_boxes_theorems.sty',
    needle:'\\newenvironment{wfig}', outcome:'raw', reason:'lrbox/minipage/center/TikZ chain is not modelled',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\begin{lrbox}') && has(definition.begin, '\\begin{minipage}') &&
      has(definition.end, '\\begin{tikzpicture}')},
  {id:'E525', name:'mfig', ownerFile:'data/books/github/clp3/latex/textbook/clp_boxes_theorems.sty',
    needle:'\\newenvironment{mfig}', outcome:'raw', reason:'lrbox/minipage/center/TikZ chain is not modelled',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\begin{lrbox}') && has(definition.begin, '\\begin{minipage}') &&
      has(definition.end, '\\begin{tikzpicture}')},
  {id:'E484', name:'sfig', ownerFile:'data/books/github/clp1/latex/textbook/clp_boxes_theorems.sty',
    needle:'\\newboxedtheorem[boxcolor=red, titlebackground=red!5', outcome:'raw',
    reason:'boxed-theorem generator with a shared fig counter is not modelled',
    verify: definition => definition.kind === 'boxedtheorem' && definition.shared === 'fig'},
  {id:'E126', name:'myfig', ownerFile:'data/books/github/diffyqs/diffyqssetup.sty',
    needle:'\\newenvironment{myfig}', outcome:'raw', reason:'tcolorbox frame plus figure float is not modelled',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\begin{figure}') && has(definition.begin, '\\mybeginframe')},
  {id:'E261', name:'mywrapfig', ownerFile:'data/books/github/diffyqs/diffyqssetup.sty',
    needle:'\\newenvironment{mywrapfig}', outcome:'raw', reason:'tcolorbox frame plus wrapfigure is not modelled',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\wrapfigure') && has(definition.begin, '\\mybeginframe')},
  {id:'E296', name:'mywrapfigsimp', ownerFile:'data/books/github/diffyqs/diffyqssetup.sty',
    needle:'\\newenvironment{mywrapfigsimp}', outcome:'raw',
    reason:'the simplified wrapfigure expansion is not losslessly modelled',
    verify: definition => definition.kind === 'environment' && has(definition.begin, '\\wrapfigure')},
  {id:'E798', name:'tablehere', ownerFile:'data/books/gitlab/hefferon-toc/src/computing.cls',
    needle:'\\newfloat{tablehere}{H}{lof}', outcome:'structured',
    reason:'a literal newfloat with H and the lof list file',
    verify: definition => definition.kind === 'float' && definition.declaration === 'newfloat' &&
      definition.placement === 'H' && definition.extension === 'lof'},
  {id:'E631', name:'tablefigure', ownerFile:'data/books/gitlab/hefferon-toc/src/computing.cls',
    needle:'\\newenvironment{tablefigure}', outcome:'raw',
    reason:'the definition changes the theorem counter and generates the caption',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\setcounter{tablehere}') && has(definition.begin, '\\caption')},
  {id:'E144', name:'fig', ownerFile:'data/books/gitlab/hefferon-toc/src/computing.cls',
    needle:'\\newenvironment{fig}[2][]', outcome:'raw',
    reason:'the definition changes the theorem counter and generates the caption',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\setcounter{figurehere}') && has(definition.end, '\\caption')},
  {id:'E215', name:'minimizetable', ownerFile:'data/books/gitlab/hefferon-toc/src/contentmacros.sty',
    needle:'\\newenvironment{minimizetable}[1]', outcome:'raw',
    reason:'the tabular and repeated column spec are opened by the definition',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\begin{tabular}') && has(definition.begin, '\\arraystretch')},
  {id:'E271', name:'gallery', ownerFile:'data/paper/latex-examples/latex-examples-documents--gallery/gallery.tex',
    needle:'\\newenvironment{gallery}', outcome:'raw',
    reason:'galleryimage uses adjustbox/includestandalone that is not modelled',
    verify: definition => definition.kind === 'environment' &&
      canonical(definition.begin) === '\\center' && canonical(definition.end) === '\\par\\endcenter'},
  {id:'E345', name:'graphics', ownerFile:'data/books/github/beezer-fcla/latex/sections/TSS.tex',
    needle:'\\begin{graphics}{DTSLS}', outcome:'raw',
    reason:'a TikZ diagram container, not the graphics package environment'},
  {id:'E341', name:'ctab', ownerFile:'data/paper/ctan/ctan-amsthm/package/amscls/amsdtx.dtx',
    needle:'\\newenvironment{ctab}', outcome:'raw',
    reason:'centered trivlist and the active-| catcode patch are not modelled',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\trivlist') && has(definition.begin, '\\arrayargpatch')},
  {id:'E509', name:'ctabular', ownerFile:'data/paper/ctan/ctan-memoir/package/memoir/doc-src/memman.tex',
    needle:'\\begin{ctabular}[c]{lcr}', outcome:'raw',
    reason:'a memoir continuous multi-page table that may cross page boundaries'},
  {id:'E521', name:'inlinetable', ownerFile:'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/80-style-reading.tex',
    needle:'\\newenvironment*{inlinetable}', outcome:'raw',
    reason:'the trivlist/footnotesize list spacing is not modelled'},
  {id:'E601', name:'maxwidth', ownerFile:'data/books/github/openlogic/sty/open-logic.sty',
    needle:'\\newenvironment{maxwidth}', outcome:'opaque',
    reason:'the center/adjustbox outer is recognizable but the body stays opaque',
    verify: definition => definition.kind === 'environment' &&
      canonical(definition.begin) === '\\begin{center}\\begin{adjustbox}{maxwidth=\\textwidth}' &&
      canonical(definition.end) === '\\end{adjustbox}\\end{center}'},
  {id:'E527', name:'myfigure', ownerFile:'data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.initoptions.tex',
    needle:'\\newtcolorbox[blend into=figures]{myfigure}', outcome:'raw',
    reason:'tcolorbox blended into figures is not modelled',
    verify: definition => definition.kind === 'tcolorbox' && has(definition.source, 'blend into=figures')},
  {id:'E315', name:'testbox', ownerFile:'data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.technical.tex',
    needle:'\\newtcolorbox{testbox}[1][]{enhanced,title=Test Box', outcome:'raw',
    reason:'a manual-local enhanced technical box with shadow, borderlines and clipped finish',
    verify: definition => definition.kind === 'tcolorbox' &&
      has(definition.source, 'enhanced') && has(definition.source, 'drop fuzzy shadow') &&
      has(definition.source, 'borderline')},
  {id:'E453', name:'boxTcbKey', ownerFile:'data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.s_main.sty',
    needle:'\\tcbmakedocSubKey{boxTcbKey}{tcb/boxtitle}', outcome:'raw',
    reason:'a manual documentation key marker generated by \\tcbmakedocSubKey, not a colored text box',
    verify: definition => definition.kind === 'documentation-key' &&
      definition.keyPath === 'tcb/boxtitle'},
  {id:'E586', name:'freebox', ownerFile:'data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.skincatalog.tex',
    needle:'\\newtcolorbox{freebox}[1][]{empty', outcome:'raw',
    reason:'a breakable manual skin with separate first/middle/last paths and watermark',
    verify: definition => definition.kind === 'tcolorbox' &&
      has(definition.source, 'breakable') && has(definition.source, 'frame style') &&
      has(definition.source, 'watermark')},
  {id:'E716', name:'flipbox', ownerFile:'data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.skins.tex',
    needle:'\\newtcolorbox{flipbox}[2][]', outcome:'raw',
    reason:'an enhanced skin with a flip title',
    verify: definition => definition.kind === 'tcolorbox' &&
      has(definition.source, 'enhanced') && has(definition.source, 'flip title')},
  {id:'E742', name:'myblock', ownerFile:'data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.skincatalog.tex',
    needle:'\\newtcolorbox{myblock}[2][]', outcome:'raw',
    reason:'a breakable beamer skin with a mandatory title argument',
    verify: definition => definition.kind === 'tcolorbox' &&
      has(definition.source, 'beamer') && has(definition.source, 'breakable')},
  {id:'E746', name:'mygreenbox', ownerFile:'data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.skins.tex',
    needle:'\\newtcolorbox{mygreenbox}[2][]', outcome:'raw',
    reason:'enhanced borderlines and enlarged geometry, not a plain green frame',
    verify: definition => definition.kind === 'tcolorbox' &&
      has(definition.source, 'enhanced') && has(definition.source, 'borderline') &&
      has(definition.source, 'enlarge top by')},
  {id:'E781', name:'rainbow', ownerFile:'data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.skincatalog.tex',
    needle:'\\newtcolorbox{rainbow}{textmarker,interior hidden', outcome:'raw',
    reason:'a local breakable text-marker skin with a gradient frame path',
    verify: definition => definition.kind === 'tcolorbox' &&
      has(definition.source, 'textmarker') && has(definition.source, 'frame style')},
  {id:'E519', name:'fitting', ownerFile:'data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.fitting.tex',
    needle:'\\newtcolorbox{fitting}[2][]{fit,height=#2', outcome:'raw',
    reason:'fixed-size iterative font fitting; the browser cannot reproduce the fit loop',
    verify: definition => definition.kind === 'tcolorbox' &&
      has(definition.begin, 'fit') && has(definition.begin, 'height=#2')},
  {id:'E744', name:'mycbox', ownerFile:'data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.s_snippet.sty',
    needle:'\\newtcblisting[auto counter]{mycbox}[1]', outcome:'raw',
    reason:'a declaration-generated tcblisting with listing-file and verbatim semantics',
    verify: definition => definition.kind === 'tcblisting' &&
      has(definition.begin, 'title=Listing')},
  {id:'E752', name:'myshadowbox', ownerFile:'data/paper/ctan/ctan-mdframed/package/mdframed/mdframed-example-pstricks.tex',
    needle:'\\newmdenv[shadow=true', outcome:'raw',
    reason:'a PSTricks shadow frame; no browser shadow or tcolorbox skin substitutes for the real PSTricks output',
    verify: definition => definition.kind === 'mdenv' &&
      has(definition.source, 'shadow=true') && has(definition.source, 'shadowsize=11pt') &&
      has(definition.source, 'roundcorner=10pt')},
  {id:'E766', name:'picturebox', ownerFile:'data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.skins.tex',
    needle:'\\newtcolorbox{picturebox}[2][]', outcome:'raw',
    reason:'an enhanced skin overlay that trims and draws over the body',
    verify: definition => definition.kind === 'tcolorbox' && has(definition.source, 'overlay=')},
  {id:'E655', name:'writefigure', ownerFile:'data/paper/ctan/ctan-memoir/package/memoir/doc-src/memman.tex',
    needle:'\\newenvironment{writefigure}', outcome:'raw',
    reason:'the environment writes an external stream instead of typesetting a float',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\addtostream') && has(definition.begin, '\\writeverbatim')},
  {id:'E599', name:'marginfigure', ownerFile:'data/paper/ctan/ctan-tufte-latex/package/tufte-latex/sample-handout.tex',
    needle:'\\begin{marginfigure}', outcome:'raw',
    reason:'a margin float that needs the tufte class margin layout'},
  {id:'E691', name:'deluxetable*', ownerFile:'data/paper/ctan/ctan-aastex/package/aastex/aastex701-sample.tex',
    needle:'\\begin{deluxetable*}', outcome:'raw',
    reason:'AASTeX digitalasset/tablewidth/startdata semantics are not modelled'},
  {id:'E795', name:'splitdeluxetable*', ownerFile:'data/paper/ctan/ctan-aastex/package/aastex/aastex701-sample.tex',
    needle:'\\begin{splitdeluxetable*}', outcome:'raw',
    reason:'AASTeX B-column splitting and startdata semantics are not modelled'},
  {id:'E720', name:'graphicbytext', ownerFile:'data/books/gitlab/hefferon-linear-algebra/src/sty/present.sty',
    needle:'\\newenvironment{graphicbytext}[3][0ex]', outcome:'raw',
    reason:'beamer columns and savebox composition are not modelled',
    verify: definition => definition.kind === 'environment' &&
      has(definition.begin, '\\begin{columns}') && has(definition.begin, '\\savebox')},
  {id:'E539', name:'sidewaystextbox', ownerFile:'data/paper/ctan/ctan-floatrow/package/floatrow/fr-sample.tex',
    needle:'\\begin{sidewaystextbox}', outcome:'raw',
    reason:'a floatrow/rotating composite with side captions and float feet'},
  {id:'E485', name:'sidewaystextbox*', ownerFile:'data/paper/ctan/ctan-floatrow/package/floatrow/fr-sample.tex',
    needle:'\\begin{sidewaystextbox*}', outcome:'raw',
    reason:'a wide floatrow/rotating composite, not a sidewaysfigure'},
]);

export const CUSTOM_ENVIRONMENT_BY_NAME = new Map(
  CUSTOM_ENVIRONMENT_AUDIT.map(entry => [entry.name, entry]));

// The runtime answer always starts from the owning definition. An absent or
// mismatching definition is Raw; a name never grants structure by itself.
export function customEnvironmentOutcome(name, definitions) {
  const entry = CUSTOM_ENVIRONMENT_BY_NAME.get(name);
  if (!entry) return {id:null, name, outcome:'raw', reason:'not an audited environment', owner:null};
  const owner = definitions ? environmentOwner(name, definitions) : {name, owner:'unresolved'};
  if (owner.owner !== 'document') {
    return {id:entry.id, name, outcome:'raw', owner,
      reason:'no matching owner-file definition; the name alone is not trusted'};
  }
  if (entry.verify && !entry.verify(owner.definition)) {
    return {id:entry.id, name, outcome:'raw', owner,
      reason:'the local definition differs from the audited definition'};
  }
  return {id:entry.id, name, outcome:entry.outcome, owner, reason:entry.reason};
}

import {exerciseEnvironmentOwner} from './exercise-environments.mjs';
export function exerciseEnvironmentOutcome(name, loaded) {
  const result = exerciseEnvironmentOwner(name, loaded);
  if (!result) return null;
  if (result.owner === 'document') {
    return {outcome: 'document', result,
      ...(result.localProvider && {localProvider: result.localProvider}),
      reason: result.reason ?? 'owned by a document/class/style definition'};
  }
  if (result.owner === 'raw') {
    return {outcome: 'recognized-raw', result,
      provider: result.provider, facts: result.facts,
      reason: result.reason ?? 'recognized provider semantics require a dedicated source boundary'};
  }
  return {outcome: 'unresolved', result,
    reason: result.reason ?? 'definition insufficient; the complete source stays Raw'};
}

