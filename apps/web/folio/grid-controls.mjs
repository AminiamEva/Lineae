// A rectangle is not a contiguous TeX range. Only commands that act on
// individual cells, the table, or the document itself may consume it.
const available=new Set([
  'bold','italic','mono','clear','cut','copy','paste','undo','redo',
  'tableTool','borders','booktabs','tableCaption','tableLabel','tableRuleWidth',
  'row','column','rowAbove','columnLeft','removeRow','removeColumn','hline','deleteTable',
  'leftCell','centerCell','rightCell','flushleft','center','flushright',
  'mode','paper','split','source','find','locate','zoom','in','out','fit','linked','marks',
  'new','open','save','save-as','tex','zip','pdf','language','settings','pageSetup',
  'typesetter','ctex','cjk','furniture','module','menu',
]);
export const gridControl=key=>available.has(key);
