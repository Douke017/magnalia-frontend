import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { NuevoParaleloPageComponent } from './nuevo-paralelo-page.component';

const SEMESTRES_MOCK = [
  { id: '11111111-1111-4111-8111-111111111111', periodo: '1-2026' },
  { id: '22222222-2222-4222-8222-222222222222', periodo: '2-2026' },
];

describe('NuevoParaleloPageComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NuevoParaleloPageComponent],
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

  it('carga semestres, registra el paralelo con POST /api/paralelos y navega a su detalle', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(NuevoParaleloPageComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="semestres-cargando"]'),
    ).not.toBeNull();

    httpTesting.expectOne('/api/semestres').flush(SEMESTRES_MOCK);
    fixture.detectChanges();

    const inputCodigo = fixture.nativeElement.querySelector(
      '[data-testid="input-materia-codigo"]',
    ) as HTMLInputElement;
    const inputNombre = fixture.nativeElement.querySelector(
      '[data-testid="input-materia-nombre"]',
    ) as HTMLInputElement;
    const selectSemestre = fixture.nativeElement.querySelector(
      '[data-testid="select-semestre"]',
    ) as HTMLSelectElement;
    const inputDesignacion = fixture.nativeElement.querySelector(
      '[data-testid="input-designacion"]',
    ) as HTMLInputElement;

    inputCodigo.value = '  mat-201 ';
    inputCodigo.dispatchEvent(new Event('input'));
    inputNombre.value = '  Cálculo II ';
    inputNombre.dispatchEvent(new Event('input'));
    selectSemestre.value = SEMESTRES_MOCK[0].id;
    selectSemestre.dispatchEvent(new Event('change'));
    inputDesignacion.value = ' Paralelo A ';
    inputDesignacion.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-nuevo-paralelo"]',
    ) as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne('/api/paralelos');
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.withCredentials).toBe(true);
    expect(postReq.request.body).toEqual({
      materia: { codigo: 'mat-201', nombre: 'Cálculo II' },
      semestreId: SEMESTRES_MOCK[0].id,
      designacion: 'Paralelo A',
    });

    postReq.flush(
      {
        id: 'cccc3333-3333-4333-8333-333333333333',
        designacion: 'Paralelo A',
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

  it('ante 409 CONFLICTO_ACADEMICO muestra el error y conserva los valores ingresados', () => {
    const fixture = TestBed.createComponent(NuevoParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(SEMESTRES_MOCK);
    fixture.detectChanges();

    const inputCodigo = fixture.nativeElement.querySelector(
      '[data-testid="input-materia-codigo"]',
    ) as HTMLInputElement;
    const inputNombre = fixture.nativeElement.querySelector(
      '[data-testid="input-materia-nombre"]',
    ) as HTMLInputElement;
    const selectSemestre = fixture.nativeElement.querySelector(
      '[data-testid="select-semestre"]',
    ) as HTMLSelectElement;
    const inputDesignacion = fixture.nativeElement.querySelector(
      '[data-testid="input-designacion"]',
    ) as HTMLInputElement;

    inputCodigo.value = 'MAT-101';
    inputCodigo.dispatchEvent(new Event('input'));
    inputNombre.value = 'Nombre Distinto';
    inputNombre.dispatchEvent(new Event('input'));
    selectSemestre.value = SEMESTRES_MOCK[0].id;
    selectSemestre.dispatchEvent(new Event('change'));
    inputDesignacion.value = 'Paralelo A';
    inputDesignacion.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-nuevo-paralelo"]',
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
      fixture.nativeElement.querySelector('[data-testid="error-alta-paralelo"]')
        ?.textContent,
    ).toContain('ya está registrado con otro nombre oficial');
    expect(inputCodigo.value).toBe('MAT-101');
    expect(inputNombre.value).toBe('Nombre Distinto');
    expect(inputDesignacion.value).toBe('Paralelo A');
  });

  it('tras 404 y Actualizar semestres limpia semestreId si el UUID desaparecio del catalogo y evita reenviarlo', () => {
    const fixture = TestBed.createComponent(NuevoParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(SEMESTRES_MOCK);
    fixture.detectChanges();

    const inputCodigo = fixture.nativeElement.querySelector(
      '[data-testid="input-materia-codigo"]',
    ) as HTMLInputElement;
    const inputNombre = fixture.nativeElement.querySelector(
      '[data-testid="input-materia-nombre"]',
    ) as HTMLInputElement;
    const selectSemestre = fixture.nativeElement.querySelector(
      '[data-testid="select-semestre"]',
    ) as HTMLSelectElement;
    const inputDesignacion = fixture.nativeElement.querySelector(
      '[data-testid="input-designacion"]',
    ) as HTMLInputElement;
    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-nuevo-paralelo"]',
    ) as HTMLFormElement;

    inputCodigo.value = 'MAT-301';
    inputCodigo.dispatchEvent(new Event('input'));
    inputNombre.value = 'Ecuaciones Diferenciales';
    inputNombre.dispatchEvent(new Event('input'));
    selectSemestre.value = SEMESTRES_MOCK[0].id;
    selectSemestre.dispatchEvent(new Event('change'));
    inputDesignacion.value = 'Paralelo C';
    inputDesignacion.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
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

    const btnActualizar = fixture.nativeElement.querySelector(
      '[data-testid="btn-actualizar-semestres"]',
    ) as HTMLButtonElement;
    btnActualizar.click();
    fixture.detectChanges();

    // El catálogo nuevo ya no incluye SEMESTRES_MOCK[0]
    httpTesting.expectOne('/api/semestres').flush([SEMESTRES_MOCK[1]]);
    fixture.detectChanges();

    // Preserva los demás datos y limpia semestreId
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-materia-codigo"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('MAT-301');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-semestre"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe('');

    // Reenviar sin elegir un semestre vigente NO debe disparar POST con el UUID retirado
    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-nuevo-paralelo"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting.expectNone('/api/paralelos');
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-semestre-id"]'),
    ).not.toBeNull();
  });

  it('maneja lista vacia de semestres y error recuperable con Reintentar', () => {
    const fixture = TestBed.createComponent(NuevoParaleloPageComponent);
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
      fixture.nativeElement.querySelector('[data-testid="semestres-error"]')
        ?.textContent,
    ).toContain('Catálogo temporalmente indisponible.');

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-semestres"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush([]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="semestres-vacio"]')
        ?.textContent,
    ).toContain('No hay semestres habilitados');
  });

  it('redirige a /login si GET /api/semestres responde 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(NuevoParaleloPageComponent);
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
