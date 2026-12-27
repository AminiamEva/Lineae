import {layoutScale} from '../typesetting/layout-geometry.js';

// A whole document can mount thousands of MathLive fields in one synchronous
// transaction. Its connected callbacks read styles after writing each shadow
// tree. Lay out the new fields together before the browser can paint.
const mountingFields = new WeakMap();
export function mountDocumentFormulas(editor, replaceDocument) {
  if (mountingFields.has(editor)) return replaceDocument();
  const fields = [];
  mountingFields.set(editor, fields);
  try {
    return replaceDocument();
  } finally {
    mountingFields.delete(editor);
    for (const field of fields) field.style.removeProperty('display');
  }
}

function pointerScale() {
  const page = this.closest('.document-page');
  const zoom = Number(page?.style.zoom) || 1;
  return zoom !== 1 && Math.abs(layoutScale(page) - 1) < .001 ? zoom : 1;
}

export function createFormulaField(editor) {
  const field = document.createElement('math-field');
  field.lineaePointerScale = pointerScale;
  const fields = mountingFields.get(editor);
  if (fields) {
    field.style.display = 'none';
    fields.push(field);
  }
  return field;
}

// The standard article classes in XeTeX and LuaTeX both select Computer
// Modern for math. Choose a design size once per document, including the
// script boxes MathLive builds outside a sub/sup stack (limits, fractions).
function computerModern(size) {
  const text = size === 12 ? 12 : 10, script = size < 11 ? 7 : 8;
  return `
    /* Keep fractional advances on Linux even at small script sizes.
       MathLive resets text-rendering on the inner formula, below the host. */
    .ML__latex { text-rendering:geometricPrecision; }
    .ML__mathit { font-family:"Lineae Math Italic ${text}","Lineae Symbol 10","KaTeX_Math"; }
    .ML__cmr { font-family:"Lineae Roman ${text}","Lineae Symbol 10","Lineae Extension 10","KaTeX_Main"; }
    .lineae-script .ML__mathit { font-family:"Lineae Math Italic ${script}","Lineae Symbol ${script}","KaTeX_Math"; }
    .lineae-script .ML__cmr { font-family:"Lineae Roman ${script}","Lineae Symbol ${script}","KaTeX_Main"; }
    .lineae-scriptscript .ML__cmr { font-family:"Latin Modern Roman ${size<11?5:6}","KaTeX_Main"; }
    /* Keep the rule flush to the KaTeX sign at its script-font advance. */
    .lineae-script .ML__sqrt-sign > .ML__small-delim:not([style]) {
      display:inline-block; transform-origin:left center;
      transform:scaleX(${size<11?1.1262:1.0625});
      margin-right:${size<11 ? .10516 : .05209}em;
    }
    .ML__frac-line { min-height:0; }
    .ML__frac-line:after { min-height:.04em; margin-top:-.04em; }
    /* KaTeX Size4 stacks separate glyphs for tall radicals. Subpixel
       rounding can split both their joins and the cap from the bar.
       Keep the foot and draw its .702–.742em stem as one continuous rule. */
    .ML__sqrt-sign > .ML__delim-mult .ML__vlist > span:not(:first-child) { visibility:hidden; }
    .ML__sqrt-sign:has(> .ML__delim-mult)::before {
      content:""; position:absolute; left:.702em; top:-.04em; bottom:1.7em;
      width:.04em; background:currentColor;
    }
    .ML__sqrt-sign:has(> .ML__delim-mult) + .ML__vlist-t > .ML__vlist-r > .ML__vlist > span > .ML__sqrt-line:before {
      margin-left:-.354em; /* 1.056em advance minus .702em */
    }
    .ML__sqrt-line { height:.04em; }
    .ML__sqrt-line:before { min-height:.04em; margin-top:-.04em; }
  `;
}
const commonFieldStyle = `
  /* Chromium needs a nonempty editable box to deliver printable input.
     MathLive clips the keyboard sink so these dimensions do not paint. */
  .ML__keyboard-sink { min-width:1px; min-height:1px; }
  /* Script containers use a tall zero-height strut. Chromium hit-tests that
     empty area, so a superscript can cover the formula on the previous line.
     Keep the painted glyphs clickable, but not the empty script box. */
  .ML__msubsup > span, .ML__pstrut { pointer-events:none; }
  .ML__msubsup > span .ML__mathit, .ML__msubsup > span .ML__cmr { pointer-events:auto; }
  .ML__focused .ML__focusedPromptBox { outline:1px solid currentColor; }
  .ML__text { font-family: inherit; }
  /* The fallback square protrudes above a fraction or radical in WebKit.
     Match MathLive's .7em ascent and .2em depth with a bounded outline. */
  .lineae-placeholder {
    display:inline-block; width:.8em; height:.9em; vertical-align:-.2em;
    overflow:hidden; text-indent:2em; box-sizing:border-box;
    border:1px solid currentColor; border-radius:.08em;
  }
  /* The negative kern for a digit would pull the check stroke through a
     placeholder or the radicand of a nested index. */
  .ML__sqrt-index:has(.ML__sqrt-sign, .lineae-placeholder) { margin-right:0; }
  .ML__sqrt-index .lineae-placeholder { height:.75em; }
  /* Keep a reopened empty root clickable without adding a source atom. */
  .lineae-empty-radicand { position:relative; }
  :host([data-lineae-editing]) .lineae-empty-radicand::before {
    content:""; position:absolute; inset:auto 0 -.2em; height:.9em;
    border:1px solid currentColor; border-radius:.08em; box-sizing:border-box;
    pointer-events:none; opacity:.55;
  }
  .lineae-face-rsfs, .lineae-face-rsfs * { font-family:"Lineae Script Ten" !important; }
  .lineae-face-dutch, .lineae-face-dutch * { font-family:"Lineae Script Round Regular" !important; }
  .lineae-face-dutch-bold, .lineae-face-dutch-bold * { font-family:"Lineae Script Round Bold" !important; }
  .lineae-face-dsrom, .lineae-face-dsrom * { font-family:"Lineae Double Struck Roman Ten" !important; }
  .lineae-scaleobj { font-size:calc(1em * var(--lineae-scaleobj)); }
  .lineae-scaleto { font-size:calc(1em * var(--lineae-scaleto)); }
  .lineae-hstretch { display:inline-block; font-size:calc(1em * var(--lineae-hstretch)); transform:scaleY(calc(1 / var(--lineae-hstretch))); }
  .lineae-vstretch { display:inline-block; transform:scaleY(var(--lineae-vstretch)); }
  .lineae-stretchto { display:inline-block; transform:scaleY(var(--lineae-stretchto)); }
  .lineae-overbracket, .lineae-underbracket { display:inline-block; position:relative; padding-block:.12em; }
  .lineae-overbracket::before, .lineae-underbracket::after {
    content:""; position:absolute; inset-inline:0; height:.12em; border-inline:.06em solid currentColor;
  }
  .lineae-overbracket::before { top:0; border-top:.06em solid currentColor; }
  .lineae-underbracket::after { bottom:0; border-bottom:.06em solid currentColor; }
  .lineae-phase { position:relative; display:inline-block; padding-inline:.45em .08em; }
  .lineae-phase::before {
    content:""; position:absolute; inset:0 0 0 .28em; transform:skewX(-25deg);
    border-bottom:.05em solid currentColor; border-left:.05em solid currentColor;
  }
  .lineae-pmb { text-shadow:.025em 0,.05em 0,.025em -.025em; }
  .lineae-math-larger { font-size:1.2em; }
  .lineae-math-smaller { font-size:.9em; }
  .lineae-math-italic { font-style:italic; }
  .lineae-math-clap .ML__rlap > .ML__inner { transform:translateX(-50%); }
  [data-lineae-script-gap] { margin-right:0 !important; }
  [data-lineae-script-sup] { margin-left:var(--lineae-script-gap) !important; }
  .ML__is-inline, .ML__container, .ML__content { text-indent: 0; }
  .ML__content { padding-left: 0 !important; padding-right: 0 !important; }
  /* MathLive adds a 1-2px scroll range around the baseline; on Windows that
     turns into a visible native scrollbar under an inline formula. */
  .ML__content { overflow: visible !important; scrollbar-width: none; }
  .ML__content::-webkit-scrollbar { display: none; }
  /* Matrix fractions use text/script style. A 1px paint floor exceeds the
     rule thickness used by their layout and consumes the numerator/radical gap. */
  .ML__mtable .ML__frac-line { min-height:0; }
  .ML__mtable .ML__frac-line:after { min-height:.04em; margin-top:-.04em; }
  .ML__mtable .ML__sqrt-line:before { min-height:.04em; margin-top:-.04em; }
  :host([data-lineae-editing]) [data-lineae-integrand] { background:var(--lineae-hover); border-radius:.15em; }
  /* MathLive can emit the empty cell's first atom and caret twice. */
  :host([data-empty-matrix-cell]) .ML__mtable .ML__caret ~ .ML__caret { display:none; }
  :host([data-empty-matrix-cell]) .ML__mtable .ML__caret { position:relative; width:.8em; }
  :host([data-empty-matrix-cell]) .ML__mtable .ML__caret::after {
    content:""; position:absolute; inset:-.7em auto auto 0; width:.8em; height:.8em;
    box-sizing:border-box; margin:0; animation:none;
    border:1px solid currentColor; border-radius:.16em;
    opacity:.45; pointer-events:none;
  }
  .delimiter-ghost { display:inline-flex; gap:.1em; pointer-events:none; vertical-align:baseline; }
  .delimiter-ghost-slot { position:relative; display:inline-flex; justify-content:center; align-items:center; width:.65em;
    height:1em; border-radius:.15em; line-height:1; color:inherit; background:var(--lineae-control); }
  .delimiter-ghost-slot + .delimiter-ghost-slot { background:var(--lineae-hover); }
  .delimiter-ghost-slot.is-active { background:var(--lineae-selected); box-shadow:inset 0 0 0 1px var(--lineae-focus); }
  .delimiter-ghost-slot.is-active::after { content:""; position:absolute; left:50%; top:12%; bottom:12%; width:1.5px;
    border-radius:1px; background:currentColor; translate:-50% 0; animation:delimiter-caret-blink .9s steps(1) infinite; }
  @keyframes delimiter-caret-blink { 0%,49% { opacity:1; } 50%,100% { opacity:0; } }
  :host([data-lineae-editing]) :is(.ML__mathbf, .ML__mathbfit, .ML__bb, .ML__cal, .ML__frak, .ML__script, .ML__sans, .ML__tt) {
    background: var(--lineae-hover);
    border-radius: 2px;
  }
  :host([data-lineae-editing]) .ML__mediumspace {
    background: var(--lineae-selected);
    border-radius: 2px;
    box-shadow: 0 0 0 1px var(--lineae-selected-edge) inset;
  }
`;
function fieldRules(engine, size) {
  if(engine!=='xelatex' && engine!=='lualatex')return commonFieldStyle;
  return commonFieldStyle + computerModern(size);
}

