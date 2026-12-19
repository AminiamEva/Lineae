import { counterDeclarationAt, applyCounterDeclaration } from './counter-declarations.mjs';
import { counterProfile, formatCounter } from './counter-profile.mjs';
import { resolveChineseProfile } from './chinese-profile.mjs';
import { chineseNumber } from './chinese-numbering.mjs';
import {
  appendixConfiguration, endnotesConfiguration, isAppendixEnvironmentNode,
  appendixEnvironmentsInSource, scanEndnotes,
} from './appendix-package.mjs';

const DEPTH = { book: -2, part: -1, chapter: 0, section: 1, subsection: 2, subsubsection: 3, paragraph: 4, subparagraph: 5 };
// Standard \part does not reset the chapter counter (book.cls/report.cls), so
// part deliberately has no child resets here. memoir's \book stays outside the
// chapter/section hierarchy (memoir.cls:2795-2856).
const RESETS = {
  book: [],
  part: [],
  chapter: ['section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph'],
  section: ['subsection', 'subsubsection', 'paragraph', 'subparagraph'],
  subsection: ['subsubsection', 'paragraph', 'subparagraph'],
  subsubsection: ['paragraph', 'subparagraph'],
  paragraph: ['subparagraph'],
  subparagraph: [],
};
const ALL_COUNTERS = ['book', 'part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph'];

function isCtexClass(name) {
  return /^ctex(?:art|rep|book|beamer)$/i.test(String(name || ''));
}

