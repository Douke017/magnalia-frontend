import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { renderOpenApiTypes } from './generate-openapi-types.mjs';

const FRONTEND_ROOT = process.cwd();
const OPENAPI_PATH = resolve(FRONTEND_ROOT, '../backend/contracts/openapi.json');
const TSC_ENTRYPOINT = resolve(FRONTEND_ROOT, 'node_modules/typescript/bin/tsc');

function loadRealContract() {
  return JSON.parse(readFileSync(OPENAPI_PATH, 'utf8'));
}

function runTscNoEmit(cwd, extraArgs = []) {
  return spawnSync(
    process.execPath,
    [TSC_ENTRYPOINT, '--noEmit', ...extraArgs],
    {
      cwd,
      encoding: 'utf8',
      shell: false,
    },
  );
}

test('P2-1: campo obligatorio nullable (aula) se emite como string | null y tsc impide llamar toUpperCase()', async () => {
  const doc = loadRealContract();
  doc.components.schemas.ParaleloResumenDto.properties.aula = {
    type: 'string',
    nullable: true,
  };
  doc.components.schemas.ParaleloResumenDto.required.push('aula');

  const generated = await renderOpenApiTypes(doc);
  assert.match(generated, /aula:\s*string\s*\|\s*null\s*;/);

  const tempDir = mkdtempSync(join(tmpdir(), 'magnalia-p2-nullable-'));
  try {
    writeFileSync(join(tempDir, 'openapi.generated.ts'), generated, 'utf8');
    writeFileSync(
      join(tempDir, 'consumer.ts'),
      `import type { ParaleloResumenDto } from './openapi.generated';
export function leerAula(p: ParaleloResumenDto): string {
  return p.aula.toUpperCase();
}
`,
      'utf8',
    );
    writeFileSync(
      join(tempDir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          target: 'ES2022',
          module: 'preserve',
          skipLibCheck: true,
        },
        include: ['./*.ts'],
      }),
      'utf8',
    );

    const res = runTscNoEmit(tempDir, ['-p', 'tsconfig.json']);
    assert.notEqual(res.status, 0, 'tsc debe rechazar p.aula.toUpperCase() cuando aula admite null');
    assert.match(`${res.stdout}\n${res.stderr}`, /TS18047|possibly 'null'|null/i);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('P2-2: agregar un esquema enum de texto EstadoExamen genera TypeScript valido y compila sin romper paralelos', async () => {
  const doc = loadRealContract();
  doc.components.schemas.EstadoExamen = {
    type: 'string',
    enum: ['BORRADOR', 'PUBLICADO', 'CERRADO'],
  };

  const generated = await renderOpenApiTypes(doc);
  assert.match(generated, /export type EstadoExamen\s*=\s*'BORRADOR'\s*\|\s*'PUBLICADO'\s*\|\s*'CERRADO'/);

  const tempDir = mkdtempSync(join(tmpdir(), 'magnalia-p2-enum-'));
  try {
    writeFileSync(join(tempDir, 'openapi.generated.ts'), generated, 'utf8');
    writeFileSync(
      join(tempDir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          target: 'ES2022',
          module: 'preserve',
          skipLibCheck: true,
        },
        include: ['./*.ts'],
      }),
      'utf8',
    );

    const res = runTscNoEmit(tempDir, ['-p', 'tsconfig.json']);
    assert.equal(
      res.status,
      0,
      `tsc debe compilar EstadoExamen sin errores: ${res.stdout}\n${res.stderr}`,
    );
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('P2-3: contract:check funciona en una ruta con espacios en Windows y rechaza campo extra en el cliente', () => {
  const spacedDir = mkdtempSync(join(tmpdir(), 'magnalia ruta con espacios '));
  try {
    cpSync(resolve(FRONTEND_ROOT, 'scripts'), join(spacedDir, 'scripts'), {
      recursive: true,
    });
    cpSync(resolve(FRONTEND_ROOT, 'src'), join(spacedDir, 'src'), {
      recursive: true,
    });
    for (const file of ['package.json', 'tsconfig.json', 'tsconfig.app.json']) {
      cpSync(resolve(FRONTEND_ROOT, file), join(spacedDir, file));
    }
    symlinkSync(
      resolve(FRONTEND_ROOT, 'node_modules'),
      join(spacedDir, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    // 1. Contrato vigente en ruta con espacios debe pasar (exit 0)
    const okOutput = execFileSync(
      process.execPath,
      [join(spacedDir, 'scripts/verify-openapi-contract.mjs'), OPENAPI_PATH],
      { cwd: spacedDir, encoding: 'utf8', shell: false },
    );
    assert.match(okOutput, /\[contract:check\] OK/);

    // 2. Exigir campo ausente (aula: string) en el modelo cliente debe fallar (exit 1)
    const modelPath = join(
      spacedDir,
      'src/app/features/paralelos/data-access/paralelo-resumen.model.ts',
    );
    const originalModel = readFileSync(modelPath, 'utf8');
    writeFileSync(
      modelPath,
      originalModel.replace(
        'export type ParaleloResumen = ParaleloResumenDto;',
        'export interface ParaleloResumen extends ParaleloResumenDto { readonly aula: string; }',
      ),
      'utf8',
    );

    const failRes = spawnSync(
      process.execPath,
      [join(spacedDir, 'scripts/verify-openapi-contract.mjs'), OPENAPI_PATH],
      { cwd: spacedDir, encoding: 'utf8', shell: false },
    );
    assert.equal(failRes.status, 1);
    assert.match(`${failRes.stdout}\n${failRes.stderr}`, /TS2322/);
  } finally {
    rmSync(spacedDir, { recursive: true, force: true });
  }
});
