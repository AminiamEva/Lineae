export function bracedGroup(text,start) {
  if (text[start] !== '{') return null;
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === '{') depth++;
    else if (text[index] === '}') {
      depth--;
      if (!depth) return {inner:text.slice(start + 1,index),end:index + 1};
    }
  }
  return null;
}

function unwrapParagraphBorder(text) {
  if (!text.startsWith('{\\fbox{')) return null;
  const fbox = bracedGroup(text,6);
  if (!fbox || fbox.end !== text.length - 1) return null;
  const prefix = '\\parbox{\\linewidth}{';
  if (!fbox.inner.startsWith(prefix)) return null;
  const body = bracedGroup(fbox.inner,prefix.length - 1);
  if (!body || body.end !== fbox.inner.length) return null;
  return {inner:body.inner,from:7+prefix.length,attrs:{border:true}};
}

function unwrapParagraphShading(text) {
  if (!text.startsWith('{\\colorbox{')) return null;
  const color = bracedGroup(text,10);
  if (!color) return null;
  const parbox = bracedGroup(text,color.end);
  if (!parbox || parbox.end !== text.length - 1) return null;
  const prefix = '\\parbox{\\linewidth}{';
  if (!parbox.inner.startsWith(prefix)) return null;
  const body = bracedGroup(parbox.inner,prefix.length - 1);
  if (!body || body.end !== parbox.inner.length) return null;
  return {inner:body.inner,from:color.end+1+prefix.length,attrs:{shading:color.inner.trim()}};
}

function unwrapParagraphSpacing(text) {
  if (!text.startsWith('{\\vspace*{')) return null;
  const before = bracedGroup(text,9);
  if (!before) return null;
  const marker = '\\par\\vspace*{';
  const at = text.lastIndexOf(marker);
  if (at < before.end) return null;
  const after = bracedGroup(text,at + marker.length - 1);
  if (!after || after.end !== text.length - 1) return null;
  const normalize = value => value.trim() === '0pt' ? null : value.trim();
  return {
    inner:text.slice(before.end,at),
    from:before.end,
    attrs:{spaceBefore:normalize(before.inner),spaceAfter:normalize(after.inner)},
  };
}

function unwrapParagraphLineSpacing(text) {
  const match = /^\{\\linespread\{([0-9.]+)\}\\selectfont ([\s\S]*)\\par\}$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  return {inner:match[2],from:'{\\linespread{}\\selectfont '.length+match[1].length,attrs:{lineSpacing:value}};
}

function unwrapParagraphAlignment(text) {
  const match = /^\{\\(raggedright|raggedleft|centering|justifying) ([\s\S]*)\\par\}$/.exec(text);
  if (!match) return null;
  const align = {raggedright:'left',raggedleft:'right',centering:'center',justifying:'justify'}[match[1]];
  return {inner:match[2],from:match[1].length+3,attrs:{align}};
}

export function unwrapParagraphWrappers(block) {
  let text = block.trim();
  let attrs = {};
  let from=block.length-block.trimStart().length;
  for (;;) {
    const wrapper = unwrapParagraphBorder(text) ?? unwrapParagraphShading(text) ??
      unwrapParagraphSpacing(text) ?? unwrapParagraphLineSpacing(text) ?? unwrapParagraphAlignment(text);
    if (!wrapper) break;
    attrs = {...attrs,...wrapper.attrs};
    from+=wrapper.from+wrapper.inner.length-wrapper.inner.trimStart().length;
    text = wrapper.inner.trim();
  }
  return {text,attrs,from};
}
export function wrapParagraph(body,attrs,empty=!body){
  const command={left:'raggedright',right:'raggedleft',center:'centering',justify:'justifying'}[attrs?.align];
  if (command) {
    // An aligned empty paragraph still needs a typeset line for LuaLaTeX's page.
    if (empty && !attrs?.blankLine) body+='\\strut{}';
    body='{\\'+command+' '+body+'\\par}';
  }
  const lineSpacing=Number(attrs?.lineSpacing);
  if (lineSpacing && lineSpacing!==1) body='{\\linespread{'+lineSpacing+'}\\selectfont '+body+'\\par}';
  const spaceBefore=attrs?.spaceBefore, spaceAfter=attrs?.spaceAfter;
  if (spaceBefore || spaceAfter) body='{\\vspace*{'+(spaceBefore??'0pt')+'}'+body+'\\par\\vspace*{'+(spaceAfter??'0pt')+'}}';
  if (attrs?.shading) body='{\\colorbox{'+attrs.shading+'}{\\parbox{\\linewidth}{'+body+'}}}';
  if (attrs?.border) body='{\\fbox{\\parbox{\\linewidth}{'+body+'}}}';
  return body;
}

export function sortedParagraphs(items,mode,text=item=>item.node.textContent) {
  let collator;
  try {
    collator = mode==='alphabet' ? new Intl.Collator(undefined,{sensitivity:'base'})
      : mode==='stroke' ? new Intl.Collator('zh-Hans-u-co-stroke',{usage:'sort'})
        : new Intl.Collator('zh-Hans',{usage:'sort'});
  } catch {
    collator = new Intl.Collator('zh-Hans',{usage:'sort'});
  }
  return [...items].sort((left,right) => {
    if (mode==='alphabet') {
      const leftLatin=/^[\x00-\x7F]/.test(text(left)) ? 0 : 1;
      const rightLatin=/^[\x00-\x7F]/.test(text(right)) ? 0 : 1;
      if (leftLatin!==rightLatin) return leftLatin-rightLatin;
    }
    return collator.compare(text(left),text(right));
  });
}
