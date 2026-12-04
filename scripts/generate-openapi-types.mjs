import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient } from '@hey-api/openapi-ts';
import { validarContratoOpenApi } from './openapi-contract-rules.mjs';

export async function renderOpenApiTypes(doc) {
  validarContratoOpenApi(doc);

  const tempDir = mkdtempSync(join(tmpdir(), 'magnalia-openapi-ts-'));
  try {
    await createClient({
      input: doc,
      output: tempDir,
      plugins: ['@hey-api/typescript'],
      logs: { level: 'silent' },
    });

    const generatedFile = join(tempDir, 'types.gen.ts');
    if (!existsSync(generatedFile)) {
      throw new Error(
        '@hey-api/openapi-ts no generó types.gen.ts para el contrato suministrado.',
      );
    }

    return readFileSync(generatedFile, 'utf8');
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runCli() {
  const inputArg = process.argv[2];
  const contractPath = inputArg
    ? resolve(process.cwd(), inputArg)
    : resolve(process.cwd(), '../backend/contracts/openapi.json');
  const outputPath = resolve(
    process.cwd(),
    'src/app/core/contracts/openapi.generated.ts',
  );

  if (!existsSync(contractPath)) {
    console.error(`[contract:generate] ERROR: no existe ${contractPath}`);
    process.exit(1);
  }

  const doc = JSON.parse(readFileSync(contractPath, 'utf8'));
  const content = await renderOpenApiTypes(doc);
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, content, 'utf8');
  console.log(
    `[contract:generate] OK: tipos generados con @hey-api/openapi-ts en ${outputPath} desde ${contractPath}.`,
  );
}

const isDirectCli =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectCli) {
  await runCli();
}
