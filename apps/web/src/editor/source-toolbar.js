import { ribbonFlyoutFor } from '../ui/ribbon-groups.js';
import { changedFolioGroups, folioControl } from '../ui/folio-ribbon.mjs';
import { openTableSizePicker } from '../ui/table-size-picker.js';
import { openColorPalette, latexColorHex } from '../ui/color-palette.js';
import { toolbarSnippets, commandSnippets, environmentSnippet } from './latex-snippets.js';

export function installSourceToolbar({groups, source, rich, heading, getFolio, refs, graphicControls}) {
  let target = 'source';
  const disabled = new Map();
  const parked = new Map();
  const templates = {...toolbarSnippets,
    '▦':environmentSnippet('table'), figure:environmentSnippet('figure'),
    code:'\\texttt{${1}}', quote:environmentSnippet('quote'), hr:'\\hrule',
    toc:'\\tableofcontents', 'equation label':'\\label{eq:${1}}',
    'align*':environmentSnippet('align*'),
    'Code block':environmentSnippet('verbatim'), '代码块':environmentSnippet('verbatim'),
  };
  for (const [name,[template]] of Object.entries(commandSnippets)) templates[name] = template;
  for(const button of groups.math.querySelectorAll('[data-symbol-group]')){
    const name=button.dataset.sourceAction;
    templates[name]='\\'+name+'{}';
  }
  const key = control => control.dataset.sourceAction;
  const isSource = () => !source.hidden && (!source.split || target === 'source');
  function refresh(next,previous) {
    const subset=changedFolioGroups(next,previous);
    if(subset?.size===0)return;
    const active = isSource();
    const state = getFolio?.()?.state;
    if (!state && parked.size) {
      for (const [control,previous] of parked) {
        control.disabled = previous.disabled;
        if(previous.swatch!==undefined)control.querySelector('span').style.borderBottomColor=previous.swatch;
        if(previous.value!==undefined)control.value=previous.value;
        if(previous.checked!==undefined)control.checked=previous.checked;
        if (previous.pressed===null) control.removeAttribute('aria-pressed');
        else control.setAttribute('aria-pressed',previous.pressed);
        if (previous.unavailable) control.dataset.sourceUnavailable = 'true';
        if (control.id==='native-tex-export') control.hidden=previous.hidden;
      }
      parked.clear();
    }
    for (const [name, group] of Object.entries(groups)) {
      if (subset&&!subset.has(name))continue;
      if (!state && (name === 'files' || name === 'modules')) continue;
      group.inert = false;
      const controls = [...group.querySelectorAll('button,input,select')];
      const flyout = ribbonFlyoutFor(group);
      if (flyout) controls.push(...flyout.querySelectorAll('button,input,select'));
      for (const control of controls) {
        if (control.classList.contains('ribbon-group-toggle')) continue;
        if (state) {
          // The source workspace is only a save mirror. Its command set and
          // selection must never be used for the foreground paper.
          if (!parked.has(control)) {
            parked.set(control,{disabled:control.disabled,
              swatch:control.matches('.color-control')?control.querySelector('span')?.style.borderBottomColor:undefined,pressed:control.getAttribute('aria-pressed'),
              unavailable:control.dataset.sourceUnavailable,hidden:control.hidden,
              value:control.dataset.formatAttribute==='fontSize'||control.dataset.folioAction==='tableCaption'?control.value:undefined,
              checked:control.type==='checkbox'?control.checked:undefined});
            delete control.dataset.sourceUnavailable;
          }
          if(name==='image'){
            const capability=control.dataset.graphicCapability;
            const off=!state.graphic||!graphicControls?.has(control)||(capability&&!state.graphic[capability])||
              state.loading||state.composing||state.paperBlocked;
            if(control.disabled!==!!off)control.disabled=!!off;
            continue;
          }
          const action=folioControl(name,control,refs,state);
          if(action?.key==='colorPalette'){
            const glyph=control.querySelector('span');
            if(glyph)glyph.style.borderBottomColor=latexColorHex(state.color)||
              (/^#[0-9a-f]{6}$/i.test(state.color)?state.color:'currentColor');
          }
          const off=Boolean(!action||action.disabled);
          if(action?.display!==undefined&&control.value!==action.display&&
              !(action.key==='tableCaption'&&document.activeElement===control))control.value=action.display;
          if(action?.checked!==undefined&&control.checked!==action.checked)control.checked=action.checked;
          if (control.disabled!==off) control.disabled=off;
          if (control.id==='native-tex-export'&&control.hidden) control.hidden=false;
          if (action?.pressed!=null && control.getAttribute('aria-pressed')!==String(action.pressed))
            control.setAttribute('aria-pressed',String(action.pressed));
          continue;
        }
        const supported = name === 'layout' || control === heading || ['↶','↷','Find','查找'].includes(key(control)) || Object.hasOwn(templates,key(control));
        const preambleControl = ['title','author','short','cite'].includes(key(control));
        if ((active && !supported) || (!source.hidden && !active && preambleControl)) {
          if (!disabled.has(control)) disabled.set(control,control.disabled);
          control.disabled = true;
          control.dataset.sourceUnavailable = 'true';
        } else if (disabled.has(control)) {
          control.disabled = disabled.get(control); disabled.delete(control);
          delete control.dataset.sourceUnavailable;
        }
      }
    }
  }
  let captionTarget;
  document.addEventListener('focusin',event=>{
    if(event.target.dataset?.folioAction==='tableCaption'){
      const folio=getFolio?.();
      captionTarget=folio?.active?folio.capture():null;
    }
  },true);
  // Capture before the ordinary rich editor's select handlers. Focusing a
  // native select can move DOM focus without changing the authored range.
  document.addEventListener('change',event=>{
    const folio=getFolio?.(),control=event.target;
    if(!folio?.active||!parked.has(control))return;
    const group=control.dataset.formatAttribute?'home':control.dataset.folioAction?'table':null;
    if(!group)return;
    event.stopImmediatePropagation();
    const action=folioControl(group,control,refs,folio.state);
    if(control.dataset.folioAction==='tableCaption'){
      if(!action||action.disabled||control.disabled||!captionTarget||
          captionTarget(action.key,action.value)===false)control.value=folio.state.tableCaption??'';
      captionTarget=null;
    }else if(control.type==='checkbox'){
      const checked=control.checked;
      control.checked=action?.checked??checked;
      if(action&&!action.disabled&&!control.disabled&&checked!==action.checked)folio.command(action.key,action.key==='tableRule'?action.value:checked);
    }else if(action&&!action.disabled&&!control.disabled)folio.command(action.key,action.value);
  },true);
  // Moving focus to a button would commit MathLive before its command runs.
  document.addEventListener('mousedown',event=>{
    if (parked.size && parked.has(event.target.closest?.('button'))) event.preventDefault();
  },true);
  document.addEventListener('click', event => {
    const control = event.target.closest?.('button');
    if (!control || control.classList.contains('ribbon-group-toggle')) return;
    const owner = Object.entries(groups).find(([,panel]) =>
      panel.contains(control) || ribbonFlyoutFor(panel)?.contains(control));
    if (!owner) return;
    const folio=getFolio?.();
    if (folio?.active) {
      // The shared image panel sends its validated field patch through
      // its own handlers. Never let a parked button run.
      if(owner[0]==='image'&&graphicControls?.has(control)&&!control.disabled)return;
      event.preventDefault(); event.stopImmediatePropagation();
      const action=folioControl(owner[0],control,refs,folio.state);
      if (!action||control.disabled||action.disabled) return;
      if (action.key==='leave') void folio.leave().then(ok=>{if(ok)control.click();});
      else if (action.key==='table') {
        const apply=folio.capture();
        openTableSizePicker({currentTarget:control,detail:event.detail},null,
          (rows,cols)=>apply('table',{rows,cols}));
      }
      else if (action.key==='colorPalette'||action.key==='highlightPalette') {
        const highlight=action.key==='highlightPalette',apply=folio.capture();
        openColorPalette({anchor:control,value:folio.state[highlight?'highlight':'color']??'',allowAuto:true,
          autoLabel:highlight?['无突出显示','No highlight']:null,
          autoTitle:highlight?['移除突出显示','Remove highlight']:null,
          onPick:(hex,name)=>apply(highlight?'highlight':'color',name??hex),
          onAuto:()=>apply(highlight?'clearHighlight':'clearColor')});
      }
      else folio.command(action.key,action.value);
      return;
    }
    if (!source.hidden && ['↶','↷'].includes(key(control))) {
      event.preventDefault(); event.stopImmediatePropagation();
      key(control) === '↶' ? source.undo() : source.redo(); source.flush(); return;
    }
    if (!isSource()) return;
    if (owner[0] === 'files' || owner[0] === 'layout' || owner[0] === 'modules') return;
    event.preventDefault(); event.stopImmediatePropagation();
    const action = key(control);
    if (action === '↶') source.undo();
    else if (action === '↷') source.redo();
    else if (action === 'Find' || action === '查找') source.find();
    else if (Object.hasOwn(templates,action)) source.insertLatexSnippet({text:templates[action]});
  }, true);
  heading.addEventListener('change', event => {
    if (!isSource()) return;
    event.stopImmediatePropagation();
    const name = ['','section','subsection','subsubsection'][Number(heading.value)];
    if (name) source.insertLatexSnippet({text:commandSnippets[name][0]});
  }, true);
  document.addEventListener('focusin', event => {
    if (getFolio?.()?.active) return;
    if (event.target.closest?.('.tex-code')) target = 'source';
    else if (rich.contains(event.target)) target = 'rich';
    refresh();
  });
  return {refresh, sourceTarget() {target='source';refresh();}};
}
