import { HttpErrorResponse } from '@angular/common/http';

export interface ErrorHttpLeido {
  readonly status: number;
  readonly message: string | null;
  readonly cuerpo: Record<string, unknown> | null;
}

export function leerErrorHttp(err: unknown): ErrorHttpLeido {
  if (!(err instanceof HttpErrorResponse)) {
    return { status: 0, message: null, cuerpo: null };
  }

  const cuerpo =
    err.error && typeof err.error === 'object'
      ? (err.error as Record<string, unknown>)
      : null;

  const message =
    typeof cuerpo?.['message'] === 'string' && cuerpo['message'].trim()
      ? cuerpo['message']
      : null;

  return { status: err.status, message, cuerpo };
}
