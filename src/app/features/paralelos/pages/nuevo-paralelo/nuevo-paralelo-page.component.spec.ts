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

function completarFormulario(
  root: HTMLElement,
  datos: {
    sigla: string;
    numero: string;
    nombre: string;
    nivel?: string;
    semestreId: string;
    paralelo: string;
  },
): void {
  const inputSigla = root.querySelector(
    '[data-testid="input-materia-sigla"]',
  ) as HTMLInputElement;
  const inputNumero = root.querySelector(
    '[data-testid="input-materia-numero"]',
  ) as HTMLInputElement;
  const inputNombre = root.querySelector(
    '[data-testid="input-materia-nombre"]',
  ) as HTMLInputElement;
  const selectNivel = root.querySelector(
    '[data-testid="select-materia-nivel"]',
  ) as HTMLSelectElement;
  const selectSemestre = root.querySelector(
    '[data-testid="select-semestre"]',
  ) as HTMLSelectElement;
  const selectParalelo = root.querySelector(
    '[data-testid="select-paralelo-numero"]',
  ) as HTMLSelectElement;

  inputSigla.value = datos.sigla;
  inputSigla.dispatchEvent(new Event('input'));
  inputNumero.value = datos.numero;
  inputNumero.dispatchEvent(new Event('input'));
  inputNombre.value = datos.nombre;
  inputNombre.dispatchEvent(new Event('input'));
  selectNivel.value = datos.nivel ?? '';
  selectNivel.dispatchEvent(new Event('change'));
  selectSemestre.value = datos.semestreId;
  selectSemestre.dispatchEvent(new Event('change'));
  selectParalelo.value = datos.paralelo;
  selectParalelo.dispatchEvent(new Event('change'));
}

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

  it('compone sigla-numero, nombre con nivel y paralelo 1..7 al registrar con POST /api/paralelos', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(NuevoParaleloPageComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="semestres-cargando"]'),
    ).not.toBeNull();

    httpTesting.expectOne('/api/semestres').flush(SEMESTRES_MOCK);
    fixture.detectChanges();

    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-semestre"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe(SEMESTRES_MOCK[0].id);

    const opcionesNivel = Array.from(
      fixture.nativeElement.querySelectorAll(
        '[data-testid="select-materia-nivel"] option',
      ),
    ) as HTMLOptionElement[];
    expect(opcionesNivel.map((opt) => opt.textContent?.trim())).toEqual([
      'Sin nivel',
      'I',
      'II',
      'III',
      'IV',
      'V',
    ]);

    const opcionesParalelo = Array.from(
      fixture.nativeElement.querySelectorAll(
        '[data-testid="select-paralelo-numero"] option',
      ),
    ) as HTMLOptionElement[];
    expect(opcionesParalelo.map((opt) => opt.value)).toEqual([
      '',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
    ]);

    completarFormulario(fixture.nativeElement, {
      sigla: 'mat',
      numero: '201',
      nombre: '  Cálculo  ',
      nivel: 'II',
      semestreId: SEMESTRES_MOCK[0].id,
      paralelo: '3',
    });
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="preview-codigo-materia"]',
      )?.textContent,
    ).toContain('MAT-201');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="preview-nombre-materia"]',
      )?.textContent,
    ).toContain('Cálculo II');

    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-nuevo-paralelo"]',
    ) as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne('/api/paralelos');
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.withCredentials).toBe(true);
    expect(postReq.request.body).toEqual({
      materia: { codigo: 'MAT-201', nombre: 'Cálculo II' },
      semestreId: SEMESTRES_MOCK[0].id,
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

  it('acepta nombres Unicode NFD normalizandolos a NFC y valida el limite de 200 caracteres sobre el nombre compuesto', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(NuevoParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(SEMESTRES_MOCK);
    fixture.detectChanges();

    const baseLarga = 'A'.repeat(197);
    completarFormulario(fixture.nativeElement, {
      sigla: 'MAT',
      numero: '205',
      nombre: baseLarga,
      nivel: 'III',
      semestreId: SEMESTRES_MOCK[0].id,
      paralelo: '1',
    });
    fixture.detectChanges();

    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-nuevo-paralelo"]',
    ) as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting.expectNone('/api/paralelos');
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-materia-nombre"]')
        ?.textContent,
    ).toContain('200 caracteres');

    completarFormulario(fixture.nativeElement, {
      sigla: 'MAT',
      numero: '205',
      nombre: 'Ca\u0301lculo   de Prueba',
      nivel: 'III',
      semestreId: SEMESTRES_MOCK[0].id,
      paralelo: '2',
    });
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne('/api/paralelos');
    expect(postReq.request.body).toEqual({
      materia: { codigo: 'MAT-205', nombre: 'Cálculo de Prueba III' },
      semestreId: SEMESTRES_MOCK[0].id,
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

  it('bloquea en cliente codigo incompleto o nombre con numeros sin disparar HTTP', () => {
    const fixture = TestBed.createComponent(NuevoParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(SEMESTRES_MOCK);
    fixture.detectChanges();

    completarFormulario(fixture.nativeElement, {
      sigla: 'MA',
      numero: '12',
      nombre: 'Cálculo 2',
      nivel: '',
      semestreId: SEMESTRES_MOCK[0].id,
      paralelo: '1',
    });
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-nuevo-paralelo"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting.expectNone('/api/paralelos');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-materia-sigla"]',
      ),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-materia-numero"]',
      ),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-materia-nombre"]',
      )?.textContent,
    ).toContain('solo letras');
  });

  it('rechaza romanos fuera de I-V al final del nombre base y acepta nombres normales como Ingenieria Civil', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(NuevoParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(SEMESTRES_MOCK);
    fixture.detectChanges();

    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-nuevo-paralelo"]',
    ) as HTMLFormElement;

    for (const invalido of ['Cálculo VI', 'Cálculo vi', 'Física X']) {
      completarFormulario(fixture.nativeElement, {
        sigla: 'MAT',
        numero: '201',
        nombre: invalido,
        nivel: '',
        semestreId: SEMESTRES_MOCK[0].id,
        paralelo: '1',
      });
      fixture.detectChanges();

      form.dispatchEvent(new Event('submit'));
      fixture.detectChanges();

      httpTesting.expectNone('/api/paralelos');
      expect(
        fixture.nativeElement.querySelector(
          '[data-testid="error-materia-nombre"]',
        )?.textContent,
      ).toContain('números romanos');
    }

    completarFormulario(fixture.nativeElement, {
      sigla: 'CIV',
      numero: '101',
      nombre: 'Ingeniería Civil',
      nivel: '',
      semestreId: SEMESTRES_MOCK[0].id,
      paralelo: '1',
    });
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne('/api/paralelos');
    expect(postReq.request.body).toEqual({
      materia: { codigo: 'CIV-101', nombre: 'Ingeniería Civil' },
      semestreId: SEMESTRES_MOCK[0].id,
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

  it('ante 409 CONFLICTO_ACADEMICO muestra el error y conserva los valores ingresados', () => {
    const fixture = TestBed.createComponent(NuevoParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(SEMESTRES_MOCK);
    fixture.detectChanges();

    completarFormulario(fixture.nativeElement, {
      sigla: 'MAT',
      numero: '101',
      nombre: 'Álgebra Lineal',
      nivel: '',
      semestreId: SEMESTRES_MOCK[0].id,
      paralelo: '2',
    });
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
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-materia-sigla"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('MAT');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-materia-numero"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('101');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-materia-nombre"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('Álgebra Lineal');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-paralelo-numero"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe('2');
  });

  it('tras 404 y Actualizar semestres limpia semestreId si el UUID desaparecio del catalogo y evita reenviarlo', () => {
    const fixture = TestBed.createComponent(NuevoParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush(SEMESTRES_MOCK);
    fixture.detectChanges();

    completarFormulario(fixture.nativeElement, {
      sigla: 'MAT',
      numero: '301',
      nombre: 'Ecuaciones Diferenciales',
      nivel: '',
      semestreId: SEMESTRES_MOCK[0].id,
      paralelo: '4',
    });
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-nuevo-paralelo"]',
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

    const btnActualizar = fixture.nativeElement.querySelector(
      '[data-testid="btn-actualizar-semestres"]',
    ) as HTMLButtonElement;
    btnActualizar.click();
    fixture.detectChanges();

    httpTesting.expectOne('/api/semestres').flush([SEMESTRES_MOCK[1]]);
    fixture.detectChanges();

    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-materia-sigla"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('MAT');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-materia-numero"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('301');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-semestre"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe('');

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
