const modifiers = ['ctrl', 'alt', 'shift', 'meta'];
const aliases = new Map([
  ['control', 'ctrl'], ['cmd', 'meta'], ['command', 'meta'], ['option', 'alt'],
  ['`', 'backtick'], ['-', 'minus'], ['=', 'equal'], ['+', 'plus'], [' ', 'space'], ['spacebar','space'],
  ['backslash', '\\'],
  ['comma', ','],
]);

function canonicalKey(value) {
  const lower = value.toLowerCase();
  return aliases.get(lower) ?? lower;
}

function parseStroke(stroke, isMac) {
  const shiftedLetter = /^\p{Lu}$/u.test(stroke.split('+').at(-1));
  const parts = stroke.split('+').map(canonicalKey);
  const key = parts.pop();
  const held = parts.map(part => part === 'mod' ? (isMac ? 'meta' : 'ctrl') : part);
  if (shiftedLetter && !held.includes('shift')) held.push('shift');
  if (!key || modifiers.includes(key) || held.some(part => !modifiers.includes(part)) ||
      new Set(held).size !== held.length ||
      !(/^[\p{L}\p{N}\p{P}\p{S}]$/u.test(key) || /^(f[1-9]|f1\d|f2[0-4]|arrow(up|down|left|right)|enter|escape|tab|home|end|page(up|down)|backspace|delete|backtick|minus|equal|plus|space)$/.test(key))) {
    throw new Error(`Invalid keystroke: ${stroke}`);
  }
  return [...modifiers.filter(part => held.includes(part)), key].join('+');
}

export function shortcutSequence(shortcut, isMac) {
  const [first, second, ...extra] = shortcut.trim().split(/\s+/).map(stroke => parseStroke(stroke, isMac));
  if (extra.length || second === 'escape') throw new Error('Invalid shortcut: ' + shortcut);
  return {first, second};
}

function overlaps(left, right) {
  return left.first === right.first && (!left.second || !right.second || left.second === right.second);
}

export const shortcutContexts = Object.freeze({
  body: ['table', 'paragraph', 'editor', 'system', 'global'],
  nativeTable: ['table', 'editor', 'system', 'global'],
  nativeParagraph: ['paragraph', 'editor', 'system', 'global'],
  nativeMath: ['math', 'editor', 'system', 'global'],
  math: ['math', 'system', 'global'],
  source: ['source', 'system', 'global'],
});

export function shortcutConflicts(bindings, scope, sequence) {
  const contexts = Object.values(shortcutContexts).filter(scopes => scopes.includes(scope));
  const entries = other => (bindings.scopes.get(other) ?? []).filter(entry => overlaps(entry, sequence));
  const shared = [...new Set(contexts.flat())].filter(other => other !== scope).flatMap(entries);
  return {conflict: entries(scope)[0] ?? null, shared};
}

export function compileKeybindings(config, { isMac = false } = {}) {
  const { chordTimeoutMs = 1500, ...sections } = config;
  const scopes = new Map();
  for (const [scope, bindings] of Object.entries(sections)) {
    const entries = [];
    for (const [command, value] of Object.entries(bindings)) {
      if (value === null) continue;
      for (const shortcut of Array.isArray(value) ? value : [value]) {
        if (typeof shortcut !== 'string') throw new Error(`Invalid shortcut for ${scope}.${command}`);
        const {first, second} = shortcutSequence(shortcut, isMac);
        const conflict = entries.find(entry => overlaps(entry, {first, second}));
        if (conflict?.command === command && conflict.first === first && conflict.second === second) continue;
        if (conflict) throw new Error(`Conflicting shortcuts in ${scope}: ${conflict.command}, ${command}`);
        entries.push({ scope, command, first, second });
      }
    }
    scopes.set(scope, entries);
  }
  return { scopes, chordTimeoutMs };
}

function eventStroke(event) {
  let key = event.key;
  if ((event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) &&
      /^Digit\d$/.test(event.code) && !/^\d$/.test(key)) key = event.code.slice(-1);
  if ((event.ctrlKey || event.altKey || event.metaKey) && /^Key[A-Z]$/.test(event.code) && !/^[a-z]$/i.test(key)) {
    key = event.code.slice(-1);
  }
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
    const punctuation = { Equal:'equal', Backquote:'backtick', Minus:'minus', Comma:',', Period:'.',
      Slash:'/', Backslash:'\\', BracketLeft:'[', BracketRight:']', Semicolon:';', Quote:"'" };
    key = punctuation[event.code] ?? key;
  }
  const flags = [event.ctrlKey, event.altKey, event.shiftKey, event.metaKey];
  return [...modifiers.filter((_, index) => flags[index]), canonicalKey(key)].join('+');
}

function releasedPrefixModifiers(first, stroke) {
  const prefix = first.split('+').slice(0, -1);
  const parts = stroke.split('+');
  const key = parts.pop();
  return [...parts.filter(part => !prefix.includes(part)), key].join('+');
}

