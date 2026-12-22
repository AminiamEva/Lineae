function lineNumber(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

const badBox = /^(Overfull|Underfull) \\([hv])box\b/i;
const warning = /^(?:LaTeX(?: Font)?|Package \S+|Class \S+|Module \S+) Warning\b/i;
const failedTool = /^background pass:|\b(?:timed out|was killed|permission denied|command not found)\b/i;
const contextLine = text => lineNumber(/^l\.(\d+)\b/m.exec(text)?.[1]);

// rtex normally supplies a structured item. A failed background run can
// instead put the entire TeX transcript into the item's message.
function extractMessages(item) {
  const entries = [];
  let current;
  for (const text of item.message.split(/\r?\n/)) {
    const location = /^(.+\.[\w-]+):(\d+):\s*(.+)$/.exec(text);
    const message = location?.[3] ?? text.replace(/^!\s*/, '');
    let severity;
    if (badBox.test(message)) severity = 'badbox';
    else if (warning.test(message)) severity = 'warning';
    else if (location || text.startsWith('!') || /^(?:LaTeX|Package \S+|Class \S+) Error:/.test(message))
      severity = 'error';
    if (severity) {
      // A missing input file often has no location until the emergency stop.
      if (current?.severity === 'error' && /^(?:Emergency stop\.|==>\s*Fatal error)/.test(message)) {
        current.file ??= location?.[1];
        current.line ??= lineNumber(location?.[2]);
      } else {
        current = {severity, message, file:location?.[1], line:lineNumber(location?.[2]), raw:[]};
        entries.push(current);
      }
    }
    if (!current) continue;
    current.raw.push(text);
    current.line ??= contextLine(text);
    if (current.severity === 'warning' && /^\(\S+\)\s+/.test(text))
      current.message += ' ' + text.replace(/^\(\S+\)\s+/, '');
  }
  if (!entries.length || (item.message.startsWith('background pass:') && !entries.some(entry => entry.severity === 'error'))) {
    const message = item.message.trim().split(/\r?\n/, 1)[0];
    const severity = ['warning','info','badbox','build'].includes(item.severity) ? item.severity : 'error';
    entries.unshift({message, line:contextLine(item.message), severity:failedTool.test(message) ? 'build' : severity});
  }
  return entries;
}

function chineseMessage(message) {
  const box = badBox.exec(message);
  if (box) {
    const direction = box[2].toLowerCase() === 'h' ? '水平' : '垂直';
    const amount = /\(([\d.]+pt)\b/.exec(message)?.[1];
    return direction + (box[1].toLowerCase() === 'overfull' ? '内容溢出' : '间距过松') + (amount ? ' ' + amount : '');
  }
  const missing = /File [\x60'"](.+?)['"] not found/.exec(message);
  if (missing) return '找不到文件 ' + missing[1];
  const reference = /(Reference|Citation) [\x60'](.+?)'.*undefined/i.exec(message);
  if (reference) return (reference[1].toLowerCase() === 'citation' ? '未定义的文献引用 ' : '未定义的交叉引用 ') + reference[2];
  if (/Undefined control sequence/.test(message)) return '未定义的命令，请检查拼写和所需宏包';
  if (/Missing \$ inserted/.test(message)) return '缺少数学模式分隔符，请检查 $、_ 和 ^';
  if (/Missing \} inserted/.test(message)) return '缺少右花括号 }';
  if (/\\begin\{.+\}.*ended by \\end\{.+\}/.test(message)) return '环境的起始与结束标记不匹配';
  if (/timed out/i.test(message)) return '编译超时';
  if (/permission denied/i.test(message)) return '没有权限访问编译所需的文件或程序';
  if (/was killed/i.test(message)) return '编译进程被终止';
}

export function compileDiagnostics(items, {mainFile='main.tex', tool='LuaLaTeX', build=false}={}) {
  const diagnostics = [];
  const seen = new Set();
  let hasReference = false;
  for (const value of items) {
    const item = typeof value === 'string' ? {message:value} : value;
    if (!item?.message?.trim()) continue;
    const entries = build ? [{severity:'build', message:item.message.split(/\r?\n/, 1)[0]}] : extractMessages(item);
    for (const entry of entries) {
      const {message, severity} = entry;
      const detail = [entries.length === 1 || !entry.raw ? item.message : entry.raw.join('\n'),
        item.context, item.diagnosticTail].filter(Boolean).join('\n');
      const range = /(?:on input line|at lines?) (\d+)(?:--(\d+))?/.exec(message);
      const line = severity === 'build' ? undefined : entry.line ?? lineNumber(item.line) ??
        contextLine(item.context) ?? lineNumber(range?.[1]);
      const endLine = lineNumber(range?.[2]);
      // An unknown main file (e.g. several possible inputs) is not a jump target.
      const file = severity === 'build' ? undefined :
        (entry.file || item.file || (line ? mainFile : null))?.replaceAll('\\', '/').replace(/^\.\//, '');
      const key = JSON.stringify([severity, file, line, message, item.context || null]);
      if (seen.has(key)) continue;
      seen.add(key);
      if (severity === 'warning' && /(?:Reference|Citation) .+undefined/i.test(message)) hasReference = true;
      const command = /Undefined control sequence/.test(message)
        ? /^l\.\d+\s+.*?(\\[A-Za-z@]+)[ \t]*$/m.exec(item.context)?.[1] : undefined;
      diagnostics.push({severity, tool, file, line, endLine:endLine > line ? endLine : undefined,
        message, messageZh:chineseMessage(message), command, detail});
    }
  }
  return hasReference ? diagnostics.filter(entry => !/^(?:LaTeX Warning: )?There were undefined references\.$/.test(entry.message)) : diagnostics;
}
