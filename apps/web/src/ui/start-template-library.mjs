import thumbnails from '../../assets/templates/thumbnails/index.json' with {type:'json'};
import {startBrand} from './start-brand.mjs';
import {t} from './i18n.mjs';
import {listTexTemplates} from './tex-templates.mjs';
import {
  TEMPLATE_CATEGORIES,TEMPLATE_SUBCATEGORIES,TEMPLATE_SCENES,TEMPLATE_PAPERS,TEMPLATE_LAYOUTS,
  listProjectTemplates,loadProjectTemplate,
} from '../project/project-templates.mjs';
import {browseTemplates,featuredIds} from './template-browse.mjs';
import {documentLanguageSelect,languages,templateEdition,templateLanguages} from './template-editions.mjs';
import {projectPath} from '../project/paths.mjs';
import {icon} from '../editor/icons.js';

export {templateFilter} from './template-browse.mjs';

const categories={all:['全部模板','All templates'],recent:['最近查看','Recently viewed'],...TEMPLATE_CATEGORIES};
const engines={lualatex:'LuaLaTeX',xelatex:'XeLaTeX'};
const categoryIcons={
  all:'selectObjects',recent:'recentTemplates',papers:'sourceFile',reports:'reportTemplate',
  books:'bookTemplate',education:'educationTemplate',applications:'author',business:'businessTemplate',
  technical:'code',letters:'letterTemplate',notes:'styles',writing:'formatPainter',
};
const mainScenes=['business','career','university','publishing','engineering'];
const historyModes={viewed:['最近查看','Recently viewed'],used:['最近使用','Recently used']};

function remember(list,id) {
  const pos=list.indexOf(id);
  if(pos>=0)list.splice(pos,1);
  list.unshift(id);
  if(list.length>12)list.pop();
}

function selectBox(label,options,value,change) {
  const select=document.createElement('select');
  select.setAttribute('aria-label',label);
  for(const [key,names] of Object.entries(options))select.add(new Option(t(...names),key));
  select.value=value;
  select.onchange=()=>change(select.value);
  return select;
}

