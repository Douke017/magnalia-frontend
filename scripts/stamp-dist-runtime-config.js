import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const browserDist = resolve(process.cwd(), 'dist/frontend/browser');
const runtimeConfigPath = resolve(browserDist, 'runtime-config.js');
const indexHtmlPath = resolve(browserDist, 'index.html');
const ngswJsonPath = resolve(browserDist, 'ngsw.json');

if (!existsSync(runtimeConfigPath) || !existsSync(indexHtmlPath)) {
  process.exit(0);
}

const runtimeBuf = readFileSync(runtimeConfigPath);
const hash = createHash('sha256').update(runtimeBuf).digest('hex').slice(0, 10);
const hashedFilename = `runtime-config.${hash}.js`;
writeFileSync(resolve(browserDist, hashedFilename), runtimeBuf);

const originalIndex = readFileSync(indexHtmlPath, 'utf8');
const updatedIndex = originalIndex.replace(
  /<script\s+src="runtime-config\.js"><\/script>/,
  `<script src="${hashedFilename}"></script>`,
);

if (updatedIndex !== originalIndex) {
  writeFileSync(indexHtmlPath, updatedIndex, 'utf8');
  if (existsSync(ngswJsonPath)) {
    const ngsw = JSON.parse(readFileSync(ngswJsonPath, 'utf8'));
    if (ngsw?.hashTable && typeof ngsw.hashTable === 'object') {
      ngsw.hashTable['/index.html'] = createHash('sha1')
        .update(readFileSync(indexHtmlPath))
        .digest('hex');
      writeFileSync(ngswJsonPath, `${JSON.stringify(ngsw, null, 2)}\n`, 'utf8');
    }
  }
  console.log(`[stamp-dist-runtime-config] Stamped ${hashedFilename} into index.html and ngsw.json.`);
}