// TeX appends the italic correction to an ordinary atom before a superscript
// only; a subscript starts at the atom's advance width (TeXbook Rule 18).
// MathLive puts the base's italic estimate in front of every script stack, so
// cancel it for subscripts and hand it to the superscript when one is present.
// Operators keep MathLive's placement: TeX shifts an operator's subscript the
// other way, which is outside this correction.
function measureScriptSpacing(root, writes) {
  for (const stack of root.querySelectorAll('.ML__msubsup')) {
    const base = stack.previousElementSibling;
    if (!base || base.classList.contains('ML__op-symbol')) continue;
    const hasSubscript = stack.firstElementChild?.classList.contains('ML__vlist-t2');
    let gap = base.dataset.lineaeScriptGap;
    if (!hasSubscript) {
      if (gap === undefined) continue;
      writes.push(() => { delete base.dataset.lineaeScriptGap; });
      continue;
    }
    if (gap === undefined) {
      // MathLive writes the italic correction in the base's own em units.
      // Ordinary italic and roman glyphs inherit the size of the stack. Keep
      // that unit so zoom and nested scripts scale without a layout read.
      const ordinary = base.className === 'ML__mathit' || base.className === 'ML__cmr';
      gap = ordinary && !base.style.fontSize ? base.style.marginRight : getComputedStyle(base).marginRight;
      if (!(Number.parseFloat(gap) > 0)) continue;
      writes.push(() => { base.dataset.lineaeScriptGap = gap; });
    }
    const cell = stack.firstElementChild?.firstElementChild?.firstElementChild;
    if (!cell?.classList.contains('ML__vlist')) continue;
    const scripts = cell ? [...cell.children] : [];
    if (scripts.length < 2 || scripts.some(script => script.hasAttribute('data-lineae-script-sup'))) continue;
    // These siblings share the same strut and font size. MathLive has
    // already placed each one at an explicit em offset within this vlist.
    const explicitOffsets = scripts.every(script => /^-?[\d.]+em$/.test(script.style.top));
    const top = explicitOffsets ? script => parseFloat(script.style.top) : script => script.getBoundingClientRect().top;
    const superscript = scripts.reduce((upper, script) => top(script) < top(upper) ? script : upper);
    if (superscript) writes.push(() => {
      superscript.dataset.lineaeScriptSup = '';
      superscript.style.setProperty('--lineae-script-gap', gap);
    });
  }
}

