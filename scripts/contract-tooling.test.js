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
import { validateOpenApiContract } from './openapi-contract-rules.js';

const FRONTEND_ROOT = process.cwd();
const OPENAPI_PATH = resolve(FRONTEND_ROOT, '../backend/contracts/openapi.json');
const FROZEN_PATH = resolve(
  FRONTEND_ROOT,
  '../openspec/changes/corregir-cuadernillos-fase-1/contratos/openapi.candidato.json',
);
const TSC_ENTRYPOINT = resolve(FRONTEND_ROOT, 'node_modules/typescript/bin/tsc');
const REPORT_ROUTE = '/api/paralelos/{id}/examenes/{examenId}/cuadernillos/{cuadernilloId}/informe';
const EXAM_ROUTE = '/api/paralelos/{id}/examenes/{examenId}';
const CONFIRMATION_ROUTE = EXAM_ROUTE + '/referencia/confirmaciones';
const EVENTS_ROUTE = EXAM_ROUTE + '/eventos';

function loadFrozenContract() {
  return JSON.parse(readFileSync(FROZEN_PATH, 'utf8'));
}

function loadPublishedContract() {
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

test('P2-1: emits the required nullable aula field and requires consumers to handle null', async () => {
  const doc = loadPublishedContract();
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
export function readRoomWithoutNullCheck(p: ParaleloResumenDto): string {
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
      'tsc must reject p.aula.toUpperCase() when aula is nullable',
    );
    assert.match(`${res.stdout}\n${res.stderr}`, /TS18047|possibly 'null'|null/i);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('P2-2: adds the EstadoExamen enum, regenerates types and compiles the Angular client', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'magnalia-p2-enum-'));
  const workDir = join(tempRoot, 'frontend');
  try {
    copyFrontendWorkspace(workDir);

    const doc = loadPublishedContract();
    doc.components.schemas.EstadoExamen = {
      type: 'string',
      enum: ['BORRADOR', 'PUBLICADO', 'CERRADO'],
    };
    const mutatedOpenApiPath = join(tempRoot, 'openapi-with-enum.json');
    writeFileSync(mutatedOpenApiPath, JSON.stringify(doc, null, 2), 'utf8');

    // Regenerate client types from the contract with the new enum.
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

    // Verify the contract and type-check the entire client.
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

test('P2-3: checks the contract from a path with spaces and rejects a field missing from the contract', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'magnalia-p2-space-'));
  const spacedDir = join(tempRoot, 'Proyecto de Grado');
  try {
    copyFrontendWorkspace(spacedDir);

    // Regenerate the contract that the current Angular client consumes.
    execFileSync(
      process.execPath,
      [join(spacedDir, 'scripts/generate-openapi-types.js'), OPENAPI_PATH],
      { cwd: spacedDir, encoding: 'utf8', shell: false },
    );
    const okOutput = execFileSync(
      process.execPath,
      [join(spacedDir, 'scripts/verify-openapi-contract.js'), OPENAPI_PATH],
      { cwd: spacedDir, encoding: 'utf8', shell: false },
    );
    assert.match(okOutput, /\[contract:check\] OK/);

    // Requiring the missing aula field in the client model must exit with status 1.
    const modelPath = join(
      spacedDir,
      'src/app/features/sections/data-access/section-summary.model.ts',
    );
    const originalModel = readFileSync(modelPath, 'utf8');
    writeFileSync(
      modelPath,
      originalModel.replace(
        'export type SectionSummary = SectionSummaryDto;',
        'export interface SectionSummary extends SectionSummaryDto { readonly aula: string; }',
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

test('P2-4: rejects a change of the multipart field from archivo to documento', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'magnalia-p2-multipart-'));
  const workDir = join(tempRoot, 'frontend');
  try {
    copyFrontendWorkspace(workDir);

    const doc = loadPublishedContract();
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

test('P2-5: rejects a missing Location header on the exam registration response', () => {
  const doc = loadPublishedContract();
  delete doc.paths['/api/paralelos/{id}/examenes'].post.responses['202'].headers.Location;

  assert.throws(
    () => validateOpenApiContract(doc),
    /POST \/api\/paralelos\/\{id\}\/examenes \[202\]: missing response header 'Location'/,
  );
});

test('P2-6: rejects changes to code and designation patterns and removal of the element DELETE operation', () => {
  const patternsDoc = loadPublishedContract();
  patternsDoc.components.schemas.AltaMateriaParaleloDto.properties.codigo.pattern = '^[A-Z]+$';
  patternsDoc.components.schemas.AltaParalelo.properties.designacion.pattern = '^Paralelo [A-Z]$';

  assert.throws(
    () => validateOpenApiContract(patternsDoc),
    (err) => {
      assert.match(err.message, /AltaMateriaParaleloDto\.codigo/);
      assert.match(err.message, /AltaParalelo\.designacion/);
      return true;
    },
  );

  const docWithoutDelete = loadPublishedContract();
  delete docWithoutDelete.paths['/api/paralelos/{id}/elementos/{elementoId}'];
  assert.throws(
    () => validateOpenApiContract(docWithoutDelete),
    /Missing operation DELETE \/api\/paralelos\/\{id\}\/elementos\/\{elementoId\}/,
  );
});

test('P2-7: rejects changes to booklet Location, page limits or the CuadernilloFase1 response', () => {
  const docWithoutLocation = loadPublishedContract();
  delete docWithoutLocation.paths['/api/paralelos/{id}/examenes/{examenId}/cuadernillos'].post
    .responses['202'].headers.Location;
  docWithoutLocation.components.schemas.CargaCuadernillo.properties.paginas.maxItems = 5;

  assert.throws(() => validateOpenApiContract(docWithoutLocation), (err) => {
    assert.match(
      err.message,
      /POST \/api\/paralelos\/\{id\}\/examenes\/\{examenId\}\/cuadernillos \[202\]: missing response header 'Location'/,
    );
    assert.match(
      err.message,
      /CargaCuadernillo\.paginas: must require minItems 1 and maxItems 10/,
    );
    return true;
  });

  const tempRoot = mkdtempSync(join(tmpdir(), 'magnalia-p2-cuadernillo-'));
  const workDir = join(tempRoot, 'frontend');
  try {
    copyFrontendWorkspace(workDir);

    const doc = loadPublishedContract();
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

test('checks all 25 published method and path pairs against the frozen contract', () => {
  const frozen = loadFrozenContract();
  const published = loadPublishedContract();
  const methods = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
  const operations = (contract) =>
    Object.entries(contract.paths)
      .flatMap(([path, route]) =>
        Object.keys(route).filter((method) => methods.includes(method))
          .map((method) => method + ' ' + path),
      )
      .sort();
  assert.equal(operations(published).length, 25);
  assert.deepEqual(operations(published), operations(frozen));
  assert.deepEqual(validateOpenApiContract(published), { ok: true });
});

test('validates the published authenticated PDF operation', () => {
  const doc = loadPublishedContract();
  const operation = doc.paths[REPORT_ROUTE].get;
  operation.operationId = 'obtenerInforme';
  operation.security = [];
  operation.parameters.find((param) => param.name === 'cuadernilloId').required = false;
  delete operation.responses['503'];
  operation.responses['409'].content['application/json'].schema = {
    $ref: '#/components/schemas/ApiErrorDto',
  };
  assert.throws(() => validateOpenApiContract(doc), {
    message:
      /(?=.*cookie 'sesion_docente')(?=.*operationId 'descargarInformeFase1')(?=.*parameter 'cuadernilloId')(?=.*\[409\].*ErrorFase1)(?=.*missing HTTP response 503)/s,
  });

  delete doc.paths[REPORT_ROUTE];
  assert.throws(
    () => validateOpenApiContract(doc),
    (error) => error.message.includes(`Missing operation GET ${REPORT_ROUTE}`),
  );
});

test('validates versioned reference confirmation and the authenticated exam stream', () => {
  const doc = loadPublishedContract();
  const confirmation = doc.paths[CONFIRMATION_ROUTE].post;
  confirmation.parameters.find(({ name }) => name === 'Idempotency-Key').required = false;
  delete confirmation.responses['201'].headers.Location;
  confirmation.responses['409'].content['application/json'].schema.$ref =
    '#/components/schemas/ErrorFase1';
  doc.components.schemas.ConfirmacionReferencia.required =
    doc.components.schemas.ConfirmacionReferencia.required.filter(
      (field) => field !== 'referenciaVersionBase',
    );

  const stream = doc.paths[EVENTS_ROUTE].get;
  stream.security = [];
  stream.responses['200'].content['text/event-stream'].schema['x-event-data'].oneOf.pop();

  assert.throws(() => validateOpenApiContract(doc), (error) => [
    'missing required header',
    "missing response header 'Location'",
    'must return #/components/schemas/ConflictoConfirmacionReferencia',
    "the field 'referenciaVersionBase' must appear in 'required'",
    "must declare security using cookie 'sesion_docente'",
    'must describe both exam event schemas',
  ].every((message) => error.message.includes(message)));

  delete doc.paths[CONFIRMATION_ROUTE];
  delete doc.paths[EVENTS_ROUTE];
  assert.throws(() => validateOpenApiContract(doc), (error) =>
    error.message.includes('Missing operation POST ' + CONFIRMATION_ROUTE) &&
    error.message.includes('Missing operation GET ' + EVENTS_ROUTE),
  );
});

test('requires a stream for SSE success and JSON for each documented SSE error', () => {
  const doc = loadPublishedContract();
  const { responses } = doc.paths[EVENTS_ROUTE].get;
  const errorBody = { schema: { $ref: '#/components/schemas/ErrorFase1' } };
  const errorStatuses = ['400', '401', '404'];
  for (const status of errorStatuses) {
    responses[status].content = { 'application/json': errorBody };
  }
  assert.deepEqual(validateOpenApiContract(doc), { ok: true });

  for (const status of errorStatuses) {
    responses[status].content = { 'text/event-stream': errorBody };
    assert.throws(
      () => validateOpenApiContract(doc),
      (error) => error.message.includes('GET ' + EVENTS_ROUTE + ' [' + status + ']: missing JSON response body'),
    );
    responses[status].content = { 'application/json': errorBody };
  }

  responses['200'].content = { 'application/json': errorBody };
  assert.throws(
    () => validateOpenApiContract(doc),
    (error) => error.message.includes('GET ' + EVENTS_ROUTE + ' [200]: missing text/event-stream response body'),
  );
});

test('validates the required nullable compared reference in the published booklet detail', () => {
  const doc = loadPublishedContract();
  assert.deepEqual(validateOpenApiContract(doc), { ok: true });
  const detail = doc.components.schemas.DetalleCuadernilloFase1;
  const comparison = detail.properties.referenciaComparada;
  detail.required = detail.required.filter((field) => field !== 'referenciaComparada');
  comparison.nullable = false;
  comparison.properties.referenciaVersion.format = 'date';
  comparison.properties.cuadernilloVersion.minimum = 0;
  comparison.properties.ejercicios.items.$ref = '#/components/schemas/PasoReferencia';

  assert.throws(() => validateOpenApiContract(doc), (error) =>
    error.message.includes('referenciaComparada: must be required and nullable') &&
    error.message.includes('referenciaVersion: invalid format') &&
    error.message.includes('must describe the booklet version and the compared exercises'),
  );
});

test('4.3B: validates the PDF binary response and all three download headers', () => {
  const doc = loadPublishedContract();
  const response = doc.paths[REPORT_ROUTE].get.responses['200'];
  response.content['application/pdf'].schema.format = 'byte';
  response.headers['Cache-Control'].schema.example = 'public';
  response.headers['X-Content-Type-Options'].schema.example = 'sniff';
  delete response.headers['Content-Disposition'];

  assert.throws(() => validateOpenApiContract(doc), {
    message:
      /(?=.*binary schema.*application\/pdf)(?=.*missing response header.*Content-Disposition)(?=.*invalid schema or example.*Cache-Control)(?=.*invalid schema or example.*X-Content-Type-Options)/s,
  });
});
