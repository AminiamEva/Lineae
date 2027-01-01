import {bounds} from './model.mjs';
import {encodeSpaces} from './spaces.mjs';
import {around} from './ribbon-edits.mjs';
import {fieldDraft} from './ribbon-fields.mjs';
import {toggleIndent,toggleMarker} from './shortcuts.mjs';
import {changeLevel} from './lists.mjs';
import {blockStyle} from './operations.mjs';
import {referenceAt} from './parse.mjs';
import {indexEdit} from './commands.mjs';
import {isVerbatim} from './insert-dialog.mjs';

// Only mapped text glyphs are eligible. A source search would also rewrite
// math, comments, verbatim, link targets or material absent from this page.
export function tiedSpaceEdit(m,layout){
  const [a,b]=bounds(m.selection),s=m.source;
  if(a===b||layout.inputOnly||layout.revision!==m.revision||
      layout.source!=null&&layout.source!==s)return;
  const hits=new Set(),parts=new Set();
  for(const line of layout.lines){
    const p=line.part;
    if(!p?.runs||p.argument||line.to<=a||line.from>=b)continue;
    for(const c of line.cells){
      if(c.atom||c.text!=='\u00a0'||c.from<a||c.to>b||c.to!==c.from+1)continue;
      hits.add(c.from);
      parts.add(p);
    }
  }
  const edits=[];
  for(const p of parts)for(const {type,text,from,to,marks} of p.runs){
    if(type!=='text'||text!=='\u00a0'||to!==from+1||marks?.includes('mono')||
       !['~','\u00a0'].includes(s[from])||!hits.delete(from))continue;
    const insert=encodeSpaces(' ',s.slice(p.bodyFrom,from),s.slice(to,p.bodyTo));
    edits.push({from,to,insert,paperSpaces:true});
  }
  if(edits.length)return around(m,edits);
}

export function rawContext(m,atom,item,editRaw){
  const ref=referenceAt(m.source,atom),edit=()=>editRaw(atom);
  if(ref?.kind==='cite')item('editCitation','Edit citation…','编辑文献引用…',edit);
  else if(ref?.kind==='ref')item('editReference','Edit reference…','编辑交叉引用…',edit);
  else if(ref?.kind==='label')item('editLabel','Edit label…','编辑标签…',edit);
  else if(indexEdit(m,atom)!=null)item('editIndex','Edit index entry…','编辑索引项…',edit);
  else if(isVerbatim(m,atom))item('codeBlock','Edit code…','编辑代码…',edit);
}

export function proseContext({m,layout,block,part,item,separator,menu,t,action,transact}){
  const [a,b]=bounds(m.selection);
  const spaces=tiedSpaceEdit(m,layout);
  if(spaces)item('convert-tied-spaces','Convert to ordinary spaces','将选中的不换行空格转为普通空格',()=>transact(spaces));
  if(!part?.runs||part.argument)return;
  const within=a>=part.bodyFrom&&b<=part.bodyTo;
  const field=(key,en,zh)=>item(key,en,zh,()=>action('ribbonField',key));
  if(block.type==='list'){
    separator();
    item('indent','Indent item','增加列表缩进',undefined,!changeLevel(m,false));
    item('outdent','Outdent item','减少列表缩进',undefined,!changeLevel(m,true));
    const marker=toggleMarker(m);
    if(marker)item('listMarker','Change list marker','切换列表标记',()=>transact(marker));
    if(within&&part.group?.name==='description'&&!part.depth)field('desc','Edit term…','编辑术语…');
  }else if(part===block&&['heading','paragraph'].includes(block.type)){
    separator();
    if(within){
      const styles=document.createElement('div');
      styles.setAttribute('role','group');
      styles.setAttribute('aria-label',t('Paragraph style','段落样式'));
      menu.append(styles);
      const level=block.type==='heading'?block.level:-1;
      for(const [key,n] of [['paragraph',-1],['section',1],['subsection',2],['subsubsection',3]]){
        const label='H'+n;
        item(key,n<0?'Normal':label,n<0?'正文':label,undefined,n===level||!blockStyle(m,key),styles);
      }
    }
    if(block.type==='heading'&&within){
      const marker=toggleMarker(m);
      item('headingNumber','Toggle numbering','切换标题编号',()=>transact(marker),!marker);
      if(fieldDraft(m,'short'))field('short','Short title…','短标题…');
      if(fieldDraft(m,'headingLabel'))field('headingLabel','Heading label…','标题标签…');
    }
    const indent=toggleIndent(m);
    if(indent)item('toggleIndent','Toggle first-line indent','切换首行缩进',()=>transact(indent));
    if(block.type==='paragraph'&&blockStyle(m,'itemize')){
      item('itemize','Bulleted list','项目符号列表');
      item('enumerate','Numbered list','编号列表');
    }
    if(within&&!block.container&&block.type==='paragraph'&&a===b)
      item('toc','Toggle table of contents','切换目录',()=>action('prose','toc'));
  }
  if(within&&a===b&&['heading','paragraph','list'].includes(block.type))
    item('ref','Insert reference…','插入交叉引用…',()=>action('prose','ref'));
}
