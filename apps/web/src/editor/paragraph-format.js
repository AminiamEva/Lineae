import {resolveChineseProfile} from '../../latex/chinese-profile.mjs';
import {typesetProfile} from '../../latex/typeset-layout.mjs';

export function indentationAttributes(previous, enabled) {
  return {...previous,indent:enabled,explicitIndent:enabled,indentLevel:enabled ? previous.indentLevel ?? 0 : 0};
}

export function setParagraphIndent(editor, enabled) {
  const {state} = editor;
  const positions = [];
  state.doc.nodesBetween(state.selection.from,state.selection.to,(node,position) => {
    if (node.type.name === 'paragraph') positions.push(position);
  });
  const {$from} = state.selection;
  if (!positions.length && $from.parent.type.name === 'paragraph') positions.push($from.before());
  if (!positions.length) return false;
  const transaction = state.tr;
  for (const position of positions) {
    const paragraph = transaction.doc.nodeAt(position);
    if (paragraph?.type.name === 'paragraph') transaction.setNodeMarkup(position,undefined,indentationAttributes(paragraph.attrs,enabled));
  }
  editor.view.dispatch(transaction);
  return true;
}

export function paragraphHasIndent(editor) {
  const {$from} = editor.state.selection;
  const paragraph = $from.parent;
  if (paragraph.type.name !== 'paragraph' || paragraph.attrs.indent === false) return false;
  if (paragraph.attrs.explicitIndent) return true;
  const parent = $from.node($from.depth - 1);
  const index = $from.index($from.depth - 1);
  const previous = index > 0 ? parent.child(index - 1) : null;
  if (previous?.type.name !== 'heading') return true;
  const preamble = editor.state.doc?.attrs?.layoutPreamble ?? '';
  const command = previous.attrs?.command ?? 'section';
  return afterHeadingIndent(preamble, command);
}

export function afterHeadingIndent(preamble, command) {
  // Only the first paragraph after a heading is affected: indentfirst flips
  // the sectioning switch, while ctex and titlesec can set afterindent for a
  // particular level. Lists, quotes and later paragraphs keep their indent.
  const chineseStyle = resolveChineseProfile({preamble}).headingStyles?.[command];
  if (typeof chineseStyle?.afterIndent === 'boolean') return chineseStyle.afterIndent;
  const profile = typesetProfile(preamble);
  const titleStyle = profile.headingParameters?.[command];
  if (typeof titleStyle?.afterIndent === 'boolean') return titleStyle.afterIndent;
  return Boolean(profile.indentFirst);
}
