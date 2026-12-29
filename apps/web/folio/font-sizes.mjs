export const fontSizes=[8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72];
export function blockSizeName(block){
  return block?.type==='heading'?['huge','Large','large','normalsize','normalsize'][block.level]:'normalsize';
}
