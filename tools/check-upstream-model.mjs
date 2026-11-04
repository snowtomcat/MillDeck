import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const upstream = resolve(import.meta.dirname, '../.upstream/DuetWebControl-3.7.0');
const require = createRequire(resolve(upstream, 'package.json'));
const { build } = await import(pathToFileURL(require.resolve('vite')).href);
const entry = 'dwccnc-upstream-model-check';
const source = `
import assert from 'node:assert/strict';
import ObjectModel, { Axis, Spindle } from '@duet3d/objectmodel';
const model = new ObjectModel();
model.update({global:{vfdRunning:1, vfdActualRpm:12000}});
assert.equal(model.global instanceof Map, true);
assert.equal(model.global.get('vfdActualRpm'),12000);
const axis = new Axis();
axis.update({userPosition:12,machinePosition:42});
axis.update({letter:'X'},true);
assert.equal(axis.userPosition,null); assert.equal(axis.machinePosition,null);
const spindle = new Spindle();
spindle.update({current:12000,active:12000});
spindle.update({state:'stopped'},true);
assert.equal(spindle.current,null); assert.equal(spindle.active,null);
model.update({job:{file:{fileName:'fixture.g',size:1000,printTime:10}}});
model.job.update({},true);
// file is a non-nullable container; authoritative omission resets nullable leaf fields only.
assert.equal(model.job.file.fileName,'fixture.g');
model.job.file.update({},true);
assert.equal(model.job.file.printTime,null);
assert.equal(model.job.file.fileName,'fixture.g');
console.log('Final ObjectModel 3.7.1: Map globals, nullable axis/spindle/file leaves and retained non-nullable fields passed');
`;
const result = await build({
  configFile: false, root: upstream, logLevel: 'error',
  plugins: [{ name: entry, resolveId(id) {
    if (id===entry || id.replaceAll('\\','/').endsWith('/'+entry)) return '\0'+entry;
    if (id==='@duet3d/objectmodel') return require.resolve(id);
  }, load(id) { if(id==='\0'+entry) return source; } }],
  build: { write: false, minify: false, lib: { entry, formats: ['es'] }, rolldownOptions: { external: ['node:assert/strict'] } },
});
const output = (Array.isArray(result) ? result[0] : result).output.find(item => item.type==='chunk').code;
try { await import('data:text/javascript;base64,'+Buffer.from(output).toString('base64')); }
catch (error) { console.error(error.message); process.exitCode=1; }
