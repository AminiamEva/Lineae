import {bounds,inside} from './model.mjs';
import {selectedBlocks} from './prose.mjs';
import {around} from './ribbon-edits.mjs';
import {listFormatEdit} from './lists.mjs';
import {bullets,homeNumbers} from './list-formats.mjs';
import {headingAt} from '../latex/headings.mjs';
import {afterHeadingIndent} from '../src/editor/paragraph-format.js';

// The host owns the key assignments. Only map actions, including when the
// user assigns an otherwise unbound format or rebinds a two-stroke chord.
export const paperCommands={
  insertInlineMath:'inline',insertDisplayMath:'display',insertEquation:'numbered',dollar:'inline',
  toggleBox:'box',alignLeft:'flushleft',alignRight:'flushright',alignCenter:'center',
  find:'find',undo:'undo',redo:'redo',toggleBold:'bold',toggleItalic:'italic',toggleStrike:'strike',
  toggleUnderline:'underline',toggleSmallCaps:'smallcaps',clearFormatting:'clear',toggleCode:'mono',
  toggleCodeBlock:'codeBlock',toggleBlockquote:'quote',toggleBulletList:'itemize',toggleOrderedList:'enumerate',
  paragraph:'paragraph',section:'section',subsection:'subsection',subsubsection:'subsubsection',
  toggleSuperscript:'superscript',toggleSubscript:'subscript',insertTable:'table',
  addRow:'row',addColumn:'column',deleteRow:'removeRow',deleteColumn:'removeColumn',
  formattingMarks:'marks',zoomIn:'in',zoomOut:'out',documentMode:'paper',splitMode:'split',sourceMode:'source',
  save:'save',saveAs:'save-as',open:'open',browse:'open',newDocument:'new'
};

export function toggleIndent(m){
  const blocks=selectedBlocks(m),first=blocks[0],s=m.source;
  if(!first||blocks.some(p=>p.type!=='paragraph'||p.argument||p.from!==p.bodyFrom||p.container!==first.container))return;
  const previous=m.doc.blocks[m.doc.blocks.indexOf(first)-1];
  let on=first.indentation?.name!=='noindent';
  if(!first.indentation&&previous?.type==='heading'&&previous.container===first.container){
    const command=headingAt(s,previous.from,'paragraph')?.name??'section';
    on=m.doc.inherited?m.doc.inherited.loaded?.has('indentfirst'):afterHeadingIndent(s.slice(0,m.doc.from),command);
  }
  const name=on?'noindent':'indent',edits=[];
  for(const p of blocks){
    if(p.indentation?.name===name)continue;
    if(p.indentation){
      // Leave trailing {}, comments and separator spaces as authored.
      const {from,name:old}=p.indentation;
      edits.push({from:from+1,to:from+1+old.length,insert:name});
    }else edits.push({from:p.from,insert:'\\'+name+' '});
  }
  return around(m,edits);
}

export function toggleMarker(m){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,a);
  if(!block||b>block.bodyTo)return;
  if(block.type==='heading'){
    const h=headingAt(m.source,block.from,block.level===5?'subparagraph':'paragraph');
    // A starred section has no short title argument or numbered target.
    if(!h||h.titleFrom!==block.bodyFrom||h.short!=null||h.label!=null||/\\label\b/.test(h.title))return;
    const from=block.from+1+h.name.length+(h.trivia?.beforeStar.length??0);
    return around(m,[{from,to:from+h.star.length,insert:h.star?'':'*'}]);
  }
  if(block.type!=='list'||!part?.group)return;
  const {decimal}=homeNumbers,ordered=block.ordered;
  const choices=ordered?[decimal,'(\\arabic{enumi})',homeNumbers['lower-alpha'],homeNumbers['lower-roman']]:bullets.slice(0,3);
  const current=choices.indexOf(part.group.format??choices[0]);
  return listFormatEdit(m,null,null,{ordered,format:choices[(current+1)%choices.length]});
}
