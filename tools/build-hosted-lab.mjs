import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
const upstream = resolve(import.meta.dirname, '../.upstream/DuetWebControl-3.7.0');
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
  cwd: upstream, env: { ...process.env, VITE_DWCCNC_HOSTED_LAB: '1' }, stdio: 'inherit',
});
const index = readFileSync(resolve(upstream, 'dist/index.html'));
writeFileSync(resolve(upstream, 'dist/hosted-build-proof.json'), JSON.stringify({
  hostedMock: true, indexSha256: createHash('sha256').update(index).digest('hex'),
}) + '\n');
