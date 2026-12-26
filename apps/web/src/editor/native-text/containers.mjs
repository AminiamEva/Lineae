import {importBlocks,listParagraphRanges,multicolParts} from '../../../latex/blocks.mjs';
import {parseDocument} from '../../../latex/document.mjs';
import {importTextEnvironment} from '../../../latex/text-environments.mjs';
import {theoremParts} from '../../../latex/theorem.mjs';

export function plainParagraphText(node) {
  if(node?.type!=='paragraph')return null;
  const content=node.content??[];
  if(content.some(child=>child.type!=='text'||child.marks?.length))return null;
  return content.map(child=>child.text).join('');
}

function paragraphRange(source,from,to,container,path,node) {
  if(node?.type!=='paragraph')return null;
  const body=source.slice(from,to);
  const text=body.trim();
  if(!text)return null;
  return {from:from+body.indexOf(text),text,container,path,node};
}

export function containerParagraphRanges(source,depth=0,environmentDefinitions=null,options={}) {
  if(depth>16)return [];
  function descendants(from,to,container,index,node){
    const part=paragraphRange(source,from,to,container,[index],node);
    if(part)return [part];
    if(!['blockquote','theoremBlock','orderedList','bulletList','descriptionList','multiColumn'].includes(node?.type))return [];
    return containerParagraphRanges(source.slice(from,to),depth+1,environmentDefinitions,options).filter(part=>part.container===node.type)
      .map(part=>({...part,from:from+part.from,container,path:[index,...part.path]}));
  }
  if(/^\s*\\begin\{algorithm\*?\}/.test(source)){
    const algorithm=importBlocks(source)[0];
    const parts=algorithm?.attrs?.environmentSource?.parts;
    if(algorithm?.type==='blockquote'&&String(algorithm.attrs.latexEnvironment??'').startsWith('algorithm')&&Array.isArray(parts)){
      const result=[];
      for(const part of parts){
        if(part.count!==1||part.protected)continue;
        const child=algorithm.content?.[part.index];
        result.push(...descendants(part.from,part.to,'blockquote',part.index,child));
      }
      return result;
    }
  }
  const theorem=theoremParts(source);
  const delimited=theorem??multicolParts(source);
  if(delimited){
    const type=theorem?'theoremBlock':'multiColumn';
    const doc=parseDocument(delimited.body,{fragment:true});
    if(!doc||doc.blocks.join('')!==delimited.body)return [];
    let offset=delimited.bodyFrom,index=0;
    const paragraphs=[];
    for(const raw of doc.blocks){
      const nodes=importBlocks(raw,{...options,groups:true});
      if(nodes.length===1)paragraphs.push(...descendants(offset,offset+raw.length,type,index,nodes[0]));
      offset+=raw.length;
      index+=nodes.length;
    }
    return paragraphs;
  }
  if(/^\s*\\begin\{(?:itemize|enumerate|description)\}/.test(source))
    return listParagraphRanges(source,options).flatMap(({from,to,container,path,node})=>{
      const range=paragraphRange(source,from,to,container,path,node);
      return range?[range]:[];
    });
  const childOptions={...options,groups:true,...(environmentDefinitions&&{engine:'xelatex',environmentDefinitions})};
  const environment=importTextEnvironment(source,raw=>importBlocks(raw,childOptions),
    {includeQuote:true,...(environmentDefinitions&&{engine:'xelatex',environmentDefinitions})});
  if(environment?.attrs.latexEnvironment==='quote'&&importBlocks(source,options)[0]?.type!=='blockquote')return [];
  return (environment?.attrs.environmentSource.parts??[]).flatMap(part=>{
    if(part.count!==1||part.protected)return [];
    return descendants(part.from,part.to,'blockquote',part.index,environment.content[part.index]);
  });
}

export function plainContainerParagraphs(source,environmentDefinitions=null) {
  return containerParagraphRanges(source,0,environmentDefinitions).filter(({text,node})=>text===plainParagraphText(node)&&
    !/[\\{}$%&#_^~\r\n]/.test(text));
}