export function headingOutline(doc) {
  const preamble = doc.attrs?.layoutPreamble ?? '';
  const profile = counterProfile(preamble);
  const chinese = resolveChineseProfile({ preamble });
  const ctexClass = isCtexClass(chinese.rawClassName);
  const appendix = appendixConfiguration(preamble, { ctexAppendixName: ctexClass ? chinese.names.appendixname : null });
  const endnotes = endnotesConfiguration(preamble);
  const hierarchy = profile.chapters
    ? [...(profile.memoir ? ['book'] : []), 'part', 'chapter', 'section', 'subsection', 'subsubsection']
    : ['part', 'section', 'subsection', 'subsubsection'];
  const counters = Object.assign(Object.fromEntries(ALL_COUNTERS.map(name => [name, 0])), profile.initialCounters ?? {});
  // Only memoir defines a book counter; other classes must not show a phantom
  // book: 0 in their counter snapshots.
  const counterNames = profile.memoir ? ALL_COUNTERS : ALL_COUNTERS.filter(name => name !== 'book');
  const snapshot = () => Object.fromEntries(counterNames.map(name => [name, counters[name] ?? 0]));
  let appendixState = false, appendixEnvironment = false, matter = 'main';
  const items = [];
  const primary = profile.chapters ? 'chapter' : 'section';
  // Appendices environments are scoped: they reset and restore the primary
  // counter, unlike the permanent \appendix switch. The stack is keyed by the
  // container end position so a flat ProseMirror traversal can leave the scope.
  const scopes = [];

  const displayLabel = (command, number) => {
    if (!number) return '';
    if (command === 'part') {
      return ctexClass
        ? chinese.part.first + chineseNumber(counters.part) + chinese.part.last
        : (profile.names.part || 'Part') + ' ' + number;
    }
    if (command === 'book') return (profile.names.book || 'Book') + ' ' + number;
    if (command === 'chapter') {
      // tufte-latex labels heads and TOC entries with the bare \thechapter.
      if (profile.chapterLabelNumber) return number;
      // ctex appendices environments print the chapter through
      // \CTEXthechapter (第一章) even though sections number A.1; the
      // permanent \appendix command still prints 「附录 A」.
      if (ctexClass && appendixEnvironment) {
        return chinese.chapter.first + chineseNumber(counters.chapter) + chinese.chapter.last;
      }
      if (appendixState) return ctexClass
        ? chinese.names.appendixname + number
        : (profile.names.appendix || 'Appendix') + ' ' + number;
      return ctexClass
        ? chinese.chapter.first + chineseNumber(counters.chapter) + chinese.chapter.last
        : (profile.names.chapter || 'Chapter') + ' ' + number;
    }
    return number;
  };

  const inside = (parent, target) => {
    for (let node = parent; node; node = node.parent) if (node === target) return true;
    return false;
  };
  const restoreScopes = parent => {
    while (scopes.length && !inside(parent, scopes[scopes.length - 1].node)) {
      const scope = scopes.pop();
      if (scope.kind === 'subappendices') {
        // memoir's environment restores only the local \thesection spelling;
        // the section counter itself stays global (memoir.cls:4357-4385).
        if (scope.hadFormat) profile.formats.section = scope.savedFormat;
        else delete profile.formats.section;
        continue;
      }
      counters[primary] = scope.savedPrimary;
      if (scope.hadFormat) profile.formats[primary] = scope.savedFormat;
      else delete profile.formats[primary];
      appendixState = scope.savedAppendix;
      appendixEnvironment = scopes.length > 0;
    }
  };
  const resetAppendixCounters = () => {
    counters[primary] = 0;
    counters.section = 0;
    if (!profile.chapters) counters.subsection = 0;
    delete profile.formats[primary];
  };
  const pushScope = node => {
    scopes.push({
      node,
      savedPrimary: counters[primary],
      savedFormat: profile.formats[primary],
      hadFormat: Object.hasOwn(profile.formats, primary),
      savedAppendix: appendixState,
    });
    appendixState = true;
    appendixEnvironment = true;
    resetAppendixCounters();
  };

  const recordHeading = (command, numbered, text, shortTitle, label, position, extra = {}) => {
    const index = hierarchy.indexOf(command);
    if (index < 0) return;
    const depth = DEPTH[command] ?? index;
    // \chapter is numbered only in main matter; memoir's \book has no matter
    // gate, only secnumdepth > -3 (memoir.cls:2818, 3033-3037).
    const inMainMatter = command === 'book' || command !== 'chapter' || matter === 'main';
    let number = '';
    if (numbered && inMainMatter && depth <= profile.secnumdepth) {
      counters[command] = (counters[command] ?? 0) + 1;
      for (const name of RESETS[command] ?? []) counters[name] = 0;
      for (const [name, parent] of Object.entries(profile.resets)) if (parent === command) counters[name] = 0;
      number = formatCounter(command, counters, profile, appendixState);
    }
    const headingLabel = displayLabel(command, number);
    const insideAppendixEnvironment = extra.appendixEnvironment ?? appendixEnvironment;
    // KOMA's headings key selects the optional argument per channel; its
    // numbers key appends \autodot to every level but part. mwrep formats
    // every \the... with a trailing period (mwrep.cls).
    const komaHeadings = profile.koma?.headings;
    const short = shortTitle ?? null;
    const komaNumber = (profile.koma?.numbers?.endPeriod || profile.numberEndPeriod) && command !== 'part' ? '.' : '';
    items.push({
      level: index + 1,
      depth,
      command,
      number,
      displayNumber: number ? number + komaNumber : '',
      displayLabel: headingLabel,
      numberParts: snapshot(),
      text,
      shortTitle: short,
      tocText: short === null || komaHeadings?.optionToToc !== false ? (short ?? text) : text,
      markText: short === null || komaHeadings?.optionToHead !== false ? (short ?? text) : text,
      label: label || null,
      position,
      numbered,
      appendix: appendixState,
      appendixEnvironment: insideAppendixEnvironment,
      bodyPrefix: !profile.chapters && insideAppendixEnvironment && appendix.present &&
        appendix.options.title && command === 'section' ? appendix.appendixname : null,
      matter,
      // Unnumbered front/back matter headings still write a TOC line; only an
      // explicitly starred heading skips it (memoir.cls:2818-2831, 3492).
      toc: numbered && depth <= profile.tocdepth,
      afterIndent: extra.afterIndent ?? null,
      afterName: ctexClass && ['part', 'chapter'].includes(command)
        ? (chinese.ctexset[command + '/aftername'] ?? '\\quad') : null,
      // KOMA without chapterprefix prints the chapter number inline with the
      // title; standard classes and chapterprefix=true keep the block label.
      // memoir's article option inlines the chapter head too (memoir.cls:3044),
      // and mwrep never prints a label word at all.
      chapterLabel: ['chapter', 'book'].includes(command) && headingLabel &&
        profile.chapterHeadLabel !== false &&
        (!komaHeadings || komaHeadings.chapterPrefix) &&
        !(command === 'chapter' && profile.memoir?.article)
        ? (ctexClass && appendixEnvironment ? appendix.appendixname + ' ' + headingLabel : headingLabel) + komaNumber : null,
      counters: snapshot(),
      ...extra,
    });
  };

  doc.descendants((node, position, parent) => {
    restoreScopes(parent);
    if (node.type.name === 'matterStart') {
      matter = node.attrs.matter || 'main';
      // memoir's matter commands switch secnumdepth; only \mainmatter restores
      // maxsecnumdepth, \frontmatter/\backmatter force -10 either starred or not.
      if (profile.memoir) profile.secnumdepth = matter === 'main' ? profile.maxsecnumdepth : -10;
      return false;
    }
    if (node.type.name === 'counterDirective') {
      const latex = String(node.attrs.expanded ?? node.attrs.latex ?? '');
      const toc = /^\\setcounter\s*\{tocdepth\}\s*\{(-?\d+)\}/.exec(latex.trim());
      if (toc) profile.tocdepth = Number(toc[1]);
      const declaration = counterDeclarationAt(latex, 0);
      if (declaration) applyCounterDeclaration(profile, counters, declaration);
      return false;
    }
    if (node.type.name === 'appendixStart') {
      appendixState = true;
      resetAppendixCounters();
      for (const name of ['section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph']) counters[name] = 0;
      return false;
    }
    // Step 14: subsect is a starred subsection with an explicit
    // \addcontentsline. Its heading text comes from the two real arguments and
    // never from the environment name; the body stays inside the container.
    if (node.type.name === 'blockquote' && node.attrs?.environmentOutline) {
      const outline = node.attrs.environmentOutline;
      const index = hierarchy.indexOf(outline.command);
      if (index >= 0) {
        const depth = DEPTH[outline.command] ?? index;
        items.push({
          level: index + 1, depth, command: outline.command, number: '',
          displayLabel: '', numberParts: snapshot(), text: outline.title ?? '',
          shortTitle: null, label: outline.label || null, position, numbered: false,
          appendix: appendixState, appendixEnvironment, bodyPrefix: null, matter,
          toc: true, afterIndent: null, afterName: null, chapterLabel: null,
          counters: snapshot(),
          synthetic: true, outlineEnvironment: node.attrs.latexEnvironment,
        });
      }
      return false;
    }
    // memoir's subappendices only relabels sections: \thesection becomes
    // \thechapter.\Alph{section} for the environment body (memoir.cls:4357-4385).
    if (profile.memoir && node.type.name === 'blockquote' && node.attrs?.latexEnvironment === 'subappendices') {
      scopes.push({ node, kind: 'subappendices', savedFormat: profile.formats.section,
        hadFormat: Object.hasOwn(profile.formats, 'section') });
      counters.section = 0;
      profile.formats.section = '\\thechapter.\\Alph{section}';
      return;
    }
    if (isAppendixEnvironmentNode(node)) {
      pushScope(node);
      return;
    }
    if (node.type.name === 'raw') {
      const source = String(node.attrs?.source ?? '');
      const environments = appendix.present && source.includes('\\begin{appendices}')
        ? appendixEnvironmentsInSource(source) : [];
      for (const environment of environments) {
        const saved = {
          savedPrimary: counters[primary],
          savedFormat: profile.formats[primary],
          hadFormat: Object.hasOwn(profile.formats, primary),
          savedAppendix: appendixState,
        };
        appendixState = true;
        appendixEnvironment = true;
        resetAppendixCounters();
        for (const heading of environment.headings) {
          recordHeading(heading.name, !heading.star, heading.title, heading.short, heading.label, position,
            { appendixEnvironment: true, synthetic: true, rawSource: true });
        }
        counters[primary] = saved.savedPrimary;
        if (saved.hadFormat) profile.formats[primary] = saved.savedFormat;
        else delete profile.formats[primary];
        appendixState = saved.savedAppendix;
        appendixEnvironment = scopes.length > 0;
      }
      if (endnotes.present && source.includes('\\theendnotes')) {
        const index = hierarchy.indexOf('section');
        for (const _section of scanEndnotes(source).sections) {
          items.push({
            level: index + 1, depth: DEPTH.section, command: 'section', number: '', displayLabel: '',
            numberParts: snapshot(), text: endnotes.notesname, shortTitle: null, label: null,
            position, numbered: false, appendix: appendixState, appendixEnvironment: false, bodyPrefix: null,
            matter, toc: false, afterIndent: null, afterName: null, chapterLabel: null,
            counters: snapshot(),
            endnotesSection: true, synthetic: true,
          });
        }
      }
      return false;
    }
    if (node.type.name !== 'heading') return;
    const command = node.attrs.command ?? ['section', 'subsection', 'subsubsection'][node.attrs.level - 1];
    recordHeading(command, node.attrs.numbered !== false, node.textContent,
      node.attrs.shortTitle ?? null, node.attrs.label || null, position,
      { afterIndent: node.attrs.afterIndent ?? null });
  });
  return items;
}
