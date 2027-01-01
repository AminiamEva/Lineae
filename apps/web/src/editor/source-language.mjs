import {StreamLanguage,HighlightStyle} from '@codemirror/language';
import {stex} from '@codemirror/legacy-modes/mode/stex';
import {tags} from '@lezer/highlight';

export const latex = StreamLanguage.define({
  ...stex,
  token(stream, state) {
    const style = stex.token(stream, state);
    return /^\\(?:begin|end)$/.test(stream.current()) ? 'environmentCommand' : style;
  },
  tokenTable: {...stex.tokenTable, environmentCommand: tags.special(tags.keyword)},
});

export const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.tagName, tags.macroName], color: 'var(--lineae-syntax-command)' },
  { tag: [tags.atom, tags.special(tags.keyword)], color: 'var(--lineae-syntax-environment)' },
  { tag: [tags.string, tags.attributeName], color: 'var(--lineae-syntax-argument)' },
  { tag: [tags.number, tags.operator, tags.special(tags.string)], color: 'var(--lineae-syntax-math)' },
  { tag: tags.comment, color: 'var(--lineae-muted)', fontStyle: 'italic' },
]);
