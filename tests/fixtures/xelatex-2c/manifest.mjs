// Block 2C step 1 manifest. Every P and E identifier from the work breakdown is
// registered here so the acceptance test is data driven. The `owner` result is
// the 1F four-way environment ownership: kernel, loaded package, a definition
// read from the current document/class/style, or unresolved. Nothing in step 1
// claims visual support for an environment; `conclusion` records that the
// environment is deliberately kept Raw until its own step implements it.

export const P_ENTRIES = [
  {id: 'P013', name: 'enumitem', options: []},
  {id: 'P023', name: 'enumerate', options: []},
  {id: 'P040', name: 'multicol', options: []},
  {id: 'P045', name: 'parskip', options: []},
  {id: 'P074', name: 'ulem', options: ['normalem']},
  {id: 'P096', name: 'enumitem', options: ['shortlabels']},
  {id: 'P097', name: 'ragged2e', options: []},
  {id: 'P107', name: 'setspace', options: []},
  {id: 'P145', name: 'enumitem', options: ['inline']},
  {id: 'P161', name: 'indentfirst', options: []},
  {id: 'P177', name: 'footmisc', options: ['perpage', 'symbol*', 'para', 'multiple']},
  {id: 'P202', name: 'parskip', options: ['parfill']},
  {id: 'P204', name: 'tasks', options: []},
  {id: 'P254', name: 'soul', options: []},
  {id: 'P293', name: 'footmisc', options: ['bottom']},
  {id: 'P294', name: 'footnote', options: []},
  {id: 'P322', name: 'paralist', options: []},
  {id: 'P329', name: 'setspace', options: ['onehalfspacing']},
  {id: 'P421', name: 'footmisc', options: []},
  {id: 'P422', name: 'footmisc', options: ['perpage']},
  {id: 'P517', name: 'hyphenat', options: []},
  {id: 'P526', name: 'lineno', options: []},
  {id: 'P527', name: 'lineno', options: ['pagewise']},
  {id: 'P528', name: 'marginnote', options: []},
  {id: 'P536', name: 'mdwlist', options: []},
  {id: 'P554', name: 'parskip', options: ['indent', 'skip=3pt plus 1pt minus 1pt']},
  {id: 'P573', name: 'setspace', options: ['nodisplayskipstretch']},
  {id: 'P580', name: 'tablefootnote', options: []},
  {id: 'P767', name: 'dblfnote', options: []},
  {id: 'P777', name: 'embrac', options: ['biblatex']},
  {id: 'P779', name: 'enumitem', options: ['checklist']},
  {id: 'P801', name: 'footmisc', options: ['hang', 'flushmargin']},
  {id: 'P802', name: 'footmisc', options: ['multiple']},
  {id: 'P910', name: 'leading', options: []},
  {id: 'P911', name: 'lettrine', options: []},
  {id: 'P944', name: 'mparhack', options: []},
  {id: 'P960', name: 'paralist', options: ['alwaysadjust']},
  {id: 'P961', name: 'paralist', options: ['pointlessenum', 'flushleft']},
  {id: 'P990', name: 'ragged2e', options: ['document']},
  {id: 'P1030', name: 'tablists', options: []},
  {id: 'P1031', name: 'tabto', options: []},
  {id: 'P1061', name: 'ulem', options: []},
];

const memstyFile = {
  name: 'memsty.sty',
  origin: 'memsty.sty',
  content: [
    '\\newenvironment{plainlist}{\\list{}{\\labelwidth\\z@ \\itemindent-\\leftmargin}}',
    '  {\\endlist}',
    '\\newenvironment{lineitems}{\\litemize\\renewcommand{\\item}{\\unskip, }}',
    '  {\\endlitemize\\unskip }',
    '\\newenvironment{itdesc}{\\list{}{\\labelsep=.5em \\itemindent\\z@}}',
    '  {\\endlist}',
  ].join('\n'),
};
const scrartclFile = {
  name: 'scrartcl.cls',
  origin: 'scrartcl.cls',
  content: [
    '\\newenvironment{labeling}[2][]{\\def\\sc@septext{#1}\\list{}{}}',
    '  {\\endlist}',
    '\\newenvironment{addmargin}{\\@tempswafalse\\@addmargin}',
    '  {\\advance\\@listdepth\\@ne\\endlist}',
    '\\newenvironment{addmargin*}{\\@tempswafalse\\@addmargin}',
    '  {\\if@twoside\\fi}',
  ].join('\n'),
};
const memoirFile = {
  name: 'memoir.cls',
  origin: 'memoir.cls',
  content: '\\newenvironment{flexlabelled}[6]{\\list{}{\\nametest{#2}{*}{\\labelwidth #2}}}' +
    '{\\endlist}',
};

