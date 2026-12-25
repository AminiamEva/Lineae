import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {popplerBinary} from '../../poppler-bin.mjs';

export function withXeLaTeXOracle(verify) {
  const cwd = mkdtempSync(join(tmpdir(), 'lineae-xe-3f-'));
  const command = (program, args) => {
    const result = spawnSync(program, args, {
      cwd, encoding: 'utf8', timeout: 30000, maxBuffer: 4 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    return result;
  };
  try {
    verify({
      compile(name, source) {
        writeFileSync(join(cwd, name + '.tex'), source);
        const result = command('xelatex', [
          '-no-shell-escape', '-halt-on-error', '-interaction=nonstopmode', name + '.tex',
        ]);
        const {status, stdout} = result;
        return {status, stdout, log: readFileSync(join(cwd, name + '.log'), 'utf8')};
      },
      fonts: name => command(popplerBinary('pdffonts'), [name + '.pdf']),
      bounds: name => command(popplerBinary('pdftotext'), ['-bbox-layout', '-enc', 'UTF-8', name + '.pdf', '-']),
      outlines: name => command('pdftocairo', ['-svg', '-f', '1', '-l', '1', name + '.pdf', '-']),
    });
  } finally {
    rmSync(cwd, {recursive: true, force: true});
  }
}