// Mount and shadow mutations for a whole manuscript can arrive in one turn.
// Read all script/line metrics against the same layout before changing any of
// them. A single-field edit still settles before the browser paints.
const pending = new Map();
const ALIGNMENT_ENVIRONMENT = /\\(?:begin|end)\{(?:align|alignat|flalign|gather|multline|aligned|alignedat|gathered|split)\*?\}/;
function alignmentEnvironment(field) {
  const latex = field.closest('.math-display')?.dataset.latex ?? field.value ?? '';
  return ALIGNMENT_ENVIRONMENT.test(latex);
}
function scheduleMetrics(field, matchLineHeight = false) {
  if (!pending.size) queueMicrotask(flushMetrics);
  pending.set(field, matchLineHeight || pending.get(field) || false);
}
function flushMetrics() {
  const writes = [];
  for (const [field, matchLineHeight] of pending) {
    if (!field.isConnected || !field.shadowRoot) continue;
    if ((matchLineHeight || field.closest('.math-display')) && field._mathfield) {
      const style = getComputedStyle(field);
      const size = parseFloat(style.fontSize), height = parseFloat(style.lineHeight);
      if (size > 0 && height > 0) {
        const baseline = height / size;
        if (field.registers.baselineSkip !== baseline) writes.push(() => { field.registers.baselineSkip = baseline; });
        if (alignmentEnvironment(field)) {
          const stretch = (height + 3 * 96 / 72.27) / height;
          if (field.registers.arraystretch !== stretch) writes.push(() => { field.registers.arraystretch = stretch; });
        }
      }
    }
    measureScriptSpacing(field.shadowRoot, writes);
  }
  pending.clear();
  for (const apply of writes) apply();
}

