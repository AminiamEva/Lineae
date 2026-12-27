import test from 'node:test';
import assert from 'node:assert/strict';
import {createAcronymContext,acronymAt,acronymPlainText as plain,isAcroPrintSource} from '../apps/web/latex/acronyms.mjs';
import {createGlossaryContext,glossaryAt,isGlossaryPrintSource} from '../apps/web/latex/glossaries.mjs';

const begin='\\begin{document}',end='\\end{document}';
const aPkg='\\usepackage{acro}\n',gPkg='\\usepackage{glossaries}\n\\makeglossaries\n';
const decl='\\DeclareAcronym{x}{short=X,long=example}';
const ac=(body='\\ac{x}',before='',entry=decl)=>createAcronymContext(aPkg+before+entry+begin+body+end);
const entry='\\newglossaryentry{x}{name=tool,description=desc}';
const gl=(before='',data=entry)=>createGlossaryContext(gPkg+before+data+begin+end);
const list=(s,glossary=gl())=>isGlossaryPrintSource(s,{glossary});

test('A mention inside the preamble cannot promote a single use to multiple',()=>assert.equal(ac('\\ac{x}','\\title{\\ac{x}}').usage.get('x'),1));
test('An example after the document end cannot enter the acronym list',()=>{
  const acronym=createAcronymContext(aPkg+decl+begin+end+'\\ac{x}');
  assert.deepEqual(JSON.parse(isAcroPrintSource('\\printacronyms',{acronym}).attrs.rows),[]);
});
test('A declaration of a TeX conditional does not swallow later acronyms',()=>assert.ok(ac('', '\\newif\\ifdraft').entries.has('x')));
test('A duplicate acronym must not silently replace the first definition',()=>assert.equal(ac('',decl).valid,false));
test('Fragment context reads supplied declarations when an opening is commented',()=>assert.ok(createAcronymContext('%'+begin+'\n\\ac{x}',{preamble:aPkg+decl}).entries.has('x')));
test('Star separated from an acronym command does not consume first use',()=>assert.equal(acronymAt('\\ac * {x}',ac())?.attrs.starred,true));
test('An optional citation can be separated from the acronym key by trivia',()=>{
  const ctx=createAcronymContext('\\usepackage{acronym}'+begin+'\\begin{acronym}\\acro{x}[X]{example}\\end{acronym}'+end);
  assert.equal(acronymAt('\\ac[2] % note\n{x}',ctx)?.attrs.key,'x');
});
test('A literal percent cannot truncate an acronym property list',()=>assert.equal(ac('','',decl.replace('short=X','short=50\\%')).entries.get('x')?.short,'50\\%'));
test('A comment splice inside a term does not insert a newline',()=>assert.equal(ac('','',decl.replace('example','exam%note\r\n  ple')).entries.get('x')?.long,'example'));
test('A formatted plural suffix is shown as text',()=>assert.equal(acronymAt('\\aclp{x}',ac('','',decl.replace('example','example,long-plural={\\textbf{s}}')))?.attrs.display,'examples'));
test('Comments in an acronym environment are invisible in the list',()=>assert.equal(plain('ab%note\n  cd'),'abcd'));
test('Ordinary line breaks in a term project to spaces',()=>assert.equal(plain('ab\r\n  cd'),'ab cd'));
test('An unknown macro stays distinguishable from its argument',()=>assert.equal(plain('\\unknown{value}'),'\\unknown{value}'));
test('A glossary fragment can use terms from its supplied preamble',()=>assert.ok(createGlossaryContext('\\gls{x}',{preamble:gPkg+entry}).entries.has('x')));
test('Inactive entries after endinput are not imported',()=>assert.equal(gl('\\endinput\n').entries.size,0));
test('A local macro in a description keeps its unresolved content in Source',()=>assert.equal(gl('\\newcommand{\\thing}{A}',entry.replace('=desc','=\\thing')).valid,false));
test('Boolean declarations do not start a glossary conditional',()=>assert.ok(gl('\\newif\\ifdraft').valid));
test('The first plural is derived from the first form',()=>assert.equal(glossaryAt('\\glspl{x}',gl('',entry.replace('tool','tool,first=extra')))?.attrs.display,'extras'));
test('Blank space following a glossary command does not hide its list',()=>assert.ok(list('\\printglossary   \r\n')));
test('The all-glossaries command retains a spaced trailing comment',()=>assert.equal(list('\\printglossaries  %note')?.attrs.source,'\\printglossaries  %note'));
test('Escaped percent in a custom list title is not a comment',()=>assert.equal(list('\\printglossary[title={50\\% complete}]')?.attrs.title,'50\\% complete'));
test('An unsupported addall filter cannot index every entry',()=>{
  const c=gl();glossaryAt('\\glsaddall[types={other}]',c);assert.equal(c.indexedOrder.size,0);
});
test('A filtered reset cannot change all first-use states',()=>{
  const c=gl();glossaryAt('\\gls{x}',c);glossaryAt('\\glsresetall[other]',c);assert.ok(c.seen.has('x'));
});
test('A glossary insertion argument is not ordinary bracketed prose',()=>assert.equal(glossaryAt('\\gls{x}[!]',gl())?.attrs.display,'tool!'));
test('Unicode capitalization uses the whole initial code point',()=>assert.equal(glossaryAt('\\Gls{x}',gl('',entry.replace('tool','𐐨abc')))?.attrs.display,'𐐀abc'));
