import {columnModel} from '../latex/table-spans.mjs';
import {inside} from './model.mjs';

// The source editor owns complex rule sequences (partial, doubled or
// mixed dividers). Do not rebuild their column preamble from UI defaults.
function simpleColumns(block){
  if(block.spanned||block.repeated||!block.columnRanges.length)return;
  const model=columnModel(block.columns);
  if(!model?.formats||model.boundaries.some(b=>b.rules>1))return;
  return model.boundaries.map(b=>!!b.rules);
}
export function ruleState(source,block){
  const flags=simpleColumns(block);
  const state={};
  if(flags){
    state.leftRule=flags[0];
    state.rightRule=flags.at(-1);
    const middle=flags.slice(1,-1);
    if(middle.length&&middle.every(f=>f===middle[0]))state.middleVerticalRule=middle[0];
  }
  const count=block.rows.length;
  const single=i=>(block.dividers[i]?.length??0)<=1;
  if(!block.spanned&&!/\\(?:cline|cmidrule|specialrule|hhline)\b/.test(source.slice(block.bodyFrom,block.bodyTo))){
    if(single(0))state.topRule=!!block.rules[0];
    if(single(count))state.bottomRule=!!block.rules[count];
    const interior=Array.from({length:count-1},(_,i)=>i+1);
    if(interior.length&&interior.every(single)){
      const active=interior.filter(i=>block.rules[i]);
      if(!active.length)state.midRuleMode='none';
      else if(active.length===1&&active[0]===1)state.midRuleMode='first';
      else if(active.length===interior.length)state.midRuleMode='all';
    }
  }
  if(block.float==='table')state.arrayStretch=String(block.arraystretch??1);
  return state;
}

export function changeRule(m,key,value){
  const {block,part}=inside(m.doc,m.selection.head);
  if(block?.type!=='table'||!part||part===block.caption)return;
  const state=ruleState(m.source,block),prior=state[key];
  if(prior==null||typeof prior!==typeof value||prior===value)return;
  const edits=[],n=block.rows.length,nl=m.eol;
  if(key==='arrayStretch'){
    if(!/^\d*\.?\d+$/.test(value)||+value<.5||+value>3)return;
    if(block.stretchRange)edits.push({...block.stretchRange,insert:value});
    else{
      const from=block.gridFrom;
      if(from==null)return;
      edits.push({from,to:from,insert:'\\renewcommand{\\arraystretch}{'+value+'}'+nl});
    }
  }else if(['leftRule','rightRule','middleVerticalRule'].includes(key)){
    const specs=block.columnRanges;
    const indices=key==='leftRule'?[0]:key==='rightRule'?[specs.length]:
      specs.slice(1).map((_,i)=>i+1);
    for(const i of indices){
      const from=i?specs[i-1].to:block.columnFrom;
      const to=specs[i]?.prefixFrom??specs[i]?.from??block.columnTo;
      const gap=m.source.slice(from,to);
      if(!/^[|\s]*$/.test(gap))return;
      if(value)edits.push({from,to:from,insert:'|'});
      else{
        const pos=from+gap.indexOf('|');
        if(pos<from)return;
        edits.push({from:pos,to:pos+1,insert:''});
      }
    }
  }else{
    if(key==='midRuleMode'&&!['all','first','none'].includes(value))return;
    const indices=key==='topRule'?[0]:key==='bottomRule'?[n]:key==='midRuleMode'?
      Array.from({length:n-1},(_,i)=>i+1):[];
    for(const i of indices){
      const enabled=key==='midRuleMode'?value==='all'||value==='first'&&i===1:value;
      if(enabled===!!block.rules[i])continue;
      if(enabled){
        const prev=block.rowRanges[i-1],from=prev?.to??block.bodyFrom;
        const prefix=prev&&prev.to===prev.bodyTo?' \\\\':'';
        const rule=i===0?'toprule':i===n?'bottomrule':'midrule';
        edits.push({from,to:from,insert:prefix+nl+'\\'+rule+nl});
      }else{
        const range=block.dividers[i]?.[0];
        if(!range||m.source.slice(range.from,range.to)!=='\\'+block.rules[i])return;
        edits.push({...range,insert:''});
      }
    }
  }
  if(!edits.length)return;
  const shift=pos=>edits.reduce((at,e)=>e.to<=pos?at+e.insert.length-e.to+e.from:at,pos);
  return {edits,next:{anchor:shift(m.selection.anchor),head:shift(m.selection.head)}};
}
