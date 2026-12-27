import {group,trivia} from '../../latex/tblr.mjs';
import {nativeOnlyAcceptance} from './native-surface/acceptance-mode.mjs';
import {documentNumbers} from '../../latex/document-numbering.mjs';
import {localizedTitle} from '../ui/localized-control.mjs';
import { Node } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { t } from '../ui/i18n.mjs';
import { mathDocumentSource, mathEditorSource, numberedMathRows, alignmentEditorValue, subequationsParts } from '../../latex/math-environments.mjs';
import { createFormulaField, installMathFieldStyle } from './math-field-style.js';
import {inlineMathBody} from '../../latex/math-delimiters.mjs';
import { containedMathEdit, mathSourceComments } from './math-align.mjs';
import {xeMathOptions} from '../typesetting/paragraph-parameters.mjs';
import {layoutScale} from '../typesetting/layout-geometry.js';
import {mathArrayRegisters, mathFontDeclaration} from '../typesetting/font-measurement.mjs';
import {loadLatinModernMath} from '../typesetting/open-type-math-preview.mjs';
import {packageFormulaBindings,packageFormulaMacros} from '../../latex/package-formulas.mjs';
import {parseEnvironmentDefinitions} from '../../latex/environment-definitions.mjs';
import {luaScriptAlphabet, replaceXeAlphabetArgument, replaceXeAlphabetAtom, verifiedXeAlphabet} from '../../latex/xe-alphabet-fonts.mjs';
import {scientificPackageConfiguration} from '../../latex/packages.mjs';
import {verifiedPhysicsProvider,packageMathMacros,physicsMathMacros,scientificFormulaProjection} from '../../latex/package-commands.mjs';
import {commandArguments,commandParameterSlots} from '../../latex/command-signature.mjs';
import {sourceStructure} from '../../latex/source-structure.mjs';
import {textPatch} from './source-boundaries.mjs';
import {xcolorMaps} from '../../latex/color-map.mjs';

