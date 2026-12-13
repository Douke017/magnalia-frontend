import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderOpenApiTypes } from './generate-openapi-types.js';

const argPath = process.argv[2] ?? process.env['OPENAPI_CONTRACT_PATH'];
const defaultPath = resolve(process.cwd(), 'contracts/openapi.json');
const contractPath = argPath ? resolve(process.cwd(), argPath) : defaultPath;
const generatedTypesPath = resolve(
  process.cwd(),
  'src/app/core/contracts/openapi.generated.ts',
);

let doc;
if (argPath && /^https?:\/\//i.test(argPath)) {
  const res = await fetch(argPath);
  if (!res.ok) {
    console.error(
      `[contract:check] ERROR: Could not download OpenAPI from ${argPath} (HTTP ${res.status})`,
    );
    process.exit(1);
  }
  doc = await res.json();
} else {
  if (!existsSync(contractPath)) {
    console.warn(
      `[contract:check] Warning: ${contractPath} does not exist. Publish backend/contracts/openapi.json or provide a URL such as http://localhost:3000/api/docs-json.`,
    );
    process.exit(2);
  }
  doc = JSON.parse(readFileSync(contractPath, 'utf8'));
}

let expectedGeneratedTs;
try {
  expectedGeneratedTs = await renderOpenApiTypes(doc);
} catch (err) {
  console.error('[contract:check] OpenAPI compatibility error:');
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

if (!existsSync(generatedTypesPath)) {
  console.error(
    `[contract:check] ERROR: missing ${generatedTypesPath}. Run 'npm run contract:generate'.`,
  );
  process.exit(1);
}

const currentGeneratedTs = readFileSync(generatedTypesPath, 'utf8');
if (
  currentGeneratedTs.replace(/\r\n/g, '\n') !==
  expectedGeneratedTs.replace(/\r\n/g, '\n')
) {
  console.error(
    `[contract:check] ERROR: ${generatedTypesPath} is out of date with ${argPath ?? contractPath}. Run 'npm run contract:generate'.`,
  );
  process.exit(1);
}

const tscEntrypoint = resolve(process.cwd(), 'node_modules/typescript/bin/tsc');
if (!existsSync(tscEntrypoint)) {
  console.error(
    `[contract:check] ERROR: TypeScript compiler not found at ${tscEntrypoint}. Run 'npm ci'.`,
  );
  process.exit(1);
}

try {
  execFileSync(
    process.execPath,
    [tscEntrypoint, '--noEmit', '-p', 'tsconfig.app.json'],
    {
      cwd: process.cwd(),
      stdio: 'pipe',
      shell: false,
    },
  );
} catch (err) {
  console.error(
    '[contract:check] ERROR: the types consumed by Angular are incompatible with the OpenAPI contract:',
  );
  const stdout = err?.stdout ? String(err.stdout) : '';
  const stderr = err?.stderr ? String(err.stderr) : '';
  if (stdout.trim()) console.error(stdout.trim());
  if (stderr.trim()) console.error(stderr.trim());
  process.exit(1);
}

console.log(
  `[contract:check] OK: the generated types match the OpenAPI contract and the Angular type check passed (${argPath ?? contractPath}).`,
);
