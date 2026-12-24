import {maskOpaqueSource,staticCommands} from './source-structure.mjs';
import {group,trivia} from './tblr.mjs';
import {loadEnvironmentDefinitions} from './environment-definitions.mjs';
import {isUnicodeLatex} from './packages.mjs';
import {xeLengthSp} from './geometry.mjs';
import {colorContext,texColor,colorHex} from './colors.mjs';

// Page-level drawing state for step 11: textpos absolute/overlay text blocks,
// the background package's pages=some markers and the pagecolor state. All
// three are read from the real package sources in TeX Live 2025:
//   textpos.sty   \TPGrid, \textblockorigin, \begin{textblock}{...}[...](...)
//   background.sty pages=all|some, \BgThispage/\NoBgThispage,
//                 \backgroundsetup and \SetBg...
//   pagecolor.sty  wraps the kernel \pagecolor/\nopagecolor
// Nothing here guesses TeX expansion: a value that is not a literal length,
// module count or colour is reported and the caller keeps the construct Raw.

function splitTopLevel(value, delimiter = ',') {
  const parts = [];
  let depth = 0, start = 0;
  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if (char === '\\') { index++; continue; }
    if (char === '{' || char === '[') depth++;
    else if (char === '}' || char === ']') depth = Math.max(0, depth - 1);
    else if (char === delimiter && !depth) { parts.push(value.slice(start, index)); start = index + 1; }
  }
  parts.push(value.slice(start));
  return parts;
}

function packageOptions(source, name) {
  const loaded = loadEnvironmentDefinitions(source).packages.find(pkg => pkg.name === name);
  if (!loaded) return null;
  return loaded.options.flatMap(value => splitTopLevel(value)).map(value => value.trim()).filter(Boolean);
}

function unwrapBraces(value) {
  const text = String(value ?? '').trim();
  if (text.startsWith('{') && text.endsWith('}')) {
    const group = group(text, 0);
    if (group?.end === text.length) return group.value;
  }
  return text;
}

// textpos module and origin registers. Defaults come straight from textpos.sty:
// \TPGrid{16}{16} with \textblockorigin{0pt}{0pt}.
function readTextpos(source) {
  const options = packageOptions(source, 'textpos');
  if (options === null) return {loaded:false, absolute:false, overlay:false, grid:null, origin:null};
  let absolute = false, overlay = false;
  for (const option of options) {
    const key = option.split('=')[0].trim().toLowerCase();
    if (key === 'absolute') absolute = true;
    else if (key === 'relative') absolute = false;
    else if (key === 'overlay') overlay = true;
  }
  let grid = {offsetX:0, offsetY:0, columns:16, rows:16};
  let origin = {x:0, y:0};
  for (const token of staticCommands(source)) {
    if (token.value === '\\TPGrid') {
      let cursor = trivia(source, token.index + token.value.length);
      if (source[cursor] === '[') {
        const optional = group(source, cursor, '[', ']');
        if (!optional) continue;
        const values = splitTopLevel(optional.value);
        const x = (xeLengthSp(values[0]) ?? 0) / 65536;
        const y = (xeLengthSp(values[1]) ?? 0) / 65536;
        grid = {...grid, offsetX:x, offsetY:y};
        origin = {x, y};
        cursor = trivia(source, optional.end);
      }
      const columns = group(source, cursor);
      const rows = columns && group(source, trivia(source, columns.end));
      if (!columns || !rows) continue;
      const nx = Number(columns.value.trim()), ny = Number(rows.value.trim());
      if (Number.isFinite(nx) && nx > 0 && Number.isFinite(ny) && ny > 0) grid = {...grid, columns:nx, rows:ny};
    } else if (token.value === '\\textblockorigin') {
      const x = group(source, trivia(source, token.index + token.value.length));
      const y = x && group(source, trivia(source, x.end));
      if (!x || !y) continue;
      const dx = xeLengthSp(x.value), dy = xeLengthSp(y.value);
      if (dx === null || dy === null) continue;
      origin = {x:dx / 65536, y:dy / 65536};
    }
  }
  return {loaded:true, absolute, overlay, grid, origin};
}

// background.sty defaults after \ExecuteOptions{all,center} and
// \ExecuteOptionsX[BG]<background>{...}. Values stay as authored; the
// renderer only interprets the simple, documented surfaces.
const BACKGROUND_DEFAULTS = Object.freeze({
  contents:'Draft', color:'red!45', angle:'60', opacity:'0.5', scale:'10',
  position:'current page.center', anchor:'', nodeanchor:'center',
  hshift:'0pt', vshift:'0pt',
});

