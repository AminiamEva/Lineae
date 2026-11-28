import assert from 'node:assert/strict';
import test from 'node:test';
import {Schema} from 'prosemirror-model';
import {EditorState} from 'prosemirror-state';
import {closeHistory, history, undo, undoDepth} from 'prosemirror-history';
import {NativeTransitionHistory} from '../apps/web/src/editor/native-transition-history.mjs';

// The app's transition history must keep every native edit that the
// prosemirror-history plugin can still undo. Ground truth for the plugin
// defaults (depth 100, DEPTH_OVERFLOW 20): eviction only runs when the
// overflow exceeds 20, so the newest 120 events are always reachable.
const schema = new Schema({
  nodes: {
    doc: {content: 'block+'},
    paragraph: {content: 'inline*', group: 'block'},
    text: {group: 'inline'},
  },
});
const stateWith = text => EditorState.create({
  doc: schema.node('doc', null, [schema.node('paragraph', null, [schema.text(text)])]),
  plugins: [history()],
});
const applyUndo = state => {
  let transaction = null;
  undo(state, next => { transaction = next; });
  return transaction ? state.apply(transaction) : null;
};
const pushEvent = (state, text) => {
  const transaction = state.tr.insertText(text, 1);
  closeHistory(transaction);
  return state.apply(transaction);
};

test('prosemirror-history keeps 120 events undoable at default depth', () => {
  const initial = stateWith('a');
  let state = initial;
  for (let index = 0; index < 120; index++) state = pushEvent(state, 'x');
  assert.equal(undoDepth(state), 120);
  for (let index = 0; index < 120; index++) state = applyUndo(state);
  assert.equal(state.doc.textContent, 'a', 'all 120 events undo to the initial text');
});

test('the 121st event evicts a batch of 21 oldest events (overflow beyond 20)', () => {
  let state = stateWith('a');
  for (let index = 0; index < 121; index++) state = pushEvent(state, 'x');
  assert.equal(undoDepth(state), 100, 'overflow cut keeps depth at 100');
});

test('transition history retains exactly the newest 120 native edits', () => {
  const transitions = new NativeTransitionHistory();
  for (let index = 1; index <= 121; index++) {
    transitions.record({change: {from: 0, to: String(index - 1).length, insert: String(index)},
      before: {source: String(index - 1), snapshot: 'd' + (index - 1)},
      after: {source: String(index), snapshot: 'd' + index}});
  }
  assert.equal(transitions.length, 120);
  assert.equal(transitions.find('d0', 'd1', '0'), null, '121st native edit evicts the oldest, which PM can no longer undo');
  assert.equal(transitions.find('d1', 'd2', '1')?.patch.insert, '2', 'second-oldest edit stays available');
});

test('the oldest of 120 native edits still resolves its inverse patch', () => {
  const transitions = new NativeTransitionHistory();
  for (let index = 1; index <= 120; index++) {
    transitions.record({change: {from: 0, to: String(index - 1).length, insert: String(index)},
      before: {source: String(index - 1), snapshot: 'd' + (index - 1)},
      after: {source: String(index), snapshot: 'd' + index}});
  }
  const forward = transitions.find('d0', 'd1', '0');
  assert.ok(forward, 'the first edit of a 120-event window is still PM-undoable and must match');
  assert.deepEqual(forward.patch, {from: 0, to: 1, insert: '1'});
  assert.equal(forward.nextSource, '1');
  const backward = transitions.find('d1', 'd0', '1');
  assert.deepEqual(backward?.patch, {from: 0, to: 1, insert: '0'});
  assert.equal(backward?.nextSource, '0');
});

test('undo and redo both resolve through the same transition', () => {
  const transitions = new NativeTransitionHistory();
  transitions.record({change: {from: 3, to: 6, insert: 'new'},
    before: {source: 'ab old z', snapshot: 'doc-old'},
    after: {source: 'ab new z', snapshot: 'doc-new'}});
  const undoPatch = transitions.find('doc-new', 'doc-old', 'ab new z');
  assert.deepEqual(undoPatch?.patch, {from: 3, to: 6, insert: 'old'});
  const redoPatch = transitions.find('doc-old', 'doc-new', 'ab old z');
  assert.deepEqual(redoPatch?.patch, {from: 3, to: 6, insert: 'new'});
});

test('a transition with a mismatched source or snapshot never matches', () => {
  const transitions = new NativeTransitionHistory();
  transitions.record({change: {from: 7, to: 8, insert: 'b'},
    before: {source: 'source-a', snapshot: 'doc-a'},
    after: {source: 'source-b', snapshot: 'doc-b'}});
  assert.equal(transitions.find('doc-b', 'doc-a', 'other-source'), null);
  assert.equal(transitions.find('doc-x', 'doc-a', 'source-b'), null);
  assert.deepEqual(transitions.find('doc-b', 'doc-a', 'source-b')?.patch, {from: 7, to: 8, insert: 'a'});
});

test('clear empties the transition history', () => {
  const transitions = new NativeTransitionHistory();
  transitions.record({change: {from: 0, to: 0, insert: 'x'},
    before: {source: '', snapshot: 'a'}, after: {source: 'x', snapshot: 'b'}});
  transitions.clear();
  assert.equal(transitions.length, 0);
  assert.equal(transitions.find('a', 'b', ''), null);
});
