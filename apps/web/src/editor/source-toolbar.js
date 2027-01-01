import { closeMenus,homeFlyoutFor } from '../ui/home-ribbon.js';
import { openColorPalette } from '../ui/color-palette.js';
import { ribbonFlyoutFor } from '../ui/ribbon-groups.js';
import { folioControl } from '../ui/folio-ribbon.mjs';
import { openTableSizePicker } from '../ui/table-size-picker.js';
import { toolbarSnippets, commandSnippets, environmentSnippet } from './latex-snippets.js';

export function installSourceToolbar({groups, source, rich, heading, getFolio, refs}) {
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
  // Settings reuse the hidden File buttons. These and the file picker
  // belong to the shell, not to either editor's document command set.
  const shell=new Set([refs.inputFilePicker,refs.language,refs.importConfig,refs.exportConfig]);
  const flyoutFor=panel=>homeFlyoutFor(panel)??ribbonFlyoutFor(panel);
  const ownerOf = control => Object.entries(groups).find(([,panel]) =>
    panel.contains(control) || flyoutFor(panel)?.contains(control));
  function reflect(control,action) {
    if(action?.checked!=null)control.checked=action.checked;
    const value=action?.displayValue;
    if(typeof value==='boolean'){if(control.checked!==value)control.checked=value;return;}
    if(value==null||control.value===value)return;
    if(['fontSize','fontFamily'].includes(action.key)&&value&&![...control.options].some(o=>o.value===value)){
      const option=new Option(value,value);
      option.dataset.betaSize='';
      control.append(option);
    }
    control.value=value;
  }
  const isSource = () => !source.hidden && (!source.split || target === 'source');
  function refresh() {
    const active = isSource();
    const state = getFolio?.()?.state;
    // A candidate is not a new selection. Keep the committed controls
    // painted and guard execution separately until composition finishes.
    if (state?.composing && parked.size) return;
    if (!state && parked.size) {
      for (const [control,previous] of parked) {
        control.disabled = previous.disabled;
        if (control!==refs?.continueTablesButton) {
          if (previous.pressed===null) control.removeAttribute('aria-pressed');
          else control.setAttribute('aria-pressed',previous.pressed);
        }
        if (previous.unavailable) control.dataset.sourceUnavailable = 'true';
        if (control.id==='native-tex-export') control.hidden=previous.hidden;
        if(previous.value!=null){
          for(const option of control.querySelectorAll('option[data-beta-size]'))option.remove();
          if(control.type==='checkbox')control.checked=previous.checked;
          else control.value=previous.value;
        }
      }
      parked.clear();
    }
    for (const [name, group] of Object.entries(groups)) {
      if(state&&!state.xe&&(name==='image'||name==='subfigure'))continue;
      if (!state && (name === 'files' || name === 'modules')) continue;
      if (group.inert) group.inert = false;
      const controls = [...group.querySelectorAll('button,input,select')];
      const flyout = flyoutFor(group);
      if (flyout) controls.push(...flyout.querySelectorAll('button,input,select'));
      for (const control of controls) {
        if (control.classList.contains('ribbon-group-toggle')||shell.has(control)) continue;
        if (state) {
          // The source workspace is only a save mirror. Its command set and
          // selection must never be used for the foreground paper.
          if (!parked.has(control)) {
            parked.set(control,{disabled:control.disabled,pressed:control.getAttribute('aria-pressed'),
              unavailable:control.dataset.sourceUnavailable,hidden:control.hidden,
              checked:control.checked,value:control.matches('select,input')?control.value:null});
            delete control.dataset.sourceUnavailable;
          }
          const action=folioControl(name,control,refs,state);
          if(control!==document.activeElement)reflect(control,action);
          const off=Boolean(state.loading||!action||action.disabled);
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
  // Moving focus to a button would commit MathLive before its command runs.
  document.addEventListener('mousedown',event=>{
    if (parked.size && parked.has(event.target.closest?.('button'))) event.preventDefault();
  },true);
  document.addEventListener('change',event=>{
    const folio=getFolio?.();
    if(!folio?.active||!parked.has(event.target))return;
    const control=event.target,group=ownerOf(control)?.[0];
    const action=folioControl(group,control,refs,folio.state);
    if(action?.key==='host'&&!folio.state.composing)return;
    // Local column options keep their value until Apply. A live field
    // belongs exclusively to the foreground editor, even on rejection.
    event.stopImmediatePropagation();
    if(!['pageSetup','fontSize','fontFamily','paragraphEdit','tableTool','spaceBefore','spaceAfter','fitTable','tableSetting'].includes(action?.key))return;
    if(!control.disabled&&!action.disabled&&!folio.state.composing)folio.command(action.key,action.value);
    queueMicrotask(()=>{
      if(folio.active)reflect(control,folioControl(group,control,refs,folio.state));
    });
  },true);
  document.addEventListener('click', event => {
    const control = event.target.closest?.('button');
    if (!control || shell.has(control)||control.classList.contains('ribbon-group-toggle')) return;
    const owner=ownerOf(control);
    if (!owner) return;
    const folio=getFolio?.();
    if (folio?.active) {
      const xe=folio.state.xe;
      if(!xe&&(owner[0]==='image'||owner[0]==='subfigure'))return;
      const action=folioControl(owner[0],control,refs,folio.state);
      if(action&&!control.disabled&&!action.disabled&&!folio.state.composing){
        if(action.key==='host'||action.key==='menu')return;
        if(action.key==='module'&&(!xe||folio.finish()))return;
      }
      event.preventDefault(); event.stopImmediatePropagation();
      if(!action||control.disabled||action.disabled||folio.state.composing)return;
      if(control.homeCommand)closeMenus();
      if(action.key==='formatPainter')folio.command(action.key,xe?event.detail>1:event.detail);
      else if(['textColor','color','highlight'].includes(action.key)){
        const highlight=action.key==='highlight',snapshot=folio.state,target=folio.command('editTarget');
        const apply=value=>{
          if(folio.active&&target?.current())folio.command(action.key,value);
        };
        openColorPalette({anchor:control,value:highlight&&!xe?snapshot.backgroundColor:snapshot[action.key],allowAuto:true,
          ...(highlight?{autoLabel:['无突出显示','No highlight'],autoTitle:['移除突出显示','Remove highlight']}:{}),
          onPick:(hex,name)=>apply(xe?hex:name??hex),onAuto:()=>apply(xe?'auto':'')});
      }
      else if (action.key==='leave') void folio.leave().then(ok=>{if(ok)control.click();});
      else if(action.key==='ruleWidth'){
        refs.tableRuleWidth.focus();
        try{refs.tableRuleWidth.showPicker?.();}catch{/* Keyboard focus still works. */}
      }
      else if (action.key==='table') {
        const target=folio.command('editTarget');
        openTableSizePicker({currentTarget:control,detail:event.detail},null,
          (rows,cols)=>target?.current()&&folio.command('table',{rows,cols}));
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
