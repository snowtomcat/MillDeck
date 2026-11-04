// Exercise the actual generated worker parser without a browser or controller.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '..');
const renderer = readFileSync(resolve(root, 'plugin/renderer/viewer-cnc.js'), 'utf8');
const declaration = renderer.split('\n').find(line => line.startsWith('var jsContent = '));
assert.ok(declaration, 'Pinned renderer worker declaration must exist');
const literalContext = {};
vm.runInNewContext(declaration, literalContext, { timeout: 1000 });
const worker = literalContext.jsContent;
assert.match(worker, /\}\)\(\);\s*$/);
const context = {
  self: { addEventListener() {} },
  console: { log() {}, warn() {}, error() {} },
  setTimeout, clearTimeout, performance, TextDecoder, TextEncoder, URL, Blob,
};
vm.runInNewContext(worker.replace(/\}\)\(\);\s*$/,
  'globalThis.parserTest = { ProcessorProperties, ProcessLine };})();'), context,
{ timeout: 10000 });

function parse(text) {
  const props = new context.parserTest.ProcessorProperties();
  props.cncMode = true;
  let position = 0;
  return text.split(/\r?\n/).map((line, index) => {
    props.lineNumber = index + 1;
    props.filePosition = position;
    position += line.length + 1;
    const result = context.parserTest.ProcessLine(props, line);
    if (result.lineType !== 'L' && result.lineType !== 'T') return null;
    assert.ok([...result.start, ...result.end, result.feedRate].every(Number.isFinite),
      `Non-finite motion at source line ${index + 1}: ${line}`);
    return { start: Array.from(result.start), end: Array.from(result.end),
      feed: result.feedRate, type: result.lineType, length: result.lineLength };
  }).filter(Boolean);
}

test('G0/G1 inline comments cannot corrupt coordinates or feed', () => {
  const moves = parse('G0 Z5 ; pen up / travel height\nG1 Z-0.5 F300 ; pen down\nG1 X400 Y400 F1800');
  assert.deepEqual(moves.map(move => move.end), [[0, 5, 0], [0, -0.5, 0], [400, -0.5, 400]]);
  assert.deepEqual(moves.map(move => move.feed), [1, 300, 1800]);
  assert.equal(moves[0].length, 'G0 Z5 ; pen up / travel height'.length);
});

for (const name of ['Test_Multi_400x400_pen_F1800.gcode', 'Test_Multi_400x400.gcode',
  'viewer-reference-mm.g', 'viewer-complex-mm.g']) {
  test(`Finite motion and comment-invariant geometry: ${name}`, () => {
    const text = readFileSync(resolve(root, 'fixtures/gcode', name), 'utf8');
    const original = parse(text);
    const stripped = parse(text.split(/\r?\n/).map(line => line.split(';')[0]).join('\n'));
    assert.ok(original.length > 10);
    const geometry = moves => moves.map(({ length, ...move }) => move);
    assert.deepEqual(geometry(original), geometry(stripped));
  });
}
