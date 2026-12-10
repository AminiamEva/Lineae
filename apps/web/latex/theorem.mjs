export const theoremNames = Object.freeze({theorem:'Theorem',lemma:'Lemma',proposition:'Proposition',corollary:'Corollary',definition:'Definition',remark:'Remark',proof:'Proof'});

// Project \newtheorem declarations add theorem-like kinds whose printed title,
// shared counter and optional parent come from the document, not from the
// environment name. The registry is replaced whenever the preamble changes.
const extraTheoremKinds = new Map();
export function registerTheoremKinds(theorems) {
  extraTheoremKinds.clear();
  for (const [name, entry] of theorems ?? []) extraTheoremKinds.set(name, entry);
}
export function theoremKindTitle(kind) {
  if (Object.hasOwn(theoremNames, kind)) return theoremNames[kind];
  return extraTheoremKinds.get(kind)?.title ?? '';
}
export function isTheoremKind(kind) {
  return Object.hasOwn(theoremNames, kind) || extraTheoremKinds.has(kind);
}

export function theoremParts(source, {kinds = null} = {}) {
  const trimmed=source.trim();
  const match=/^\\begin\{([A-Za-z]+)\}(?:\[([^\]\r\n]*)\])?([\s\S]*?)\\end\{\1\}$/.exec(trimmed);
  if(!match)return null;
  const known = kinds
    ? kinds.has(match[1])
    : Object.hasOwn(theoremNames,match[1]) || extraTheoremKinds.has(match[1]);
  if(!known)return null;
  const body=match[3], closingLength=6+match[1].length;
  const bodyFrom=source.indexOf(trimmed)+trimmed.length-closingLength-body.length;
  return {kind:match[1],title:match[2]??null,body,bodyFrom};
}
