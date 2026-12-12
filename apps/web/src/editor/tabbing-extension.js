import {Extension} from '@tiptap/core';
import {lineBoxAscent} from '../typesetting/layout-geometry.js';

export const TabbingSource=Extension.create({
  name:'tabbingSource',
  addGlobalAttributes(){return [{types:['blockquote'],attributes:{
    tabbingSource:{
      default:null,
      parseHTML:element=>{
        try{return JSON.parse(element.getAttribute('data-tabbing-source'));}catch{return null;}
      },
      renderHTML:({tabbingSource})=>tabbingSource?{'data-tabbing-source':JSON.stringify(tabbingSource)}:{},
    },
    tabbingRow:{
      default:null,
      parseHTML:element=>element.hasAttribute('data-tabbing-row')?{hidden:element.hasAttribute('data-tabbing-hidden')}:null,
      renderHTML:({tabbingRow})=>tabbingRow?{'data-tabbing-row':'',
        ...(tabbingRow.hidden&&{'data-tabbing-hidden':'',contenteditable:'false'})}:{},
    },
  }}];},
});

export function tabbingRules(element,selector,zoom){
  const {rows,labelSep}=JSON.parse(element.dataset.tabbingSource);
  const range=document.createRange(),stack=[];
  const style=getComputedStyle(element),font=parseFloat(style.fontSize),baseline=parseFloat(style.lineHeight);
  const width=element.getBoundingClientRect().width/zoom;
  const dimension=length=>length?(length.px??((length.em??0)*font+(length.line??0)*width)):0;
  const sep=labelSep?dimension(labelSep):.5*font;
  let tabs=[0];
  const rules=[];
  for(const [index,row] of rows.entries()){
    const fields=[...element.children[index].children],positions=[];
    const sizes=fields.map(field=>{
      range.selectNodeContents(field);
      return range.getBoundingClientRect().width/zoom;
    });
    let current=row.margin,x=tabs[current],fieldStart=x,firstField=0,rightAligned=false;
    for(const step of row.operations){
      if(step.field!==undefined){
        positions[step.field]=x;
        x+=sizes[step.field];
        continue;
      }
      switch(step.command){
        case 'space':x+=dimension(step.length);continue;
        case 'set':tabs[++current]=x;break;
        case 'next':x=tabs[++current];break;
        case 'left':{
          const offset=tabs[--current]-fieldStart;
          for(let i=firstField;i<positions.length;i++)positions[i]+=offset;
          fieldStart+=offset;
          x+=offset;
          continue;
        }
        case 'push':stack.push(tabs.slice());break;
        case 'pop':tabs=stack.pop();break;
        case 'leftLabel':{
          // LaTeX moves the entire current field box to the left of the tab.
          const offset=fieldStart-x-sep;
          for(let i=firstField;i<positions.length;i++)positions[i]+=offset;
          x=fieldStart;
          break;
        }
        case 'rightLabel':rightAligned=true;break;
      }
      fieldStart=x;
      firstField=positions.length;
    }
    if(row.hidden)continue;
    if(rightAligned)
      for(let i=firstField;i<positions.length;i++)positions[i]+=width-x;
    const target=selector+' > [data-tabbing-row]:nth-child('+(index+1)+')';
    rules.push(target+'{--tabbing-row-height:'+Math.max(0,baseline+dimension(row.after))+'px}');
    for(const [i,at] of positions.entries()){
      const top=.7*baseline-lineBoxAscent(fields[i]);
      if(Number.isFinite(at))rules.push(target+' > p:nth-child('+(i+1)+'){left:'+at+'px;top:'+top+'px}');
    }
  }
  return rules;
}
