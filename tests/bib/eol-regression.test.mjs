import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBib, serializeBib, createBibEditor } from '../../apps/web/bib/index.mjs';
import { tokenize } from '../../apps/web/bib/lexer.mjs';
import { getEntryField } from '../../apps/web/bib/model.mjs';
import { expectOk, reconstruct, withEol } from './helpers.mjs';

// No literal multiline strings or disk fixtures: Git checkout cannot change
// these inputs. Expected output comes from the specified layout and content.
const EOLS = [['LF', '\n'], ['CRLF', '\r\n'], ['CR', '\r']];
const title = String.raw`中文 — Müller 😀 {Unicode} \LaTeX{} \& 100\% \_ \#`;
const originalLines = [
  '% 中文 comment',
  '@misc{keep,',
  `  title = {${title}},`,
  '  note = {first',
  'second},',
  '}',
  '',
  '% keep this separator',
  '@misc{remove, title={Remove me}}',
  '% tail',
];
const newEntryLines = key => [`@misc{${key},`, `  title = {${title}},`, '}'];

for (const [label, eol] of EOLS) {
  for (const bom of ['', '\ufeff']) {
    for (const final of ['', eol]) {
      const name = `${label}, BOM=${!!bom}, final newline=${!!final}`;
      const source = bom + originalLines.join(eol) + final;

      test(`untouched text, tokens and offsets remain exact: ${name}`, () => {
        const doc = parseBib(source);
        assert.equal(doc.source.eol, eol);
        assert.equal(doc.source.hadBom, !!bom);
        assert.equal(doc.stats.errorCount, 0);
        assert.equal(reconstruct(doc), originalLines.join(eol) + final);
        assert.equal(serializeBib(doc), source);
        assert.equal(createBibEditor(source).toBibTeX(), source);
        assert.deepEqual(Buffer.from(serializeBib(doc), 'utf8'), Buffer.from(source, 'utf8'));
        assert.equal(getEntryField(doc.entries[0], 'title').value.parts[0].value, title);
        const text = doc.source.text;
        for (const token of tokenize(text).tokens) {
          assert.equal(text.slice(token.start, token.end), token.raw);
        }
        for (const entry of doc.entries) {
          assert.equal(text.slice(entry.start, entry.end), entry.raw);
          for (const field of entry.fields) {
            assert.equal(text.slice(field.start, field.end), field.raw);
          }
        }
        assert.equal(serializeBib(doc, { bom: 'never' }), originalLines.join(eol) + final);
        assert.equal(serializeBib(doc, { finalNewline: 'ensure' }), bom + originalLines.join(eol) + eol);
        assert.equal(serializeBib(doc, { finalNewline: 'none' }), bom + originalLines.join(eol));
      });

      test(`editing a field preserves other fields and surrounding text: ${name}`, () => {
        const editor = createBibEditor(source);
        const replacement = title + ' 修改';
        expectOk(editor.updateEntry('keep', { fields: { title: replacement } }));
        const expected = [...originalLines];
        expected[2] = `  title = {${replacement}},`;
        const output = editor.toBibTeX();
        assert.equal(output, bom + expected.join(eol) + final);
        assert.equal(getEntryField(parseBib(output).entries[0], 'title').value.parts[0].value, replacement);
      });

      test(`deleting an entry preserves comments and separator bytes: ${name}`, () => {
        const editor = createBibEditor(source);
        expectOk(editor.removeEntry('remove'));
        const expected = [...originalLines];
        expected[8] = ''; // Entry bytes alone are removed; adjacent EOLs remain.
        const output = editor.toBibTeX();
        assert.equal(output, bom + expected.join(eol) + final);
        assert.deepEqual(parseBib(output).entries.map(entry => entry.key), ['keep']);
      });

      for (const [option, target] of [['lf', '\n'], ['crlf', '\r\n']]) {
        test(`explicit ${option} output has exact target bytes: ${name}`, () => {
          const output = serializeBib(parseBib(source), { eol: option });
          const expected = bom + originalLines.join(target) + (final ? target : '');
          assert.equal(output, expected);
          assert.equal(serializeBib(parseBib(output)), expected);
          assert.equal(getEntryField(parseBib(output).entries[0], 'note').value.parts[0].value, 'first' + target + 'second');
        });
      }
    }
  }

  for (const trailing of [0, 1, 2]) {
    for (const count of [1, 2]) {
      test(`append ${count} entries after ${trailing} final EOLs: ${label}`, () => {
        const base = ['% 中文', '@misc{old,', '  title = {Original},', '}'].join(eol);
        const source = '\ufeff' + base + eol.repeat(trailing);
        const editor = createBibEditor(source);
        for (let i = 1; i <= count; i += 1) {
          expectOk(editor.addEntry({ key: `new${i}`, type: 'misc', fields: { title } }));
        }
        const appended = Array.from({ length: count }, (_, i) => newEntryLines(`new${i + 1}`).join(eol));
        const expected = '\ufeff' + base + eol + eol + appended.join(eol + eol);
        const output = editor.toBibTeX();
        assert.equal(output, expected);
        assert.ok(output.startsWith(source));
        const parsed = parseBib(output);
        assert.equal(parsed.stats.errorCount, 0);
        assert.deepEqual(parsed.entries.map(entry => entry.key), ['old', ...Array.from({ length: count }, (_, i) => `new${i + 1}`)]);
        assert.equal(serializeBib(parsed), expected);
      });
    }
  }

  for (const [kind, brokenLines, code] of [
    ['brace', ['@misc{broken,', '  title = {未闭合'], 'BIB102'],
    ['quote', ['@misc{broken,', '  title = "未闭合'], 'BIB103'],
    ['entry', ['@misc{broken,', '  title = {未闭合条目}'], 'BIB105'],
  ]) {
    test(`malformed ${kind} bytes survive an unrelated edit: ${label}`, () => {
      const good = ['@misc{good,', '  title = {Before},', '}'];
      const source = '\ufeff' + [...good, '', ...brokenLines].join(eol);
      const doc = parseBib(source);
      assert.ok(doc.diagnostics.some(diagnostic => diagnostic.code === code));
      assert.equal(serializeBib(doc), source);
      const editor = createBibEditor(source);
      expectOk(editor.updateEntry('good', { fields: { title: 'After' } }));
      const expectedGood = ['@misc{good,', '  title = {After},', '}'];
      assert.equal(editor.toBibTeX(), '\ufeff' + [...expectedGood, '', ...brokenLines].join(eol));
    });
  }
}

