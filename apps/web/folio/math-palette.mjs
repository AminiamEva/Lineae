import {latexCompletion} from '../src/ui/latex-completion.mjs';
import {mathCommandCatalog} from '../latex/command-catalog.mjs';
import {mathSymbols} from '../latex/math-symbols.mjs';
import {templates} from './math-commands.mjs';

const labels=new Map(mathCommandCatalog.map(({name,labels})=>[name,labels]));
for(const [name,en,zh] of [
  ['frac','Fraction','分数'],['sqrt','Square root','平方根'],['indexedRoot','Nth root','高次根式'],
  ['dfrac','Display fraction','独立分式'],['tfrac','Inline fraction','行内分式'],['binom','Binomial coefficient','二项式系数'],
  ['sum','Sum','求和'],['prod','Product','连乘'],['int','Integral','积分'],['iint','Double integral','二重积分'],
  ['iiint','Triple integral','三重积分'],['oint','Contour integral','围道积分'],['oiint','Surface integral','曲面积分'],
  ['matrix','Matrix','矩阵'],['pmatrix','Parenthesized matrix','圆括号矩阵'],['bmatrix','Bracketed matrix','方括号矩阵'],
  ['Bmatrix','Braced matrix','花括号矩阵'],['vmatrix','Determinant','行列式'],['Vmatrix','Double bars','双竖线矩阵'],
  ['smallmatrix','Small matrix','小矩阵'],['cases','Piecewise function','分段函数'],['aligned','Aligned equations','对齐公式'],
  ['gathered','Centered equations','居中公式'],['left','Left delimiter first','先输入左定界符'],['right','Right delimiter first','先输入右定界符'],
  ['operatorname','Named operator','算符名称'],['text','Text','文本'],['mathbf','Bold','粗体'],['mathit','Italic','斜体'],
  ['mathbb','Blackboard bold','黑板粗体'],['mathrm','Upright','正体'],['mathcal','Calligraphic','花体'],
  ['displaystyle','Display style','独立公式样式'],['textstyle','Text style','行内公式样式'],
  ['superscript','Superscript','上标'],['subscript','Subscript','下标'],['hat','Hat','尖帽'],['vec','Vector','向量'],
  ['LaTeX','LaTeX logo','LaTeX 标志'],['TeX','TeX logo','TeX 标志'],['hspace','Horizontal space','水平间距'],
  ['vspace','Vertical space','垂直间距'],['raisebox','Raise or lower text','抬高或降低文字'],['resizebox','Resize text','调整文字尺寸'],
  ['makebox','Set box width','设置文本宽度'],['rule','Rule','横线'],['hline','Table rule','表格横线'],
  ['footnote','Footnote','脚注'],['eqref','Equation reference','公式引用'],['ref','Reference','交叉引用'],
  ['label','Label','标签'],['cite','Citation','文献引用'],['indent','Indent paragraph','首行缩进'],
  ['noindent','Remove indent','取消首行缩进'],['newpage','Page break','分页'],['fbox','Box','边框'],
])labels.set(name,{en,zh});
const symbols=mathSymbols.filter(name=>/^[A-Za-z]+$/.test(name)&&!['color','textcolor','bm','textrm','textnormal'].includes(name));
const chinese=()=>document.documentElement.lang.startsWith('zh');

function match(names,q){
  if(!q)return names;
  const lower=q.toLowerCase();
  const score=name=>name===q?0:name.toLowerCase()===lower?1:name.startsWith(q)?2:
    name.toLowerCase().startsWith(lower)?3:name.toLowerCase().includes(lower)?4:
    labels.get(name)?.en?.toLowerCase().includes(lower)||labels.get(name)?.zh?.includes(lower)?5:6;
  return names.filter(k=>score(k)<6).sort((a,b)=>score(a)-score(b));
}

// Use the same input and fixed viewport as the ribbon editor. MathLive
// removes its caret on blur. Keep its displacement relative to the field
// while the command input owns keyboard focus.
export function createPalette(){
  const menu=latexCompletion({
    className:'folio-math-menu',match,acceptSpace:true,
    describe:name=>labels.get(name)?.[chinese()?'zh':'en'],
    translate:(zh,en)=>chinese()?zh:en,viewport:{header:'#bar',footer:'footer'},
  });
  function open({rect,choose,macros,extra=[],literal,field,dismiss}){
    menu.close();
    const origin=field??document.activeElement;
    const start=origin.getBoundingClientRect();
    const anchor=typeof rect==='function'?rect():rect;
    if(!anchor)return false;
    const before=field?.value,selection=field&&structuredClone(field.selection);
    field?.setAttribute('data-lineae-command-open','');
    const names=new Set([...extra,...Object.keys(templates),...Object.keys(macros??{}),
      ...mathCommandCatalog.map(c=>c.name),...symbols]);
    const actions=Object.fromEntries([...names].map(name=>[name,()=>choose(name)]));
    menu.localize();
    menu.open({
      origin,actions,literal:literal??actions.backslash,
      valid:()=>origin.isConnected&&field?.value===before,
      anchor(){
        const box=origin.getBoundingClientRect();
        return {left:anchor.left+box.left-start.left,top:anchor.top+box.top-start.top,bottom:anchor.bottom+box.top-start.top};
      },
      focus(){
        origin.focus({preventScroll:true});
        if(field){
          field.shadowRoot.querySelector('[part~="keyboard-sink"]')?.focus({preventScroll:true});
          field.selection=selection;
        }
      },
      dismiss(){
        field?.removeAttribute('data-lineae-command-open');
        dismiss?.();
      },
    });
    return true;
  }
  return {open,close:menu.close,get visible(){return menu.visible;},destroy:menu.destroy};
}
