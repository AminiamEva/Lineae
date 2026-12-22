#!/usr/bin/env node
/**
 * Block 3A step 1 baseline: a real XeLaTeX compile of Chinese, English and
 * mixed samples that does not depend on any block 3A semantics. Records tool
 * versions, commands, exit codes and logs, and proves PDF text, font and
 * bounding-box extraction work for all three samples.
 *
 * Usage (from the repository root):
 *   node tests/bib/block-3a-baseline.mjs [--out=<directory>] [--keep]
 *
 * Exit codes: 0 verified, 1 failure, 2 toolchain unavailable.
 */

import { createToolchain } from './compile/lib/tools.mjs';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const OUT_ARG = process.argv.find(value => value.startsWith('--out='));
const OUT_DIR = OUT_ARG ? resolve(OUT_ARG.slice('--out='.length)) : null;
const KEEP = process.argv.includes('--keep');

const SAMPLES = [
  {
    name: 'en',
    expected: ['Baseline English', 'quick brown fox', '123'],
    fonts: /lmroman|lmr|latin modern/i,
  },
  {
    name: 'zh',
    expected: ['基线中文', '中文排版样本', '参考文献'],
    fonts: /fandol|simsun|song/i,
  },
  {
    name: 'mixed',
    expected: ['Mixed', 'English text', '中文术语', '42'],
    fonts: /fandol|simsun|lmroman|latin modern/i,
  },
];

const toolchain = createToolchain({ engine: 'xelatex', driver: 'latexmk' });
process.on('exit', () => toolchain.cleanup());

if (!toolchain.commands.xelatex || !toolchain.commands.latexmk) {
  console.log('BLOCKED: unavailable compiler or driver: xelatex / latexmk');
  console.log('Step 1 baseline is UNVERIFIED.');
  process.exitCode = 2;
} else {
  if (OUT_DIR) mkdirSync(OUT_DIR, { recursive: true });
  const work = OUT_DIR
    ? mkdtempSync(join(OUT_DIR, 'baseline-'))
    : mkdtempSync(join(tmpdir(), 'lineae-3a-baseline-'));
  console.log(`Work directory: ${work}`);
  const { versions } = toolchain.versions();
  const report = {
    engine: 'xelatex',
    driver: 'latexmk',
    tools: Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) =>
      [name, { command, version: versions[name] }])),
    cases: [],
  };
  let failures = 0;
  try {
    for (const sample of SAMPLES) {
      const directory = join(work, sample.name);
      mkdirSync(directory, { recursive: true });
      cpSync(join('tests', 'bib', 'block-3a', 'baseline', sample.name, 'main.tex'), join(directory, 'main.tex'));
      const logPath = join(directory, 'compile.log');
      writeFileSync(logPath, '');
      let compileError = null;
      try {
        await toolchain.compileProject(directory, null, logPath);
      } catch (error) {
        compileError = error.message;
      }
      const info = compileError ? null : toolchain.readPdfInfo(directory);
      const fonts = compileError ? null : toolchain.readPdfFonts(directory);
      const text = compileError ? null : toolchain.readPdfText(directory);
      const bbox = compileError ? null : toolchain.readPdfBbox(directory);
      const errors = [];
      if (compileError) errors.push(`compile failed: ${compileError}`);
      if (!info) errors.push('pdfinfo unavailable or failed');
      if (!fonts || !fonts.parsed.length) errors.push('pdffonts produced no font list');
      else if (sample.fonts && !fonts.raw.split(/\r?\n/).slice(2).some(line => sample.fonts.test(line))) {
        errors.push('expected font family not found');
      }
      if (text === null) errors.push('pdftotext failed');
      else {
        const compact = text.replace(/\s+/g, '');
        for (const needle of sample.expected) {
          if (!compact.includes(needle.replace(/\s+/g, ''))) errors.push(`PDF text missing: ${needle}`);
        }
      }
      if (!bbox || !bbox.parsed || !bbox.parsed.pages?.length) errors.push('bbox extraction produced no pages');
      else if (!bbox.parsed.pages.some(page => page.lines.some(line =>
        Number.isFinite(line.xMin) && Number.isFinite(line.yMin) && line.words.length))) {
        errors.push('bbox extraction produced no coordinates');
      }
      const missingExtractors = ['pdfinfo', 'pdffonts', 'pdftotext'].filter(name => !toolchain.commands[name]);
      if (missingExtractors.length) {
        errors.push('pdf extraction tools unavailable: ' + missingExtractors.join(', '));
      }
      if (errors.length) failures += 1;
      report.cases.push({
        name: sample.name,
        status: errors.length ? 'FAIL' : 'PASS',
        directory,
        compileLog: existsSync(logPath) ? logPath : null,
        pages: info?.parsed?.pages ?? null,
        fonts: fonts?.raw ?? null,
        text,
        bboxPages: bbox?.parsed?.pages?.length ?? 0,
        errors,
      });
    }
  } finally {
    const reportPath = join(work, 'baseline-report.json');
    writeFileSync(reportPath, JSON.stringify(report, null, 2));
    for (const item of report.cases) {
      console.log(`${item.status}: ${item.name}${item.errors.length ? ' - ' + item.errors.join('; ') : ''}`);
    }
    if (!failures && !KEEP && !OUT_DIR) rmSync(work, { recursive: true, force: true });
    else console.log(`Kept baseline artifacts: ${work}`);
  }
  if (failures) process.exitCode = 1;
  else if (['pdfinfo', 'pdffonts', 'pdftotext'].some(name => !toolchain.commands[name])) process.exitCode = 2;
}
