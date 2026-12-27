import {indexTarget} from './references.js';
import {nomenclatureEntry} from '../../latex/package-print.mjs';
import {staticMacroCommands} from '../../latex/environment-definitions.mjs';
import {packagePreview} from '../../latex/package-preview.mjs';
import {documentNumbers} from '../../latex/document-numbering.mjs';
import {projectTextPreview,rowCountFile} from '../../latex/package-literals.mjs';
import {createFormulaField,installMathFieldStyle} from './math-field-style.js';
import {onAssetsChanged,projectAssets} from './project-assets.js';
import {pdfjs} from '../typesetting/rtex/pdf.mjs';
import {texLengthToPx} from '../../latex/images.mjs';

function span(text='',part){
  const item=document.createElement('span');
  item.textContent=text;
  if(part)item.className='package-'+part;
  return item;
}

// Keep the unscaled type in normal font units. Reserve the actual transformed
// bounds for pagination and hit testing, including after a font or zoom change.
function transform(parent,view){
  const target=span(view.text,'transform'),bounds=span('','bounds');
  if(view.framed)target.classList.add('package-boxed');
  bounds.append(target);
  parent.append(bounds);
  const resize=()=>{
    const w=target.offsetWidth,h=target.offsetHeight;
    if(!w||!h)return;
    const angle=(view.angle??0)*Math.PI/180;
    const scale=view.width?Math.min(view.limit?1:Infinity,view.width/w):1;
    const cos=Math.abs(Math.cos(angle))*scale,sin=Math.abs(Math.sin(angle))*scale;
    bounds.style.width=(w*cos+h*sin)+'px';
    bounds.style.height=(h*cos+w*sin)+'px';
    target.style.transform='translate(-50%,-50%) rotate('+(-view.angle||0)+'deg) scale('+scale+')';
  };
  const observer=new ResizeObserver(resize);
  observer.observe(target);
  return ()=>observer.disconnect();
}

function equation(latex,editor){
  const field=createFormulaField(editor);
  field.readOnly=true;
  field.inert=true;
  field.tabIndex=-1;
  field.value=latex;
  field.addEventListener('mount',()=>installMathFieldStyle(field,{matchLineHeight:true}));
  return field;
}

function figure(dom,view){
  if(view.kind==='figure'){
    dom.parentElement.dataset.floatEnvironment='figure';
    dom.parentElement.dataset.placement=view.placement;
  }
  dom.append(span(view.text,'object'));
  if(view.subcaption){
    const box=span('','subfigure');
    box.append(dom.firstChild,span('(a) '+view.subcaption,'subcaption'));
    dom.append(box);
  }
  dom.append(span(view.caption,'caption'));
  if(view.kind==='wrap'){
    dom=dom.parentElement;
    dom.style.width=view.width+'px';
    dom.style.cssFloat=view.side==='r'?'right':'left';
    dom.style[view.side==='r'?'marginLeft':'marginRight']='1em';
  }
}

function molecule(dom,parts){
  for(const part of parts){
    const bond=['-','=','~'].indexOf(part);
    if(bond!==-1){
      const line=span('','bond');
      for(let i=0;i<=bond;i++)line.append(document.createElement('i'));
      dom.append(line);
    }else{
      const atom=span(part.replace(/\d+$/,''));
      const count=part.match(/\d+$/)?.[0];
      if(count){
        const sub=document.createElement('sub');
        sub.textContent=count;
        atom.append(sub);
      }
      dom.append(atom);
    }
  }
}

