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
  // Keep the box builder's precision until CSS layout. Rounding every
  // positive and negative kern up to 1/100 em biases long equations.
  for(const value of ['this._width','this.width']){
    replaceOnce('Math.ceil('+value+'*100)/100','Math.round('+value+'*1e5)/1e5');
  }
  replaceOnce('let r=Math.ceil(100*t)/100;return r===0','let r=Math.round(1e5*t)/1e5;return r===0');
  // Use LaTeX's optical sizes during box construction, including operator
  // limits and radicals. CSS-only scaling leaves parent struts unchanged.
  replaceOnce('get effectiveFontSize(){return Math.max(Un',
    'get effectiveFontSize(){if(this.size===5&&this.mathstyle.sizeDelta<0){'+
    'let pt=this.getRegister("lineaeMathPt");if(pt>10)return Math.max((this.mathstyle.sizeDelta===-3?8:6)/pt,this.minFontScale)}return Math.max(Un');
  replaceOnce('let a=e.scalingFactor;return this.scale=a',
    'let a=e.scalingFactor;if(a<1&&e.mathstyle.sizeDelta<0)this.classes+=e.mathstyle.sizeDelta===-3?" lineae-script":" lineae-scriptscript";return this.scale=a');
  // cmsy8 has different drops from the cmsy7 metrics built into MathLive.
  replaceOnce('get metrics(){return this.mathstyle.metrics}',
    'get metrics(){let m=this.mathstyle.metrics;return this.mathstyle.sizeDelta===-3&&this.getRegister("lineaeMathPt")>10?'+
    '{...m,supDrop:.39583,subDrop:.0625,sup1:.41542,sup2:.35292,sup3:.28472,sub1:.125,sub2:.25,defaultRuleThickness:.045}:m}');
  // Plain parentheses are characters, unlike extensible delimiters.
  replaceOnce('this.getFinalBaseElement().type==="mord"',
    '["mord","mopen","mclose"].includes(this.getFinalBaseElement().type)');
  // TeX Rule 18 uses the script font for the drop parameters. A lone
  // integral subscript also backs up by the operator italic correction.
  replaceOnce('i.height-e.metrics.supDrop*b.scalingFactor','i.height-b.metrics.supDrop*b.scalingFactor');
  replaceOnce('i.depth+e.metrics.subDrop*b.scalingFactor','i.depth+b.metrics.subDrop*b.scalingFactor');
  replaceOnce('let d=.5/Pt/e.scalingFactor,h=null',
    'let d=.5/(e.getRegister("lineaeMathPt")||Pt)/e.effectiveFontSize,h=null');
  replaceOnce('marginLeft:this.isCharacterBox()?-i.italic:0',
    'marginLeft:this.isCharacterBox()||this.type==="extensible-symbol"?-i.italic:0');
  replaceOnce('{box:s,shift:u,marginLeft:v},{box:a,shift:-c}',
    '{box:s,shift:u,marginLeft:v,marginRight:d},{box:a,shift:-c,marginRight:d}');
  // A grouped LaTeX fraction is an ordinary atom. Inner would insert an
  // additional thin space before the differential even after an explicit \\,.
  replaceOnce('type:"inner",classes:"ML__mfrac"',
    'type:q&&!this.leftDelim&&!this.rightDelim?"ord":"inner",classes:"ML__mfrac"');
  // Computer Modern italic pair kerns before the math comma and period.
  // The glyphs are separate spans, so the browser cannot kern them.
  replaceOnce('if(!a)return;let l=a.type,c=s.isTight',
    'if(!a)return;if((s.value===","||s.value===".")&&a.classes?.includes("ML__mathit")&&e.getRegister("lineaeMathPt")){'+
    'let k=/^[VWY]$/.test(a.value)?3:/^[FJPU]$/.test(a.value)?2:/^[CHKMNSTXZfjr]$/.test(a.value)?1:0;'+
    'if(k)s.setStyle("margin-left",-k*(e.getRegister("lineaeMathPt")===12 ? .0544 : 1/18),"em")}let l=a.type,c=s.isTight');
  // A script-size radical that fits in the local symbol font stays in
  // that font. MathLive compares local em with text-sized delimiters.
  replaceOnce('let s=jf(Za(e),r,a,n),l=new B',
    'let s=e==="\\\\surd"&&n.isTight&&r<=1&&n.getRegister("lineaeMathPt")?'+
    '{type:"small",mathstyle:n.mathstyle.sizeDelta===-3?"scriptstyle":"scriptscriptstyle"}:jf(Za(e),r,a,n),l=new B');
  // TeX reserves one rule thickness above the radical bar as well as
  // the bar itself. Keep the sign and the bar on the same baseline.
  replaceOnce(',d.setTop(d.height-i.height-l);let f=this.bind(e,new te({firstBaseline:[{box:new M(i)},l-2*o,{box:s},o]}))',
    ';let pad=e.isTight&&e.getRegister("lineaeMathPt")?o:0;d.setTop(d.height-i.height-l-pad);'+
    'let f=this.bind(e,new te({firstBaseline:[{box:new M(i)},l-2*o+pad,{box:s},o+pad]}))');
  // Computer Modern symbol font, fontdimen 8 (num1) at text size.
  // This feeds fraction layout itself, including its struts and nested boxes.
  replaceOnce('num1:[.5,.732,.925]','num1:[.676508,.732,.925]');
  // TeX takes fraction parameters from the fraction's current math style,
  // not from the smaller numerator/denominator contexts. Its rule thickness
  // is also absolute across styles. Keep upstream layout for every other
  // engine; scriptscript num2 comes from CMEX/CM fontdimen measurements.
  replaceOnce('i=r.metrics,n=new B','i=r.metrics,q=r.getRegister("lineaeMathPt"),n=new B');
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
  replaceOnce(info,'flushPendingLayout(){if(this._mathfield)lineaeFlushMathPaint(this._mathfield,{interactive:true})}'+info);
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
  execFileSync(process.execPath,['--check',file]);
  cpSync(runtime,output,{recursive:true});
} finally {
  rmSync(temporary,{recursive:true,force:true});
}
