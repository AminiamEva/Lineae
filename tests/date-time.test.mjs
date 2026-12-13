import test from 'node:test';
import assert from 'node:assert/strict';

import {
  dateTimeCommandAt, decodeDateTimeToken, encodeDateTimeToken, expandDateTimeMacros,
  normalizeClock, readDateTimeProfile, setDateTimeProfile, tokenizeDateTimeMacros,
} from '../apps/web/latex/date-time.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {pageFurnitureText, readPageFurniture, writePageFurniture} from '../apps/web/latex/page-furniture.mjs';

const clock = normalizeClock({year:2024,month:2,day:29,minutes:545});
const expand = (source, preamble) => expandDateTimeMacros(source, readDateTimeProfile(preamble), clock);
const normalize = value => String(value).replace(/\s+/g,' ').trim();

test('isodate ngerman,num selects the German numeric date, not the browser locale',()=>{
  const preamble = String.raw`\documentclass{article}
\usepackage[ngerman,num]{isodate}`;
  assert.equal(expand(String.raw`\today`,preamble),'29. 02. 2024');
  assert.equal(expand(String.raw`\printdate{2024-02-29}`,preamble),'29. 02. 2024');
  assert.equal(expand(String.raw`\printdate{29.02.2024}`,preamble),'29. 02. 2024');
  assert.equal(expand(String.raw`\printdate{29/02/2024}`,preamble),'29. 02. 2024');
});

test('isodate format options keep their own precedence',()=>{
  const iso = String.raw`\usepackage[english,iso]{isodate}`;
  assert.equal(expand(String.raw`\today`,iso),'2024-02-29');
  const tex = String.raw`\usepackage[english,TeX]{isodate}`;
  assert.equal(expand(String.raw`\today`,tex),'2024/02/29');
  const numeric = String.raw`\usepackage[british,num]{isodate}`;
  assert.equal(expand(String.raw`\today`,numeric),'29/02/2024');
});

test('eukdate keeps its own weekday and month commands',()=>{
  const preamble = String.raw`\usepackage{eukdate}`;
  assert.equal(expand(String.raw`\today`,preamble),'Thursday, 29 February 2024');
  assert.equal(expand(String.raw`\weekday`,preamble),'Thursday');
  assert.equal(expand(String.raw`\monthname`,preamble),'February');
  assert.equal(expand(String.raw`\today`,String.raw`\usepackage[no-weekday]{eukdate}`),'29 February 2024');
  assert.equal(expand(String.raw`\today`,String.raw`\usepackage[usdate]{eukdate}`),'Thursday, February 29, 2024');
});

test('datetime2 defaults and option overrides follow the package keys',()=>{
  const base = String.raw`\usepackage{datetime2}`;
  assert.equal(expand(String.raw`\today`,base),'2024-02-29');
  assert.equal(expand(String.raw`\DTMnow`,base),'2024-02-29 09:05');
  assert.equal(expand(String.raw`\DTMcurrenttime`,base),'09:05');
  assert.equal(expand(String.raw`\DTMdate{2024-02-29}`,base),'2024-02-29');

  const sep = String.raw`\usepackage[datesep=/,showzoneminutes=false,showzone=true]{datetime2}
\DTMsetcurrentzone{05}{30}`;
  assert.equal(expand(String.raw`\DTMnow`,sep),'2024/02/29 09:05+05');
  assert.equal(expand(String.raw`\DTMcurrentzone`,sep),'+05');
  const minutes = String.raw`\usepackage[datesep=/,showzone=true]{datetime2}
\DTMsetcurrentzone{05}{30}`;
  assert.equal(expand(String.raw`\DTMcurrentzone`,minutes),'+05:30');
  assert.equal(expand(String.raw`\DTMnow`,minutes),'2024/02/29 09:05+05:30');
});

test('datetime2 en-GB and showdow use the regional style and weekday text',()=>{
  const preamble = String.raw`\usepackage[en-GB,showdow,calc]{datetime2}`;
  assert.equal(expand(String.raw`\today`,preamble),'Thursday 29th February 2024');
  assert.equal(expand(String.raw`\DTMnow`,preamble),'Thursday 29th February 2024 9:05am');
  assert.equal(expand(String.raw`\DTMcurrenttime`,preamble),'9:05am');
  assert.equal(expand(String.raw`\DTMdate{2024-02-29}`,preamble),'Thursday 29th February 2024');
  assert.equal(expand(String.raw`\DTMweekdayname{3}`,preamble),'Thursday');
  // The name commands belong to the calc module; without it they stay raw.
  assert.equal(expand(String.raw`\DTMweekdayname{3}`,String.raw`\usepackage[en-GB,showdow]{datetime2}`),String.raw`\DTMweekdayname{3}`);
});

