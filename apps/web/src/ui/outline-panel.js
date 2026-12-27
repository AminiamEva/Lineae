import {placeWindowClose} from './window-controls.mjs';
import {t} from './i18n.mjs';

function revealBelowToolbar(editor, position) {
  // Run after the editor's own selection scroll and deferred focus.
  const doc = editor.state.doc;
  requestAnimationFrame(() => {
    if (editor.isDestroyed || editor.state.doc !== doc) return;
    const target = editor.view.nodeDOM(position);
    if (!(target instanceof Element) || !target.getClientRects().length) return;
    const toolbar = document.querySelector('header .floating-toolbar');
    if (!toolbar) return;
    const scrollPane = target.closest('.tex-preview,main') ?? window;
    const top = Math.max(toolbar.getBoundingClientRect().bottom,
      scrollPane === window ? 0 : scrollPane.getBoundingClientRect().top) + 8;
    const offset = target.getBoundingClientRect().top - top;
    if (offset < 0) scrollPane.scrollBy({top:offset,behavior:'instant'});
  });
}

export function createOutlinePanel(editor,{readOutline,navigate}) {
  const panel = document.createElement('aside');
  panel.id = 'document-outline';
  panel.className = 'document-outline';
  panel.hidden = true;
  const header = document.createElement('div');
  header.className = 'document-outline-header';
  const title = document.createElement('strong');
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  const list = document.createElement('div');
  list.className = 'document-outline-list';
  header.append(title,close);
  placeWindowClose(close);
  panel.append(header,list);
  document.body.append(panel);

  function headingButton(item, current) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.headingPosition = String(item.position);
    button.style.paddingInlineStart = (8 + (item.level - 1) * 14) + 'px';
    button.textContent = (item.number ? item.number + '  ' : '') + item.text;
    button.setAttribute('aria-current',String(item === current));
    button.addEventListener('click',() => {
      if (!button.isConnected || panel.hidden) return;
      const request = new CustomEvent('lineae-outline-navigate',{cancelable:true,detail:item});
      if (!panel.dispatchEvent(request)) return;
      navigate(editor,item);
      revealBelowToolbar(editor,item.position);
    });
    return button;
  }
  function render() {
    if (panel.hidden) return;
    const headings = readOutline(editor.state.doc);
    const position = editor.state.selection.from;
    const current = headings.findLast(item => item.position < position) ?? null;
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    const index = focused ? [...list.children].indexOf(focused) : -1;
    let heading = 0;
    const nodes = [];
    editor.state.doc.forEach((node, offset) => {
      if (node.type.name !== 'projectRegion') return;
      while (heading < headings.length && headings[heading].position < offset)
        nodes.push(headingButton(headings[heading++],current));
      const file = document.createElement('button');
      file.type = 'button';
      file.className = 'outline-file';
      file.textContent = node.attrs.path;
      file.dataset.outlineFile = node.attrs.path;
      file.addEventListener('click',() => {
        if (!file.isConnected || panel.hidden) return;
        const request=new CustomEvent('lineae-outline-file-navigate',{cancelable:true,detail:{position:offset}});
        if(!panel.dispatchEvent(request))return;
        editor.commands.setTextSelection(offset + 2);
        editor.commands.scrollIntoView();
        revealBelowToolbar(editor,offset);
      });
      nodes.push(file);
    });
    while (heading < headings.length) nodes.push(headingButton(headings[heading++],current));
    if (!nodes.length) {
      const empty = document.createElement('p');
      empty.textContent = t('文档中没有标题','No headings in this document');
      nodes.push(empty);
    }
    list.replaceChildren(...nodes);
    panel.dispatchEvent(new Event('lineae-outline-render'));
    if (focused) {
      const same = node => node?.textContent === focused.textContent && node.className === focused.className;
      const target = same(nodes[index]) ? nodes[index] :
        nodes.find(same) ?? nodes.find(node => focused.dataset.headingPosition &&
          node.dataset.headingPosition === focused.dataset.headingPosition);
      target?.focus({preventScroll:true});
    }
  }
  function relocalize() {
    const name = t('文档大纲','Document outline');
    panel.setAttribute('aria-label',name);
    title.textContent = name;
    close.setAttribute('aria-label',t('关闭大纲','Close outline'));
    render();
  }
  function hide() {
    const section = panel.closest('.sidebar-section');
    if (section) section.open = false;
    else panel.hidden = true;
    editor.view.focus();
  }
  function show() {
    panel.hidden = false;
    const section = panel.closest('.sidebar-section');
    if (section) {
      section.open = true;
      panel.dispatchEvent(new Event('lineae-show-sidebar',{bubbles:true}));
    }
    relocalize();
  }
  const onEscape = event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' && !panel.hidden && !panel.closest('.sidebar-section')) {
      event.preventDefault();
      hide();
    }
  };
  close.addEventListener('click',hide);
  document.addEventListener('keydown',onEscape);
  editor.on('transaction',render);
  editor.on('destroy',() => {
    document.removeEventListener('keydown',onEscape);
    panel.remove();
  });
  relocalize();
  return {panel,show,hide,relocalize};
}