// A math-field keeps its shadow root across detach/reattach, but re-mounting
// rebuilds the rendered content. The style survives; the observer does not, so
// every mount has to re-establish watching before the pass can run again.
const scriptObservers = new WeakMap();
const unmountWired = new WeakSet();

function watchScriptSpacing(field) {
  const root = field.shadowRoot;
  if (!root || scriptObservers.has(root)) return;
  const observer = new MutationObserver(() => scheduleMetrics(field));
  observer.observe(root, { childList: true, subtree: true });
  scriptObservers.set(root, observer);
  if (!unmountWired.has(field)) {
    unmountWired.add(field);
    field.addEventListener('unmount', () => {
      previousRegisters.delete(field);
      const currentRoot = field.shadowRoot;
      if (!currentRoot) return;
      scriptObservers.get(currentRoot)?.disconnect();
      scriptObservers.delete(currentRoot);
      pending.delete(field);
    });
  }
}

const editorStyles = new WeakMap();
const installedStyle = new WeakMap();
const previousRegisters = new WeakMap();

function syncFormulaRegisters(field, engine, size) {
  if (!field._mathfield) return;
  if (engine==='xelatex' || engine==='lualatex') {
    const pt=size===11?10.95:size;
    if (previousRegisters.has(field) && field.registers.lineaeMathPt===pt) return;
    const registers=previousRegisters.get(field)??field._getOption('registers');
    previousRegisters.set(field,registers);
    field._setOptions({registers:{
      ...registers,
      lineaeMathPt:pt,
      nulldelimiterspace:{dimension:12/pt,unit:'pt'},
      fboxsep:registers?.fboxsep??{dimension:3},
      fboxrule:registers?.fboxrule??{dimension:.4},
      thinmuskip:{glue:{dimension:3,unit:'mu'}},
      medmuskip:{glue:{dimension:4,unit:'mu'}},
      thickmuskip:{glue:{dimension:5,unit:'mu'}},
    }});
  } else if (previousRegisters.has(field)) {
    field._setOptions({registers:previousRegisters.get(field)});
    previousRegisters.delete(field);
  }
}