function applyBackgroundKey(state, rawKey, rawValue) {
  const key = rawKey.trim().toLowerCase();
  const value = rawValue === undefined ? 'true' : unwrapBraces(rawValue);
  if (key === 'pages') {
    const mode = value.trim().toLowerCase();
    if (mode === 'all' || mode === 'some') state.pages = mode;
    return;
  }
  if (key === 'firstpage') { state.firstpage = value.trim().toLowerCase() !== 'false'; return; }
  if (key === 'all') { state.pages = 'all'; return; }
  if (key === 'some') { state.pages = 'some'; return; }
  if (key === 'center' || key === 'bottom' || key === 'top') {
    state.setup = {...state.setup, placement:key};
    if (key === 'center') Object.assign(state.setup, {position:'current page.center', anchor:'', angle:'60'});
    else if (key === 'bottom') Object.assign(state.setup, {position:'current page.south', anchor:'above', angle:'0', scale:'8'});
    else Object.assign(state.setup, {position:'current page.north', anchor:'below', angle:'0', scale:'8'});
    return;
  }
  if (key === 'placement') {
    const placement = value.trim().toLowerCase();
    if (placement === 'center') Object.assign(state.setup, {position:'current page.center', anchor:'', angle:'60'});
    else if (placement === 'bottom') Object.assign(state.setup, {position:'current page.south', anchor:'above', angle:'0'});
    else if (placement === 'top') Object.assign(state.setup, {position:'current page.north', anchor:'below', angle:'0'});
    return;
  }
  if (Object.hasOwn(BACKGROUND_DEFAULTS, key)) state.setup = {...state.setup, [key]:value};
}

function applyBackgroundOptions(state, options) {
  for (const option of options ?? []) {
    const equal = option.indexOf('=');
    if (equal < 0) applyBackgroundKey(state, option, undefined);
    else applyBackgroundKey(state, option.slice(0, equal), option.slice(equal + 1));
  }
}

const SETBG_KEYS = new Map([
  ['\\SetBgContents','contents'], ['\\SetBgColor','color'], ['\\SetBgAngle','angle'],
  ['\\SetBgScale','scale'], ['\\SetBgVshift','vshift'], ['\\SetBgHshift','hshift'],
  ['\\SetBgPosition','position'], ['\\SetBgAnchor','anchor'], ['\\SetBgOpacity','opacity'],
]);

function parseBackground(source) {
  const options = packageOptions(source, 'background');
  if (options === null) return {loaded:false, pages:'all', firstpage:false, setup:{...BACKGROUND_DEFAULTS}};
  const state = {loaded:true, pages:'all', firstpage:false, setup:{...BACKGROUND_DEFAULTS}};
  applyBackgroundOptions(state, options);
  for (const token of staticCommands(source)) {
    if (token.value === '\\backgroundsetup') {
      const argument = group(source, trivia(source, token.index + token.value.length));
      if (!argument) continue;
      for (const part of splitTopLevel(argument.value)) {
        const equal = part.indexOf('=');
        if (equal < 0) applyBackgroundKey(state, part, undefined);
        else applyBackgroundKey(state, part.slice(0, equal), part.slice(equal + 1));
      }
    } else if (SETBG_KEYS.has(token.value)) {
      const argument = group(source, trivia(source, token.index + token.value.length));
      if (argument) applyBackgroundKey(state, SETBG_KEYS.get(token.value), argument.value);
    }
  }
  return state;
}

function lastPageColor(source, context) {
  if (!context) return null;
  let color = null;
  for (const token of staticCommands(source)) {
    if (token.value === '\\nopagecolor') { color = null; continue; }
    if (token.value !== '\\pagecolor') continue;
    const argument = group(source, trivia(source, token.index + token.value.length));
    if (!argument) continue;
    color = colorHex(texColor(argument.value, context));
  }
  return color;
}