function render(dom,view,editor){
  switch(view.kind){
    case 'rotate':case 'scale':return transform(dom,view);
    case 'font':dom.style.fontFamily='"'+view.font+'"';dom.textContent=view.text;break;
    case 'geometry':{
      const shifted=span(view.text,'shifted');
      shifted.style.marginLeft='calc('+view.left+'px - var(--page-margin-left, 0px))';
      dom.append(shifted);
      break;
    }
    case 'frame':if(view.title)dom.append(span(view.title,'title'));dom.append(span(view.text));break;
    case 'cell':{
      const box=span('','cell');
      box.style.textAlign=view.align;
      if(view.width)box.style.maxWidth=view.width+'px';
      if(view.vertical)box.style.verticalAlign=view.vertical;
      box.append(...view.rows.map(row=>span(row)));
      dom.append(box);
      break;
    }
    case 'table':{
      const grid=span('','grid');
      grid.style.width=view.width+'px';
      grid.style.gridTemplateColumns='repeat('+view.rows[0].length+',minmax(0,1fr))';
      grid.append(...view.rows.flat().map(cell=>span(cell)));
      dom.append(grid);
      break;
    }
    case 'pair':case 'equation':{
      const math=span('',view.framed?'boxed':'math');
      math.append(equation(view.latex,editor));
      dom.append(math);
      if(view.numbered){
        const count=view.numbers??1;
        for(let i=0;i<count;i++){
          const label=span('','number');
          if(count>1)label.style.top=100*(i+.5)/count+'%';
          dom.append(label);
        }
      }
      break;
    }
    case 'figure':case 'wrap':figure(dom,view);break;
    case 'node':dom.append(span(view.text,view.circle?'circle':'boxed'));break;
    case 'molecule':molecule(dom,view.parts);break;
    case 'diagram':
      for(const item of view.nodes){
        dom.append(equation(item.value,editor));
        if(!item.direction)continue;
        const arrow=span('⟶','arrow');
        if(item.label){
          const label=span('','arrow-label');
          label.append(equation(item.label,editor));
          arrow.append(label);
        }
        dom.append(arrow);
      }
      break;
  }
}

async function pdfPage(file,number){
  if(!file||file.size>64*1024*1024)return;
  const {api,base}=await pdfjs();
  const task=api.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,
    enableXfa:false,cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,
    standardFontDataUrl:new URL('standard_fonts/',base).href});
  try{
    const pdf=await task.promise;
    if(number>pdf.numPages)return;
    const page=await pdf.getPage(number);
    const viewport=page.getViewport({scale:96/72});
    const ratio=Math.min(2,4096/Math.max(viewport.width,viewport.height));
    if(!Number.isFinite(ratio)||ratio<=0)return;
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width*ratio);
    canvas.height=Math.ceil(viewport.height*ratio);
    canvas.style.width=viewport.width+'px';
    await page.render({canvasContext:canvas.getContext('2d'),viewport:page.getViewport({scale:96/72*ratio}),annotationMode:0}).promise;
    return canvas;
  }finally{await task.destroy();}
}

