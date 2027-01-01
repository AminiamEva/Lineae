const fields=['CaptionEnabled','CaptionInput','LeftRule','RightRule','MiddleVerticalRule','VerticalFirstRow',
  'TopRule','BottomRule','MidRule','RuleWidth','ArrayStretch','FontSize','Scale','FitPage'];
const structural=new Set(['左','中','右','边框','booktabs','＋ Row','＋ Column','－ Row','－ Column']);

export function tableControl(control,refs,state){
  const tools=!state.math&&state.tableTools;
  const action=control.dataset.sourceAction;
  if(tools?.fixedGrid&&structural.has(action)&&!(tools.regularSpans&&['＋ Row','－ Row'].includes(action)))
    return {key:'tableTool',disabled:true};
  if(action==='线宽')return {key:'tableRuleWidth',disabled:!tools?.style};
  if(action==='merge'||action==='split'){
    return {key:'tableTool',value:{field:action},disabled:!tools?.[action]};
  }
  const name=fields.find(key=>refs['table'+key]===control);
  if(!name)return;
  const field=name[0].toLowerCase()+name.slice(1);
  const checkbox=control.type==='checkbox';
  return {key:'tableTool',value:{field,value:checkbox?control.checked:control.value},
    disabled:tools?.[field]==null||field==='captionInput'&&!tools?.captionEnabled,
    displayValue:tools?.[field]??(checkbox?false:'')};
}
