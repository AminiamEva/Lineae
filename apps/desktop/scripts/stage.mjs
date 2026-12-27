import { cpSync, mkdirSync, rmSync } from 'node:fs';
import {execFileSync} from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = dirname(dirname(fileURLToPath(import.meta.url)));
const web = join(desktop, '..', 'web');
const dist = join(desktop, 'dist');
execFileSync(process.execPath,[join(desktop,'..','..','scripts','build-folio.mjs')],{cwd:join(desktop,'..','..'),stdio:'inherit'});
execFileSync(process.execPath,[join(desktop,'scripts','stage-rtex.mjs')],{stdio:'inherit'});
execFileSync(process.execPath,[join(desktop,'..','..','scripts','install-pdfjs.mjs')],{stdio:'inherit'});
const entries = ['index.html', 'pages.css', 'source-workspace.css', 'project.css', 'editor.mjs', 'code-highlighter.mjs', 'native-tex-projection.mjs', 'assets', 'vendor'];

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
mkdirSync(join(dist,'folio'));
for(const file of ['index.html','folio.js','fonts.css','folio.css','formula.css','focus.css','find.css'])
  cpSync(join(web,'folio',file),join(dist,'folio',file));
for (const entry of entries) {
  cpSync(join(web, entry), join(dist, entry), {
    recursive: true,
    filter: path => path !== join(web, 'assets', 'templates'),
  });
}

const templates = join(desktop, 'src-tauri', 'resources', 'templates');
rmSync(templates, {recursive: true, force: true});
cpSync(join(web, 'templates'), templates, {recursive: true});
cpSync(join(web, 'assets', 'templates'), join(templates, 'covers'), {recursive: true});
