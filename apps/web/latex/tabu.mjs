import {isUnicodeLatex} from './packages.mjs';
import {parseColumnTable} from './tabularx.mjs';
import {importSourceTable} from './tblr.mjs';
import {xeLengthSp} from './geometry.mjs';

const texPoint=96/(65536*72.27);
function spacingPixels(spacing){
  if(spacing===undefined)return undefined;
  if(!spacing||typeof spacing!=='object')return null;
  const result={};
  for(const key of ['extrarowheight','extrarowdepth','above','below']){
    if(spacing[key]===undefined)continue;
    const value=typeof spacing[key]==='string'?xeLengthSp(spacing[key]):null;
    if(value===null||value<0)return null;
    result[key]=value*texPoint;
  }
  return result;
}

// tabu's parser is array.sty's, but its X columns, targets and vertical rules
// are not tabularx. parseColumnTable owns that shared scanner; this adapter
// only keeps tabu's environment spellings and compile capabilities explicit.
//
// TeX Live 2025 ships tabu v2.9. In that release a negative X coefficient and
// `spread`/`longtabu` with X columns fail to compile (Missing } / Dimension too
// large). Those constructs stay Raw instead of showing an unverified preview.
export function importTabu(source,inline,engine,definitions={},colors,floatTypes=null){
  if(!isUnicodeLatex(engine))return null;
  const packageEntry=(definitions.packages??[]).find(entry=>entry.name==='tabu');
  if(!packageEntry||packageEntry.options?.length)return null;
  const environment=/^\s*\\begin\{(tabu|longtabu)\}/.exec(source)?.[1];
  if(!environment)return null;
  // Pinned tabu v2.9 fails under the ctex package on a non-ctex class unless
  // array is explicitly loaded. Keep that combination Raw.
  const packages=definitions.packages??[];
  const ctexClass=(definitions.documentClasses??[]).some(entry=>/^ctex/.test(entry.name));
  if(packages.some(entry=>entry.name==='ctex')&&!ctexClass&&
     !packages.some(entry=>entry.name==='array'))return null;
  // tabu v2.9's colortbl integration does not paint row/cell backgrounds in
  // this TeX Live (verified from the PDF; the plain tabular path still paints
  // them). Keep those tables Raw rather than showing an unverified fill.
  if(/\\(?:rowcolor|cellcolor|taburowcolors|columncolor)(?![A-Za-z@])/.test(source))return null;
  if(environment==='longtabu'&&!(definitions.packages??[]).some(entry=>entry.name==='longtable'))return null;
  const separation=definitions.tabcolsep===undefined?undefined:
    typeof definitions.tabcolsep==='string'?xeLengthSp(definitions.tabcolsep):null;
  if(separation===null||separation<0)return null;
  const tabuSpacing=spacingPixels(definitions.tabuSpacing);
  if(tabuSpacing===null)return null;
  const parse=text=>{
    const table=parseColumnTable(text,environment,{standard:true,colors,
      tabcolsep:separation===undefined?undefined:separation*texPoint,
      tabuSpacing});
    if(!table||table.unsupported.length)return null;
    const specs=table.metadata.specs??[];
    const xColumns=specs.filter(spec=>spec.type==='X');
    if(xColumns.some(spec=>spec.xWeight<0))return null;
    // tabu only enters its width strategy when an X column exists. `spread`
    // with X columns fails to compile in v2.9, and without X it is ignored.
    if(table.metadata.tabuTargetMode==='spread'&&xColumns.length)return null;
    // tabu v2.9 reverted array's m-column implementation: p/m/b render at the
    // top in this TeX Live. Do not display a centred/bottom box the PDF does not
    // contain.
    if(xColumns.some(spec=>spec.xColumn==='m'||spec.xColumn==='b'))return null;
    if(environment==='longtabu'&&xColumns.length)return null;
    return table;
  };
  return importSourceTable(source,inline,parse,'tabu',environment,null,floatTypes);
}
