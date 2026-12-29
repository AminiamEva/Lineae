import {parseEnvironmentDefinitions} from '../../latex/environment-definitions.mjs';
import {commandParameterSlots,documentCommandSignature} from '../../latex/command-signature.mjs';
import {updateCustomCommand} from '../../latex/custom-commands.mjs';
import {fieldText} from '../../latex/module-document.mjs';
import {maskOpaqueSource,sourceStructure} from '../../latex/source-structure.mjs';
import {actions,bar,button,confirmModuleChange,choiceRow,disclosure,element,empty,group,input,search,split,status,submit} from './module-controls.mjs';
import {t} from './i18n.mjs';

export function renderCommands(view,session){
  const side=element('aside'),detail=element('section','command-editor');
  const list=element('div','module-choice-list');
  let commands=[],uses=new Map(),selected,query='';
  const find=search(['搜索命令','Find a command'],value=>{query=value;draw();});
  const add=button(['定义命令','Define command'],()=>edit(null),{glyph:'add',primary:true});
  side.append(find,list);
  view.append(split(side,detail));
  function scan(){
    commands=parseEnvironmentDefinitions(session.preamble).commandDeclarations;
    uses=new Map();
    const names=new Set(commands.map(item=>'\\'+item.name));
    for(const token of sourceStructure(maskOpaqueSource(session.text),{groupMath:false})){
      if(token.kind!=='command'||token.index<session.preamble.length||!names.has(token.value))continue;
      const positions=uses.get(token.value)??[];
      positions.push(token);
      uses.set(token.value,positions);
    }
  }
  function draw(){
    const matches=commands.filter(item=>('\\'+item.name).toLowerCase().includes(query)||item.body.toLowerCase().includes(query));
    list.replaceChildren(...matches.map(record=>{
      const n=record.slots?.length??Number(record.arity[0]??0);
      const note=record.operator?t('数学运算符','Math operator'):t(n+' 个参数',n+(n===1?' argument':' arguments'));
      return choiceRow('\\'+record.name,note,()=>edit(record),{active:selected===record});
    }));
    if(!matches.length)list.append(empty(query?['没有匹配的命令。','No matching commands.']:['本文件尚无自定义命令。','No custom commands in this file.']));
  }
  function edit(record){
    selected=record;
    draw();
    detail.replaceChildren(bar(element('h3','module-record-name',record?'\\'+record.name:['定义命令','Define a command']),add));
    if(record===undefined)return;
    const slots=record?commandParameterSlots(record):null;
    if(record&&slots===null){
      detail.append(element('pre','module-source-preview',record.source),
        button(['编辑带分隔符的定义','Edit delimited definition in Source'],()=>session.jump(record.from,record.to),{quiet:true,glyph:'code'}));
      return;
    }
    const form=element('form','module-form'),feedback=status();
    const types=[['standard',['LaTeX 命令','LaTeX command']],['document',['文档命令（xparse）','Document command (xparse)']],
      ['operator',['数学运算符','Math operator']]];
    const kind=input(['形式','Form'],record?.operator?'operator':record?.signature!==undefined?'document':'standard',{options:types});
    kind.control.disabled=Boolean(record);
    const name=input(['命令名','Command name'],record?.name??'',{code:true,readOnly:Boolean(record),required:true,placeholder:'norm'});
    const count=input(['参数个数','Arguments'],record?.arity[0]??'0',{type:'number',required:true});
    count.control.min='0';
    count.control.max='9';
    const signature=input(['参数签名','Argument signature'],record?.signature??'m',
      {code:true,readOnly:!!record&&record.signatureFrom===undefined,placeholder:'O{default} m'});
    const optional=input(['首个参数的默认值','Default first argument'],record?.arity[1]??'',{code:true});
    const hasDefault=element('label','module-check');
    hasDefault.dataset.uiControl='checkbox';
    const check=element('input');
    check.type='checkbox';
    check.checked=record?.arity.length>1;
    hasDefault.append(check,element('span','',['首个参数可选','Optional first argument']));
    const limits=input(['显示公式中上下放置限标','Limits above and below in display math'],'',{type:'checkbox'});
    limits.control.checked=Boolean(record?.operator&&record.starred);
    const body=input(['定义','Replacement'],record?.body??'',{lines:5,code:true});
    const sample=element('code','module-syntax'),expanded=element('pre','module-source-preview');
    const preview=disclosure(['调用示例','Try an invocation'],sample,expanded);
    const fields=group(['参数','Parameters'],count.root,signature.root,hasDefault,optional.root);
    form.append(name.root,kind.root,fields,limits.root,body.root,preview,feedback.node);
    const jump=record?button(['定位定义','Go to definition'],()=>session.jump(record.from,record.to),{glyph:'code',quiet:true}):null;
    const remove=record?button(['删除命令','Remove command'],async()=>{
      const count=uses.get('\\'+record.name)?.length??0;
      if(count&&!await confirmModuleChange(form,feedback,t('正文仍有 '+count+' 处调用。删除定义？','This command has '+count+' uses. Remove its definition?')))return;
      write(true);
    },{glyph:'delete',quiet:true}):null;
    form.append(actions(...[remove,jump].filter(Boolean),button(['应用','Apply'],null,{primary:true,type:'submit'})));
    detail.append(form);
    if(record){
      const positions=uses.get('\\'+record.name)??[];
      if(positions.length){
        const location=element('div','module-occurrences');
        const listing=positions.map(token=>{
          const {line,excerpt}=session.location(token.index);
          return choiceRow(t('第 '+line+' 行','Line '+line),excerpt,()=>session.jump(token.index,token.end));
        });
        location.append(disclosure(t('正文调用 '+positions.length+' 处',positions.length+' uses in this file'),...listing));
        detail.append(location);
      }
    }
    function synchronize(){
      const formType=kind.control.value,standard=formType==='standard',n=Number(count.control.value)||0;
      fields.hidden=formType==='operator';
      limits.root.hidden=formType!=='operator';
      count.root.hidden=!standard;
      count.control.disabled=!standard;
      signature.root.hidden=formType!=='document';
      hasDefault.hidden=!standard||n===0;
      optional.root.hidden=hasDefault.hidden||!check.checked;
      const spec=standard?Array.from({length:Math.max(0,Math.min(9,n))},(_,index)=>index===0&&check.checked?
        {kind:'O',defaultValue:optional.control.value}:{kind:'m'}):
        formType==='document'?documentCommandSignature(signature.control.value)??[]:[];
      const values=spec.map((slot,index)=>slot.kind==='m'?String.fromCharCode(97+index):slot.defaultValue??'');
      sample.textContent='\\'+(name.control.value||'command')+spec.map((slot,index)=>slot.kind==='m'?(slot.pair?.[0]??'{')+values[index]+(slot.pair?.[1]??'}'):'').join('');
      expanded.textContent=body.control.value.replace(/##|#([1-9])/g,(value,index)=>index?values[Number(index)-1]??value:'#');
    }
    function write(remove=false){
      try{
        const opts={record,name:name.control.value,args:count.control.value,
          body:fieldText(session.text,record?.body,body.control.value,record?.bodyFrom),
          operator:kind.control.value==='operator',starred:limits.control.checked,documentCommand:!record&&kind.control.value==='document',remove};
        if(kind.control.value==='standard')opts.defaultArg=check.checked&&!hasDefault.hidden?optional.control.value:null;
        if(kind.control.value==='document'&&!signature.control.readOnly)opts.signature=fieldText(session.text,record?.signature,signature.control.value,record?.signatureFrom);
        session.apply(updateCustomCommand(session.text,opts));
        scan();
        edit(commands.find(item=>item.name===opts.name&&item.from===record?.from)??commands.find(item=>item.name===opts.name)??commands[0]);
      }catch(error){feedback.show(error);}
    }
    form.oninput=synchronize;
    form.onchange=synchronize;
    submit(form,feedback,()=>write());
    synchronize();
    if(!record)name.control.focus();
  }
  scan();
  edit(commands[0]);
}
