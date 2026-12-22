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
  replaceOnce(spacing,'(lineaeApplyAlphabet(this,e,a)||lineaeSetAlphabetItalic(this,e,a)),this.bind(e,a),this.caret&&!this.superscript');
  const measureBox='function gf(t,e){';
  replaceOnce(measureBox,`function lineaeSetAlphabetItalic(atom,context,box){
    const font=context.getRegister("lineaeXeFractions")===1?context.getRegister("lineaeXeAlphabet"):null;
    if(!font?.nested&&!font?.adjacent&&!font?.mixed){box.right=box.italic;return;}
    const scripts=font.nested&&atom.parent?atom.rightSibling:null;
    const italic=scripts?.type==="subsup"&&scripts.subscript&&!scripts.superscript?0:box.italic;
    box.setStyle("margin-right",italic+"em");
  }
  function lineaeApplyAlphabet(atom,context,box){
    if(context.getRegister("lineaeXeFractions")!==1)return false;
    const registered=context.getRegister("lineaeXeAlphabet");
    if(!registered||atom.mode!=="math")return false;
    const font=context.isTight&&registered.scriptFont?registered.scriptFont:registered;
    const isCommand=atom.command?.startsWith("\\\\");
    const command=isCommand?atom.command.slice(1):atom.command;
    const glyph=(isCommand?font.commands?.[command]:font.characters?.[command])??box.value;
    if(atom.style.variant!==font.variant&&
      !(font.variant==="normal"&&atom.style.variant==="ams"&&font.classes?.[command]))return false;
    const metric=font.glyphs[glyph];
    if(!metric)return false;
    box.value=glyph;
    box.children=undefined;
    if(font.classes?.[command])box.type=font.classes[command];
    const scale=(font.inkScale??1)*(font.glyphScales?.[glyph]??font.glyphScale??1);
    box.depth=metric[0]*scale;box.height=metric[1]*scale;box.italic=metric[2]*scale;box._width=metric[3]*scale;box.skew=0;
    if(scale!==1)box.setStyle("font-size",scale+"em");
    box.setStyle("font-family",JSON.stringify(font.glyphFamilies?.[box.value]??font.name));
    box.setStyle("font-style","normal");box.setStyle("font-weight","normal");
    const following=font.kerning&&atom.parent?atom.rightSibling:null;
    const kern=atom.type==="mord"&&following?.type==="mord"&&following.style.variant===font.variant
      ? font.kerning?.[glyph]?.[font.commands?.[following.command?.slice(1)]??following.value]??0 : 0;
    const script=registered.sideScripts&&atom.parent?atom.rightSibling:null;
    const hasSubscript=registered.sideScripts&&(atom.subscript||script?.type==="subsup"&&script.subscript);
    box.setStyle("margin-right",((hasSubscript?0:metric[2])+kern)+"em");
    return true;
  }`+measureBox);
  // MathLive ordinarily draws its long arrows as stretchable SVGs. The Xe
  // relation face already contains the positioned TeX parts for these atoms.
  const overunderRender='render(e){let r=this.svgBody?Gi(this.svgBody):y.createBox(e,this.body,{type:"ignore"})';
  replaceOnce(overunderRender,'render(e){const exact=new M("",{caret:this.caret,isTight:e.isTight});' +
    'if(lineaeApplyAlphabet(this,e,exact))return this.bind(e,this.attachSupsub(e,{base:exact}));' +
    overunderRender.slice('render(e){'.length));
  // The verified TeX accent has its own font and contributes no horizontal
  // advance. Keep MathLive's editable base and vertical list.
  replaceOnce('let o=Math.min(i.height,Je),a;if(this.svgAccent)',
    'const alphabet=e.getRegister("lineaeXeFractions")===1?e.getRegister("lineaeXeAlphabet"):null;' +
    'const exact=alphabet?.accent?.command===this.command?alphabet?.accent:null,scale=alphabet?.inkScale??1;' +
    'let o=Math.min(i.height,Je),a;if(exact){' +
    'const ink=new M(exact.glyph,{fontFamily:"Main-Regular"});ink.width=exact.width*scale;' +
    'ink.height=exact.height*scale;ink.depth=exact.depth*scale;' +
    'ink.setStyle("font-family",JSON.stringify(exact.name));ink.setStyle("font-size",exact.scale*scale+"em");' +
    'ink.setStyle("font-style","normal");ink.setStyle("font-weight","normal");' +
    'a=new M(ink,{classes:"ML__accent-body"});a.width=0;a.setStyle("width","0em");o=exact.overlap*scale;' +
    '}else if(this.svgAccent)');
  replaceOnce('let s=(i.width-a.width)/2+i.left+2*n;', 'let s=exact?exact.shift*scale+"em":(i.width-a.width)/2+i.left+2*n;');
  replaceOnce('{box:a,marginLeft:s,classes:["ML__center"]}',
    '{box:a,marginLeft:s,classes:exact?[]:["ML__center"]}');
  replaceOnce('a=new te({shift:0,children:[{box:new M(i)},-o,',
    'a=new te({shift:0,lineaeExactPositions:Boolean(exact),children:[{box:new M(i)},-o,');
  replaceOnce('x.setStyle("top",-n-l-b.depth,"em")',
    'x.setStyle("top",t.lineaeExactPositions?(-n-l-b.depth)+"em":-n-l-b.depth,"em")');
  // scalingFactor is relative to the parent. TeX's scriptspace is fixed
  // even inside a script, so normalize it against the full style scale.
  replaceOnce('let d=.5/Pt/e.scalingFactor,h=null',
    'const alphabet=e.getRegister("lineaeXeAlphabet");' +
    'const exactSpace=e.getRegister("lineaeXeFractions")===1&&(alphabet?.nested||alphabet?.operatorLimits);' +
    'let d=exactSpace ? .5/Pt/e.effectiveFontSize+"em" : .5/Pt/e.scalingFactor,h=null');
  // XeTeX leaves the subscript at the uncorrected advance and shifts only
  // the superscript when both attach to a slanted character.
  replaceOnce('o.height=n.height,o.depth=n.depth,this.attachSupsub(e,{base:o,isCharacterBox:i.isCharacterBox(),type:"ignore"})',
    'o.height=n.height,o.depth=n.depth,' +
    'e.getRegister("lineaeXeAlphabet")?.sideScripts&&(o.italic=n.italic),' +
    'this.attachSupsub(e,{base:o,isCharacterBox:i.isCharacterBox(),type:"ignore"})');
  replaceOnce('individualShift:[{box:s,shift:u,marginLeft:v},{box:a,shift:-c}]',
    'individualShift:[{box:s,shift:u,marginLeft:v,marginRight:exactSpace?d:undefined},' +
    '{box:a,shift:-c,marginLeft:alphabet?.sideScripts?i.italic:undefined,marginRight:exactSpace?d:undefined}]');
  const operatorCenter='i.right=i.italic;let n=(i.height-i.depth)/2-Pe*e.scalingFactor,o=i.italic;i.setTop(n);let a=i;';
  replaceOnce(operatorCenter,'const exact=lineaeOverprintedOperator(this,e,i)||lineaeApplyAlphabet(this,e,i);' +
    'if(!exact)i.right=i.italic;let n=exact?0:(i.height-i.depth)/2-Pe*e.scalingFactor,o=i.italic;if(!exact)i.setTop(n);let a=i;');
  replaceOnce('return new M(this.bind(e,a),{type:"op",caret:this.caret,isSelected:this.isSelected,classes:"ML__op-group"}).wrap(e)',
    'return new M(this.bind(e,a),{type:i.type,caret:this.caret,isSelected:this.isSelected,classes:"ML__op-group"}).wrap(e)');
  replaceOnce('letterShapeStyle:e.letterShapeStyle}),i=r;if(this.superscript||this.subscript)',
    'letterShapeStyle:e.letterShapeStyle}),i=r;lineaeApplyAlphabet(this,e,r);if(this.superscript||this.subscript)');
  replaceOnce('return new M(this.bind(e,i),{type:"op",caret:this.caret,isSelected:this.isSelected,classes:"ML__op-group"}).wrap(e)',
    'return new M(this.bind(e,i),{type:r.type,caret:this.caret,isSelected:this.isSelected,classes:"ML__op-group"}).wrap(e)');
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
