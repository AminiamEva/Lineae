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

export function createFormulaField(editor) {
  const field = document.createElement('math-field');
  const fields = mountingFields.get(editor);
  if (fields) {
    field.style.display = 'none';
    fields.push(field);
  }
  return field;
}

// MathLive renders inside a shadow root, so the XeLaTeX Computer Modern faces
// must be installed in each field rather than inherited from the page.
const xeFieldStyle = `
  :host-context([data-paragraph-profile="xelatex"]):host-context([data-class-size="12"]) .ML__mathit { font-family:"Lineae Math Italic 12","Latin Modern Math"; }
  :host-context([data-paragraph-profile="xelatex"]):host-context([data-class-size="12"]) .ML__cmr { font-family:"Lineae Roman 12","Latin Modern Roman 12 ASCII","Latin Modern Math"; }
  :host-context([data-paragraph-profile="xelatex"]):host-context([data-class-size="10"]) .ML__mathit { font-family:"Lineae Math Italic 10","Lineae Symbol 10","Lineae Extension 10","KaTeX_Math"; }
  :host-context([data-paragraph-profile="xelatex"]):host-context([data-class-size="10"]) .ML__cmr { font-family:"Lineae Roman 10","Lineae Symbol 10","Lineae Extension 10","KaTeX_Main"; }
  :host-context([data-paragraph-profile="xelatex"]):host-context([data-class-size="10"]) .ML__msubsup span[style*="font-size: 70%"] .ML__mathit { font-family:"Lineae Math Italic 7","Lineae Symbol 7","Lineae Math Italic 10"; }
  :host-context([data-paragraph-profile="xelatex"]):host-context([data-class-size="10"]) .ML__msubsup span[style*="font-size: 70%"] .ML__cmr { font-family:"Lineae Roman 7","Lineae Symbol 7","Lineae Roman 10"; }
  :host-context([data-paragraph-profile="xelatex"]):host-context([data-class-size="12"]) .ML__msubsup span[style*="font-size: 70%"] { font-size:66.666667%!important; }
  :host-context([data-paragraph-profile="xelatex"]):host-context([data-class-size="12"]) .ML__msubsup span[style*="font-size: 70%"] .ML__mathit { font-family:"Lineae Math Italic 8","Latin Modern Math"; }
  :host-context([data-paragraph-profile="xelatex"]):host-context([data-class-size="12"]) .ML__msubsup span[style*="font-size: 70%"] .ML__cmr { font-family:"Lineae Roman 8","Latin Modern Roman 12 ASCII","Latin Modern Math"; }
  /* TeX draws fraction and radical rules at \defaultrulethickness = 0.4pt at
     the 10pt design size (0.04em, i.e. 0.48pt at 12pt). MathLive clamps them
     to a 1px minimum, which renders the bars clearly too heavy. */
  :host-context([data-paragraph-profile="xelatex"]) .ML__frac-line { min-height:0; }
  :host-context([data-paragraph-profile="xelatex"]) .ML__frac-line:after { min-height:.04em; margin-top:-.04em; }
  :host-context([data-paragraph-profile="xelatex"]) .ML__sqrt-line { height:.04em; }
  :host-context([data-paragraph-profile="xelatex"]) .ML__sqrt-line:before { min-height:.04em; margin-top:-.04em; }
`;
const commonFieldStyle = `
  /* Chromium needs a nonempty editable box to deliver printable input.
     MathLive clips the keyboard sink so these dimensions do not paint. */
  .ML__keyboard-sink { min-width:1px; min-height:1px; }
  .ML__focused .ML__focusedPromptBox { outline:1px solid currentColor; }
  .ML__text { font-family: inherit; }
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
export const mathFieldStyle = xeFieldStyle + commonFieldStyle;
// MathLive switches from a 5/6 em radical to a full em at size 1.
// Lua's first display radical keeps the smaller advance. Preserve the
// taller sign and join its right edge to the fraction-width rule.
const luaFieldStyle = commonFieldStyle + `
  .ML__sqrt-sign:has(> .ML__delim-size1) {
    display:inline-block;
    transform-origin:left center;
    transform:scaleX(calc(5 / 6));
    margin-right:calc(-1em / 6);
  }
`;
const fieldRules=engine=>engine==='xelatex'?mathFieldStyle:engine==='lualatex'?luaFieldStyle:commonFieldStyle;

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
function scheduleMetrics(field, matchLineHeight = false) {
  if (!pending.size) queueMicrotask(flushMetrics);
  pending.set(field, matchLineHeight || pending.get(field) || false);
}
function flushMetrics() {
  const writes = [];
  for (const [field, matchLineHeight] of pending) {
    if (!field.isConnected || !field.shadowRoot) continue;
    if (matchLineHeight && field._mathfield) {
      const style = getComputedStyle(field);
      const size = parseFloat(style.fontSize), height = parseFloat(style.lineHeight);
      if (size > 0 && height > 0) {
        const baseline = height / size;
        if (field.registers.baselineSkip !== baseline) writes.push(() => { field.registers.baselineSkip = baseline; });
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

function syncFormulaRegisters(field, engine) {
  if (!field._mathfield) return;
  if (engine==='xelatex') {
    if (previousRegisters.has(field)) return;
    const registers=field._getOption('registers');
    previousRegisters.set(field,registers);
    field._setOptions({registers:{
      ...registers,
      lineaeXeFractions:1,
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

// All fields belonging to an editor share the same sheet. Installing the Xe
// ancestor selectors on a Lua manuscript would make ordinary page layout
// invalidate styles inside thousands of independent math shadow trees.
export function setFormulaProfile(owner,engine) {
  if(owner.dataset.paragraphProfile===engine)return;
  owner.dataset.paragraphProfile=engine;
  const style=fieldRules(engine);
  const sheet=editorStyles.get(owner);
  if(sheet)sheet.replaceSync(style);
  for(const field of owner.querySelectorAll('math-field')){
    syncFormulaRegisters(field,engine);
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
  const rules=fieldRules(owner.dataset?.paragraphProfile);
  syncFormulaRegisters(field,owner.dataset?.paragraphProfile);
  if ('adoptedStyleSheets' in root && Sheet?.prototype.replaceSync) {
    let sharedStyle = editorStyles.get(owner);
    if (!sharedStyle) {
      sharedStyle = new Sheet();
      sharedStyle.replaceSync(rules);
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
    if(style.textContent!==rules)style.textContent=rules;
  }
  watchScriptSpacing(field);
  scheduleMetrics(field, matchLineHeight);
}
