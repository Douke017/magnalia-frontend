import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const browserDist = resolve(process.cwd(), 'dist/frontend/browser');
const runtimeConfigPath = resolve(browserDist, 'runtime-config.js');
const indexHtmlPath = resolve(browserDist, 'index.html');
const ngswJsonPath = resolve(browserDist, 'ngsw.json');
const ngswWorkerPath = resolve(browserDist, 'ngsw-worker.js');

if (!existsSync(runtimeConfigPath) || !existsSync(indexHtmlPath)) {
  process.exit(0);
}

let stampedSwFilename = '';
let ngswHash = '';

if (existsSync(ngswJsonPath) && existsSync(ngswWorkerPath)) {
  const initialNgswRaw = readFileSync(ngswJsonPath);
  ngswHash = createHash('sha256').update(initialNgswRaw).digest('hex').slice(0, 10);
  stampedSwFilename = `ngsw-worker.${ngswHash}.js`;
}

let runtimeText = readFileSync(runtimeConfigPath, 'utf8');
if (stampedSwFilename) {
  const match = runtimeText.match(/window\.__MAGNALIA_CONFIG__\s*=\s*(\{.*\})\s*;/);
  if (match) {
    const parsed = JSON.parse(match[1]);
    parsed.serviceWorkerUrl = stampedSwFilename;
    runtimeText = `window.__MAGNALIA_CONFIG__ = ${JSON.stringify(parsed)};\n`;
    writeFileSync(runtimeConfigPath, runtimeText, 'utf8');
  }
}

const runtimeBuf = Buffer.from(runtimeText, 'utf8');
const runtimeHash = createHash('sha256').update(runtimeBuf).digest('hex').slice(0, 10);
const hashedRuntimeFilename = `runtime-config.${runtimeHash}.js`;
writeFileSync(resolve(browserDist, hashedRuntimeFilename), runtimeBuf);

const originalIndex = readFileSync(indexHtmlPath, 'utf8');
const updatedIndex = originalIndex.replace(
  /<script\s+src="runtime-config(?:\.[0-9a-f]{10})?\.js"><\/script>/,
  `<script src="${hashedRuntimeFilename}"></script>`,
);

if (updatedIndex !== originalIndex) {
  writeFileSync(indexHtmlPath, updatedIndex, 'utf8');
}

if (ngswHash && existsSync(ngswJsonPath) && existsSync(ngswWorkerPath)) {
  const ngsw = JSON.parse(readFileSync(ngswJsonPath, 'utf8'));
  if (ngsw?.hashTable && typeof ngsw.hashTable === 'object') {
    ngsw.hashTable['/index.html'] = createHash('sha1')
      .update(readFileSync(indexHtmlPath))
      .digest('hex');
  }
  const serializedNgsw = `${JSON.stringify(ngsw, null, 2)}\n`;
  const stampedNgswJsonFilename = `ngsw.${ngswHash}.json`;
  writeFileSync(ngswJsonPath, serializedNgsw, 'utf8');
  writeFileSync(resolve(browserDist, stampedNgswJsonFilename), serializedNgsw, 'utf8');

  const workerSource = readFileSync(ngswWorkerPath, 'utf8');
  const stampedWorkerSource = workerSource.replace(
    '"ngsw.json?ngsw-cache-bust="',
    `"${stampedNgswJsonFilename}?ngsw-cache-bust="`,
  );
  writeFileSync(resolve(browserDist, stampedSwFilename), stampedWorkerSource, 'utf8');
}

console.log(
  `[stamp-dist-runtime-config] Stamped ${hashedRuntimeFilename}${stampedSwFilename ? ` and ${stampedSwFilename}` : ''} into dist.`,
);
