import {MARGIN_PRESETS} from '../../latex/geometry.mjs';
import {LUA_CTEX_FONTSET} from '../../latex/ctex-source.mjs';
export function createDefaultDocument() {
  return [
    '\\documentclass[a4paper,10pt]{article}',
    '\\usepackage[margin=' + MARGIN_PRESETS.normal + ']{geometry}',
    '\\usepackage{amsmath}',
    LUA_CTEX_FONTSET,
    '\\usepackage[UTF8]{ctex}',
    '\\usepackage{indentfirst}',
    '\\begin{document}',
    '',
    '\\end{document}',
    '',
  ].join('\n');
}
export const DEFAULT_DOCUMENT_SOURCE = createDefaultDocument();
