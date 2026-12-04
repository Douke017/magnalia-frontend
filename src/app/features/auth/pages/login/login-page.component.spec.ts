import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { vi } from 'vitest';
import { BROWSER_NAVIGATION } from '../../../../core/auth/browser-navigation.token';
import { LOGOUT_PENDING_STORAGE_KEY } from '../../../../core/auth/logout-pending-storage.token';
import { LoginPageComponent } from './login-page.component';

describe('LoginPageComponent', () => {
  beforeEach(() => {
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
  });

  afterEach(() => {
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
  });

  it('muestra identidad Magnalia y navega a /api/auth/google al pulsar el boton', () => {
    const navigateTo = vi.fn();
    const queryParamMap$ = new BehaviorSubject(convertToParamMap({}));

    TestBed.configureTestingModule({
      imports: [LoginPageComponent],
      providers: [
        provideHttpClient(),
        provideRouter([]),
        { provide: BROWSER_NAVIGATION, useValue: { navigateTo } },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$ } },
      ],
    });

    const fixture = TestBed.createComponent(LoginPageComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Magnalia');
    expect(text).toContain('Plataforma de calificación docente');
    expect(text).toContain('Usa tu cuenta universitaria.');
    expect(
      fixture.nativeElement.querySelector('[data-testid="aviso-login"]'),
    ).toBeNull();

    const button = fixture.nativeElement.querySelector(
      '[data-testid="btn-ingresar-google"]',
    ) as HTMLButtonElement;
    expect(button.textContent).toContain('Ingresar con Google');
    button.click();

    expect(navigateTo).toHaveBeenCalledWith('/api/auth/google');
  });

  it('muestra aviso accesible cuando el usuario llega tras cerrar sesion o expirar', () => {
    const queryParamMap$ = new BehaviorSubject(
      convertToParamMap({ motivo: 'cerrada' }),
    );

    TestBed.configureTestingModule({
      imports: [LoginPageComponent],
      providers: [
        provideHttpClient(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$ } },
      ],
    });

    const fixture = TestBed.createComponent(LoginPageComponent);
    fixture.detectChanges();

    const aviso = fixture.nativeElement.querySelector(
      '[data-testid="aviso-login"]',
    ) as HTMLElement;
    expect(aviso.getAttribute('role')).toBe('status');
    expect(aviso.textContent).toContain('cerró correctamente');

    queryParamMap$.next(convertToParamMap({ motivo: 'sesion' }));
    fixture.detectChanges();
    expect(aviso.textContent).toContain('Inicia sesión con tu cuenta universitaria');
  });

  it('ofrece Reintentar cierre en /login y conserva el indicador mientras exista un cierre pendiente', async () => {
    window.sessionStorage.setItem(LOGOUT_PENDING_STORAGE_KEY, '1');
    const queryParamMap$ = new BehaviorSubject(convertToParamMap({}));

    TestBed.configureTestingModule({
      imports: [LoginPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'login', component: LoginPageComponent }]),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$ } },
      ],
    });

    const httpTesting = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(LoginPageComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="btn-ingresar-google"]'),
    ).toBeNull();
    const pendingBox = fixture.nativeElement.querySelector(
      '[data-testid="estado-error-cierre-login"]',
    ) as HTMLElement;
    expect(pendingBox.getAttribute('role')).toBe('alert');
    expect(pendingBox.textContent).toContain(
      'No se pudo confirmar el cierre de sesión',
    );

    const retryBtn = fixture.nativeElement.querySelector(
      '[data-testid="btn-reintentar-cierre"]',
    ) as HTMLButtonElement;
    expect(retryBtn.textContent).toContain('Reintentar cierre');
    retryBtn.click();
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/auth/logout')
      .flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY)).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="btn-ingresar-google"]'),
    ).not.toBeNull();
    httpTesting.verify();
  });
});
