import {EditorState} from '@codemirror/state';
import {EditorView,keymap,lineNumbers} from '@codemirror/view';
import {search,searchKeymap} from '@codemirror/search';
import {pdfjs} from '../typesetting/rtex/pdf.mjs';
import {sizePageCanvas} from '../typesetting/rtex/page-pixels.mjs';
import {icon} from '../editor/icons.js';
import {button,element} from '../ui/module-controls.mjs';
import {t} from '../ui/i18n.mjs';
import {decodeProjectSource} from './file-presentation.mjs';

export function installProjectFileView({onChange,onClose}) {
  const root = element('section','project-file-view');
  root.id = 'project-file-view';
  root.hidden = true;
  const heading = element('div','project-file-heading');
  const name = element('strong','project-file-view-name');
  name.id = root.id + '-name';
  root.setAttribute('aria-labelledby',name.id);
  const actions = element('div','project-file-view-actions');
  const pageLabel = element('output','project-pdf-page');
  pageLabel.setAttribute('aria-live','polite');
  const previous = button('',()=>changePage(-1),{glyph:'chevronLeft',iconOnly:true});
  const next = button('',()=>changePage(1),{glyph:'chevronRight',iconOnly:true});
  const native = button('',()=>void openOriginal(),{glyph:'folderOpen',iconOnly:true});
  const closeButton = button('',onClose,{glyph:'close',iconOnly:true});
  const pager = element('div','project-pdf-pager');
  pager.append(previous,pageLabel,next);
  actions.append(pager,native,closeButton);
  heading.append(name,actions);
  const status = element('p','project-file-view-status');
  status.setAttribute('role','status');
  const content = element('div','project-file-view-content');
  content.tabIndex = 0;
  root.append(heading,status,content);
  document.body.append(root);
  let current;

  function message(text) {
    status.textContent = text;
    status.hidden = !text;
  }

  function release() {
    const model = current;
    current = null;
    if (!model) return;
    model.paint?.cancel();
    if (model.task) void model.task.destroy().catch(()=>{});
    if (model.url) URL.revokeObjectURL(model.url);
    model.editor?.destroy();
    content.replaceChildren();
  }

  function close() {
    if (!current) return false;
    release();
    root.hidden = true;
    onChange();
    return true;
  }

  function relocalize() {
    for (const [control,label] of [
      [previous,t('上一页','Previous page')],[next,t('下一页','Next page')],
      [native,t('用系统应用打开','Open in system app')],[closeButton,t('关闭文件预览','Close file preview')],
    ]) control.title = control.ariaLabel = label;
    if (current?.editor) current.editor.contentDOM.setAttribute('aria-label',t('只读源码','Read-only source'));
  }

  function source(bytes,model) {
    model.editor = new EditorView({
      parent:content,doc:decodeProjectSource(bytes),
      extensions:[EditorState.readOnly.of(true),EditorView.editable.of(false),
        EditorView.contentAttributes.of({tabindex:'0','aria-readonly':'true','aria-label':t('只读源码','Read-only source')}),
        lineNumbers(),search({top:true}),keymap.of(searchKeymap)],
    });
    if (document.activeElement===content) model.editor.focus();
  }

  async function image(bytes,model) {
    const img = element('img','project-preview-image');
    img.alt = model.path.split('/').at(-1);
    model.url = URL.createObjectURL(new Blob([bytes],{type:model.presentation.mime}));
    img.src = model.url;
    await img.decode();
    if (current===model) content.replaceChildren(img);
  }

  function pageControls(model) {
    const {number,pdf} = model;
    previous.disabled = number <= 1;
    next.disabled = number >= pdf.numPages;
    pageLabel.textContent = number + ' / ' + pdf.numPages;
  }

  async function paintPage(model,number) {
    if (current!==model) return;
    const request = {};
    model.request = request;
    model.number = number;
    model.paint?.cancel();
    pageControls(model);
    const wanted = () => current===model && model.request===request;
    try {
      const page = await model.pdf.getPage(number);
      if (!wanted()) return;
      const size = page.getViewport({scale:1});
      const ratio = Math.min(window.devicePixelRatio || 1,2);
      const viewport = page.getViewport({scale:Math.min(96/72,2048/(ratio*Math.max(size.width,size.height)))});
      const canvas = element('canvas');
      sizePageCanvas(canvas,viewport.width,viewport.height,ratio);
      canvas.dataset.pdfPage = String(number);
      canvas.ariaLabel = t('PDF 页','PDF page') + ' ' + number;
      model.paint = page.render({canvasContext:canvas.getContext('2d'),viewport,
        transform:ratio===1?null:[ratio,0,0,ratio,0,0],annotationMode:0});
      await model.paint.promise;
      if (wanted()) {
        content.replaceChildren(canvas);
        content.scrollTop = 0;
        message('');
      }
    } catch {
      if (wanted()) message(t('无法预览此 PDF 页','Cannot preview this PDF page'));
    } finally {
      if (wanted()) model.paint = null;
    }
  }

  function changePage(delta) {
    if (!current?.pdf) return;
    const number = current.number + delta;
    if (number >= 1 && number <= current.pdf.numPages) void paintPage(current,number);
  }

  async function pdf(bytes,model) {
    const {api,base} = await pdfjs();
    if (current!==model) return;
    model.task = api.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,enableXfa:false,
      cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,
      standardFontDataUrl:new URL('standard_fonts/',base).href,useSystemFonts:false});
    model.pdf = await model.task.promise;
    await paintPage(model,1);
  }

  async function openOriginal() {
    const model = current;
    if (!model?.openNative) return;
    native.disabled = true;
    try { await model.openNative(); }
    catch (error) { if (current===model) message(error.message); }
    finally { if (current===model) native.disabled = false; }
  }

  root.addEventListener('keydown',event => {
    if (event.defaultPrevented) return;
    if (event.key==='Escape') { event.preventDefault(); onClose(); }
    if (event.target===content && current?.pdf && ['PageUp','PageDown','ArrowLeft','ArrowRight'].includes(event.key)) {
      event.preventDefault();
      changePage(['PageUp','ArrowLeft'].includes(event.key)?-1:1);
    }
  });

  return {
    get selection() { return current?.file; },
    get kind() { return current?.presentation.kind; },
    focus() { if (current?.editor) current.editor.focus(); else content.focus(); },
    close,relocalize,
    show(file,presentation,{read,openNative}) {
      release();
      const model = {file,path:file.path,presentation,openNative};
      current = model;
      name.textContent = model.path;
      name.title = model.path;
      heading.replaceChildren(icon(presentation.kind==='image'?'image':'sourceFile'),name,actions);
      root.dataset.kind = presentation.kind;
      pager.hidden = presentation.kind!=='pdf';
      previous.disabled = next.disabled = true;
      pageLabel.textContent = '';
      native.hidden = !openNative;
      native.disabled = false;
      content.scrollTop = 0;
      root.hidden = false;
      message(t('正在加载…','Loading…'));
      relocalize();
      onChange();
      content.focus();
      void (async()=>{
        try {
          const bytes = await read();
          if (current!==model) return;
          if (presentation.kind==='source') source(bytes,model);
          else if (presentation.kind==='image') await image(bytes,model);
          else { await pdf(bytes,model); return; }
          if (current===model) message('');
        } catch {
          if (current===model) message(t('无法预览此文件','Cannot preview this file'));
        }
      })();
    },
  };
}
