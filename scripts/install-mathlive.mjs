import {execFileSync} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const output=fileURLToPath(new URL('../apps/web/vendor/mathlive/',import.meta.url));
const temporary=mkdtempSync(join(tmpdir(),'lineae-mathlive-'));
try {
  const archive=execFileSync(process.execPath,[process.env.npm_execpath,'pack','mathlive@0.108.0',
    '--ignore-scripts','--silent'],{cwd:temporary,encoding:'utf8'}).trim();
  const runtime=join(temporary,'runtime');
  mkdirSync(runtime);
  execFileSync('tar',['-xzf',archive,'-C','runtime','--strip-components=1',
    'package/mathlive.min.js','package/fonts'],{cwd:temporary,stdio:'inherit'});
  const file=join(runtime,'mathlive.min.js');
  let source=readFileSync(file,'utf8');
  function replaceOnce(original,replacement){
    if(!source.includes(original) || source.indexOf(original)!==source.lastIndexOf(original))
      throw new Error('Review the MathLive integration for this release: '+original);
    source=source.replace(original,replacement);
  }
  // Computer Modern symbol font, fontdimen 8 (num1) at text size.
  // This feeds fraction layout itself, including its struts and nested boxes.
  replaceOnce('num1:[.5,.732,.925]','num1:[.676508,.732,.925]');
  // XeTeX takes fraction parameters from the fraction's current math style,
  // not from the smaller numerator/denominator contexts. Its rule thickness
  // is also absolute across styles. Keep upstream layout for every other
  // engine; scriptscript num2 comes from CMEX/CM fontdimen measurements.
  replaceOnce('i=r.metrics,n=new B','i=r.metrics,q=r.getRegister("lineaeXeFractions")===1,n=new B');
  replaceOnce('l=this.hasBarLine?i.defaultRuleThickness:0',
    'l=this.hasBarLine?(q?0.04/r.effectiveFontSize:i.defaultRuleThickness):0');
  replaceOnce('c=n.metrics.num1','c=(q?r:n).metrics.num1');
  replaceOnce('m=a.metrics.denom1','m=(q?r:a).metrics.denom1');
  replaceOnce('c=n.metrics.num2','c=q&&r.mathstyle.sizeDelta===-4?0.387464:(q?r:n).metrics.num2');
  replaceOnce('m=a.metrics.denom2','m=(q?r:a).metrics.denom2');
  replaceOnce('c=n.metrics.num3','c=(q?r:n).metrics.num3');
  // Hand off the latest shaped ink when the paper has to read geometry
  // before the field's scheduled animation frame. Share the upstream paint
  // callback, including its bounds cache and ResizeObserver bookkeeping.
  const paint='it(t)&&t.dirty&&(t.atomBoundsCache=new Map,vt(t,e),t.resizeObserver.observe(t.field),t.resizeObserverStarted=!0)';
  replaceOnce('requestAnimationFrame(()=>{'+paint+'})',
    'requestAnimationFrame(()=>lineaeFlushMathPaint(t,e))');
  replaceOnce('function vt(t,e){','function lineaeFlushMathPaint(t,e){'+paint+'}function vt(t,e){');
  const info='getElementInfo(r){return Xa(this._mathfield,r)}';
  replaceOnce(info,'get lineaeXeAlphabetRendering(){return true}flushPendingLayout(){if(this._mathfield)lineaeFlushMathPaint(this._mathfield,{interactive:true})}'+info);
  // An independently verified XeLaTeX alphabet face supplies both the ink
  // and box metrics. Keep MathLive's atom class, selection and serialization.
  const spacing='a.right=a.italic,this.bind(e,a),this.caret&&!this.superscript';
  replaceOnce(spacing,'(lineaeApplyAlphabet(this,e,a)||(a.right=lineaeScriptItalic(this,e,a.italic))),this.bind(e,a),this.caret&&!this.superscript');
  const measureBox='function gf(t,e){';
  replaceOnce(measureBox,`function lineaeScriptItalic(atom,context,italic){
    if(context.getRegister("lineaeXeFractions")!==1||!context.getRegister("lineaeXeAlphabet")?.nested)return italic;
    const scripts=atom.parent?atom.rightSibling:null;
    return scripts?.type==="subsup"&&scripts.subscript&&!scripts.superscript?0:italic;
  }
  function lineaeApplyAlphabet(atom,context,box){
    if(context.getRegister("lineaeXeFractions")!==1)return false;
    const font=context.getRegister("lineaeXeAlphabet");
    if(!font||atom.mode!=="math"||atom.style.variant!==font.variant)return false;
    const metric=font.glyphs[box.value];
    if(!metric)return false;
    box.depth=metric[0];box.height=metric[1];box.italic=metric[2];box._width=metric[3];box.skew=0;
    box.setStyle("font-family",JSON.stringify(font.glyphFamilies?.[box.value]??font.name));
    box.setStyle("font-style","normal");box.setStyle("font-weight","normal");
    const following=font.kerning&&atom.parent?atom.rightSibling:null;
    const kern=atom.type==="mord"&&following?.type==="mord"&&following.style.variant===font.variant
      ? font.kerning?.[box.value]?.[following.value]??0 : 0;
    box.setStyle("margin-right",(box.italic+kern)+"em");
    return true;
  }`+measureBox);
  // scalingFactor is relative to the parent. TeX's scriptspace is fixed
  // even inside a script, so normalize it against the full style scale.
  replaceOnce('let d=.5/Pt/e.scalingFactor,h=null',
    'let d=e.getRegister("lineaeXeFractions")===1&&e.getRegister("lineaeXeAlphabet")?.nested' +
    '? .5/Pt/e.effectiveFontSize+"em" : .5/Pt/e.scalingFactor,h=null');
  const operatorCenter='i.right=i.italic;let n=(i.height-i.depth)/2-Pe*e.scalingFactor,o=i.italic;i.setTop(n);let a=i;';
  replaceOnce(operatorCenter,'const overprinted=lineaeOverprintedOperator(this,e,i);i.right=i.italic;' +
    'let n=overprinted?0:(i.height-i.depth)/2-Pe*e.scalingFactor,o=i.italic;if(!overprinted)i.setTop(n);let a=i;');
  replaceOnce(measureBox, 'function lineaeOverprintedOperator(atom,context,box){' +
    'if(context.getRegister("lineaeXeFractions")!==1)return false;' +
    'const selected=context.getRegister("lineaeXeAlphabet");if(!selected?.overprint)return false;' +
    'const face=context.isDisplayStyle&&selected.displayFont?selected.displayFont:selected;' +
    'const glyph=face.commands[atom.command?.slice(1)],metric=face.glyphs[glyph];if(!metric)return false;' +
    'box.value=glyph;box.depth=metric[0];box.height=metric[1];box.italic=0;box._width=metric[3];' +
    'box.setStyle("font-family",JSON.stringify(face.name));box.setStyle("font-style","normal");' +
    'box.setStyle("font-weight","normal");return true;}'+measureBox);
  // Keep TeX's fractional mu glue for a verified mixed bold expression.
  replaceOnce('var sc=class extends M{constructor(e){super(null,{type:"skip"}),this._width=e}',
    'var sc=class extends M{constructor(e,exact){super(null,{type:"skip"}),this._width=e;this.lineaeExactSpacing=exact}');
  replaceOnce('Math.ceil(this.width*100)/100}em', '(this.lineaeExactSpacing?this.width:Math.ceil(this.width*100)/100)}em');
  replaceOnce('function eo(t,e){', 'function eo(t,e,lineaeExact){');
  replaceOnce('eo(t.parent,e);return', 'eo(t.parent,e,lineaeExact);return');
  replaceOnce('r.splice(i,0,new sc(e))', 'r.splice(i,0,new sc(e,lineaeExact))');
  replaceOnce('u===3&&eo(s,i),u===4&&eo(s,n),u===5&&eo(s,o)',
    'const alphabet=e.getRegister("lineaeXeAlphabet"),exact=e.getRegister("lineaeXeFractions")===1&&(alphabet?.adjacent||alphabet?.mixed);' +
    'u===3&&eo(s,i,exact),u===4&&eo(s,n,exact),u===5&&eo(s,o,exact)');

  // The editor supplies its own ribbon and permanently hides the MathLive
  // menu button. Measuring this invisible control forced a full document
  // layout between every pair of formulas in a newly opened manuscript.
  const menuPaint='s=t.element.querySelector("[part=menu-toggle]");if(s){let l=!1;';
  replaceOnce(menuPaint,menuPaint.replace('if(s)', 'if(s&&!t.host?.hasAttribute("data-lineae-no-math-menu"))'));
  const menuMount='(this.model.atoms.length<=1||this.disabled||this.readOnly&&!this.hasEditableContent||this.userSelect==="none")&&(u.style.display="none")';
  replaceOnce(menuMount,menuMount.replace('(this.model', '(this.host?.hasAttribute("data-lineae-no-math-menu")||this.model'));
  // A field removed during a focus transition may never finish blurring.
  // Release its focus ownership before disposing the DOM used by onBlur().
  const dispose='dispose(){if(!it(this))return;F.unsubscribe(this._l10Subscription)';
  replaceOnce(dispose,dispose.replace('F.unsubscribe',
    'if(t._globallyFocusedMathfield===this)t._globallyFocusedMathfield=void 0;F.unsubscribe'));
  writeFileSync(file,source);
  cpSync(runtime,output,{recursive:true});
} finally {
  rmSync(temporary,{recursive:true,force:true});
}
