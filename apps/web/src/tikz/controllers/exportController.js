// Pure TikZ export (testable in Node).
export const PX_PER_CM = 37.7952755906;

export function exportTikz(items, { environment = [], ctikzset = [], origin = null } = {}) {
  const flatten=items=>items.flatMap(item=>item.kind==='group'?flatten(item.items):[item]);
  items=flatten(items);
  const active=new Set(items);
  const xs = items.flatMap(item => {
    if (item.kind === 'wire') return item.pts.map(point => point.x);
    if (item.kind === 'path') return [item.start?.x ?? item.x, item.end?.x ?? item.x].filter(Number.isFinite);
    if (item.bbox) { const box = item.bbox(); return [box.x, box.x + box.w]; }
    return [item.x];
  }).filter(Number.isFinite);
  const ys = items.flatMap(item => {
    if (item.kind === 'wire') return item.pts.map(point => point.y);
    if (item.kind === 'path') return [item.start?.y ?? item.y, item.end?.y ?? item.y].filter(Number.isFinite);
    if (item.bbox) { const box = item.bbox(); return [box.y, box.y + box.h]; }
    return [item.y];
  }).filter(Number.isFinite);
  // Imported drawings supply their original origin. New drawings use the content bounds.
  const minX = origin?.x ?? (xs.length ? Math.min(...xs) : 0);
  const minY = origin?.y ?? (ys.length ? Math.min(...ys) : 0);
  // TikZ coordinates are centimetres.  Do not bake the export width into
  // every coordinate: circuitikz components keep their own physical size
  // (bipoles/length, transistor dimensions, etc.), and the surrounding
  // resizebox is what maps the finished drawing onto the text width.
  const X = x => rnd((x - minX) / PX_PER_CM);
  const Y = y => rnd((minY - y) / PX_PER_CM);
  // name terminals that wires attach to, emit \\coordinate once each
  const names = new Map(); const coords = [];
  const nameOf = ref => {
    if(!active.has(ref.comp)||!ref.comp.terminals?.()[ref.ti])return null;
    const key = ref.comp.uid + '_' + ref.ti;
    if (!names.has(key)) {
      names.set(key, 't' + key);
      const ts = ref.comp.terminals();
      coords.push(`\\coordinate (t${key}) at (${X(ref.comp.x + ts[ref.ti].dx)},${Y(ref.comp.y + ts[ref.ti].dy)});`);
    }
    return names.get(key);
  };
  const lines = [];
  for (const i of items) {
    if (i.kind === 'wire') lines.push(i.toTikZ(X, Y, i.endA && nameOf(i.endA), i.endB && nameOf(i.endB)));
    else lines.push(i.toTikZ(X, Y));
  }
  lines.unshift(...coords);
  const env = environment.length ? `[${environment.join(', ')}]` : '';
  const preamble = ctikzset.map(entry => `\\ctikzset{${entry}}`).join('\n');
  return `${preamble ? preamble + '\n' : ''}\\begin{tikzpicture}${env}\n${lines.join('\n')}\n\\end{tikzpicture}`;
}
function rnd(v) { return (Math.round(v * 1000) / 1000).toString(); }
