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
import { validateOpenApiContract } from './openapi-contract-rules.js';

export async function renderOpenApiTypes(doc) {
  validateOpenApiContract(doc);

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
        '@hey-api/openapi-ts did not generate types.gen.ts for the supplied contract.',
      );
    }

    return readFileSync(generatedFile, 'utf8');
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runCli() {
  const inputArg = process.argv[2] ?? process.env['OPENAPI_CONTRACT_PATH'];
  const contractPath = inputArg
    ? resolve(process.cwd(), inputArg)
    : resolve(process.cwd(), 'contracts/openapi.json');
  const outputPath = resolve(
    process.cwd(),
    'src/app/core/contracts/openapi.generated.ts',
  );

  if (!existsSync(contractPath)) {
    console.error(`[contract:generate] ERROR: file not found at ${contractPath}`);
    process.exit(1);
  }

  const doc = JSON.parse(readFileSync(contractPath, 'utf8'));
  const content = await renderOpenApiTypes(doc);
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, content, 'utf8');
  console.log(
    `[contract:generate] OK: generated types at ${outputPath} with @hey-api/openapi-ts from ${contractPath}.`,
  );
}

const isDirectCli =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectCli) {
  await runCli();
}