// Resolve only project-owned attachments. A prepared Inkscape overlay is
// interpreted only when it consists of a single literal image and text.
async function illustration(view,read){
  if(view.kind==='pdfpages')return pdfPage(read(view.path),view.page);
  const path=view.path.replace(/\.svg$/i,'');
  const prefix=path.slice(0,path.lastIndexOf('/')+1);
  const exportName=prefix+'svg-inkscape/'+path.slice(prefix.length)+'_svg-tex.pdf';
  const overlay=read(exportName+'_tex');
  if(overlay){
    if(overlay.size>65536)return;
    const call=/^\s*\\includegraphics\[width=([^\]]+)\]\{([^{}]+)\}([^\\{}%$&#_^~]*)$/.exec(await overlay.text());
    if(!call||call[2]!==exportName)return;
    const width=texLengthToPx(call[1]);
    if(!(width>0&&width<=4096))return;
    const page=await pdfPage(read(exportName),1);
    if(!page)return;
    page.style.width=width+'px';
    const group=span();
    group.append(page,call[3].trim());
    return group;
  }
  const file=read(view.path);
  if(!file||file.size>8*1024*1024)return;
  const image=new Image();
  const url=URL.createObjectURL(file.slice(0,file.size,'image/svg+xml'));
  try{
    image.src=url;
    await image.decode();
    return image;
  }finally{URL.revokeObjectURL(url);}
}

function tree(node,proof,draw){
  const branch=span('','branch');
  const entry=span(node.text,draw?'boxed':'entry');
  branch.append(entry);
  if(node.children.length){
    const children=span('','children');
    for(const child of node.children)children.append(tree(child,proof,draw));
    if(proof)branch.prepend(children);
    else branch.append(children);
  }
  return branch;
}

function printedEntries(surface,view,{editor,node,view:pm}){
  let previous,previousTitle;
  function refresh(){
    const doc=pm.state.doc;
    let title=view.name;
    if(view.kind==='index'){
      const target=indexTarget(doc.attrs.layoutPreamble||'',view.name);
      title=target?.provider===view.provider?target.title:null;
    }
    const key=view.kind==='index'?'index:'+view.name:'nomenclature';
    const rows=title&&documentNumbers(doc).printEntries.get(key);
    if(previousTitle===title&&previous?.size===rows?.size&&
       (!rows||[...rows].every(([key,term])=>previous.get(key)===term)))return;
    previous=rows;
    previousTitle=title;
    if(!rows?.size){
      surface.textContent=node.attrs.source;
      delete surface.parentElement.dataset.packagePreview;
      return;
    }
    surface.parentElement.dataset.packagePreview=view.kind;
    const entries=[...rows].sort(([a],[b])=>a.localeCompare(b,'en'));
    surface.replaceChildren(span(title,'title'),...entries.map(([,term])=>span(term,'shifted')));
  }
  const update=({transaction})=>{if(transaction.docChanged)refresh();};
  refresh();
  editor.on('transaction',update);
  return ()=>editor.off('transaction',update);
}

function numbered(surface,view,{editor,getPos,node,view:pm}){
  // documentNumbers is keyed by immutable document. Read the current
  // position, never the position captured when a node view was created.
  const refresh=()=>{
    const pos=getPos();
    if(pos==null)return;
    const result=documentNumbers(pm.state.doc);
    let number=result.packageValues.get(pos);
    if(view.kind==='reference'){
      const label=result.labels.find(item=>item.key===view.key);
      number=label?(view.page?label.page:label.number):view.fallback;
    }
    if(number==null||String(number).includes('\\')){
      surface.textContent=node.attrs.source;
      delete surface.parentElement.dataset.packagePreview;
      return;
    }
    surface.parentElement.dataset.packagePreview=view.kind;
    if(view.kind!=='float'){
      if(surface.textContent!==String(number))surface.textContent=number;
      return;
    }
    const prefix=view.prefix??(view.name==='figure'?'Figure':'Table');
    const label=view.onlySub?'(a) ':prefix+' '+number+': ';
    if(surface.dataset.label===label)return;
    surface.dataset.label=label;
    const object=span(view.text,'object'),caption=span(label+view.caption,'caption');
    surface.replaceChildren(object);
    if(view.width||view.onlySub){
      surface.style.display='inline-block';
      surface.style.width=view.width?view.width+'px':'max-content';
      surface.style.textAlign=view.align;
      if(view.onlySub)caption.className='package-subcaption';
    }
    if(view.center)Object.assign(object.style,{display:'block',textAlign:'center'});
    if(view.subcaption){
      const box=span('','subfigure'),title=span('(a) '+view.subcaption,'subcaption');
      if(view.subTop)box.append(title,object);
      else box.append(object,title);
      surface.append(box);
    }
    if(view.top)surface.prepend(caption);
    else surface.append(caption);
    if(view.second)surface.append(span(label+view.second,'caption'));
  };
  const update=({transaction})=>{if(transaction.docChanged)refresh();};
  refresh();
  editor.on('transaction',update);
  return ()=>editor.off('transaction',update);
}

function boxRun(dom,view){
  const groups=new Map();
  for(const item of view.parts){
    const box=span('','box'),text=span(item.text);
    box.dataset.box=item.name;
    box.append(text);
    dom.append(box);
    if(item.space)dom.append(' ');
    if(item.tag){
      box.style.textAlign=item.align;
      if(!groups.has(item.tag))groups.set(item.tag,[]);
      groups.get(item.tag).push(box);
    }
  }
  if(!groups.size)return;
  const observer=new ResizeObserver(()=>{
    for(const group of groups.values()){
      const width=Math.max(...group.map(el=>el.firstChild.offsetWidth));
      for(const el of group)el.style.width=width+'px';
    }
  });
  for(const group of groups.values())for(const el of group)observer.observe(el.firstChild);
  return ()=>observer.disconnect();
}

function measuredBox(dom,view){
  const box=span('','measured'),reference=span(view.reference),text=span(view.text);
  reference.setAttribute('aria-hidden','true');
  box.style.textAlign=view.align;
  box.append(reference,text);
  dom.append(box);
}

function renderLiteral(dom,view,props){
  const {kind,text}=view;
  switch(kind){
    case 'index':case 'nomenclature':return printedEntries(dom,view,props);
    case 'conditional':case 'float':case 'reference':case 'counter':case 'total':return numbered(dom,view,props);
    case 'register':case 'solutions':dom.append(span('\u200b'));break;
    case 'fraction':{
      const top=document.createElement('sup'),bottom=document.createElement('sub');
      top.textContent=view.numerator;
      bottom.textContent=view.denominator;
      if(view.number)dom.append(view.number+'\u2009');
      dom.append(top,'⁄',bottom);
      break;
    }
    case 'callout':dom.append(span(text,'boxed'));break;
    case 'dash':{
      const line=span('','dash');
      const [on,off]=view.pattern;
      line.style.width=view.width+'px';
      line.style.height=view.height+'px';
      line.style.verticalAlign=view.raise||'baseline';
      // TeX leaders use only complete dash/space pairs inside the span.
      const pitch=on+off,filled=Math.floor(view.width/pitch)*pitch;
      const gap=view.center?(view.width-filled)/2:0;
      line.style.backgroundImage='repeating-linear-gradient(to right,currentColor 0 '+on+'px,transparent '+on+'px '+pitch+'px)';
      line.style.backgroundPositionX=gap+'px';
      line.style.backgroundRepeat='no-repeat';
      line.style.backgroundSize=filled+'px 100%';
      dom.append(line);
      break;
    }
    case 'boxes':return boxRun(dom,view);
    case 'measured':return measuredBox(dom,view);
    case 'mathSize':{
      const formula=equation(view.text,props.editor);
      formula.style.fontSize=view.scale+'em';
      dom.append(formula);
      break;
    }
    case 'literal':dom.textContent=text;break;
    case 'ruby':{
      const ruby=document.createElement('ruby'),rt=document.createElement('rt');
      rt.textContent=view.reading;
      ruby.append(text,rt);
      dom.append(ruby);
      break;
    }
    case 'date':{
      const suffix=document.createElement('sup');
      suffix.textContent=view.suffix;
      dom.append(view.weekday+' '+view.day,suffix,' '+view.month+', '+view.year);
      break;
    }
    case 'keys':case 'menu':case 'directory':
      view.parts.forEach((part,i)=>{
        if(i)dom.append(kind==='keys'?' + ':kind==='directory'?' / ':' › ');
        dom.append(span(part,kind==='keys'?'key':'menu-item'));
      });
      break;
    case 'scaled':{
      const item=span(text);
      item.style.fontSize=view.scale+'em';
      dom.append(item,view.tail??'');
      break;
    }
    case 'tracking':dom.style.letterSpacing=view.space+'em';dom.textContent=text;break;
    case 'contour':
      dom.style.webkitTextStroke='.06em '+view.color;
      dom.style.paintOrder='stroke fill';
      dom.textContent=text;
      break;
    case 'trim':{
      const [l,b,r,t]=view.trim,item=span(text);
      item.style.display='inline-block';
      item.style.margin='-'+t+' -'+r+' -'+b+' -'+l;
      if(view.clip)item.style.clipPath='inset('+[t,r,b,l].join(' ')+')';
      dom.append(item);
      break;
    }
    case 'margin':case 'textblock':
      dom.style.marginLeft=view.left;
      if(view.right)dom.style.marginRight=view.right;
      if(view.width)dom.style.width=view.width;
      if(view.border)dom.style.border='1px solid';
      if(view.hanging)dom.style.textIndent='-'+view.left;
      dom.textContent=text;
      break;
    case 'position':{
      // The browser can test the sign of its own paper coordinate, never a
      // TeX sp value. Re-evaluate when layout moves the paper or its margin.
      const anchor=span(text),tail=span();
      dom.append(anchor,tail);
      const observer=new ResizeObserver(()=>{
        const page=dom.closest('.document-page');
        const positive=page&&anchor.getBoundingClientRect().left>page.getBoundingClientRect().left;
        tail.textContent=positive?view.positive:'';
      });
      observer.observe(dom);
      observer.observe(props.view.dom);
      return ()=>observer.disconnect();
    }
    case 'tabstop':{
      const left=span(view.left),right=span(view.right);
      left.style.display='inline-block';
      dom.append(left,right);
      const observer=new ResizeObserver(()=>{
        const width=left.offsetWidth;
        const stop=view.stops.find(n=>n>width);
        right.style.marginLeft=stop?stop-width+'px':'0';
        right.style.display=stop?'inline':'block';
      });
      observer.observe(left);
      return ()=>observer.disconnect();
    }
    case 'deferred':dom.append(span(text,'deferred'),view.tail??'');break;
    case 'theorem':
      dom.dataset.style=view.style;
      dom.append(span(view.title,'title'),span(text,'statement'));
      break;
    case 'notes':{
      dom.append(text);
      const list=span('','notes');
      if(view.end)list.append(span('Notes','title'));
      for(const item of view.notes){
        const marker=document.createElement('sup'),line=span('','note');
        if(item.mark)marker.textContent=item.mark;
        else marker.className=view.end?'package-endnote':'package-footnote';
        dom.append(marker);
        line.append(marker.cloneNode(true),' '+item.text);
        list.append(line);
      }
      dom.append(list);
      break;
    }
    case 'grid':case 'tasks':{
      const grid=span('','matrix');
      const n=kind==='tasks'?view.columns:view.rows[0].length;
      grid.style.gridTemplateColumns='repeat('+n+','+(kind==='tasks'?'minmax(0,1fr)':'auto')+')';
      if(view.width){
        grid.style.width=(view.width*100)+'%';
        grid.style.gridTemplateColumns=[...view.columns].map(c=>c==='X'?'minmax(0,1fr)':'auto').join(' ');
      }
      if(kind==='tasks')view.items.forEach((item,i)=>grid.append(span((view.label??String.fromCharCode(97+i)+')')+' '+item)));
      else for(const row of view.rows)row.forEach((cell,i)=>{
        const entry=span(cell);
        entry.style.textAlign=({X:'left',l:'left',c:'center',r:'right'})[view.columns?.[i]]??'right';
        grid.append(entry);
      });
      if(view.brackets)dom.append('(',grid,')');
      else dom.append(grid);
      break;
    }
    case 'directoryTree':
      for(const row of view.rows){
        const entry=span(row.text,'directory-row');
        entry.style.marginLeft=(row.level-1)*1.6+'em';
        dom.append(entry);
      }
      break;
    case 'tree':case 'proof':dom.append(tree(view.root,kind==='proof',view.draw));break;
    case 'listing':{
      const code=document.createElement('code');
      code.style.tabSize=view.tabs||8;
      code.textContent=view.lines.map((line,i)=>{
        if(view.start==null)return line;
        return ((view.start+i)%view.interval===0?String(view.start+i):'').padStart(4)+'  '+line;
      }).join('\n');
      dom.append(code);
      break;
    }
    case 'layer':
      dom.dataset.layer=view.key;
      dom.hidden=!view.visible;
      dom.textContent=text;
      break;
    case 'switch':{
      const button=document.createElement('button');
      button.type='button';
      button.textContent=text;
      button.onclick=()=>{
        const layers=[...props.view.dom.querySelectorAll('.package-surface[data-layer]')].filter(el=>el.dataset.layer===view.key);
        if(layers.length===1){
          layers[0].hidden=!layers[0].hidden;
          button.setAttribute('aria-pressed',String(!layers[0].hidden));
        }
      };
      dom.append(button);
      break;
    }
  }
}

function projectReader(project){
  const model=project();
  const assets=model?null:new Map(projectAssets());
  return path=>{
    if(!model)return assets.get(path);
    const file=model.files.get(path);
    if(!file||file.missing)return;
    if(file.dirty&&typeof file.draft==='string')return new Blob([file.draft]);
    if(file.bytes instanceof Uint8Array)return new Blob([file.bytes]);
    if(typeof file.text==='string')return new Blob([file.text]);
  };
}

async function textAttachment(view,read){
  const file=read(view.path);
  if(file&&file.size<=65536)return projectTextPreview(view,await file.text());
}

function inlineCount(props,surface,options,project){
  let revision=0,lastParent;
  const refresh=async()=>{
    const request=++revision,pos=props.getPos();
    if(pos==null)return;
    const at=props.view.state.doc.resolve(pos),parts=[];
    lastParent=at.parent;
    lastParent.forEach(child=>parts.push(child.isText?{text:child.text}:child.type.name==='rawInline'?{source:child.attrs.source}:{}));
    const view=rowCountFile(parts,at.index(),options.macroCommands);
    const data=view&&await textAttachment(view,projectReader(project));
    if(request!==revision)return;
    if(!data){
      surface.textContent=props.node.attrs.source;
      delete surface.parentElement.dataset.packagePreview;
      return;
    }
    surface.parentElement.dataset.packagePreview='rowcount';
    surface.textContent=view.print?data.text:'\u200b';
  };
  const update=({transaction})=>{
    if(!transaction.docChanged)return;
    const pos=props.getPos();
    if(pos!=null&&transaction.doc.resolve(pos).parent!==lastParent)refresh();
  };
  const unsubscribe=onAssetsChanged(refresh);
  props.editor.on('transaction',update);
  refresh();
  return ()=>{revision++;unsubscribe();props.editor.off('transaction',update);};
}

// TeX measures a tab from the start of the line. Measure the actual inline
// atom in the current paragraph, accounting for the page's visual zoom.
function inlineTab(props,surface,stop){
  const dom=surface.parentElement;
  dom.dataset.packagePreview='tab';
  surface.textContent='\u200b';
  let paragraph;
  const measure=()=>{
    const parent=dom.closest('p');
    if(!parent?.offsetWidth)return;
    if(parent!==paragraph){
      if(paragraph)observer.unobserve(paragraph);
      paragraph=parent;
      observer.observe(parent);
    }
    const rect=parent.getBoundingClientRect();
    if(!rect.width)return;
    const x=(surface.getBoundingClientRect().left-rect.left)*parent.offsetWidth/rect.width;
    surface.style.width=Math.max(0,stop-x)+'px';
  };
  const observer=new ResizeObserver(measure);
  observer.observe(surface);
  const update=({transaction})=>{if(transaction.docChanged)measure();};
  props.editor.on('transaction',update);
  return ()=>{observer.disconnect();props.editor.off('transaction',update);};
}

// A protected call may be an entire block or a single atom next to editable
// prose. Use the same literal renderer in either case. Keep the actual source
// in the node and the serialized clipboard, never in a second editable span.
export function inlinePackageView(props,surface,env,engine,project){
  const {node}=props;
  const {source,label}=node.attrs;
  if(source!==label||!env?.preamble||!['xelatex','lualatex'].includes(engine))return;
  const math=/^\$\\(mathlarger|mathsmaller)\{([a-zA-Z0-9]+)\}\$$/.exec(source);
  if(math&&staticMacroCommands(env.preamble,env).get(math[1])?.package==='relsize'){
    surface.parentElement.dataset.packagePreview='mathSize';
    surface.replaceChildren();
    renderLiteral(surface,{kind:'mathSize',text:math[2],scale:math[1]==='mathlarger'?1.2:.9},props);
    return;
  }
  const name=/^\\([a-zA-Z]+)(?![a-zA-Z@])/.exec(source)?.[1];
  if(!name||env.commands.has(name)||env.aliases?.has(name)||source.length>12000)return;
  const marker=name==='nomenclature'&&nomenclatureEntry(source)?'nomencl':
    name==='zsavepos'&&/^\\zsavepos\{[A-Za-z0-9:.-]+\}$/.test(source)?'zref-savepos':
    name==='hangpara'?'hanging':null;
  if(marker&&staticMacroCommands(env.preamble,env).get(name)?.package===marker){
    if(marker==='hanging'){
      // ProseMirror can reuse this leaf when typing moves it away from
      // paragraph start. Its decoration switches between source and marker.
      surface.parentElement.dataset.hangCommand='';
    }else{
      surface.classList.add('index-write');
      surface.replaceChildren();
    }
    surface.parentElement.setAttribute('aria-label',source);
    return;
  }
  if(!/^(?:DTL(?:rowcount|read|loadrawdb|loaddb)|textlarger|textsmaller|textscale|todo|tcbox|hdashrule|unit|unitfrac|sfrac|tabto|ruby|keys|menu|directory|textls|contour|trimbox|clipbox|collectbox|pgftext|formatdate|afterpage|AddToShipoutPictureFG|AddThispageHook|AddEverypageHook)$/.test(name))return;
  const options={engine,inline:true,environmentDefinitions:env,macroCommands:staticMacroCommands(env.preamble,env)};
  if(/^DTL(?:rowcount|read|loadrawdb|loaddb)$/.test(name))return inlineCount(props,surface,options,project);
  const view=packagePreview(source,options);
  if(view?.kind==='tab')return inlineTab(props,surface,view.stop);
  if(!view||!['scaled','callout','dash','fraction','ruby','menu','directory','keys','contour','tracking','deferred','date','trim','literal','node'].includes(view.kind))return;
  const dom=surface.parentElement;
  dom.dataset.packagePreview=view.kind;
  surface.replaceChildren();
  surface.classList.add('package-inline');
  if(view.kind==='node')surface.append(span(view.text,'boxed'));
  else renderLiteral(surface,view,props);
}

export function packageNodeView(props,project){
  const {node,editor}=props;
  const view=node.attrs.packagePreview;
  if(!view)return null;
  const dom=document.createElement('div');
  dom.dataset.raw='';
  dom.dataset.rawSource=JSON.stringify(node.attrs.source);
  dom.contentEditable='false';
  dom.setAttribute('aria-readonly','true');
  const surface=span('','surface');
  dom.setAttribute('aria-label',node.attrs.source);
  dom.append(surface);
  if(!view.path){
    dom.dataset.packagePreview=view.kind;
    return {dom,destroy:render(surface,view,editor)??renderLiteral(surface,view,props)};
  }
  let revision=0;
  const refresh=async()=>{
    const request=++revision;
    const read=projectReader(project);
    let result;
    if(view.kind==='svg'||view.kind==='pdfpages'){
      try{result=await illustration(view,read);}catch{/* Preserve the source on decode failure. */}
    }else{
      const data=await textAttachment(view,read);
      if(data){
        result=span();
        renderLiteral(result,data,props);
      }
    }
    if(request!==revision)return;
    if(result){
      dom.dataset.packagePreview=view.kind;
      surface.replaceChildren(result);
    }else{
      delete dom.dataset.packagePreview;
      surface.textContent=node.attrs.source;
    }
  };
  surface.textContent=node.attrs.source;
  const unsubscribe=onAssetsChanged(refresh);
  refresh();
  return {dom,destroy(){revision++;unsubscribe();}};
}
