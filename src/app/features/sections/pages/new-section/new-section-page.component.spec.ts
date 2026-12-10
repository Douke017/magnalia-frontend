import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { NewSectionPageComponent } from './new-section-page.component';

const MOCK_SEMESTERS = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    periodo: '1-2026',
    vigente: true,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    periodo: '2-2026',
    vigente: false,
  },
];

function completeForm(
  root: HTMLElement,
  data: {
    prefix: string;
    number: string;
    name: string;
    level?: string;
    semesterId: string;
    section: string;
  },
): void {
  const inputPrefix = root.querySelector(
    '[data-testid="input-subject-prefix"]',
  ) as HTMLInputElement;
  const inputNumber = root.querySelector(
    '[data-testid="input-subject-number"]',
  ) as HTMLInputElement;
  const inputName = root.querySelector(
    '[data-testid="input-subject-name"]',
  ) as HTMLInputElement;
  const selectLevel = root.querySelector(
    '[data-testid="select-subject-level"]',
  ) as HTMLSelectElement;
  const selectSemester = root.querySelector(
    '[data-testid="select-semester"]',
  ) as HTMLSelectElement;
  const selectSection = root.querySelector(
    '[data-testid="select-section-number"]',
  ) as HTMLSelectElement;

  inputPrefix.value = data.prefix;
  inputPrefix.dispatchEvent(new Event('input'));
  inputNumber.value = data.number;
  inputNumber.dispatchEvent(new Event('input'));
  inputName.value = data.name;
  inputName.dispatchEvent(new Event('input'));
  selectLevel.value = data.level ?? '';
  selectLevel.dispatchEvent(new Event('change'));
  selectSemester.value = data.semesterId;
  selectSemester.dispatchEvent(new Event('change'));
  selectSection.value = data.section;
  selectSection.dispatchEvent(new Event('change'));
}

