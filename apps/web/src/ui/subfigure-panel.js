import { t } from './i18n.mjs';
import { buildRibbonGroups } from './ribbon-groups.js';

export function installSubfigurePanel({ onUpdate, onUngroup }) {
  let beta,imageKey;
  const panel = document.createElement('div');
  panel.className = 'tools home-ribbon subfigure-tools';
  panel.hidden = true;
  const fields = document.createElement('div');
  fields.className = 'ribbon-command-grid';

  const row = (labelText, control, container=fields) => {
    const label = document.createElement('label');
    label.className = 'subfigure-field';
    const span = document.createElement('span');
    span.textContent = labelText;
    label.append(span, control);
    container.append(label);
    return control;
  };

  const width = document.createElement('input');
  width.type = 'text';
  width.placeholder = '0.48\\textwidth';
  width.setAttribute('aria-label', t('子图宽度','Subfigure width'));

  const pos = document.createElement('select');
  pos.setAttribute('aria-label', t('垂直对齐','Vertical alignment'));
  for (const [value,zh,en] of [['c','居中','Center'],['t','顶部','Top'],['b','底部','Bottom']]) {
    pos.append(new Option(t(zh,en),value));
  }

  const captionEnabled = document.createElement('input');
  captionEnabled.type = 'checkbox';
  captionEnabled.setAttribute('aria-label', t('启用子图题注','Enable subfigure caption'));

  const caption = document.createElement('input');
  caption.type = 'text';
  caption.placeholder = 'Caption';
  caption.setAttribute('aria-label', t('子图题注','Subfigure caption'));

  const label = document.createElement('input');
  label.type = 'text';
  label.placeholder = 'fig:name';
  label.setAttribute('aria-label', t('子图标签','Subfigure label'));

  row(t('宽度','Width'), width);
  row(t('垂直对齐','Vertical alignment'), pos);
  row(t('题注','Caption'), captionEnabled);
  row(t('子图题注','Subfigure caption'), caption);
  row(t('标签','Label'), label);

  const ungroup = document.createElement('button');
  ungroup.type = 'button';
  ungroup.className = 'subfigure-ungroup';
  ungroup.dataset.zh = '解除组合';
  ungroup.dataset.en = 'Ungroup';
  ungroup.textContent = t('解除组合','Ungroup');
  ungroup.disabled = true;
  ungroup.addEventListener('click', () => beta?beta('imageUngroup'):onUngroup?.());
  const groupFields=fields.cloneNode(false);
  const groupCaptionEnabled=captionEnabled.cloneNode(false);
  const groupCaption=caption.cloneNode(false);
  const groupLabel=label.cloneNode(false);
  groupCaptionEnabled.setAttribute('aria-label',t('启用组合题注','Enable group caption'));
  groupCaption.setAttribute('aria-label',t('组合题注','Group caption'));
  groupLabel.setAttribute('aria-label',t('组合标签','Group label'));
  row(t('题注','Caption'),groupCaptionEnabled,groupFields);
  row(t('组合题注','Group caption'),groupCaption,groupFields);
  row(t('组合标签','Group label'),groupLabel,groupFields);
  const add=ungroup.cloneNode(false);
  add.className='';
  add.dataset.zh='追加子图';
  add.dataset.en='Add subfigure';
  add.textContent=t('追加子图','Add subfigure');
  add.addEventListener('click',()=>beta?.('imageAppend'));
  groupFields.append(add);
  const [,parent]=buildRibbonGroups(panel,[
    {id:'subfigure-fields',zh:'子图与题注',en:'Subfigure & caption',iconName:'image',body:fields},
    {id:'subfigure-parent',zh:'组合题注',en:'Group caption',iconName:'image',body:groupFields},
    {id:'subfigure-grouping',zh:'组合',en:'Grouping',iconName:'selectObjects',body:ungroup},
  ]);
  parent.section.hidden=true;

  let syncing = false;
  function setValues(attrs,editing) {
    syncing = true;
    const enabled = Boolean(attrs);
    if(editing!==width)width.value = attrs?.width ?? '0.48\\textwidth';
    width.disabled = !enabled;
    pos.value = /^[tcb]$/.test(attrs?.pos ?? '') ? attrs.pos : 'c';
    pos.disabled = !enabled;
    captionEnabled.checked = Boolean(attrs?.captionEnabled);
    captionEnabled.disabled = !enabled;
    if(editing!==caption)caption.value = attrs?.caption ?? '';
    caption.disabled = !enabled || !captionEnabled.checked;
    if(editing!==label)label.value = attrs?.label ?? '';
    label.disabled = !enabled;
    ungroup.disabled = !enabled;
    syncing = false;
  }

  const update=patch=>beta?beta('imageSubfigure',patch):onUpdate(patch);
  width.addEventListener('change', () => { if (!syncing && width.value.trim()) update({ width: width.value.trim() }); });
  pos.addEventListener('change', () => { if (!syncing) update({ pos: pos.value }); });
  captionEnabled.addEventListener('change', () => {
    caption.disabled = !captionEnabled.checked;
    if (!syncing) update({ captionEnabled: captionEnabled.checked, caption: caption.value });
  });
  caption.addEventListener('change', () => { if (!syncing) update({ caption: caption.value, captionEnabled: true }); });
  label.addEventListener('change', () => { if (!syncing) update({ label: label.value || null }); });
  groupCaptionEnabled.addEventListener('change',()=>beta?.('imageSubfigure',{group:{captionEnabled:groupCaptionEnabled.checked,caption:groupCaption.value}}));
  groupCaption.addEventListener('change',()=>beta?.('imageSubfigure',{group:{caption:groupCaption.value}}));
  groupLabel.addEventListener('change',()=>beta?.('imageSubfigure',{group:{label:groupLabel.value||null}}));
  function syncBeta(state,command){
    beta=state?command:null;
    const editing=imageKey!=null&&imageKey===state?.imageKey?document.activeElement:null;
    imageKey=state?.imageKey;
    const child=state?.imageSubfigure;
    const group=child?.group;
    if(parent.section.hidden===!!group){
      parent.section.hidden=!group;
      panel.refreshLayout({remeasure:true});
    }
    if(!child)return;
    for(const control of [width,pos,captionEnabled,caption,label,ungroup,groupCaptionEnabled,groupCaption,groupLabel,add])delete control.dataset.sourceUnavailable;
    setValues(child,editing);
    caption.disabled=!child.captionEnabled||child.caption==null;
    captionEnabled.disabled=child.captionEnabled&&(!child.canRemove||child.caption==null);
    label.disabled=!child.captionEnabled||!child.canLabel;
    ungroup.disabled=!child.canSplit;
    add.disabled=!group;
    groupCaptionEnabled.checked=!!group?.captionEnabled;
    groupCaptionEnabled.disabled=!group||group.captionEnabled&&!group.canRemove;
    if(editing!==groupCaption)groupCaption.value=group?.caption??'';
    groupCaption.disabled=!group?.captionEnabled||group.caption==null;
    if(editing!==groupLabel)groupLabel.value=group?.label??'';
    groupLabel.disabled=!group?.canLabel;
  }

  setValues(null);
  return { panel, setValues, syncBeta };
}