// Standard LaTeX builds every math style of an indexed radical. The cost
// multiplies for nested indices; parallel radicals and square roots stay cheap.
function indexedRootDepth(latex){
  const roots=/\\sqrt\s*\[/g,ends=[];
  let depth=0,match;
  while((match=roots.exec(latex))){
    while(ends.length && ends.at(-1)<=match.index)ends.pop();
    const index=group(latex,roots.lastIndex-1,'[',']');
    if(!index)continue;
    const body=group(latex,trivia(latex,index.end));
    ends.push(body?.end??index.end);
    depth=Math.max(depth,ends.length);
  }
  return depth;
}
const integralLimits = /(?<!\\)\\(i{1,3}nt|oint|idotsint)(?![A-Za-z]|\s*\\(?:limits|nolimits|displaylimits)(?![A-Za-z]))/g;
const projectedIntegralLimits = /(\\(?:i{1,3}nt|oint|idotsint))\\displaylimits(?![A-Za-z])/g;

const mathTypesettingProfiles = new WeakMap();
function mathTypesettingProfile(editor, source, engine) {
  const cached = mathTypesettingProfiles.get(editor);
  if (cached?.source === source && cached.engine === engine) return cached;
  const registers = mathArrayRegisters(source, engine);
  const declarations = mathFontDeclaration(source, engine);
  const packages = declarations.filter(declaration => declaration.kind === 'package');
  const faces = declarations.filter(declaration => declaration.kind === 'face');
  registers.lineaeUnicodeMath = packages.some(declaration => declaration.name === 'unicode-math');
  registers.lineaeLuaTypesetting = engine === 'lualatex';
  const latinModern = registers.lineaeUnicodeMath && packages.length === 1 && !packages[0].options &&
    (faces.length === 0 || faces.length === 1 && !faces[0].options &&
      /^(?:Latin Modern Math|latinmodern-math\.otf)$/i.test(faces[0].name));
  const profile = {source, engine, registers, latinModern};
  mathTypesettingProfiles.set(editor, profile);
  return profile;
}

let macroPreamble = null;
let macroCache = {},formulaBindings;
let physicsOptions=null,siunitx=false;
function documentMathMacros(preamble,latex,alphabet) {
  if (preamble!==macroPreamble) readMathMacros(preamble);
  const formula=!alphabet
    ?packageFormulaMacros(latex,formulaBindings):null;
  const physics=physicsOptions&&physicsMathMacros(latex,physicsOptions.declared,physicsOptions);
  const numeric=scientificFormulaProjection(latex,{siunitx,physics:physicsOptions,prefixes:formula?.prefixes});
  const macros=physics||numeric||formula?{...macroCache,...physics,...formula?.macros,...numeric?.macros}:macroCache;
  return {macros,numeric,scales:formula?.scales};
}
function readMathMacros(preamble){
  macroPreamble=preamble;
  const definitions=parseEnvironmentDefinitions(preamble);
  formulaBindings=packageFormulaBindings(definitions,preamble);
  const {commandDeclarations,packages,commands,aliases}=definitions;
  macroCache=packageMathMacros(packages);
  if(!commands.has('dots')&&!macroCache.dots)
    macroCache.dots={args:0,def:'\\ldots',captureSelection:false};
  siunitx=packages.some(pkg=>pkg.name==='siunitx')&&!commands.has('num');
  const config=packages.some(pkg=>pkg.name==='physics')&&scientificPackageConfiguration(preamble);
  const physics=config&&config.providers.find(pkg=>pkg.name==='physics');
  physicsOptions=physics?{declared:commands,
    groups:config.declarations.length===1&&verifiedPhysicsProvider(config,physics,preamble),
    siunitx:packages.some(pkg=>pkg.name==='siunitx'),
    italicdiff:physics.effectiveOptions?.some(option=>option.key==='italicdiff')}:null;
  for (const command of commandDeclarations) {
    const {name,body,operator,starred,declaration}=command;
    if(aliases.has(name)&&commands.get(name)!==command)continue;
    if (/^provide/i.test(declaration)&&Object.hasOwn(macroCache,name))continue;
    const slots=commandParameterSlots(command);
    if(!slots||/^[ex]def$/.test(declaration)||slots.some(slot=>slot.kind!=='m'||slot.pair)){
      delete macroCache[name];
      continue;
    }
    const args=slots.length;
    const def=operator?'\\operatorname'+(starred?'*':'')+'{'+body+'}':body;
    macroCache[name] = {args, def, captureSelection: false};
  }
  for(const name of aliases){
    const command=commands.get(name);
    if(command?.relax)macroCache[name]={args:0,def:'{}',captureSelection:false};
    else if(command?.copy)delete macroCache[name];
  }
}

function mathFieldSource(latex, options) {
  const alphabet = options.alphabet;
  const projected = options.numeric?.project(latex) ?? latex;
  let source = mathEditorSource(alphabet?.aliasProjection ?? projected, options);
  // MathLive otherwise joins a bare letter to the control word on export.
  source=source.replace(/\\bm\s+([a-zA-Z])/g,'\\bm{$1}');
  if (alphabet?.compound) {
    source = source.replace(/\\(?:bm|boldsymbol|hm|heavysymbol)(?![A-Za-z])/g, '\\mathnormal');
  } else if (alphabet && !alphabet.aliasProjection && alphabet.command !== alphabet.editorCommand) {
    source = source.replace(new RegExp('\\\\' + alphabet.command + '(?![A-Za-z])'), '\\' + alphabet.editorCommand);
  }
  return options.intLimits ? source.replace(integralLimits, '\\$1\\displaylimits') : source;
}

// MathLive 0.108's smartFence parser drops nested parentheses inside a
// function argument such as \log(p(m)). Parse whole values with it off and
// enable the user's option only while editing.
function assignFieldValue(field, value, setOptions) {
  const smart=field._getOption?.('smartFence');
  if(smart&&field._setOptions)field._setOptions({smartFence:false});
  if(setOptions)field.setValue(value,setOptions);
  else field.value=value;
  if(smart&&field._setOptions)field._setOptions({smartFence:true});
}

// A hidden reusable field runs the same MathLive normalization pipeline on a
// candidate value. The live field cannot be reused because it holds the
// user's model; and the previous value can no longer be recovered from it.
let scratchField = null;
function normalizeWithScratch(latex, options, format) {
  if (typeof document === 'undefined') return null;
  // MathLive retains an outer alignment environment across replaceAll.
  // Recreate the disposable model so one manuscript cannot normalize the
  // next formula inside a stale align/array container.
  if(scratchField?.isConnected) {
    const fresh=document.createElement('math-field');
    scratchField.replaceWith(fresh);
    scratchField=fresh;
  }
  if (!scratchField?.isConnected) {
    const host = document.createElement('span');
    host.style.cssText = 'position:absolute;left:-10000px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
    host.inert = true;
    host.setAttribute('aria-hidden', 'true');
    const root = host.attachShadow({mode:'closed'});
    scratchField = root.appendChild(document.createElement('math-field'));
    document.body.append(host);
  }
  scratchField.setAttribute('default-mode', options.inline ? 'inline-math' : 'math');
  scratchField._setOptions({defaultMode:options.inline?'inline-math':'math',smartFence:false});
  if(options.macros && Object.keys(options.macros).length) {
    scratchField._setOptions({macros:{...scratchField._getOption('macros'),...options.macros}});
  }
  scratchField.value = mathFieldSource(latex, options);
  // A newly assigned field returns its verbatim input until the root is
  // edited. Compare the same serialization used by an edited live field.
  if(scratchField._mathfield?.model) scratchField._mathfield.model.root.verbatimLatex=undefined;
  return format?scratchField.getValue(format):scratchField.value;
}

// Each field remembers the normalized value of its last committed edit, so the
// next edit can be diffed in normalized space without a scratch pass.
const fieldSpelling = new WeakMap();
function containedMathLatex(previous, value, field, options) {
  const group=!options.inline&&subequationsParts(previous);
  if(group){
    const inner=containedMathLatex(group.inner,value,field,options);
    return inner===null?null:group.prefix+inner+group.suffix;
  }
  const cached = fieldSpelling.get(field);
  let normalizedOld = cached?.latex === previous ? cached.value : normalizeWithScratch(previous, options);
  const numberedAlign = !options.inline && /^\s*\\begin\{align\}/.test(previous);
  if (numberedAlign && normalizedOld) {
    normalizedOld = alignmentEditorValue(normalizedOld, previous);
    value = alignmentEditorValue(value, previous);
  }
  if(normalizedOld===value)return previous;
  if (!normalizedOld) return mathSourceComments(previous)?value+previous:null;
  const edit = options.intLimits
    ? containedMathEdit(previous, normalizedOld.replace(projectedIntegralLimits,'$1'), value.replace(projectedIntegralLimits,'$1'), options)
    : containedMathEdit(previous, normalizedOld, value, options);
  if (!edit) return null;
  // Visual equality alone cannot validate labels/tags: MathLive omits them.
  if (numberedAlign && JSON.stringify(numberedMathRows({latex:edit.latex})) !==
      JSON.stringify(numberedMathRows({latex:previous}))) return null;
  const checked = normalizeWithScratch(edit.latex, options);
  if ((numberedAlign && checked ? alignmentEditorValue(checked, previous) : checked) !== value) return null;
  return edit.latex;
}

// MathLive makes macro expansion atoms selectable but serializes the
// original argument strings. A change to those atoms can leave .value
// unchanged. Recover it only if one source argument reproduces the edit.
function changedMacroArgument(previous,field,options){
  const calls=[];
  const projected=options.numeric?.project(previous)??previous;
  for(const token of sourceStructure(projected,{groupMath:false})){
    if(token.kind!=='command')continue;
    const name=token.value.slice(1),macro=options.macros[name];
    if(!macro?.args)continue;
    const args=commandArguments(projected.slice(token.index),{name,arity:[String(macro.args)]},{requireEnd:false});
    if(args)calls.push({from:token.index,slots:args.slots});
  }
  if(!calls.length)return undefined;
  const format='latex-expanded';
  const expanded=normalizeWithScratch(previous,options,format),current=field.getValue(format);
  if(expanded===null||expanded===current)return undefined;
  const [change]=textPatch(expanded,current);
  let match=null;
  for(const {from,slots} of calls){
    for(const slot of slots){
      if(!slot.value)continue;
      const old=normalizeWithScratch(slot.value,options,format);
      if(!old)continue;
      // Only matches covering the patch are candidates. The f in \frac,
      // for instance, is not a second use of a numerator named f.
      const start=expanded.indexOf(old,Math.max(0,change.to-old.length));
      if(start<0||start>change.from||start!==expanded.lastIndexOf(old,change.from))continue;
      const edited=old.slice(0,change.from-start)+change.insert+old.slice(change.to-start);
      const argument=containedMathEdit(slot.value,old,edited,options);
      if(!argument)continue;
      const editedSource=projected.slice(0,from+slot.from)+argument.latex+projected.slice(from+slot.to);
      const latex=options.numeric?.restore(editedSource)??editedSource;
      if(normalizeWithScratch(latex,options,format)!==current)continue;
      if(match!==null&&match!==latex)return null;
      match=latex;
    }
  }
  return match;
}

let mathPointerField=null;
if(typeof document!=='undefined')document.addEventListener('pointerdown',event=>{mathPointerField=event.composedPath().find(node=>node?.tagName==='MATH-FIELD')??null;},true);
let smartFences;
export function configureMathFences(value) { smartFences = value; }

export function mathPositionPath(model,offset) {
  const path=[];
  for(let atom=model.at(offset);atom?.parent;atom=atom.parent){
    const branch=atom.parentBranch;
    path.unshift([branch,atom.parent.branch(branch).indexOf(atom)]);
  }
  return path;
}

export function mathOffsetAtPath(model,path) {
  let atom=model.root;
  for(const [branch,child] of path){
    if(!atom||child<0||
      (Array.isArray(branch)&&(atom.type!=='array'||branch[0]>=atom.rowCount||branch[1]>=atom.colCount)))return -1;
    atom=atom.branch(branch)?.[child];
  }
  return atom?model.offsetOf(atom):-1;
}

const isIntegral = atom => /^\\(?:i{1,3}nt|oi{1,3}nt)$/.test(atom?.command ?? '');
export const isMathOperatorWithBody = name => /^(?:i{1,3}nt|oi{1,3}nt|sum|prod)$/.test(name);
function bodyOperator(atom) {
  if (atom?.type !== 'group' && atom?.command !== '\\mathord') return null;
  const left=atom.leftSibling;
  const operator=left?.type==='subsup' ? left.leftSibling : left;
  return isIntegral(operator) || /^\\(?:sum|prod)$/.test(operator?.command ?? '') ? operator : null;
}

export function focusInsertedOperator(field, start) {
  const model = field._mathfield?.model;
  if (!model) return;
  // The body is a separate atom. Scripts must attach to the operator before it.
  for (let offset = start + 1; offset <= field.lastOffset; offset++) {
    const atom = model.at(offset);
    if (isMathOperatorWithBody(atom?.command?.slice(1))) {
      field.position = offset;
      return;
    }
  }
}

function navigateEmptyMathSlot(field, backward) {
  const model = field._mathfield?.model;
  if (!model) return;
  const [from, to] = field.selection.ranges[0] ?? [field.position, field.position];
  const slots = [];
  for (let end = 0; end <= field.lastOffset; end++) {
    const atom = model.at(end);
    if (atom?.type === 'placeholder') {
      if (end > 0) slots.push([end - 1, end]);
    } else if (atom?.type === 'first' && atom.parent?.type !== 'root' &&
        atom.parent?.branch(atom.parentBranch)?.length === 1) {
      slots.push([end, end]);
    }
  }
  const next = backward
    ? slots.findLast(([start, end]) => end <= from && start < from) ?? slots.at(-1)
    : slots.find(([start, end]) => start >= to && end > to) ?? slots[0];
  if (next) field.selection = { ranges: [next], direction: 'forward' };
}

export function enterEmptyOperatorBody(field) {
  if (!caretCollapsed(field)) return;
  const model = field._mathfield?.model;
  const caret = model?.at(field.position);
  const body = caret?.rightSibling;
  const operator = bodyOperator(body);
  if (!operator || operator !== (caret.type === 'subsup' ? caret.leftSibling : caret)) return;
  const children = body.body ?? [];
  const placeholder = children.find(atom => atom.type === 'placeholder');
  if (!placeholder || children.some(atom => !['first','placeholder'].includes(atom.type))) return;
  const end = model.offsetOf(placeholder);
  if (end > 0) field.selection = { ranges: [[end-1,end]], direction: 'forward' };
}

export function mathEnvironment(field) {
  const model=field._mathfield?.model;
  const labels=[];
  for (let atom=model?.at(field.position); atom; atom=atom.parent) {
    if (atom.parentBranch==='subscript') labels.unshift(t('下标','Subscript'));
    if (atom.parentBranch==='superscript') labels.unshift(t('上标','Superscript'));
    if (Array.isArray(atom.parentBranch)) labels.unshift(t(
      '第 '+(atom.parentBranch[0]+1)+' 行，第 '+(atom.parentBranch[1]+1)+' 列',
      'Row '+(atom.parentBranch[0]+1)+', column '+(atom.parentBranch[1]+1)));
    const operator=bodyOperator(atom);
    if (operator) labels.unshift('op/'+operator.command.slice(1),
      isIntegral(operator) ? t('被积式','Integrand') : t('运算主体','Operand'));
    if (atom.type==='genfrac') labels.unshift(t('分式','Fraction'));
    if (atom.type==='surd') labels.unshift(t('根式','Radical'));
    if (atom.type==='array') labels.unshift(atom.environmentName ?? t('矩阵','Matrix'));
    if (isIntegral(atom)) labels.unshift('op/'+atom.command.slice(1));
    else if (['operator','extensible-symbol'].includes(atom.type) && atom.command) labels.unshift('op/'+atom.command.replace(/^\\/,''));
  }
  return labels;
}

// An operator that was just inserted owns an empty \mathord body. Deleting
// inside it selects the whole operator first, so a second press removes it as
// one object instead of nibbling at its placeholder. The caret can sit either
// in the body or right behind the operator, where scripts attach.
function emptyOperatorRange(field, backward) {
  const model=field._mathfield?.model;
  if (!model) return null;
  const [from,to]=field.selection.ranges[0]??[field.position,field.position];
  const caret=model.at(from===to?field.position:to);
  if (!caret) return null;
  let operator=null, group=null;
  if ((backward&&caret.command==='\\mathord') || caret.parent?.command==='\\mathord') {
    group=caret.command==='\\mathord' ? caret : caret.parent;
    const left=group.leftSibling;
    operator=left?.type==='subsup' ? left.leftSibling : left;
  } else {
    const adjacent=!backward&&isMathOperatorWithBody(caret.rightSibling?.command?.slice(1))
      ?caret.rightSibling:caret;
    operator=adjacent.type==='subsup'?adjacent.leftSibling:adjacent;
    if(!isMathOperatorWithBody(operator?.command?.slice(1)))return null;
    const scripts=operator.rightSibling;
    const right=scripts?.type==='subsup'?scripts.rightSibling:scripts;
    group=right?.command==='\\mathord' ? right : null;
  }
  if (!group || !isMathOperatorWithBody(operator?.command?.slice(1))) return null;
  const children=group.branch('body') ?? [];
  if (children.some(child=>child.type!=='first'&&child.type!=='placeholder')) return null;
  const start=operator.leftSibling ? model.offsetOf(operator.leftSibling) : 0;
  const end=model.offsetOf(group);
  return start>=0&&end>start ? [start,end] : null;
}
// Use exact model ranges, not MathLive's deleteBackward/deleteForward, which
// can expand a one-character selection to its parent or unwrap a structure.
function deleteMathRange(field, range, backward) {
  const model=field._mathfield?.model;
  const [from,to]=range;
  if (!model || to<=from) return false;
  // getAtoms()/deleteAtoms() omit empty containers in MathLive 0.108. Include
  // them explicitly, but never expand a partial child selection to its parent.
  const atoms=new Set();
  for (let offset=from+1;offset<=to;offset++) {
    const atom=model.at(offset);
    if (atom?.parent && atom.type!=='first' && model.offsetOf(atom.leftSibling)>=from) atoms.add(atom);
  }
  const outermost=[...atoms].filter(atom=>{
    for(let parent=atom.parent;parent;parent=parent.parent) if(atoms.has(parent))return false;
    return true;
  });
  if (!outermost.length) return true;
  const inputType=backward?'deleteContentBackward':'deleteContentForward';
  if (!model.contentWillChange({inputType})) return true;
  model.deferNotifications({content:true,selection:true,type:inputType},()=>{
    for (const atom of outermost) atom.parent.removeChild(atom);
    // The public setter also schedules a repaint when forward deletion leaves
    // the caret at the same offset.
    field.position=from;
  });
  field._mathfield.snapshot();
  return true;
}

// Only plain display formulas split with Enter own editable line breaks.
// Authored arrays and alignment cells have structural boundaries instead.
// ProseMirror owns the distinction. MathLive recreates array atoms on
// setValue, reconfiguration and history replay.
function splitRows(model) {
  const array=model.root.body?.[1];
  return model.root.body?.length===2 && array?.environmentName==='gathered' &&
    array.colCount===1 ? array : null;
}
function eraseMathObject(field, backward, splitDisplay) {
  const model=field._mathfield?.model;
  if (!model || emptyMath(field.value)) return false;
  const ranges=field.selection.ranges;
  if (!caretCollapsed(field)) {
    if (ranges.length!==1) return false;
    return deleteMathRange(field,ranges[0],backward);
  }
  const caret=model.at(field.position);
  const array=caret?.parent;
  if (array?.type==='array' && Array.isArray(caret.parentBranch) &&
      (backward ? caret.type==='first' : !caret.rightSibling)) {
    // A row/cell boundary is not the boundary of the enclosing array. In
    // particular, backspacing through an empty middle row must not select all
    // the other rows and delete them on the next press.
    const [row,column]=caret.parentBranch;
    const emptyRow=array.rows[row].every(cell=>!cell ||
      cell.every(atom=>atom.type==='first'||atom.type==='placeholder'));
    const multiline=/^(?:align(?:at|ed)?|flalign|gather(?:ed)?|multline|eqnarray|split|lines)\*?$/.test(array.environmentName??'');
    // A generated empty line has a real boundary in either direction.
    // Only the authored-array path removes an entire empty row.
    const generated=splitDisplay && splitRows(model)===array;
    if (generated &&
        (backward ? row>0 : row+1<array.rowCount)) {
      const upper=backward?row-1:row;
      const left=array.getCell(upper,0),right=array.getCell(upper+1,0);
      const inputType=backward?'deleteContentBackward':'deleteContentForward';
      if (!model.contentWillChange({inputType})) return true;
      model.deferNotifications({content:true,selection:true,type:inputType},()=>{
        const joined=[...left.slice(1),...right.slice(1)];
        array.removeRow(upper+1);
        if(array.rowCount===1){
          const parent=array.parent,previous=array.leftSibling;
          parent.removeChild(array);
          parent.addChildrenAfter(joined,previous);
          field.position=model.offsetOf(left.length>1?left.at(-1):previous);
        }else{
          array.setCell(upper,0,joined);
          field.position=model.offsetOf(array.getCell(upper,0)[left.length-1]);
        }
      });
      field._mathfield.snapshot();
    } else if (!generated && multiline && emptyRow && array.rowCount>1) {
      const before=array.rows[row-1]?.filter(Boolean).at(-1)?.at(-1);
      const after=array.rows[row+1]?.find(Boolean)?.[0];
      const destination=backward ? before??after : after??before;
      const inputType=backward?'deleteContentBackward':'deleteContentForward';
      if (!model.contentWillChange({inputType})) return true;
      model.deferNotifications({content:true,selection:true,type:inputType},()=>{
        array.removeRow(row);
        field.position=model.offsetOf(destination);
      });
      field._mathfield.snapshot();
    } else {
      // Nonempty rows and matrix cells keep their contents and shape. Move to
      // the adjacent cell (or outside the array) rather than expanding selection.
      const cells=array.rows.flat().filter(Boolean);
      const adjacent=cells[cells.indexOf(array.getCell(row,column))+(backward?-1:1)];
      const destination=adjacent ? (backward?adjacent.at(-1):adjacent[0]) :
        (backward?array.leftSibling:array);
      if (destination && destination!==model.root) field.position=model.offsetOf(destination);
    }
    return true;
  }
  const target=backward ? caret : caret?.rightSibling;
  let range=emptyOperatorRange(field,backward);
  if (!range) {
    // At a branch boundary only its immediate owner is eligible. Never climb
    // to the root: deleting a nested radical must not erase its outer fraction.
    const structure=target?.hasChildren ? target :
      (backward ? caret?.type==='first' : !target) ? caret?.parent : null;
    if (structure && structure!==model.root) {
      range=[model.offsetOf(structure.leftSibling),model.offsetOf(structure)];
    } else if (target && target.type!=='first' && !target.hasChildren) {
      const end=model.offsetOf(target);
      return deleteMathRange(field,[end-1,end],backward);
    } else return false;
  }
  if (range[0]<0 || range[1]<=range[0]) return false;
  field.selection={ranges:[range],direction:backward?'backward':'forward'};
  return true;
}

export function focusMathKeyboard(field) {
  field.focus();
  // MathLive marks itself focused before its keyboard sink accepts input.
  const root=field.shadowRoot,sink=root?.querySelector('[part~="keyboard-sink"]');
  if (sink && root.activeElement!==sink) sink.focus({preventScroll:true});
}

export function focusFormula(editor, id, onFocus) {
  editor.state.doc.descendants((node, position) => {
    if (node.attrs.id !== id) return;
    const field = editor.view.nodeDOM(position)?.querySelector('math-field');
    if (!field) return false;
    const activate = () => {
      if (!field.isConnected) return;
      focusMathKeyboard(field);
      onFocus?.(field);
    };
    if (field._mathfield) activate();
    else field.addEventListener('mount', activate, {once:true});
    return false;
  });
}

export function insertFormula(editor, display = false, latex = '', range, onFocus, extra = {}) {
  const id = crypto.randomUUID();
  const content = { type: display ? 'mathBlock' : 'math', attrs: { latex, display, id, ...extra } };
  if (display) {
    const { doc, selection } = editor.state;
    const $start = doc.resolve(range?.from ?? selection.from);
    const $end = doc.resolve(range?.to ?? selection.to);
    if ($start.depth === 1 && $start.sameParent($end) && $start.parent.type.name === 'paragraph'
      && $start.parentOffset === 0 && $end.parentOffset === $start.parent.content.size) {
      range = { from:$start.before(), to:$start.after() };
    }
  }
  // The new field receives the very next key. A deferred editor.focus()
  // here would take the keyboard back from MathLive after insertion.
  const chain = editor.chain();
  if (range) chain.insertContentAt(range, content);
  else chain.insertContent(content);
  if (display) chain.setMeta('lineae-insert-math', 'display');
  chain.run();
  focusFormula(editor, id, onFocus);
}

function commitUnclosedFences(field) {
  // MathLive 0.108 serializes a pending delimiter as the suggested glyph.
  // Read the pinned model to distinguish a suggestion from an explicit keypress.
  const model = field._mathfield?.model;
  if (!model?.at) return;
  let changed = false;
  for (let offset = 0; offset <= field.lastOffset; offset++) {
    const atom = model.at(offset);
    if (atom?.type !== 'leftright') continue;
    if (atom.leftDelim !== '?' && atom.rightDelim !== '?') continue;
    if (atom.leftDelim === '?') atom.leftDelim = '.';
    if (atom.rightDelim === '?') atom.rightDelim = '.';
    atom.variant = 'left...right';
    atom.isDirty = true;
    changed = true;
  }
  if (changed) {
    const latex = field.getValue();
    field.setValue('', { silenceNotifications:true });
    assignFieldValue(field,latex,{silenceNotifications:true});
    field.dispatchEvent(new Event('input',{bubbles:true}));
  }
}

function leaveEnvironment(field) {
  // Font commands can be represented as adjacent styled atoms rather than
  // a parent group. Move past that style run before using group navigation.
  const styleAt = offset => /^(\\(?:math(?:bf|rm|it|cal|bb|sf|tt|frak|scr)|boldsymbol|operatorname)\*?)\{/.exec(
    field.getValue(offset - 1, offset),
  )?.[1];
  const style = field.position > 0 && styleAt(field.position);
  if (style) {
    let end = field.position;
    while (end < field.lastOffset && styleAt(end + 1) === style) end++;
    field.position = end;
    field.applyStyle({ variant: 'normal', variantStyle: '' });
    return true;
  }
  const before = JSON.stringify(field.selection.ranges);
  if (field.mode === 'text') {
    let end = field.position;
    while (end < field.lastOffset && /^\\text\{/.test(field.getValue(end, end + 1))) end++;
    field.position = end;
    field.executeCommand(['switchMode', 'math']);
    return true;
  } else {
    field.executeCommand('moveAfterParent');
  }
  if (JSON.stringify(field.selection.ranges) === before) field.executeCommand('moveToNextGroup');
  return JSON.stringify(field.selection.ranges) !== before;
}

// MathLive serializes a styled formula as {\displaystyle{...}} once it is
// re-parsed, so unwrapping has to look through redundant outer braces.
function unwrapBraces(value) {
  let text = value.trim();
  while (text.startsWith('{') && text.endsWith('}')) {
    let depth = 0;
    let closesAtEnd = true;
    for (let index = 0; index < text.length; index++) {
      if (text[index] === '\\') { index++; continue; }
      if (text[index] === '{') depth++;
      else if (text[index] === '}') {
        depth--;
        if (depth === 0 && index < text.length - 1) { closesAtEnd = false; break; }
      }
    }
    if (!closesAtEnd) break;
    text = text.slice(1, -1).trim();
  }
  return text;
}

function editedFieldValue(field, previous) {
  const oldModel = field._mathfield?.model;
  const value = field.value;
  if (!oldModel) return value;
  const defaultStyle=field.getAttribute('data-lineae-default-displaystyle');
  // Deleting the final glyph can leave an empty group around the default
  // style that we added. Restore the new-field caret for the next command.
  if (defaultStyle==='applied' && emptyMath(value)) {
    // MathLive's replaceAll omits an empty group when collecting atoms.
    // Remove it from the tree in the current input transaction, preserving
    // the root's initial caret atom and the existing undo boundary.
    for(const atom of oldModel.root.body.slice(1))oldModel.root.removeChild(atom);
    field.position=0;
    field.setAttribute('data-lineae-default-displaystyle','');
    return '';
  }
  if (defaultStyle!=='') {
    // After an edit MathLive reserializes a style as a braced group. Preserve
    // the author's original whole-field declaration. The root's source cache
    // is invalidated by the next model change, including inserting a sibling.
    if ((defaultStyle==='applied'||previous.startsWith('\\displaystyle ')) && value.startsWith('{\\displaystyle') &&
        oldModel.root.body.length === 2 && oldModel.root.body[1].command === '\\displaystyle') {
      const source = unwrapBraces(value);
      oldModel.root.verbatimLatex = source;
      return source;
    }
    return value;
  }
  if (!value.trim() || /^\s*\{?\s*\\(?:display|text|script|scriptscript)style\b/.test(value)) return value;
  const selection = field.selection;
  const paths = selection.ranges.map(range => range.map(offset => mathPositionPath(oldModel, offset)));
  field.setAttribute('data-lineae-default-displaystyle','applied');
  // MathLive may deliver one input notification after multiple typed letters.
  // The style creates an extra outer atom. Keep the same editable positions
  // inside it so the next Backspace deletes the letter beside the caret.
  // MathLive replaceAll misses empty fences and reparsing a pending closer
  // makes it explicit. Move the existing atoms under the style, once.
  const children=oldModel.root.body.slice(1);
  oldModel.root.setChildren([],'body');
  assignFieldValue(field,'\\displaystyle{}',{silenceNotifications:true});
  const model = field._mathfield.model;
  const wrapper = model.root.body.find(atom => atom.command === '\\displaystyle');
  (wrapper ?? model.root).setChildren(children,'body');
  model.root.verbatimLatex='\\displaystyle ' + value;
  const parent = wrapper ? mathPositionPath(model, model.offsetOf(wrapper)) : [];
  const endOfBody = model.offsetOf((wrapper ?? model.root).body.at(-1));
  const ranges = paths.map(range => range.map(path => {
    const offset = mathOffsetAtPath(model, [...parent, ...path]);
    return offset >= 0 ? offset : Math.max(0, endOfBody);
  }));
  field.selection = {direction: selection.direction, ranges};
  return field.value;
}

export function toggleDisplayStyle(field) {
  field.removeAttribute('data-lineae-default-displaystyle');
  const latex = unwrapBraces(field.value);
  const grouped = /^\\displaystyle\{([\s\S]*)\}$/.exec(latex);
  const prefixed = /^\\displaystyle\s*([\s\S]*)$/.exec(latex);
  const removingStyle = Boolean(grouped || prefixed);
  focusMathKeyboard(field);
  field.value = removingStyle ? (grouped ? grouped[1] : prefixed[1]).trim() : '\\displaystyle{' + latex + '}';
  field.executeCommand('moveToMathfieldEnd');
  // The wrapper's closing braces occupy two offsets. Keep the caret inside it.
  const styledPosition = () => Math.max(0, field.lastOffset - 2);
  const position = removingStyle ? field.position : styledPosition();
  if (!removingStyle) field.position = position;
  field.dispatchEvent(new Event('input', { bubbles: true }));

  if (!field.isConnected) return !removingStyle;
  focusMathKeyboard(field);
  if (field.matches(':focus-within')) return !removingStyle;
  const owner = field.ownerDocument;
  const previousFocus = owner.activeElement;
  const deadline = performance.now() + 500;
  function restoreFocus() {
    if (!field.isConnected || (owner.activeElement !== previousFocus && owner.activeElement !== field)) return;
    // MathLive ignores focus requests while its previous keyboard transition is pending.
    if (field._mathfield?.focusBlurInProgress) {
      if (performance.now() < deadline) requestAnimationFrame(restoreFocus);
      return;
    }
    focusMathKeyboard(field);
    field.position = removingStyle ? position : styledPosition();
  }
  requestAnimationFrame(restoreFocus);
  return !removingStyle;
}

function leaveFormula(editor, position, node, backward) {
  const target = position + (backward ? 0 : node.nodeSize);
  // Focus first: moving focus out of MathLive can otherwise restore the
  // browser's previous text selection over the destination we just set.
  editor.view.focus();
  let transaction = editor.state.tr;
  if (node.isBlock) {
    const resolved = transaction.doc.resolve(target);
    const neighbor = backward ? resolved.nodeBefore : resolved.nodeAfter;
    if (!neighbor?.isTextblock) transaction.insert(target, editor.schema.nodes.paragraph.create());
  }
  transaction.setSelection(TextSelection.near(transaction.doc.resolve(target), backward ? -1 : 1));
  editor.view.dispatch(transaction);
}

// Typing "<" then "=" produces the relation symbol, matching the other pairs.
const operatorPairs = {
  '!=':'\\ne', '>=':'\\ge',
  '<-':'\\leftarrow', '->':'\\to',
  '<=':'\\le', '=>':'\\Rightarrow',
};
// Tab rotates an auto-inserted arrow counter-clockwise.
const arrowTurns = {
  '\\to':'\\uparrow',
  '\\leftarrow':'\\downarrow',
  '\\downarrow':'\\rightarrow',
  '\\rightarrow':'\\uparrow',
  '\\uparrow':'\\leftarrow',
  '\\leftrightarrow':'\\updownarrow',
  '\\updownarrow':'\\leftrightarrow',
  '\\Leftarrow':'\\Downarrow',
  '\\Downarrow':'\\Rightarrow',
  '\\Rightarrow':'\\Uparrow',
  '\\Uparrow':'\\Leftarrow',
  '\\Leftrightarrow':'\\Updownarrow',
  '\\Updownarrow':'\\Leftrightarrow',
};
const caretCollapsed = field => field.selection.ranges.every(([start,end]) => start === end);
const emptyMath = value => !value || /^[\s{]*\\displaystyle[\s{}]*$/.test(value);

function addDisplayLine(field, splitDisplay, startSplit) {
  const model = field._mathfield?.model;
  if (!model) return;
  // Arrowing out of the last cell leaves the caret on the array atom.
  // Re-enter its edge instead of wrapping an entire gathered in another.
  const rows=splitDisplay && splitRows(model);
  if(rows && caretCollapsed(field)){
    const at=model.at(field.position);
    if(at===rows)field.position=model.offsetOf(rows.getCell(rows.rowCount-1,0).at(-1));
    else if(at===rows.leftSibling)field.position=model.offsetOf(rows.getCell(0,0)[0]);
  }
  for (let atom = model.at(field.position); atom; atom = atom.parent) {
    if (atom.type !== 'array') continue;
    // Respect the innermost matrix as well as alignment environments.
    field.executeCommand('addRowAfter');
    return;
  }
  const value=field.value;
  const caret=model.at(field.position);
  const split=caret?.parent?.type==='root';
  const before=split ? field.getValue(0,field.position) : value;
  const after=split ? field.getValue(field.position,field.lastOffset) : '';
  // Empty rows use the same baseline-anchored cell hint as addRowAfter.
  // A placeholder glyph has a different advance and shifts the empty-row caret.
  startSplit();
  assignFieldValue(field,'\\begin{gathered}'+before+'\\\\'+after+'\\end{gathered}');
  const updated=field._mathfield?.model;
  for(let i=0;i<=field.lastOffset;i++) {
    const atom=updated?.at(i);
    if(atom?.type==='first' && atom.parent===splitRows(updated) && atom.parentBranch[0]===1) {
      field.position=i; break;
    }
  }
  field.dispatchEvent(new Event('input',{bubbles:true}));
}

function clearEmptyScripts(field, keepActive = false) {
  const model=field._mathfield?.model;
  if (!model) return;
  const active=new Map();
  if (keepActive) {
    for (let atom=model.at(field.position);atom?.parent;atom=atom.parent) {
      active.set(atom.parent,atom.parentBranch);
    }
  }
  const empty=[];
  for(let i=0;i<=field.lastOffset;i++) {
    const atom=model.at(i);
    if(atom?.type!=='first' || !['subscript','superscript'].includes(atom.parentBranch) ||
      active.get(atom.parent)===atom.parentBranch) continue;
    const children=atom.parent.branch(atom.parentBranch).slice(1);
    if (children.every(child=>child.type==='placeholder')) empty.push([atom.parent,atom.parentBranch]);
  }
  if(!empty.length)return;
  model.deferNotifications({content:true,selection:true,type:'deleteContentBackward'},()=>{
    const caret=model.at(field.position);
    const fallback=caret?.parent;
    const previous=caret?.leftSibling ?? fallback?.leftSibling;
    for (const [owner,branch] of empty) owner.removeBranch(branch);
    for (const owner of new Set(empty.map(([owner])=>owner))) {
      if (owner.type==='subsup' && owner.hasEmptyBranch('subscript') &&
          owner.hasEmptyBranch('superscript') && owner.parent) owner.parent.removeChild(owner);
    }
    const offset=model.offsetOf(caret);
    model.position=offset>=0 ? offset : Math.max(0,model.offsetOf(fallback),model.offsetOf(previous));
  });
  field.dispatchEvent(new Event('input',{bubbles:true}));
}

export const MathNode = Node.create({
  name: 'math',
  group: 'inline',
  inline: true,
  atom: true,
  draggable: true,
  addAttributes: () => ({
    latex: { default: '' },
    delimiter: { default: null },
    label: { default: null },
    labelRow: { default: null },
    display: { default: false },
    id: { default: null, rendered: false },
  }),
  parseHTML: () => [{ tag: 'span[data-math]', getAttrs: dom => ({ latex: dom.dataset.latex ?? dom.textContent,
    delimiter:dom.dataset.mathDelimiter??null,display:dom.dataset.mathDisplay==='true' }) }],
  renderHTML: ({ node }) => ['span', { 'data-math': '', 'data-latex': node.attrs.latex,
    'data-math-delimiter':node.attrs.delimiter,'data-math-display':String(node.attrs.display) }, node.attrs.latex],
  // Plain-text clipboard output keeps the source so formulas survive a copy.
  renderText: ({ node }) => /^\\ensuremath[ \t]*\{$/.test(node.attrs.delimiter)
    ? node.attrs.delimiter + node.attrs.latex + '}'
    : node.attrs.display ? '\\[' + node.attrs.latex + '\\]' : '$' + inlineMathBody(node.attrs.latex,'$') + '$',
  addNodeView() {
    return ({ node, editor, getPos, decorations }) => {
      const dom = document.createElement(node.isBlock ? 'div' : 'span');
      dom.className = node.isBlock ? 'math-display' : 'math-inline';
      dom.dataset.mathView = '';
      // Keep the source on the node view so copied HTML can be parsed back
      // into a formula node instead of pasting the rendered MathLive DOM.
      if (node.isBlock) dom.dataset.mathBlock = '';
      else dom.dataset.math = '';
      dom.dataset.latex = node.attrs.latex;
      dom.dataset.numbered = String(node.isBlock && node.attrs.delimiter === 'equation');
      dom.getMathPosition = getPos;
      dom.contentEditable = 'false';
      // ProseMirror can recreate an atom when the surrounding text splits
      // into positioned runs. Its compiled fragment already supplies the ink.
      // Rebuild the editable view as soon as the decoration is removed.
      if (decorations?.some(d=>d.spec.compiledSource)) return {dom,update:()=>false};
      if (nativeOnlyAcceptance()) {
        // Keep the semantic node in the document and history without mounting
        // a MathLive editor in the native-only acceptance run.
        dom.textContent = node.attrs.latex;
        return {
          dom,
          update(next) {
            if (next.type !== node.type) return false;
            node = next;
            dom.dataset.latex = next.attrs.latex;
            dom.textContent = next.attrs.latex;
            return true;
          },
          ignoreMutation: () => true,
        };
      }
      // A draggable node view swallows pointer hit-testing inside MathLive, so
      // clicking a placeholder box or a matrix cell would not move its caret.
      // ProseMirror re-enables dragging temporarily on mousedown for the handle.
      dom.draggable = false;
      queueMicrotask(() => { dom.draggable = false; });

      const handle = document.createElement('span');
      handle.className = 'math-drag-handle';
      handle.textContent = '⠿';
      handle.setAttribute('aria-label', t('拖动公式','Drag formula'));
      handle.dataset.tooltipZh = '拖动公式';
      handle.dataset.tooltipEn = 'Drag formula';
      handle.dataset.zhTitle = '拖动公式';
      handle.dataset.enTitle = 'Drag formula';
      handle.draggable = true;
      handle.dataset.dragHandle = '';
      // Let Chromium start dragging the original grip before a selection
      // transaction can redraw it. ProseMirror resolves the draggable node
      // from the actual dragstart target. A simple click selects the atom.
      handle.addEventListener('mousedown', event => event.stopPropagation());
      handle.addEventListener('click', () => editor.commands.setNodeSelection(getPos()));
      dom.addEventListener('dragstart', () => {
        editor.view.dispatch(closeHistory(editor.state.tr));
      });
      dom.addEventListener('dragend', () => {
        editor.view.dispatch(closeHistory(editor.state.tr));
        editor.view.focus();
      });

      const field = createFormulaField(editor);
      let fallbackColorMap = null;
      let fallbackBackgroundColorMap = null;
      let appliedColorPreamble = null;
      const colorFieldOptions = preamble => {
        const maps = xcolorMaps(preamble);
        const wrap = (fallback, resolve) => name => resolve(name) ?? fallback?.(name);
        return {colorMap: wrap(fallbackColorMap, maps.resolve),
          backgroundColorMap: wrap(fallbackBackgroundColorMap, maps.resolve)};
      };
      field.setAttribute('data-lineae-no-math-menu', '');
      const defaultMode=node.isBlock ? 'math' : 'inline-math';
      field.setAttribute('default-mode',defaultMode);
      const mathEngine=()=>editor.options.element.closest('[data-engine]')?.dataset.engine;
      const usesXe=()=>mathEngine()==='xelatex';
      let appliedTypesetting;
      let appliedArrayColumnSep;
      function refreshTypesetting(preamble) {
        const profile = mathTypesettingProfile(editor, preamble, mathEngine());
        const columnSep = node.attrs.mathArrayColumnSep;
        if (profile === appliedTypesetting && columnSep === appliedArrayColumnSep) return;
        appliedTypesetting = profile;
        appliedArrayColumnSep = columnSep;
        const local = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))em$/.exec(columnSep ?? '');
        const registers = local
          ? {...profile.registers, arraycolsep: {dimension: Number(local[1]), unit: 'em'}}
          : profile.registers;
        field.setLineaeTypesettingRegisters?.(registers);
        if (profile.latinModern && /^(?:xe|lua)latex$/.test(profile.engine)) {
          loadLatinModernMath(field.ownerDocument).then(font => {
            if (font && appliedTypesetting === profile && appliedArrayColumnSep === columnSep)
              field.setLineaeTypesettingRegisters?.({...registers, lineaeLatinModernMath: font});
          });
        }
      }
      let baseMacros={};
      let numberSource,numberPreamble,numberAlphabet,packageOptions;
      let alphabet=null;
      const refreshAlphabet=()=>{
        const preamble=editor.state.doc.attrs.layoutPreamble??'';
        const next=usesXe() ? verifiedXeAlphabet(node.attrs.latex,preamble) :
          mathEngine()==='lualatex' ? luaScriptAlphabet(node.attrs.latex,preamble) : null;
        if(next?.name===alphabet?.name && next?.command===alphabet?.command &&
          next?.adjacent===alphabet?.adjacent && next?.nested===alphabet?.nested &&
          next?.mixed===alphabet?.mixed && next?.style===alphabet?.style && next?.operatorLimits===alphabet?.operatorLimits &&
          next?.inkScale===alphabet?.inkScale && next?.compound===alphabet?.compound &&
          next?.sideScripts===alphabet?.sideScripts &&
          next?.accent?.glyph===alphabet?.accent?.glyph && next?.accent?.name===alphabet?.accent?.name &&
          next?.accent?.scale===alphabet?.accent?.scale && next?.accent?.shift===alphabet?.accent?.shift &&
          next?.accent?.overlap===alphabet?.accent?.overlap &&
          next?.scriptFont?.name===alphabet?.scriptFont?.name &&
          next?.aliasProjection===alphabet?.aliasProjection)return false;
        alphabet=next;
        field.toggleAttribute('read-only', Boolean(alphabet?.aliasProjection));
        const registers={...field._getOption('registers'),lineaeXeAlphabet:alphabet ?? undefined};
        if(usesXe()){
          registers.lineaeXeFractions=1;
          registers.fboxsep??={dimension:3};
          registers.fboxrule??={dimension:.4};
          registers.thinmuskip={glue:{dimension:3,unit:'mu'}};
          registers.medmuskip={glue:{dimension:4,unit:'mu'}};
          registers.thickmuskip={glue:{dimension:5,unit:'mu'}};
        }
        field._setOptions({registers});
        return true;
      };
      const configureField=()=>{
        const preamble=editor.state.doc.attrs.layoutPreamble??'';
        refreshTypesetting(preamble);
        const options={defaultMode,mathVirtualKeyboardPolicy:'manual',popoverPolicy:'off',inlineShortcuts:{},
          smartMode:false,smartSuperscript:false,environmentPopoverPolicy:'off',mathModeSpace:'\\space'};
        options.smartFence=false;
        field._setOptions(options);
        try { fallbackColorMap=field._getOption('colorMap'); } catch {}
        try { fallbackBackgroundColorMap=field._getOption('backgroundColorMap'); } catch {}
        appliedColorPreamble=preamble;
        field._setOptions(colorFieldOptions(preamble));
        baseMacros={...field._getOption('macros')};
        refreshAlphabet();
        const macros=mathOptions().macros;
        if(Object.keys(macros).length)field._setOptions({macros:{...baseMacros,...macros}});
        const registers={...field._getOption('registers')};
        if(usesXe()){
          registers.lineaeXeFractions=1;
          // Prior to connection the register map is empty. Supply the class
          // defaults for framed math and the three TeX inter-atom skips.
          registers.fboxsep??={dimension:3};
          registers.fboxrule??={dimension:.4};
          registers.thinmuskip={glue:{dimension:3,unit:'mu'}};
          registers.medmuskip={glue:{dimension:4,unit:'mu'}};
          registers.thickmuskip={glue:{dimension:5,unit:'mu'}};
        }else delete registers.lineaeXeFractions;
        field._setOptions({registers});
      };
      // MathLive accepts its initial options before connection. Applying them
      // to a mounted field serializes and reparses an already shaped formula.
      let configuredBeforeMount=typeof field._setOptions==='function';
      if(configuredBeforeMount)configureField();
      function mathOptions() {
        const preamble=editor.state.doc.attrs.layoutPreamble??'';
        if(numberSource!==node.attrs.latex||numberPreamble!==preamble||numberAlphabet!==alphabet){
          numberAlphabet=alphabet;
          numberSource=node.attrs.latex;
          numberPreamble=preamble;
          const previous=packageOptions?.scales;
          packageOptions=documentMathMacros(preamble,numberSource,alphabet);
          previous?.forEach((_,key)=>field.style.removeProperty('--lineae-'+key));
          packageOptions.scales?.forEach((value,key)=>field.style.setProperty('--lineae-'+key,String(value)));
        }
        return {...(usesXe()?xeMathOptions(preamble):{}),...packageOptions};
      }
      function editingOptions() {
        const options=mathOptions();
        return {inline:!node.isBlock, xe:usesXe(), macros:options.macros, numeric:options.numeric, alphabet, intLimits:options.intLimits === true &&
          !node.attrs.latex.includes('\\displaylimits')};
      }
      function documentValue(value) {
        const options=editingOptions();
        let source=options.numeric?.restore(value)??value;
        if (alphabet && alphabet.command !== alphabet.editorCommand) {
          source = source.replace(new RegExp('\\\\' + alphabet.editorCommand + '(?![A-Za-z])'),
            '\\' + alphabet.command);
        }
        return mathDocumentSource(options.intLimits?source.replace(projectedIntegralLimits,'$1'):source,node.attrs.latex,options);
      }
      let appliedIntLimits=editingOptions().intLimits;
      let appliedMacros=JSON.stringify(mathOptions().macros);
      function refreshMathOptions() {
        const alphabetChanged=refreshAlphabet();
        const options=editingOptions();
        const macros=JSON.stringify(options.macros);
        const preamble=editor.state.doc.attrs.layoutPreamble??'';
        refreshTypesetting(preamble);
        if (preamble !== appliedColorPreamble) {
          appliedColorPreamble=preamble;
          field._setOptions(colorFieldOptions(preamble));
        }
        if (!alphabetChanged && options.intLimits===appliedIntLimits && macros===appliedMacros) return;
        appliedIntLimits=options.intLimits;
        if(macros!==appliedMacros){
          appliedMacros=macros;
          field._setOptions({macros:{...baseMacros,...options.macros}});
        }
        fieldSpelling.delete(field);
        assignFieldValue(field,mathFieldSource(node.attrs.latex,options));
        lastFieldValue=field.value;
      }
      field.textContent = mathFieldSource(node.attrs.latex, editingOptions());
      queueMicrotask(()=>{if(field.isConnected)refreshMathOptions();});
      dom.refreshMathOptions=refreshMathOptions;
      const historySelections=new Map();
      let applyingHistory=false;
      function rememberSelection(){
        const model=field._mathfield?.model;
        if(applyingHistory||!model||!field.hasFocus())return;
        const numberedAlign=node.isBlock&&/^\s*\\begin\{align\}/.test(node.attrs.latex);
        const same=numberedAlign
          ? alignmentEditorValue(field.value,node.attrs.latex)===normalizeWithScratch(node.attrs.latex,editingOptions())
          : documentValue(field.value).trim()===node.attrs.latex.trim();
        if(!same)return;
        const {ranges,direction}=field.selection;
        historySelections.set(node.attrs.latex,{paths:ranges.map(range=>range.map(offset=>mathPositionPath(model,offset))),direction,
          ...(numberedAlign?{value:field.value}:{})});
        if(historySelections.size>64)historySelections.delete(historySelections.keys().next().value);
      }
      field.addEventListener('lineae-before-math-history',()=>{
        flushField();
        rememberSelection();
        applyingHistory=true;
      });
      field.addEventListener('lineae-after-math-history',()=>{
        const selection=historySelections.get(node.attrs.latex);
        try {
          const model=field._mathfield?.model;
          if(field.isConnected&&selection&&model){
            const ranges=selection.paths.map(path=>path.map(endpoint=>mathOffsetAtPath(model,endpoint)));
            if(ranges.every(range=>range.every(offset=>offset>=0&&offset<=field.lastOffset))){
              field.selection={ranges,direction:selection.direction};
            }
          }
        }finally{applyingHistory=false;}
      });
      field.addEventListener('beforeinput',rememberSelection);
      dom.append(handle, field);
      const numbers = document.createElement('span');
      numbers.className = 'math-equation-numbers';
      let numberSignature;
      function renderNumbers() {
        if (!node.isBlock) return;
        const left=mathOptions().numberOnLeft===true;
        const rows = documentNumbers(editor.state.doc).objects.get(getPos())?.rows??numberedMathRows(node.attrs);
        const labels=rows.map(row=>row.tag!==undefined
          ?['tag',row.tagStar?row.tag:'('+row.tag+')']
          :row.unnumbered?[]:['number',row.number==null?null:String(row.number)]);
        const signature=JSON.stringify([left,labels]);
        if(signature===numberSignature)return;
        numberSignature=signature;
        numbers.style.left=left?'.4em':'';
        numbers.style.right=left?'auto':'';
        dom.dataset.numbered = String(labels.some(([kind])=>kind!==undefined));
        numbers.replaceChildren(...labels.map(([kind,value]) => {
          const number = document.createElement('span');
          if(kind)number.className='math-equation-'+kind;
          if(kind==='tag')number.textContent=value;
          else if(kind==='number'&&value!==null)number.dataset.equationValue=value;
          return number;
        }));
      }
      dom.refreshNumbers=renderNumbers;
      if (node.isBlock) dom.append(numbers);
      renderNumbers();

      // A repeated structural key inserts the literal character.
      let pendingKey = null;
      let pendingDollar = false;
      let oneScript = null;
      let exitedStyleAt = null;
      let replacedOperator = null;
      let pointerFocus = 0;
      let leftDuringFocus = false;
      let scriptCleanupQueued = false;
      let lastFieldValue, creatingRows=false;
      function enterLine() {
        if(!node.isBlock)return;
        field.focus();
        try { addDisplayLine(field,node.attrs.splitDisplay,()=>{creatingRows=true;}); }
        finally { creatingRows=false; }
      }
      function commitField() {
        if (!field.isConnected || !field._mathfield || alphabet?.aliasProjection) return;
        const position = getPos();
        // ProseMirror may reuse a node view for an equal replacement node.
        // Its object identity is not an editing version; its content is.
        if (!Number.isInteger(position) || !editor.state.doc.nodeAt(position)?.eq(node)) return;
        let value = editedFieldValue(field, node.attrs.latex);
        let alphabetSource = null;
        // Replacing all selected glyphs can drop MathLive's variant.
        // A contiguous replacement still belongs to the author's command.
        if (alphabet && usesXe()) {
          const preamble = editor.state.doc.attrs.layoutPreamble;
          const wrapper = alphabet.wrapped ? alphabet.command : undefined;
          let proposed;
          let supported;
          if (alphabet.adjacent || alphabet.nested || alphabet.operatorLimits || alphabet.compound || alphabet.accent) {
            proposed = containedMathLatex(node.attrs.latex, value, field, editingOptions());
            supported = proposed && verifiedXeAlphabet(proposed, preamble);
            if (!supported) proposed = replaceXeAlphabetAtom(node.attrs.latex, value, wrapper);
          } else {
            let projected = value.trim();
            if (alphabet.style) {
              // MathLive can serialize a localized style as {\scriptstyle B}.
              const content = projected.startsWith('{') && projected.endsWith('}')
                ? projected.slice(1, -1).trimStart() : projected;
              if (content.startsWith(alphabet.style) && !/[A-Za-z]/.test(content[alphabet.style.length] ?? ''))
                projected = content.slice(alphabet.style.length).trim();
            }
            const letters = alphabet.mixed ? projected.replace(/\\mathnormal\{([^{}]+)\}/g, '$1') :
              new RegExp('^\\\\' + alphabet.editorCommand + '\\{([^{}]+)\\}$').exec(projected)?.[1] ?? projected;
            proposed = replaceXeAlphabetArgument(node.attrs.latex, letters, wrapper);
          }
          supported ||= proposed && verifiedXeAlphabet(proposed, preamble);
          // Adding a term beside a verified glyph run changes its renderer.
          // Keep the authored run intact and require a reversible projection
          // for the entire new expression before leaving alphabet mode.
          if(!supported&&editingOptions().inline){
            const original=node.attrs.latex;
            const extended=containedMathLatex(original,value,field,editingOptions());
            const added=extended?.startsWith(original)?extended.slice(original.length)
              :extended?.endsWith(original)?extended.slice(0,-original.length):'';
            if(added&&(/^[+-]/.test(added)||/[+-]$/.test(added))&&packageFormulaMacros(extended,formulaBindings)){
              proposed=extended;
              supported=true;
            }
          }
          alphabetSource = supported ? proposed : node.attrs.latex;
          const shown = mathFieldSource(alphabetSource, editingOptions());
          if (field.value !== shown) {
            assignFieldValue(field, shown, {silenceNotifications:true});
            field.position = field.lastOffset;
            value = editedFieldValue(field, node.attrs.latex);
          }
          if (!supported) {
            lastFieldValue = field.value;
            const status = document.querySelector('#status');
            if (status) {
              status.hidden = false;
              status.textContent = t('此公式的这项更改需要在源码中完成。', 'Make this formula change in Source.');
            }
            return;
          }
        }
        const options=editingOptions();
        let latex = alphabetSource ?? containedMathLatex(node.attrs.latex, value, field, options) ?? documentValue(value);
        latex=options.numeric?.restore(latex)??latex;
        if(node.attrs.latex===latex&&Object.keys(options.macros).length){
          const projected=options.numeric?.project(latex)??latex;
          const recovered=changedMacroArgument(projected,field,options);
          if(recovered!==undefined){
            const model=field._mathfield.model,{ranges,direction}=field.selection;
            const paths=ranges.map(range=>range.map(offset=>mathPositionPath(model,offset)));
            if(recovered!=null)latex=options.numeric?.restore(recovered)??recovered;
            // MathLive skips setValue when the unexpanded spelling matches,
            // even if an edit changed only the expansion. Reset that stale
            // model synchronously before restoring its selection.
            else assignFieldValue(field,'',{silenceNotifications:true});
            assignFieldValue(field,mathFieldSource(latex,options),{silenceNotifications:true});
            const restored=paths.map(range=>range.map(path=>mathOffsetAtPath(field._mathfield.model,path)));
            if(restored.every(range=>range.every(offset=>offset>=0)))field.selection={ranges:restored,direction};
            if(recovered===null){
              const status=document.querySelector('#status');
              if(status){status.hidden=false;status.textContent=t('无法唯一定位宏参数，请在源码中编辑此公式','The macro argument is ambiguous. Edit this formula in Source.');}
            }
            value=editedFieldValue(field,latex);
          }
        }
        lastFieldValue = field.value;
        if (node.attrs.latex === latex) return;
        if(latex.includes('\\sqrt[')){
          const depth=indexedRootDepth(latex);
          if(depth>8 && depth>indexedRootDepth(node.attrs.latex)){
            assignFieldValue(field,mathFieldSource(node.attrs.latex,options),{silenceNotifications:true});
            lastFieldValue=field.value;
            field.dispatchEvent(new Event('lineae-after-math-history'));
            const status=document.querySelector('#status');
            if(status){status.hidden=false;status.textContent=t('带根指数的根式最多嵌套八层','Indexed radicals support eight nested levels');}
            return;
          }
        }
        fieldSpelling.set(field, {latex, value});
        // Updating the atom's attribute keeps its mapped decorations and focused field.
        const tr=editor.state.tr.setNodeAttribute(position, 'latex', latex);
        if(node.isBlock){
          const split=Boolean((creatingRows||node.attrs.splitDisplay) && splitRows(field._mathfield.model));
          if(split!==node.attrs.splitDisplay)tr.setNodeAttribute(position,'splitDisplay',split);
        }
        editor.view.dispatch(tr.setMeta('lineae-math-field-input', true));
        rememberSelection();
      }
      function flushField() {
        // MathLive can deliver its input event on the next animation frame.
        // Transfer the last keystroke before the outer selection moves.
        if(lastFieldValue!==undefined&&(lastFieldValue!==field.value||Object.keys(mathOptions().macros).length))commitField();
      }
      const finish = backward => {
        pointerFocus++;
        commitUnclosedFences(field);
        clearEmptyScripts(field);
        flushField();
        leftDuringFocus = Boolean(field._mathfield?.focusBlurInProgress);
        field.blur();
        leaveFormula(editor,getPos(),node,backward);
      };
      const ambiguous = {
        '_': ['moveToSubscript', '\\_'],
        '^': ['moveToSuperscript', '\\text{ˆ}'],
        '/': [['insert', '\\frac{#@}{#?}'], '/'],
      };
      let coveredGlyph = null;
      field.addEventListener('pointerup', event => {
        if(event.button===0 && field.isConnected && mathPointerField===field)focusMathKeyboard(field);
        const glyph=coveredGlyph;
        coveredGlyph=null;
        if (!glyph || glyph.pointer!==event.pointerId || !field.selectionIsCollapsed ||
            Math.hypot(event.clientX-glyph.x,event.clientY-glyph.y)>2) return;
        const offset=field._mathfield?.model.offsetOf(glyph.atom);
        if (Number.isInteger(offset) && offset>=0) field.position=offset;
      },true);
      field.addEventListener('pointerdown', event => {
        coveredGlyph=null;
        pendingKey = null;
        pendingDollar = false;
        replacedOperator = null;
        oneScript = null;
        exitedStyleAt = null;
        // A freshly moved/undone node can still have a queued outer-editor focus.
        // Finish the explicit formula click after that frame without moving its caret.
        if (event.button !== 0 || event.shiftKey) return;
        leftDuringFocus = false;
        const focusRequest=++pointerFocus;
        const model=field._mathfield?.model;
        const target=event.composedPath().find(element=>element?.dataset?.atomId);
        if (model && target) {
          const scale=field.lineaePointerScale();
          const x=event.clientX/scale,y=event.clientY/scale;
          let atom;
          for(let i=0;i<=field.lastOffset;i++) {
            const candidate=model.at(i);
            if(String(candidate?.id)===target.dataset.atomId) { atom=candidate; break; }
          }
          // A structure's layout span can cover a child glyph (notably a
          // denominator). Use the visible leaf and its real model boundary.
          // Keep the native drag and range-selection path intact.
          if(atom && target.querySelector('[data-atom-id]')){
            const leaves=[...target.querySelectorAll('[data-atom-id]')].filter(leaf=>{
              if(!leaf.textContent.trim() || leaf.querySelector('[data-atom-id]'))return false;
              const r=leaf.getBoundingClientRect();
              return x>=r.left && x<=r.right && y>=r.top && y<=r.bottom;
            });
            if(leaves.length===1){
              const leaf=leaves[0],rect=leaf.getBoundingClientRect();
              for(let offset=0;offset<=field.lastOffset;offset++){
                const child=model.at(offset);
                if(String(child?.id)!==leaf.dataset.atomId)continue;
                const right=x>=rect.left+rect.width/2;
                const after=getComputedStyle(leaf).direction==='rtl'?!right:right;
                const boundary=after?child:child.leftSibling;
                if(boundary)coveredGlyph={atom:boundary,pointer:event.pointerId,x:event.clientX,y:event.clientY};
                break;
              }
            }
          }
          if(!coveredGlyph && atom?.type==='genfrac') {
            const box=field.shadowRoot?.querySelector('[data-atom-id="'+atom.id+'"]')?.getBoundingClientRect();
            if(box && Math.abs(x-box.right)<=Math.max(3,box.height*.1) &&
                y>=box.top && y<=box.bottom) {
              event.preventDefault(); event.stopImmediatePropagation();
              field.focus();
              field.position=model.offsetOf(atom);
              return;
            }
          }
        }
        requestAnimationFrame(() => {
          if(field.isConnected&&focusRequest===pointerFocus&&mathPointerField===field){
            focusMathKeyboard(field);
          }
        });
      },true);
      field.addEventListener('focus', () => {
        lastFieldValue ??= field.value;
        leftDuringFocus = false;
        field.setAttribute('data-lineae-editing','');
        if(field._setOptions)field._setOptions({smartFence:smartFences!==false});
      });
      function finishBlur() {
        if (!field.isConnected || field.hasAttribute('data-lineae-command-open')) return;
        // MathLive can still report focus during a native blur.
        if (field._mathfield?.focusBlurInProgress ? field.matches(':focus-within') : field.hasFocus()) return;
        field.removeAttribute('data-lineae-editing');
        clearEmptyScripts(field);
        flushField();
      }
      field.addEventListener('lineae-close-math-command', finishBlur);
      field.addEventListener('compositionstart', () => enterEmptyOperatorBody(field), true);
      field.addEventListener('paste', event => {
        if (!event.defaultPrevented && event.clipboardData?.types.length) enterEmptyOperatorBody(field);
      }, true);
      field.addEventListener('blur', event => {
        field._setOptions?.({smartFence:false});
        if (event.relatedTarget || leftDuringFocus) {
          pointerFocus++;
          if (field._mathfield?.focusBlurInProgress) leftDuringFocus = true;
        }
        if (field.hasAttribute('data-lineae-command-open')) return;
        field.removeAttribute('data-lineae-editing');
        pendingKey=null; pendingDollar=false; oneScript=null; replacedOperator=null;
        // The command palette takes focus, so a blank subscript typed with "_"
        // must survive until the chosen command is inserted into it.
        queueMicrotask(finishBlur);
      });
      field.addEventListener('selection-change',()=>{
        rememberSelection();
        if (scriptCleanupQueued) return;
        scriptCleanupQueued=true;
        queueMicrotask(()=>{
          scriptCleanupQueued=false;
          if(field.isConnected && !field.hasAttribute('data-lineae-command-open') && caretCollapsed(field))
            clearEmptyScripts(field,field.hasFocus());
        });
        queueMicrotask(()=>{
          if(!field.isConnected)return;
          const [from,to]=field.selection?.ranges?.[0]??[field.position,field.position];
          window.dispatchEvent(new CustomEvent('lineae-math-selection', {detail:{field, position:getPos(), from, to, collapsed:from===to}}));
        });
      });
      field.addEventListener('lineae-commit-fences', () => commitUnclosedFences(field));

      for(const type of ['copy','cut'])field.addEventListener(type,event=>{
        const projection=editingOptions().numeric;
        const selected=field.selection;
        if(!projection||!event.clipboardData||selected.ranges.length!==1)return;
        const [from,to]=selected.ranges[0];
        if(from===to)return;
        const value=field.getValue(Math.min(from,to),Math.max(from,to));
        const latex=projection.restore(value);
        if(latex===value)return;
        event.preventDefault();
        event.stopImmediatePropagation();
        event.clipboardData.setData('text/plain',latex);
        event.clipboardData.setData('application/x-latex',latex);
        if(type==='cut')field.executeCommand('deleteBackward');
      },{capture:true});
      field.addEventListener('input', commitField);
      // MathLive's keyboard sink can notify input before its model changes.
      // Commit the completed key before a subsequent command can reverse it.
      field.addEventListener('keyup', event => { if (!event.isComposing) flushField(); });
      field.addEventListener('lineae-flush-math-input', flushField);
      let leavingStructure = false;
      field.addEventListener('lineae-leave-formula',()=>finish(false));
      field.addEventListener('lineae-math-newline',enterLine);
      field.addEventListener('lineae-leave-math-environment', () => {
        leavingStructure = true;
        try { if (leaveEnvironment(field)) clearEmptyScripts(field); }
        finally { leavingStructure = false; }
      });
      field.addEventListener('lineae-math-builtin', event => {
        const {command,backward}=event.detail;
        if(command==='palette') {
          // The first character of a new inline field may still be awaiting
          // normalization to displaystyle. Save its mapped selection before
          // the completion session takes a snapshot and temporarily owns focus.
          flushField();
          dom.dispatchEvent(new CustomEvent('lineae-math-command',{bubbles:true,detail:{field}}));
        } else if(command==='nextSlot'||command==='previousSlot') {
          const next=command==='nextSlot'&&replacedOperator?.arrow&&caretCollapsed(field)&&
            field.value===replacedOperator.after&&field.position===replacedOperator.position
            ?arrowTurns[replacedOperator.arrow]:null;
          if(next) {
            field.selection={ranges:[[field.position-1,field.position]]};
            field.executeCommand(['insert',next]);
            replacedOperator={...replacedOperator,after:field.value,position:field.position,arrow:next};
            field.dispatchEvent(new Event('input',{bubbles:true}));
          } else {
            pendingKey=null;pendingDollar=false;oneScript=null;replacedOperator=null;
            navigateEmptyMathSlot(field,command==='previousSlot');
          }
        } else if(command==='enterLine') {
          if(!node.isBlock)return;
          enterLine();
        } else if(command==='eraseObject') {
          // Let replacement undo and deletion of an entirely empty field
          // continue through keydown.
          if(replacedOperator)return;
          if(!eraseMathObject(field,backward,node.attrs.splitDisplay))return;
        } else return;
        event.detail.handled=true;
      });
      field.addEventListener('keydown', event => {
        if (event.isComposing || event.keyCode===229 || event.getModifierState?.('AltGraph')) return;
        const plain=!event.ctrlKey&&!event.metaKey&&!event.altKey;
        const consume=()=>{event.preventDefault();event.stopImmediatePropagation();};
        if (plain && Array.from(event.key).length === 1 && !['^','_','$'].includes(event.key)) {
          enterEmptyOperatorBody(field);
        }
        const scriptCharacter=/^[^\s^_/$\\]$/u.test(event.key);
        if (oneScript && plain && scriptCharacter &&
            !(event.key==='-' && oneScript.branch==='subscript')) {
          const atom=field._mathfield?.model?.at(field.position);
          if (atom?.parent===oneScript.parent && atom.parentBranch===oneScript.branch) {
            consume();
            oneScript=null; pendingKey=null;
            field.executeCommand(['typedText',event.key]);
            field.executeCommand('moveAfterParent');
            field.dispatchEvent(new Event('input',{bubbles:true}));
            return;
          }
        }
        if(event.key!=='ArrowRight') exitedStyleAt=null;
        if (!['Shift','Control','Alt','Meta','^','_'].includes(event.key) &&
          (!plain || ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape','Backspace','Enter','Tab'].includes(event.key))) oneScript=null;
        if (!['Shift','Control','Alt','Meta','$'].includes(event.key)) pendingDollar=false;
        if (replacedOperator && !['Shift','Control','Alt','Meta'].includes(event.key)) {
          const previous=replacedOperator;
          replacedOperator=null;
          if (plain && event.key==='Backspace' && field.value===previous.after && field.position===previous.position && caretCollapsed(field)) {
            consume();
            assignFieldValue(field,previous.before);
            field.selection=previous.selection;
            field.dispatchEvent(new Event('input',{bubbles:true}));
            return;
          }
        }
        if (plain && event.key === '>' && caretCollapsed(field) && field.position>0) {
          const pair=[['\\leftarrow','\\leftrightarrow'],['\\Leftarrow','\\Leftrightarrow'],['\\le','\\Leftrightarrow']]
            .find(([command])=>field.value.endsWith(command));
          if(pair) {
            consume();
            const before=replacedOperator?.before??field.value;
            const selection=replacedOperator?.selection;
            field.selection={ranges:[[field.position-1,field.position]]};
            field.executeCommand(['insert',pair[1]]);
            replacedOperator={before,selection,after:field.value,position:field.position,arrow:pair[1]};
            field.dispatchEvent(new Event('input',{bubbles:true}));
            return;
          }
        }
        if (plain && ['=','>','-'].includes(event.key) && caretCollapsed(field) && field.position>0) {
          const end=field.position;
          const prefix=field.getValue(end-1,end);
          const replacement=operatorPairs[prefix+event.key];
          if(replacement) {
            consume();
            field.selection={ranges:[[end-1,end]]};
            field.executeCommand(['insert',prefix+event.key]);
            const before=field.value, selection=structuredClone(field.selection);
            field.selection={ranges:[[end-1,field.position]]};
            field.executeCommand(['insert',replacement]);
            replacedOperator={before,selection,after:field.value,position:field.position,arrow:replacement};
            field.dispatchEvent(new Event('input',{bubbles:true}));
            return;
          }
        }
        if (plain && node.isBlock && event.key==='Enter') { consume(); return; }
        if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') &&
            !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
            field.selection.ranges.every(([start,end])=>start===end)) {
          const backward=event.key==='ArrowLeft';
          const style=field.position>0 && /^\\(?:math(?:bf|rm|it|cal|bb|sf|tt|frak|scr)|boldsymbol|operatorname)\*?\{/.exec(field.getValue(field.position-1,field.position))?.[0];
          if (!backward && exitedStyleAt!==field.position && style &&
              !field.getValue(field.position,field.position+1).startsWith(style)) {
            consume(); leaveEnvironment(field); exitedStyleAt=field.position; return;
          }
          if (field.position===(backward?0:field.lastOffset)) {
            event.preventDefault(); event.stopImmediatePropagation();
            finish(backward);
            return;
          }
        }
        if (plain && !event.shiftKey && caretCollapsed(field) &&
            (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && field.mode === 'text') {
          consume();
          field.position=Math.max(0,Math.min(field.lastOffset,field.position+(event.key==='ArrowRight'?1:-1)));
          return;
        }
        if (!event.ctrlKey && !event.metaKey && !event.altKey && ambiguous[event.key]) {
          event.preventDefault(); event.stopPropagation();
          if (event.repeat) return;
          const [command, literal] = ambiguous[event.key];
          if (pendingKey?.key === event.key) {
            const previous = pendingKey;
            pendingKey = null;
            oneScript = null;
            field.value = previous.value;
            field.selection = previous.selection;
            field.executeCommand(['insert', literal]);
            field.dispatchEvent(new Event('input',{bubbles:true}));
          } else {
            pendingKey = { key: event.key, value: field.value, selection: structuredClone(field.selection) };
            field.executeCommand(command);
            if (event.key==='^' || event.key==='_') {
              const atom=field._mathfield?.model?.at(field.position);
              oneScript=atom && { parent:atom.parent, branch:atom.parentBranch };
            }
          }
          return;
        }
        if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) pendingKey = null;
        if (plain && event.key === '$') {
          event.preventDefault();
          event.stopPropagation();
          if (emptyMath(field.value) && !node.isBlock) {
            const position = getPos();
            insertFormula(editor, true, '', { from: position, to: position + node.nodeSize });
          } else if (!node.isBlock || pendingDollar) finish(false);
          else pendingDollar=true;
          return;
        }
        if (event.key === 'Backspace' && emptyMath(field.value)) {
          event.preventDefault();
          event.stopPropagation();
          const position = getPos();
          pointerFocus++;
          const previous=node.isBlock ? TextSelection.findFrom(editor.state.doc.resolve(position),-1,true) : null;
          const comments=node.isBlock && mathSourceComments(node.attrs.latex);
          const following=editor.state.doc.nodeAt(position+node.nodeSize);
          const end=position+node.nodeSize+(comments && following?.type.name==='paragraph' &&
            following.attrs.afterDisplay && !following.content.size?following.nodeSize:0);
          const tr=comments
            ? editor.state.tr.replaceWith(position,end,editor.schema.nodes.paragraph.create())
            : editor.state.tr.delete(position,position+node.nodeSize);
          tr.setMeta('lineae-math-delete',true);
          tr.setSelection(previous ? previous.map(tr.doc,tr.mapping) : TextSelection.near(tr.doc.resolve(position),-1));
          editor.view.focus();
          editor.view.dispatch(tr.scrollIntoView());
        }
      }, true);
      field.addEventListener('input', event => {
        if (!oneScript || event.isComposing || !['insertText','insertCompositionText'].includes(event.inputType)) return;
        if (event.data==='-' && oneScript.branch==='subscript') return;
        const script=oneScript;
        const atom=field._mathfield?.model?.at(field.position);
        const inScript=atom?.parent===script.parent && atom.parentBranch===script.branch;
        // MathLive may deliver the base character's input after entering a script.
        // Its first atom marks the slot before any script character.
        if(inScript && atom.type==='first')return;
        oneScript=null;
        if(inScript)field.executeCommand('moveAfterParent');
      });
      field.addEventListener('move-out', event => {
        event.preventDefault();
        if (leavingStructure) return;
        if (['forward','backward'].includes(event.detail.direction)) finish(event.detail.direction === 'backward');
      });
      field.addEventListener('mount', () => {
        lastFieldValue ??= field.value;
        // On reconnection MathLive restores only its reflected attributes.
        if(!configuredBeforeMount)configureField();
        configuredBeforeMount=false;
        installMathFieldStyle(field, {matchLineHeight:true});
        field.toggleAttribute('data-lineae-editing',field.hasFocus());
        // MathLive completes onFocus on a timer and ignores onBlur until then.
        // If focus has already left the field, that timer must not take the
        // next keystroke or interrupt composition in the newly focused editor.
        const mathfield = field._mathfield;
        const keyboard = mathfield?.keyboardDelegate;
        if (keyboard) {
          const focusKeyboard = keyboard.focus;
          const moveKeyboard = keyboard.moveTo;
          // A composited page contains MathLive's fixed IME input. Convert the
          // viewport caret coordinates before the browser scrolls to that input.
          keyboard.moveTo = (x, y) => {
            const parent = field.shadowRoot?.querySelector('[part~="keyboard-sink"]')?.offsetParent;
            if (!parent) return moveKeyboard.call(keyboard, x, y);
            const rect = parent.getBoundingClientRect(), scale = layoutScale(parent) || 1;
            return moveKeyboard.call(keyboard,
              (x - rect.left) / scale - parent.clientLeft,
              (y - rect.top) / scale - parent.clientTop);
          };
          keyboard.focus = (...args) => {
            if (!leftDuringFocus || field.matches(':focus-within')) return focusKeyboard.apply(keyboard, args);
            leftDuringFocus = false;
            // Finish the ignored blur after MathLive has finished its focus callback.
            queueMicrotask(() => {
              if (field._mathfield === mathfield && !field.matches(':focus-within'))
                mathfield.onBlur({dispatchEvents:false});
            });
          };
          field.addEventListener('unmount', () => {
            keyboard.focus = focusKeyboard;
            keyboard.moveTo = moveKeyboard;
            leftDuringFocus = false;
          }, {once:true});
        }
        const root=field.shadowRoot;
        if (!root) return;
        let hadOperands = false;
        const markIntegrands=active=>{
          const model=field._mathfield?.model;
          if (!model) return;
          const caret=active ? model.at(field.position) : null;
          const emptyCell=caret?.type==='first' && caretCollapsed(field) &&
            Array.isArray(caret.parentBranch) && caret.parent.branch(caret.parentBranch)?.length===1;
          const renderedCaret=emptyCell && root.querySelector('.ML__mtable .ML__caret');
          field.toggleAttribute('data-empty-matrix-cell', Boolean(renderedCaret));
          const ids=new Set(),operatorLetters=new Set();
          for (const atom of model.atoms) {
            // Typed letters in a newly inserted operator lack the upright
            // style MathLive sets on parse. Leave the authored LaTeX intact.
            if(/^\\operatorname\*?$/.test(atom.command)){
              for(const child of atom.body??[]){
                if(child.id && !child.style?.variantStyle && /^[A-Za-z]$/.test(child.value))
                  operatorLetters.add(String(child.id));
              }
            }
            if (bodyOperator(atom)) {
              if (atom.id) ids.add(String(atom.id));
              for (const child of atom.body ?? []) if (child.id) ids.add(String(child.id));
            }
          }
          // MathLive may replace these boxes on blur. Keep the semantic
          // operand addressable while CSS hides its editing highlight.
          if (!ids.size && !hadOperands && !operatorLetters.size) return;
          hadOperands = ids.size > 0;
          for (const element of root.querySelectorAll('[data-atom-id]')) {
            if(operatorLetters.has(element.dataset.atomId))element.classList.replace('ML__mathit','ML__cmr');
            element.toggleAttribute('data-lineae-integrand',ids.has(element.dataset.atomId));
          }
        };
        const rendered = () => {
          const active = field.ownerDocument.activeElement===field;
          markIntegrands(active);
          // A newly shaped inline field can also move the focused prose
          // caret. The native overlay filters these notifications by block.
          if (active || field.ownerDocument.body.classList.contains('native-tex-rich-edit'))
            dom.dispatchEvent(new Event('lineae-math-position',{bubbles:true}));
        };
        const observer=new MutationObserver(rendered);
        observer.observe(root,{subtree:true,childList:true});
        field.addEventListener('focus', rendered);
        field.addEventListener('blur', rendered);
        field.addEventListener('unmount',()=>{
          observer.disconnect();
          field.removeEventListener('focus', rendered);
          field.removeEventListener('blur', rendered);
        },{once:true});
        rendered();
      });
      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false;
          const sourceChanged = next.attrs.latex !== node.attrs.latex;
          node = next;
          dom.dataset.latex = node.attrs.latex;
          renderNumbers();
          refreshMathOptions();
          if (sourceChanged) {
            if (documentValue(field.value) !== node.attrs.latex) {
              // Restore the editing representation along with its caret paths.
              // A root sibling typed after aligned maps to the last source row,
              // but moving it into the array here would invalidate those paths.
              const latex=historySelections.get(node.attrs.latex)?.value??mathFieldSource(node.attrs.latex,editingOptions());
              const spelling=fieldSpelling.get(field);
              if (spelling?.latex !== node.attrs.latex || spelling.value !== field.value) {
                fieldSpelling.delete(field);
                if (field.value !== latex) assignFieldValue(field,latex);
                const model=field._mathfield?.model;
                if (model) model.root.verbatimLatex=latex;
              }
            }
            lastFieldValue = field.value;
          }
          return true;
        },
        stopEvent: event => !['dragstart','dragend','dragover','dragenter','dragleave','drop'].includes(event.type) && event.target !== handle,
        ignoreMutation: () => true,
      };
    };
  },
});

export const MathBlock = MathNode.extend({
  name: 'mathBlock',
  addAttributes() {
    return {...this.parent(), splitDisplay:{default:false,rendered:false}, labelSource:{default:null,rendered:false}, labelBefore:{default:false,rendered:false},
      mathWrappers:{default:null,rendered:false}, mathWrapperRoot:{default:null,rendered:false},
      mathArrayColumnSep:{default:null,rendered:false}};
  },
  group: 'block',
  inline: false,
  parseHTML: () => [{ tag: 'div[data-math-block]', getAttrs: dom => ({ latex: dom.dataset.latex ?? dom.textContent, display: true }) }],
  renderHTML: ({ node }) => ['div', { 'data-math-block': '', 'data-latex': node.attrs.latex }, node.attrs.latex],
});
