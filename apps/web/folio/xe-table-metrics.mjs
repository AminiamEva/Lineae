import {SP_PER_BP} from '../src/typesetting/rtex/page-pixels.mjs';

// Optional suffix for the opening marker of a tabular cell. In a p column
// \linewidth has already been narrowed to the cell's own paragraph width.
export const cellProbe=String.raw`C\number\columnwidth P\number\tabcolsep R\number\arrayrulewidth U\number\ht\csname @arstrutbox\endcsname V\number\dp\csname @arstrutbox\endcsname`;
export const markerPattern=String.raw`Lnx(\d+)([AB])H(\d+)D(\d+)F(\d+)W(\d+)(?:C(-?\d+)P(-?\d+)R(-?\d+)U(-?\d+)V(-?\d+))?`;

export function cellMetrics(token,sx=1,sy=1){
  if(token[7]===undefined)return;
  const [column,padding,rule,up,down]=token.slice(7).map(n=>Number(n)/SP_PER_BP);
  if(!(column>0&&padding>=0&&rule>=0&&up>0&&down>=0&&Number.isFinite(column+padding+rule+up+down)))return;
  return {column:column*sx,padding:padding*sx,rule:rule*sx,up:up*sy,down:down*sy};
}
