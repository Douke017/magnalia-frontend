import { HttpErrorResponse } from '@angular/common/http';

export interface ErrorHttpLeido {
  readonly status: number;
  readonly message: string | null;
  readonly codigo: string | null;
  readonly cuerpo: Record<string, unknown> | null;
}

const MAX_ERROR_BLOB_BYTES = 64 * 1024;
const PATRON_MENSAJE_TECNICO =
  /^(?:Cannot (?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b|SQLITE_|ENOENT\b|EACCES\b|TypeError:|ReferenceError:|SyntaxError:)/i;

function sanitizarMensaje(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const limpio = raw.trim();
  if (!limpio || PATRON_MENSAJE_TECNICO.test(limpio)) {
    return null;
  }
  return limpio;
}

function extraerDesdeObjeto(
  status: number,
  cuerpo: Record<string, unknown> | null,
): ErrorHttpLeido {
  const message = sanitizarMensaje(cuerpo?.['message']);
  const codigo =
    typeof cuerpo?.['codigo'] === 'string' && cuerpo['codigo'].trim()
      ? cuerpo['codigo'].trim()
      : null;

  return { status, message, codigo, cuerpo };
}

export function leerErrorHttp(err: unknown): ErrorHttpLeido {
  if (!(err instanceof HttpErrorResponse)) {
    return { status: 0, message: null, codigo: null, cuerpo: null };
  }

  if (err.error instanceof Blob) {
    return { status: err.status, message: null, codigo: null, cuerpo: null };
  }

  const cuerpo =
    err.error && typeof err.error === 'object'
      ? (err.error as Record<string, unknown>)
      : null;

  return extraerDesdeObjeto(err.status, cuerpo);
}

export async function leerErrorHttpAsync(
  err: unknown,
): Promise<ErrorHttpLeido> {
  if (!(err instanceof HttpErrorResponse) || !(err.error instanceof Blob)) {
    return leerErrorHttp(err);
  }

  if (err.error.size === 0 || err.error.size > MAX_ERROR_BLOB_BYTES) {
    return { status: err.status, message: null, codigo: null, cuerpo: null };
  }

  try {
    const texto = await err.error.text();
    const parsed: unknown = JSON.parse(texto);
    const cuerpo =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    return extraerDesdeObjeto(err.status, cuerpo);
  } catch {
    return { status: err.status, message: null, codigo: null, cuerpo: null };
  }
}
