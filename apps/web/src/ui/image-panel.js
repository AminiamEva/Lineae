import { t } from './i18n.mjs';
import { icon } from '../editor/icons.js';
import { buildRibbonGroups } from './ribbon-groups.js';
import { openColorPalette } from './color-palette.js';

function setColorButton(button, hex) {
  button.dataset.hex = hex;
  button.style.setProperty('--swatch', hex);
  button.title = hex;
  button.setAttribute('aria-label', hex);
}

function labelText(element, zh, en) {
  element.dataset.zh = zh;
  element.dataset.en = en;
  element.textContent = t(zh,en);
  return element;
}

function dimensions(value) {
  const match = /^(\d+(?:\.\d+)?|\.\d+)(\\textwidth|\\linewidth|\\columnwidth|cm|mm|pt|in)$/.exec(String(value ?? ''));
  return match ? {number:match[1],unit:match[2]} : {number:'',unit:'\\textwidth'};
}

function spacingNumber(value) {
  return String(value ?? '').match(/\d+(?:\.\d+)?/)?.[0] ?? '';
}

export function installImagePanel({getFolio,onUpdate, onReplace, onSpacing, getSpacing, onCrop, onGroup, onUngroup, onInsertFigure}) {
  const foreground=()=>{
    const folio=getFolio?.();
    return folio?.active?folio:null;
  };
  const panel = document.createElement('div');
  panel.className = 'tools home-ribbon image-tools';
  panel.hidden = true;
  let attrs = null;
  let beta,dispatch;

  const header = document.createElement('div');
  header.className = 'image-header';
  const path = document.createElement('code');
  path.className = 'image-path';
  const replace = document.createElement('button');
  replace.type = 'button';
  labelText(replace,'替换图片','Replace image');
  header.append(path,replace);

  const basic = document.createElement('section');
  basic.className = 'image-group';
  const basicTitle = document.createElement('div');
  basicTitle.className = 'image-group-title';
  labelText(basicTitle,'基础变换','Transform');
  const basicGrid = document.createElement('div');
  basicGrid.className = 'image-grid';
  function numberUnit(zh,en,{step='0.1',min='0',max='100'}={}) {
    const field=document.createElement('label');
    field.className='image-field';
    const caption=document.createElement('span');
    labelText(caption,zh,en);
    const line=document.createElement('span');line.className='image-line';
    const number=document.createElement('input');number.type='number';number.step=step;number.min=min;number.max=max;
    number.setAttribute('aria-label',t(zh,en));
    const unit=document.createElement('select');
    unit.setAttribute('aria-label',t(zh+'单位',en+' unit'));
    for(const value of ['\\textwidth','\\linewidth','cm','mm','pt'])unit.append(new Option(value,value));
    line.append(number,unit);field.append(caption,line);
    return {field,number,unit};
  }
  const width=numberUnit('宽度','Width');
  const height=numberUnit('高度','Height');
  const scaleField=document.createElement('label');scaleField.className='image-field';
  const scaleCaption=document.createElement('span');labelText(scaleCaption,'缩放','Scale');
  const scale=document.createElement('input');scale.type='number';scale.min='10';scale.max='200';scale.step='1';scale.setAttribute('aria-label',t('缩放','Scale'));
  const scaleOutput=document.createElement('output');scaleOutput.textContent='100%';
  scaleField.append(scaleCaption,scale,scaleOutput);
  const angleField=document.createElement('label');angleField.className='image-field';
  const angleCaption=document.createElement('span');labelText(angleCaption,'旋转角度','Rotation');
  const angle=document.createElement('input');angle.type='number';angle.min='-360';angle.max='360';angle.step='1';angle.setAttribute('aria-label',t('旋转角度','Rotation'));
  angleField.append(angleCaption,angle);
  const originField=document.createElement('label');originField.className='image-field';
  const originCaption=document.createElement('span');labelText(originCaption,'旋转中心','Origin');
  const origin=document.createElement('select');origin.setAttribute('aria-label',t('旋转中心','Origin'));
  for(const [value,zh,en] of [
    ['c','中心','Center'],['l','左中','Center left'],['r','右中','Center right'],
    ['t','上中','Top center'],['b','下中','Bottom center'],
    ['lt','左上','Top left'],['lb','左下','Bottom left'],
    ['rt','右上','Top right'],['rb','右下','Bottom right'],
  ]) origin.append(labelText(new Option('',value),zh,en));
  originField.append(originCaption,origin);
  const keepField=document.createElement('label');keepField.className='image-check';
  const keep=document.createElement('input');keep.type='checkbox';
  const keepCaption=document.createElement('span');labelText(keepCaption,'保持宽高比','Keep aspect ratio');
  keepField.append(keep,keepCaption);
  const flipRow=document.createElement('div');flipRow.className='image-flips';
  const flipH=document.createElement('button');flipH.type='button';labelText(flipH,'水平翻转','Flip horizontal');
  const flipV=document.createElement('button');flipV.type='button';labelText(flipV,'垂直翻转','Flip vertical');
  flipRow.append(flipH,flipV);
  const basicRows=document.createElement('div');
  basicRows.className='image-rows';
  const basicRow=(...items)=>{const row=document.createElement('div');row.className='image-grid';row.append(...items);basicRows.append(row);};
  basicRow(width.field,height.field);
  basicRow(scaleField,angleField,originField);
  basicRow(keepField,flipRow);

  const layout = document.createElement('section');
  layout.className='image-group';
  const layoutTitle=document.createElement('div');layoutTitle.className='image-group-title';labelText(layoutTitle,'布局与题注','Layout & caption');
  const layoutGrid=document.createElement('div');layoutGrid.className='image-grid';
  const figureField=document.createElement('label');figureField.className='image-check';
  const figure=document.createElement('input');figure.type='checkbox';
  const figureCaption=document.createElement('span');labelText(figureCaption,'使用 figure 浮动体','Use figure float');figureField.append(figure,figureCaption);
  const placementField=document.createElement('label');placementField.className='image-field';
  const placementCaption=document.createElement('span');labelText(placementCaption,'浮动策略','Float placement');
  const placement=document.createElement('select');
  placement.setAttribute('aria-label',t('浮动策略','Float placement'));
  for(const [value] of [['','默认'],['h','此处优先'],['t','页顶'],['b','页底'],['p','独立浮动页'],['H','固定在此处']])placement.append(new Option(value===''?t('默认 [tbp]','Default [tbp]'):value==='h'?t('优先此处 [h]','Here [h]'):value==='t'?t('页面顶部 [t]','Top [t]'):value==='b'?t('页面底部 [b]','Bottom [b]'):value==='p'?t('独立浮动页 [p]','Float page [p]'):t('固定 [H]','Fixed [H]'),value));
  placementField.append(placementCaption,placement);
  const alignField=document.createElement('label');alignField.className='image-field';
  const alignCaption=document.createElement('span');labelText(alignCaption,'对齐','Alignment');
  const align=document.createElement('select');
  align.setAttribute('aria-label',t('对齐','Alignment'));
  for(const [value,zh,en] of [['center','居中','Center'],['','默认','Default'],['left','左','Left'],['right','右','Right']])align.append(new Option(t(zh,en),value));
  alignField.append(alignCaption,align);
  const captionEnabledField=document.createElement('label');captionEnabledField.className='image-check';
  const captionEnabled=document.createElement('input');captionEnabled.type='checkbox';
  const captionEnabledCaption=document.createElement('span');labelText(captionEnabledCaption,'打开题注','Enable caption');captionEnabledField.append(captionEnabled,captionEnabledCaption);
  const captionNumberedField=document.createElement('label');captionNumberedField.className='image-check';
  const captionNumbered=document.createElement('input');captionNumbered.type='checkbox';
  const captionNumberedCaption=document.createElement('span');labelText(captionNumberedCaption,'题注标号','Numbered caption');captionNumberedField.append(captionNumbered,captionNumberedCaption);
  const captionPosition=document.createElement('select');captionPosition.setAttribute('aria-label',t('题注位置','Caption position'));
  captionPosition.append(new Option(t('图下方','Below image'),'below'),new Option(t('图上方','Above image'),'above'));
  const captionPositionField=document.createElement('label');captionPositionField.className='image-field';
  const cpCaption=document.createElement('span');labelText(cpCaption,'题注位置','Caption position');
  captionPositionField.append(cpCaption,captionPosition);
  const labelField=document.createElement('label');labelField.className='image-field';
  const labelCaption=document.createElement('span');labelText(labelCaption,'标签','Label');
  const label=document.createElement('input');label.type='text';label.placeholder='fig:name';label.setAttribute('aria-label',t('标签','Label'));
  labelField.append(labelCaption,label);
  const captionField=document.createElement('label');captionField.className='image-field';captionField.hidden=true;
  const captionText=document.createElement('input');captionText.type='text';captionText.setAttribute('aria-label',t('题注','Caption'));
  captionField.append(labelText(document.createElement('span'),'题注','Caption'),captionText);
  const wrapEnabledField=document.createElement('label');wrapEnabledField.className='image-check';
  const wrapEnabled=document.createElement('input');wrapEnabled.type='checkbox';
  const wrapEnabledCaption=document.createElement('span');labelText(wrapEnabledCaption,'文字环绕','Wrap text');wrapEnabledField.append(wrapEnabled,wrapEnabledCaption);
  const wrapCenteringField=document.createElement('label');wrapCenteringField.className='image-check';
  const wrapCentering=document.createElement('input');wrapCentering.type='checkbox';
  wrapCentering.setAttribute('aria-label',t('环绕内居中','Center in wrap'));
  const wrapCenteringCaption=document.createElement('span');labelText(wrapCenteringCaption,'环绕内居中','Center in wrap');
  wrapCenteringField.append(wrapCentering,wrapCenteringCaption);
  const wrapSideField=document.createElement('label');wrapSideField.className='image-field';
  const wrapSideCaption=document.createElement('span');labelText(wrapSideCaption,'环绕方向','Wrap side');
  const wrapSide=document.createElement('select');wrapSide.setAttribute('aria-label',t('环绕方向','Wrap side'));
  wrapSide.append(new Option(t('右侧','Right'),'r'),new Option(t('左侧','Left'),'l'),new Option(t('内侧','Inside'),'i'),new Option(t('外侧','Outside'),'o'));
  wrapSideField.append(wrapSideCaption,wrapSide);
  const wrapWidth=numberUnit('环绕宽度','Wrap width');
  const wrapWidthField=wrapWidth.field;
  wrapWidthField.classList.add('image-wrap-width');
  const wrapOverhangField=document.createElement('label');wrapOverhangField.className='image-field';
  const wrapOverhangCaption=document.createElement('span');labelText(wrapOverhangCaption,'伸出量','Overhang');
  const wrapOverhang=document.createElement('input');wrapOverhang.type='text';wrapOverhang.placeholder='0pt';wrapOverhang.setAttribute('aria-label',t('伸出量','Overhang'));
  wrapOverhangField.append(wrapOverhangCaption,wrapOverhang);
  const wrapLinesField=document.createElement('label');wrapLinesField.className='image-field';
  const wrapLinesCaption=document.createElement('span');labelText(wrapLinesCaption,'行数','Lines');
  const wrapLines=document.createElement('input');wrapLines.type='number';wrapLines.min='1';wrapLines.max='80';wrapLines.setAttribute('aria-label',t('环绕行数','Wrapped lines'));
  wrapLinesField.append(wrapLinesCaption,wrapLines);
  const layoutRows=document.createElement('div');
  layoutRows.className='image-rows';
  const layoutRow=(...items)=>{const row=document.createElement('div');row.className='image-grid';row.append(...items);layoutRows.append(row);};
  layoutRow(figureField,placementField,alignField);
  layoutRow(captionEnabledField,captionNumberedField,captionPositionField,captionField,labelField);
  layoutRow(wrapEnabledField,wrapCenteringField,wrapSideField,wrapWidthField,wrapOverhangField,wrapLinesField);

  const appearance=document.createElement('section');appearance.className='image-group';
  const appearanceTitle=document.createElement('div');appearanceTitle.className='image-group-title';labelText(appearanceTitle,'裁剪与外观','Crop & appearance');
  const appearanceGrid=document.createElement('div');appearanceGrid.className='image-grid';
  const cropButton=document.createElement('button');cropButton.type='button';cropButton.className='image-crop-button';
  cropButton.dataset.zhTitle='裁剪图片';cropButton.dataset.enTitle='Crop image';
  cropButton.title=t('裁剪图片','Crop image');cropButton.setAttribute('aria-label',cropButton.title);
  cropButton.append(icon('crop'));
  cropButton.addEventListener('click',()=>beta?dispatch('imageCrop'):onCrop?.());
  const borderField=document.createElement('label');borderField.className='image-check';
  const border=document.createElement('input');border.type='checkbox';
  const borderCaption=document.createElement('span');labelText(borderCaption,'边框','Border');borderField.append(border,borderCaption);
  const borderWidth=document.createElement('select');for(const value of ['0.2pt','0.4pt','0.8pt','1pt'])borderWidth.append(new Option(value,value));
  const borderColor=document.createElement('button');borderColor.type='button';borderColor.className='image-color-button';
  setColorButton(borderColor,'#000000');
  function chooseColor(anchor,apply){
    const folio=foreground(),owner=folio?.command('editTarget');
    openColorPalette({anchor,value:anchor.dataset.hex,onPick:hex=>{
      if(folio!==foreground()||folio&&!owner?.current())return;
      setColorButton(anchor,hex);
      apply(hex);
    }});
  }
  borderColor.addEventListener('click',()=>chooseColor(borderColor,hex=>update({borderColor:hex})));
  const backgroundField=document.createElement('label');backgroundField.className='image-field';
  const bgCaption=document.createElement('span');labelText(bgCaption,'背景色','Background');
  const background=document.createElement('button');background.type='button';background.className='image-color-button';
  setColorButton(background,'#ffffff');
  background.addEventListener('click',()=>chooseColor(background,hex=>{
    if(useBackground.checked)update({background:hex});
  }));
  const useBackground=document.createElement('input');useBackground.type='checkbox';
  backgroundField.append(bgCaption,useBackground,background);
  appearanceGrid.append(cropButton,borderField,borderWidth,borderColor,backgroundField);
  appearance.append(appearanceTitle,appearanceGrid);

  const spacing=document.createElement('section');spacing.className='image-group';
  const spacingTitle=document.createElement('div');spacingTitle.className='image-group-title';labelText(spacingTitle,'全局图片间距','Global image spacing');
  const spacingGrid=document.createElement('div');spacingGrid.className='image-grid';
  const spacingInputs={};
  for(const [name,zh,en] of [['textfloatsep','顶部/底部浮动体','Top/bottom floats'],['intextsep','文中浮动体','In-text floats'],['floatsep','浮动体之间','Between floats']]){
    const field=document.createElement('label');field.className='image-field';
    const caption=document.createElement('span');labelText(caption,zh,en);
    const input=document.createElement('input');input.type='number';input.step='1';input.min='0';
    field.append(caption,input);spacingGrid.append(field);spacingInputs[name]=input;
  }
  const resetSpacing=document.createElement('button');resetSpacing.type='button';labelText(resetSpacing,'恢复默认','Reset defaults');
  spacing.append(spacingTitle,spacingGrid,resetSpacing);

  panel.append(header);
  const spacingBody=document.createElement('div');
  spacingBody.append(spacingGrid,resetSpacing);

  const groupingButton=document.createElement('button');
  groupingButton.type='button';groupingButton.className='image-group-button';
  groupingButton.append(icon('image'));
  const groupingLabel=document.createElement('span');
  labelText(groupingLabel,'组合为子图','Combine as subfigure');
  groupingButton.append(groupingLabel);
  const insertFigure=document.createElement('button');
  insertFigure.type='button';
  insertFigure.className='image-insert-figure';
  insertFigure.append(icon('image'));
  const insertFigureLabel=document.createElement('span');
  labelText(insertFigureLabel,'插入图片','Insert figure');
  insertFigure.append(insertFigureLabel);
  insertFigure.disabled=true;
  insertFigure.addEventListener('click',()=>onInsertFigure?.());
  const groupingBody=document.createElement('div');
  groupingBody.className='image-grouping-body';
  groupingBody.append(groupingButton,insertFigure);
  let groupMode=false;
  let multiCount=0,groupingState='none';
  const ribbonGroups=buildRibbonGroups(panel,[
    {id:'image-transform',zh:'基础变换',en:'Transform',iconName:'image',width:330,body:basicRows},
    {id:'image-layout',zh:'布局与题注',en:'Layout & caption',iconName:'layout',width:614,body:layoutRows},
    {id:'image-appearance',zh:'裁剪与外观',en:'Crop & appearance',iconName:'settings',width:300,body:appearanceGrid},
    {id:'image-spacing',zh:'全局图片间距',en:'Global image spacing',iconName:'paragraph',width:220,body:spacingBody},
    {id:'image-grouping',zh:'子图',en:'Subfigure',iconName:'image',width:190,body:groupingBody},
  ],()=>{
    const secondary=['image-spacing','image-appearance'];
    if(groupMode)return [...secondary,'image-transform','image-layout','image-grouping'];
    if(multiCount>0)return [...secondary,'image-layout','image-transform','image-grouping'];
    return [...secondary,'image-grouping','image-layout','image-transform'];
  });
  const groupingGroups=ribbonGroups.filter(state=>state.id!=='image-grouping');
  const perImageGroups=ribbonGroups.filter(state=>state.id==='image-transform'||state.id==='image-appearance');
  const wrapWidthControls=[wrapWidth.number,wrapWidth.unit];
  const wrapControls=[wrapEnabled,wrapCentering,wrapSide,...wrapWidthControls,wrapOverhang,wrapLines];
  const wrapDetails=[wrapCentering,wrapSide,...wrapWidthControls,wrapOverhang,wrapLines];
  function setGroupMode(enabled){
    const changed=groupMode!==Boolean(enabled);
    groupMode=Boolean(enabled);
    panel.dataset.groupMode=String(groupMode);
    for(const state of perImageGroups){
      state.section.classList.toggle('is-disabled',groupMode);
      state.body.inert=groupMode||state.section.classList.contains('is-collapsed');
    }
    for(const control of [figure,align,captionPosition,...wrapControls])control.disabled=groupMode;
    if(groupMode)replace.disabled=true;
    insertFigure.disabled=!groupMode;
    if(changed)panel.refreshLayout();
  }
  function setMultiSelection(count){
    const wasActive=multiCount>0;
    multiCount=Number(count)||0;
    const active=multiCount>0;
    panel.dataset.multiSelection=String(multiCount);
    for(const state of groupingGroups){
      state.section.classList.toggle('is-disabled',active);
      state.body.inert=active||state.section.classList.contains('is-collapsed');
    }
    replace.disabled=active;
    if(active)path.textContent=t(multiCount+' 张图片',multiCount+' images');
    if(wasActive!==active)panel.refreshLayout();
  }
  function setGroupState(mode){
    groupingState=mode==='ungroup'?'ungroup':mode==='group'?'group':'none';
    const ungroup=groupingState==='ungroup';
    const zh=ungroup?'解除组合':'组合为子图',en=ungroup?'Ungroup':'Combine as subfigure';
    labelText(groupingLabel,zh,en);
    groupingButton.dataset.mode=groupingState;
    groupingButton.dataset.zhTitle=zh;groupingButton.dataset.enTitle=en;
    groupingButton.title=t(zh,en);groupingButton.setAttribute('aria-label',t(zh,en));
    groupingButton.disabled=groupingState==='none';
  }
  groupingButton.addEventListener('click',()=>{
    if(beta)return beta.imageCount>1&&dispatch('imageGroup');
    if(groupingState==='ungroup')onUngroup?.();
    else if(groupingState==='group')onGroup?.();
  });
  setGroupState('none');

  function setPath(value){path.textContent=value||'';}
  function assignDimension(control,value,editing=document.activeElement){
    const parsed=dimensions(value);
    if(editing!==control.number)control.number.value=parsed.number;
    control.unit.value=parsed.unit;
    syncUnitMax(control);
  }
  function setDimensions(widthValue,wrapValue){
    assignDimension(width,widthValue);
    if(wrapValue!==undefined)assignDimension(wrapWidth,wrapValue);
  }
  let metrics={naturalWidth:0,naturalHeight:0,textWidth:0};
  const cmToPx=37.7952755906;
  const relativeUnits=new Set(['\\textwidth','\\linewidth','\\columnwidth']);
  function syncUnitMax(control){control.number.max=relativeUnits.has(control.unit.value)?'1':'';}
  function pxFromValue(number,unit){
    if(number==='')return null;
    const value=Number(number);
    if(!Number.isFinite(value))return null;
    if(relativeUnits.has(unit))return metrics.textWidth?value*metrics.textWidth:null;
    if(unit==='cm')return value*cmToPx;
    if(unit==='mm')return value*cmToPx/10;
    if(unit==='pt')return value*96/72.27;
    if(unit==='in')return value*96;
    return null;
  }
  function valueFromPx(px,unit){
    if(!(px>0))return '';
    let value;
    if(relativeUnits.has(unit)){
      if(!metrics.textWidth)return '';
      value=px/metrics.textWidth;
    }else if(unit==='cm')value=px/cmToPx;
    else if(unit==='mm')value=px*10/cmToPx;
    else if(unit==='pt')value=px*72.27/96;
    else if(unit==='in')value=px/96;
    else return '';
    return String(Math.round(value*1000)/1000);
  }
  function widthLimit(unit){
    if(relativeUnits.has(unit))return 1;
    if(!(metrics.textWidth>0))return Infinity;
    if(unit==='cm')return metrics.textWidth/cmToPx;
    if(unit==='mm')return metrics.textWidth*10/cmToPx;
    if(unit==='pt')return metrics.textWidth*72.27/96;
    if(unit==='in')return metrics.textWidth/96;
    return Infinity;
  }
  function clampWidthNumber(number,unit){
    const value=Number(number);
    if(!Number.isFinite(value))return number;
    const limit=widthLimit(unit);
    if(value<=limit+1e-9)return number;
    return String(Math.floor(limit*1000)/1000);
  }
  function syncAspect(changed){
    if(!keep.checked)return null;
    const {naturalWidth,naturalHeight}=metrics;
    if(!naturalWidth||!naturalHeight)return null;
    if(changed==='scale'){
      const percent=Number(scale.value);
      if(!(percent>0))return null;
      let widthPx=naturalWidth*percent/100;
      let widthValue=valueFromPx(widthPx,width.unit.value);
      if(widthValue==='')return null;
      const clamped=clampWidthNumber(widthValue,width.unit.value);
      let effectivePercent=percent===100?null:String(percent/100);
      if(clamped!==widthValue){
        widthValue=clamped;
        widthPx=pxFromValue(widthValue,width.unit.value);
        if(!(widthPx>0))return null;
        const percentValue=Math.round(widthPx/naturalWidth*100);
        scale.value=String(percentValue);scaleOutput.textContent=scale.value+'%';
        effectivePercent=percentValue===100?null:String(percentValue/100);
      }
      const heightValue=valueFromPx(widthPx/(naturalWidth/naturalHeight),height.unit.value);
      if(heightValue==='')return null;
      width.number.value=widthValue;height.number.value=heightValue;
      return {width:widthValue+width.unit.value,height:heightValue+height.unit.value,scale:effectivePercent};
    }
    const aspect=naturalWidth/naturalHeight;
    if(changed==='height'){
      const heightPx=pxFromValue(height.number.value,height.unit.value);
      if(!(heightPx>0))return null;
      let widthPx=heightPx*aspect;
      let widthValue=valueFromPx(widthPx,width.unit.value);
      if(widthValue==='')return null;
      const clamped=clampWidthNumber(widthValue,width.unit.value);
      if(clamped!==widthValue){
        widthValue=clamped;
        widthPx=pxFromValue(widthValue,width.unit.value);
        if(!(widthPx>0))return null;
        const heightValue=valueFromPx(widthPx/aspect,height.unit.value);
        if(heightValue==='')return null;
        height.number.value=heightValue;
      }
      const percent=Math.round(widthPx/naturalWidth*100);
      width.number.value=widthValue;
      scale.value=String(percent);scaleOutput.textContent=scale.value+'%';
      return {width:widthValue+width.unit.value,height:height.number.value+height.unit.value,scale:percent===100?null:String(percent/100)};
    }
    const widthPx=pxFromValue(width.number.value,width.unit.value);
    if(!(widthPx>0))return null;
    const heightValue=valueFromPx(widthPx/aspect,height.unit.value);
    if(heightValue==='')return null;
    const percent=Math.round(widthPx/naturalWidth*100);
    height.number.value=heightValue;
    scale.value=String(percent);scaleOutput.textContent=scale.value+'%';
    return {width:width.number.value+width.unit.value,height:heightValue+height.unit.value,scale:percent===100?null:String(percent/100)};
  }
  function setValues(next,nextMetrics,editing){
    if(nextMetrics)metrics={...metrics,...nextMetrics};
    attrs=next;
    if(!next)return;
    setPath(next.path);
    assignDimension(width,next.width,editing);
    assignDimension(height,next.height,editing);
    if(editing!==scale)scale.value=next.scale?String(Math.round(Number(next.scale)*100)):'100';
    scaleOutput.textContent=scale.value+'%';
    if(editing!==angle)angle.value=next.angle??'';
    origin.value=next.origin??'c';
    keep.checked=foreground()?!!next.keepAspect:next.keepAspect!==false;
    flipH.setAttribute('aria-pressed',String(Boolean(next.flipH)));flipV.setAttribute('aria-pressed',String(Boolean(next.flipV)));
    figure.checked=Boolean(next.figure);
    const captionOn=Boolean(next.captionEnabled ?? (next.caption !== null && next.caption !== undefined));
    captionEnabled.checked=captionOn;
    for(const control of [captionNumbered,captionPosition,label])control.disabled=!captionOn;
    captionNumbered.checked=next.captionNumbered !== false;
    const placementValue=next.fixed?'H':(next.placement??'');
    if(placementValue && ![...placement.options].some(option=>option.value===placementValue))placement.append(new Option(placementValue,placementValue));
    placement.value=placementValue;
    align.value=next.align??(beta?'':'center');
    captionPosition.value=next.captionPosition??'below';
    if(editing!==label)label.value=next.label??'';
    wrapEnabled.checked=Boolean(next.wrap);
    wrapCentering.checked=Boolean(next.centered||next.align==='center');
    for(const control of wrapDetails)control.disabled=!next.wrap;
    wrapSide.value=next.wrapSide??'r';
    assignDimension(wrapWidth,next.wrapWidth??'0.4\\textwidth',editing);
    if(editing!==wrapOverhang)wrapOverhang.value=next.wrapOverhang??'';
    if(editing!==wrapLines)wrapLines.value=next.wrapLines??'';
    border.checked=Boolean(next.border);
    borderWidth.value=next.borderWidth??'0.4pt';
    setColorButton(borderColor,next.borderColor??'#000000');
    useBackground.checked=Boolean(next.background);
    setColorButton(background,next.background??'#ffffff');
    const spacingValues=beta?.imageSpacing??getSpacing();
    for(const [name,input] of Object.entries(spacingInputs))if(editing!==input)input.value=spacingNumber(spacingValues[name]);
    const tikzMode=Boolean(next.tikzSource);
    replace.disabled=tikzMode;
    cropButton.disabled=tikzMode;
    panel.dataset.tikz=String(tikzMode);
  }
  function update(patch){
    if(beta){if(beta.imageAttrs&&!beta.composing)dispatch('imageEdit',patch);return;}
    if(attrs){attrs={...attrs,...patch};onUpdate?.(patch);}
  }
  function syncBeta(state,command){
    if(!state&&!beta)return;
    // Keep the live input until change, but refresh all fields when the
    // user switches pictures or history restores another source revision.
    const editing=state?.imageKey!=null&&state.imageKey===beta?.imageKey?document.activeElement:null;
    if(state?.imageAttrs||!state){
      for(const group of [basicRows,layoutRows,appearanceGrid,spacingBody,groupingBody])
        for(const control of group.querySelectorAll('input,select,button')){
          delete control.dataset.sourceUnavailable;
          if(group!==groupingBody)control.disabled=false;
        }
    }
    beta=state;dispatch=command;
    if(!state?.imageAttrs){
      captionField.hidden=true;
      return;
    }
    setGroupMode(false);
    if(state.imageCount>1){
      setMultiSelection(state.imageCount);
      setGroupState('group');
      captionField.hidden=true;
      return;
    }
    setMultiSelection(0);
    setGroupState('none');
    setValues(state.imageAttrs,state.imageMetrics,editing);
    captionField.hidden=!state.imageAttrs.captionEnabled;
    if(editing!==captionText)captionText.value=state.imageCaption??'';
    captionText.disabled=state.imageCaption==null;
    const linked=Boolean(state.imageAttrs.label||state.imageAttrs.captionShort!=null);
    if(linked)captionNumbered.disabled=true;
    if(linked||state.imageAttrs.captionEnabled&&state.imageCaption==null)captionEnabled.disabled=true;
    if(!captionNumbered.checked)label.disabled=true;
    figure.disabled=wrapEnabled.checked||captionEnabled.checked;
    placement.disabled=!figure.checked;
    for(const control of [...Object.values(spacingInputs),resetSpacing])control.disabled=!state.imageSpacing;
    cropButton.disabled=!state.imageCanCrop;
    if(state.imageAttrs.clip){
      for(const control of [angle,origin,flipH,flipV,border,borderWidth,borderColor,useBackground,background,wrapEnabled])
        control.disabled=true;
    }
    if(state.imageInline){
      for(const control of layoutRows.querySelectorAll('input,select'))control.disabled=true;
    }
  }
  captionText.addEventListener('change',()=>update({caption:captionText.value}));
  function exceedsWrapWidth(widthValue,wrapValue){
    const w=dimensions(widthValue), r=dimensions(wrapValue);
    if(w.number===''||r.number==='')return false;
    const widthPx=pxFromValue(w.number,w.unit), wrapPx=pxFromValue(r.number,r.unit);
    if(widthPx!==null&&wrapPx!==null)return widthPx>wrapPx;
    // shortcut: without text width metrics only same-unit values are comparable
    return w.unit===r.unit&&Number(w.number)>Number(r.number);
  }
  function wrapWidthValue(){
    return wrapWidth.number.value===''?'':wrapWidth.number.value+wrapWidth.unit.value;
  }
  function updateDimension(which){
    const control=which==='width'?width:height;
    const number=control.number, unit=control.unit;
    syncUnitMax(control);
    if(number.value===''){update({[which]:null});return;}
    if(which==='width'){
      const clamped=clampWidthNumber(number.value,unit.value);
      if(clamped!==number.value)number.value=clamped;
    }
    // One dimension is sufficient for a proportional graphicx inclusion.
    // A derived height in textwidth can be wrong inside a narrower column.
    const patch=(!foreground()&&syncAspect(which))||{[which]:number.value+unit.value};
    if(foreground()&&keep.checked){
      patch[which==='width'?'height':'width']=null;
      if(beta)patch.scale=null;
    }
    if(which==='width'&&attrs?.wrap&&patch.width&&exceedsWrapWidth(patch.width,wrapWidthValue())){
      patch.wrapWidth=patch.width;
      assignDimension(wrapWidth,patch.width);
    }
    update(patch);
  }
  function updateWrapWidth(){
    syncUnitMax(wrapWidth);
    if(wrapWidth.number.value==='')return;
    const clamped=clampWidthNumber(wrapWidth.number.value,wrapWidth.unit.value);
    if(clamped!==wrapWidth.number.value)wrapWidth.number.value=clamped;
    update({wrapWidth:wrapWidthValue()});
  }
  // The paper engine needs one complete dimension, never a partial
  // numeric prefix (which would move focus back to the paper mid-edit).
  function fieldChange(input,apply){
    input.addEventListener('input',()=>{if(!foreground())apply();});
    input.addEventListener('change',()=>{if(foreground()&&!input.disabled)apply();});
  }
  fieldChange(width.number,()=>updateDimension('width'));width.unit.addEventListener('change',()=>updateDimension('width'));
  fieldChange(height.number,()=>updateDimension('height'));height.unit.addEventListener('change',()=>updateDimension('height'));
  fieldChange(wrapWidth.number,updateWrapWidth);wrapWidth.unit.addEventListener('change',updateWrapWidth);
  fieldChange(scale,()=>{
    scaleOutput.textContent=scale.value+'%';
    if(scale.value===''){update({scale:null});return;}
    const patch=(!foreground()&&syncAspect('scale'))||{scale:scale.value==='100'?null:String(Number(scale.value)/100)};
    if(foreground()&&!beta)patch.width=patch.height=null;
    update(patch);
  });
  fieldChange(angle,()=>update({angle:angle.value===''?null:angle.value}));
  origin.addEventListener('change',()=>update({origin:origin.value}));
  keep.addEventListener('change',()=>update({keepAspect:keep.checked}));
  flipH.addEventListener('click',()=>{const value=!attrs?.flipH;update({flipH:value});flipH.setAttribute('aria-pressed',String(value));});
  flipV.addEventListener('click',()=>{const value=!attrs?.flipV;update({flipV:value});flipV.setAttribute('aria-pressed',String(value));});
  figure.addEventListener('change',()=>{
    if(figure.checked&&!attrs?.align&&attrs?.centered!==true)update({figure:true,centered:true,align:'center'});
    else update({figure:figure.checked});
  });
  captionEnabled.addEventListener('change',()=>{
    const on=captionEnabled.checked;
    for(const control of [captionNumbered,captionPosition,label])control.disabled=!on;
    update({captionEnabled:on,figure:on?true:figure.checked});
  });
  captionNumbered.addEventListener('change',()=>update({captionNumbered:captionNumbered.checked}));
  placement.addEventListener('change',()=>update({placement:placement.value==='H'?null:placement.value||null,fixed:placement.value==='H'}));
  align.addEventListener('change',()=>update({align:align.value||null,centered:align.value==='center'}));
  captionPosition.addEventListener('change',()=>update({captionPosition:captionPosition.value}));
  fieldChange(label,()=>update({label:label.value||null}));
  wrapEnabled.addEventListener('change',()=>{
    for(const control of wrapDetails)control.disabled=!wrapEnabled.checked;
    update({wrap:wrapEnabled.checked,figure:wrapEnabled.checked?false:undefined});
  });
  wrapCentering.addEventListener('change',()=>update({centered:wrapCentering.checked,align:wrapCentering.checked?'center':null}));
  wrapSide.addEventListener('change',()=>update({wrapSide:wrapSide.value}));
  wrapOverhang.addEventListener('change',()=>update({wrapOverhang:wrapOverhang.value.trim()||null}));
  wrapLines.addEventListener('change',()=>update({wrapLines:wrapLines.value||null}));
  border.addEventListener('change',()=>update({border:border.checked}));
  borderWidth.addEventListener('change',()=>update({borderWidth:borderWidth.value}));
  useBackground.addEventListener('change',()=>update({background:useBackground.checked?background.dataset.hex:null}));
  for(const [name,input] of Object.entries(spacingInputs))input.addEventListener('change',()=>{
    const current={...beta?.imageSpacing??getSpacing()};
    current[name]=input.value===''?IMAGE_DEFAULTS[name]:input.value+'pt';
    if(beta)return dispatch('imageSpacing',current);
    onSpacing?.(current);
  });
  resetSpacing.addEventListener('click',()=>beta?dispatch('imageSpacing',{...IMAGE_DEFAULTS}):onSpacing?.({...IMAGE_DEFAULTS}));
  replace.addEventListener('click',()=>beta?dispatch('replace'):onReplace?.());
  window.addEventListener('lineae-image-resize',event=>{
    if(panel.hidden)return;
    setDimensions(event.detail?.width,event.detail?.wrapWidth);
  });
  function enabledForPicture(control,{picture,canCrop}){
    const {attrs,appearance,canFloat,subfigure,group,spacing}=picture;
    if(control===cropButton)return canCrop;
    if(control===groupingButton)return group!=='none';
    if(control===insertFigure)return subfigure;
    if(control===figure)return canFloat||attrs.figure&&picture.canUnwrap;
    if(control===wrapEnabled)return canFloat||attrs.wrap&&picture.canUnwrap;
    if(control===align)return attrs.wrap||attrs.figure;
    if(control===captionEnabled)return !attrs.caption&&!attrs.label&&(canFloat||attrs.wrap||attrs.figure);
    if(control===placement)return attrs.figure&&!subfigure;
    if(control===captionNumbered)return attrs.captionEnabled&&!attrs.label;
    if(control===label)return attrs.captionEnabled&&attrs.captionNumbered!==false;
    if(control===captionPosition)return attrs.captionEnabled;
    if(wrapDetails.includes(control))return attrs.wrap;
    if(control===resetSpacing||Object.values(spacingInputs).includes(control))return !!spacing;
    if(control===borderWidth||control===borderColor)return appearance&&attrs.border;
    if([flipH,flipV,border,background,useBackground].includes(control))return appearance;
    return [replace,keep,width.number,width.unit,height.number,height.unit,scale,angle,origin].includes(control);
  }
  return {panel,syncBeta,enabledForPicture,setValues,setPath,setDimensions,setMultiSelection,setGroupState,setGroupMode,setSpacing(values){for(const [name,input] of Object.entries(spacingInputs))input.value=spacingNumber(values[name]);}};
}

const IMAGE_DEFAULTS = Object.freeze({textfloatsep:'20pt plus 2pt minus 4pt',intextsep:'12pt plus 2pt minus 2pt',floatsep:'12pt plus 2pt minus 2pt'});
