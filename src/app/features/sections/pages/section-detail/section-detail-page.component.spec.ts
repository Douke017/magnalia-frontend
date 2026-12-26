import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  Router,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { vi } from 'vitest';
import { SectionDetailPageComponent } from './section-detail-page.component';

describe('SectionDetailPageComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    paramMap$ = new BehaviorSubject(
      convertToParamMap({
        id: 'aaaa2222-2222-4222-8222-222222222222',
      }),
    );

    TestBed.configureTestingModule({
      imports: [SectionDetailPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: paramMap$.asObservable() },
        },
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('shows loading followed by the subject code, designation and semester', () => {
    const fixture = TestBed.createComponent(SectionDetailPageComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="state-loading"]')
        ?.textContent,
    ).toContain('Cargando paralelo…');

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush({
        id: 'aaaa2222-2222-4222-8222-222222222222',
        designacion: 'Paralelo B',
        materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
        semestre: { periodo: '1-2026' },
      });
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/elementos')
      .flush([
        {
          id: 'e1111111-1111-4111-8111-111111111111',
          nombre: 'Derivadas parciales',
        },
      ]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/nomina')
      .flush([
        {
          id: '10000000-0000-4000-8000-000000000001',
          nombre: 'Ana Pérez',
          correo: 'ana.perez@ucb.edu.bo',
        },
      ]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/rubrica')
      .flush({
        docenteMateriaId: 'bbbb2222-2222-4222-8222-222222222222',
        materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
        confirmada: false,
        confirmadaEn: null,
        rubricaHash: null,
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
      });
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="detail-code"]')
        ?.textContent,
    ).toContain('MAT-101');
    expect(
      fixture.nativeElement.querySelector('[data-testid="detail-subject"]')
        ?.textContent,
    ).toContain('Cálculo I');
    expect(
      fixture.nativeElement.querySelector('[data-testid="detail-designation"]')
        ?.textContent,
    ).toContain('Paralelo B');
    expect(
      fixture.nativeElement.querySelector('[data-testid="detail-semester"]')
        ?.textContent,
    ).toContain('Semestre 1-2026');
    expect(
      fixture.nativeElement.querySelector('[data-testid="panel-elements"]')
        ?.textContent,
    ).toContain('Derivadas parciales');
    expect(
      fixture.nativeElement.querySelector('[data-testid="panel-roster"]')
        ?.textContent,
    ).toContain('Ana Pérez');

    const shortcutRoster = fixture.nativeElement.querySelector(
      '[data-testid="shortcut-roster"]',
    ) as HTMLAnchorElement;
    const rosterSection = fixture.nativeElement.querySelector(
      '#seccion-nomina',
    ) as HTMLElement;
    const focusSpy = vi.spyOn(rosterSection, 'focus');
    shortcutRoster.click();
    expect(focusSpy).toHaveBeenCalled();
  });

  it('shows an invalid section link on 400 and links back to the list', () => {
    paramMap$.next(convertToParamMap({ id: 'invalido-123' }));

    const fixture = TestBed.createComponent(SectionDetailPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/invalido-123')
      .flush(
        { statusCode: 400, message: 'UUID inválido.' },
        { status: 400, statusText: 'Bad Request' },
      );
    fixture.detectChanges();

    const invalidState = fixture.nativeElement.querySelector(
      '[data-testid="state-invalid"]',
    ) as HTMLElement;
    expect(invalidState?.textContent).toContain('Enlace de paralelo inválido');

    const backLink = fixture.nativeElement.querySelector(
      'a[data-testid="btn-back-list"]',
    ) as HTMLAnchorElement;
    expect(backLink?.getAttribute('href')).toBe('/paralelos');
  });

  it('shows section not found on 404 and links back to the list', () => {
    const fixture = TestBed.createComponent(SectionDetailPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(
        { statusCode: 404, message: 'Paralelo no encontrado.' },
        { status: 404, statusText: 'Not Found' },
      );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="state-not-found"]')
        ?.textContent,
    ).toContain('Paralelo no encontrado');
  });

  it('offers retry after a 500 and keeps the same ID', () => {
    const fixture = TestBed.createComponent(SectionDetailPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(
        { statusCode: 500, message: 'Error interno.' },
        { status: 500, statusText: 'Internal Server Error' },
      );
    fixture.detectChanges();

    const retryBtn = fixture.nativeElement.querySelector(
      '[data-testid="btn-retry"]',
    ) as HTMLButtonElement;
    expect(retryBtn?.textContent).toContain('Reintentar');
    retryBtn.click();
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush({
        id: 'aaaa2222-2222-4222-8222-222222222222',
        designacion: 'Paralelo B',
        materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
        semestre: { periodo: '1-2026' },
      });
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/elementos')
      .flush([]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/nomina')
      .flush([]);
    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222/rubrica')
      .flush({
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
      });
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="detail-section"]'),
    ).not.toBeNull();
  });

  it('redirects to /login when the detail request returns 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(SectionDetailPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(
        { statusCode: 401, message: 'Autenticación docente requerida.' },
        { status: 401, statusText: 'Unauthorized' },
      );

    expect(navigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { motivo: 'sesion' },
      replaceUrl: true,
    });
  });
});
