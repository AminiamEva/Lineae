// Development-only, one in-memory document per loopback server. The server
// serializes commits. Stale writers transform their changes on the client.
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {ChangeSet, Text} from '@codemirror/state';

const limit = 2 * 1024 * 1024;

export async function createRoom(path) {
  const token = randomBytes(32).toString('hex');
  const source = path ? new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(await readFile(path))
    : '\\documentclass{article}\n\\begin{document}\nHello Lineae.\n\\end{document}\n';
  const endings = new Set(source.match(/\r\n?|\n/g));
  if (endings.size > 1 || endings.has('\r') || source.length > limit || source.includes('\0'))
    throw Error('Use a UTF-8 .tex document with uniform LF or CRLF endings, at most 2 Mi characters.');
  const eol = endings.has('\r\n') ? '\r\n' : '\n';
  let doc = Text.of(source.split(eol)), version = 0, bytes = 0;
  const log = [], readers = new Set();
  function reply(res, base) {
    if (base < version - log.length) return res.writeHead(409).end();
    res.end(JSON.stringify({version, updates:log.slice(base + log.length - version).map(entry=>entry.change)}));
  }
  async function handle(req,res) {
    const host = '127.0.0.1:' + req.socket.localPort;
    if (req.method !== 'POST' || req.headers.host !== host || req.headers.origin !== 'http://' + host ||
        req.headers.authorization !== 'Bearer ' + token) return res.writeHead(403).end();
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json');
    let data;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > limit * 4) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (data?.join === true) return res.end(JSON.stringify({
        version, source:doc.sliceString(0,doc.length,eol), name:path ? basename(path) : 'shared.tex',
      }));
      const base = data.version;
      if (!Number.isSafeInteger(base) || base < 0 || base > version) throw Error();
      if (base < version) return reply(res,base);
      if (data.change !== undefined) {
        const change = ChangeSet.fromJSON(data.change);
        if (change.empty || change.length !== doc.length || change.newLength > limit) throw Error();
        const next = change.apply(doc);
        if (/[\r\0]/.test(next.toString())) throw Error();
        doc = next;
        log.push({change:change.toJSON(),size});
        bytes += size;
        while (log.length > 2048 || bytes > limit * 4) bytes -= log.shift().size;
        version++;
        res.end(JSON.stringify({version,accepted:true}));
        for (const wake of readers) wake();
        return;
      }
      if (readers.size >= 32) return res.writeHead(429).end();
      // A read wakes on the next commit. End idle requests before proxy timeouts.
      const wake = () => { cleanup(); reply(res,base); };
      const timer = setTimeout(wake,25000);
      function cleanup(){clearTimeout(timer);readers.delete(wake);}
      readers.add(wake);
      res.once('close',cleanup);
    } catch {
      res.writeHead(400).end();
    }
  }
  return {fragment:'#collab='+token, handle};
}
