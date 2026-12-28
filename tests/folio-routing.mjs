// Run with node tests/folio-routing.mjs and a trusted rtex installation.
// These clocks have different start/end points. Do not subtract them as a
// measurement of IPC, draw time, input latency or speedup.
import {startRtex} from '../scripts/folio-rtex-host.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
import {warmRows} from '../apps/web/src/typesetting/rtex/warm-rows.mjs';
import {completePageDeltas} from '../apps/web/src/typesetting/rtex/page-deltas.mjs';
const common=String.raw`\documentclass[11pt]{article}
\usepackage{amsmath,graphicx}
\begin{document}
Editing changes a sentence without affecting its neighbours. The river is still.

Heading towards the next example, consider $x+1$ at the origin.

\begin{enumerate}
\item The first item.
\item Another item.
\end{enumerate}

\begin{tabular}{ll}
One & Two \\
Three & Four
\end{tabular}

End of example.

`
const para='The following paragraph has a stable position. Testing a short edit in an early sentence is important for typing in longer manuscripts. We can separate local work from the final convergence of a multi-page document.';
const main=common+Array.from({length:176},(_,i)=>(i+1)+'. '+para).join('\n\n')+'\n\\end{document}\n';
const han=String.raw`\documentclass{article}
\usepackage{ctex}
\begin{document}
在这个例子中，我们研究汉字、标点和行内公式 $x+1$ 的关系。

另外一段中文测试。

\end{document}
`
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve} from 'node:path';
import {parse} from '../apps/web/folio/parse.mjs';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {editableRow} from '../apps/web/folio/eligible-row.mjs';
const directory=resolve('test-results/folio-routing');
await mkdir(directory,{recursive:true});

// Measure the narrow in-engine cost of a clean-room paragraph loop. A
// local box has no live counters, float queue, transport or source map.
async function measure(name,document){
  const paragraph=document.split('\\begin{document}\n')[1].split('\n\n')[0];
  const input=document.slice(0,document.indexOf(paragraph))+String.raw`
\newcount\iteration
\loop
  \advance\iteration by 1
  \ifnum\iteration=6 \directlua{started=os.clock(); total=0}\fi
  \setbox0=\vbox{\hsize=\textwidth ${paragraph}\par}
  \ifnum\iteration>5
    \directlua{
      for line in node.traverse_id(node.id('hlist'),tex.box[0].head) do
        for glyph in node.traverse_id(node.id('glyph'),line.head) do
          total=total+1
        end
      end
    }
  \fi
\ifnum\iteration<205\repeat
\directlua{texio.write_nl('FOLIO '..total..' '..((os.clock()-started)*5))}
\end{document}`;
  await writeFile(resolve(directory,name+'.tex'),input);
  const {stdout}=await promisify(execFile)('lualatex',['-no-shell-escape','-interaction=nonstopmode',
    '-halt-on-error',name+'.tex'],{cwd:directory,windowsHide:true,timeout:60000});
  const [,count,ms]=stdout.match(/FOLIO (\d+) ([0-9.]+)/);
  if(!(count>0))throw Error('No glyphs in the local box');
  return {name,glyphsPerBox:count/200,meanCpuMs:+ms};
}
const samples=[await measure('many',main),await measure('han',han)];
const intervals=[];
async function run(name,source,cases){
  const init=performance.now(),host=await startRtex({source}),deltas=completePageDeltas();
  let pages,layout;
  try{
    for(const [kind,from,to] of [['open','',''],...cases]){
      source=source.replace(from,()=>to);
      const start=kind==='open'?init:performance.now();
      let ms=null,paragraph;
      const events=[];
      let complete;
      const settled=new Promise(resolve=>{complete=resolve;});
      const expected=(layout?.versions.source_revision??0)+1;
      const receive=e=>{
        events.push(e);
        if(e.event==='LayoutUpdate'&&e.versions.source_revision===expected&&
            e.convergence?.state!=='Converging')complete(e);
        if(e.event==='ParagraphUpdate'){
          ms=+(performance.now()-start).toFixed(2);
          paragraph=e;
        }
      };
      const result=kind==='open'?await host.update(source):await host.edit(source,{onEvent:receive});
      for(const e of result.events)receive(e);
      // A warm paragraph can arrive either side of the command reply.
      if(kind!=='open'){
        if(result.revision!==expected)throw Error('Unexpected edit acknowledgement');
        let timer;
        const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Layout timeout')),60000);});
        const final=await Promise.race([settled,timeout]).finally(()=>clearTimeout(timer));
        if(final.convergence?.state!=='Converged')throw Error('Failed to settle '+kind);
      }
      const total=+(performance.now()-start).toFixed(2);
      let mapped=0,plain=false;
      if(paragraph){
        plain=!!warmRows(paragraph,layout,pages);
        const replacements=warmRows(paragraph,layout,pages,editableRow);
        if(replacements)mapped=nativeRows({source,doc:parse(source),spans:result.spans,
          layout,pages,replacements,warm:paragraph,sourceRevision:result.revision}).length;
      }
      const frames=events.filter(e=>e.event==='LayoutUpdate'&&e.versions.source_revision===result.revision);
      for(const f of frames){layout=f;pages=deltas.apply(f,result.revision);}
      intervals.push({name,kind,revision:result.revision,route:result.edit?.routed,ms,plain,mapped,
        stalePagination:paragraph?.pagination_stale,total,pages:pages.size,
        changed:frames.flatMap(l=>l.pages_changed.map(p=>p.page)).length});
    }
  }finally{await host.close();}
}
await run('many',main,[
['prose','still','still wet'],['prose','still wet','still wet and'],['prose','still wet and','still wet and cold'],['prose','still wet and cold','still'],['math','x+1','x+2'],['list','first','second'],['table','One','Six'],['wrap','still',para.repeat(2)],['preamble','11pt','12pt']]);
await run('han',han,[['cjk','汉字','中文汉字'],['cjk','另外','然后另外'],['cjk','测试','分词测试']]);
console.table(samples);console.table(intervals);
await writeFile(resolve(directory,'results.json'),JSON.stringify({samples,intervals},null,2));
