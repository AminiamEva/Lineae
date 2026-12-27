import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../../apps/web/latex/document.mjs';
import {documentBibliographies,editBibitem} from '../../apps/web/latex/inline-bibliography.mjs';

const scan=source=>documentBibliographies(source,parseDocument(source,{fragment:true}));
const text=String.raw`\documentclass{ctexart}
\begin{filecontents*}[overwrite]{refs.bib}
@book{a, title={Original}}
\end{filecontents*}
\begin{document}
% \begin{thebibliography}{9}\bibitem{fake} Invisible\end{thebibliography}
\begin{verbatim}
\begin{thebibliography}{1}\bibitem{fake} Literal\end{thebibliography}
\end{verbatim}
\begin{thebibliography}{99}
\bibitem{a} First \emph{book}
% keep this
\bibitem[B]{b} Second
\end{thebibliography}
\end{document}`;

for(const eol of ['\n','\r\n']){
  test('inline bibliography edits preserve the enclosing TeX and comments '+JSON.stringify(eol),()=>{
    const source=text.replaceAll('\n',eol);
    const scopes=scan(source);
    assert.equal(scopes.length,2);
    const [file,list]=scopes;
    assert.equal(file.path,'refs.bib');
    assert.equal(source.slice(file.from,file.to),'@book{a, title={Original}}'+eol);
    assert.deepEqual(list.entries.map(item=>[item.key,item.label]),[['a',null],['b','B']]);
    const next=editBibitem(source,list,0,{key:'c',label:'C',title:'New\nline'});
    assert.equal(next,source.replace('\\bibitem{a} First \\emph{book}','\\bibitem[C]{c} New'+eol+'line'));
    const added=editBibitem(source,list,2,{key:'extra',label:'',title:'Third'});
    assert.equal(editBibitem(added,scan(added)[1],2,null),source.replace('Second'+eol,'Second'+eol+eol));
    assert.equal(editBibitem(source,list,1,{key:'a',label:'B',title:'Duplicate'}),null);
    assert.equal(editBibitem(source,list,1,{key:'b',label:'B',title:'\\bibitem{x} Foreign'}),null);
  });
}
