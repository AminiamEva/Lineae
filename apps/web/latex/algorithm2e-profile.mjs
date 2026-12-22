const ALGORITHM2E_STYLES = new Set([
  'plain', 'boxed', 'ruled', 'algoruled', 'boxruled', 'tworuled', 'plainruled',
]);
const ALGORITHM2E_BLOCK_STYLES = new Set(['lined', 'vlined', 'noline']);
const ALGORITHM2E_WITHIN = new Map([
  ['algopart', 'part'],
  ['algochapter', 'chapter'],
  ['algosection', 'section'],
]);

// Options are consumed in source order, matching algorithm2e.sty's
// \ProcessOptions. The default block style is lined (ExecuteOptions) and the
// default end style is shortend. Unmodelled options keep the environment Raw.
export function algorithm2eOptionProfile(options = []) {
  const list = [...options].map(option => String(option).trim()).filter(Boolean);
  let style = 'plain';
  let blockStyle = 'lined';
  let endStyle = 'shortend';
  let within = null;
  let linesnumbered = false;
  let semicolon = true;
  const unsupported = [];
  for (const option of list) {
    if (ALGORITHM2E_STYLES.has(option)) style = option;
    else if (ALGORITHM2E_BLOCK_STYLES.has(option)) blockStyle = option;
    else if (option === 'linesnumbered') linesnumbered = true;
    else if (option === 'noend') endStyle = 'noend';
    else if (option === 'longend') endStyle = 'longend';
    else if (option === 'shortend') endStyle = 'shortend';
    else if (option === 'nosemicolon') semicolon = false;
    else if (ALGORITHM2E_WITHIN.has(option)) within = ALGORITHM2E_WITHIN.get(option);
    else if (option) unsupported.push(option);
  }
  const captionAbove = ['ruled', 'algoruled', 'boxruled', 'tworuled'].includes(style);
  return {
    options: list,
    style,
    blockStyle,
    endStyle,
    within,
    linesnumbered,
    semicolon,
    supported: unsupported.length === 0,
    unsupported,
    captionPosition: captionAbove ? 'above' : 'below',
    rules: {
      top: ['ruled', 'algoruled', 'tworuled', 'plainruled'].includes(style),
      caption: ['ruled', 'algoruled', 'boxruled', 'tworuled'].includes(style),
      bottom: ['ruled', 'algoruled', 'tworuled', 'boxruled', 'plainruled'].includes(style),
    },
  };
}