describe('NewSectionPageComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NewSectionPageComponent],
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

  it('composes the subject code, name with level and section number for POST /api/paralelos', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(NewSectionPageComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="semesters-loading"]'),
    ).not.toBeNull();

    httpTesting.expectOne('/api/semestres').flush(MOCK_SEMESTERS);
    fixture.detectChanges();

    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-semester"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe(MOCK_SEMESTERS[0].id);

    const levelOptions = Array.from(
      fixture.nativeElement.querySelectorAll(
        '[data-testid="select-subject-level"] option',
      ),
    ) as HTMLOptionElement[];
    expect(levelOptions.map((opt) => opt.textContent?.trim())).toEqual([
      'Sin nivel',
      'I',
      'II',
      'III',
      'IV',
      'V',
    ]);

    const sectionOptions = Array.from(
      fixture.nativeElement.querySelectorAll(
        '[data-testid="select-section-number"] option',
      ),
    ) as HTMLOptionElement[];
    expect(sectionOptions.map((opt) => opt.value)).toEqual([
      '',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
    ]);

    completeForm(fixture.nativeElement, {
      prefix: 'mat',
      number: '201',
      name: '  Cálculo  ',
      level: 'II',
      semesterId: MOCK_SEMESTERS[0].id,
      section: '3',
    });
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="preview-code-subject"]',
      )?.textContent,
    ).toContain('MAT-201');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="preview-name-subject"]',
      )?.textContent,
    ).toContain('Cálculo II');

    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-new-section"]',
    ) as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne('/api/paralelos');
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.withCredentials).toBe(true);
    expect(postReq.request.body).toEqual({
      materia: { codigo: 'MAT-201', nombre: 'Cálculo II' },
      semestreId: MOCK_SEMESTERS[0].id,
      designacion: 'Paralelo 3',
    });

    postReq.flush(
      {
        id: 'cccc3333-3333-4333-8333-333333333333',
        designacion: 'Paralelo 3',
        materia: { codigo: 'MAT-201', nombre: 'Cálculo II' },
        semestre: { periodo: '1-2026' },
      },
      { status: 201, statusText: 'Created' },
    );

    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      'cccc3333-3333-4333-8333-333333333333',
    ]);
  });

  it('normalizes NFD names to NFC and applies the 200-character limit to the composed name', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(NewSectionPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(MOCK_SEMESTERS);
    fixture.detectChanges();

    const longBase = 'A'.repeat(197);
    completeForm(fixture.nativeElement, {
      prefix: 'MAT',
      number: '205',
      name: longBase,
      level: 'III',
      semesterId: MOCK_SEMESTERS[0].id,
      section: '1',
    });
    fixture.detectChanges();

    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-new-section"]',
    ) as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting.expectNone('/api/paralelos');
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-subject-name"]')
        ?.textContent,
    ).toContain('200 caracteres');

    completeForm(fixture.nativeElement, {
      prefix: 'MAT',
      number: '205',
      name: 'Ca\u0301lculo   de Prueba',
      level: 'III',
      semesterId: MOCK_SEMESTERS[0].id,
      section: '2',
    });
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne('/api/paralelos');
    expect(postReq.request.body).toEqual({
      materia: { codigo: 'MAT-205', nombre: 'Cálculo de Prueba III' },
      semestreId: MOCK_SEMESTERS[0].id,
      designacion: 'Paralelo 2',
    });
    postReq.flush(
      {
        id: 'dddd4444-4444-4444-8444-444444444444',
        designacion: 'Paralelo 2',
        materia: { codigo: 'MAT-205', nombre: 'Cálculo de Prueba III' },
        semestre: { periodo: '1-2026' },
      },
      { status: 201, statusText: 'Created' },
    );
    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      'dddd4444-4444-4444-8444-444444444444',
    ]);
  });

  it('blocks incomplete codes and names with digits before sending HTTP', () => {
    const fixture = TestBed.createComponent(NewSectionPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(MOCK_SEMESTERS);
    fixture.detectChanges();

    completeForm(fixture.nativeElement, {
      prefix: 'MA',
      number: '12',
      name: 'Cálculo 2',
      level: '',
      semesterId: MOCK_SEMESTERS[0].id,
      section: '1',
    });
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-new-section"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting.expectNone('/api/paralelos');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-subject-prefix"]',
      ),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-subject-number"]',
      ),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-subject-name"]',
      )?.textContent,
    ).toContain('solo letras');
  });

  it('rejects trailing Roman numerals outside I–V and accepts a regular name such as Ingenieria Civil', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(NewSectionPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(MOCK_SEMESTERS);
    fixture.detectChanges();

    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-new-section"]',
    ) as HTMLFormElement;

    for (const invalid of ['Cálculo VI', 'Cálculo vi', 'Física X']) {
      completeForm(fixture.nativeElement, {
        prefix: 'MAT',
        number: '201',
        name: invalid,
        level: '',
        semesterId: MOCK_SEMESTERS[0].id,
        section: '1',
      });
      fixture.detectChanges();

      form.dispatchEvent(new Event('submit'));
      fixture.detectChanges();

      httpTesting.expectNone('/api/paralelos');
      expect(
        fixture.nativeElement.querySelector(
          '[data-testid="error-subject-name"]',
        )?.textContent,
      ).toContain('números romanos');
    }

    completeForm(fixture.nativeElement, {
      prefix: 'CIV',
      number: '101',
      name: 'Ingeniería Civil',
      level: '',
      semesterId: MOCK_SEMESTERS[0].id,
      section: '1',
    });
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne('/api/paralelos');
    expect(postReq.request.body).toEqual({
      materia: { codigo: 'CIV-101', nombre: 'Ingeniería Civil' },
      semestreId: MOCK_SEMESTERS[0].id,
      designacion: 'Paralelo 1',
    });
    postReq.flush(
      {
        id: 'eeee5555-5555-4555-8555-555555555555',
        designacion: 'Paralelo 1',
        materia: { codigo: 'CIV-101', nombre: 'Ingeniería Civil' },
        semestre: { periodo: '1-2026' },
      },
      { status: 201, statusText: 'Created' },
    );
    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      'eeee5555-5555-4555-8555-555555555555',
    ]);
  });

  it('shows the 409 CONFLICTO_ACADEMICO error and keeps the entered values', () => {
    const fixture = TestBed.createComponent(NewSectionPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(MOCK_SEMESTERS);
    fixture.detectChanges();

    completeForm(fixture.nativeElement, {
      prefix: 'MAT',
      number: '101',
      name: 'Álgebra Lineal',
      level: '',
      semesterId: MOCK_SEMESTERS[0].id,
      section: '2',
    });
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-new-section"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting.expectOne('/api/paralelos').flush(
      {
        statusCode: 409,
        codigo: 'CONFLICTO_ACADEMICO',
        message: 'El código MAT-101 ya está registrado con otro nombre oficial.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="error-creation-section"]')
        ?.textContent,
    ).toContain('ya está registrado con otro nombre oficial');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-subject-prefix"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('MAT');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-subject-number"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('101');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-subject-name"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('Álgebra Lineal');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-section-number"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe('2');
  });

  it('clears a semester UUID missing from the refreshed catalog after 404 and prevents resubmission', () => {
    const fixture = TestBed.createComponent(NewSectionPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(MOCK_SEMESTERS);
    fixture.detectChanges();

    completeForm(fixture.nativeElement, {
      prefix: 'MAT',
      number: '301',
      name: 'Ecuaciones Diferenciales',
      level: '',
      semesterId: MOCK_SEMESTERS[0].id,
      section: '4',
    });
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-new-section"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting.expectOne('/api/paralelos').flush(
      {
        statusCode: 404,
        codigo: 'RECURSO_NO_ENCONTRADO',
        message: 'Semestre no encontrado.',
      },
      { status: 404, statusText: 'Not Found' },
    );
    fixture.detectChanges();

    const btnRefresh = fixture.nativeElement.querySelector(
      '[data-testid="btn-refresh-semesters"]',
    ) as HTMLButtonElement;
    btnRefresh.click();
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush([MOCK_SEMESTERS[1]]);
    fixture.detectChanges();

    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-subject-prefix"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('MAT');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-subject-number"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('301');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-semester"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe('');

    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-new-section"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting.expectNone('/api/paralelos');
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-semester-id"]'),
    ).not.toBeNull();
  });

  it('handles an empty semester list and offers retry for a recoverable error', () => {
    const fixture = TestBed.createComponent(NewSectionPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/semestres')
      .flush(
        {
          statusCode: 503,
          codigo: 'DEPENDENCIA_NO_DISPONIBLE',
          message: 'Catálogo temporalmente indisponible.',
        },
        { status: 503, statusText: 'Service Unavailable' },
      );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="semesters-error"]')
        ?.textContent,
    ).toContain('Catálogo temporalmente indisponible.');

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-retry-semesters"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush([]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="semesters-empty"]')
        ?.textContent,
    ).toContain('No hay semestres habilitados');
  });

  it('redirects to /login when GET /api/semestres returns 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(NewSectionPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/semestres')
      .flush(
        {
          statusCode: 401,
          codigo: 'SESION_REQUERIDA',
          message: 'Sesión docente requerida.',
        },
        { status: 401, statusText: 'Unauthorized' },
      );

    expect(navigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { motivo: 'sesion' },
      replaceUrl: true,
    });
  });
});
