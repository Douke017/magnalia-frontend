import type { HttpInterceptorFn } from '@angular/common/http';

interface MagnaliaRuntimeConfig {
  readonly apiBaseUrl?: string;
}

export function getApiBaseUrl(): string {
  const raw = (globalThis as { __MAGNALIA_CONFIG__?: MagnaliaRuntimeConfig }).__MAGNALIA_CONFIG__
    ?.apiBaseUrl;
  return typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
}

export function resolveApiUrl(path: string): string {
  const base = getApiBaseUrl();
  if (!base || !path.startsWith('/api/')) {
    return path;
  }
  return `${base}${path}`;
}

export const apiBaseUrlInterceptor: HttpInterceptorFn = (req, next) => {
  const resolved = resolveApiUrl(req.url);
  if (resolved === req.url) {
    return next(req);
  }
  return next(req.clone({ url: resolved }));
};
