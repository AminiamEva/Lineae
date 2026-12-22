import {colorHex,texColor} from './colors.mjs';
import {xeLengthSp} from './geometry.mjs';
import {delimiters,group} from './tblr.mjs';

const colorKeys={
  tcolorbox:{colback:'background',colframe:'border',coltext:'text'},
  mdframed:{backgroundcolor:'background',linecolor:'border',fontcolor:'text'},
};
const lengths={boxrule:'width',linewidth:'width',arc:'radius',roundcorner:'radius'};

export function framedBoxStyle(environment,source,colors){
  const separators=delimiters(source,[','],true);
  if(!separators)return null;
  const tcolorbox=environment==='tcolorbox';
  const style=tcolorbox
    ? {background:'#F2F2F2',border:'#404040',width:.5,radius:1}
    : {background:'#FFFFFF',border:'#000000',width:.4,radius:0};
  let offset=0;
  for(const token of [...separators,{index:source.length,end:source.length}]){
    const entry=source.slice(offset,token.index).trim();
    offset=token.end;
    if(!entry)continue;
    if(tcolorbox&&entry==='breakable'||!tcolorbox&&/^nobreak(?:=(?:true|false))?$/.test(entry))continue;
    const assign=/^([A-Za-z]+)\s*=(.*)$/s.exec(entry);
    if(!assign)return null;
    const [,name,argument]=assign;
    const raw=argument.trim(),braced=group(raw,0);
    const value=braced?.end===raw.length?braced.value:raw;
    if(Object.hasOwn(colorKeys[environment],name)){
      const color=colors&&texColor(value,colors);
      if(!color)return null;
      style[colorKeys[environment][name]]=colorHex(color);
    }else if(Object.hasOwn(lengths,name)){
      if(tcolorbox!==(name==='arc'||name==='boxrule'))return null;
      const dimension=xeLengthSp(value);
      if(dimension===null||dimension<0)return null;
      style[lengths[name]]=dimension/65536;
    }else if(tcolorbox?name==='title':name==='frametitle'){
      if(/[\\{}$%#&~\r\n]/.test(value))return null;
      style.title=value;
    }else return null;
  }
  return style;
}

export function framedBoxAttributes(frame){
  const color=value=>/^#[\da-f]{6}$/i.test(value??'');
  if(!frame||!color(frame.background)||!color(frame.border)||
      !Number.isFinite(frame.width)||frame.width<0||!Number.isFinite(frame.radius)||frame.radius<0)return {};
  return {'data-environment-frame':JSON.stringify(frame),...(frame.title&&{'data-frame-title':frame.title}),
    style:'--frame-background:'+frame.background+';--frame-border:'+frame.border+
      ';--frame-width:'+frame.width+'pt;--frame-radius:'+frame.radius+'pt'+
      (color(frame.text)?';color:'+frame.text:'')};
}
