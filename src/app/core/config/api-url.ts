import type { HttpInterceptorFn } from '@angular/common/http';
import { LOGOUT_PENDING_STORAGE_KEY } from '../auth/logout-pending-storage.token';

interface MagnaliaRuntimeConfig {
  readonly apiBaseUrl?: string;
  readonly serviceWorkerUrl?: string;
}

const BEARER_SESSION_STORAGE_KEY = 'magnalia.session.bearer';
const HASHED_SW_PATTERN = /^ngsw-worker\.[0-9a-f]{10}\.js$/;

export function getApiBaseUrl(): string {
  const raw = (globalThis as { __MAGNALIA_CONFIG__?: MagnaliaRuntimeConfig }).__MAGNALIA_CONFIG__
    ?.apiBaseUrl;
  return typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
}

export function getServiceWorkerUrl(): string {
  const raw = (globalThis as { __MAGNALIA_CONFIG__?: MagnaliaRuntimeConfig }).__MAGNALIA_CONFIG__
    ?.serviceWorkerUrl;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return HASHED_SW_PATTERN.test(trimmed) ? trimmed : 'ngsw-worker.js';
}

export function captureSessionTokenFromHash(): string | null {
  try {
    const loc = globalThis.location;
    if (loc?.hash?.startsWith('#sesion=')) {
      const token = decodeURIComponent(loc.hash.slice('#sesion='.length)).trim();
      if (token) {
        globalThis.sessionStorage?.setItem(BEARER_SESSION_STORAGE_KEY, token);
        globalThis.sessionStorage?.removeItem(LOGOUT_PENDING_STORAGE_KEY);
      }
      globalThis.history?.replaceState(null, '', `${loc.pathname}${loc.search}`);
      return token || null;
    }
    return globalThis.sessionStorage?.getItem(BEARER_SESSION_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function getBearerSessionToken(): string | null {
  return captureSessionTokenFromHash();
}

export function clearBearerSessionToken(): void {
  try {
    globalThis.sessionStorage?.removeItem(BEARER_SESSION_STORAGE_KEY);
  } catch {
    // Ignore restricted storage environments.
  }
}

export function resolveApiUrl(path: string): string {
  const base = getApiBaseUrl();
  if (!base || !path.startsWith('/api/')) {
    return path;
  }
  return `${base}${path}`;
}

export const apiBaseUrlInterceptor: HttpInterceptorFn = (req, next) => {
  const isApiPath = req.url.startsWith('/api/');
  const resolved = isApiPath ? resolveApiUrl(req.url) : req.url;
  const token = isApiPath && getApiBaseUrl() ? getBearerSessionToken() : null;
  if (resolved === req.url && !token) {
    return next(req);
  }
  return next(
    req.clone({
      url: resolved,
      ...(token ? { setHeaders: { Authorization: `Bearer ${token}` } } : {}),
    }),
  );
};
