import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import type { SectionSummary } from '../../data-access/section-summary.model';
import { MySectionsPageComponent } from './my-sections-page.component';

const MOCK_SECTIONS: SectionSummary[] = [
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

describe('MySectionsPageComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MySectionsPageComponent],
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

  it('shows loading and then three distinct assignments in API order', () => {
    const fixture = TestBed.createComponent(MySectionsPageComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="state-loading"]')
        ?.textContent,
    ).toContain('Cargando paralelos…');

    const req = httpTesting.expectOne('/api/paralelos');
    expect(req.request.method).toBe('GET');
    req.flush(MOCK_SECTIONS);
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
      fixture.nativeElement.querySelectorAll('a[data-testid^="section-"]'),
    ) as HTMLAnchorElement[];
    expect(links.map((el) => el.getAttribute('href'))).toEqual([
      '/paralelos/aaaa1111-1111-4111-8111-111111111111',
      '/paralelos/aaaa2222-2222-4222-8222-222222222222',
      '/paralelos/bbbb1111-1111-4111-8111-111111111111',
    ]);
  });

  it('distinguishes an empty list (200 []) from a load error', () => {
    const fixture = TestBed.createComponent(MySectionsPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/paralelos').flush([]);
    fixture.detectChanges();

    const emptyCard = fixture.nativeElement.querySelector(
      '[data-testid="state-empty"]',
    ) as HTMLElement | null;
    expect(emptyCard?.textContent).toContain('Aún no tienes paralelos asignados');
    expect(
      fixture.nativeElement.querySelector('[data-testid="state-error"]'),
    ).toBeNull();

    const newLink = fixture.nativeElement.querySelector(
      'a[data-testid="btn-new-section"]',
    ) as HTMLAnchorElement | null;
    expect(newLink?.getAttribute('href')).toBe('/paralelos/nuevo');
  });

  it('shows a retry action after a load error and fetches again', () => {
    const fixture = TestBed.createComponent(MySectionsPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/paralelos')
      .flush(
        { statusCode: 500, message: 'Error interno.' },
        { status: 500, statusText: 'Internal Server Error' },
      );
    fixture.detectChanges();

    const errorCard = fixture.nativeElement.querySelector(
      '[data-testid="state-error"]',
    ) as HTMLElement | null;
    expect(errorCard?.textContent).toContain('No se pudieron cargar los paralelos');

    const retryBtn = fixture.nativeElement.querySelector(
      '[data-testid="btn-retry"]',
    ) as HTMLButtonElement;
    expect(retryBtn.textContent).toContain('Reintentar');
    retryBtn.click();
    fixture.detectChanges();

    httpTesting.expectOne('/api/paralelos').flush(MOCK_SECTIONS);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="state-error"]'),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="count-sections"]')
        ?.textContent,
    ).toContain('3 paralelos asignados');
  });

  it('redirects to /login and clears data when the API returns 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(MySectionsPageComponent);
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
