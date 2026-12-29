import {indentStroke,markCenter} from '../src/editor/paragraph-marks.mjs';

// Decorations participate in the same clip and transformation as the ink.
// The parser may keep braces or a comment after the last visible stop.
export function drawMarks(ctx,line,{first,last,column,size,source}){
  const {part,block,cells}=line;
  if(!part.runs||block.type==='table')return;
  ctx.save();
  ctx.strokeStyle=ctx.fillStyle='#929895';ctx.lineWidth=1;
  const y=markCenter(line.base,size);
  for(const c of cells){
    if(c.atom)continue;
    if(c.hard){
      ctx.font=size+'px "Segoe UI Symbol",sans-serif';
      ctx.fillText('↵',c.x+2,line.base);
      continue;
    }
    if(c.width<1||c.text!==' '&&c.text!=='\u00a0'&&c.text!=='\t')continue;
    const x=c.x+c.width/2;
    ctx.beginPath();
    if(c.glue||c.text==='\t'||source[c.from]==='\t'){
      const right=c.x+c.width-1,d=Math.min(3,c.width*.35);
      ctx.moveTo(c.x+1,y);ctx.lineTo(right,y);
      ctx.moveTo(right-d,y-d);ctx.lineTo(right,y);ctx.lineTo(right-d,y+d);ctx.stroke();
    }else{
      ctx.arc(x,y,Math.min(2,Math.max(.8,size*.065)),0,Math.PI*2);
      if(c.text==='\u00a0')ctx.stroke();
      else ctx.fill();
    }
  }
  if(first&&Number.isFinite(column)){
    const label=block.type==='heading'?'H'+block.level:
      block.type==='list'?(part.ordered?'E':'L')+(part.depth+1):'';
    if(label){
      ctx.textAlign='right';ctx.font=Math.min(10,size*.7)+'px "Segoe UI",sans-serif';
      // A native list number can hang to the left of the text column.
      const edge=Math.min(column,line.markerLeft??column);
      ctx.fillText(label,edge-7,y+3);ctx.textAlign='left';
    }else if(block.type==='paragraph'&&!block.wrapper){
      const path=indentStroke(column,line.stops[0].x,y);
      if(path)ctx.stroke(new Path2D(path));
    }
  }
  if(last&&block.type!=='heading'){
    ctx.font=size+'px "Segoe UI",sans-serif';
    ctx.fillText('¶',line.stops.at(-1).x+3,line.base);
  }
  ctx.restore();
}
