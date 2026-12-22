import {plotCoordinates} from '../../latex/module-object-fields.mjs';
import {t} from './i18n.mjs';

function plot(context,series,width,height){
  const samples=series.flat();
  if(!samples.length)return;
  const limits=samples.reduce(([xmin,xmax,ymin,ymax],[x,y])=>
    [Math.min(xmin,x),Math.max(xmax,x),Math.min(ymin,y),Math.max(ymax,y)],
  [Infinity,-Infinity,Infinity,-Infinity]);
  const [xmin,xmax,ymin,ymax]=limits;
  if(!Number.isFinite(xmax-xmin)||!Number.isFinite(ymax-ymin))return;
  const left=22,top=14,right=width-left,bottom=height-top;
  const sx=x=>xmax===xmin?(left+right)/2:left+(x-xmin)/(xmax-xmin)*(right-left);
  const sy=y=>ymax===ymin?(top+bottom)/2:bottom-(y-ymin)/(ymax-ymin)*(bottom-top);
  context.strokeStyle=context.fillStyle;
  context.beginPath();
  context.moveTo(left,top);
  context.lineTo(left,bottom);
  context.lineTo(right,bottom);
  context.stroke();
  context.lineWidth=1.5;
  for(const [index,points] of series.entries()){
    context.setLineDash(index%2?[4,2]:[]);
    context.beginPath();
    for(const [i,[x,y]] of points.entries()){
      if(i)context.lineTo(sx(x),sy(y));
      else context.moveTo(sx(x),sy(y));
    }
    context.stroke();
    for(const [x,y] of points){
      context.beginPath();
      context.arc(sx(x),sy(y),2.25,0,Math.PI*2);
      context.fill();
    }
  }
}

function molecule(context,atoms,bonds,width,height){
  if(!atoms.length)return;
  const depths=[],byDepth=new Map();
  for(const {atom,parent} of atoms){
    const depth=parent===null?0:depths[parent]+1;
    depths[atom]=depth;
    if(!byDepth.has(depth))byDepth.set(depth,[]);
    byDepth.get(depth).push(atom);
  }
  const places=depths.map((depth,atom)=>{
    const level=byDepth.get(depth);
    return [28+depth*(width-56)/Math.max(1,byDepth.size-1),(level.indexOf(atom)+1)*height/(level.length+1)];
  });
  context.textAlign='center';
  context.textBaseline='middle';
  context.font='14px system-ui';
  context.strokeStyle=context.fillStyle;
  context.lineWidth=1.4;
  const labels=atoms.map(atom=>atom.value.slice(0,24));
  for(const {atom,parent} of atoms){
    if(parent===null)continue;
    const [x,y]=places[parent],[u,v]=places[atom],run=u-x,rise=v-y,dist=Math.hypot(run,rise);
    if(!dist)continue;
    const dx=run/dist,dy=rise/dist;
    const left=Math.min(dist/2,context.measureText(labels[parent]).width*.55+4);
    const right=Math.min(dist/2,context.measureText(labels[atom]).width*.55+4);
    const bond=bonds.get(atom);
    for(const offset of bond==='='?[-2,2]:bond==='~'?[-3.5,0,3.5]:[0]){
      context.beginPath();
      context.moveTo(x+left*dx-offset*dy,y+left*dy+offset*dx);
      context.lineTo(u-right*dx-offset*dy,v-right*dy+offset*dx);
      context.stroke();
    }
  }
  for(const [atom,label] of labels.entries())context.fillText(label,...places[atom]);
}

export function appendObjectPreview(form,fields,inputs){
  const series=[],atoms=[],bonds=[];
  for(const [index,field] of fields.entries()){
    if(field.coordinates)series.push(inputs[index]);
    if(field.molecule)atoms.push({...field.molecule,input:inputs[index]});
    if(field.bond!==undefined)bonds.push([field.bond,inputs[index]]);
  }
  if(!series.length&&!atoms.length)return;
  const canvas=document.createElement('canvas');
  canvas.className='module-object-preview';
  canvas.width=540;
  canvas.height=series.length?145:100;
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',series.length?t('数据预览','Data preview'):t('分子连接预览','Molecular connectivity preview'));
  form.append(canvas);
  const draw=()=>{
    const context=canvas.getContext('2d');
    if(!context)return;
    const {width,height}=canvas;
    context.clearRect(0,0,width,height);
    context.setLineDash([]);
    context.fillStyle=getComputedStyle(canvas).color;
    if(series.length){
      const lists=series.map(input=>plotCoordinates(input.value));
      if(lists.every(Boolean))plot(context,lists,width,height);
    }else molecule(context,atoms.map(({input,...atom})=>({...atom,value:input.value})),
      new Map(bonds.map(([atom,input])=>[atom,input.value])),width,height);
  };
  for(const input of [...series,...atoms.map(atom=>atom.input),...bonds.map(([,input])=>input)])input.addEventListener('input',draw);
  queueMicrotask(()=>{if(canvas.isConnected)draw();});
}