function ignoredKey(event,allowGrave=false){
  return event.defaultPrevented||['Process','Unidentified'].includes(event.key)||
    (event.key==='Dead'&&!allowGrave&&!(event.altKey&&/^Key[A-Z]$/.test(event.code)))||
    event.isComposing||event.keyCode===229||event.getModifierState?.('AltGraph');
}

export function recordedShortcutStroke(event, isMac, prefix) {
  if (event.repeat || ignoredKey(event) || modifiers.includes(canonicalKey(event.key))) return null;
  let stroke = eventStroke(event);
  if (prefix) stroke = releasedPrefixModifiers(parseStroke(prefix, isMac), stroke);
  try { parseStroke(stroke, isMac); } catch { return null; }
  return stroke.split('+').map((part, index, parts) =>
    index < parts.length - 1 && part === (isMac ? 'meta' : 'ctrl') ? 'mod' : part).join('+');
}

export function installKeybindings(target, { getBindings, getContext, run, nativeBindings }) {
  let pending = null;
  let consumedKey = null;
  const consume = event => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  target.addEventListener('pointerdown', () => { pending = null; }, true);
  const cancel=()=>{ pending=null; consumedKey=null; };
  target.addEventListener('blur',cancel);
  target.addEventListener('focusout',cancel,true);
  target.addEventListener('compositionstart',cancel,true);
  target.addEventListener('keyup', event => {
    if ((event.code || event.key) === consumedKey) consumedKey = null;
  }, true);
  target.addEventListener('keydown', event => {
    // Option+grave can arrive as a dead key. Reserve it only for the
    // configured TeX opener, leaving accents available in other contexts.
    const grave=event.key==='Dead'&&event.code==='Backquote'&&event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey;
    if (ignoredKey(event,grave)) {
      pending = null;
      return;
    }
    if (['CapsLock','NumLock','ScrollLock'].includes(event.key)||modifiers.includes(canonicalKey(event.key))) return;
    if (event.key === 'Escape' && pending) { pending = null; return; }
    const physicalKey = event.code || event.key;
    if (event.repeat && physicalKey === consumedKey) { consume(event); return; }
    const bindings = getBindings();
    const context = getContext(event);
    const stroke = eventStroke(event);
    // Match the configured physical key as well as an explicitly bound glyph.
    // A layout may require Shift to type symbols such as $ or +.
    const strokes=new Set([stroke]);
    if(Array.from(event.key).length===1){
      const logical=canonicalKey(event.key);
      const flags=stroke.split('+').slice(0,-1);
      strokes.add([...flags,logical].join('+'));
      if(event.shiftKey&&!/[\p{L}\p{N}]/u.test(event.key))
        strokes.add([...flags.filter(flag=>flag!=='shift'),logical].join('+'));
    }
    const candidates = context.scopes.flatMap(scope => bindings.scopes.get(scope) ?? [])
      .filter(entry => !context.only || entry.command === context.only);
    const previous = pending;
    pending = null;
    if(grave){
      const opener=candidates.find(entry=>entry.command==='literalBacktick'&&entry.first===stroke&&!entry.second);
      if(opener&&run(opener,context,event)!==false)consume(event);
      return;
    }
    if (!event.repeat && previous && previous.element === context.element && previous.bindings === bindings && performance.now() < previous.expires) {
      const second = new Set(Array.from(strokes,key=>releasedPrefixModifiers(previous.first,key)));
      const choices = candidates.filter(entry => entry.first === previous.first && entry.second);
      const match = choices.find(entry => strokes.has(entry.second)) ?? choices.find(entry => second.has(entry.second));
      const result = match && run(match, context, event);
      if (match && result !== false) {
        if (result === 'native') return;
        consumedKey = physicalKey;
        consume(event);
        return;
      }
    }
    // Respect scope precedence, then prefer the physical binding to its
    // layout-dependent glyph or implicit Shift fallback in that scope.
    const rank=[...strokes];
    const matching=candidates.filter(entry=>strokes.has(entry.first)).sort((a,b)=>
      context.scopes.indexOf(a.scope)-context.scopes.indexOf(b.scope)||rank.indexOf(a.first)-rank.indexOf(b.first));
    for (const entry of matching) {
      if (entry.second) {
        if(event.repeat){ consume(event); return; }
        consumedKey=physicalKey;
        pending = { first: entry.first, bindings, element: context.element, expires: performance.now() + bindings.chordTimeoutMs };
        consume(event);
        return;
      }
      const result = run(entry, context, event);
      if (result !== false) {
        if (result !== 'native') consume(event);
        return;
      }
    }
    // Removed/remapped native bindings must not fall through to another
    // editor's default keymap. Outside editing contexts these remain untouched.
    const native = context.scopes.flatMap(scope => nativeBindings?.scopes.get(scope) ?? []);
    if (native.some(entry => strokes.has(entry.first))) consume(event);
  }, true);
}
