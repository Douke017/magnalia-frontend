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
import type { DetalleExamenFase1 } from '../../data-access/examenes-contract.types';
import { POLLING_INTERVAL_MS } from '../../data-access/polling-interval.token';
import { ExamenDetallePageComponent } from './examen-detalle-page.component';

const PARALELO_ID = 'aaaa2222-2222-4222-8222-222222222222';
const ELEMENTO_ID = 'e1111111-1111-4111-8111-111111111111';
const EXAMEN_ID = 'f1111111-1111-4111-8111-111111111111';
const INSCRIPCION_ID = '10000000-0000-4000-8000-000000000001';
const CUADERNILLO_ID = 'c1111111-1111-4111-8111-111111111111';

const DETALLE_EN_COLA: DetalleExamenFase1 = {
  id: EXAMEN_ID,
  elementoId: ELEMENTO_ID,
  titulo: 'Primer Parcial',
  puntajeMaximo: 100,
  estadoReferencia: 'EN_COLA',
  actualizadoEn: '2026-12-07T16:50:00Z',
  referenciaVersion: null,
  referencia: [],
  incidencia: [],
};

function crearJpeg(nombre: string): File {
  return new File(
    [new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46])],
    nombre,
    { type: 'image/jpeg' },
  );
}

function crearPng(nombre: string): File {
  return new File(
    [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    nombre,
    { type: 'image/png' },
  );
}

function seleccionarFotos(input: HTMLInputElement, files: File[]): void {
  Object.defineProperty(input, 'files', {
    value: files,
    configurable: true,
  });
  input.dispatchEvent(new Event('change'));
}

async function esperarLecturaFirma(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20));
}

