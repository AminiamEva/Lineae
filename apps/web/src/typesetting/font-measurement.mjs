import {groupEnd, sourceStructure} from '../../latex/source-structure.mjs';

const declarations = new Set(['setmainfont','setsansfont','setmonofont','setCJKmainfont','setmainjfont','defaultfontfeatures']);
const engines = new Map([['\\ifXeTeX','xelatex'],['\\ifLuaTeX','lualatex'],['\\ifxetex','xelatex'],['\\ifluatex','lualatex']]);

// Only literal, top-level declarations in an active engine branch. Keep the
// original fontspec name (including its file extension) and balanced options.
export function fontspecDeclarations(source, engine) {
  const result = [], branches = [];
  for (const {kind, topLevel, value, end} of sourceStructure(source)) {
    if (kind === 'begin' && value === '\\begin{document}') break;
    if (kind !== 'command' || !topLevel) continue;
    if (/^\\if/.test(value) && value !== '\\ifthenelse') {
      branches.push(engines.has(value) ? engines.get(value) === engine : null);
      continue;
    }
    if (value === '\\else' && branches.length) {
      if (branches.at(-1) !== null) branches[branches.length-1] = !branches.at(-1);
      continue;
    }
    if (value === '\\fi') { branches.pop(); continue; }
    const command = value.slice(1);
    if (!declarations.has(command) || branches.some(active => !active)) continue;
    let pos = end;
    function argument(open) {
      while (/\s/.test(source[pos] ?? 'x')) pos++;
      if (source[pos] !== open) return null;
      const next = groupEnd(source,pos);
      if (next < 0) return null;
      const text = source.slice(pos+1,next-1).trim();
      pos = next;
      return text;
    }
    const before = argument('['), name = argument('{');
    if (name !== null) result.push({command,name,options:[before,argument('[')].filter(Boolean).join(',')});
  }
  return result;
}

// Computed styles are live. Reading their font shorthand on every word can
// force thousands of synchronous style resolutions while opening a paper.
export function fontMeasurementStyle(computed) {
  const {font, fontStyle, fontWeight, fontSize, fontFamily, letterSpacing,
    fontFeatureSettings, fontKerning, fontVariantLigatures, fontVariationSettings,
    textRendering, lineHeight} = computed;
  return {font, fontStyle, fontWeight, fontSize, fontFamily, letterSpacing,
    fontFeatureSettings, fontKerning, fontVariantLigatures, fontVariationSettings,
    textRendering, lineHeight};
}

