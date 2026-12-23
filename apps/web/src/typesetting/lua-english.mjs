import { typesetProfile } from '../../latex/typeset-layout.mjs';

export function luaDocumentStyle(preamble = '') {
  const style = typesetProfile(preamble, undefined, 'lualatex');
  // ctexart sets a two-ideograph indent and a 1.3 baseline spread at 10pt.
  const options = /\\documentclass\s*\[([^\]]+)\]\s*\{ctexart\}/.exec(preamble)?.[1].split(',').map(s=>s.trim());
  if (options?.includes('10pt') && !/\\fontsize\b/.test(preamble)) {
    style.paragraphIndent = '2em';
    if (!/\\(?:linespread|baselinestretch)\b/.test(preamble)) style.lineHeight = (15.6 * 96 / 72.27) + 'px';
  }
  style.latinFeatures = style.fonts.latinFeatures ?? {kerning:'normal', ligatures:'normal'};
  return style;
}
