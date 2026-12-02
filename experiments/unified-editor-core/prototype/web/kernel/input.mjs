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
    this.pastePoller = null;
    this.bind();
  }

  bind() {
    const ta = this.ta;
    // The canvas is not a text sink: any keypress before the first click
    // focuses the hidden textarea so keyboard editing works immediately.
    window.addEventListener('keydown', () => {
      if (!this.focused) this.focus();
    }, { capture: true });
    ta.addEventListener('focus', () => this.handlers.onFocus?.());
    ta.addEventListener('blur', () => this.handlers.onBlur?.());
    ta.addEventListener('input', () => {
      this.pastePoller?.cancel();
      if (this.composing) return; // handled by compositionupdate
      const v = ta.value;
      if (v.length) {
        ta.value = '';
        this.handlers.onInsert?.(v);
      }
    });
    ta.addEventListener('compositionstart', () => {
      this.pastePoller?.cancel();
      this.composing = true;
      this.compositionText = '';
      this.handlers.onCompositionStart?.();
    });
    ta.addEventListener('compositionupdate', (e) => {
      // e.data is the authoritative composition string; the textarea's
      // value only catches up after the event, so reading it here lags one
      // update behind and misses the first insertion.
      const v = e.data ?? '';
      if (v.length > this.compositionText.length && v.startsWith(this.compositionText)) {
        this.handlers.onInsert?.(v.slice(this.compositionText.length));
      } else if (v !== this.compositionText) {
        this.handlers.onReplaceComposition?.(v);
      }
      this.compositionText = v;
    });
    ta.addEventListener('compositionend', () => {
      // On cancel Chromium has already emptied the textarea before this
      // event, so a shorter value means the preview must be removed from
      // the model; an equal value (real commit) keeps it.
      const v = ta.value;
      if (v.length < this.compositionText.length && this.compositionText.startsWith(v)) {
        this.handlers.onDeleteBackward?.('char', this.compositionText.length - v.length);
      } else if (v !== this.compositionText) {
        this.handlers.onReplaceComposition?.(v);
      }
      this.composing = false;
      this.compositionText = '';
      ta.value = '';
      this.handlers.onCompositionEnd?.();
    });
    ta.addEventListener('keydown', (e) => {
      if (this.composing) {
        if (e.key === 'Escape') {
          // Cancel composition: remove what was composed.
          this.handlers.onCancelComposition?.(this.compositionText.length);
          this.composing = false;
          this.compositionText = '';
          ta.value = '';
          this.handlers.onCompositionEnd?.();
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
            if (!e.shiftKey) { this.nativeClipboard('cut'); return; }
            break;
          case 'c':
            if (!e.shiftKey) { this.nativeClipboard('copy'); return; }
            break;
          case 'v':
            if (!e.shiftKey) return; // paste goes through the paste event
            break;
          case 'a':
            e.preventDefault();
            this.handlers.onSelectAll?.();
            return;
          case 'home':
            e.preventDefault();
            this.handlers.onMove?.(0, 0, e.shiftKey, 'document-start');
            return;
          case 'end':
            e.preventDefault();
            this.handlers.onMove?.(0, 0, e.shiftKey, 'document-end');
            return;
          case 'arrowleft':
            e.preventDefault();
            this.handlers.onMove?.(-1, 0, e.shiftKey, 'word');
            return;
          case 'arrowright':
            e.preventDefault();
            this.handlers.onMove?.(1, 0, e.shiftKey, 'word');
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
          this.handlers.onMove?.(0, 0, e.shiftKey, 'line-start');
          return;
        case 'End':
          e.preventDefault();
          this.handlers.onMove?.(0, 0, e.shiftKey, 'line-end');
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
      if (text) {
        this.handlers.onPaste?.(text);
        return;
      }
      // Clipboard transports can propagate asynchronously (e.g. X11), and
      // writeText may not have landed yet when the paste event fires. Poll
      // the async Clipboard API briefly; any further input activity cancels
      // the poller so a late insert can't land in a moved-on document.
      this.pastePoller?.cancel();
      const poller = {
        cancelled: false,
        cancel() { this.cancelled = true; if (this.pastePoller === this) this.pastePoller = null; },
      };
      this.pastePoller = poller;
      let tries = 0;
      const poll = () => {
        if (poller.cancelled) return;
        tries++;
        navigator.clipboard?.readText?.().then(t => {
          if (poller.cancelled) return;
          if (t) { poller.cancel(); this.handlers.onPaste?.(t); return; }
          if (tries < 20) setTimeout(poll, 50);
        }).catch(() => {
          if (!poller.cancelled && tries < 20) setTimeout(poll, 50);
        });
      };
      poll();
    });
  }

  // Copy/cut: the hidden textarea holds no DOM selection, so a native
  // Ctrl+C default copy has nothing to copy. Write the kernel's selection
  // text through the async Clipboard API (user activation is present), and
  // additionally seed the textarea selection so browsers without
  // clipboard-write still get a native copy.
  nativeClipboard(action) {
    const text = action === 'cut' ? this.handlers.onCut?.() : this.handlers.onCopy?.();
    if (text === null || text === undefined) { this.focus(); return; }
    navigator.clipboard?.writeText?.(text).catch(() => {});
    this.ta.value = text;
    this.ta.select();
    const clear = () => {
      this.ta.removeEventListener('copy', clear);
      this.ta.removeEventListener('cut', clear);
      if (this.ta.value === text) this.ta.value = '';
    };
    this.ta.addEventListener('copy', clear);
    this.ta.addEventListener('cut', clear);
    setTimeout(() => { if (this.ta.value === text) this.ta.value = ''; }, 250);
  }

  focus() {
    this.ta.focus({ preventScroll: true });
  }

  get focused() {
    return document.activeElement === this.ta;
  }
}
