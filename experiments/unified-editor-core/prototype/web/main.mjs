// Prototype bootstrap: instantiates the kernel Editor, persists/reopens the
// document source, and exposes a test/inspection handle on window.
import { Editor, DEFAULT_SOURCE } from './kernel/editor.mjs';

const STORAGE_KEY = 'lineae-proto-source';

const editor = new Editor({
  canvas: document.getElementById('ink'),
  overlay: document.getElementById('overlay'),
  sourcePanel: document.getElementById('source-panel'),
  statusEl: document.getElementById('status'),
  initialSource: localStorage.getItem(STORAGE_KEY) ?? DEFAULT_SOURCE,
});

document.getElementById('btn-save').addEventListener('click', async () => {
  localStorage.setItem(STORAGE_KEY, editor.source);
  try {
    await editor.session.send({ cmd: 'write-main', text: editor.source });
  } catch { /* host write is best-effort */ }
  editor.setStatus('saved');
});

document.getElementById('btn-reload').addEventListener('click', () => {
  location.reload();
});

editor.bootPromise.then(() => {
  window.__lineae = {
    editor,
    get model() { return editor.model; },
    get source() { return editor.source; },
    get geometries() { return [...editor.geometries.values()]; },
    get metrics() { return editor.metrics; },
    metricsJson() { return JSON.stringify(editor.metrics); },
  };
  window.dispatchEvent(new CustomEvent('lineae-ready'));
}).catch((err) => {
  console.error('[lineae] boot failed', err);
  editor.setStatus('boot failed: ' + err.message);
});