const documentDefinition = (id, name, begin, end = '\\endlist') => ({
  id, name, owner: 'document', declaration: `\\newenvironment{${name}}{${begin}}{${end}}`,
  conclusion: 'raw',
});
const packageEnvironment = (id, name, packageName, options = []) => ({
  id, name, owner: 'package', packageName, options, conclusion: 'raw',
});
const unresolvedEnvironment = (id, name) => ({
  id, name, owner: 'unresolved', conclusion: 'raw',
});

export const E_ENTRIES = [
  documentDefinition('E089', 'desc', '\\begin{description}\\let\\item\\olditem'),
  documentDefinition('E105', 'items', '\\begin{jhitems}'),
  documentDefinition('E121', 'liste', '\\begin{enumerate}'),
  packageEnvironment('E155', 'multicols', 'multicol'),
  documentDefinition('E211', 'desclist', '\\begin{description}'),
  documentDefinition('E212', 'alphenumerate', '\\begin{enumerate}[label=\\textup{(\\alph*)}]'),
  documentDefinition('E213', 'enumialphparenastyle',
    '\\renewcommand{\\labelenumi}{\\textrm{(\\alph{enumi})}}'),
  documentDefinition('E233', 'tagenumerate', '\\begin{enumerate}'),
  documentDefinition('E262', 'parenum', '\\begin{enumerate*}[label=(\\arabic*)]',
    '\\end{enumerate*}'),
  unresolvedEnvironment('E267', 'bspenum'),
  packageEnvironment('E268', 'compactitem', 'paralist'),
  {id: 'E284', name: 'labeling', owner: 'document', file: scrartclFile,
    preamble: '\\documentclass{scrartcl}\n', conclusion: 'raw'},
  packageEnvironment('E290', 'adjustwidth', 'changepage'),
  unresolvedEnvironment('E336', 'todolist'),
  {id: 'E337', name: 'addmargin', owner: 'document', file: scrartclFile,
    preamble: '\\documentclass{scrartcl}\n', conclusion: 'raw'},
  unresolvedEnvironment('E356', 'defenum'),
  packageEnvironment('E363', 'textenum', 'probsoln'),
  packageEnvironment('E368', 'dinglist', 'pifont'),
  packageEnvironment('E372', 'Piautolist', 'pifont'),
  {id: 'E385', name: 'plainlist', owner: 'document', file: memstyFile,
    preamble: '\\documentclass{memoir}\n\\usepackage{memsty}\n', conclusion: 'raw'},
  {id: 'E391', name: 'addmargin*', owner: 'document', file: scrartclFile,
    preamble: '\\documentclass{scrartcl}\n', conclusion: 'raw'},
  packageEnvironment('E405', 'Pilist', 'pifont'),
  packageEnvironment('E448', 'adjustwidth*', 'changepage'),
  packageEnvironment('E462', 'dingautolist', 'pifont'),
  unresolvedEnvironment('E473', 'myenumerate'),
  documentDefinition('E474', 'myindentpar', '\\begin{list}{}{\\leftmargin#1}'),
  packageEnvironment('E508', 'compactenum', 'paralist'),
  packageEnvironment('E515', 'enumerate*', 'enumitem', ['inline']),
  {id: 'E523', name: 'lineitems', owner: 'document', file: memstyFile,
    preamble: '\\documentclass{memoir}\n\\usepackage{memsty}\n', conclusion: 'raw'},
  documentDefinition('E532', 'pseudofootnotes', '\\begin{list}{}{\\leftmargin\\z@}'),
  documentDefinition('E533', 'pseudofootnotes*', '\\begin{list}{}{\\leftmargin\\z@}'),
  packageEnvironment('E548', 'wide', 'sidecap'),
  packageEnvironment('E558', 'asparaenum', 'paralist'),
  {id: 'E585', name: 'flexlabelled', owner: 'document', file: memoirFile,
    preamble: '\\documentclass{memoir}\n', conclusion: 'raw'},
  packageEnvironment('E591', 'inparaenum', 'paralist'),
  unresolvedEnvironment('E668', 'bemenum'),
  unresolvedEnvironment('E688', 'defenumprops'),
  {id: 'E726', name: 'itdesc', owner: 'document', file: memstyFile,
    preamble: '\\documentclass{memoir}\n\\usepackage{memsty}\n', conclusion: 'raw'},
  unresolvedEnvironment('E730', 'leftfullpage'),
  unresolvedEnvironment('E740', 'midpage'),
  packageEnvironment('E741', 'multicols*', 'multicol'),
  documentDefinition('E747', 'myitemize', '\\begin{itemize}'),
];
