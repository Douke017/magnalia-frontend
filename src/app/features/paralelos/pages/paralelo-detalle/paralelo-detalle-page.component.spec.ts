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
import { ParaleloDetallePageComponent } from './paralelo-detalle-page.component';

describe('ParaleloDetallePageComponent', () => {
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
      imports: [ParaleloDetallePageComponent],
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

  it('muestra Cargando paralelo y luego codigo de materia, designacion y semestre', () => {
    const fixture = TestBed.createComponent(ParaleloDetallePageComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="estado-cargando"]')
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
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="detalle-codigo"]')
        ?.textContent,
    ).toContain('MAT-101');
    expect(
      fixture.nativeElement.querySelector('[data-testid="detalle-materia"]')
        ?.textContent,
    ).toContain('Cálculo I');
    expect(
      fixture.nativeElement.querySelector('[data-testid="detalle-designacion"]')
        ?.textContent,
    ).toContain('Paralelo B');
    expect(
      fixture.nativeElement.querySelector('[data-testid="detalle-semestre"]')
        ?.textContent,
    ).toContain('Semestre 1-2026');
    expect(
      fixture.nativeElement.querySelector('[data-testid="panel-elementos"]')
        ?.textContent,
    ).toContain('Derivadas parciales');
    expect(
      fixture.nativeElement.querySelector('[data-testid="panel-nomina"]')
        ?.textContent,
    ).toContain('Ana Pérez');

    const atajoNomina = fixture.nativeElement.querySelector(
      '[data-testid="atajo-nomina"]',
    ) as HTMLAnchorElement;
    const seccionNomina = fixture.nativeElement.querySelector(
      '#seccion-nomina',
    ) as HTMLElement;
    const focusSpy = vi.spyOn(seccionNomina, 'focus');
    atajoNomina.click();
    expect(focusSpy).toHaveBeenCalled();
  });

  it('muestra Enlace de paralelo invalido ante 400 y ofrece volver a la lista', () => {
    paramMap$.next(convertToParamMap({ id: 'invalido-123' }));

    const fixture = TestBed.createComponent(ParaleloDetallePageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/invalido-123')
      .flush(
        { statusCode: 400, message: 'UUID inválido.' },
        { status: 400, statusText: 'Bad Request' },
      );
    fixture.detectChanges();

    const invalidState = fixture.nativeElement.querySelector(
      '[data-testid="estado-invalido"]',
    ) as HTMLElement;
    expect(invalidState?.textContent).toContain('Enlace de paralelo inválido');

    const backLink = fixture.nativeElement.querySelector(
      'a[data-testid="btn-volver-lista"]',
    ) as HTMLAnchorElement;
    expect(backLink?.getAttribute('href')).toBe('/paralelos');
  });

  it('muestra Paralelo no encontrado ante 404 y ofrece volver a la lista', () => {
    const fixture = TestBed.createComponent(ParaleloDetallePageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(
        { statusCode: 404, message: 'Paralelo no encontrado.' },
        { status: 404, statusText: 'Not Found' },
      );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="estado-no-encontrado"]')
        ?.textContent,
    ).toContain('Paralelo no encontrado');
  });

  it('muestra fallo de carga con Reintentar ante 500 conservando el mismo id', () => {
    const fixture = TestBed.createComponent(ParaleloDetallePageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos/aaaa2222-2222-4222-8222-222222222222')
      .flush(
        { statusCode: 500, message: 'Error interno.' },
        { status: 500, statusText: 'Internal Server Error' },
      );
    fixture.detectChanges();

    const retryBtn = fixture.nativeElement.querySelector(
      '[data-testid="btn-reintentar"]',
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
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="detalle-paralelo"]'),
    ).not.toBeNull();
  });

  it('redirige a /login si la consulta de detalle recibe 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(ParaleloDetallePageComponent);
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
