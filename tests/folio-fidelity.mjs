// Trusted local comparison. Requires Playwright Chromium, LuaLaTeX, rtex,
// and Python with pdfminer.six (set PYTHON and LINEAE_RTEX_PATH if necessary).
import assert from 'node:assert/strict';
import {completePageDeltas} from '../apps/web/src/typesetting/rtex/page-deltas.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {build} from 'esbuild';
import {startRtex} from '../scripts/folio-rtex-host.mjs';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {parse} from '../apps/web/folio/parse.mjs';
import {SP_PER_BP} from '../apps/web/src/typesetting/rtex/page-pixels.mjs';
import {registeredRasterHits} from '../apps/web/src/typesetting/rtex/raster-assets.mjs';

const run=promisify(execFile);
const out=fileURLToPath(new URL('../test-results/folio-fidelity/',import.meta.url));
async function wave(){
  const {outputFiles:[js]}=await build({
    entryPoints:[fileURLToPath(new URL('../apps/web/folio/sample.mjs',import.meta.url))],
    bundle:true,write:false,format:'esm'
  });
  const browser=await chromium.launch();
  try{
    // Execute the shipped sample itself, including its canvas-generated PNG.
    const page=await browser.newPage();
    const {source,image}=await page.evaluate(async data=>{
      const {sample}=await import('data:text/javascript;base64,'+data);
      const {source,assets}=await sample();
      const blob=assets.get('modes.png');
      return {source,image:Array.from(new Uint8Array(await blob.arrayBuffer()))};
    },Buffer.from(js.contents).toString('base64'));
    return {source,files:{'modes.png':Buffer.from(image)}};
  }finally{await browser.close();}
}

async function cohomology(){
  const text=await readFile(new URL('fixtures/math-cohomology-integrals.tex',import.meta.url),'utf8');
  const formulas=text.match(/\\\[[\s\S]*?\\\]/g);
  const source=String.raw`\documentclass[fontset=fandol]{ctexart}
\usepackage{amsmath,amssymb}
\begin{document}
\section*{上同调与积分}

取层 $\mathcal{F}$ 的一个分解。令 $d^q$ 为第 $q$ 个微分，则上同调群由闭链模去边界得到。在紧致复流形上，比较 Hodge 分解与长正合列可以看出各阶之间的联系。

${formulas.slice(0,3).join('\n\n')}

\subsection*{复分析中的例子}

先计算正实轴上的积分，再比较单位圆盘上的二重积分与 Cauchy 积分公式。设 $f$ 在曲线 $\gamma$ 内部及边界全纯，点 $a$ 位于内部，且曲线取正向。

${formulas.slice(3).join('\n\n')}

\end{document}
`;
  return {source,files:{}};
}

