function lineNumber(value) {
  if(typeof value!=='number' && !(typeof value==='string' && /^\d+$/.test(value)))return;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

const badBox = /^(Overfull|Underfull) \\([hv])box\b/i;
const warning = /^(?:LaTeX(?: Font)?|Package \S+|Class \S+|Module \S+) Warning\b/i;
const referenceWarning = /^(?:LaTeX Warning: )?(?:Reference|Citation) [\x60']/i;
const failedTool = /^background pass:|\b(?:timed out|was killed|permission denied|command not found)\b/i;
const contextLine = text => lineNumber(/^[ \t]*l\.(\d+)/m.exec(text)?.[1]);

// rtex normally supplies a structured item. A failed background run can
// instead put the entire TeX transcript into the item's message.
function extractMessages(item) {
  const entries = [];
  let current;
  const lines = item.message.trim().split(/\r\n?|\n/);
  for (const text of lines) {
    // A literal citation key may itself contain a file:line: sequence.
    const location = referenceWarning.test(text) ? null : /^\s*(?:"([^"]+\.[\w-]+)"|(.+?\.[\w-]+)):(\d+):(?:\d+:)?\s*(.+)$/.exec(text);
    const file = location?.[1] ?? location?.[2];
    const line = lineNumber(location?.[3]);
    const message = location?.[4] ?? text.replace(/^!\s*/, '');
    const fatal = /^(?:Emergency stop\.|==>\s*Fatal error)/.test(message);
    let severity;
    if (badBox.test(message)) severity = 'badbox';
    else if (warning.test(message)||referenceWarning.test(message)) severity = 'warning';
    else if (/^(?:LaTeX(?: Font)?|Package \S+|Class \S+|Module \S+) Info:/.test(message)) severity = 'info';
    else if (location || text.startsWith('!') || fatal ||
        /^(?:LaTeX|Package \S+|Class \S+|Module \S+) (?:Fatal )?Error:/.test(message))
      severity = 'error';
    if (severity) {
      // Emergency stop can complete an earlier missing-file diagnostic.
      if (current?.severity === 'error' && fatal &&
          (!file || !current.file || current.file === file) &&
          (!line || !current.line || current.line === line)) {
        current.file ??= file;
        current.line ??= line;
      } else {
        current = {severity, message, file, line, raw:[]};
        entries.push(current);
      }
    } else if (current && referenceWarning.test(current.message) && current.raw.at(-1)?.length===79 &&
               !/on input line \d+\.$/.test(current.message)) {
      // Default TeX transcripts wrap hard at column 79, even inside a key.
      current.message+=text;
    } else if (current && (current.severity === 'warning' || current.severity === 'badbox') &&
        (/^\(\S+\)\s+/.test(text) || /^(?:undefined\b|(?:on input )?line[s]?\s+\d+)/.test(text.trim()) ||
          /\bat lines?$/.test(current.message) && /^\s*\d+/.test(text))) {
      current.message += ' ' + text.replace(/^\(\S+\)\s+/, '').trim();
    }
    if (!current) continue;
    current.raw.push(text);
    current.line ??= contextLine(text);
  }
  const message = lines[0];
  const failed=!referenceWarning.test(message) && failedTool.test(message);
  if (!entries.length || (failed && !entries.some(entry => entry.severity === 'error'))) {
    const severity = ['warning','info','badbox','build'].includes(item.severity) ? item.severity : 'error';
    entries.unshift({message, line:contextLine(item.message), severity:failed ? 'build' : severity});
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
  const referenceFiles = new Set();
  for (const value of items) {
    const item = typeof value === 'string' ? {message:value} : value;
    if (!item?.message?.trim()) continue;
    const entries = build ? [{severity:'build', message:item.message.trim().split(/\r\n?|\n/, 1)[0]}] : extractMessages(item);
    for (const entry of entries) {
      const {message, severity} = entry;
      const detail = [entries.length === 1 || !entry.raw ? item.message : entry.raw.join('\n'),
        item.context, item.diagnosticTail].filter(Boolean).join('\n');
      const range = referenceWarning.test(message) ? /on input line\s+(\d+)\.?$/.exec(message)
        : /(?:on input line|at lines?)\s+(\d+)(?:\s*--\s*(\d+))?/.exec(message);
      const line = severity === 'build' ? undefined : entry.line ?? lineNumber(range?.[1]) ??
        (entries.length === 1 ? lineNumber(item.line) ?? contextLine(item.context) : undefined);
      const endLine = lineNumber(range?.[2]);
      // An unknown main file (e.g. several possible inputs) is not a jump target.
      const file = severity === 'build' ? undefined :
        (entry.file || item.file || (line ? mainFile : null))?.replaceAll('\\', '/').replace(/^\.\//, '');
      const command = /Undefined control sequence/.test(message)
        ? /^[ \t]*l\.\d+\s+.*?(\\[A-Za-z@]+)[ \t]*$/m.exec(entries.length===1?detail:entry.raw?.join('\n'))?.[1] : undefined;
      const key = JSON.stringify([severity, file, line, message, command, item.context || null]);
      if (seen.has(key)) continue;
      seen.add(key);
      if (severity === 'warning' && /(?:Reference|Citation) .+undefined/i.test(message)) referenceFiles.add(file ?? mainFile);
      diagnostics.push({severity, tool, file, line, endLine:endLine > line ? endLine : undefined,
        message, messageZh:chineseMessage(message), command, detail});
    }
  }
  return diagnostics.filter(entry => entry.severity !== 'warning' || !referenceFiles.has(entry.file ?? mainFile) ||
    !/^(?:LaTeX Warning: )?There were undefined references\.$/.test(entry.message));
}
