// Word-like floating toolbar for a plain-text selection. Mirrors the math
// float toolbar's fixed positioning and outside/Escape/scroll dismissal, but
// appears as soon as a non-empty text selection exists in the rich editor.
import { t } from './i18n.mjs';
import { icon } from '../editor/icons.js';
import { installFormatControls } from '../editor/format-controls.js';

export function installTextFloatToolbar({ editor, actions = {}, applyStyle, isUnavailable = () => false }) {
  const bar = document.createElement('div');
  bar.className = 'text-float-toolbar';
  bar.hidden = true;
  document.body.append(bar);

  const pressed = new Map();
  let built = false;
  let dragging = false;

  const makeButton = (iconName, zh, en, action, toggle) => {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'tft-btn tft-' + iconName;
    control.dataset.tooltipZh = zh;
    control.dataset.tooltipEn = en;
    control.dataset.tooltipBaseZh = zh;
    control.dataset.tooltipBaseEn = en;
    control.setAttribute('aria-label', t(zh, en));
    if (toggle) {
      control.setAttribute('aria-pressed', 'false');
      pressed.set(toggle, control);
    }
    control.append(icon(iconName));
    control.addEventListener('mousedown', event => event.preventDefault());
    control.addEventListener('click', event => { event.preventDefault(); action(); });
    return control;
  };

  function build() {
    const slot = document.createElement('span');
    slot.className = 'tft-format';
    installFormatControls(editor, slot, { isUnavailable, applyStyle });
    // installFormatControls appends color first; Word puts it after the size.
    const color = slot.querySelector('.color-control');
    if (color) slot.append(color);
    bar.append(slot);
    bar.append(makeButton('fontGrow', '增大字号', 'Increase font size', () => actions.fontGrow?.()));
    bar.append(makeButton('fontShrink', '减小字号', 'Decrease font size', () => actions.fontShrink?.()));
    bar.append(makeButton('superscript', '上标', 'Superscript', () => actions.superscript?.(), 'superscript'));
    bar.append(makeButton('subscript', '下标', 'Subscript', () => actions.subscript?.(), 'subscript'));
    bar.append(makeButton('highlight', '文本突出显示', 'Text highlight', () => actions.highlight?.('#fff3a3'), 'highlight'));
    bar.append(makeButton('bold', '加粗', 'Bold', () => actions.bold?.(), 'bold'));
    bar.append(makeButton('italic', '倾斜', 'Italic', () => actions.italic?.(), 'italic'));
    bar.append(makeButton('underline', '下划线', 'Underline', () => actions.underline?.(), 'underline'));
    bar.append(makeButton('strike', '删除线', 'Strikethrough', () => actions.strike?.(), 'strike'));
    bar.append(makeButton('list', '项目符号', 'Bullets', () => actions.bullets?.(), 'bullets'));
    bar.append(makeButton('numberedList', '编号', 'Numbering', () => actions.numbering?.(), 'numbering'));
    bar.append(makeButton('clearFormat', '清除格式', 'Clear formatting', () => actions.clearFormatting?.()));
  }

  const isActive = {
    bold: () => editor.isActive('bold'),
    italic: () => editor.isActive('italic'),
    underline: () => editor.isActive('underline'),
    strike: () => editor.isActive('strike'),
    superscript: () => editor.isActive('superscript'),
    subscript: () => editor.isActive('subscript'),
    highlight: () => Boolean(editor.getAttributes('textStyle').backgroundColor),
    bullets: () => editor.isActive('bulletList'),
    numbering: () => editor.isActive('orderedList'),
  };
  function syncPressed() {
    for (const [name, control] of pressed) control.setAttribute('aria-pressed', String(isActive[name]()));
  }

  function hide() { bar.hidden = true; }

  function position() {
    bar.hidden = false;
    const { from, to } = editor.state.selection;
    let head, tail;
    try { head = editor.view.coordsAtPos(from); tail = editor.view.coordsAtPos(to); }
    catch { return hide(); }
    if (!head || !tail) return hide();
    const width = bar.offsetWidth, height = bar.offsetHeight;
    let top = Math.min(head.top, tail.top) - height - 8;
    if (top < 8) top = Math.max(head.bottom, tail.bottom) + 8;
    const left = Math.min(Math.max(8, Math.min(head.left, tail.left)), window.innerWidth - width - 8);
    bar.style.top = top + 'px';
    bar.style.left = left + 'px';
  }

  function update() {
    if (dragging) return;
    const selection = editor.state.selection;
    if (isUnavailable() || selection.empty || selection.node || !editor.view.hasFocus()) return hide();
    if (!built) { build(); built = true; }
    syncPressed();
    position();
  }

  editor.on('selectionUpdate', update);
  editor.on('transaction', ({ transaction }) => {
    if (bar.hidden) return;
    if (transaction.selectionSet) update();
    else syncPressed();
  });
  document.addEventListener('pointerdown', event => {
    if (bar.contains(event.target)) return;
    hide();
    dragging = Boolean(event.target.closest?.('.ProseMirror'));
  }, true);
  document.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    setTimeout(update, 0); // ProseMirror commits the new selection on mouseup
  }, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
  window.addEventListener('scroll', hide, true);
}
