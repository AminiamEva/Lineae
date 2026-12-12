import {packageConfiguration} from './packages.mjs';

// sidecap.sty positions the float body and caption as two minipages in one
// float box. The package options are processed in source order; `margincaption`
// expands to outercaption+outerbody+wide, and later options may override the
// fields it sets. This model keeps that order instead of collapsing the options
// into CSS margins.
const EMPTY = Object.freeze({
  loaded: false, options: [], captionPlacement: 'outer', captionJustify: 'outer',
  bodyJustify: null, wide: false, margin: false, origRagged: false,
  ragged2e: null, diagnostics: [],
});

function semanticOptions(packages) {
  if (!Array.isArray(packages)) return [];
  return packages
    .filter(entry => entry?.name === 'sidecap')
    .flatMap(entry => Array.isArray(entry.options) ? entry.options : []);
}

function appendOption(config, raw) {
  const name = String(raw ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!name) return;
  config.options.push(name);
  if (name === 'innercaption') {
    config.captionPlacement = 'inner'; config.captionJustify = 'inner';
  } else if (name === 'outercaption') {
    config.captionPlacement = 'outer'; config.captionJustify = 'outer';
  } else if (name === 'leftcaption') {
    config.captionPlacement = 'left'; config.captionJustify = 'left';
  } else if (name === 'rightcaption') {
    config.captionPlacement = 'right'; config.captionJustify = 'right';
  } else if (name === 'wide') {
    config.wide = true;
  } else if (name === 'raggedright') {
    config.captionJustify = 'raggedright';
  } else if (name === 'raggedleft') {
    config.captionJustify = 'raggedleft';
  } else if (name === 'ragged') {
    config.captionJustify = 'side';
  } else if (name === 'origragged') {
    config.origRagged = true;
  } else if (name === 'margincaption') {
    // \DeclareOption{margincaption}{\ds@outercaption\ds@outerbody\ds@wide ...}
    config.captionPlacement = 'outer'; config.captionJustify = 'outer';
    config.bodyJustify = 'outer'; config.wide = true; config.margin = true;
  } else if (name === 'innerbody') {
    config.bodyJustify = 'inner';
  } else if (name === 'outerbody') {
    config.bodyJustify = 'outer';
  } else if (name === 'centerbody') {
    config.bodyJustify = 'center';
  } else if (name === 'rightbody') {
    config.bodyJustify = 'right';
  } else if (name === 'leftbody') {
    config.bodyJustify = 'left';
  } else {
    config.diagnostics.push('unknown-sidecap-option:' + name);
  }
}

// `packages` is the environment-definition package list (name/options). A
// preamble string is accepted as well so the model can be read independently
// of the import pipeline.
export function sidecapConfiguration(preamble = '', {engine = 'xelatex', packages = null} = {}) {
  const config = {loaded: false, options: [], captionPlacement: 'outer',
    captionJustify: 'outer', bodyJustify: null, wide: false, margin: false,
    origRagged: false, ragged2e: null, diagnostics: []};
  let entries;
  if (Array.isArray(packages)) {
    const sidecapPackages = packages.filter(entry => entry?.name === 'sidecap');
    entries = semanticOptions(sidecapPackages);
    config.loaded = sidecapPackages.length > 0;
    config.ragged2e = sidecapPackages.some(entry =>
      Array.isArray(entry.options) && entry.options.includes('NewParameters')) ? true : null;
  } else {
    const configuration = packageConfiguration(preamble, {engine});
    const sidecapPackages = configuration.packages.filter(entry => entry.name === 'sidecap');
    config.loaded = sidecapPackages.length > 0;
    entries = sidecapPackages
      .flatMap(entry => entry.loads ?? [])
      .flatMap(load => load.semanticOptions ?? []);
    config.ragged2e = configuration.packages.some(entry =>
      entry.name === 'ragged2e') ? true : null;
  }
  for (const option of entries) appendOption(config, option);
  return config;
}

// sidecaptionrelwidth defaults to 1.0. The optional first environment argument
// may be empty; a large value is clamped later by the remaining text width.
export function sidecapFraction(value) {
  if (value === null || value === undefined) return 1;
  const text = String(value).trim();
  if (!text) return 1;
  const number = Number(text);
  return Number.isFinite(number) && number >= 0 ? number : 1;
}

