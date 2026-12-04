const dimensions=new Set(['width','leftmargin','rightmargin','innermargin','outermargin',
  'skipabove','skipbelow','innertopmargin','innerbottommargin','splittopskip','splitbottomskip']);
const flags=new Set(['nobreak','twosidemode','footnoteinside']);

export function fullwidthOptions(source=''){
  const options={};
  for(const assignment of source.split(',').map(part=>part.trim()).filter(Boolean)){
    const [name,...rest]=assignment.split('=');
    const key=name.trim(), value=rest.join('=').trim();
    if(flags.has(key)&&(!value||/^(?:true|false)$/.test(value)))options[key]=value!=='false';
    else if(dimensions.has(key)&&(
      key==='width'&&/^\\linewidth$/.test(value) ||
      /^-?(?:\d*\.?\d+)\s*(?:pt|bp|in|pc|mm|cm|em|ex)$/.test(value) || value==='0'
    ))options[key]=value;
    else return null;
  }
  return options;
}