describe('ExamenDetallePageComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let queryParamMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    paramMap$ = new BehaviorSubject(
      convertToParamMap({ id: PARALELO_ID, examenId: EXAMEN_ID }),
    );
    queryParamMap$ = new BehaviorSubject(convertToParamMap({}));

    TestBed.configureTestingModule({
      imports: [ExamenDetallePageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: POLLING_INTERVAL_MS, useValue: 600_000 },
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

  it('permite capturar y reordenar paginas mientras la referencia esta en cola, conserva Idempotency-Key tras fallo y navega en 202', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ExamenDetallePageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush(DETALLE_EN_COLA);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([
      { id: ELEMENTO_ID, nombre: 'Límites y continuidad' },
    ]);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([
      {
        id: INSCRIPCION_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
    ]);
    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos`,
      )
      .flush([]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="estado-referencia-badge"]',
      )?.textContent,
    ).toContain('En cola');

    const selectEst = fixture.nativeElement.querySelector(
      '[data-testid="select-estudiante-cuadernillo"]',
    ) as HTMLSelectElement;
    selectEst.value = INSCRIPCION_ID;
    selectEst.dispatchEvent(new Event('change'));

    const inputGaleria = fixture.nativeElement.querySelector(
      '[data-testid="input-galeria-cuadernillo"]',
    ) as HTMLInputElement;

    // Rechaza HEIC/WebP y acepta JPG + PNG
    const heicFalso = new File([new Uint8Array([0x00, 0x00, 0x00, 0x18])], 'foto.heic', {
      type: 'image/heic',
    });
    seleccionarFotos(inputGaleria, [
      crearJpeg('pagina-1.jpg'),
      heicFalso,
      crearPng('pagina-2.png'),
    ]);
    await esperarLecturaFirma();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="aviso-seleccion-cuadernillo"]',
      )?.textContent,
    ).toContain('HEIC/WebP');

    // Reordenar: subir página 2 al primer lugar
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-subir-pagina-2"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    // Enviar cuadernillo
    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-captura-cuadernillo"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const post1 = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos`,
    );
    const clave1 = post1.request.headers.get('Idempotency-Key');
    expect(clave1).toMatch(/^[0-9a-f-]{36}$/i);

    const form1 = post1.request.body as FormData;
    expect(form1.get('inscripcionId')).toBe(INSCRIPCION_ID);
    const nombresOrden1 = (form1.getAll('paginas') as File[]).map(
      (f) => f.name,
    );
    expect(nombresOrden1).toEqual(['pagina-2.png', 'pagina-1.jpg']);

    // Simular pérdida del 202
    post1.error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="cuadernillo-sin-confirmar"]',
      ),
    ).not.toBeNull();

    // Reintentar con exactamente la misma clave y orden
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-envio-cuadernillo"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const post2 = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos`,
    );
    expect(post2.request.headers.get('Idempotency-Key')).toBe(clave1);
    const nombresOrden2 = (
      (post2.request.body as FormData).getAll('paginas') as File[]
    ).map((f) => f.name);
    expect(nombresOrden2).toEqual(['pagina-2.png', 'pagina-1.jpg']);

    post2.flush(
      {
        id: CUADERNILLO_ID,
        inscripcionId: INSCRIPCION_ID,
        version: 1,
        estado: 'EN_COLA',
        actualizadoEn: '2026-12-07T16:51:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      PARALELO_ID,
      'examenes',
      EXAMEN_ID,
      'cuadernillos',
      CUADERNILLO_ID,
    ]);
  });

  it('habilita Reintentar referencia cuando FALLIDA es reintentable y refresca tras 202', () => {
    const fixture = TestBed.createComponent(ExamenDetallePageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush({
        ...DETALLE_EN_COLA,
        estadoReferencia: 'FALLIDA',
        incidencia: [
          {
            codigo: 'DEPENDENCIA_TEMPORAL',
            mensaje: 'Proveedor temporalmente indisponible.',
            reintentable: true,
          },
        ],
      });
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([]);
    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos`,
      )
      .flush([]);
    fixture.detectChanges();

    const btnReintentar = fixture.nativeElement.querySelector(
      '[data-testid="btn-reintentar-referencia"]',
    ) as HTMLButtonElement;
    expect(btnReintentar).not.toBeNull();
    btnReintentar.click();
    fixture.detectChanges();

    const postReintento = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/reintentos`,
    );
    expect(postReintento.request.method).toBe('POST');
    postReintento.flush(
      {
        id: EXAMEN_ID,
        elementoId: ELEMENTO_ID,
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-07T16:52:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );
    fixture.detectChanges();

    // Antes de que termine el GET de refresco, el 202 ya actualiza el estado y oculta el botón
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-referencia"]',
      ),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="estado-referencia-badge"]',
      )?.textContent,
    ).toContain('En cola');

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush(DETALLE_EN_COLA);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-referencia"]',
      ),
    ).toBeNull();
  });

  it('preselecciona el estudiante recibido por query param inscripcionId y permite abrir el enunciado original', () => {
    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:enunciado-privado');
    const revokeObjectUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => undefined);

    try {
      const otroId = '10000000-0000-4000-8000-000000000002';
      queryParamMap$.next(convertToParamMap({ inscripcionId: INSCRIPCION_ID }));

      const fixture = TestBed.createComponent(ExamenDetallePageComponent);
      fixture.detectChanges();

      httpTesting
        .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
        .flush(DETALLE_EN_COLA);
      httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([]);
      httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([
        {
          id: INSCRIPCION_ID,
          nombre: 'Ana Pérez',
          correo: 'ana.perez@ucb.edu.bo',
        },
        {
          id: otroId,
          nombre: 'Luis Rojas',
          correo: 'luis.rojas@ucb.edu.bo',
        },
      ]);
      httpTesting
        .expectOne(
          `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos`,
        )
        .flush([]);
      fixture.detectChanges();

      const selectEst = fixture.nativeElement.querySelector(
        '[data-testid="select-estudiante-cuadernillo"]',
      ) as HTMLSelectElement;
      expect(selectEst.value).toBe(INSCRIPCION_ID);

      const enlaceVolver = fixture.nativeElement.querySelector(
        '[data-testid="btn-volver-examenes"]',
      ) as HTMLAnchorElement;
      expect(enlaceVolver.getAttribute('href')).toBe(
        `/paralelos/${PARALELO_ID}/examenes?inscripcionId=${INSCRIPCION_ID}`,
      );

      (
        fixture.nativeElement.querySelector(
          '[data-testid="btn-ver-enunciado"]',
        ) as HTMLButtonElement
      ).click();
      fixture.detectChanges();

      httpTesting
        .expectOne(
          `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/enunciado`,
        )
        .flush(new Blob(['%PDF-1.7'], { type: 'application/pdf' }));
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('[data-testid="visor-enunciado"]'),
      ).not.toBeNull();
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);

      (
        fixture.nativeElement.querySelector(
          '[data-testid="btn-cerrar-enunciado"]',
        ) as HTMLButtonElement
      ).click();
      fixture.detectChanges();

      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:enunciado-privado');
    } finally {
      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
    }
  });

  it('al pulsar Actualizar estado mantiene montado el panel de captura y conserva estudiante manual y fotos adjuntas', async () => {
    const otroId = '10000000-0000-4000-8000-000000000002';
    queryParamMap$.next(convertToParamMap({ inscripcionId: INSCRIPCION_ID }));

    const fixture = TestBed.createComponent(ExamenDetallePageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush(DETALLE_EN_COLA);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([
      {
        id: INSCRIPCION_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
      {
        id: otroId,
        nombre: 'Luis Rojas',
        correo: 'luis.rojas@ucb.edu.bo',
      },
    ]);
    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos`,
      )
      .flush([]);
    fixture.detectChanges();

    const selectEst = fixture.nativeElement.querySelector(
      '[data-testid="select-estudiante-cuadernillo"]',
    ) as HTMLSelectElement;
    expect(selectEst.value).toBe(INSCRIPCION_ID);

    selectEst.value = otroId;
    selectEst.dispatchEvent(new Event('change'));

    const inputGaleria = fixture.nativeElement.querySelector(
      '[data-testid="input-galeria-cuadernillo"]',
    ) as HTMLInputElement;
    seleccionarFotos(inputGaleria, [crearPng('hoja-luis.png')]);
    await esperarLecturaFirma();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="lista-paginas-borrador"]')
        ?.textContent,
    ).toContain('hoja-luis.png');

    const btnActualizar = fixture.nativeElement.querySelector(
      '[data-testid="btn-actualizar-examen"]',
    ) as HTMLButtonElement;
    btnActualizar.click();
    fixture.detectChanges();

    // Con el GET retenido, el panel sigue montado y conserva borrador y estudiante manual
    const getRefresco = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`,
    );
    expect(btnActualizar.disabled).toBe(true);
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-estudiante-cuadernillo"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe(otroId);
    expect(
      fixture.nativeElement.querySelector('[data-testid="lista-paginas-borrador"]')
        ?.textContent,
    ).toContain('hoja-luis.png');

    // Si un refresco manual falla con 503 tras recuperar foco con referencia activa, no se cancela y muestra el aviso
    getRefresco.flush({
      ...DETALLE_EN_COLA,
      estadoReferencia: 'EN_COLA',
    });
    fixture.detectChanges();

    expect(btnActualizar.disabled).toBe(false);
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-estudiante-cuadernillo"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe(otroId);
    expect(
      fixture.nativeElement.querySelector('[data-testid="lista-paginas-borrador"]')
        ?.textContent,
    ).toContain('hoja-luis.png');

    btnActualizar.click();
    fixture.detectChanges();

    const getManual = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`,
    );
    window.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(getManual.cancelled).toBe(false);
    httpTesting.expectNone(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`,
    );

    getManual.flush(
      {
        statusCode: 503,
        codigo: 'DEPENDENCIA_NO_DISPONIBLE',
        message: 'Servicio temporalmente indisponible.',
      },
      { status: 503, statusText: 'Service Unavailable' },
    );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-actualizacion-examen"]',
      )?.textContent,
    ).toContain('indisponible');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-estudiante-cuadernillo"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe(otroId);
    expect(
      fixture.nativeElement.querySelector('[data-testid="lista-paginas-borrador"]')
        ?.textContent,
    ).toContain('hoja-luis.png');
  });

  it('muestra error sanitizado en cuadernillos ante 404 y parsea errores JSON en Blob del enunciado', async () => {
    const fixture = TestBed.createComponent(ExamenDetallePageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush(DETALLE_EN_COLA);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([]);
    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos`,
      )
      .flush(
        {
          statusCode: 404,
          codigo: 'RECURSO_NO_ENCONTRADO',
          message: 'El examen solicitado no existe.',
        },
        { status: 404, statusText: 'Not Found' },
      );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="cuadernillos-error"]')
        ?.textContent,
    ).toContain('El examen solicitado no existe.');

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-ver-enunciado"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const errorBlob = new Blob(
      [
        JSON.stringify({
          statusCode: 503,
          codigo: 'DEPENDENCIA_NO_DISPONIBLE',
          message: 'El archivo del enunciado no está disponible temporalmente.',
        }),
      ],
      { type: 'application/json' },
    );
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/enunciado`)
      .flush(errorBlob, { status: 503, statusText: 'Service Unavailable' });

    await esperarLecturaFirma();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="error-enunciado"]')
        ?.textContent,
    ).toContain('El archivo del enunciado no está disponible temporalmente.');

    // Un Blob con mensaje técnico interno se sanitiza con el mensaje de respaldo
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-ver-enunciado"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const tecnicoBlob = new Blob(
      [
        JSON.stringify({
          statusCode: 500,
          message: 'ENOENT: no such file or directory',
        }),
      ],
      { type: 'application/json' },
    );
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/enunciado`)
      .flush(tecnicoBlob, { status: 500, statusText: 'Internal Server Error' });

    await esperarLecturaFirma();
    fixture.detectChanges();

    const textoError = fixture.nativeElement.querySelector(
      '[data-testid="error-enunciado"]',
    )?.textContent as string;
    expect(textoError).not.toContain('ENOENT');
    expect(textoError).toContain('No se pudo abrir el enunciado original');
  });

  it('genera clave nueva al cambiar orden o estudiante, distingue Enviando/Recibido y aplica limites de lote y MIME', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const otroId = '10000000-0000-4000-8000-000000000002';

    const fixture = TestBed.createComponent(ExamenDetallePageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush(DETALLE_EN_COLA);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([
      {
        id: INSCRIPCION_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
      {
        id: otroId,
        nombre: 'Luis Rojas',
        correo: 'luis.rojas@ucb.edu.bo',
      },
    ]);
    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos`,
      )
      .flush([]);
    fixture.detectChanges();

    const selectEst = fixture.nativeElement.querySelector(
      '[data-testid="select-estudiante-cuadernillo"]',
    ) as HTMLSelectElement;
    selectEst.value = INSCRIPCION_ID;
    selectEst.dispatchEvent(new Event('change'));

    const inputGaleria = fixture.nativeElement.querySelector(
      '[data-testid="input-galeria-cuadernillo"]',
    ) as HTMLInputElement;

    const pngDisfrazado = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      'falso.jpg',
      { type: 'image/jpeg' },
    );
    const grande = new File(
      [new Uint8Array([0xff, 0xd8, 0xff]), new Uint8Array(8 * 1024 * 1024)],
      'pesada.jpg',
      { type: 'image/jpeg' },
    );
    seleccionarFotos(inputGaleria, [
      pngDisfrazado,
      grande,
      crearJpeg('sintetica-1.jpg'),
      crearPng('sintetica-2.png'),
    ]);
    await esperarLecturaFirma();
    fixture.detectChanges();

    const aviso = fixture.nativeElement.querySelector(
      '[data-testid="aviso-seleccion-cuadernillo"]',
    )?.textContent as string;
    expect(aviso).toContain('falso.jpg');
    expect(aviso).toContain('8 MiB');

    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-captura-cuadernillo"]',
    ) as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="btn-enviar-cuadernillo"]')
        ?.textContent,
    ).toContain('Enviando…');

    const req1 = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos`,
    );
    const claveOriginal = req1.request.headers.get('Idempotency-Key');
    req1.flush(
      {
        statusCode: 503,
        codigo: 'DEPENDENCIA_NO_DISPONIBLE',
        message: 'Temporal',
      },
      { status: 503, statusText: 'Service Unavailable' },
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-subir-pagina-2"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const req2 = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos`,
    );
    const claveTrasReorden = req2.request.headers.get('Idempotency-Key');
    expect(claveTrasReorden).not.toBe(claveOriginal);

    req2.flush(
      {
        id: CUADERNILLO_ID,
        inscripcionId: INSCRIPCION_ID,
        version: 1,
        estado: 'EN_COLA',
        actualizadoEn: '2026-12-08T23:25:00Z',
      },
      {
        status: 202,
        statusText: 'Accepted',
        headers: {
          Location: `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
        },
      },
    );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="cuadernillo-recibido"]')
        ?.textContent,
    ).toContain('Recibido (v1)');
    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      PARALELO_ID,
      'examenes',
      EXAMEN_ID,
      'cuadernillos',
      CUADERNILLO_ID,
    ]);
  });

  it('cancela el GET en vuelo al cambiar de ruta y un 401 tardio no redirige', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ExamenDetallePageComponent);
    fixture.detectChanges();

    const req = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`,
    );
    fixture.destroy();

    expect(req.cancelled).toBe(true);
    expect(navigateSpy).not.toHaveBeenCalled();
  });
});
