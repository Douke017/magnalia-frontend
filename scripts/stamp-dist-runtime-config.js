import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const browserDist = resolve(process.cwd(), 'dist/frontend/browser');
const file = (name) => resolve(browserDist, name);
const digest = (name, algorithm = 'sha1') =>
  createHash(algorithm)
    .update(readFileSync(file(name)))
    .digest('hex');

const runtime = 'runtime-config.js';
const stampedRuntime = `runtime-config.${digest(runtime, 'sha256').slice(0, 10)}.js`;
copyFileSync(file(runtime), file(stampedRuntime));
const index = readFileSync(file('index.html'), 'utf8').replace(
  /<script\s+src="runtime-config(?:\.[0-9a-f]{10})?\.js"><\/script>/,
  `<script src="${stampedRuntime}"></script>`,
);
if (!index.includes(`src="${stampedRuntime}"`)) throw new Error('Runtime script missing');
writeFileSync(file('index.html'), index);

// Angular must always check the current ngsw.json at a stable URL.
const manifest = JSON.parse(readFileSync(file('ngsw.json'), 'utf8'));
const app = manifest.assetGroups.find((group) => group.name === 'app');
const asset = '/' + stampedRuntime;
if (!app.urls.includes(asset)) app.urls.push(asset);
manifest.hashTable[asset] = digest(stampedRuntime);
manifest.hashTable['/index.html'] = digest('index.html');
writeFileSync(file('ngsw.json'), JSON.stringify(manifest, null, 2) + '\n');

// Migration for clients still controlled by the last pinned production worker.
copyFileSync(file('ngsw.json'), file('ngsw.57ff42a1f4.json'));
copyFileSync(file('ngsw-worker.js'), file('ngsw-worker.57ff42a1f4.js'));
