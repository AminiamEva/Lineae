export const fontSizes=[8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72];
export function blockSizeName(block){
  if(block?.type!=='heading')return 'normalsize';
  if(block.level===-1){
    const cls=block.profile?.parsed?.documentClasses?.[0]?.name;
    return ['book','report','ctexbook','ctexrep'].includes(cls)?'Huge':'huge';
  }
  return ['Huge','Large','large'][block.level]??'normalsize';
}
