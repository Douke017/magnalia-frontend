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

  it('inicia el ingreso con Google delegando en BROWSER_NAVIGATION cuando no hay cierre pendiente', () => {
    store.iniciarIngresoGoogle();
    expect(navigateTo).toHaveBeenCalledWith('/api/auth/google');
  });

  it('no borra un cierre pendiente ni navega a Google si el cierre aun no se confirmo con 204 o 401', () => {
    window.sessionStorage.setItem(LOGOUT_PENDING_STORAGE_KEY, '1');

    store.iniciarIngresoGoogle();

    expect(navigateTo).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBe('1');
    expect(store.errorCierre()).toBe(true);
    expect(store.ocultarContenidoAcademico()).toBe(true);
  });

  it('oculta contenido academico, evita envios duplicados y navega con motivo cerrada solo ante 204', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    store.cerrarSesion();
    store.cerrarSesion();

    expect(store.cerrandoSesion()).toBe(true);
    expect(store.ocultarContenidoAcademico()).toBe(true);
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
    expect(store.ocultarContenidoAcademico()).toBe(true);

    await Promise.resolve();
    await Promise.resolve();
    expect(store.estadoSalida()).toBe('inactiva');
  });

  it('redirige al ingreso con motivo sesion ante 401 y limpia indicador pendiente', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    store.cerrarSesion();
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
    expect(store.estadoSalida()).toBe('inactiva');
  });

  it('conserva el cierre pendiente en la pestana ante 503 y al recargar mantiene Reintentar cierre hasta 204', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    store.cerrarSesion();
    httpTesting
      .expectOne('/api/auth/logout')
      .flush(
        { statusCode: 503, message: 'Servicio no disponible.' },
        { status: 503, statusText: 'Service Unavailable' },
      );

    expect(store.errorCierre()).toBe(true);
    expect(store.ocultarContenidoAcademico()).toBe(true);
    expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBe('1');
    expect(navigateSpy).not.toHaveBeenCalled();

    // Simular recarga completa de la pestaña con un TestBed nuevo conservando sessionStorage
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

    expect(reloadedStore.errorCierre()).toBe(true);
    expect(reloadedStore.ocultarContenidoAcademico()).toBe(true);

    reloadedStore.cerrarSesion();
    reloadedHttp
      .expectOne('/api/auth/logout')
      .flush(null, { status: 204, statusText: 'No Content' });

    expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBeNull();
    expect(reloadedNavigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { motivo: 'cerrada' },
      replaceUrl: true,
    });
    reloadedHttp.verify();

    // Re-vincular httpTesting al modulo actual para afterEach
    httpTesting = reloadedHttp;
  });

  it('pasa a estado de error con reintento si la peticion de cierre excede el limite de espera', () => {
    vi.useFakeTimers();
    try {
      store.cerrarSesion();
      const req = httpTesting.expectOne('/api/auth/logout');
      expect(store.cerrandoSesion()).toBe(true);

      vi.advanceTimersByTime(LOGOUT_TIMEOUT_MS + 1);

      expect(req.cancelled).toBe(true);
      expect(store.errorCierre()).toBe(true);
      expect(store.ocultarContenidoAcademico()).toBe(true);
      expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBe(
        '1',
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