for (const bom of ['', '\ufeff']) {
  test(`an empty document uses LF without a leading separator, BOM=${!!bom}`, () => {
    const editor = createBibEditor(bom);
    expectOk(editor.addEntry({ key: 'first', fields: { title } }));
    assert.equal(editor.toBibTeX(), bom + newEntryLines('first').join('\n'));
  });
}

test('test EOL construction never duplicates CR, including repeated conversion', () => {
  for (const [, from] of EOLS) {
    for (const [, to] of EOLS) {
      const source = ['a', '', 'b', ''].join(from);
      const expected = ['a', '', 'b', ''].join(to);
      assert.equal(withEol(source, to), expected);
      assert.equal(withEol(withEol(source, to), to), expected);
    }
  }
});

// Mixed input exposes the same-target conversion shortcut independently of the
// checkout issue. Explicit conversion applies to every EOL, including values.
const mixed = '\ufeff% CRLF first\r\n@misc{k,\n  title={中文\rUnicode},\r\n}\n';
test('mixed EOLs remain verbatim with preserve', () => {
  assert.equal(serializeBib(parseBib(mixed)), mixed);
});
for (const [option, eol] of [['lf', '\n'], ['crlf', '\r\n']]) {
  test(`mixed EOLs convert completely to ${option}`, () => {
    const expected = '\ufeff' + ['% CRLF first', '@misc{k,', '  title={中文', 'Unicode},', '}', ''].join(eol);
    assert.equal(serializeBib(parseBib(mixed), { eol: option }), expected);
  });
}
