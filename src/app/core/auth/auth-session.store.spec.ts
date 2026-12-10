import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { LOGOUT_TIMEOUT_MS } from './auth-api.service';
import { AuthSessionStore } from './auth-session.store';
import { BROWSER_NAVIGATION } from './browser-navigation.token';
import { LOGOUT_PENDING_STORAGE_KEY } from './logout-pending-storage.token';

describe('AuthSessionStore', () => {
  let store: AuthSessionStore;
  let httpTesting: HttpTestingController;
  let router: Router;
  let navigateTo: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
    navigateTo = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: BROWSER_NAVIGATION, useValue: { navigateTo } },
      ],
    });

    store = TestBed.inject(AuthSessionStore);
    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
  });

  it('starts Google sign-in through BROWSER_NAVIGATION when no logout is pending', () => {
    store.startGoogleSignIn();
    expect(navigateTo).toHaveBeenCalledWith('/api/auth/google');
  });

  it('keeps a pending logout and prevents Google sign-in until a 204 or 401 confirms logout', () => {
    window.sessionStorage.setItem(LOGOUT_PENDING_STORAGE_KEY, '1');

    store.startGoogleSignIn();

    expect(navigateTo).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBe('1');
    expect(store.logoutFailed()).toBe(true);
    expect(store.hideAcademicContent()).toBe(true);
  });

  it('hides academic content, prevents duplicate requests and navigates with motivo=cerrada only on 204', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    store.logout();
    store.logout();

    expect(store.loggingOut()).toBe(true);
    expect(store.hideAcademicContent()).toBe(true);
    expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBe('1');

    const req = httpTesting.expectOne('/api/auth/logout');
    expect(req.request.method).toBe('POST');
    expect(req.request.withCredentials).toBe(true);
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { motivo: 'cerrada' },
      replaceUrl: true,
    });
    expect(store.hideAcademicContent()).toBe(true);

    await Promise.resolve();
    await Promise.resolve();
    expect(store.logoutState()).toBe('idle');
  });

  it('redirects to sign-in with motivo=sesion on 401 and clears the pending flag', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    store.logout();
    httpTesting
      .expectOne('/api/auth/logout')
      .flush(
        { statusCode: 401, message: 'Sesión expirada.' },
        { status: 401, statusText: 'Unauthorized' },
      );

    expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { motivo: 'sesion' },
      replaceUrl: true,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(store.logoutState()).toBe('idle');
  });

  it('retains the pending logout across a 503 and tab reload until retry returns 204', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    store.logout();
    httpTesting
      .expectOne('/api/auth/logout')
      .flush(
        { statusCode: 503, message: 'Servicio no disponible.' },
        { status: 503, statusText: 'Service Unavailable' },
      );

    expect(store.logoutFailed()).toBe(true);
    expect(store.hideAcademicContent()).toBe(true);
    expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBe('1');
    expect(navigateSpy).not.toHaveBeenCalled();

    // Simulate a full tab reload with a fresh TestBed and the same sessionStorage.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });

    const reloadedStore = TestBed.inject(AuthSessionStore);
    const reloadedHttp = TestBed.inject(HttpTestingController);
    const reloadedRouter = TestBed.inject(Router);
    const reloadedNavigateSpy = vi
      .spyOn(reloadedRouter, 'navigate')
      .mockResolvedValue(true);

    expect(reloadedStore.logoutFailed()).toBe(true);
    expect(reloadedStore.hideAcademicContent()).toBe(true);

    reloadedStore.logout();
    reloadedHttp
      .expectOne('/api/auth/logout')
      .flush(null, { status: 204, statusText: 'No Content' });

    expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBeNull();
    expect(reloadedNavigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { motivo: 'cerrada' },
      replaceUrl: true,
    });
    reloadedHttp.verify();

    // Rebind httpTesting to the current test module for afterEach.
    httpTesting = reloadedHttp;
  });

  it('offers a retry when the logout request times out', () => {
    vi.useFakeTimers();
    try {
      store.logout();
      const req = httpTesting.expectOne('/api/auth/logout');
      expect(store.loggingOut()).toBe(true);

      vi.advanceTimersByTime(LOGOUT_TIMEOUT_MS + 1);

      expect(req.cancelled).toBe(true);
      expect(store.logoutFailed()).toBe(true);
      expect(store.hideAcademicContent()).toBe(true);
      expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBe(
        '1',
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
