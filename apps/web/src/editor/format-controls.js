import {t} from '../ui/i18n.mjs';
import {openColorPalette} from '../ui/color-palette.js';
import {FONT_FAMILIES,selectionTypography} from './selection-typography.js';

export function installFormatControls(editor, parent, {isUnavailable = () => false,isParked = () => false,
  applyStyle=patch=>editor.chain().focus().setMark('textStyle',patch).run()} = {}) {
  let disposed = false;
  const {synchronize,refreshDisabled}=createFormatControls(parent,{
    read:()=>selectionTypography(editor),isUnavailable,isParked:()=>disposed||isParked(),applyStyle,
  });
  let frame;
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(synchronize);
  }
  refreshDisabled();
  const onFocus = () => requestAnimationFrame(refreshDisabled);
  document.addEventListener('focusin',onFocus,true);
  document.addEventListener('focusout',onFocus,true);
  editor.on('transaction',schedule);
  const observer = new MutationObserver(schedule);
  const page = editor.view.dom.closest('.document-page');
  if (page) observer.observe(page,{attributes:true,attributeFilter:['style']});
  editor.on('destroy',() => {
    disposed = true;
    observer.disconnect();
    cancelAnimationFrame(frame);
    document.removeEventListener('focusin',onFocus,true);
    document.removeEventListener('focusout',onFocus,true);
  });
  synchronize();
  return {synchronize,refreshDisabled};
}

export function createFormatControls(parent,{read,isUnavailable,isParked=()=>false,applyStyle,palette=openColorPalette,pickColor}) {
  const unavailable = () => Boolean(isUnavailable());
  const color = document.createElement('button');
  color.type = 'button';
  color.className = 'color-control';
  color.dataset.home = '';
  color.dataset.tooltipZh = '文字颜色';
  color.dataset.tooltipEn = 'Text color';
  color.dataset.zhTitle = '文字颜色';
  color.dataset.enTitle = 'Text color';
  color.setAttribute('aria-label',t('文字颜色','Text color'));
  const glyph = document.createElement('span');
  glyph.textContent = 'A';
  color.append(glyph);
  color.addEventListener('click',() => {
    if (unavailable()) return;
    if (pickColor) return pickColor(color);
    palette({
      anchor: color,
      value: read().color,
      allowAuto: true,
      onPick: (hex, name) => { if (!unavailable()) applyStyle({color:hex, colorName:name ?? null}); },
      onAuto: () => { if (!unavailable()) applyStyle({color:null, colorName:null}); },
    });
  });
  parent.append(color);

  const menus = new Map();
  const definitions = [
    {attribute:'fontFamily',labels:['字体','Font'],values:FONT_FAMILIES},
    {attribute:'fontSize',labels:['字号','Size'],values:[8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72].map(size => size + 'pt')},
  ];
  function appendOption(menu, attribute, value) {
    const option = new Option(value,value);
    if (attribute === 'fontFamily') option.style.fontFamily = value;
    menu.append(option);
  }
  for (const definition of definitions) {
    const menu = document.createElement('select');
    menu.dataset.formatAttribute = definition.attribute;
    [menu.dataset.zhTitle,menu.dataset.enTitle] = definition.labels;
    [menu.dataset.tooltipZh,menu.dataset.tooltipEn] = definition.labels;
    menu.setAttribute('aria-label',t(...definition.labels));
    for (const value of definition.values) appendOption(menu,definition.attribute,value);
    menu.addEventListener('change',() => {
      if (unavailable()) return;
      // Choosing the document's own size back means "no override": null keeps
      // the textStyle mark free of a redundant \fontsize.
      const value = definition.attribute === 'fontSize' && menu.value === read().defaultFontSize
        ? null : menu.value;
      applyStyle({[definition.attribute]:value});
    });
    menus.set(definition.attribute,menu);
    parent.append(menu);
  }
  function synchronize() {
    if (isParked()) return;
    const format = read();
    glyph.style.borderBottomColor = format.color;
    for (const [attribute,menu] of menus) {
      const value = format[attribute];
      if (!Array.from(menu.options).some(option => option.value === value)) appendOption(menu,attribute,value);
      menu.value = value;
    }
  }
  function refreshDisabled() {
    if (isParked()) return;
    const blocked = unavailable();
    color.disabled = blocked;
    color.classList.toggle('is-unavailable',blocked);
    for (const menu of menus.values()) menu.disabled = blocked;
  }
  return {synchronize,refreshDisabled,color,menus};
}
