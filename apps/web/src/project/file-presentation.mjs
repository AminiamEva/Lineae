const imageTypes = {
  avif:'image/avif', bmp:'image/bmp', gif:'image/gif', ico:'image/x-icon',
  jpeg:'image/jpeg', jpg:'image/jpeg', png:'image/png', svg:'image/svg+xml', webp:'image/webp',
};
const sourceTypes = new Set((
  'toc txt aux bbl blg lof lot lol out nav snm vrb log fls fdb_latexmk idx ind ilg acn acr alg glg glo gls ' +
  'sty cls bst dtx ins def fd cfg ldf tikz pgf texinc md rst csv tsv ini toml json yaml yml xml html css js ts lua py sh'
).split(' '));

export function projectFilePresentation(path) {
  const name = path.split('/').at(-1);
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase();
  if (Object.hasOwn(imageTypes,extension)) return {kind:'image', mime:imageTypes[extension]};
  if (extension==='pdf') return {kind:'pdf'};
  if (sourceTypes.has(extension) || /^(?:readme|licen[cs]e|makefile|\.latexmkrc)$/i.test(name)) return {kind:'source'};
  return {kind:'external'};
}

export function decodeProjectSource(bytes) {
  const encoding = bytes[0]===0xff && bytes[1]===0xfe ? 'utf-16le'
    : bytes[0]===0xfe && bytes[1]===0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}
