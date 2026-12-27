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
  // MathLive's atom hit boxes are inset by one viewport pixel (ic). Undo
  // those offsets for the selection only. Preserve fractional positions
  // through CSS zoom, even on a field only a few pixels wide.
  const scale='function lineaeScale(el){return el.getBoundingClientRect().width/parseFloat(getComputedStyle(el).width)||1}';
  replaceOnce('function nc(t,e,r){',scale+'function nc(t,e,r){');
  replaceOnce('let c=r.offsetWidth,u=r.getBoundingClientRect().width;return n=Math.floor(u)/c,isNaN(n)&&(n=1),n',
    'return n=lineaeScale(r)');
  replaceOnce('o=n.offsetWidth,s=Math.floor(n.getBoundingClientRect().width)/o;s=isNaN(s)?1:s;',
    's=lineaeScale(n);');
  replaceOnce('n=e.right-e.left,o=e.bottom-e.top,a=Math.ceil(e.left-i.left+t.field.scrollLeft*r),s=Math.ceil(e.top-i.top)',
    'n=e.right-e.left+1,o=e.bottom-e.top,a=e.left-i.left+t.field.scrollLeft*r,s=e.top-i.top+1');
  replaceOnce('Math.ceil(c.right-c.left)}px','c.right-c.left}px');
  replaceOnce('Math.max(1,Math.ceil(c.bottom-c.top-1))}px','Math.max(1,c.bottom-c.top)}px');
  // Keep hit-testing and drag tracking in the same coordinates as the
  // atom rectangles. A WebKit page can report unzoomed DOMRects.
  replaceOnce('c=e.clientX,u=e.clientY,m=Date.now(),d=r.field',
    'z=t.host?.lineaePointerScale?.()||1,c=e.clientX/z,u=e.clientY/z,m=Date.now(),d=r.field');
  replaceOnce('let H=T.clientX,ie=T.clientY,X=Oc(T)', 'let H=T.clientX/z,ie=T.clientY/z,X=Oc(T)');
  replaceOnce('wo(r,T.clientX,T.clientY,{bias:0})', 'wo(r,H,ie,{bias:0})');
  // Let the editor draw the default placeholder at the size MathLive
  // actually reserved for it, independently of the OS fallback font.
  replaceOnce('r=this.createBox(e),this.caret&&(r.classes+=" ML__placeholder-selected")',
    'r=this.createBox(e),this.value==="▢"&&(r.classes+=" lineae-placeholder"),this.caret&&(r.classes+=" ML__placeholder-selected")');
  // Use LaTeX's optical sizes during box construction, including operator
  // limits and radicals. CSS-only scaling leaves parent struts unchanged.
  replaceOnce('get effectiveFontSize(){return Math.max(Un',
    'get effectiveFontSize(){if(this.size===5&&this.mathstyle.sizeDelta<0&&!this.getRegister("lineaeXeAlphabet")){'+
    'const face=this.getRegister("lineaeLatinModernMath");if(face)return Math.max('+
    'this.mathstyle.sizeDelta===-3?face.scriptScale:face.scriptscriptScale,this.minFontScale);'+
    'let pt=this.getRegister("lineaeMathPt");if(pt>10)return Math.max((this.mathstyle.sizeDelta===-3?(pt<10.95?7:8):(pt<10.95?5:6))/pt,this.minFontScale)}return Math.max(Un');
  replaceOnce('let a=e.scalingFactor;return this.scale=a',
    'let a=e.scalingFactor;if(a<1&&e.mathstyle.sizeDelta<0)this.classes+=e.mathstyle.sizeDelta===-3?" lineae-script":" lineae-scriptscript";return this.scale=a');
  // cmsy8 has different drops from the cmsy7 metrics built into MathLive.
  replaceOnce('get metrics(){return this.mathstyle.metrics}',
    'get metrics(){let m=this.mathstyle.metrics;return this.mathstyle.sizeDelta===-3&&this.getRegister("lineaeMathPt")>=10.95?'+
    '{...m,supDrop:.39583,subDrop:.0625,sup1:.41542,sup2:.35292,sup3:.28472,sub1:.125,sub2:.25,defaultRuleThickness:.045}:m}');
  // A plus in a right-hand limit uses cmr5, taller than the text-size
  // plus. Its height contributes to TeX's lower limit clearance.
  replaceOnce('let a=e.scalingFactor;if(a<1',
    'let a=e.scalingFactor;if(e.mathstyle.sizeDelta===-4&&e.getRegister("lineaeMathPt")<10.95&&'+
    'e.getRegister("lineaeMathPt")&&(this.value==="+"||this.children?.length===1&&this.children[0].value==="+"))'+
    '{this.height=.666675;this.depth=.166675}if(a<1');
  // Plain parentheses are characters, unlike extensible delimiters.
  replaceOnce('this.getFinalBaseElement().type==="mord"',
    '["mord","mopen","mclose"].includes(this.getFinalBaseElement().type)');
  // TeX Rule 18 uses the script font for the drop parameters. A lone
  // integral subscript also backs up by the operator italic correction.
  replaceOnce('let a=null,s=null,l=(f=r.isCharacterBox)!=null?f:this.isCharacterBox(),c=0;',
    'const face=e.getRegister("lineaeLatinModernMath"),lua=e.getRegister("lineaeLuaTypesetting");'+
    'let a=null,s=null,l=(f=r.isCharacterBox)!=null?f:this.isCharacterBox(),c=0;');
  replaceOnce('i.height-e.metrics.supDrop*b.scalingFactor',
    'i.height-(face?face.superscriptDrop*(lua?1:b.scalingFactor):b.metrics.supDrop*b.scalingFactor)');
  replaceOnce('i.depth+e.metrics.subDrop*b.scalingFactor',
    'i.depth+(face?face.subscriptDrop*(lua?1:b.scalingFactor):b.metrics.subDrop*b.scalingFactor)');
  replaceOnce('let m;e.isDisplayStyle?m=e.metrics.sup1:e.isCramped?m=e.metrics.sup3:m=e.metrics.sup2;',
    'const m=face?(e.isCramped?face.crampedSuperscriptShift:face.superscriptShift):'+
    'e.isDisplayStyle?e.metrics.sup1:e.isCramped?e.metrics.sup3:e.metrics.sup2;');
  replaceOnce('a.depth+.25*e.metrics.xHeight),u=Math.max(u,e.metrics.sub2);let b=e.metrics.defaultRuleThickness;',
    'a.depth+(face?.superscriptBottom??.25*e.metrics.xHeight)),u=Math.max(u,face?.subscriptShift??e.metrics.sub2);'+
    'let b=face?.scriptGap??4*e.metrics.defaultRuleThickness;');
  replaceOnce('if(c-a.depth-(s.height-u)<4*b){u=4*b-(c-a.depth)+s.height;let x=.8*e.metrics.xHeight-(c-a.depth);',
    'if(c-a.depth-(s.height-u)<b){u=b-(c-a.depth)+s.height;'+
    'let x=(face?.combinedSuperscriptBottom??.8*e.metrics.xHeight)-(c-a.depth);');
  replaceOnce('u,e.metrics.sub1,s.height-.8*Je','u,face?.subscriptShift??e.metrics.sub1,s.height-(face?.subscriptTop??.8*Je)');
  replaceOnce('c,m,a.depth+.25*Je','c,m,a.depth+(face?.superscriptBottom??.25*Je)');
  replaceOnce('marginLeft:this.isCharacterBox()?-i.italic:0',
    'marginLeft:this.isCharacterBox()||this.type==="extensible-symbol"?-i.italic:0');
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
  // Reopening a saved formula gives us \sqrt{} instead of a live
  // placeholder. Keep room for the cursor without changing the atoms.
  replaceOnce('s.height=o,s.softWidth=i.width;',
    'if(this.hasEmptyBranch("body")){i.classes+=" lineae-empty-radicand";i.width=.8;i.height=.7;i.depth=.2;i.setStyle("display","inline-block");i.setStyle("min-width",.8,"em")}s.height=o,s.softWidth=i.width;');
  // A radical's raised index can be taller than its sign. Preserve the
  // aggregate bounds so the field and its line reserve the whole index.
  replaceOnce('x.height=d.height,x.depth=d.depth,this.caret&&(x.caret=this.caret)',
    'this.caret&&(x.caret=this.caret)');
  // make_radical and var_delimiter compare physical sizes. MathLive passes
  // the required height in the cramped context's em, while delimiter metrics
  // use text em. Select the first fitting optical size, then CMEX, in that
  // order. Only the sign's own rule thickness goes into overbar().
  replaceOnce('let s=jf(Za(e),r,a,n),l=new B',
    'const radical=e==="\\\\surd"&&n.getRegister("lineaeMathPt")&&!n.getRegister("lineaeUnicodeMath");'+
    'const luaRadical=radical&&n.getRegister("lineaeLuaTypesetting");'+
    'if(radical&&!luaRadical)r*=n.effectiveFontSize;'+
    'let s=jf(Za(e),r,a,n,radical,luaRadical),l=new B');
  replaceOnce('function jf(t,e,r,i){','function jf(t,e,r,i,radical,luaRadical){');
  replaceOnce('let s=a.height+a.depth;if(r[o].type==="small"',
    'let s=a.height+a.depth;if(luaRadical){if(o!==2&&r[o].type==="small")continue;'+
    'if(s>=e)return {...r[o],mathstyle:void 0};continue}if(radical){'+
    'if(r[o].type==="small")s*=new B({parent:i,mathstyle:r[o].mathstyle}).effectiveFontSize;'+
    'if(s>=e)return r[o];continue}if(r[o].type==="small"');
  replaceOnce(':(s.type,tp(e,r,i,l,g(p({},o),{type:t})))',
    ':luaRadical?lineaeLuaRadicalWidth(tp(e,r,i,l,g(p({},o),{type:t})),l,true).wrap(l)'+
    ':radical?tp(e,r,i,l,g(p({},o),{type:t})).wrap(new B({parent:n,mathstyle:"textstyle"}))'+
    ':(s.type,tp(e,r,i,l,g(p({},o),{type:t})))');
  // LuaTeX walks the glyph variants in the current math-size font.
  // The bundled Size fonts use CMEX10 advances. CMEX7 and CMEX8 have
  // wider radical variants and extensible pieces, measured from their TFMs.
  replaceOnce('function ep(t,e,r,i,n){','function lineaeLuaRadicalWidth(box,context,stacked){'+
    'if(!context.isTight)return box;'+
    'const atEight=context.mathstyle.sizeDelta===-3&&context.getRegister("lineaeMathPt")>=10.95;'+
    'const width=stacked?(atEight?1.12154:1.18453):(atEight?1.06252:1.12302);'+
    'const scaled=new M(box,{type:box.type});scaled.width=width;'+
    'scaled.setStyle("display","inline-block");scaled.setStyle("width",width,"em");'+
    'box.setStyle("display","inline-block");box.setStyle("transform-origin","left");'+
    'box.setStyle("transform","scaleX("+width/box.width+")");return scaled}'+
    'function ep(t,e,r,i,n,luaRadical){');
  replaceOnce('ep(e,s.size,i,l,g(p({},o),{type:t}))','ep(e,s.size,i,l,g(p({},o),{type:t}),luaRadical)');
  replaceOnce('return r&&a.setTop((1-o.scalingFactor)*Pe),a}',
    'return r&&a.setTop((1-o.scalingFactor)*Pe),luaRadical?lineaeLuaRadicalWidth(a,i,false):a}');
  replaceOnce('new B({parent:i,mathstyle:"textstyle"},n==null?void 0:n.style)',
    'new B({parent:i,mathstyle:luaRadical?void 0:"textstyle"},n==null?void 0:n.style)');
  // Stacked radical pieces already have a continuous stem in the field.
  // TeX adds the full pieces without the two negative overlap kerns.
  replaceOnce('let D=A/2-E,k=.008,K=[]','let D=A/2-E,k=t==="\\\\surd"&&i.getRegister("lineaeMathPt")&&!i.getRegister("lineaeUnicodeMath")?0:.008,K=[]');
  // CMEX7 and CMEX8 fontdimen 8, expressed per em of the current style.
  replaceOnce('function gf(t,e){','function lineaeRule(ctx){'+
    'if(!ctx.isTight||!ctx.getRegister("lineaeMathPt")||ctx.getRegister("lineaeUnicodeMath"))return ctx.metrics.defaultRuleThickness;'+
    'return ctx.mathstyle.sizeDelta===-3&&ctx.getRegister("lineaeMathPt")>=10.95 ? .045 : .34/7}function gf(t,e){');
  replaceOnce('o=r.metrics.defaultRuleThickness/n,a=e.isDisplayStyle','o=lineaeRule(r)/n,a=e.isDisplayStyle');
  replaceOnce('let h=d.height+d.depth-o;',
    'if(lineaeFilledRadical(this,e)&&e.isTight&&!e.getRegister("lineaeUnicodeMath")){'+
    'if(!e.getRegister("lineaeLuaTypesetting")&&d.height+d.depth>1.0001)o=.04/e.effectiveFontSize;'+
    's.height=o}let h=d.height+d.depth-o;');
  // amsmath places the root box between +5mu and -10mu. The mu is
  // defined by the current symbol font's quad, including script styles.
  replaceOnce('x=new M([new M(v,{classes:"ML__sqrt-index",type:"ignore"}),d,f]',
    'index=new M(v,{classes:"ML__sqrt-index",type:"ignore"});'+
    'if(e.isTight&&lineaeFilledRadical(this,e)&&!e.getRegister("lineaeUnicodeMath")){'+
    'let mu=e.metrics.quad/18;index.setStyle("margin-left",5*mu,"em");index.setStyle("margin-right",-10*mu,"em")}'+
    'let x=new M([index,d,f]');
  // TeX reserves one rule thickness above the radical bar as well as
  // the bar itself. Use the actual radicand to select the sign in classic TeX.
  // Empty editing slots keep their existing clearance.
  replaceOnce('u=Math.max(n*2*a,i.height+i.depth)+l+o',
    'u=(lineaeFilledRadical(this,e)?i.height+i.depth:Math.max(n*2*a,i.height+i.depth))+l+o');
  replaceOnce('function gf(t,e){','function lineaeFilledRadical(atom,context){'+
    'return context.getRegister("lineaeMathPt")&&'+
    '(!context.getRegister("lineaeUnicodeMath")||context.getRegister("lineaeLatinModernMath"))&&'+
    '!atom.hasEmptyBranch("body")&&!atom.body?.some(child=>child.type==="placeholder")&&'+
    '!atom.above?.some(child=>child.type==="placeholder")}function gf(t,e){');
  replaceOnce(',d.setTop(d.height-i.height-l);let f=this.bind(e,new te({firstBaseline:[{box:new M(i)},l-2*o,{box:s},o]}))',
    ';let pad=lineaeFilledRadical(this,e)||e.isTight&&e.getRegister("lineaeMathPt")?o:0;d.setTop(d.height-i.height-l-pad);'+
    'let f=this.bind(e,new te({firstBaseline:[{box:new M(i)},l-2*o+pad,{box:s},o+pad]}))');
  // Computer Modern symbol font, fontdimen 8 (num1) at text size.
  // This feeds fraction layout itself, including its struts and nested boxes.
  replaceOnce('num1:[.5,.732,.925]','num1:[.676508,.732,.925]');
  // TeX takes fraction parameters from the fraction's current math style,
  // not from the smaller numerator/denominator contexts. Its rule thickness
  // follows the current extension font. Keep upstream layout for every other
  // engine; scriptscript num2 comes from CMEX/CM fontdimen measurements.
  // XeLaTeX also marks the verified scientific-math path with lineaeXeFractions.
  replaceOnce('i=r.metrics,n=new B',
    'i=r.metrics,q=r.getRegister("lineaeXeFractions")===1||r.getRegister("lineaeMathPt"),n=new B');
  replaceOnce('l=this.hasBarLine?i.defaultRuleThickness:0',
    'l=this.hasBarLine?(q&&!r.getRegister("lineaeUnicodeMath")?lineaeRule(r):q?0.04/r.effectiveFontSize:i.defaultRuleThickness):0');
  replaceOnce('c=n.metrics.num1','c=(q?r:n).metrics.num1');
  replaceOnce('m=a.metrics.denom1','m=(q?r:a).metrics.denom1');
  replaceOnce('c=n.metrics.num2','c=q&&r.mathstyle.sizeDelta===-4?0.387464:(q?r:n).metrics.num2');
  replaceOnce('m=a.metrics.denom2','m=(q?r:a).metrics.denom2');
  replaceOnce('c=n.metrics.num3','c=(q?r:n).metrics.num3');
  // Null delimiters are fixed dimensions (normally 1.2pt), even in a
  // scriptscript fraction. MathLive writes explicit widths in the local em.
  replaceOnce('r.width=t.getRegisterAsEm("nulldelimiterspace")',
    'r.width=t.getRegisterAsEm("nulldelimiterspace")/(t.getRegister("lineaeMathPt")&&t.isTight&&!t.getRegister("lineaeUnicodeMath")?t.effectiveFontSize:1)');
  // The editor passes its own register map. Restore TeX's 5pt half-gap
  // at the array renderer, where the column format can still override it.
  replaceOnce('function Ya(t){return op.includes(t)}',
    'function Ya(t){return op.includes(t)}function lineaeArrayLength(context,name,defaultPt){'+
    'const pt=context.getRegister("lineaeMathPt");if(!pt)return context.getRegisterAsEm(name);'+
    'const value=context.getRegisterAsDimension(name);if(value?.unit==="em")return value.dimension;'+
    'return (value?Wa(value)*Pt:defaultPt)/pt}');
  replaceOnce('n=r.getRegisterAsEm("arraycolsep")','n=lineaeArrayLength(r,"arraycolsep",5)');
  // AMS aligned uses a baseline strut and opens up both interline skips by
  // \jot. If the ink exceeds the baseline interval, TeX uses \lineskip.
  // The empty ordinary box is the implicit {} before each right-hand cell.
  replaceOnce('let l=a*C0,c=.7*l,u=.3*l,m=0,d=[],h=0,f=this._rows.length;',
    'const pt=r.getRegister("lineaeMathPt"),aligned=pt&&this.environmentName==="aligned";'+
    'const baseline=aligned?(pt===10.95?13.6/pt:pt===12?14.5/pt:C0):C0;'+
    'let l=aligned?baseline:a*C0,c=.7*l,u=.3*l,m=0,d=[],h=0,f=this._rows.length;');
  replaceOnce('parent:r,mathstyle:this.mathstyleName},this.style),Be=c/ye.scalingFactor',
    'parent:r,mathstyle:aligned?"displaystyle":this.mathstyleName},this.style),Be=c/ye.scalingFactor');
  replaceOnce('At=Math.max(At,fr.depth),Be=Math.max(Be,fr.height),ue.cells.push(fr)',
    'if(aligned&&ue.cells.length%2&&fr.children)fr.children.unshift(new M(null,{type:"ord"}));'+
    'At=Math.max(At,fr.depth),Be=Math.max(Be,fr.height),ue.cells.push(fr)');
  replaceOnce('Se>0&&(Se+=u,At=Math.max(At,Se),Se=0),X<f-1&&!Ya(this.environmentName)&&this.environmentName!=="cases"&&this.environmentName!=="array"&&(At+=r.getRegisterAsEm("jot")),',
    'if(aligned){if(X>0)m+=lineaeArrayLength(r,"jot",3)+(d[X-1].depth+Be>baseline+1e-5?1/pt:0);}'+
    'else{if(Se>0){At=Math.max(At,Se+u);Se=0;}'+
    'if(X<f-1&&!Ya(this.environmentName)&&this.environmentName!=="cases"&&this.environmentName!=="array")At+=r.getRegisterAsEm("jot");}');
  replaceOnce('x.push(es(X.gap))','x.push(es(aligned&&X.gap===.25?0:X.gap))');
  // An authored \left...\right is an inner atom even after an operator.
  // Keep the existing tight spacing for MathLive's smart and \mleft fences.
  replaceOnce('c&&(!l&&c.isFunction&&(l=!0),!l&&c.type==="subsup"',
    'c&&(!e.getRegister("lineaeMathPt")||this.variant!=="left...right")&&'+
    '(!l&&c.isFunction&&(l=!0),!l&&c.type==="subsup"');
  // Hand off the latest shaped ink when the paper has to read geometry
  // before the field's scheduled animation frame. Share the upstream paint
  // callback, including its bounds cache and ResizeObserver bookkeeping.
  const paint='it(t)&&t.dirty&&(t.atomBoundsCache=new Map,vt(t,e),t.resizeObserver.observe(t.field),t.resizeObserverStarted=!0)';
  replaceOnce('requestAnimationFrame(()=>{'+paint+'})',
    'requestAnimationFrame(()=>lineaeFlushMathPaint(t,e))');
  replaceOnce('function vt(t,e){','function lineaeFlushMathPaint(t,e){'+paint+'}function vt(t,e){');
  // These values belong to the renderer. Applying them through _setOptions
  // could reparse a live field and replace its selection or undo state.
  replaceOnce('from:g(p({},t.context),{atomIdsSettings:',
    'from:g(p({},t.context),{registers:{...t.context.registers,...t.host?.lineaeTypesettingRegisters},atomIdsSettings:');
  const info='getElementInfo(r){return Xa(this._mathfield,r)}';
  replaceOnce(info,'get lineaeXeAlphabetRendering(){return true}'+
    'setLineaeTypesettingRegisters(registers){this.lineaeTypesettingRegisters=registers;J(this._mathfield,{interactive:true})}'+
    'flushPendingLayout(){if(this._mathfield)lineaeFlushMathPaint(this._mathfield,{interactive:true})}'+info);
  // An independently verified XeLaTeX alphabet face supplies both the ink
  // and box metrics. Keep MathLive's atom class, selection and serialization.
  const spacing='a.right=a.italic,this.bind(e,a),this.caret&&!this.superscript';
  replaceOnce(spacing,'(lineaeApplyAlphabet(this,e,a)||lineaeApplyOpenTypeGlyph(this,e,a)||lineaeSetAlphabetItalic(this,e,a)),this.bind(e,a),this.caret&&!this.superscript');
  const measureBox='function gf(t,e){';
  replaceOnce(measureBox,`function lineaePaintMathGlyph(box,face,glyph){
    box.value=glyph.text??"";
    box.depth=glyph.depth;box.height=glyph.height;box.italic=glyph.italic;box._width=glyph.width;box.skew=0;
    box.setStyle("font-family",JSON.stringify(face.family));box.setStyle("font-style","normal");box.setStyle("font-weight","normal");
    if(glyph.path){
      const height=glyph.height+glyph.depth;
      box.lineaeGlyphSvg='<svg aria-hidden="true" style="width:'+glyph.width+'em;height:'+height+'em;vertical-align:'+(-glyph.depth)+'em;overflow:visible" '+
        'viewBox="0 '+(-glyph.height)+' '+glyph.width+' '+height+'"><path fill="currentColor" d="'+glyph.path+'"/></svg>';
    }
    return true;
  }
  function lineaeApplyOpenTypeGlyph(atom,context,box){
    const face=context.getRegister("lineaeLatinModernMath");
    if(!face||atom.mode!=="math"||atom.type==="placeholder"||!box.value||[...box.value].length!==1||/[<>&]/.test(box.value))return false;
    const variant=atom.style.variant;
    let symbol=box.value;
    if(variant==="calligraphic"||variant==="script"||variant==="double-struck"){
      symbol=Dn(symbol,variant==="calligraphic"?"script":variant,atom.style.variantStyle)??symbol;
    }else if(box.classes.includes("ML__mathit")){
      const code=symbol.codePointAt(0);
      symbol=code>=0x3b1&&code<=0x3c9?String.fromCodePoint(0x1d6fc+code-0x3b1):Dn(symbol,undefined,"italic")??symbol;
    }else if(variant&&variant!=="main"&&variant!=="normal"&&variant!=="ams")return false;
    const script=context.mathstyle.sizeDelta===-3?1:context.mathstyle.sizeDelta===-4?2:0;
    const glyph=face.glyph(symbol,script);
    if(!glyph)return false;
    const scripts=atom.parent?atom.rightSibling:null;
    if(!atom.subscript&&!(scripts?.type==="subsup"&&scripts.subscript))box.right=glyph.italic;
    return lineaePaintMathGlyph(box,face,glyph);
  }
  function lineaeApplyOpenTypeOperator(atom,context,box,display){
    const face=context.getRegister("lineaeLatinModernMath");
    if(!face)return false;
    const glyph=display?face.verticalGlyph(atom.value,face.displayOperatorHeight):face.glyph(atom.value);
    return glyph?lineaePaintMathGlyph(box,face,glyph):false;
  }
  function lineaeSetAlphabetItalic(atom,context,box){
    const pt=context.getRegister("lineaeMathPt");
    if(pt&&!context.getRegister("lineaeUnicodeMath")){
      // The bundled Computer Modern fonts expose these glyphs through the
      // older cmap entries. Keep the author's atom and use the script face.
      if(box.value==="Ω")box.value="Ω";
      if(box.value==="∣"&&context.mathstyle.sizeDelta===-3){
        const script=pt<10.95?7:8;
        box.value="|";
        box._width=.339*(script===7?1:.9076);
        box.setStyle("font-family",'"Lineae Symbol '+script+'"');
        box.setStyle("font-style","normal");
      }
    }
    const font=context.getRegister("lineaeXeAlphabet");
    if(!font?.nested&&!font?.adjacent&&!font?.mixed){box.right=box.italic;return;}
    const scripts=font.nested&&atom.parent?atom.rightSibling:null;
    const italic=scripts?.type==="subsup"&&scripts.subscript&&!scripts.superscript?0:box.italic;
    box.setStyle("margin-right",italic+"em");
  }
  function lineaeApplyAlphabet(atom,context,box){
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
  replaceOnce('let e=(c=this.value)!=null?c:"";if(this.children)',
    'let e=this.lineaeGlyphSvg??this.value??"";if(this.children)');
  replaceOnce('let a;ip.has(e)?a=qf:rp.has(e)?a=Wf:a=Hf;',
    'const face=n.getRegister("lineaeLatinModernMath");'+
    'if(face&&!n.isTight){const code=Za(e);const glyph=Number.isInteger(code)&&face.verticalGlyph(String.fromCodePoint(code),r);if(glyph){'+
    'const box=new M(null,{type:t,classes:o?.classes,isSelected:o?.isSelected,style:o?.style});'+
    'lineaePaintMathGlyph(box,face,glyph);'+
    'if(i)box.setTop((box.height-box.depth)/2-face.axisHeight);return box.wrap(n);}}'+
    'let a;ip.has(e)?a=qf:rp.has(e)?a=Wf:a=Hf;');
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
    'const exactSpace=alphabet?.nested||alphabet?.operatorLimits;' +
    'let d=exactSpace ? .5/Pt/e.effectiveFontSize+"em" : face&&lua ? face.scriptSpace : .5/(e.getRegister("lineaeMathPt")||Pt)/e.effectiveFontSize,h=null');
  // XeTeX leaves the subscript at the uncorrected advance and shifts only
  // the superscript when both attach to a slanted character.
  replaceOnce('o.height=n.height,o.depth=n.depth,this.attachSupsub(e,{base:o,isCharacterBox:i.isCharacterBox(),type:"ignore"})',
    'o.height=n.height,o.depth=n.depth,' +
    'e.getRegister("lineaeXeAlphabet")?.sideScripts&&(o.italic=n.italic),' +
    'this.attachSupsub(e,{base:o,isCharacterBox:i.isCharacterBox(),type:"ignore"})');
  replaceOnce('individualShift:[{box:s,shift:u,marginLeft:v},{box:a,shift:-c}]',
    'individualShift:[{box:s,shift:u,marginLeft:v,marginRight:d},' +
    '{box:a,shift:-c,marginLeft:alphabet?.sideScripts?i.italic:undefined,marginRight:d}]');
  const operatorCenter='i.right=i.italic;let n=(i.height-i.depth)/2-Pe*e.scalingFactor,o=i.italic;i.setTop(n);let a=i;';
  // In classic amsmath, multiple integrals repeat the ordinary integral
  // with net -6mu (display) or -3mu (text) between signs. Keep one atom
  // and attach limits to the composed operator through the original path.
  replaceOnce('i=new M(this.value,{fontFamily:r?"Size2-Regular":"Size1-Regular",classes:"ML__op-symbol "+',
    'count=e.getRegister("lineaeMathPt")&&!e.getRegister("lineaeUnicodeMath")&&!e.getRegister("lineaeXeAlphabet")'+
    '?{"∬":2,"∭":3}[this.value]:0,makeIntegral=()=>new M(count?"∫":this.value,{fontFamily:r?"Size2-Regular":"Size1-Regular",classes:"ML__op-symbol "+');
  replaceOnce(operatorCenter,'const exact=lineaeOverprintedOperator(this,e,i)||lineaeApplyAlphabet(this,e,i)||lineaeApplyOpenTypeOperator(this,e,i,r);' +
    'if(!exact)i.right=i.italic;let n=exact?0:(i.height-i.depth)/2-Pe*e.scalingFactor,o=i.italic;if(!exact)i.setTop(n);let a=i;');
  replaceOnce('if(!i)return null;const exact=lineaeOverprintedOperator(this,e,i)',
    'let i=makeIntegral();if(!i)return null;let prefix;if(count){'+
    'const kern=r?-6/18:-3/18,italic=i.italic,parts=[];'+
    'const adjacent=(this.superscript||this.subscript)&&this.subsupPlacement!=="over-under"&&'+
    '!(this.subsupPlacement==="auto"&&r);'+
    'for(let index=1;index<count;index++){const sign=makeIntegral();sign.type="ignore";sign.right=italic+kern;'+
    'if(adjacent)sign.setTop((sign.height-sign.depth)/2-Pe*e.scalingFactor);parts.push(sign)}'+
    'if(adjacent)prefix=parts;else{const terminal=i;terminal.type="ignore";'+
    'i=new M([...parts,terminal],{type:"op"});i.italic=italic;'+
    'i._width=terminal.width*count+(count-1)*(italic+kern);}'+
    '}const exact=lineaeOverprintedOperator(this,e,i)');
  replaceOnce('return new M(this.bind(e,a),{type:"op",caret:this.caret,isSelected:this.isSelected,classes:"ML__op-group"}).wrap(e)',
    'if(prefix)a=new M([...prefix,a],{type:i.type});'+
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
  replaceOnce('Math.round(this.width*1e5)/1e5}em',
    '(this.lineaeExactSpacing?this.width:Math.round(this.width*1e5)/1e5)}em');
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
  execFileSync(process.execPath,['--check',file]);
  cpSync(runtime,output,{recursive:true});
} finally {
  rmSync(temporary,{recursive:true,force:true});
}