test('datetime2 style=iso wins over the regional default',()=>{
  const preamble = String.raw`\usepackage[style=iso]{datetime2}`;
  assert.equal(expand(String.raw`\today`,preamble),'2024-02-29');
  assert.equal(expand(String.raw`\DTMnow`,preamble),'2024-02-29T09:05');
  assert.equal(expand(String.raw`\DTMdate{2024-02-29}`,preamble),'2024-02-29');
  const regional = String.raw`\usepackage[en-GB,useregional=numeric,calc]{datetime2}`;
  assert.equal(expand(String.raw`\today`,regional),'29/2/2024');
});

test('time package now uses the compile clock',()=>{
  assert.equal(expand(String.raw`\now`,String.raw`\usepackage{time}`),'9:05am');
});

test('scrtime prints the compile clock and keeps the 12h rules',()=>{
  const afternoon = normalizeClock({year:2024,month:2,day:29,minutes:845});
  const at = (source, preamble, clockOverride = afternoon) =>
    expandDateTimeMacros(source, readDateTimeProfile(preamble), clockOverride);
  const base = String.raw`\usepackage{scrtime}`;
  assert.equal(at(String.raw`\thistime`,base),'14:05');
  assert.equal(at(String.raw`\thistime*`,base),'14:5');
  assert.equal(at(String.raw`\thistime`,String.raw`\usepackage[12h]{scrtime}`),'2:05');
  assert.equal(at(String.raw`\thistime`,String.raw`\usepackage[12h=false]{scrtime}`),'14:05');
  // scrtime keeps hour 12 as 12 and subtracts only above it.
  const noon = normalizeClock({year:2024,month:2,day:29,minutes:725});
  assert.equal(at(String.raw`\thistime`,String.raw`\usepackage[12h]{scrtime}`,noon),'12:05');
  // Without the package the macro is not guessed.
  assert.equal(at(String.raw`\thistime`,String.raw`\documentclass{article}`),String.raw`\thistime`);
  assert.equal(tokenizeDateTimeMacros(String.raw`T \thistime*`),
    'T '+encodeDateTimeToken(String.raw`\thistime*`));
});

test('ctex keeps its Chinese default today',()=>{
  const preamble = String.raw`\documentclass[UTF8]{ctexart}`;
  assert.equal(expand(String.raw`\today`,preamble),'2024 年 2 月 29 日');
});

test('date tokens round-trip through furniture and inline text without sampling',()=>{
  const source = String.raw`\documentclass{article}
\usepackage[ngerman,num]{isodate}
\usepackage{fancyhdr}
\pagestyle{fancy}
\fancyhead[L]{Datum: \today}
`;
  const furniture = readPageFurniture(source,'','xelatex');
  assert.match(furniture.header.left.odd,/@@lineae-date:/);
  assert.equal(furniture.header.left.odd.includes('29. 02. 2024'),false);
  assert.equal(pageFurnitureText(furniture.header.left.odd,2,{dateTime:furniture.dateTime,clock}),'Datum: 29. 02. 2024');
  const written = writePageFurniture(source,furniture,'xelatex');
  assert.match(written,/Datum: \\today/);
  assert.doesNotMatch(written,/29\. 02\. 2024/);

  const token = encodeDateTimeToken(String.raw`\DTMnow`);
  assert.equal(decodeDateTimeToken(token),String.raw`\DTMnow`);
  assert.equal(tokenizeDateTimeMacros(String.raw`A \today B`),String.raw`A `+encodeDateTimeToken(String.raw`\today`)+String.raw` B`);
  assert.equal(tokenizeDateTimeMacros(String.raw`A \\today B`),String.raw`A \\today B`);
  assert.equal(expand(String.raw`A \\today B`,String.raw`\usepackage[ngerman,num]{isodate}`),String.raw`A \\today B`);
  assert.equal(dateTimeCommandAt(String.raw`\DTMdate*{2024-02-29} tail`).raw,String.raw`\DTMdate*{2024-02-29}`);
});

test('a body paragraph keeps the date macro through import and serialization',()=>{
  setDateTimeProfile(readDateTimeProfile(String.raw`\usepackage[ngerman,num]{isodate}`));
  const source = String.raw`Datum: \today und \printdate{2024-02-29}.`;
  const [node] = importBlocks(source);
  const dateMarks = node.content.filter(child=>child.marks?.some(mark=>mark.type==='dateCommand'));
  assert.equal(dateMarks.length,2);
  assert.equal(dateMarks[0].marks[0].attrs.source,String.raw`\today`);
  assert.equal(dateMarks[1].marks[0].attrs.source,String.raw`\printdate{2024-02-29}`);
  assert.equal(normalize(serialize(node)),normalize(source));
});
