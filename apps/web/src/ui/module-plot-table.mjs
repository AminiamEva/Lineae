import {coordinateEntries} from '../../latex/module-object-fields.mjs';
import {button,element,input} from './module-controls.mjs';

export function plotTable(source){
  const entries=coordinateEntries(source);
  const root=element('div','module-plot-table'),hidden=element('input');
  hidden.type='hidden';
  hidden.value=source;
  const table=element('table','module-data-table');
  const heading=element('tr');
  heading.append(element('th','','x'),element('th','','y'),element('th'));
  const thead=element('thead');
  thead.append(heading);
  const body=element('tbody');
  table.append(thead,body);
  const viewport=element('div','module-coordinate-scroll');
  viewport.append(table);
  root.append(viewport);
  const rows=[];
  const add=button(['添加点','Add point'],()=>append(null,true),{glyph:'add',quiet:true});
  function read(){
    const changes=[],added=[];
    const owned=new Map(rows.filter(row=>row.entry).map(row=>[row.entry,row]));
    for(const entry of entries){
      const row=owned.get(entry);
      if(!row){changes.push({from:entry.from,to:entry.to,insert:''});continue;}
      row.fields.forEach(({control},index)=>{
        const [from,to]=entry.ranges[index];
        if(control.value!==entry.values[index])changes.push({from,to,insert:control.value.trim()});
      });
    }
    for(const row of rows.filter(row=>!row.entry))added.push('('+row.fields.map(item=>item.control.value.trim()).join(', ')+')');
    let raw='',cursor=0;
    for(const change of changes){
      raw+=source.slice(cursor,change.from)+change.insert;
      cursor=change.to;
    }
    raw+=source.slice(cursor);
    const next=raw+(added.length?(raw&&!/\s$/.test(raw)?' ':'')+added.join(' '):'');
    if(!rows.every(row=>coordinateEntries('('+row.fields.map(item=>item.control.value.trim()).join(',')+')')?.length===1)||
       !coordinateEntries(next))throw new Error('group');
    return next;
  }
  function notify(){
    try{
      hidden.value=read();
      hidden.dispatchEvent(new Event('input'));
    }catch{}
  }
  function append(entry,focus=false){
    const row=element('tr');
    const fields=['x','y'].map((name,index)=>{
      const control=input(name,entry?.values[index]??'',{required:true,code:true});
      control.root.firstElementChild.classList.add('module-visually-hidden');
      control.control.inputMode='decimal';
      control.control.oninput=notify;
      const cell=element('td');
      cell.append(control.root);
      row.append(cell);
      return control;
    });
    const data={entry,fields};
    const menu=element('td'),remove=button(['删除此点','Remove point'],()=>{
      rows.splice(rows.indexOf(data),1);
      row.remove();
      notify();
      add.focus();
    },{glyph:'delete',iconOnly:true});
    menu.append(remove);
    row.append(menu);
    rows.push(data);
    body.append(row);
    if(focus)fields[0].control.focus();
  }
  for(const entry of entries)append(entry);
  root.append(add);
  return {root,control:hidden,read};
}