const inspect=String.raw`
import json,sys
from pdfminer.pdfinterp import PDFResourceManager, PDFPageInterpreter
from pdfminer.converter import PDFPageAggregator
from pdfminer.pdfpage import PDFPage
from pdfminer.pdffont import PDFUnicodeNotDefined
from pdfminer.layout import LTContainer, LTImage, LTRect, LTLine

class Capture(PDFPageAggregator):
    # PDF CIDs can be compared to TeX font slots even for glyphs with no
    # Unicode equivalent, e.g. pieces of large delimiters in CMEX.
    def render_char(self,matrix,font,fontsize,scaling,rise,cid,*args):
        adv=super().render_char(matrix,font,fontsize,scaling,rise,cid,*args)
        try:
            text=font.to_unichr(cid)
        except PDFUnicodeNotDefined:
            text=None
        self.glyphs.append([cid,matrix[4],self.height-matrix[5],font.fontname.split("+")[-1],text])
        return adv

def shapes(container):
    for item in container:
        if isinstance(item, LTContainer):
            yield from shapes(item)
        elif isinstance(item,(LTImage,LTRect,LTLine)):
            yield item

result=[]
resources=PDFResourceManager()
capture=Capture(resources)
interpreter=PDFPageInterpreter(resources,capture)
with open(sys.argv[1],"rb") as f:
    for page in PDFPage.get_pages(f):
        capture.glyphs=[]
        capture.height=page.mediabox[3]
        interpreter.process_page(page)
        sheet=capture.get_result()
        rules,images=[],[]
        for item in shapes(sheet):
            box=[item.x0,sheet.height-item.y1,item.width,item.height]
            if isinstance(item,LTImage):
                images.append(box)
            else:
                if isinstance(item,LTLine) and item.height==0:
                    box[1]-=item.linewidth/2
                    box[3]=item.linewidth
                rules.append(box)
        result.append({"box":[sheet.width,sheet.height],"chars":capture.glyphs,
                       "images":images,"rules":rules})
print(json.dumps(result))
`;
async function extract(path){
  const {stdout}=await run(process.env.PYTHON||'python',['-c',inspect,path],{windowsHide:true});
  return JSON.parse(stdout);
}
async function compile(name,{source,files}){
  const cwd=join(out,name);
  await mkdir(cwd,{recursive:true});
  for(const [path,bytes] of Object.entries(files))await writeFile(join(cwd,path),bytes);
  await writeFile(join(cwd,'main.tex'),source);
  const host=await startRtex({source,files});
  let frame;
  try{
    frame=await host.update(source);
    await writeFile(join(cwd,'frame.json'),JSON.stringify(frame));
    await writeFile(join(cwd,'export.pdf'),await host.exportPdf(frame.revision));
  }finally{await host.close();}
  for(let pass=0;pass<2;pass++)
    await run('lualatex',['-interaction=nonstopmode','-halt-on-error','-no-shell-escape','main.tex'],
      {cwd,windowsHide:true,timeout:60000});
  const exported=await extract(join(cwd,'export.pdf'));
  const direct=await extract(join(cwd,'main.pdf'));
  await writeFile(join(cwd,'metrics.json'),JSON.stringify({exported,direct}));
  return {frame,exported,direct};
}
const bp=sp=>sp/SP_PER_BP;
function largest(numbers){return +Math.max(0,...numbers).toFixed(6);}
function boxes(a,b){
  assert.equal(a.length,b.length);
  return largest(a.flatMap((box,i)=>box.map((v,j)=>Math.abs(v-b[i][j]))));
}
function score(name,{frame,exported,direct}){
  assert.deepEqual(exported,direct,'export_pdf differs from uninstrumented LuaLaTeX');
  const deltas=completePageDeltas();
  let pages;
  for(const event of frame.events)if(event.event==='LayoutUpdate')pages=deltas.apply(event,-1);
  assert.equal(pages.size,direct.length);
  const doc=parse(frame.source),rows=nativeRows({...frame,doc});
  for(const block of doc.blocks)assert.ok(rows.some(row=>row.block===block),'Missing mapping for '+block.type);
  const tableCells=doc.blocks.filter(b=>b.type==='table').flatMap(b=>b.rows.flat());
  for(const cell of tableCells)assert.ok(rows.some(row=>row.part===cell),'Missing cell mapping');
  for(const [page,{dl}] of pages){
    const pdf=direct[page-1],body=dl.lines.flatMap(l=>l.items),all=[...body,...dl.other];
    const glyphs=body.filter(g=>g[0]==='g');
    // These fixtures contain just a running page number outside the body.
    // ctexart prints it first, article prints it last. Never sort by x or
    // pair by nearest position, which could conceal a displaced formula.
    const other=dl.other.filter(g=>g[0]==='g');
    assert.equal(other.length,1);
    if(other[0][5]<glyphs[0][5])glyphs.unshift(...other);
    else glyphs.push(...other);
    assert.equal(glyphs.length,pdf.chars.length);
    const pairs=glyphs.map((g,i)=>{
      const font=dl.fonts[g[1]], [cid,x,y,ps]=pdf.chars[i];
      assert.equal((font.psname||font.name).toUpperCase(),ps.toUpperCase());
      assert.equal(g[3]??g[2],cid,'Different glyph at '+i);
      return {dx:Math.abs(bp(g[4])-x),dy:Math.abs(bp(g[5])-y)};
    });
    const rules=all.filter(g=>g[0]==='r').map(r=>r.slice(1,5).map(bp));
    const images=registeredRasterHits(dl,()=>true).map(({transform:[a,b,c,d,e,f],box:[x,y,w,h]})=>{
      assert.equal(b,0);assert.equal(c,0);
      return [a*x+e,d*y+f,a*w,d*h].map(bp);
    });
    assert.equal(images.length,doc.blocks.filter(b=>b.type==='image').length);
    // These paragraphs use OpenType in prose and Type 1 for inline math.
    // Compare real source-cell row breaks to PDF text grouped by baseline,
    // keeping every non-space character and normalizing ligatures.
    const prose=rows.filter(r=>r.page===page&&r.block.type==='paragraph');
    const norm=s=>s.normalize('NFKC').replace(/\s+/gu,'');
    const sourceLines=prose.map(r=>norm(r.cells.filter(c=>!c.kind).map(c=>c.text).join('')));
    const lines=new Map();
    for(const [,,y,font,text] of pdf.chars){
      if(/^(LMRoman|Fandol)/.test(font))lines.set(y,(lines.get(y)??'')+text);
    }
    const baselines=prose.map(r=>[...lines.keys()].reduce((a,b)=>
      Math.abs(a-r.base*.75)<Math.abs(b-r.base*.75)?a:b));
    assert.equal(new Set(baselines).size,prose.length);
    const pdfLines=baselines.map(y=>norm(lines.get(y)));
    assert.deepEqual(pdfLines,sourceLines);
    console.log(name,{page,glyphs:pairs.length,sourceRows:rows.length,paragraphLines:prose.length,
      tableCells:tableCells.length,rules:rules.length,images:images.length,
      maxBp:{x:largest(pairs.map(p=>p.dx)),baseline:largest(pairs.map(p=>p.dy)),
        rule:boxes(rules,pdf.rules),image:boxes(images,pdf.images),
        page:boxes([[bp(dl.page_width),bp(dl.page_height)]],[pdf.box])}});
  }
}
for(const [name,fixture] of [['wave',wave],['cohomology',cohomology]])
  score(name,await compile(name,await fixture()));
