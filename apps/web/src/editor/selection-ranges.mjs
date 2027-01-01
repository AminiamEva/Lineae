export function mergeRanges(ranges) {
  const merged = [];
  for (const range of ranges.filter(({from,to})=>from<to).sort((a,b)=>a.from-b.from)) {
    const last=merged.at(-1);
    if (last && range.from<=last.to) last.to=Math.max(last.to,range.to);
    else merged.push({...range});
  }
  return merged;
}
