import {colorContext, colorHex, texColor} from './colors.mjs';
import {packageConfiguration} from './packages.mjs';

// Consecutive formulas share a preamble. Do not retain every previous edit.
let latest;

// Resolve xcolor/color names (including \definecolor, \colorlet and
// name!percent!name mixes) to the CSS hex MathLive needs. MathLive keeps the
// authored name in verbatimColor, so the LaTeX source is never rewritten.
export function xcolorMaps(preamble = '') {
  const key = String(preamble ?? '');
  if (latest?.preamble === key) return latest;
  let packages = [];
  try {
    packages = packageConfiguration(key).packages.map(pkg => ({
      name: pkg.name,
      options: pkg.effectiveOptions.map(option => option.semantic),
    }));
  } catch {}
  // The editor adds xcolor for \textcolor/\colorbox, so the editing palette
  // must resolve the same names even before a package declaration is visible.
  if (!packages.some(entry => ['xcolor', 'xxcolor', 'tikz', 'pgf', 'tcolorbox', 'nicematrix'].includes(entry.name)))
    packages = [...packages, {name: 'xcolor', options: []}];
  const context = colorContext(key, packages);
  const resolve = name => {
    if (!context) return null;
    const spec = String(name ?? '').trim();
    if (!spec || spec.startsWith('#')) return null;
    try {
      const color = texColor(spec, context);
      return color ? colorHex(color) : null;
    } catch {
      return null;
    }
  };
  latest = {preamble: key, context, resolve};
  return latest;
}
