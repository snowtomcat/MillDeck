// Generate an isolated CNC renderer from the exact pinned dependency.
// Never edit node_modules or the stock DWC viewer.
import { readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const dependency = resolve(root, '.upstream/DuetWebControl-3.7.0/node_modules/@duet3d/gcodeviewer');
if (JSON.parse(readFileSync(resolve(dependency, 'package.json'))).version !== '3.7.0') throw new Error('CNC viewer adaptation requires 3.7.0');
let source = readFileSync(resolve(dependency, 'dist/index.es.js'), 'utf8');
function replaceOnce(before, after) {
  if (source.split(before).length !== 2) throw new Error('Viewer patch anchor changed; review upstream before building');
  source = source.replace(before, after);
}
replaceOnce('this.scene = new Scene(this.engine);', "this.scene = new Scene(this.engine); this.scene.onNewMeshAddedObservable.add(mesh => { mesh.renderingGroupId = mesh.name === 'BuildPlate' ? 0 : 1; });");
replaceOnce('const target = new Vector3(bedCenter.x, bedCenter.z, bedCenter.y);', "const printCorners = this.printCorners(); const corners = this.defaultFraming === 'print' && printCorners.length ? printCorners : this.bedCorners().concat(printCorners); let lo = corners[0], hi = corners[0]; for (const corner of corners) { lo = Vector3.Minimize(lo, corner); hi = Vector3.Maximize(hi, corner); } const target = lo.add(hi).scale(.5);");
replaceOnce('const toAlpha = this.orbitCamera.alpha, toBeta = this.orbitCamera.beta, toRadius = this.orbitCamera.radius;', 'this.fitRadius(this.orbitCamera, corners); const toAlpha = this.orbitCamera.alpha, toBeta = this.orbitCamera.beta, toRadius = this.orbitCamera.radius;');
// The fallback G0/G1 tokenizer otherwise feeds inline comments to Number(),
// producing NaN coordinates/feed. Change tokens only: Move keeps original source
// length/offsets. Quotes are escaped because this code lives in a worker string.
replaceOnce('const tokens = line.split(tokenList$1);', String.raw`const tokens = line.split(\";\", 1)[0].split(tokenList$1);`);
// dwc/ contains public extra assets: DWC loads every listed .js as a classic
// script. Keep this ES module in source-only renderer/ so Vite bundles it into
// the plugin entry point instead of also publishing it as a classic script.
const legacy = resolve(root, 'plugin/dwc/viewer-cnc.js');
if (existsSync(legacy)) {
  if (readFileSync(legacy, 'utf8') !== source) throw new Error('Legacy generated viewer differs; preserve it and review before migration');
  unlinkSync(legacy);
}
mkdirSync(resolve(root, 'plugin/renderer'), { recursive: true });
writeFileSync(resolve(root, 'plugin/renderer/viewer-cnc.js'), source);
console.log('Generated isolated CNC viewer: reference grid behind toolpath; directional framing respects print/bed');
