import {delimiters} from '../latex/tblr.mjs';
import {sourceStructure} from '../latex/source-structure.mjs';

// Nested arrays have their own separators. Outer alignment controls and
// numbering, even hidden inside an argument, never belong to a field.
export function alignmentExpression(text){
  if(delimiters(text,['&','\\\\'])?.length!==0)return false;
  for(const {kind,value} of sourceStructure(text)){
    if(kind==='invalid'||kind==='definition'||kind==='opaque'||kind==='blank')return false;
    if(kind==='command'&&/^\\(?:label|tag|notag|nonumber|intertext|shortintertext|displaybreak|cr|crcr|noalign|omit|input|include|if[A-Za-z]*|else|fi)$/.test(value))return false;
  }
  return true;
}
