import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

const APP_ROOT = resolve(process.cwd(), 'src/app');
const ALLOWED_SESSION_STORAGE = new Set([
  'core/config/api-url.ts',
  'core/auth/logout-pending-storage.token.ts',
]);

function collectTsFiles(dirPath) {
  const files = [];
  for (const entry of readdirSync(dirPath)) {
    const fullPath = join(dirPath, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...collectTsFiles(fullPath));
    } else if (
      fullPath.endsWith('.ts') &&
      !fullPath.endsWith('.spec.ts') &&
      !fullPath.endsWith('openapi.generated.ts')
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

const files = collectTsFiles(APP_ROOT);
const violations = [];

for (const filePath of files) {
  const relPath = relative(APP_ROOT, filePath).replaceAll('\\', '/');
  const text = readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(
    filePath,
    text,
    ts.ScriptTarget.ESNext,
    true,
    ts.ScriptKind.TS,
  );

  if (/\blocalStorage\b/.test(text)) {
    violations.push(`${relPath}: localStorage is forbidden`);
  }
  if (/\bsessionStorage\b/.test(text) && !ALLOWED_SESSION_STORAGE.has(relPath)) {
    violations.push(`${relPath}: sessionStorage is restricted to core auth tokens`);
  }

  function visit(node) {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      violations.push(`${relPath}: explicit 'any' is forbidden`);
    }
    if (ts.isConstructorDeclaration(node) && node.parameters.length > 0) {
      violations.push(`${relPath}: constructor parameter DI is forbidden (use inject())`);
    }
    if (ts.isDecorator(node)) {
      const expr = ts.isCallExpression(node.expression)
        ? node.expression.expression
        : node.expression;
      if (ts.isIdentifier(expr) && (expr.text === 'HostListener' || expr.text === 'HostBinding')) {
        violations.push(`${relPath}: @${expr.text} is forbidden (use host: {})`);
      }
      if (
        ts.isCallExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        ['Component', 'Directive', 'Pipe'].includes(node.expression.expression.text)
      ) {
        const firstArg = node.expression.arguments[0];
        if (firstArg && ts.isObjectLiteralExpression(firstArg)) {
          for (const prop of firstArg.properties) {
            if (
              ts.isPropertyAssignment(prop) &&
              ts.isIdentifier(prop.name) &&
              prop.name.text === 'standalone' &&
              prop.initializer.kind === ts.SyntaxKind.TrueKeyword
            ) {
              violations.push(`${relPath}: redundant 'standalone: true' is forbidden`);
            }
          }
        }
      }
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      if (!spec.startsWith('.')) {
        if (relPath.startsWith('shared/ui/') && spec === '@angular/common/http') {
          violations.push(`${relPath}: shared/ui must not import HttpClient`);
        }
      } else {
        const targetRel = relative(APP_ROOT, resolve(dirname(filePath), spec)).replaceAll(
          '\\',
          '/',
        );
        const isCompileTimeContractAssertion =
          relPath === 'core/contracts/contract-type-compat.ts' &&
          node.importClause?.isTypeOnly === true;
        if (
          !isCompileTimeContractAssertion &&
          (relPath.startsWith('core/') || relPath.startsWith('shared/')) &&
          targetRel.startsWith('features/')
        ) {
          violations.push(`${relPath}: forbidden import into features (${targetRel})`);
        }
        if (
          relPath.startsWith('features/sections/') &&
          /^features\/exams\/(pages|ui)\//.test(targetRel)
        ) {
          violations.push(`${relPath}: sibling feature pages/ui coupling (${targetRel})`);
        }
        if (
          relPath.startsWith('features/exams/') &&
          /^features\/sections\/(pages|ui)\//.test(targetRel)
        ) {
          violations.push(`${relPath}: sibling feature pages/ui coupling (${targetRel})`);
        }
        if (relPath.startsWith('shared/ui/') && /(\.store|-api\.service)$/.test(targetRel)) {
          violations.push(`${relPath}: shared/ui must remain pure Dumb UI (${targetRel})`);
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
}

if (violations.length > 0) {
  console.error('[lint] Architectural or Angular 22.3+ violations found:');
  for (const violation of violations) {
    console.error(` - ${violation}`);
  }
  process.exit(1);
}

console.log(`[lint] OK: 0 violations across ${files.length} production TypeScript files.`);
