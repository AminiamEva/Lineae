import { localizeText, normalizeLanguage } from './i18n.mjs';

let tooltipCounter = 0;

export function normalizeTooltip(value) {
  if (typeof value === 'string') return { zh: value.trim(), en: value.trim() };
  if (value && typeof value === 'object') {
    return {
      zh: String(value.zh ?? '').trim(),
      en: String(value.en ?? '').trim(),
    };
  }
  return { zh: '', en: '' };
}

export function tooltipText(value, language = 'zh-CN') {
  const tooltip = normalizeTooltip(value);
  return localizeText(tooltip.zh || tooltip.en, tooltip.en || tooltip.zh, language);
}

export function parseTooltipDataset(dataset = {}) {
  return normalizeTooltip({
    zh: dataset.tooltipZh ?? dataset.tooltip ?? '',
    en: dataset.tooltipEn ?? dataset.tooltip ?? '',
  });
}

export function clampTooltipPosition({ left = 0, top = 0, bottom, width = 0, height = 0 }, { width: viewportWidth = 0, height: viewportHeight = 0 }, margin = 8, gap = 6) {
  const maxLeft = Math.max(margin, viewportWidth - width - margin);
  const clampedLeft = Math.min(Math.max(margin, left), maxLeft);
  const above = top - gap - height;
  const below = (bottom ?? top) + gap;
  const placement = above >= margin ? 'top' : 'bottom';
  const maxTop = Math.max(margin, viewportHeight - height - margin);
  const clampedTop = Math.min(Math.max(margin, placement === 'top' ? above : below), maxTop);
  return { left: clampedLeft, top: clampedTop, placement };
}

export function installTooltips(root, {
  document: doc = globalThis.document,
  language = 'zh-CN',
  selector = '[data-tooltip-zh],[data-tooltip-en],[data-tooltip]',
  delay = 500,
} = {}) {
  if (!root?.addEventListener || !doc?.createElement) return null;
  const id = 'lineae-tooltip-' + (++tooltipCounter);
  const tip = doc.createElement('div');
  tip.className = 'lineae-tooltip';
  tip.id = id;
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  (doc.body ?? root).append(tip);
  let lang = normalizeLanguage(language);
  let active = null;
  let pendingTimer = null;

  const cancelPending = () => {
    if (pendingTimer === null) return;
    pending=null;
    clearTimeout(pendingTimer);
    pendingTimer = null;
  };
  const describe=(element,show)=>{
    const ids=(element.getAttribute?.('aria-describedby')??'').split(/\s+/).filter(value=>value&&value!==id);
    if(show)ids.push(id);
    if(ids.length)element.setAttribute?.('aria-describedby',ids.join(' '));
    else element.removeAttribute?.('aria-describedby');
  };
  let pending=null;
  const hide = () => {
    cancelPending();
    if (active) describe(active,false);
    active = null;
    tip.hidden = true;
  };
  const render = control => {
    if (!control?.getBoundingClientRect) return;
    if(control.isConnected===false||!root.contains?.(control)){hide();return;}
    const text = tooltipText(parseTooltipDataset(control.dataset), lang);
    if (!text) { hide(); return; }
    if (active && active !== control) describe(active,false);
    active = control;
    tip.style.zIndex = control.closest('.text-float-toolbar') ? '1301' : '80';
    describe(control,true);
    const shortcut = control.dataset.tooltipShortcut;
    if (shortcut && text.endsWith(' · '+shortcut)) {
      const key = doc.createElement('kbd');
      key.textContent = shortcut;
      tip.replaceChildren(text.slice(0,-shortcut.length),key);
    } else tip.textContent = text;
    tip.hidden = false;
    const rect = control.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect?.() ?? { width: 0, height: 0 };
    const viewport = {
      width: doc.defaultView?.innerWidth ?? globalThis.innerWidth ?? 1024,
      height: doc.defaultView?.innerHeight ?? globalThis.innerHeight ?? 768,
    };
    const position = clampTooltipPosition(
      { left: rect.left, top: rect.top, bottom: rect.bottom, width: tipRect.width, height: tipRect.height },
      viewport,
    );
    tip.style.left = position.left + 'px';
    tip.style.top = position.top + 'px';
    tip.dataset.placement = position.placement;
  };
  const show = (control, immediate = false) => {
    cancelPending();
    if (!control?.getBoundingClientRect) return;
    if(active===control){render(control);return;}
    if (immediate || delay <= 0) {
      render(control);
      return;
    }
    pending=control;
    pendingTimer = setTimeout(() => {
      pending=null;
      pendingTimer = null;
      if (active !== control) render(control);
    }, delay);
  };
  const onPointerOver = event => {
    const control = event.target.closest?.(selector);
    if (control && root.contains?.(control)) show(control);
  };
  const onPointerOut = event => {
    const control = event.target.closest?.(selector);
    if (!control||(control!==active&&control!==pending)) return;
    if (event.relatedTarget && control.contains?.(event.relatedTarget)) return;
    hide();
  };
  const onFocusIn = event => {
    const control = event.target.closest?.(selector);
    if (control && root.contains?.(control)) show(control, true);
  };
  const onFocusOut = event => { if(active&&event.target.closest?.(selector)===active)hide(); };
  const onKey = event => { if (event.key === 'Escape') hide(); };
  const onScroll = event => {
    hide();
    // A toolbar can scroll a control into view while the pointer is already over it.
    if (!event.target.matches?.('.ribbon-tabs,.ribbon > .tools')) return;
    const hovered = event.target.querySelector(`:is(${selector}):hover`);
    if (hovered) show(hovered);
  };
  root.addEventListener('pointerover', onPointerOver);
  root.addEventListener('pointerout', onPointerOut);
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('focusout', onFocusOut);
  doc.addEventListener('keydown', onKey, true);
  doc.defaultView?.addEventListener?.('scroll', onScroll, true);
  doc.defaultView?.addEventListener?.('resize', hide);
  return {
    element: tip,
    hide,
    setLanguage(next) {
      lang = normalizeLanguage(next);
      if (active) render(active);
    },
    destroy() {
      hide();
      root.removeEventListener('pointerover', onPointerOver);
      root.removeEventListener('pointerout', onPointerOut);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      doc.removeEventListener('keydown', onKey, true);
      doc.defaultView?.removeEventListener?.('scroll', onScroll, true);
      doc.defaultView?.removeEventListener?.('resize', hide);
      tip.remove?.();
    },
  };
}
