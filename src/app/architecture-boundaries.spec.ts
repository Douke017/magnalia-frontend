import ts from 'typescript';
import { describe, expect, it } from 'vitest';

interface NodeFsBuiltin {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
  statSync(path: string): { isDirectory(): boolean };
}

interface NodePathBuiltin {
  dirname(path: string): string;
  join(...paths: string[]): string;
  relative(from: string, to: string): string;
  resolve(...paths: string[]): string;
}

interface NodeProcessShim {
  cwd(): string;
  getBuiltinModule(id: 'node:fs'): NodeFsBuiltin;
  getBuiltinModule(id: 'node:path'): NodePathBuiltin;
}

const nodeProcess = (globalThis as unknown as { process: NodeProcessShim }).process;
const fs = nodeProcess.getBuiltinModule('node:fs');
const path = nodeProcess.getBuiltinModule('node:path');
const APP_ROOT = path.resolve(nodeProcess.cwd(), 'src/app');

function collectProductionTsFiles(dirPath: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dirPath)) {
    const fullPath = path.join(dirPath, entry);
    if (fs.statSync(fullPath).isDirectory()) {
      files.push(...collectProductionTsFiles(fullPath));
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

function parseSource(filePath: string): ts.SourceFile {
  return ts.createSourceFile(
    filePath,
    fs.readFileSync(filePath, 'utf8'),
    ts.ScriptTarget.ESNext,
    true,
    ts.ScriptKind.TS,
  );
}

function extractModuleSpecifiers(
  sourceFile: ts.SourceFile,
): Array<{ readonly specifier: string; readonly typeOnly: boolean }> {
  const specifiers: Array<{ readonly specifier: string; readonly typeOnly: boolean }> = [];
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push({
        specifier: node.moduleSpecifier.text,
        typeOnly: node.importClause?.isTypeOnly === true,
      });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push({
        specifier: node.moduleSpecifier.text,
        typeOnly: node.isTypeOnly,
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return specifiers;
}

describe('Frontend Angular 22.3+ AST architecture and privacy boundaries', () => {
  const allFiles = collectProductionTsFiles(APP_ROOT);

  it('forbids explicit any, constructor parameter DI, @HostListener/@HostBinding, and redundant standalone: true', () => {
    expect(allFiles.length).toBeGreaterThan(0);
    const violations: string[] = [];

    for (const filePath of allFiles) {
      const relPath = path.relative(APP_ROOT, filePath);
      const sourceFile = parseSource(filePath);

      function visit(node: ts.Node): void {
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
          if (
            ts.isIdentifier(expr) &&
            (expr.text === 'HostListener' || expr.text === 'HostBinding')
          ) {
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
        ts.forEachChild(node, visit);
      }

      visit(sourceFile);
    }

    expect(violations).toEqual([]);
  });

  it('enforces unidirectional core/shared/feature boundaries and shared/ui pureness', () => {
    const violations: string[] = [];

    for (const filePath of allFiles) {
      const relPath = path.relative(APP_ROOT, filePath).replaceAll('\\', '/');
      const sourceFile = parseSource(filePath);
      const specifiers = extractModuleSpecifiers(sourceFile);

      for (const { specifier: spec, typeOnly } of specifiers) {
        if (!spec.startsWith('.')) {
          if (relPath.startsWith('shared/ui/') && spec === '@angular/common/http') {
            violations.push(`${relPath}: shared/ui must not import HttpClient`);
          }
          continue;
        }
        const targetRel = path
          .relative(APP_ROOT, path.resolve(path.dirname(filePath), spec))
          .replaceAll('\\', '/');

        const isCompileTimeContractAssertion =
          relPath === 'core/contracts/contract-type-compat.ts' && typeOnly;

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

    expect(violations).toEqual([]);
  });

  it('forbids localStorage across the app and restricts sessionStorage strictly to core auth/session tokens', () => {
    const allowedSessionStorageFiles = new Set([
      'core/config/api-url.ts',
      'core/auth/logout-pending-storage.token.ts',
    ]);
    const violations: string[] = [];

    for (const filePath of allFiles) {
      const relPath = path.relative(APP_ROOT, filePath).replaceAll('\\', '/');
      const text = fs.readFileSync(filePath, 'utf8');
      if (/\blocalStorage\b/.test(text)) {
        violations.push(`${relPath}: localStorage is forbidden`);
      }
      if (/\bsessionStorage\b/.test(text) && !allowedSessionStorageFiles.has(relPath)) {
        violations.push(`${relPath}: sessionStorage is restricted to core auth tokens`);
      }
    }

    expect(violations).toEqual([]);
  });
});
