import assert from 'node:assert/strict';
import test from 'node:test';
import {Schema} from 'prosemirror-model';
import {StandaloneSourceHistory} from '../apps/web/src/editor/standalone-source-history.mjs';

// The entries pair each undo depth with the doc and source that preceded
// the event at that depth. restoreSourceCheckpoint reloads the exact
// pre-session text, so preserving these entries across the reload is what
// lets pre-session edits undo to their original spelling after a
// source-mode round trip. These tests pin that pairing.
const schema = new Schema({
  nodes: {
    doc: {content: 'block+'},
    paragraph: {content: 'inline*', group: 'block'},
    text: {group: 'inline'},
  },
});
const docOf = text => schema.node('doc', null, [schema.node('paragraph', null, [schema.text(text)])]);
const snapshot = doc => JSON.stringify(doc.toJSON());
const origin = (depth, source, doc) => ({depth, source, snapshot: snapshot(doc)});

test('an edit records its pre-edit doc and source at the pre-edit depth', () => {
  const history = new StandaloneSourceHistory();
  const before = docOf('A'), after = docOf('B');
  history.transition(origin(0, 'A', before), before, after, 1, false);
  assert.equal(history.matches(0, before), true);
  assert.equal(history.matches(0, after), false);
  assert.equal(history.matches(1, after), false, 'the post-edit depth has no entry yet');
});

test('undo restores the exact pre-edit source; redo restores the post-edit source', () => {
  const history = new StandaloneSourceHistory();
  const docA = docOf('A'), docB = docOf('B');
  history.transition(origin(0, 'A', docA), docA, docB, 1, false);
  // Undo of the edit: origin is recorded at depth 1 against docB.
  assert.equal(history.matches(0, docA), true, 'undo is accepted by the depth gate');
  const restored = history.transition(origin(1, 'B', docB), docB, docA, 0, true);
  assert.equal(restored, 'A', 'undo returns the author spelling, not a regeneration');
  // Redo of the edit: accepted by the entry recorded during the undo.
  assert.equal(history.matches(1, docB), true);
  const redone = history.transition(origin(0, 'A', docA), docA, docB, 1, true);
  assert.equal(redone, 'B');
});

test('sequential edits stack entries by depth', () => {
  const history = new StandaloneSourceHistory();
  const docA = docOf('A'), docB = docOf('B'), docC = docOf('C');
  history.transition(origin(0, 'A', docA), docA, docB, 1, false);
  history.transition(origin(1, 'B', docB), docB, docC, 2, false);
  assert.equal(history.matches(0, docA), true);
  assert.equal(history.matches(1, docB), true);
  assert.equal(history.matches(2, docC), false);
});

test('a fresh edit after an undo discards the redo branch', () => {
  const history = new StandaloneSourceHistory();
  const docA = docOf('A'), docB = docOf('B'), docC = docOf('C');
  history.transition(origin(0, 'A', docA), docA, docB, 1, false);
  history.transition(origin(1, 'B', docB), docB, docC, 2, false);
  history.transition(origin(2, 'C', docC), docC, docB, 1, true); // undo edit 2
  assert.equal(history.matches(2, docC), true, 'redo of edit 2 is reachable');
  const docD = docOf('D');
  history.transition(origin(1, 'B', docB), docB, docD, 2, false); // fresh edit
  assert.equal(history.matches(2, docC), false, 'the discarded redo doc no longer matches');
  assert.equal(history.matches(1, docB), true);
});

test('clear drops every entry', () => {
  const history = new StandaloneSourceHistory();
  const docA = docOf('A'), docB = docOf('B');
  history.transition(origin(0, 'A', docA), docA, docB, 1, false);
  history.clear();
  assert.equal(history.matches(0, docA), false);
});

test('redo retains the source origin needed by subsequent inverse edits', () => {
  const history = new StandaloneSourceHistory();
  const before=docOf('A'), typed=docOf('AQ');
  const editOrigin={text:'author source',snapshot:snapshot(before),index:0};
  history.transition(origin(0,'author source',before),before,typed,1,false);
  history.transition({...origin(1,'source with generated separators',typed),editOrigin},typed,before,0,true);
  const redone=history.transition(origin(0,'author source',before),before,typed,1,true);
  assert.deepEqual(history.editOrigin(1,typed),editOrigin,'redo must retain the original whitespace provenance');
  assert.equal(history.editOrigin(1,before),undefined,'another document cannot reuse this provenance');
  assert.equal(redone,'source with generated separators');
});
