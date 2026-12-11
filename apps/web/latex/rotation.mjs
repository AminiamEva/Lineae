import {packageConfiguration} from './packages.mjs';
import {rotateGeometry} from './images.mjs';

function withoutComments(source) {
  return String(source ?? '').replace(/\\[\\%]|%[^\r\n]*/g, match => match.startsWith('%') ? '' : match);
}

function classDeclaration(preamble) {
  const match = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/.exec(withoutComments(preamble));
  if (!match) return {name: null, options: []};
  return {
    name: match[2].trim().toLowerCase(),
    options: String(match[1] ?? '').split(',').map(option => option.trim().toLowerCase()).filter(Boolean),
  };
}

// book/report-like classes default to twoside; an explicit one/twoside option
// wins. ctex and ext* classes share the kernel defaults of their base class.
function twosideDefault(preamble) {
  const {name, options} = classDeclaration(preamble);
  if (options.includes('twoside')) return true;
  if (options.includes('oneside')) return false;
  return /^(?:book|extbook|ctexbook|report|extreport|ctexrep|memoir|scrbook|scrreprt)$/.test(name ?? '');
}

const LANDSCAPE_PACKAGES = ['lscape', 'pdflscape'];

// Package-level rotation state. `rotating` supplies the box/floats, lscape is
// the content-rotation environment and pdflscape adds the PDF page attribute.
// A provider is only present when the document actually loads it.
export function rotationConfiguration(preamble = '') {
  const configuration = packageConfiguration(preamble, {engine: 'xelatex'});
  const packages = new Map(configuration.packages.map(entry => [entry.name, entry]));
  const rotating = packages.get('rotating') ?? null;
  const ordered = rotating ? rotating.loads.flatMap(load => load.semanticOptions ?? [])
    .map(option => String(option).trim().toLowerCase()) : [];
  const pdflscape = packages.has('pdflscape');
  const lscape = packages.has('lscape') || pdflscape;
  // rotating processes options in source order; the last orientation/message
  // switch in a load wins, matching \DeclareOption.
  let figuresRight = false, figuresLeft = false;
  let chatter = false, log = false, quiet = false;
  for (const option of ordered) {
    if (option === 'figuresright') { figuresRight = true; figuresLeft = false; }
    else if (option === 'figuresleft') { figuresLeft = true; figuresRight = false; }
    else if (option === 'chatter') { chatter = true; log = false; quiet = false; }
    else if (option === 'log') { log = true; chatter = false; quiet = false; }
    else if (option === 'quiet') { quiet = true; chatter = false; log = false; }
  }
  if (!chatter && !log) quiet = true;
  return {
    rotating: Boolean(rotating),
    rotatingOptions: ordered,
    figuresRight,
    figuresLeft,
    chatter,
    log,
    quiet: Boolean(rotating) && quiet,
    diagnostic: chatter ? 'warning' : log ? 'info' : null,
    twoside: twosideDefault(preamble),
    lscape: Boolean(lscape),
    pdflscape: Boolean(pdflscape),
    landscapeProvider: pdflscape ? 'pdflscape' : lscape ? 'lscape' : null,
    landscapePageRotate: pdflscape ? 90 : null,
  };
}

// rotating.sty: figuresleft/figuresright pin the direction; otherwise a
// twoside document follows the physical page parity. In oneside mode the
// package default (clockwise, +90) is used.
export function sidewaysFloatDirection({twoside = false, oddPage = true, figuresRight = false, figuresLeft = false} = {}) {
  let angle;
  if (figuresRight) angle = 90;
  else if (figuresLeft) angle = -90;
  else if (twoside) angle = oddPage ? 90 : -90;
  else angle = 90;
  return {angle, origin: null, direction: angle > 0 ? 'right' : 'left'};
}

function finite(value) {
  return Number.isFinite(value) ? value : null;
}

// lscape's \landscape swaps \textwidth and \textheight for the page range and
// rotates the shipped box +90. pdflscape adds the same content rotation plus
// the PDF /Rotate page attribute. The page box itself stays unchanged.
export function landscapePageProperties(layout, provider) {
  if (provider !== 'lscape' && provider !== 'pdflscape') return null;
  const paperWidth = finite(layout?.paperWidth);
  const paperHeight = finite(layout?.paperHeight);
  const textWidth = finite(layout?.textWidth);
  const textHeight = finite(layout?.textHeight);
  return {
    orientation: 'landscape',
    provider,
    contentAngle: 90,
    origin: null,
    pageRotate: provider === 'pdflscape' ? 90 : null,
    // lscape swaps the live text dimensions; the physical media box is
    // unchanged (pdflscape expresses the turn with /Rotate instead).
    paperWidth,
    paperHeight,
    textWidth: textWidth === null || textHeight === null ? null : textHeight,
    textHeight: textWidth === null || textHeight === null ? null : textWidth,
  };
}

// rotating's \sideways/\turn/\rotate environments leave the box reference
// point at the lower-left and never change the page, float counter or paper.
// \rotate additionally zeroes the shipped box dimensions.
export function rotationBoxGeometry(width, height, depth, angle, origin, {noSpace = false} = {}) {
  const numeric = [width, height, depth, angle].every(Number.isFinite);
  const rotated = numeric ? rotateGeometry(width, height, depth, angle, origin)
    : {width: 0, height: 0, depth: 0, rotatedBounds: {left: 0, top: 0, width: 0, height: 0}};
  if (noSpace) {
    return {width: 0, height: 0, depth: 0, angle: Number.isFinite(angle) ? angle : 0,
      origin: origin ?? null, noSpace: true, rotatedBounds: rotated.rotatedBounds};
  }
  return {...rotated, angle: Number.isFinite(angle) ? angle : 0,
    origin: origin ?? null, noSpace: false};
}
