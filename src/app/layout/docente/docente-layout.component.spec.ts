import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';
import { vi } from 'vitest';
import { LOGOUT_PENDING_STORAGE_KEY } from '../../core/auth/logout-pending-storage.token';
import type { ParaleloResumen } from '../../features/paralelos/data-access/paralelo-resumen.model';
import { ParalelosApiService } from '../../features/paralelos/data-access/paralelos-api.service';
import { MisParalelosPageComponent } from '../../features/paralelos/pages/mis-paralelos/mis-paralelos-page.component';
import { ParaleloDetallePageComponent } from '../../features/paralelos/pages/paralelo-detalle/paralelo-detalle-page.component';
import { DocenteLayoutComponent } from './docente-layout.component';

const PARALELOS_MUESTRA: ParaleloResumen[] = [
  {
    id: 'aaaa1111-1111-4111-8111-111111111111',
    designacion: 'Paralelo A',
    materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
    semestre: { periodo: '1-2026' },
  },
  {
    id: 'aaaa2222-2222-4222-8222-222222222222',
    designacion: 'Paralelo B',
    materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
    semestre: { periodo: '1-2026' },
  },
  {
    id: 'bbbb1111-1111-4111-8111-111111111111',
    designacion: 'Paralelo A',
    materia: { codigo: 'MAT-102', nombre: 'Álgebra Lineal' },
    semestre: { periodo: '1-2026' },
  },
];

@Component({
  selector: 'app-login-stub',
  template: '<p data-testid="login-stub">Ingreso</p>',
})
class LoginStubComponent {}

function crearRutasReales() {
  return [
    {
      path: 'paralelos',
      component: DocenteLayoutComponent,
      children: [
        {
          path: '',
          component: MisParalelosPageComponent,
          data: { mostrarVolverLista: false },
        },
        {
          path: ':id',
          component: ParaleloDetallePageComponent,
          data: { mostrarVolverLista: true },
        },
      ],
    },
    { path: 'login', component: LoginStubComponent },
  ];
}

