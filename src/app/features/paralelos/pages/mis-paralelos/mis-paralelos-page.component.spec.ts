import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import type { ParaleloResumen } from '../../data-access/paralelo-resumen.model';
import { MisParalelosPageComponent } from './mis-paralelos-page.component';

const PARALELOS_MOCK: ParaleloResumen[] = [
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

describe('MisParalelosPageComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MisParalelosPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('muestra estado de carga y luego las tres asignaciones diferenciadas conservando el orden de la API', () => {
    const fixture = TestBed.createComponent(MisParalelosPageComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="estado-cargando"]')
        ?.textContent,
    ).toContain('Cargando paralelos…');

    const req = httpTesting.expectOne('/api/paralelos');
    expect(req.request.method).toBe('GET');
    req.flush(PARALELOS_MOCK);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('3 paralelos asignados');
    expect(text).toContain('MAT-101');
    expect(text).toContain('Paralelo A');
    expect(text).toContain('Paralelo B');
    expect(text).toContain('MAT-102');
    expect(text).toContain('Álgebra Lineal');
    expect(text).toContain('Semestre 1-2026');

    const links = Array.from(
      fixture.nativeElement.querySelectorAll('a[data-testid^="paralelo-"]'),
    ) as HTMLAnchorElement[];
    expect(links.map((el) => el.getAttribute('href'))).toEqual([
      '/paralelos/aaaa1111-1111-4111-8111-111111111111',
      '/paralelos/aaaa2222-2222-4222-8222-222222222222',
      '/paralelos/bbbb1111-1111-4111-8111-111111111111',
    ]);
  });

  it('distingue una lista vacia (200 []) de un error de carga', () => {
    const fixture = TestBed.createComponent(MisParalelosPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/paralelos').flush([]);
    fixture.detectChanges();

    const emptyCard = fixture.nativeElement.querySelector(
      '[data-testid="estado-vacio"]',
    ) as HTMLElement | null;
    expect(emptyCard?.textContent).toContain('Aún no tienes paralelos asignados');
    expect(
      fixture.nativeElement.querySelector('[data-testid="estado-error"]'),
    ).toBeNull();

    const nuevoLink = fixture.nativeElement.querySelector(
      'a[data-testid="btn-nuevo-paralelo"]',
    ) as HTMLAnchorElement | null;
    expect(nuevoLink?.getAttribute('href')).toBe('/paralelos/nuevo');
  });

  it('ante fallo de carga muestra error con Reintentar y vuelve a consultar', () => {
    const fixture = TestBed.createComponent(MisParalelosPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos')
      .flush(
        { statusCode: 500, message: 'Error interno.' },
        { status: 500, statusText: 'Internal Server Error' },
      );
    fixture.detectChanges();

    const errorCard = fixture.nativeElement.querySelector(
      '[data-testid="estado-error"]',
    ) as HTMLElement | null;
    expect(errorCard?.textContent).toContain('No se pudieron cargar los paralelos');

    const retryBtn = fixture.nativeElement.querySelector(
      '[data-testid="btn-reintentar"]',
    ) as HTMLButtonElement;
    expect(retryBtn.textContent).toContain('Reintentar');
    retryBtn.click();
    fixture.detectChanges();

    httpTesting.expectOne('/api/paralelos').flush(PARALELOS_MOCK);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="estado-error"]'),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-paralelos"]')
        ?.textContent,
    ).toContain('3 paralelos asignados');
  });

  it('redirige a /login y retira los datos si la API devuelve 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(MisParalelosPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos')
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
