import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderOpenApiTypes } from './generate-openapi-types.mjs';
import { validarContratoOpenApi } from './openapi-contract-rules.mjs';

const argPath = process.argv[2];
const defaultPath = resolve(process.cwd(), '../backend/contracts/openapi.json');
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
      `[contract:check] ERROR: No se pudo descargar OpenAPI desde ${argPath} (HTTP ${res.status})`,
    );
    process.exit(1);
  }
  doc = await res.json();
} else {
  if (!existsSync(contractPath)) {
    console.warn(
      `[contract:check] Aviso: no existe ${contractPath}. Publica backend/contracts/openapi.json o pasa una URL (ej. http://localhost:3000/api/docs-json).`,
    );
    process.exit(2);
  }
  doc = JSON.parse(readFileSync(contractPath, 'utf8'));
}

let expectedGeneratedTs;
try {
  validarContratoOpenApi(doc);
  expectedGeneratedTs = await renderOpenApiTypes(doc);
} catch (err) {
  console.error('[contract:check] ERROR de compatibilidad con OpenAPI:');
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

if (!existsSync(generatedTypesPath)) {
  console.error(
    `[contract:check] ERROR: falta ${generatedTypesPath}. Ejecuta 'npm run contract:generate'.`,
  );
  process.exit(1);
}

const currentGeneratedTs = readFileSync(generatedTypesPath, 'utf8');
if (
  currentGeneratedTs.replace(/\r\n/g, '\n') !==
  expectedGeneratedTs.replace(/\r\n/g, '\n')
) {
  console.error(
    `[contract:check] ERROR: ${generatedTypesPath} está desactualizado respecto a ${argPath ?? contractPath}. Ejecuta 'npm run contract:generate'.`,
  );
  process.exit(1);
}

const tscEntrypoint = resolve(process.cwd(), 'node_modules/typescript/bin/tsc');
if (!existsSync(tscEntrypoint)) {
  console.error(
    `[contract:check] ERROR: no se encontró el compilador TypeScript en ${tscEntrypoint}. Ejecuta 'npm ci'.`,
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
    '[contract:check] ERROR: los tipos consumidos por Angular no son compatibles con el contrato OpenAPI:',
  );
  const stdout = err?.stdout ? String(err.stdout) : '';
  const stderr = err?.stderr ? String(err.stderr) : '';
  if (stdout.trim()) console.error(stdout.trim());
  if (stderr.trim()) console.error(stderr.trim());
  process.exit(1);
}

console.log(
  `[contract:check] OK: contrato OpenAPI, tipos generados y compilación de tipos consumidos por Angular son compatibles (${argPath ?? contractPath}).`,
);