describe('DocenteLayoutComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
    TestBed.configureTestingModule({
      imports: [DocenteLayoutComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(crearRutasReales()),
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
  });

  it('monta las paginas reales (control positivo de consultas HTTP) y alterna la cabecera entre lista y detalle', async () => {
    const fixture = TestBed.createComponent(DocenteLayoutComponent);
    await router.navigateByUrl('/paralelos');
    fixture.detectChanges();

    httpTesting.expectOne('/api/paralelos').flush(PARALELOS_MUESTRA);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Magnalia');
    expect(
      fixture.nativeElement.querySelector('[data-testid="btn-volver"]'),
    ).toBeNull();

    await router.navigateByUrl(
      '/paralelos/aaaa2222-2222-4222-8222-222222222222',
    );
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(PARALELOS_MUESTRA[1]);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/elementos')
      .flush([]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/nomina')
      .flush([]);
    fixture.detectChanges();

    const backLink = fixture.nativeElement.querySelector(
      '[data-testid="btn-volver"]',
    ) as HTMLAnchorElement | null;
    expect(backLink).not.toBeNull();
    expect(backLink?.textContent).toContain('Mis paralelos');
    expect(
      fixture.nativeElement.querySelector('[data-testid="detalle-materia"]')
        ?.textContent,
    ).toContain('Cálculo I');
  });

  it('oculta el contenido academico al cerrar sesion y permite reintentar cierre ante 503', async () => {
    const fixture = TestBed.createComponent(DocenteLayoutComponent);
    await router.navigateByUrl(
      '/paralelos/aaaa2222-2222-4222-8222-222222222222',
    );
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(PARALELOS_MUESTRA[1]);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/elementos')
      .flush([]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/nomina')
      .flush([]);
    fixture.detectChanges();

    const logoutBtn = fixture.nativeElement.querySelector(
      '[data-testid="btn-cerrar-sesion"]',
    ) as HTMLButtonElement;
    logoutBtn.click();
    fixture.detectChanges();

    expect(logoutBtn.disabled).toBe(true);
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="estado-cerrando-sesion"]',
      ),
    ).not.toBeNull();

    httpTesting
      .expectOne('/api/auth/logout')
      .flush(
        { statusCode: 503, message: 'Servicio no disponible.' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="estado-error-cierre"]')
        ?.textContent,
    ).toContain('No se pudo confirmar el cierre de sesión');
    expect(
      fixture.nativeElement.querySelector('[data-testid="detalle-paralelo"]'),
    ).toBeNull();

    const retryBtn = fixture.nativeElement.querySelector(
      '[data-testid="btn-reintentar-cierre"]',
    ) as HTMLButtonElement;
    retryBtn.click();
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/auth/logout')
      .flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();

    expect(router.url).toBe('/login?motivo=cerrada');
  });

  it('tras recargar con cierre pendiente no dispara GET en la pagina real de detalle y mantiene Reintentar cierre', async () => {
    window.sessionStorage.setItem(LOGOUT_PENDING_STORAGE_KEY, '1');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [DocenteLayoutComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(crearRutasReales()),
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);

    const fixture = TestBed.createComponent(DocenteLayoutComponent);
    await router.navigateByUrl(
      '/paralelos/aaaa2222-2222-4222-8222-222222222222',
    );
    fixture.detectChanges();

    httpTesting.expectNone('/api/paralelos');
    httpTesting.expectNone(
      '/api/paralelos/aaaa2222-2222-4222-8222-222222222222',
    );
    httpTesting.expectNone(
      '/api/paralelos/aaaa2222-2222-4222-8222-222222222222/elementos',
    );
    httpTesting.expectNone(
      '/api/paralelos/aaaa2222-2222-4222-8222-222222222222/nomina',
    );
    expect(
      fixture.nativeElement.querySelector('[data-testid="detalle-paralelo"]'),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="estado-error-cierre"]')
        ?.textContent,
    ).toContain('No se pudo confirmar el cierre de sesión');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-cierre"]',
      )?.textContent,
    ).toContain('Reintentar cierre');
  });

  it('cancela la consulta en vuelo del detalle al volver a la lista y un 401 tardio deja intacta la lista', async () => {
    const detalleControlado$ = new Subject<ParaleloResumen>();
    const detalleApiMock: Pick<
      ParalelosApiService,
      'listarParalelos' | 'obtenerParalelo'
    > = {
      listarParalelos: vi.fn(() => of(PARALELOS_MUESTRA)),
      obtenerParalelo: vi.fn(() => detalleControlado$.asObservable()),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [DocenteLayoutComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(crearRutasReales()),
        { provide: ParalelosApiService, useValue: detalleApiMock },
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);

    const fixture = TestBed.createComponent(DocenteLayoutComponent);
    await router.navigateByUrl(
      '/paralelos/aaaa2222-2222-4222-8222-222222222222',
    );
    fixture.detectChanges();

    expect(detalleControlado$.observed).toBe(true);

    // Volver a la lista mientras el detalle sigue pendiente
    await router.navigateByUrl('/paralelos');
    fixture.detectChanges();

    expect(detalleControlado$.observed).toBe(false);
    expect(router.url).toBe('/paralelos');
    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-paralelos"]')
        ?.textContent,
    ).toContain('3 paralelos asignados');

    // Liberar 401 tardio desde la respuesta retenida del detalle anterior
    detalleControlado$.error(
      new HttpErrorResponse({
        status: 401,
        statusText: 'Unauthorized',
        error: { statusCode: 401, message: 'Sesión expirada.' },
      }),
    );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(router.url).toBe('/paralelos');
    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-paralelos"]')
        ?.textContent,
    ).toContain('3 paralelos asignados');
  });

  it('un 401 de la consulta vigente del detalle si dirige al ingreso', async () => {
    const fixture = TestBed.createComponent(DocenteLayoutComponent);
    await router.navigateByUrl(
      '/paralelos/aaaa2222-2222-4222-8222-222222222222',
    );
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(
        { statusCode: 401, message: 'Autenticación docente requerida.' },
        { status: 401, statusText: 'Unauthorized' },
      );
    await fixture.whenStable();

    expect(router.url).toBe('/login?motivo=sesion');
  });

  it('Saltar al contenido principal conserva el UUID del detalle y lleva el foco a contenido-principal', async () => {
    const detalleUrl = '/paralelos/aaaa2222-2222-4222-8222-222222222222';
    const fixture = TestBed.createComponent(DocenteLayoutComponent);
    await router.navigateByUrl(detalleUrl);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(PARALELOS_MUESTRA[1]);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/elementos')
      .flush([]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/nomina')
      .flush([]);
    fixture.detectChanges();

    const skipLink = fixture.nativeElement.querySelector(
      '[data-testid="skip-link"]',
    ) as HTMLAnchorElement;
    const mainEl = fixture.nativeElement.querySelector(
      '#contenido-principal',
    ) as HTMLElement;

    const clickEvent = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
    });
    skipLink.dispatchEvent(clickEvent);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(clickEvent.defaultPrevented).toBe(true);
    expect(router.url).toBe(detalleUrl);
    expect(document.activeElement).toBe(mainEl);
  });
});
