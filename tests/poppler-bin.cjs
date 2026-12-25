const {execFileSync} = require('node:child_process');
const {existsSync, readdirSync} = require('node:fs');
const {homedir} = require('node:os');
const {delimiter, dirname, join} = require('node:path');

const exe = name => process.platform === 'win32' ? name + '.exe' : name;

function texBin() {
  try {
    return execFileSync('kpsewhich', ['--var-value', 'SELFAUTOLOC'], {encoding: 'utf8'}).trim() || null;
  } catch {
    return null;
  }
}

function commandOutput(command, args) {
  try {
    return execFileSync(command, args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
  } catch (error) {
    return String(error.stdout ?? '') + String(error.stderr ?? '');
  }
}

function supportsBbox(binary) {
  return /(?:^|\s)-bbox(?:-layout)?\b/.test(commandOutput(binary, ['-h']));
}

function hasCjkEncodings(binary) {
  const info = join(dirname(binary), exe('pdfinfo'));
  const listing = commandOutput(existsSync(info) ? info : 'pdfinfo', ['-listenc']);
  return /\bGBK\b/.test(listing);
}

function extraBins() {
  const dirs = [];
  const add = dir => {
    if (dir && existsSync(dir) && !dirs.includes(dir)) dirs.push(dir);
  };
  add(process.env.LINEAE_POPPLER_BIN);
  const local = process.env.LOCALAPPDATA;
  if (local) {
    const programs = join(local, 'Programs');
    if (existsSync(programs)) {
      for (const name of readdirSync(programs)) {
        if (!/^poppler/i.test(name)) continue;
        add(join(programs, name, 'Library', 'bin'));
        add(join(programs, name, 'bin'));
      }
    }
  }
  add(join(homedir(), 'scoop', 'apps', 'poppler', 'current', 'bin'));
  add(join(homedir(), 'scoop', 'apps', 'poppler', 'current', 'Library', 'bin'));
  return dirs;
}

function candidates(name) {
  const found = [];
  const add = path => {
    if (path && existsSync(path) && !found.includes(path)) found.push(path);
  };
  add(process.env.LINEAE_PDFTOTEXT && name === 'pdftotext' ? process.env.LINEAE_PDFTOTEXT : null);
  for (const dir of extraBins()) add(join(dir, exe(name)));
  for (const dir of (process.env.PATH ?? '').split(delimiter)) add(dir ? join(dir, exe(name)) : null);
  const bin = texBin();
  if (bin) add(join(bin, exe(name)));
  return found;
}

function popplerBinary(name = 'pdftotext') {
  const found = candidates(name);
  const usable = name === 'pdftotext' ? found.filter(supportsBbox) : found;
  return usable.find(hasCjkEncodings) || usable[0] || found[0] || name;
}

module.exports = {popplerBinary, pdftotextBinary: () => popplerBinary('pdftotext')};
