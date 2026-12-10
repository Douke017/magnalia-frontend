import { HttpErrorResponse } from '@angular/common/http';

export interface ParsedHttpError {
  readonly status: number;
  readonly message: string | null;
  readonly code: string | null;
  readonly body: Record<string, unknown> | null;
}

const MAXIMUM_ERROR_BLOB_BYTES = 64 * 1024;
const TECHNICAL_MESSAGE_PATTERN =
  /^(?:Cannot (?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b|SQLITE_|ENOENT\b|EACCES\b|TypeError:|ReferenceError:|SyntaxError:)/i;

function sanitizeMessage(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const clean = raw.trim();
  if (!clean || TECHNICAL_MESSAGE_PATTERN.test(clean)) {
    return null;
  }
  return clean;
}

function readErrorObject(
  status: number,
  body: Record<string, unknown> | null,
): ParsedHttpError {
  const message = sanitizeMessage(body?.['message']);
  const code =
    typeof body?.['codigo'] === 'string' && body['codigo'].trim()
      ? body['codigo'].trim()
      : null;

  return { status, message, code, body };
}

export function readHttpError(err: unknown): ParsedHttpError {
  if (!(err instanceof HttpErrorResponse)) {
    return { status: 0, message: null, code: null, body: null };
  }

  if (err.error instanceof Blob) {
    return { status: err.status, message: null, code: null, body: null };
  }

  const body =
    err.error && typeof err.error === 'object'
      ? (err.error as Record<string, unknown>)
      : null;

  return readErrorObject(err.status, body);
}

export async function readHttpErrorAsync(
  err: unknown,
): Promise<ParsedHttpError> {
  if (!(err instanceof HttpErrorResponse) || !(err.error instanceof Blob)) {
    return readHttpError(err);
  }

  if (err.error.size === 0 || err.error.size > MAXIMUM_ERROR_BLOB_BYTES) {
    return { status: err.status, message: null, code: null, body: null };
  }

  try {
    const text = await err.error.text();
    const parsed: unknown = JSON.parse(text);
    const body =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    return readErrorObject(err.status, body);
  } catch {
    return { status: err.status, message: null, code: null, body: null };
  }
}
