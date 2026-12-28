import {icon} from '../editor/icons.js';
import {mountDesktopTitlebar} from './desktop-titlebar.js';
import {createGuideSearch} from './guide-search.js';
import {createAccount} from './account.js';
import {t} from './i18n.mjs';

export function installFloatingToolbar({header,ribbon,tabs,sourceView,getAutoHide,room}) {
  const holder = document.createElement('div');
  holder.className = 'floating-toolbar';
  const button = document.createElement('button');
  button.id = 'toolbar-collapse';
  button.type = 'button';
  button.append(icon('chevronDown'));
  button.dataset.icon='chevron-down';
  const tabRow = document.createElement('div');
  tabRow.className = 'ribbon-tab-row';
  function scrollControl(direction) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'ribbon-tab-scroll';
    control.dataset.direction = direction < 0 ? 'previous' : 'next';
    control.append(icon(direction < 0 ? 'chevronLeft' : 'chevronRight'));
    control.hidden = true;
    control.addEventListener('click',()=>tabs.scrollBy({left:direction*Math.max(60,tabs.clientWidth*.75)}));
    return control;
  }
  const previous = scrollControl(-1);
  const next = scrollControl(1);
  tabs.before(tabRow);
  tabRow.append(previous,tabs,button,next);
  const lifetime = new AbortController();
  const options = {signal:lifetime.signal};
  const guide = createGuideSearch(lifetime.signal);
  const desktop = window.lineaeDesktop
    ? mountDesktopTitlebar(header,tabRow,window.lineaeDesktop,lifetime.signal,guide)
    : null;
  if(!desktop)tabRow.append(guide.root);
  const account=createAccount(lifetime.signal,room);
  if(account)guide.root.after(account.button);
  if(account?.hosted)account.button.before(account.invite);
  holder.append(ribbon);
  header.append(holder);

  let collapsed = false;
  const view = () => sourceView.hidden ? 'document' : sourceView.split ? 'split' : 'source';
  let currentView = view();
  const remembered = new Map();
  let timer;
  // The code ribbon has a different height. Publishing it on :root would
  // restyle every glyph on the parked paper on both legs of a view switch.
  const codeOffsets=document.createElement('style');
  codeOffsets.textContent='body.source-workspace-visible :is(.tex-workspace,#project-explorer,#project-search,.project-file-view,.document-outline,.document-find,#native-tex-preview,#folio-workspace) {}';
  document.head.append(codeOffsets);
  function measure() {
    const bottom = Math.ceil(holder.getBoundingClientRect().bottom) + 6 + 'px';
    const style = sourceView.hidden ? document.documentElement.style : codeOffsets.sheet.cssRules[0].style;
    if (style.getPropertyValue('--tex-toolbar-bottom') !== bottom) style.setProperty('--tex-toolbar-bottom',bottom);
  }
  function updateTabOverflow() {
    // Decide whether arrows are needed using the width available without them.
    const layout = getComputedStyle(tabRow);
    const available = tabRow.clientWidth - button.offsetWidth - parseFloat(layout.columnGap)
      - parseFloat(layout.paddingInlineStart) - parseFloat(layout.paddingInlineEnd);
    const overflow = tabs.scrollWidth > available + 1;
    previous.hidden = next.hidden = !overflow;
    previous.disabled = tabs.scrollLeft <= 1;
    next.disabled = tabs.scrollLeft + tabs.clientWidth >= tabs.scrollWidth - 1;
  }
  function label() {
    previous.setAttribute('aria-label',t('向左浏览工具栏页签','Scroll toolbar tabs left'));
    next.setAttribute('aria-label',t('向右浏览工具栏页签','Scroll toolbar tabs right'));
    button.title = collapsed ? t('展开功能区','Show toolbar') : t('折叠功能区','Hide toolbar');
    button.setAttribute('aria-label',button.title);
    button.setAttribute('aria-expanded',String(!collapsed));
  }
  function collapse(value) {
    clearTimeout(timer);
    collapsed = Boolean(value);
    remembered.set(currentView,collapsed);
    holder.classList.toggle('is-hidden',collapsed);
    document.body.classList.toggle('toolbar-collapsed',collapsed);
    for (const panel of ribbon.querySelectorAll(':scope > .tools')) panel.inert = collapsed;
    label();
    measure();
  }
  function show() { collapse(false); }
  function scheduleCollapse() {
    clearTimeout(timer);
    if (!getAutoHide()) return;
    timer = setTimeout(() => {
      if (!holder.matches(':hover') && !holder.contains(document.activeElement)) collapse(true);
    },900);
  }
  button.addEventListener('mousedown',event => event.preventDefault(),options);
  button.addEventListener('click',() => collapse(!collapsed),options);
  holder.addEventListener('pointerleave',scheduleCollapse,options);
  holder.addEventListener('pointerenter',() => clearTimeout(timer),options);
  document.addEventListener('focusin',event => {
    if (holder.contains(event.target)) clearTimeout(timer);
    else scheduleCollapse();
  },options);
  document.addEventListener('beforeinput',event => {
    if (getAutoHide() && !holder.contains(event.target)) collapse(true);
  },{...options,capture:true});
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape' && getAutoHide() && !holder.contains(event.target)) collapse(true);
  },options);

  tabs.addEventListener('scroll',updateTabOverflow,options);
  const tabChanges = new MutationObserver(updateTabOverflow);
  tabChanges.observe(tabs,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden']});
  const geometry = new ResizeObserver(() => { measure(); updateTabOverflow(); });
  geometry.observe(holder);
  if(desktop)geometry.observe(tabRow);
  const mode = new MutationObserver(() => {
    const next = view();
    if (next !== currentView) {
      currentView = next;
      collapse(remembered.get(next) ?? getAutoHide());
    }
    else measure();
  });
  mode.observe(document.querySelector('.tex-workspace'),{attributes:true,attributeFilter:['hidden','class']});
  function destroy() {
    lifetime.abort();
    geometry.disconnect();
    codeOffsets.remove();
    tabChanges.disconnect();
    mode.disconnect();
    clearTimeout(timer);
  }
  window.addEventListener('pagehide',event => { if (!event.persisted) destroy(); },options);
  collapse(getAutoHide());
  // Importing preferences is an explicit reset, so the remembered choices go too.
  function refresh() { remembered.clear(); collapse(getAutoHide()); }
  function relocalize() { label(); guide.relocalize(); account?.relocalize(); desktop?.relocalize?.(); }
  return {button,show,destroy,refresh,relocalize,desktop,account};
}