export function installStartTemplateLibrary({surface,mount,home,backToEditor=()=>false,run,createDocument,createProject,defaultFilename=()=>'lineae.tex'}) {
  const histories={viewed:[],used:[]};
  const files=listTexTemplates().map(item=>({...item,kind:'file'}));
  let projects=[],loaded=false,serial=0;
  let defaultName=defaultFilename;
  let category,query,criteria,sort,history,selected,fromFeature,scrollTop,filtersOpen,advancedOpen;
  let featureOffset,facetOffset;
  let filterButton,filters,search,grid,panel,navigation,title,feedback,facets,featured,results;
  const entries=()=>[...files,...projects];
  const label=item=>t(item.name.zh,item.name.en);
  function button(text,onClick) {
    const node=document.createElement('button');
    node.type='button';
    node.textContent=text;
    node.onclick=onClick;
    return node;
  }
  function clearFilters() {
    query=search.value='';
    criteria={};
    syncFilters();updateFacets();updateGrid();
    search.focus();
  }
  function setCategory(next) {
    category=next;
    query=search.value='';criteria={};history='viewed';
    panel.scrollTop=0;
    syncFilters();updateNavigation();updateGrid();
    navigation.querySelector('[aria-current]')?.focus();
  }
  function updateNavigation() {
    const available=new Set(entries().map(item=>item.category));
    navigation.replaceChildren();
    for(const [id,names] of Object.entries(categories)){
      if(id!=='all'&&id!=='recent'&&!available.has(id))continue;
      const control=button(t(...names),()=>setCategory(id));
      control.dataset.category=id;
      control.prepend(icon(categoryIcons[id]??'template'));
      if(category===id)control.setAttribute('aria-current','page');
      navigation.append(control);
      if(id==='recent'){
        // The type heading follows the two shortcuts.
        const heading=document.createElement('span');
        heading.className='start-category-label';
        heading.textContent=t('文档类型','Document type');
        navigation.append(heading);
      }
    }
    title.textContent=category==='all'?t('模板库','Template library'):t(...categories[category]);
    updateFacets();
  }
  function updateFacets() {
    const offset=facets.scrollLeft;
    facets.replaceChildren();
    function tab(value,text,current,action) {
      const control=button(text,()=>{
        action(value);syncFilters();updateFacets();updateGrid();
        facets.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
      });
      control.dataset.facet=value;
      control.setAttribute('aria-pressed',String(value===current));
      facets.append(control);
    }
    if(category==='all'){
      const setScene=value=>{criteria.scene=value;};
      const scene=criteria.scene||'';
      tab('',t('全部场景','All uses'),scene,setScene);
      for(const id of mainScenes)tab(id,t(...TEMPLATE_SCENES[id]),scene,setScene);
      const more=Object.fromEntries(Object.entries(TEMPLATE_SCENES).filter(([id])=>!mainScenes.includes(id)));
      const select=selectBox(t('更多场景','More uses'),{'':['更多','More'],...more},Object.hasOwn(more,scene)?scene:'',value=>{
        setScene(value);syncFilters();updateFacets();updateGrid();facets.querySelector('select').focus();
      });
      if(select.value)select.dataset.active='';
      facets.append(select);
    }else if(category==='recent'){
      for(const [id,names] of Object.entries(historyModes))tab(id,t(...names),history,value=>{history=value;});
    }else{
      const subtypes=new Set(entries().filter(item=>item.category===category).map(item=>item.subcategory));
      if(subtypes.size>1){
        const change=value=>{criteria.subcategory=value;};
        tab('',t('全部','All'),criteria.subcategory||'',change);
        for(const [id,names] of Object.entries(TEMPLATE_SUBCATEGORIES)){
          if(subtypes.has(id))tab(id,t(...names),criteria.subcategory,change);
        }
      }
    }
    facets.hidden=!facets.childElementCount;
    facets.scrollLeft=offset;
  }
  function syncFilters() {
    for(const control of filters.querySelectorAll('select'))control.value=criteria[control.dataset.field]||'';
  }
  function buildFilters() {
    const advanced=filters.querySelector('details');
    advanced.open=advancedOpen;
    advanced.querySelector('summary').textContent=t('高级筛选','Advanced filters');
    function field(key,names,values,extra=false) {
      const label=document.createElement('label');
      const text=t(...names);
      const select=selectBox(text,{'':['全部','All'],...values},criteria[key]||'',value=>{
        criteria[key]=value;
        if(key==='scene')updateFacets();
        updateGrid();
      });
      select.dataset.field=key;label.append(text,select);
      if(extra)advanced.append(label);else advanced.before(label);
    }
    field('scene',['使用场景','Use'],TEMPLATE_SCENES);
    field('language',['语言','Language'],languages);
    field('paper',['纸张','Paper'],TEMPLATE_PAPERS);
    field('layout',['版式','Layout'],TEMPLATE_LAYOUTS);
    field('kind',['模板类型','Template type'],{file:['单文件','Single file'],project:['工程','Project']},true);
    field('engine',['编译引擎','Engine'],{lualatex:['LuaLaTeX'],xelatex:['XeLaTeX']},true);
    field('license',['许可','License'],{'CC0-1.0':['CC0-1.0'],'LPPL-1.3':['LPPL-1.3'],'LPPL-1.3c':['LPPL-1.3c'],unverified:['未核实','Unverified']},true);
    advanced.before(button(t('清空筛选','Reset filters'),clearFilters));
    filters.hidden=!filtersOpen;
    filterButton.setAttribute('aria-expanded',String(filtersOpen));
    filterButton.onclick=()=>{
      if(closeFilter(true))return;
      filters.hidden=false;filterButton.setAttribute('aria-expanded','true');
      filters.querySelector('select').focus();
    };
  }
  let visibleCovers;
  function loadVisibleCovers(entries,observer){
    for(const {target,isIntersecting} of entries){
      if(!isIntersecting)continue;
      observer.unobserve(target);
      const img=target.querySelector('img');
      if(!img || !target.isConnected)continue;
      const cover=img.dataset.cover;
      const asset=thumbnails[cover];
      if(asset)img.srcset='assets/templates/thumbnails/'+asset.thumbnail+'.webp';
      img.src=cover;
    }
  }
  function editionPages(edition) {
    const pages=thumbnails[edition.cover]?.pages;
    return Array.isArray(pages)&&pages.length?pages.map(page=>page.preview):[edition.cover];
  }
  function preview(edition,loading='eager',{alt='',defer=false,onError}={}) {
    const img=document.createElement('img');
    img.loading=loading;img.decoding='async';img.alt=alt;
    if(defer)img.dataset.cover=edition.cover;
    else img.src=edition.cover;
    img.addEventListener('error',()=>{
      const fallback=document.createElement('span');fallback.className='start-no-image';
      fallback.textContent=t('预览不可用','Preview unavailable');
      img.replaceWith(fallback);onError?.();
    },{once:true});
    return img;
  }
  function previewTrack(container,pages,item,{loading='lazy',onFirstError}={}) {
    container.dataset.pages=String(pages.length);
    pages.forEach((path,index)=>{
      const alt=pages.length>1?`${label(item)} ${index+1}/${pages.length}`:label(item);
      container.append(preview({cover:path},index===0?'eager':loading,{
        alt,onError:index===0&&onFirstError?onFirstError:undefined,
      }));
    });
    return container;
  }
  function tile(item,pick=false) {
    const card=button('',()=>choose(item,pick));
    card.className='start-tile';
    if(pick)card.dataset.featuredId=item.id;
    else {card.dataset.templateId=item.id;card.dataset.kind=item.kind;}
    if(item.id===selected&&pick===fromFeature)card.dataset.selected='';
    const frame=document.createElement('span');
    const edition=templateEdition(item,criteria.language || undefined);
    frame.className='start-cover';frame.append(preview(edition,'lazy',{defer:true}));
    visibleCovers.observe(frame);
    const caption=document.createElement('span'),name=document.createElement('span'),lang=document.createElement('small');
    caption.className='start-caption';
    name.className='start-tile-name';name.textContent=label(item);
    lang.textContent=criteria.language||!item.translations?.length?t(...languages[edition.language]):t('中 / 英','ZH / EN');
    card.title=name.textContent;caption.append(name,lang);
    if(item.officialClass){
      const badge=document.createElement('span');
      badge.className='start-official-class';
      badge.textContent=t('官方文档类','Official class');
      badge.title=item.officialClass;
      caption.append(badge);
    }
    card.append(frame,caption);
    return card;
  }
  function updateGrid() {
    visibleCovers?.disconnect();
    const list=entries();
    const items=browseTemplates(list,{category,query,filters:criteria,sort,recent:histories[history]});
    const count=Object.values(criteria).filter(Boolean).length;
    filterButton.setAttribute('aria-pressed',String(count>0));
    filterButton.querySelector('span').textContent=t('筛选','Filter')+(count?' · '+count:'');
    featured.hidden=!(loaded&&category==='all'&&!query.trim()&&!count&&sort==='recommended');
    if(!featured.hidden){
      const picks=featuredIds.map(id=>list.find(item=>item.id===id)).filter(Boolean);
      featured.hidden=!picks.length;
      featured.querySelector('.start-grid').replaceChildren(...picks.map(item=>tile(item,true)));
    }else featured.querySelector('.start-grid').replaceChildren();
    const heading=query.trim()?t('搜索结果','Search results'):category==='recent'?t(...historyModes[history])
      :criteria.subcategory?t(...TEMPLATE_SUBCATEGORIES[criteria.subcategory])
      :criteria.scene?t(...TEMPLATE_SCENES[criteria.scene]):t(...categories[category]);
    const number=document.createElement('span');
    number.textContent=String(items.length);
    results.replaceChildren(heading,' ',number);
    grid.replaceChildren(...items.map(item=>tile(item)));
    if(!items.length){
      const empty=document.createElement('p');
      empty.className='start-library-empty';
      empty.textContent=category==='recent'&&!histories[history].length
        ?t('本次运行暂无记录','No history this session')
        :t('没有匹配的模板','No matching templates');
      if(query||count)empty.append(button(t('清除筛选','Clear filters'),clearFilters));
      grid.append(empty);
    }
  }
  async function loadProjects(version) {
    const data=await listProjectTemplates();
    if(version!==serial)return;
    projects=data.map(item=>({...item,kind:'project',cover:item.preview}));
    loaded=true;
  }
  function gallery(root,render,onError) {
    const version=++serial;
    criteria={};selected=null;
    visibleCovers?.disconnect();
    visibleCovers=new IntersectionObserver(loadVisibleCovers,{root,rootMargin:'160px'});
    render(entries(),tile);
    if(!loaded)loadProjects(version).then(()=>{
      if(version===serial)render(entries(),tile);
    },error=>{if(version===serial)onError(error.message);});
  }
  async function readProjects(version) {
    try{
      await loadProjects(version);
      if(version!==serial)return;
      feedback.hidden=true;
      const active=document.activeElement;
      updateNavigation();updateGrid();
      if(active?.dataset.templateId)focusTile(active.dataset.templateId,false);
      else if(active?.dataset.category)navigation.querySelector('[aria-current]')?.focus();
    }catch(error){
      if(version!==serial)return;
      feedback.hidden=false;
      const retry=button(t('重试','Retry'),()=>{
        retry.disabled=true;void readProjects(version);
      });
      feedback.replaceChildren(String(error.message??error),' ',retry);
    }
  }
  function focusTile(id,pick) {
    const attr=pick?'featuredId':'templateId';
    const parent=pick?featured:grid;
    [...parent.querySelectorAll('.start-tile')].find(node=>node.dataset[attr]===id)?.focus({preventScroll:true});
  }
  function closeFilter(restore=false) {
    if(!filters?.isConnected||filters.hidden)return false;
    filters.hidden=true;filterButton.setAttribute('aria-expanded','false');
    if(restore)filterButton.focus();
    return true;
  }
  function show({restore=false}={}) {
    const version=++serial;
    if(!restore){
      category='all';query='';criteria={};sort='recommended';history='viewed';
      selected=null;fromFeature=false;scrollTop=0;filtersOpen=false;advancedOpen=false;
      featureOffset=facetOffset=0;
    }
    mount('library');
    surface.innerHTML=`
      <div class="start-rail">
        ${startBrand}
        <nav class="start-nav start-categories"></nav><div class="start-library-back"></div>
      </div>
      <section class="start-library-panel">
        <div class="start-library-bar">
          <h1></h1><div class="start-search"><input type="search"></div>
          <button type="button" data-filter-toggle aria-controls="start-type-filter"><span></span></button>
        </div>
        <div class="start-facets"></div>
        <div id="start-type-filter" class="start-filters" hidden><details><summary></summary></details></div>
        <p class="start-load" role="status" hidden></p>
        <section class="start-featured" hidden><h2></h2><div class="start-grid"></div></section>
        <h2 class="start-results" aria-live="polite"></h2><div class="start-grid"></div>
      </section>`;
    const find=s=>surface.querySelector(s);
    navigation=find('nav');panel=find('.start-library-panel');grid=find('.start-results + .start-grid');
    visibleCovers?.disconnect();
    visibleCovers=new IntersectionObserver(loadVisibleCovers,{root:panel,rootMargin:'160px'});
    title=find('h1');feedback=find('.start-load');results=find('.start-results');
    facets=find('.start-facets');featured=find('.start-featured');
    featured.querySelector('h2').textContent=t('精选模板','Featured templates');
    const back=button(backToEditor()?t('返回','Back'):t('返回开始','Back to start'),home);
    back.prepend(icon('chevronLeft'));back.dataset.libraryBack='';find('.start-library-back').append(back);
    search=find('input');
    search.placeholder=t('搜索模板、用途或关键词','Search templates, uses or keywords');
    search.setAttribute('aria-label',t('搜索模板','Search templates'));search.value=query;
    search.oninput=()=>{
      query=search.value;
      if(query.trim()&&category!=='all'){
        category='all';criteria.subcategory='';updateNavigation();
      }
      updateGrid();
    };
    find('.start-search').prepend(icon('find'));
    const order=selectBox(t('排序','Sort'),{
      recommended:['推荐顺序','Recommended'],name:['名称顺序','Name'],category:['按文档类型','Document type'],
    },sort,value=>{sort=value;updateGrid();});
    order.className='start-sort';find('.start-library-bar').append(order);
    filterButton=find('[data-filter-toggle]');
    filterButton.prepend(icon('filterTemplates'));
    filterButton.setAttribute('aria-label',t('筛选模板','Filter templates'));
    filters=find('.start-filters');
    buildFilters();updateNavigation();updateGrid();
    panel.scrollTop=scrollTop;
    facets.scrollLeft=facetOffset;
    featured.querySelector('.start-grid').scrollLeft=featureOffset;
    if(restore&&selected)focusTile(selected,fromFeature);
    else search.focus({preventScroll:true});
    if(!loaded){
      feedback.textContent=t('正在加载工程模板…','Loading project templates…');feedback.hidden=false;
      void readProjects(version);
    }
  }
  function savePosition() {
    scrollTop=panel.scrollTop;
    featureOffset=featured.querySelector('.start-grid').scrollLeft;
    facetOffset=facets.scrollLeft;
    filtersOpen=!filters.hidden;
    advancedOpen=filters.querySelector('details').open;
  }
  let detailItem=null,edition,draftName='';
  let returnToGallery=null;
  function choose(item,pick,restore=null) {
    returnToGallery=restore;
    if(!restore)savePosition();
    selected=item.id;fromFeature=pick;
    remember(histories.viewed,item.id);
    detailItem=item;
    edition=templateEdition(item,criteria.language || undefined);
    draftName=defaultName(item) || 'lineae.tex';
    detail();
  }
  function normalizedName(value) {
    if(!value.trim()||value.includes('/')||value.trim().toLowerCase()==='.tex')return '';
    try {
      projectPath(value);
      const name=/\.tex$/i.test(value)?value:value+'.tex';
      return new TextEncoder().encode(name).length<=255?name:'';
    } catch {return '';}
  }
  function detail({focus='back'}={}) {
    ++serial;
    visibleCovers?.disconnect();
    const item=detailItem;
    mount('detail');
    surface.innerHTML='<section class="start-detail"><div class="start-detail-nav"></div><div class="start-detail-body"><div class="start-preview"></div><form class="start-info"><h1></h1><p class="start-description" hidden></p><dl></dl><p class="start-template-warning" hidden></p><p class="start-template-note" hidden></p><label class="start-name"><span></span><input type="text" autocomplete="off" spellcheck="false"></label><p class="start-name-error" role="status" hidden></p></form></div></section>';
    const find=s=>surface.querySelector(s);
    const back=button(t('模板库','Templates'),()=>stepBack());
    back.dataset.detailBack='';back.prepend(icon('chevronLeft'));find('.start-detail-nav').append(back);
    const frame=find('.start-preview');
    const zoom=button(t('放大预览','Enlarge preview'),()=>enlarge(item));
    zoom.dataset.enlarge='';
    const pages=document.createElement('div');pages.className='start-preview-pages';
    previewTrack(pages,editionPages(edition),item,{onFirstError:()=>{zoom.hidden=true;}});
    frame.append(pages,zoom);
    find('h1').textContent=label(item);
    function showText(selector,text) {
      if(!text)return;
      const node=find(selector);
      node.textContent=t(text.zh,text.en);node.hidden=false;
    }
    showText('.start-description',item.description);
    showText('.start-template-note',item.editingNote??(item.compatibility?.browser==='full'?null:item.compatibility?.note));
    const metadata=find('dl');
    function row(term,value) {
      const dt=document.createElement('dt'),dd=document.createElement('dd');
      dt.textContent=term;dd.append(value);metadata.append(dt,dd);
    }
    const project=item.kind==='project';
    showText('.start-template-warning',item.warning);
    row(t('类型','Type'),project?t('工程模板','Project template'):t('单文件模板','Single-file template'));
    row(t('引擎','Engine'),engines[item.engine]??item.engine);
    const language=documentLanguageSelect(templateLanguages(item),edition.language);
    language.onchange=()=>{
      edition=templateEdition(item,language.value);
      detail({focus:'language'});
    };
    row(t('文档语言','Document language'),language);
    if(item.officialClass)row(t('官方文档类','Official class'),item.officialClass);
    row(t('页面','Page'),t(...TEMPLATE_PAPERS[item.paper])+' · '+t(...TEMPLATE_LAYOUTS[item.layout]));
    row(t('使用场景','Uses'),item.scenes.map(id=>t(...TEMPLATE_SCENES[id])).join(t('、',', ')));
    row(t('文件数','Files'),project?item.files.length:1);
    const license=document.createElement(item.licenseUrl?'a':'span');
    license.textContent=item.license??t('未核实','Unverified');
    if(item.licenseUrl){license.href=item.licenseUrl;license.target='_blank';license.rel='noopener noreferrer';}
    row(t('许可证','License'),license);
    if(project){
      if(item.source){
        const source=document.createElement('a');
        source.href=item.source.url;source.target='_blank';source.rel='noopener noreferrer';
        source.textContent=`${item.source.author} · ${item.source.package} ${item.source.version}`;
        source.title=item.source.file;
        row(t('作者与来源','Author and source'),source);
      }else row(t('作者与来源','Author and source'),t('Lineae 原创','Lineae original'));
    }
    const name=find('.start-name input'),error=find('.start-name-error');
    name.readOnly=project;
    name.value=project?item.entry:draftName;
    find('.start-name span').textContent=project?t('工程入口文件','Project entry file'):t('文档名称','Document name');
    name.oninput=()=>{draftName=name.value;name.removeAttribute('aria-invalid');error.hidden=true;};
    const create=button(project?t('创建工程','Create project'):t('创建文档','Create document'),null);
    create.type='submit';create.dataset.createTemplate='';
    const form=find('form');
    form.append(create);
    form.onsubmit=e=>{
      e.preventDefault();
      const suggested=project?'':normalizedName(name.value);
      if(!project&&!suggested){
        error.textContent=t('请输入有效的文件名，不含路径','Enter a valid filename without a path');
        error.hidden=false;name.setAttribute('aria-invalid','true');name.focus();return;
      }
      void run(async current=>{
        let success;
        if(project){
          success=await createProject(()=>loadProjectTemplate(item.id,edition.language));
        }else{
          const source=await item.loadSource(edition.language);
          if(!current())return;
          success=await createDocument(source,suggested);
        }
        if(success===true)remember(histories.used,item.id);
      });
    };
    if(focus==='language')language.focus();
    else if(focus==='name')name.focus();
    else if(focus==='zoom')zoom.focus();
    else back.focus();
  }
  function enlarge(item) {
    mount('preview');
    const viewer=document.createElement('section');
    viewer.className='start-large-preview';
    const close=button(t('关闭放大预览','Close enlarged preview'),()=>detail({focus:'zoom'}));
    close.prepend(icon('chevronLeft'));
    const pages=document.createElement('div');pages.className='start-large-preview-pages';
    previewTrack(pages,editionPages(edition),item);
    viewer.append(close,pages);surface.append(viewer);close.focus();
  }
  function stepBack() {
    if(closeFilter(true))return true;
    if(surface.parentElement.dataset.view==='preview'){detail({focus:'zoom'});return true;}
    if(surface.parentElement.dataset.view==='detail'){
      if(returnToGallery)returnToGallery();
      else show({restore:true});
      return true;
    }
    return false;
  }
  function relocalize() {
    const view=surface.parentElement.dataset.view,old=document.activeElement;
    if(view==='preview'){enlarge(detailItem);return;}
    const isText=old?.matches('input');
    const selection=isText?[old.selectionStart,old.selectionEnd]:null;
    if(view==='detail')detail({focus:isText?'name':'back'});
    else{
      savePosition();
      show({restore:true});
      if(isText)search.focus();
    }
    if(isText&&selection[0]!==null)document.activeElement.setSelectionRange(...selection);
  }
  function configure({defaultFilename:nextDefault}={}) {
    if(nextDefault)defaultName=nextDefault;
  }
  return {show,gallery,choose,stepBack,relocalize,configure,invalidate:()=>{serial++;returnToGallery=null;visibleCovers?.disconnect();}};
}
