// Input surface: a hidden, offscreen textarea is the only DOM text sink.
// All editing goes through real input events (keyboard, IME composition,
// clipboard) and is re-expressed as model edits. No synthetic model
// mutation path exists for the tests to bypass.
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform ?? '');

export class InputSurface {
  constructor(root, handlers) {
    this.handlers = handlers; // {onInsert(text), onDeleteBackward(kind), onDeleteForward(kind),
    //                           onEnter(), onMove(dx, dy, kind), onUndo(), onRedo(),
    //                           onCopy(), onCut(), onPaste(text), onFocus(), onBlur()}
    this.ta = document.createElement('textarea');
    Object.assign(this.ta.style, {
      position: 'fixed', left: '-10000px', top: '-10000px',
      width: '2px', height: '2px', opacity: '0',
      border: '0', padding: '0', margin: '0',
      resize: 'none', outline: 'none', background: 'transparent',
    });
    this.ta.setAttribute('autocapitalize', 'off');
    this.ta.setAttribute('autocorrect', 'off');
    this.ta.setAttribute('spellcheck', 'false');
    this.ta.setAttribute('data-lineae-input', '1');
    root.appendChild(this.ta);
    this.composing = false;
    this.compositionText = '';
    this.bind();
  }

  bind() {
    const ta = this.ta;
    ta.addEventListener('focus', () => this.handlers.onFocus?.());
    ta.addEventListener('blur', () => this.handlers.onBlur?.());
    ta.addEventListener('input', () => {
      if (this.composing) return; // handled by compositionupdate
      const v = ta.value;
      if (v.length) {
        ta.value = '';
        this.handlers.onInsert?.(v);
      }
    });
    ta.addEventListener('compositionstart', () => {
      this.composing = true;
      this.compositionText = '';
    });
    ta.addEventListener('compositionupdate', () => {
      const v = ta.value;
      // The textarea accumulates the composing string; the delta since the
      // last update is what the IME appended/changed.
      if (v.length > this.compositionText.length && v.startsWith(this.compositionText)) {
        this.handlers.onInsert?.(v.slice(this.compositionText.length));
      } else if (v !== this.compositionText) {
        this.handlers.onReplaceComposition?.(v);
      }
      this.compositionText = v;
    });
    ta.addEventListener('compositionend', (e) => {
      const v = ta.value;
      if (v.length < this.compositionText.length && this.compositionText.startsWith(v)) {
        this.handlers.onDeleteBackward?.('char', this.compositionText.length - v.length);
      } else if (v !== this.compositionText) {
        this.handlers.onReplaceComposition?.(v);
      }
      this.composing = false;
      this.compositionText = '';
      ta.value = '';
    });
    ta.addEventListener('keydown', (e) => {
      if (this.composing) {
        if (e.key === 'Escape') {
          // Cancel composition: remove what was composed.
          this.handlers.onCancelComposition?.(this.compositionText.length);
          this.composing = false;
          this.compositionText = '';
          ta.value = '';
          e.preventDefault();
        }
        return; // let the IME handle everything else
      }
      const mod = IS_MAC ? e.metaKey : e.ctrlKey;
      if (mod && !e.altKey) {
        switch (e.key.toLowerCase()) {
          case 'z':
            e.preventDefault();
            if (e.shiftKey) this.handlers.onRedo?.(); else this.handlers.onUndo?.();
            return;
          case 'y':
            e.preventDefault();
            this.handlers.onRedo?.();
            return;
          case 'x':
            if (!e.shiftKey) { e.preventDefault(); this.handlers.onCut?.(); return; }
            break;
          case 'c':
            if (!e.shiftKey) { e.preventDefault(); this.handlers.onCopy?.(); return; }
            break;
          case 'v':
            if (!e.shiftKey) return; // paste goes through the paste event
            break;
          case 'a':
            e.preventDefault();
            this.handlers.onSelectAll?.();
            return;
        }
        return;
      }
      switch (e.key) {
        case 'Backspace':
          e.preventDefault();
          this.handlers.onDeleteBackward?.(e.altKey ? 'word' : 'char');
          return;
        case 'Delete':
          e.preventDefault();
          this.handlers.onDeleteForward?.(e.altKey ? 'word' : 'char');
          return;
        case 'Enter':
          e.preventDefault();
          this.handlers.onEnter?.();
          return;
        case 'ArrowLeft':
          e.preventDefault();
          this.handlers.onMove?.(-1, 0, e.shiftKey, e.altKey ? 'word' : 'char');
          return;
        case 'ArrowRight':
          e.preventDefault();
          this.handlers.onMove?.(1, 0, e.shiftKey, e.altKey ? 'word' : 'char');
          return;
        case 'ArrowUp':
          e.preventDefault();
          this.handlers.onMove?.(0, -1, e.shiftKey, 'line');
          return;
        case 'ArrowDown':
          e.preventDefault();
          this.handlers.onMove?.(0, 1, e.shiftKey, 'line');
          return;
        case 'Home':
          e.preventDefault();
          this.handlers.onMove?.(0, 0, e.shiftKey, e.ctrlKey ? 'document' : 'line-start');
          return;
        case 'End':
          e.preventDefault();
          this.handlers.onMove?.(0, 0, e.shiftKey, e.ctrlKey ? 'document' : 'line-end');
          return;
        case 'PageUp':
        case 'PageDown':
          e.preventDefault();
          this.handlers.onMove?.(0, e.key === 'PageUp' ? -8 : 8, e.shiftKey, 'page');
          return;
        case 'Tab':
          e.preventDefault();
          this.handlers.onInsert?.('\t');
          return;
        default:
          break;
      }
    });
    ta.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = e.clipboardData?.getData('text/plain') ?? '';
      this.handlers.onPaste?.(text);
    });
    ta.addEventListener('copy', (e) => {
      const text = this.handlers.onCopy?.() ?? null;
      if (text !== null) {
        e.preventDefault();
        e.clipboardData?.setData('text/plain', text);
      }
    });
    ta.addEventListener('cut', (e) => {
      const text = this.handlers.onCut?.() ?? null;
      if (text !== null) {
        e.preventDefault();
        e.clipboardData?.setData('text/plain', text);
      }
    });
  }

  focus() {
    this.ta.focus({ preventScroll: true });
  }

  get focused() {
    return document.activeElement === this.ta;
  }
}
