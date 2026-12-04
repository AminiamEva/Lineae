import {sourceStructure} from './source-structure.mjs';

// shortcut: only ordinary one-line article paragraphs and optionless appendices
// fit this model, use engine geometry for other commands, classes and page breaks.
export function articleAppendicesBoxes(preamble, body) {
  const declarations=preamble.replace(/^[ \t]*%[^\r\n]*/gm,'').trim();
  const options=/^\\documentclass(?:\[([^\]]*)\])?\{article\}\s+\\usepackage\{appendix\}\s+\\begin\{document\}$/.exec(declarations);
  if(!options || options[1]?.split(',').some(option=>!/^(?:10pt|11pt|12pt|a4paper|letterpaper|onecolumn)$/.test(option.trim())))return null;

  const blocks=[];
  let start=0;
  for(const token of sourceStructure(body)){
    if(token.kind!=='blank'||!token.topLevel)continue;
    blocks.push(body.slice(start,token.index));
    start=token.end;
  }
  blocks.push(body.slice(start));
  const boxes=[];
  for(const part of blocks){
    const block=part.trim();
    if(!block)continue;
    const appendix=appendicesParagraphs(block);
    if(appendix){
      boxes.push({raw:block,...appendix});
      continue;
    }
    const paragraph=/^(?:(\\bigskip)[ \t]*\r?\n)?([A-Za-z0-9.,!? -]+)$/.exec(block.trim());
    if(!paragraph)return null;
    boxes.push({paragraphs:[paragraph[2].trim()],space:paragraph[1]?12:0});
  }
  return boxes.some(box=>box.raw) && !boxes[0].raw && !boxes[0].space && !boxes.at(-1).raw ? boxes : null;
}

export function appendicesParagraphs(source) {
  const appendix=/^\\begin\{appendices\}\s*(?:\\vspace\*\{[ \t]*(\+?(?:\d+(?:\.\d*)?|\.\d+))[ \t]*pt[ \t]*\}\s*)?([\s\S]*?)\\end\{appendices\}$/.exec(source.trim());
  if(!appendix)return null;
  const paragraphs=appendix[2].trim().split(/\r?\n(?:[ \t]*\r?\n)+/);
  const space=Number(appendix[1]??0);
  return Number.isFinite(space)&&paragraphs.every(line=>/^[A-Za-z0-9.,!? -]+$/.test(line))
    ? {paragraphs,space} : null;
}
