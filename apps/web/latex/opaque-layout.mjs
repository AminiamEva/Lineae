// shortcut: only ordinary one-line article paragraphs and optionless appendices
// fit this model, use engine geometry for other commands, classes and page breaks.
export function articleAppendicesBoxes(preamble, body) {
  const declarations=preamble.replace(/^[ \t]*%[^\r\n]*/gm,'').trim();
  const options=/^\\documentclass(?:\[([^\]]*)\])?\{article\}\s+\\usepackage\{appendix\}\s+\\begin\{document\}$/.exec(declarations);
  if(!options || options[1]?.split(',').some(option=>!/^(?:10pt|11pt|12pt|a4paper|letterpaper|onecolumn)$/.test(option.trim())))return null;

  const blocks=body.trim().split(/\r?\n(?:[ \t]*\r?\n)+/);
  const boxes=[];
  for(const block of blocks){
    const appendix=/^\\begin\{appendices\}\s*(?:\\vspace\*\{[ \t]*(\+?(?:\d+(?:\.\d*)?|\.\d+))[ \t]*pt[ \t]*\}\s*)?([A-Za-z0-9.,!? -]+)\s*\\end\{appendices\}$/.exec(block);
    if(appendix){
      const space=Number(appendix[1]??0);
      if(!Number.isFinite(space))return null;
      boxes.push({raw:block,text:appendix[2].trim(),space});
      continue;
    }
    const paragraph=/^(?:(\\bigskip)[ \t]*\r?\n)?([A-Za-z0-9.,!? -]+)$/.exec(block.trim());
    if(!paragraph)return null;
    boxes.push({text:paragraph[2].trim(),space:paragraph[1]?12:0});
  }
  return boxes.some(box=>box.raw) && !boxes[0].raw && !boxes[0].space && !boxes.at(-1).raw && boxes.every(box=>box.text) ? boxes : null;
}