export function sidecapCaptionSide(config, {twoside = false, oddPage = true} = {}) {
  const placement = config?.captionPlacement ?? 'outer';
  if (placement === 'left') return 'left';
  if (placement === 'right') return 'right';
  // \isSC@ODD is defined as #1 in oneside mode; twoside follows \pageref.
  const odd = twoside ? Boolean(oddPage) : true;
  if (placement === 'inner') return odd ? 'left' : 'right';
  return odd ? 'right' : 'left';
}

export function sidecapCaptionJustification(config, side) {
  const justify = config?.captionJustify ?? 'outer';
  if (justify === 'raggedright') return 'raggedright';
  if (justify === 'raggedleft') return 'raggedleft';
  if (justify === 'side') return side === 'right' ? 'raggedright' : 'raggedleft';
  // The default `\SC@justify` is empty; the caption package owns the paragraph.
  return null;
}

export function sidecapBodyJustification(config, {oddPage = true, twoside = false} = {}) {
  const justify = config?.bodyJustify ?? null;
  const odd = twoside ? Boolean(oddPage) : true;
  if (justify === 'center') return 'centering';
  if (justify === 'right') return 'raggedleft';
  if (justify === 'left') return 'raggedright';
  if (justify === 'inner') return odd ? 'raggedright' : 'raggedleft';
  if (justify === 'outer') return odd ? 'raggedleft' : 'raggedright';
  return null;
}

// Reproduce \SC@calcwidths and \endSC@FLOAT in CSS pixels. `objectWidth` is the
// body minipage's natural width; the caption width is the requested fraction of
// it and is reduced until body+caption+separation fits the available float
// width. margincaption instead reserves \marginparwidth for the caption and
// shrinks the body, so the caption can never cover the text block.
export function sidecapLayout(config, {
  twoside = false, oddPage = true, starred = false, twocolumn = false,
  textWidth = 0, columnWidth = 0, marginparWidth = 0, marginparSep = 0,
  objectWidth = 0, relWidth = 1,
} = {}) {
  const totalText = Number(textWidth) || 0;
  const column = Number(columnWidth) || totalText;
  const margin = Number(marginparWidth) || 0;
  const separation = Number(marginparSep) || 0;
  const wide = Boolean(config?.wide);
  const marginCaption = Boolean(config?.margin);
  // \isSC@WIDEi (non-star) is true only in one-column documents; \isSC@WIDEii
  // (star) is always true once the wide option is set.
  const usesMargin = wide && (starred || !twocolumn);
  const totalWidth = usesMargin ? totalText + margin + separation
    : starred ? totalText : column;
  const naturalBody = Number(objectWidth) > 0 ? Number(objectWidth) : totalWidth;
  const fraction = sidecapFraction(relWidth);
  let bodyWidth, captionWidth;
  if (marginCaption) {
    // \SC@calcwidths under margincaption.
    bodyWidth = Math.max(0, totalWidth - margin - separation);
    captionWidth = margin;
  } else {
    bodyWidth = naturalBody;
    captionWidth = fraction * bodyWidth;
    if (bodyWidth + captionWidth + separation > totalWidth)
      captionWidth = Math.max(0, totalWidth - bodyWidth - separation);
  }
  const captionSide = sidecapCaptionSide(config, {twoside, oddPage});
  // \isSC@WIDE chooses l/r only when the combined box is wider than \textwidth;
  // otherwise the whole box is centred. In oneside mode \isSC@ODD always takes
  // the odd branch, so the outer edge stays left.
  const effectiveOdd = twoside ? Boolean(oddPage) : true;
  const overflow = totalWidth > totalText + 1e-6;
  const outerAlign = usesMargin && overflow ? (effectiveOdd ? 'left' : 'right') : 'center';
  const bodyJustification = sidecapBodyJustification(config, {oddPage, twoside});
  return {
    captionSide,
    captionOrder: captionSide === 'left' ? 0 : 1,
    bodyWidth,
    captionWidth,
    totalWidth,
    separation,
    wide,
    margin: marginCaption,
    usesMargin,
    outerAlign,
    captionJustification: sidecapCaptionJustification(config, captionSide),
    bodyJustification,
    marginAvailable: Math.max(0, margin - captionWidth),
    fraction,
  };
}