export function createFontMeasurement(context, fontFaces = [], document = null) {
  const widths = new Map(), canvasFonts = new Map(), faceIds = new WeakMap();
  let sequence = 0, namespace, lastPreamble, lastEngine, declared, fixedLatinFace, probeHost;
  function clear() {
    widths.clear();
    canvasFonts.clear();
  }
  function select(profile, preamble) {
    if (preamble !== lastPreamble || profile.engine !== lastEngine) {
      declared = fontspecDeclarations(preamble,profile.engine);
      const face = declared.filter(d=>d.command === 'setmainfont').at(-1)?.name;
      fixedLatinFace = /^(?:lmroman\d+-regular\.otf|Latin Modern Roman)$/i.test(face ?? '');
      lastPreamble = preamble;
      lastEngine = profile.engine;
    }
    // A FontFace can be replaced by another file with identical CSS descriptors.
    const faces = Array.from(fontFaces, face => {
      if (!faceIds.has(face)) faceIds.set(face,++sequence);
      return [faceIds.get(face),face.status,face.family,face.style,face.weight,face.stretch,
        face.unicodeRange,face.featureSettings,face.variationSettings];
    });
    const next = JSON.stringify([profile.engine,profile.version,declared,faces]);
    if (namespace !== next) {clear(); namespace = next;}
  }
  function canvasWidth(text,font) {
    let measurement = canvasFonts.get(font);
    if (!measurement) {
      context.font=font;
      const native=context.font;
      // Preserve subpixel advances on rasterizers that round at body sizes.
      const rounded=['i','W',' '].every(probe=>Number.isInteger(context.measureText(probe).width));
      const enlarged=rounded?native.replace(/([\d.]+)px/,(_,size)=>Number(size)*64+'px'):native;
      measurement={font:enlarged,scale:enlarged===native?1:64};
      canvasFonts.set(font,measurement);
    }
    context.font=measurement.font;
    return context.measureText(text).width/measurement.scale;
  }
  function host() {
    if (!probeHost) {
      probeHost=document.createElement('div');
      probeHost.setAttribute('aria-hidden','true');
      probeHost.style.cssText='position:fixed;top:0;left:0;contain:strict;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;';
      document.body.append(probeHost);
    }
    return probeHost;
  }
  function collectWidths(pending) {
    const fragment=document.createDocumentFragment();
    for (const entry of pending.values()) fragment.append(entry.probe);
    const parent=host();
    parent.append(fragment);
    try {
      for (const [id,{probe,divisor,tracking}] of pending) {
        widths.set(id,probe.getBoundingClientRect().width/divisor+tracking);
      }
    } finally { parent.replaceChildren(); }
  }
  function trim() {
    const entries=widths.keys();
    while (widths.size>10000) widths.delete(entries.next().value);
  }
  function widthOf(pending,text,style,font = style.font || [style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ')) {
    const {letterSpacing, fontFeatureSettings, fontKerning, fontVariantLigatures, fontVariationSettings} = style;
    const textRendering=lastEngine==='lualatex'?style.textRendering:'auto';
    const id = JSON.stringify([font,letterSpacing,fontFeatureSettings,fontKerning,fontVariantLigatures,fontVariationSettings,textRendering,text]);
    if (widths.has(id)) return widths.get(id);
    if (pending?.has(id)) return 0;
    const tracking=Math.max(0,text.length-1)*(parseFloat(letterSpacing)||0);
    // Xe keeps its calibrated Canvas path. Canvas has no general OpenType feature-settings API. Let the same browser
    // shaper measure an unwrapped inline for styles with explicit overrides.
    if (lastEngine === 'lualatex' && document && (fontKerning === 'none' ||
        [fontFeatureSettings,fontVariantLigatures,fontVariationSettings].some(value => value && value !== 'normal'))) {
      const probe=document.createElement('span');
      probe.style.cssText='display:inline-block;white-space:pre;width:max-content;padding:0;border:0;letter-spacing:0;word-spacing:0;';
      Object.assign(probe.style,{font,fontFeatureSettings,fontKerning,fontVariantLigatures,fontVariationSettings,textRendering:textRendering||'auto'});
      // LayoutUnit rounds to 1/64 CSS px. Retain subpixel OpenType advances
      // before summing many shaped fragments at the target optical size.
      const scale = lastEngine === 'lualatex' && fontVariationSettings === 'normal' && fixedLatinFace ? 64 : 1;
      if (scale !== 1) probe.style.fontSize = (parseFloat(style.fontSize)*scale) + 'px';
      // The explicit breakable-word wrapper has no inter-grapheme shaping.
      // Measure a run at the same optical size so quantizing one DOM box
      // does not accumulate a whole character over hundreds of letters.
      const copies=fontKerning==='none' && fontVariantLigatures==='none' &&
        /^[\p{Script=Latin}\p{Nd}]\p{M}*$/u.test(text)?64:1;
      probe.textContent=copies===1?text:text.repeat(copies);
      const entry={probe,divisor:scale*copies,tracking};
      if (pending) {pending.set(id,entry);return 0;}
      collectWidths(new Map([[id,entry]]));
      return widths.get(id);
    }
    if (lastEngine === 'lualatex') context.fontKerning = fontKerning || 'auto';
    else if (context.fontKerning !== 'auto') context.fontKerning = 'auto';
    context.textRendering=textRendering||'auto';
    const width=canvasWidth(text,font)+tracking;
    widths.set(id,width);
    return width;
  }
  function measure(text,style,font) {
    const width=widthOf(null,text,style,font);
    trim();
    return width;
  }
  // Tokenization asks for the same fragments regardless of their widths.
  // Lay out all cache misses together before using their exact advances.
  function batch(shape) {
    const pending=new Map();
    const initial=shape((text,style,font)=>widthOf(pending,text,style,font));
    if(!pending.size){trim();return initial;}
    collectWidths(pending);
    const result=shape((text,style,font)=>widthOf(null,text,style,font));
    trim();
    return result;
  }
  return {select,clear,measure,batch,dispose(){clear();probeHost?.remove();}};
}
