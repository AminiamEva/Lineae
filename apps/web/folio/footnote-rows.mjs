import {footnoteAt} from '../latex/inline.mjs';

// LuaTeX encloses the superscript mark in a balanced math list. Match it
// as one object in the complete paragraph, but keep the raw source owner:
// neither its number nor the page-bottom text is an inline math field.
export function footnoteMarker(source,run){
  if(run.type!=='raw'||run.shadowed||!source.startsWith('\\footnote',run.from))return false;
  const note=footnoteAt(source.slice(run.from,run.to));
  return note?.end===run.to-run.from&&note.command==='footnote';
}