function readDraftWatermark(source, engine, body) {
  if (!source.includes('draftwatermark')) return null;
  const packages = loadEnvironmentDefinitions(source, {engine}).packages;
  const provider = packages.find(pkg => pkg.name === 'draftwatermark');
  if (!provider || /\\(?:SetWatermark[A-Za-z]+|DraftwatermarkOptions)\b/.test(maskOpaqueSource(body))) return null;

  const state = {text:'DRAFT', scale:1, angle:45, color:'0.8', colorModel:'gray', fontSize:null, firstPage:false};
  for (const option of provider.options.flatMap(value => splitTopLevel(value))) {
    const [key, value = 'true'] = option.split('=').map(part => part.trim());
    if (key === 'firstpage' && /^(?:true|false)$/.test(value)) state.firstPage = value === 'true';
    else if (key) return null;
  }
  for (const token of staticCommands(source)) {
    const command = token.value;
    if (command === '\\DraftwatermarkOptions') return null;
    if (!command.startsWith('\\SetWatermark')) continue;
    let at = trivia(source, token.end);
    if (command === '\\SetWatermarkColor') {
      const model = group(source, at, '[', ']');
      state.colorModel = model ? model.value.trim() : null;
      if (model) at = trivia(source, model.end);
    }
    const argument = group(source, at);
    if (!argument) return null;
    const value = argument.value.trim();
    if (command === '\\SetWatermarkText') state.text = value;
    else if (command === '\\SetWatermarkScale') state.scale = literalNumber(value);
    else if (command === '\\SetWatermarkAngle') state.angle = literalNumber(value);
    else if (command === '\\SetWatermarkColor') state.color = value;
    else if (command === '\\SetWatermarkFontSize') {
      state.fontSize = xeLengthSp(value);
      if (!(state.fontSize > 0)) return null;
    } else return null;
  }
  if (!(Number.isFinite(state.scale) && state.scale > 0 && Number.isFinite(state.angle))) return null;

  const caps = /^\\textsc\s*(?=\{)/.exec(state.text);
  const styled = caps && group(state.text, caps[0].length);
  if (caps && styled?.end !== state.text.length) return null;
  const text = (styled ? styled.value : state.text).trim().replace(/\s+/g, ' ');
  if (!text || /[\\{}%$#_^&]/.test(text)) return null;
  const context = colorContext(source, [...packages, {name:'color', options:[]}]);
  const color = colorHex(texColor(state.color, context, state.colorModel));
  if (!color) return null;
  return {text, smallCaps:Boolean(caps), color, angle:state.angle, scale:state.scale,
    fontSize:state.fontSize, firstPage:state.firstPage};
}

export function readOverlayProfile(preamble,{engine='xelatex',body=''}={}) {
  const source = String(preamble ?? '');
  const draftWatermark = readDraftWatermark(source, engine, body);
  if (!isUnicodeLatex(engine)) return {textpos:{loaded:false,absolute:false,overlay:false,grid:null,origin:null},
    background:{loaded:false,pages:'all',firstpage:false,setup:null},colorContext:null,pageColor:null,draftWatermark};
  const textpos = readTextpos(source);
  const background = parseBackground(source);
  const packages = [...loadEnvironmentDefinitions(source).packages];
  // background.sty loads tikz (and thus xcolor); pagecolor.sty loads xcolor or
  // color. The project files are not read here, so carry that transitive
  // colour provider explicitly instead of pretending the names are undefined.
  if (!packages.some(pkg => ['xcolor','color','tikz','pgf'].includes(pkg.name)) &&
      packages.some(pkg => ['background','pagecolor'].includes(pkg.name))) {
    packages.push({name:'xcolor', options:[]});
  }
  const context = colorContext(source, packages);
  const backgroundColor = context && background.setup?.color
    ? colorHex(texColor(background.setup.color, context)) : null;
  const pagecolorOptions = packageOptions(source, 'pagecolor') ?? [];
  const optionColor = key => {
    const value = pagecolorOptions.find(option => option.split('=')[0].trim().toLowerCase() === key)
      ?.split('=').slice(1).join('=').trim();
    if (!value || value.toLowerCase() === 'none') return null;
    return colorHex(texColor(value, context));
  };
  // pagecolor.sty executes \pagecolor{<pagecolor option>} while loading; the
  // nopagecolor option changes what \nopagecolor restores, not the initial page.
  return {
    textpos,
    background: {...background, color:backgroundColor},
    draftWatermark,
    colorContext: context,
    pageColor: lastPageColor(source, context) ?? optionColor('pagecolor'),
    nopageColor: optionColor('nopagecolor'),
  };
}

function literalNumber(value) {
  const match = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*$/.exec(value ?? '');
  return match ? Number(match[1]) : null;
}

// Unstarred textpos arguments are module counts; textblock* takes literal
// dimensions. Both keep the authored spelling in environmentParameters.
function moduleLength(value, module) {
  const count = literalNumber(value);
  return count === null ? null : count * module;
}

function literalLength(value) {
  const text = String(value ?? '').trim();
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return Number(text);
  const sp = xeLengthSp(text);
  return sp === null ? null : sp / 65536;
}

// Parse the parameters captured by text-environments.mjs:
// [width, "hdir,vdir", "hpos,vpos", star?]. Returns TeX-point paper
// coordinates with the box reference already applied.
export function textblockMetrics(parameters, textpos, paperWidthPt, paperHeightPt) {
  if (!textpos?.loaded || !textpos.absolute || !Array.isArray(parameters)) return null;
  const [widthText, referenceText = '0,0', positionText = '0,0', star] = parameters;
  const starred = star === '*';
  const grid = textpos.grid ?? {offsetX:0, offsetY:0, columns:16, rows:16};
  const origin = textpos.origin ?? {x:0, y:0};
  if (!(paperWidthPt > 0) || !(paperHeightPt > 0)) return null;
  const moduleX = (paperWidthPt - 2 * origin.x) / grid.columns;
  const moduleY = (paperHeightPt - 2 * origin.y) / grid.rows;
  if (!(moduleX > 0) || !(moduleY > 0)) return null;
  const widthPt = starred ? literalLength(widthText) : moduleLength(widthText, moduleX);
  const reference = splitTopLevel(referenceText).map(literalNumber);
  const positionIn = splitTopLevel(positionText).map(value => starred ? literalLength(value) : literalNumber(value));
  if (widthPt === null || reference.length !== 2 || reference.some(value => value === null) ||
      positionIn.length !== 2 || positionIn.some(value => value === null)) return null;
  const [h, v] = reference;
  const [hpos, vpos] = positionIn;
  return {
    widthPt,
    referenceH:h,
    referenceV:v,
    moduleX,
    moduleY,
    xPt:hpos * moduleX - h * widthPt + origin.x,
    yPt:vpos * moduleY + origin.y,
    starred,
  };
}

// A body command that changes a page object. The caller supplies the page the
// marker belongs to, because TeX applies these at shipout.
export function overlayEvent(command, colorContext) {
  const text = String(command ?? '').trim();
  if (text === '\\nopagecolor') return {kind:'nopagecolor', color:null};
  if (text === '\\BgThispage') return {kind:'background'};
  if (text === '\\NoBgThispage') return {kind:'nobackground'};
  const pagecolor = /^\\pagecolor(?![A-Za-z])/.exec(text);
  if (pagecolor) {
    const argument = group(text, trivia(text, pagecolor[0].length));
    if (!argument || !colorContext) return null;
    const color = texColor(argument.value, colorContext);
    if (!color) return null;
    return {kind:'pagecolor', color:colorHex(color)};
  }
  return null;
}

// Resolve the ordered body events into one record per physical page. A
// pagecolor applies from its page onward, exactly like the kernel state used
// at shipout; background markers are per page because background.sty uses an
// everypage/thispage hook.
export function resolvePageOverlays(profile, events, pageCount) {
  const pages = Array.from({length:Math.max(0, pageCount)}, (_,index) => ({
    color:profile.pageColor ?? null,
    background:Boolean(profile.background?.loaded && profile.background.pages === 'all'),
    ...(profile.draftWatermark && (!profile.draftWatermark.firstPage || index===0) &&
      {draftWatermark:profile.draftWatermark}),
  }));
  if (profile.background?.loaded && profile.background.firstpage && pages.length) pages[0].background = true;
  const ordered = (events ?? []).map((event, order) => ({...event, order}))
    .sort((a, b) => (a.page - b.page) || (a.order - b.order));
  for (const event of ordered) {
    if (!Number.isInteger(event.page) || event.page < 0 || event.page >= pages.length) continue;
    if (event.kind === 'pagecolor') {
      for (let index = event.page; index < pages.length; index++) pages[index].color = event.color;
    } else if (event.kind === 'nopagecolor') {
      for (let index = event.page; index < pages.length; index++) pages[index].color = profile.nopageColor ?? null;
    } else if (event.kind === 'background') {
      if (profile.background?.loaded) pages[event.page].background = true;
    } else if (event.kind === 'nobackground') {
      if (profile.background?.loaded) pages[event.page].background = false;
    }
  }
  return pages;
}
