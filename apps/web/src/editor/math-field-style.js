// MathLive renders inside a shadow root, so the XeLaTeX Computer Modern faces
// must be installed in each field rather than inherited from the page.
export const mathFieldStyle = `
  :host-context([data-paragraph-profile="xelatex"]) .ML__mathit { font-family:"Lineae Math Italic 12","Latin Modern Math"; }
  :host-context([data-paragraph-profile="xelatex"]) .ML__cmr { font-family:"Lineae Roman 12","Latin Modern Roman 12 ASCII","Latin Modern Math"; }
  :host-context([data-paragraph-profile="xelatex"]) .ML__msubsup span[style*="font-size: 70%"] { font-size:66.666667%!important; }
  :host-context([data-paragraph-profile="xelatex"]) .ML__msubsup span[style*="font-size: 70%"] .ML__mathit { font-family:"Lineae Math Italic 8","Latin Modern Math"; }
  :host-context([data-paragraph-profile="xelatex"]) .ML__msubsup span[style*="font-size: 70%"] .ML__cmr { font-family:"Lineae Roman 8","Latin Modern Roman 12 ASCII","Latin Modern Math"; }
  /* TeX draws fraction and radical rules at \defaultrulethickness = 0.4pt at
     the 10pt design size (0.04em, i.e. 0.48pt at 12pt). MathLive clamps them
     to a 1px minimum, which renders the bars clearly too heavy. */
  :host-context([data-paragraph-profile="xelatex"]) .ML__frac-line { min-height:0; }
  :host-context([data-paragraph-profile="xelatex"]) .ML__frac-line:after { min-height:.04em; margin-top:-.04em; }
  :host-context([data-paragraph-profile="xelatex"]) .ML__sqrt-line { height:.04em; }
  :host-context([data-paragraph-profile="xelatex"]) .ML__sqrt-line:before { min-height:.04em; margin-top:-.04em; }
  .ML__text { font-family: inherit; }
  .ML__is-inline, .ML__container, .ML__content { text-indent: 0; }
  .ML__content { padding-left: 0 !important; padding-right: 0 !important; }
  /* MathLive adds a 1-2px scroll range around the baseline; on Windows that
     turns into a visible native scrollbar under an inline formula. */
  .ML__content { overflow: visible !important; scrollbar-width: none; }
  .ML__content::-webkit-scrollbar { display: none; }
  :host([data-lineae-editing]) [data-lineae-integrand] { background:light-dark(#e9f4ed,#304a3b); border-radius:.15em; }
  :host([data-empty-matrix-cell]) .ML__caret { position:relative; }
  :host([data-empty-matrix-cell]) .ML__caret::after {
    content:""; position:absolute; left:50%; top:-.8em; width:.66em; height:1em;
    box-sizing:border-box; transform:translateX(-50%);
    border:1px solid currentColor; border-radius:.16em;
    opacity:.45; pointer-events:none;
  }
  .delimiter-ghost { display:inline-flex; gap:.1em; pointer-events:none; vertical-align:baseline; }
  .delimiter-ghost-slot { position:relative; display:inline-flex; justify-content:center; align-items:center; width:.65em;
    height:1em; border-radius:.15em; line-height:1; color:inherit; background:light-dark(#e8effa,#37445c); }
  .delimiter-ghost-slot + .delimiter-ghost-slot { background:light-dark(#efe9f7,#483b58); }
  .delimiter-ghost-slot.is-active { box-shadow:inset 0 0 0 1px #749bd0; }
  .delimiter-ghost-slot.is-active::after { content:""; position:absolute; left:50%; top:12%; bottom:12%; width:1.5px;
    border-radius:1px; background:#2f6fd0; translate:-50% 0; animation:delimiter-caret-blink .9s steps(1) infinite; }
  @keyframes delimiter-caret-blink { 0%,49% { opacity:1; } 50%,100% { opacity:0; } }
  :host([data-lineae-editing]) :is(.ML__mathbf, .ML__mathbfit, .ML__bb, .ML__cal, .ML__frak, .ML__script, .ML__sans, .ML__tt) {
    background: light-dark(rgba(77,124,179,.10), rgba(120,170,230,.18));
    border-radius: 2px;
  }
  :host([data-lineae-editing]) .ML__mediumspace {
    background: light-dark(#d9f2df,#2f5138);
    border-radius: 2px;
    box-shadow: 0 0 0 1px light-dark(#b7e3c2,#3f6b4b) inset;
  }
`;

export function installMathFieldStyle(field) {
  const root = field.shadowRoot;
  if (!root || root.querySelector('style[data-lineae-field]')) return;
  const style = document.createElement('style');
  style.dataset.lineaeField = '';
  style.textContent = mathFieldStyle;
  root.append(style);
}
