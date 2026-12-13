import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const rawApiUrl = (process.env['MAGNALIA_API_URL'] ?? '').trim().replace(/\/+$/, '');
if (rawApiUrl && !/^https?:\/\/[^/\s]+$/i.test(rawApiUrl)) {
  console.error(
    `[config:runtime] ERROR: MAGNALIA_API_URL must be an origin like https://api.example.com (received "${rawApiUrl}").`,
  );
  process.exit(1);
}

const outPath = resolve(process.cwd(), 'public/runtime-config.js');
mkdirSync(dirname(outPath), { recursive: true });
const payload = JSON.stringify({ apiBaseUrl: rawApiUrl });
writeFileSync(outPath, `window.__MAGNALIA_CONFIG__ = ${payload};\n`, 'utf8');
console.log(
  `[config:runtime] OK: wrote ${outPath} (apiBaseUrl=${rawApiUrl || '<same-origin>'}).`,
);
