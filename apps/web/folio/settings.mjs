import {namedFontSizes} from '../latex/typeset-layout.mjs';

// Keep document-level declarations out of body edits. Only modify literal
// values whose owner is unambiguous. All three preview controls share a draft.


export function pageSettings(m){
  const source=m.source.slice(0,m.doc.from),nl=m.eol;
  const text=source.replace(/%[^\r\n]*/g,s=>' '.repeat(s.length));
  const start=text.indexOf('\\begin{document}');
  const cls=/\\documentclass\s*(?:\[([^\]]*)\])?\s*\{(article|report|book|ctexart|ctexrep|ctexbook)\}/.exec(text);
  if(!cls||start<0||/\\(?:if[a-zA-Z]*|newcommand|def)\b/.test(text.slice(0,cls.index)))return;
  const at=cls.index+'\\documentclass'.length;
  const size=/(?:^|,)\s*(10|11|12)pt\s*(?=,|$)/.exec(cls[1]??'');
  const before=cls[1]!=null?text.indexOf('[',at)+1:at;
  const dim=/\\(?:usepackage\[([^\]]*)\]\{geometry\}|geometry\{([^{}]*)\})/g;
  const layout=[...text.matchAll(dim)];
  const values=layout[0]?.[1]??layout[0]?.[2]??'';
  const margin=/(?:^|,)\s*margin\s*=\s*(\d*\.?\d+)\s*(in|cm|mm|pt)\s*(?=,|$)/.exec(values);
  const spreads=[...text.matchAll(/\\linespread\{(\d*\.?\d+)\}/g)];
  const marginDisabled=layout.length>1||layout.length&&!margin||!layout.length&&/\\(?:geometry|usepackage(?:\[[^\]]*\])?\{[^}]*\bgeometry\b)/.test(text);
  const sizes=namedFontSizes(text);
  // An automatic ctex size need not be any of the three class options.
  // Give the unchanged position its measured label, never write it as 9pt.
  const auto=!size&&sizes.normalsize!==10;
  const spec=[
    {id:'size',label:['Type size','字号'],value:+(size?.[1]??(auto?9:10)),min:auto?9:10,max:12,step:1,unit:'pt',
      automatic:auto?Number(sizes.normalsize.toFixed(2)):null,disabled:/\bzihao\s*=/.test(text)},
    {id:'margin',label:['Margins','页边距'],value:margin?Math.round(+margin[1]*({cm:10,mm:1,pt:25.4/72.27,in:25.4}[margin[2]])):25,min:12,max:48,step:1,unit:'mm',disabled:!!marginDisabled},
    {id:'spacing',label:['Line spacing','行距'],value:sizes.linespread,min:.9,max:1.6,step:.05,unit:'×',disabled:spreads.length>1||/\\(?:onehalfspacing|doublespacing|setstretch)\b/.test(text)},
  ];
  const edits=draft=>{
    const result=[];
    function replace(at,length,insert){result.push({from:at,to:at+length,insert});}
    for(const entry of spec){
      const v=draft[entry.id];
      if(v==null||entry.disabled||entry.value===v||v<entry.min||v>entry.max)continue;
      if(entry.id==='size'){
        if(size)replace(before+size.index+size[0].indexOf(size[1]),2,String(v));
        else replace(before,0,cls[1]!=null?v+'pt'+(cls[1]?',':''):'['+v+'pt]');
      }else if(entry.id==='margin'){
        if(margin){
          const p=layout[0].index+layout[0][0].indexOf(values)+margin.index+margin[0].indexOf(margin[1]);
          replace(p,source.indexOf(margin[2],p)-p+margin[2].length,v+'mm');
        }else replace(start,0,'\\usepackage[margin='+v+'mm]{geometry}'+nl);
      }else if(spreads.length)replace(spreads[0].index+12,spreads[0][1].length,String(v));
      else replace(start,0,'\\linespread{'+v+'}'+nl);
    }
    return result;
  };
  return {spec,edits};
}
