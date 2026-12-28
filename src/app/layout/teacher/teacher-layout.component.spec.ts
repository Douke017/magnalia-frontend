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
import type { SectionSummary } from '../../features/sections/data-access/section-summary.model';
import { SectionsApiService } from '../../features/sections/data-access/sections-api.service';
import { MySectionsPageComponent } from '../../features/sections/pages/my-sections/my-sections-page.component';
import { SectionDetailPageComponent } from '../../features/sections/pages/section-detail/section-detail-page.component';
import { TeacherLayoutComponent } from './teacher-layout.component';

const SAMPLE_SECTIONS: SectionSummary[] = [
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

const SAMPLE_RUBRIC = {
  docenteMateriaId: 'bbbb2222-2222-4222-8222-222222222222',
  materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
  confirmada: true,
  confirmadaEn: '2026-03-01T00:00:00.000Z',
  rubricaHash: 'a'.repeat(64),
  criterios: [
    {
      id: 'c1111111-1111-4111-8111-111111111111',
      grupoCodigo: 'GENERAL',
      orden: 1,
      nombre: 'Planteamiento',
      descripcion: 'Formula correctamente el modelo.',
      activo: true,
    },
  ],
};

@Component({
  selector: 'app-login-stub',
  template: '<p data-testid="login-stub">Ingreso</p>',
})
class LoginStubComponent {}

function createAppRoutes() {
  return [
    {
      path: 'paralelos',
      component: TeacherLayoutComponent,
      children: [
        {
          path: '',
          component: MySectionsPageComponent,
          data: { showBackToList: false },
        },
        {
          path: ':id',
          component: SectionDetailPageComponent,
          data: { showBackToList: true },
        },
      ],
    },
    { path: 'login', component: LoginStubComponent },
  ];
}

describe('TeacherLayoutComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
    TestBed.configureTestingModule({
      imports: [TeacherLayoutComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(createAppRoutes()),
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
  });

  it('loads real pages with HTTP requests and switches the header between list and detail', async () => {
    const fixture = TestBed.createComponent(TeacherLayoutComponent);
    await router.navigateByUrl('/paralelos');
    fixture.detectChanges();

    httpTesting.expectOne('/api/paralelos').flush(SAMPLE_SECTIONS);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Magnalia');
    expect(
      fixture.nativeElement.querySelector('[data-testid="btn-back"]'),
    ).toBeNull();

    await router.navigateByUrl(
      '/paralelos/aaaa2222-2222-4222-8222-222222222222',
    );
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(SAMPLE_SECTIONS[1]);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/elementos')
      .flush([]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/nomina')
      .flush([]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/rubrica')
      .flush(SAMPLE_RUBRIC);
    fixture.detectChanges();

    const backLink = fixture.nativeElement.querySelector(
      '[data-testid="btn-back"]',
    ) as HTMLAnchorElement | null;
    expect(backLink).not.toBeNull();
    expect(backLink?.textContent).toContain('Mis asignaturas');
    expect(fixture.nativeElement.querySelector('[data-testid="btn-mobile-menu"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="btn-back-assignments"]').getAttribute('href')).toBe('/paralelos');
    expect(fixture.nativeElement.querySelector('.work-nav a[aria-current="page"]').textContent).toContain('Mi paralelo');
    expect(
      fixture.nativeElement.querySelector('[data-testid="detail-subject"]')
        ?.textContent,
    ).toContain('Cálculo I');
  });

  it('hides academic content on logout and offers retry after 503', async () => {
    const fixture = TestBed.createComponent(TeacherLayoutComponent);
    await router.navigateByUrl(
      '/paralelos/aaaa2222-2222-4222-8222-222222222222',
    );
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(SAMPLE_SECTIONS[1]);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/elementos')
      .flush([]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/nomina')
      .flush([]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/rubrica')
      .flush(SAMPLE_RUBRIC);
    fixture.detectChanges();

    const logoutBtn = fixture.nativeElement.querySelector(
      '[data-testid="btn-close-session"]',
    ) as HTMLButtonElement;
    logoutBtn.click();
    fixture.detectChanges();

    expect(logoutBtn.disabled).toBe(true);
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="state-signing-out-session"]',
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
      fixture.nativeElement.querySelector('[data-testid="state-error-logout"]')
        ?.textContent,
    ).toContain('No se pudo confirmar el cierre de sesión');
    expect(
      fixture.nativeElement.querySelector('[data-testid="detail-section"]'),
    ).toBeNull();

    const retryBtn = fixture.nativeElement.querySelector(
      '[data-testid="btn-retry-logout"]',
    ) as HTMLButtonElement;
    retryBtn.click();
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/auth/logout')
      .flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();

    expect(router.url).toBe('/login?motivo=cerrada');
  });

  it('skips the detail request after reload with a pending logout and keeps the retry available', async () => {
    window.sessionStorage.setItem(LOGOUT_PENDING_STORAGE_KEY, '1');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TeacherLayoutComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(createAppRoutes()),
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);

    const fixture = TestBed.createComponent(TeacherLayoutComponent);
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
    httpTesting.expectNone(
      '/api/paralelos/aaaa2222-2222-4222-8222-222222222222/rubrica',
    );
    expect(
      fixture.nativeElement.querySelector('[data-testid="detail-section"]'),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="state-error-logout"]')
        ?.textContent,
    ).toContain('No se pudo confirmar el cierre de sesión');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-retry-logout"]',
      )?.textContent,
    ).toContain('Reintentar cierre');
  });

  it('cancels the detail request on return to the list and ignores a late 401', async () => {
    const controlledDetail$ = new Subject<SectionSummary>();
    const detailApiMock: Pick<
      SectionsApiService,
      'listSections' | 'getSection'
    > = {
      listSections: vi.fn(() => of(SAMPLE_SECTIONS)),
      getSection: vi.fn(() => controlledDetail$.asObservable()),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TeacherLayoutComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(createAppRoutes()),
        { provide: SectionsApiService, useValue: detailApiMock },
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);

    const fixture = TestBed.createComponent(TeacherLayoutComponent);
    await router.navigateByUrl(
      '/paralelos/aaaa2222-2222-4222-8222-222222222222',
    );
    fixture.detectChanges();

    expect(controlledDetail$.observed).toBe(true);

    // Return to the list while the detail request is pending.
    await router.navigateByUrl('/paralelos');
    fixture.detectChanges();

    expect(controlledDetail$.observed).toBe(false);
    expect(router.url).toBe('/paralelos');
    expect(
      fixture.nativeElement.querySelector('[data-testid="count-sections"]')
        ?.textContent,
    ).toContain('3 paralelos asignados');

    // Release the held detail response with a late 401.
    controlledDetail$.error(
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
      fixture.nativeElement.querySelector('[data-testid="count-sections"]')
        ?.textContent,
    ).toContain('3 paralelos asignados');
  });

  it('redirects to sign-in when the active detail request returns 401', async () => {
    const fixture = TestBed.createComponent(TeacherLayoutComponent);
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

  it('keeps the detail UUID and focuses main content when using the skip link', async () => {
    const detailUrl = '/paralelos/aaaa2222-2222-4222-8222-222222222222';
    const fixture = TestBed.createComponent(TeacherLayoutComponent);
    await router.navigateByUrl(detailUrl);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(SAMPLE_SECTIONS[1]);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/elementos')
      .flush([]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/nomina')
      .flush([]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/rubrica')
      .flush(SAMPLE_RUBRIC);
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
    expect(router.url).toBe(detailUrl);
    expect(document.activeElement).toBe(mainEl);
  });
});
