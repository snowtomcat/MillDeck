import { readFileSync, readdirSync, rmSync, mkdirSync, cpSync, writeFileSync, existsSync, realpathSync, lstatSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = resolve(import.meta.dirname, '..');
const upstream = join(root,'.upstream/DuetWebControl-3.7.0');
const workspace = process.env.MILLDECK_LAB_WORKSPACE ?? '.lab/hosted';
if (!/^\.lab\/[\w-]+$/.test(workspace)) throw new Error('Choose a workspace directly under .lab');
const labRoot = join(root, '.lab');
if (!existsSync(labRoot)) mkdirSync(labRoot);
if (lstatSync(labRoot).isSymbolicLink() || realpathSync(labRoot) !== labRoot) throw new Error('Unsafe Lab directory');
const site = join(root, workspace);
const destination = join(site,'dist');
const proof = JSON.parse(readFileSync(join(upstream,'dist/hosted-build-proof.json'),'utf8'));
if (proof.hostedMock !== true || proof.indexSha256 !== createHash('sha256').update(readFileSync(join(upstream,'dist/index.html'))).digest('hex')) throw new Error('Run tools/build-hosted-lab.mjs before packaging; ordinary DWC builds are not mock-safe');
if (JSON.parse(readFileSync(join(upstream,'package.json'),'utf8')).version !== '3.7.0') throw new Error('Final DWC required');
// Continuity is opt-in. Verify a separately configured workspace before reading its committed assets.
const previousCommit = process.argv.find(arg => arg.startsWith('--previous-commit='))?.slice('--previous-commit='.length);
const priorWorkspace = process.env.MILLDECK_LAB_PREVIOUS_WORKSPACE;
const expectedIdentity = process.env.MILLDECK_LAB_EXPECTED_IDENTITY;
const retainAll = process.argv.includes('--retain-all-previous-assets');
const previousAssets = new Map();
if (previousCommit !== undefined || priorWorkspace || expectedIdentity || retainAll) {
  if (!/^[a-f0-9]{40}$/.test(previousCommit ?? '') || !priorWorkspace || !expectedIdentity)
    throw new Error('Continuity requires a prior workspace, expected identity and exact commit');
  if (!/^\.lab\/[\w-]+$/.test(priorWorkspace)) throw new Error('Choose an isolated prior workspace under .lab');
  const prior = join(root, priorWorkspace);
  if (prior === site || realpathSync(prior) !== prior) throw new Error('Unsafe prior workspace');
  const metadata = JSON.parse(readFileSync(join(prior, '.openai/hosting.json'), 'utf8'));
  if (metadata.project_id !== expectedIdentity) throw new Error('Wrong hosting identity');
  const git = args => execFileSync('git', ['-C', prior, ...args], { maxBuffer: 64 * 1024 * 1024 });
  const top = realpathSync(git(['rev-parse', '--show-toplevel']).toString().trim());
  if (top !== prior) throw new Error('Expected an independent prior Git workspace');
  const manifest = JSON.parse(git(['show', `${previousCommit}:dist/lab-build.json`]).toString());
  if (manifest.hostedMock !== true || manifest.controllerConnection !== false) throw new Error('Prior assets must be mock-only');
  const previousPaths = (retainAll ? null : manifest.currentAssets) ?? git(['ls-tree', '-r', '--name-only', previousCommit, 'dist/js', 'dist/css']).toString().trim().split(/\r?\n/).filter(path => /\.(js|css|map)$/.test(path));
  for (const path of previousPaths) {
    if (typeof path !== 'string' || !/^dist\/(js|css)\/[\w.-]+\.(js|css|map)$/.test(path)) throw new Error('Unexpected prior asset path');
    previousAssets.set(path.slice(5), git(['show', `${previousCommit}:${path}`]));
  }
}
if (!existsSync(site)) mkdirSync(site);
if (lstatSync(site).isSymbolicLink() || realpathSync(site) !== site) throw new Error('Unsafe output workspace');
mkdirSync(destination); // Require a fresh output. Keep any prior build intact.
for (const name of readdirSync(join(upstream,'dist'))) {
  if (['css','fonts','js','favicon.ico','index.html','service-worker.js'].includes(name) || /^workbox-[\w-]+\.js$/.test(name)) cpSync(join(upstream,'dist',name),join(destination,name),{recursive:true});
}
const htmlPath=join(destination,'index.html');
const originalHtml=readFileSync(htmlPath,'utf8');
if (!originalHtml.includes('<title>Duet Web Control</title>')) throw new Error('Cannot insert the mock network guard');
const html=originalHtml.replace('<title>Duet Web Control</title>','<title>MillDeck Mock Lab Â· DWC 3.7.0</title>\n    <meta http-equiv="Content-Security-Policy" content="connect-src \'self\'">\n    <script src="/mock-network-guard.js"></script>');
writeFileSync(htmlPath,html);
cpSync(join(root,'tools/mock-network-guard.js'),join(destination,'mock-network-guard.js'));
cpSync(join(root,'plugin/dwc/licenses'),join(destination,'licenses'),{recursive:true});
mkdirSync(join(destination,'samples'));
for (const name of ['viewer-reference-mm.g','viewer-modal-mm.g','viewer-inch.g','README.md']) cpSync(join(root,'fixtures/gcode',name),join(destination,'samples',name));
const plugin=JSON.parse(readFileSync(join(root,'plugin/plugin.json'),'utf8'));
for (const dir of ['js','css']) for (const name of readdirSync(join(destination,dir))) if (name.endsWith('.gz')) rmSync(join(destination,dir,name));
const currentAssets=['js','css'].flatMap(dir => readdirSync(join(destination,dir)).map(name => `dist/${dir}/${name}`));
let retainedAssets=0;
for(const [path,bytes] of previousAssets) if(!existsSync(join(destination,path))) { writeFileSync(join(destination,path),bytes); retainedAssets++; }
writeFileSync(join(destination,'lab-build.json'),JSON.stringify({dwc:'3.7.0',plugin:plugin.version,controllerConnection:false,hostedMock:true,currentAssets,retainedAssets,previousPublishedCommit:previousCommit ?? null},null,2)+'\n');
console.log(`Retained ${retainedAssets} previous published assets for service-worker continuity`);
console.log(`Prepared static Hosted Mock Lab: DWC 3.7.0 / plugin ${plugin.version}`);