// Share rules across the editor, without :host-context ancestor checks in
// each shadow root. Reconfigure mounted fields when the class size changes.
export function setFormulaProfile(owner,engine,size=Number(owner.dataset.mathSize)||10) {
  if(owner.dataset.paragraphProfile===engine && Number(owner.dataset.mathSize)===size)return;
  owner.dataset.paragraphProfile=engine;
  owner.dataset.mathSize=String(size);
  const style=fieldRules(engine,size);
  const sheet=editorStyles.get(owner);
  if(sheet)sheet.replaceSync(style);
  for(const field of owner.querySelectorAll('math-field')){
    syncFormulaRegisters(field,engine,size);
    if(!sheet){
      const fallback=field.shadowRoot?.querySelector('style[data-lineae-field]');
      if(fallback)fallback.textContent=style;
    }
  }
}
export function installMathFieldStyle(field, {matchLineHeight = false, profileOwner} = {}) {
  const root = field.shadowRoot;
  if (!root) return;
  const doc = field.ownerDocument, Sheet = doc.defaultView?.CSSStyleSheet;
  const owner=profileOwner??field.closest('[data-paragraph-profile],.ProseMirror')??doc;
  const engine=owner.dataset?.paragraphProfile, size=Number(owner.dataset?.mathSize)||10;
  syncFormulaRegisters(field,engine,size);
  if ('adoptedStyleSheets' in root && Sheet?.prototype.replaceSync) {
    let sharedStyle = editorStyles.get(owner);
    if (!sharedStyle) {
      sharedStyle = new Sheet();
      sharedStyle.replaceSync(fieldRules(engine,size));
      editorStyles.set(owner, sharedStyle);
    }
    if (installedStyle.get(root)!==sharedStyle) {
      const previous=installedStyle.get(root);
      if(previous)root.adoptedStyleSheets=root.adoptedStyleSheets.filter(s=>s!==previous);
      if(!root.adoptedStyleSheets.includes(sharedStyle))root.adoptedStyleSheets.push(sharedStyle);
      installedStyle.set(root,sharedStyle);
    }
  } else {
    let style=root.querySelector('style[data-lineae-field]');
    if(!style){
      style=doc.createElement('style');
      style.dataset.lineaeField='';
      root.append(style);
    }
    const rules=fieldRules(engine,size);
    if(style.textContent!==rules)style.textContent=rules;
  }
  watchScriptSpacing(field);
  scheduleMetrics(field, matchLineHeight);
}
