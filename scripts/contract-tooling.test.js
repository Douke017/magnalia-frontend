import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { renderOpenApiTypes } from './generate-openapi-types.js';
import { validarContratoOpenApi } from './openapi-contract-rules.js';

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

function copyFrontendWorkspace(targetDir) {
  mkdirSync(targetDir, { recursive: true });
  cpSync(resolve(FRONTEND_ROOT, 'scripts'), join(targetDir, 'scripts'), {
    recursive: true,
  });
  cpSync(resolve(FRONTEND_ROOT, 'src'), join(targetDir, 'src'), {
    recursive: true,
  });
  for (const file of ['package.json', 'tsconfig.json', 'tsconfig.app.json']) {
    cpSync(resolve(FRONTEND_ROOT, file), join(targetDir, file));
  }
  symlinkSync(
    resolve(FRONTEND_ROOT, 'node_modules'),
    join(targetDir, 'node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
}

test('P2-1: campo obligatorio nullable (aula) se emite como string | null y tsc exige tratar el null', async () => {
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
export function leerAulaSinTratarNull(p: ParaleloResumenDto): string {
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
    assert.notEqual(
      res.status,
      0,
      'tsc debe rechazar p.aula.toUpperCase() cuando aula admite null',
    );
    assert.match(`${res.stdout}\n${res.stderr}`, /TS18047|possibly 'null'|null/i);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('P2-2: agregar enum EstadoExamen, regenerar tipos y compilar el cliente Angular completo pasa sin errores', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'magnalia-p2-enum-'));
  const workDir = join(tempRoot, 'frontend');
  try {
    copyFrontendWorkspace(workDir);

    const doc = loadRealContract();
    doc.components.schemas.EstadoExamen = {
      type: 'string',
      enum: ['BORRADOR', 'PUBLICADO', 'CERRADO'],
    };
    const mutatedOpenApiPath = join(tempRoot, 'openapi-con-enum.json');
    writeFileSync(mutatedOpenApiPath, JSON.stringify(doc, null, 2), 'utf8');

    // 1. Regenerar los tipos del cliente desde el contrato con el nuevo enum
    const genOut = execFileSync(
      process.execPath,
      [join(workDir, 'scripts/generate-openapi-types.js'), mutatedOpenApiPath],
      { cwd: workDir, encoding: 'utf8', shell: false },
    );
    assert.match(genOut, /\[contract:generate\] OK/);

    const generatedTs = readFileSync(
      join(workDir, 'src/app/core/contracts/openapi.generated.ts'),
      'utf8',
    );
    assert.match(
      generatedTs,
      /export type EstadoExamen\s*=\s*'BORRADOR'\s*\|\s*'PUBLICADO'\s*\|\s*'CERRADO'/,
    );

    // 2. Verificar el contrato y compilar todo el cliente (tsconfig.app.json)
    const checkOut = execFileSync(
      process.execPath,
      [join(workDir, 'scripts/verify-openapi-contract.js'), mutatedOpenApiPath],
      { cwd: workDir, encoding: 'utf8', shell: false },
    );
    assert.match(checkOut, /\[contract:check\] OK/);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('P2-3: contract:check pasa desde una carpeta llamada "Proyecto de Grado" y rechaza campo ausente en el cliente', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'magnalia-p2-space-'));
  const spacedDir = join(tempRoot, 'Proyecto de Grado');
  try {
    copyFrontendWorkspace(spacedDir);

    // 1. Contrato vigente desde "Proyecto de Grado" debe pasar (exit 0)
    const okOutput = execFileSync(
      process.execPath,
      [join(spacedDir, 'scripts/verify-openapi-contract.js'), OPENAPI_PATH],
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
      [join(spacedDir, 'scripts/verify-openapi-contract.js'), OPENAPI_PATH],
      { cwd: spacedDir, encoding: 'utf8', shell: false },
    );
    assert.equal(failRes.status, 1);
    assert.match(`${failRes.stdout}\n${failRes.stderr}`, /TS2322/);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('P2-4: renombrar el campo multipart de archivo a documento en OpenAPI hace fallar contract:check', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'magnalia-p2-multipart-'));
  const workDir = join(tempRoot, 'frontend');
  try {
    copyFrontendWorkspace(workDir);

    const doc = loadRealContract();
    const schema = doc.components.schemas.ImportacionNomina;
    schema.properties = { documento: schema.properties.archivo };
    schema.required = ['documento'];
    const mutatedOpenApiPath = join(tempRoot, 'openapi-documento.json');
    writeFileSync(mutatedOpenApiPath, JSON.stringify(doc, null, 2), 'utf8');

    execFileSync(
      process.execPath,
      [join(workDir, 'scripts/generate-openapi-types.js'), mutatedOpenApiPath],
      { cwd: workDir, encoding: 'utf8', shell: false },
    );

    const failRes = spawnSync(
      process.execPath,
      [join(workDir, 'scripts/verify-openapi-contract.js'), mutatedOpenApiPath],
      { cwd: workDir, encoding: 'utf8', shell: false },
    );
    assert.equal(failRes.status, 1);
    assert.match(`${failRes.stdout}\n${failRes.stderr}`, /TS2322/);
    assert.match(`${failRes.stdout}\n${failRes.stderr}`, /archivo|documento/);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('P2-5: quitar cabecera Location del 202 de alta de examen hace fallar la validacion estructural', () => {
  const doc = loadRealContract();
  delete doc.paths['/api/paralelos/{id}/examenes'].post.responses['202'].headers
    .Location;

  assert.throws(
    () => validarContratoOpenApi(doc),
    /POST \/api\/paralelos\/\{id\}\/examenes \[202\]: falta la cabecera de respuesta 'Location'/,
  );
});

test('P2-6: alterar patrones cerrados de codigo/designacion o quitar DELETE de elemento hace fallar la validacion estructural', () => {
  const docPatrones = loadRealContract();
  docPatrones.components.schemas.AltaMateriaParaleloDto.properties.codigo.pattern =
    '^[A-Z]+$';
  docPatrones.components.schemas.AltaParalelo.properties.designacion.pattern =
    '^Paralelo [A-Z]$';

  assert.throws(() => validarContratoOpenApi(docPatrones), (err) => {
    assert.match(err.message, /AltaMateriaParaleloDto\.codigo/);
    assert.match(err.message, /AltaParalelo\.designacion/);
    return true;
  });

  const docSinDelete = loadRealContract();
  delete docSinDelete.paths['/api/paralelos/{id}/elementos/{elementoId}'];
  assert.throws(
    () => validarContratoOpenApi(docSinDelete),
    /Falta la operación DELETE \/api\/paralelos\/\{id\}\/elementos\/\{elementoId\}/,
  );
});

test('P2-7: romper el contrato 3.2 de cuadernillos (Location, maxItems o campo de CuadernilloFase1) hace fallar la verificacion', () => {
  const docSinLocation = loadRealContract();
  delete docSinLocation.paths[
    '/api/paralelos/{id}/examenes/{examenId}/cuadernillos'
  ].post.responses['202'].headers.Location;
  docSinLocation.components.schemas.CargaCuadernillo.properties.paginas.maxItems = 5;

  assert.throws(() => validarContratoOpenApi(docSinLocation), (err) => {
    assert.match(
      err.message,
      /POST \/api\/paralelos\/\{id\}\/examenes\/\{examenId\}\/cuadernillos \[202\]: falta la cabecera de respuesta 'Location'/,
    );
    assert.match(
      err.message,
      /CargaCuadernillo\.paginas: debe exigir minItems 1 y maxItems 10/,
    );
    return true;
  });

  const tempRoot = mkdtempSync(join(tmpdir(), 'magnalia-p2-cuadernillo-'));
  const workDir = join(tempRoot, 'frontend');
  try {
    copyFrontendWorkspace(workDir);

    const doc = loadRealContract();
    const schema = doc.components.schemas.CuadernilloFase1;
    schema.properties.revision = schema.properties.version;
    delete schema.properties.version;
    schema.required = schema.required.map((field) =>
      field === 'version' ? 'revision' : field,
    );
    const mutatedOpenApiPath = join(tempRoot, 'openapi-cuadernillo.json');
    writeFileSync(mutatedOpenApiPath, JSON.stringify(doc, null, 2), 'utf8');

    execFileSync(
      process.execPath,
      [join(workDir, 'scripts/generate-openapi-types.js'), mutatedOpenApiPath],
      { cwd: workDir, encoding: 'utf8', shell: false },
    );

    const failRes = spawnSync(
      process.execPath,
      [join(workDir, 'scripts/verify-openapi-contract.js'), mutatedOpenApiPath],
      { cwd: workDir, encoding: 'utf8', shell: false },
    );
    assert.equal(failRes.status, 1);
    assert.match(`${failRes.stdout}\n${failRes.stderr}`, /TS2339|TS2322/);
    assert.match(`${failRes.stdout}\n${failRes.stderr}`, /version/);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
