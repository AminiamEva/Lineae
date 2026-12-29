import {imageWidthPattern,parseGraphicsOptions,serializeGraphicsCommand} from '../latex/images.mjs';

// Reuse Lineae's token-aware graphicx writer. A figure may contain a
// caption, a label and comments outside the command; none are regenerated.
export function graphicEdit(m,node,changes){
  if(node?.type!=='image'||!changes||typeof changes!=='object')return;
  const {commandFrom:from,commandTo:to}=node;
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<node.from||to>node.to)return;
  const entries=Object.entries(changes);
  if(!entries.length)return;
  for(const [key,value] of entries){
    switch(key){
      case 'width':case 'height':
        if(value!==null&&(typeof value!=='string'||!imageWidthPattern.test(value)||
           Number.parseFloat(value)<=0))return;
        break;
      case 'scale':
        if(value!==null&&(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)||!(+value>0&&+value<=2)))return;
        break;
      case 'keepAspect':if(typeof value!=='boolean')return;break;
      default:return;
    }
  }
  const command=m.source.slice(from,to);
  const insert=serializeGraphicsCommand(command,changes);
  if(!insert||insert===command)return;
  const end=node.to+insert.length-(to-from);
  return {edits:[{from,to,insert}],next:{anchor:node.from,head:end}};
}

// The selection is in source coordinates. It remains valid while a new
// page is in flight. Never recover an image by filename alone.
export function selectedGraphic(m,block){
  const {anchor,head}=m.selection;
  if(block?.type!=='image'||Math.min(anchor,head)!==block.from||Math.max(anchor,head)!==block.to)return;
  return block;
}

export function graphicValues(source,node){
  const {optionsFrom:a,optionsTo:b}=node;
  const {width,height,scale,keepAspect}=parseGraphicsOptions(a==null?'':source.slice(a,b));
  return {path:node.path,width,height,scale,keepAspect};
}
