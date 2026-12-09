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
import { LIMITES_EXAMENES } from '../../data-access/examenes-contract.types';
import { ExamenesParaleloPageComponent } from './examenes-paralelo-page.component';

const PARALELO_ID = 'aaaa2222-2222-4222-8222-222222222222';
const ELEMENTO_ID = 'e1111111-1111-4111-8111-111111111111';
const EXAMEN_ID = 'f1111111-1111-4111-8111-111111111111';
const INSCRIPCION_ID = '10000000-0000-4000-8000-000000000001';

function seleccionarArchivo(input: HTMLInputElement, file: File): void {
  Object.defineProperty(input, 'files', {
    value: [file],
    configurable: true,
  });
  input.dispatchEvent(new Event('change'));
}

describe('ExamenesParaleloPageComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let queryParamMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    paramMap$ = new BehaviorSubject(convertToParamMap({ id: PARALELO_ID }));
    queryParamMap$ = new BehaviorSubject(convertToParamMap({}));

    TestBed.configureTestingModule({
      imports: [ExamenesParaleloPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: paramMap$.asObservable(),
            queryParamMap: queryParamMap$.asObservable(),
          },
        },
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('si el paralelo no tiene elementos ofrece volver a administrarlos en /paralelos/:id', () => {
    const fixture = TestBed.createComponent(ExamenesParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/examenes`).flush([]);
    fixture.detectChanges();

    const enlaceElementos = fixture.nativeElement.querySelector(
      '[data-testid="btn-ir-elementos-paralelo"]',
    ) as HTMLAnchorElement;
    expect(enlaceElementos.getAttribute('href')).toBe(
      `/paralelos/${PARALELO_ID}`,
    );
  });

  it('envia enunciado en un POST multipart con Idempotency-Key, reutiliza la clave tras perdida y navega al detalle en 202', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ExamenesParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([
      { id: ELEMENTO_ID, nombre: 'Derivadas parciales' },
    ]);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/examenes`).flush([]);
    fixture.detectChanges();

    const selectEl = fixture.nativeElement.querySelector(
      '[data-testid="select-elemento-examen"]',
    ) as HTMLSelectElement;
    const inputTitulo = fixture.nativeElement.querySelector(
      '[data-testid="input-titulo-examen"]',
    ) as HTMLInputElement;
    const inputArchivo = fixture.nativeElement.querySelector(
      '[data-testid="input-archivo-enunciado"]',
    ) as HTMLInputElement;
    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-registrar-examen"]',
    ) as HTMLFormElement;

    selectEl.value = ELEMENTO_ID;
    selectEl.dispatchEvent(new Event('change'));
    inputTitulo.value = 'Primer Parcial';
    inputTitulo.dispatchEvent(new Event('input'));
    seleccionarArchivo(
      inputArchivo,
      new File(['%PDF-1.7 enunciado'], 'parcial-1.pdf', {
        type: 'application/pdf',
      }),
    );
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const post1 = httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/examenes`);
    expect(post1.request.method).toBe('POST');
    expect(post1.request.withCredentials).toBe(true);
    const clave1 = post1.request.headers.get('Idempotency-Key');
    expect(clave1).toMatch(/^[0-9a-f-]{36}$/i);

    const body1 = post1.request.body as FormData;
    expect(body1.get('elementoId')).toBe(ELEMENTO_ID);
    expect(body1.get('titulo')).toBe('Primer Parcial');
    expect(body1.get('puntajeMaximo')).toBeNull();
    expect(body1.get('archivo')).toBeInstanceOf(File);

    post1.error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="examen-sin-confirmar"]'),
    ).not.toBeNull();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-envio-examen"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const post2 = httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/examenes`);
    expect(post2.request.headers.get('Idempotency-Key')).toBe(clave1);

    post2.flush(
      {
        id: EXAMEN_ID,
        elementoId: ELEMENTO_ID,
        titulo: 'Primer Parcial',
        puntajeMaximo: null,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-07T16:50:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      PARALELO_ID,
      'examenes',
      EXAMEN_ID,
    ]);
  });

  it('bloquea enunciados que superan 16 MiB sin enviar peticion HTTP', () => {
    const fixture = TestBed.createComponent(ExamenesParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([
      { id: ELEMENTO_ID, nombre: 'Derivadas parciales' },
    ]);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/examenes`).flush([]);
    fixture.detectChanges();

    const selectEl = fixture.nativeElement.querySelector(
      '[data-testid="select-elemento-examen"]',
    ) as HTMLSelectElement;
    const inputTitulo = fixture.nativeElement.querySelector(
      '[data-testid="input-titulo-examen"]',
    ) as HTMLInputElement;
    const inputArchivo = fixture.nativeElement.querySelector(
      '[data-testid="input-archivo-enunciado"]',
    ) as HTMLInputElement;

    selectEl.value = ELEMENTO_ID;
    selectEl.dispatchEvent(new Event('change'));
    inputTitulo.value = 'Examen pesado';
    inputTitulo.dispatchEvent(new Event('input'));
    seleccionarArchivo(
      inputArchivo,
      new File(
        [new Uint8Array(LIMITES_EXAMENES.ENUNCIADO_MAX_BYTES + 1)],
        'enunciado-grande.pdf',
        { type: 'application/pdf' },
      ),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-registrar-examen"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting.expectNone(
      (req) =>
        req.method === 'POST' &&
        req.url === `/api/paralelos/${PARALELO_ID}/examenes`,
    );
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-registro-examen"]')
        ?.textContent,
    ).toContain('16 MiB');
  });

  it('conserva inscripcionId desde la nomina en los enlaces de examenes y al registrar uno nuevo', () => {
    queryParamMap$.next(convertToParamMap({ inscripcionId: INSCRIPCION_ID }));
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ExamenesParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([
      { id: ELEMENTO_ID, nombre: 'Derivadas parciales' },
    ]);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/examenes`).flush([
      {
        id: EXAMEN_ID,
        elementoId: ELEMENTO_ID,
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'LISTA',
        actualizadoEn: '2026-12-07T16:50:00Z',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="aviso-estudiante-preseleccionado"]',
      ),
    ).not.toBeNull();

    const enlaceExamen = fixture.nativeElement.querySelector(
      `[data-testid="examen-${EXAMEN_ID}"]`,
    ) as HTMLAnchorElement;
    expect(enlaceExamen.getAttribute('href')).toBe(
      `/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}?inscripcionId=${INSCRIPCION_ID}`,
    );

    const selectEl = fixture.nativeElement.querySelector(
      '[data-testid="select-elemento-examen"]',
    ) as HTMLSelectElement;
    const inputTitulo = fixture.nativeElement.querySelector(
      '[data-testid="input-titulo-examen"]',
    ) as HTMLInputElement;
    const inputArchivo = fixture.nativeElement.querySelector(
      '[data-testid="input-archivo-enunciado"]',
    ) as HTMLInputElement;

    selectEl.value = ELEMENTO_ID;
    selectEl.dispatchEvent(new Event('change'));
    inputTitulo.value = 'Segundo Parcial';
    inputTitulo.dispatchEvent(new Event('input'));
    seleccionarArchivo(
      inputArchivo,
      new File(['%PDF-1.7'], 'parcial-2.pdf', { type: 'application/pdf' }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-registrar-examen"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const nuevoId = 'f2222222-2222-4222-8222-222222222222';
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/examenes`).flush(
      {
        id: nuevoId,
        elementoId: ELEMENTO_ID,
        titulo: 'Segundo Parcial',
        puntajeMaximo: null,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-07T16:55:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(navigateSpy).toHaveBeenCalledWith(
      ['/paralelos', PARALELO_ID, 'examenes', nuevoId],
      { queryParams: { inscripcionId: INSCRIPCION_ID } },
    );
  });

  it('valida puntajeMaximo numerico (vacio, cero, limite y decimal positivo 0.005) mediante eventos del input real', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ExamenesParaleloPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([
      { id: ELEMENTO_ID, nombre: 'Derivadas parciales' },
    ]);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/examenes`).flush([]);
    fixture.detectChanges();

    const selectEl = fixture.nativeElement.querySelector(
      '[data-testid="select-elemento-examen"]',
    ) as HTMLSelectElement;
    const inputTitulo = fixture.nativeElement.querySelector(
      '[data-testid="input-titulo-examen"]',
    ) as HTMLInputElement;
    const inputPuntaje = fixture.nativeElement.querySelector(
      '[data-testid="input-puntaje-examen"]',
    ) as HTMLInputElement;
    const inputArchivo = fixture.nativeElement.querySelector(
      '[data-testid="input-archivo-enunciado"]',
    ) as HTMLInputElement;
    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-registrar-examen"]',
    ) as HTMLFormElement;

    selectEl.value = ELEMENTO_ID;
    selectEl.dispatchEvent(new Event('change'));
    inputTitulo.value = 'Parcial decimal';
    inputTitulo.dispatchEvent(new Event('input'));
    seleccionarArchivo(
      inputArchivo,
      new File(['%PDF-1.7'], 'parcial-dec.pdf', { type: 'application/pdf' }),
    );

    // 0 y 1000.01 deben bloquearse en cliente sin emitir POST
    inputPuntaje.value = '0';
    inputPuntaje.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    httpTesting.expectNone(`/api/paralelos/${PARALELO_ID}/examenes`);
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-examen-puntaje"]'),
    ).not.toBeNull();

    inputPuntaje.value = '1000.01';
    inputPuntaje.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    httpTesting.expectNone(`/api/paralelos/${PARALELO_ID}/examenes`);
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-examen-puntaje"]'),
    ).not.toBeNull();

    // Límite superior exacto 1000 es válido
    inputPuntaje.value = '1000';
    inputPuntaje.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-examen-puntaje"]'),
    ).toBeNull();

    // Vacío sigue siendo válido
    inputPuntaje.value = '';
    inputPuntaje.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-examen-puntaje"]'),
    ).toBeNull();

    // Decimal positivo 0.005 debe enviar POST multipart y navegar en 202
    inputPuntaje.value = '0.005';
    inputPuntaje.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-examen-puntaje"]'),
    ).toBeNull();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes`,
    );
    expect((postReq.request.body as FormData).get('puntajeMaximo')).toBe(
      '0.005',
    );
    postReq.flush(
      {
        id: EXAMEN_ID,
        elementoId: ELEMENTO_ID,
        titulo: 'Parcial decimal',
        puntajeMaximo: 0.005,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-08T02:45:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      PARALELO_ID,
      'examenes',
      EXAMEN_ID,
    ]);
  });
});
