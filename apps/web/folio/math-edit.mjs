import {resolvePackages,declaredPackages,amsmathProviders} from '../latex/packages.mjs';
import {documentOpening,sourceStructure} from '../latex/source-structure.mjs';
import {alignmentExpression} from './math-alignment.mjs';
import {guardInitial} from './model.mjs';

// Add providers only for commands introduced in this formula. Patching
// the whole preamble on an unrelated letter edit would change imported TeX.
const providers=new Set(['amsmath','amsfonts','mathrsfs','xcolor','slashed']);
const supplemental=[
  [/^\\(?:boxed|pmb|boldsymbol|binom|iint|iiint)$/,'amsmath',amsmathProviders],
  [/^\\mathfrak$/,'amsfonts',['amssymb','eufrak','mathalpha','mathalfa','newtxmath','newpxmath']],
  [/^\\oiint$/,'esint',['MnSymbol','mathabx','newtxmath','newpxmath']],
];
function missing(preamble,latex){
  const names=resolvePackages(preamble,latex).map(rule=>rule.name).filter(name=>providers.has(name));
  let loaded;
  for(const {kind,value} of sourceStructure(latex)){
    if(kind!=='command')continue;
    const rule=supplemental.find(([pattern])=>pattern.test(value));
    if(!rule||preamble.includes(value))continue;
    const [,name,alternatives]=rule;
    loaded??=declaredPackages(preamble);
    if(names.includes(name)||loaded.has('unicode-math')||loaded.has(name)||alternatives.some(pkg=>loaded.has(pkg)))continue;
    if(name!=='esint'&&/\\documentclass(?:\s*\[[^\]]*\])?\s*\{ams(?:art|book|proc)\}/.test(preamble))continue;
    names.push(name);
  }
  return names;
}

export function formulaPreamble(m,parent){
  if(m?.doc.from)return m.doc.declarationPreamble;
  if(m?.doc.inherited?.declarationPreamble!=null)return m.doc.inherited.declarationPreamble;
  if(m?.doc.inherited&&parent)return parent.slice(0,Math.max(0,documentOpening(parent)));
  return '';
}

export function formulaEdit(m,node,latex,rows,parent){
  if(node.amsRow!=null){
    if(!alignmentExpression(latex))return;
    // A literal star or [ after \\ must not become row spacing. A
    // leading letter after a numbering switch must not extend its name.
    if(node.amsGuard)latex=guardInitial(latex,node.amsGuard==='break');
    if(/^[A-Za-z]/.test(latex)&&/[A-Za-z]/.test(m.source.charAt(node.from-1)))
      latex=' '+latex;
  }
  const before=m.source.slice(node.bodyFrom,node.bodyTo);
  const edits=[];
  let prefix='';
  if((m.doc.from||m.doc.inherited)&&/\\[a-zA-Z]/.test(latex)){
    const preamble=formulaPreamble(m,parent);
    const required=missing(preamble,latex);
    if(required.length){
      const prior=missing(preamble,before);
      const added=required.filter(name=>!prior.includes(name));
      if(added.length){
        // A chapter cannot insert usepackage into its parent's buffer.
        const at=m.doc.declarationPreamble?.length;
        if(at==null)return {missing:added[0]};
        prefix=added.map(name=>'\\usepackage{'+name+'}'+m.eol).join('');
        edits.push({from:at,to:at,insert:prefix});
      }
    }
  }
  const from=node.from+prefix.length,to=node.to+prefix.length+latex.length-before.length;
  edits.push({from:node.bodyFrom,to:node.bodyTo,insert:latex});
  const change={edits,next:{anchor:to,head:to}};
  if(rows)change.splitDisplay={from,to};
  return change;
}
