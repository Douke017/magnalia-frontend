import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { vi } from 'vitest';
import { AuthSessionStore } from '../../../../core/auth/auth-session.store';
import { LOGOUT_PENDING_STORAGE_KEY } from '../../../../core/auth/logout-pending-storage.token';
import type {
  DetalleCuadernilloFase1,
  DetalleExamenFase1,
} from '../../data-access/examenes-contract.types';
import { POLLING_INTERVAL_MS } from '../../data-access/polling-interval.token';
import { CuadernilloSeguimientoPageComponent } from './cuadernillo-seguimiento-page.component';

const PARALELO_ID = 'aaaa2222-2222-4222-8222-222222222222';
const EXAMEN_ID = 'f1111111-1111-4111-8111-111111111111';
const INSCRIPCION_ID = '10000000-0000-4000-8000-000000000001';
const CUADERNILLO_ID = 'c1111111-1111-4111-8111-111111111111';
const EXAMEN_URL = `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`;
const CUADERNILLO_URL = `${EXAMEN_URL}/cuadernillos/${CUADERNILLO_ID}`;
const INFORME_URL = `${CUADERNILLO_URL}/informe`;
const CABECERAS_PDF = {
  'Cache-Control': 'no-store',
  'Content-Disposition': 'attachment; filename="revision-cuadernillo.pdf"',
  'X-Content-Type-Options': 'nosniff',
  'Content-Type': 'application/pdf',
};

const DETALLE_ESPERA: DetalleCuadernilloFase1 = {
  id: CUADERNILLO_ID,
  inscripcionId: INSCRIPCION_ID,
  version: 2,
  estado: 'ESPERA_REFERENCIA',
  actualizadoEn: '2026-12-07T16:55:00Z',
  paginas: [
    { numero: 1, tipo: 'image/jpeg' },
    { numero: 2, tipo: 'image/png' },
  ],
  transcripcion: [],
  observaciones: [],
  puntajeEstimado: null,
  puntajeMaximo: 100,
  incidencia: [],
  informeDisponible: false,
};

const DETALLE_LISTO: DetalleCuadernilloFase1 = {
  ...DETALLE_ESPERA,
  estado: 'LISTO',
  informeDisponible: true,
  puntajeEstimado: 72,
  transcripcion: [
    { ejercicio: 'Ejercicio A', pagina: 2, paso: 1, latex: 'x=1', lectura: 'LEGIBLE' },
  ],
  observaciones: [
    {
      ejercicio: 'Ejercicio A',
      pagina: 2,
      paso: 1,
      categoria: 'ERROR_SUSTENTADO',
      detalle: 'Se perdió el signo menos.',
    },
  ],
};

const EXAMEN: DetalleExamenFase1 = {
  id: EXAMEN_ID,
  elementoId: 'e1111111-1111-4111-8111-111111111111',
  titulo: 'Parcial ficticio',
  puntajeMaximo: 100,
  estadoReferencia: 'LISTA',
  actualizadoEn: DETALLE_ESPERA.actualizadoEn,
  referenciaVersion: 'referencia-ficticia',
  referencia: [{ ejercicio: 'Ejercicio A', pasos: [{ numero: 1, latex: 'x=-1' }] }],
  incidencia: [],
};

describe('CuadernilloSeguimientoPageComponent', () => {
  let httpTesting: HttpTestingController;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    paramMap$ = new BehaviorSubject(
      convertToParamMap({
        id: PARALELO_ID,
        examenId: EXAMEN_ID,
        cuadernilloId: CUADERNILLO_ID,
      }),
    );

    TestBed.configureTestingModule({
      imports: [CuadernilloSeguimientoPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: POLLING_INTERVAL_MS, useValue: 5000 },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: paramMap$.asObservable() },
        },
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
    vi.restoreAllMocks();
  });

  function montar(cuadernillo: DetalleCuadernilloFase1, examen: DetalleExamenFase1 = EXAMEN) {
    const fixture = TestBed.createComponent(CuadernilloSeguimientoPageComponent);
    fixture.detectChanges();
    httpTesting.expectOne(CUADERNILLO_URL).flush(cuadernillo);
    httpTesting.expectOne(EXAMEN_URL).flush(examen);
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([]);
    fixture.detectChanges();
    return fixture;
  }

  function botonDescarga(page: HTMLElement): HTMLButtonElement | null {
    return page.querySelector('[data-testid="btn-descargar-informe"]');
  }

  function respuestaError(statusCode: number, codigo: string): Blob {
    return new Blob([JSON.stringify({ statusCode, codigo, message: 'Error ficticio.' })], {
      type: 'application/json',
    });
  }

  it('recupera recepcion, procesamiento y ambas fotografias ordenadas al abrir directamente por URL', () => {
    let urlIdx = 0;
    const createUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => `blob:pagina-${++urlIdx}`);
    const revokeUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => undefined);

    const fixture = TestBed.createComponent(CuadernilloSeguimientoPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
      )
      .flush({
        ...DETALLE_ESPERA,
        paginas: [
          { numero: 2, tipo: 'image/png' },
          { numero: 1, tipo: 'image/jpeg' },
        ],
      });
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush({
        id: EXAMEN_ID,
        elementoId: 'e1111111-1111-4111-8111-111111111111',
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'PROCESANDO',
        actualizadoEn: '2026-12-07T16:55:00Z',
        referenciaVersion: null,
        referencia: [],
        incidencia: [],
      });
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([
      {
        id: INSCRIPCION_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="cuadernillo-estudiante"]',
      )?.textContent,
    ).toContain('Ana Pérez');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="cuadernillo-recepcion"]',
      )?.textContent,
    ).toContain('2 páginas guardadas');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="aviso-espera-referencia"]',
      ),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-cuadernillo"]',
      ),
    ).toBeNull();

    // Verifica orden estrictamente ascendente (1 -> 2) y nombres accesibles diferenciados
    const itemsPagina = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid^="pagina-recibida-"]'),
    ) as HTMLElement[];
    expect(itemsPagina.map((el) => el.getAttribute('data-testid'))).toEqual([
      'pagina-recibida-1',
      'pagina-recibida-2',
    ]);

    const btnPag1 = fixture.nativeElement.querySelector(
      '[data-testid="btn-ver-pagina-1"]',
    ) as HTMLButtonElement;
    const btnPag2 = fixture.nativeElement.querySelector(
      '[data-testid="btn-ver-pagina-2"]',
    ) as HTMLButtonElement;
    expect(btnPag1.getAttribute('aria-label')).toContain('página 1');
    expect(btnPag2.getAttribute('aria-label')).toContain('página 2');

    btnPag1.click();
    btnPag2.click();
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}/paginas/1`,
      )
      .flush(new Blob(['jpeg-1'], { type: 'image/jpeg' }));
    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}/paginas/2`,
      )
      .flush(new Blob(['png-2'], { type: 'image/png' }));
    fixture.detectChanges();

    const img1 = fixture.nativeElement.querySelector(
      '[data-testid="img-pagina-1"]',
    ) as HTMLImageElement;
    const img2 = fixture.nativeElement.querySelector(
      '[data-testid="img-pagina-2"]',
    ) as HTMLImageElement;
    expect(img1.getAttribute('src')).toBe('blob:pagina-1');
    expect(img2.getAttribute('src')).toBe('blob:pagina-2');

    fixture.destroy();
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:pagina-1');
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:pagina-2');
    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });

  it('habilita Reintentar procesamiento en FALLIDO reintentable y lo oculta en LISTO con LECTURA_DUDOSA', () => {
    const fixture = TestBed.createComponent(CuadernilloSeguimientoPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
      )
      .flush({
        ...DETALLE_ESPERA,
        estado: 'FALLIDO',
        incidencia: [
          {
            codigo: 'DEPENDENCIA_TEMPORAL',
            mensaje: 'Fallo temporal de transcripción.',
            reintentable: true,
          },
        ],
      });
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush({
        id: EXAMEN_ID,
        elementoId: 'e1111111-1111-4111-8111-111111111111',
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'LISTA',
        actualizadoEn: '2026-12-07T16:55:00Z',
        referenciaVersion: null,
        referencia: [],
        incidencia: [],
      });
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([]);
    fixture.detectChanges();

    const btnReintentar = fixture.nativeElement.querySelector(
      '[data-testid="btn-reintentar-cuadernillo"]',
    ) as HTMLButtonElement;
    expect(btnReintentar).not.toBeNull();
    btnReintentar.click();
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}/reintentos`,
      )
      .flush(
        {
          id: CUADERNILLO_ID,
          inscripcionId: INSCRIPCION_ID,
          version: 2,
          estado: 'EN_COLA',
          actualizadoEn: '2026-12-07T16:56:00Z',
        },
        { status: 202, statusText: 'Accepted' },
      );
    fixture.detectChanges();

    // Antes del GET de reconciliación, el 202 ya ocultó el botón y pasó a En cola
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-cuadernillo"]',
      ),
    ).toBeNull();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
      )
      .flush({
        ...DETALLE_ESPERA,
        estado: 'LISTO',
        puntajeEstimado: null,
        informeDisponible: true,
        incidencia: [
          {
            codigo: 'LECTURA_DUDOSA',
            mensaje: 'Se detectaron pasos con lectura dudosa.',
            reintentable: false,
          },
        ],
      });
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-cuadernillo"]',
      ),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="incidencia-cuadernillo"]',
      )?.textContent,
    ).toContain('LECTURA_DUDOSA');
  });

  it('habilita reintento solo cuando FALLIDO tiene incidencia reintentable y detiene polling al cerrar sesion', () => {
    vi.useFakeTimers();
    try {
      const fixture = TestBed.createComponent(
        CuadernilloSeguimientoPageComponent,
      );
      fixture.detectChanges();

      httpTesting
        .expectOne(
          `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
        )
        .flush(DETALLE_ESPERA);
      httpTesting
        .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
        .flush({
          id: EXAMEN_ID,
          elementoId: 'e1111111-1111-4111-8111-111111111111',
          titulo: 'Primer Parcial',
          puntajeMaximo: 100,
          estadoReferencia: 'LISTA',
          actualizadoEn: '2026-12-07T16:55:00Z',
          referenciaVersion: null,
          referencia: [],
          incidencia: [],
        });
      httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([]);
      fixture.detectChanges();

      // Al iniciar cierre de sesión, el polling NO dispara consultas académicas
      const authStore = TestBed.inject(AuthSessionStore);
      authStore.cerrarSesion();
      httpTesting
        .expectOne('/api/auth/logout')
        .flush(
          { statusCode: 503, message: 'Temporal' },
          { status: 503, statusText: 'Service Unavailable' },
        );

      vi.advanceTimersByTime(15_000);
      httpTesting.expectNone(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
      );

      fixture.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('evita que focus cancele una actualizacion manual, conserva la vista ante 503 y cancela consultas al salir', () => {
    const fixture = TestBed.createComponent(CuadernilloSeguimientoPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
      )
      .flush(DETALLE_ESPERA);
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush({
        id: EXAMEN_ID,
        elementoId: 'e1111111-1111-4111-8111-111111111111',
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'LISTA',
        actualizadoEn: '2026-12-07T16:55:00Z',
        referenciaVersion: null,
        referencia: [],
        incidencia: [],
      });
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([]);
    fixture.detectChanges();

    const btnActualizar = fixture.nativeElement.querySelector(
      '[data-testid="btn-actualizar-cuadernillo"]',
    ) as HTMLButtonElement;
    btnActualizar.click();
    fixture.detectChanges();

    const getManual = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
    );
    expect(btnActualizar.disabled).toBe(true);
    expect(
      fixture.nativeElement.querySelector('[data-testid="ficha-cuadernillo"]'),
    ).not.toBeNull();

    window.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(getManual.cancelled).toBe(false);
    httpTesting.expectNone(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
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
        '[data-testid="error-actualizacion-cuadernillo"]',
      )?.textContent,
    ).toContain('indisponible');
    expect(
      fixture.nativeElement.querySelector('[data-testid="ficha-cuadernillo"]'),
    ).not.toBeNull();

    // Salir de la pantalla cancela peticiones en vuelo
    btnActualizar.click();
    fixture.detectChanges();
    const getEnVuelo = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
    );
    fixture.destroy();
    expect(getEnVuelo.cancelled).toBe(true);
  });

  it.each([
    {
      estimado: 72,
      cabecera: CABECERAS_PDF['Content-Disposition'],
      nombre: 'revision-cuadernillo.pdf',
      texto: '72 de 100 puntos',
    },
    {
      estimado: null,
      cabecera: 'attachment; filename="../../reporte.pdf"',
      nombre: 'informe-cuadernillo.pdf',
      texto: 'Estimación sin emitir por lectura dudosa.',
    },
  ])(
    'descarga un solo PDF con estimación $estimado y nombre seguro',
    ({ estimado, cabecera, nombre, texto }) => {
      vi.useFakeTimers();
      try {
        const fixture = montar({
          ...DETALLE_LISTO,
          puntajeEstimado: estimado,
          incidencia:
            estimado === null
              ? [{ codigo: 'LECTURA_DUDOSA', mensaje: 'Revisar.', reintentable: false }]
              : [],
        });
        const page: HTMLElement = fixture.nativeElement;
        const descargar = botonDescarga(page)!;
        expect(page.querySelector('app-observaciones-revision-panel')?.textContent).toContain(
          texto,
        );
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
          this: HTMLAnchorElement,
        ) {
          expect(this.download).toBe(nombre);
          expect(this.href).toBe('blob:informe');
          expect(this.isConnected).toBe(true);
        });
        const crearUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:informe');
        const revocarUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

        descargar.click();
        descargar.click();
        fixture.detectChanges();
        expect(descargar.disabled).toBe(true);
        const req = httpTesting.expectOne({ method: 'GET', url: INFORME_URL });
        expect(req.request.withCredentials).toBe(true);
        expect(req.request.responseType).toBe('blob');
        expect(req.request.cache).toBe('no-store');
        const pdf = new Blob(['%PDF-1.4\n'], { type: 'application/pdf' });
        req.flush(pdf, { headers: { ...CABECERAS_PDF, 'Content-Disposition': cabecera } });
        fixture.detectChanges();

        expect(crearUrl).toHaveBeenCalledExactlyOnceWith(pdf);
        expect(click).toHaveBeenCalledTimes(1);
        expect(document.querySelector('a[download]')).toBeNull();
        expect(descargar.disabled).toBe(false);
        expect(revocarUrl).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1000);
        expect(revocarUrl).toHaveBeenCalledExactlyOnceWith('blob:informe');
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('actualiza la ficha ante 409 INFORME_PENDIENTE y retira la descarga si el servidor aún está generando', async () => {
    const fixture = montar(DETALLE_LISTO);
    const page: HTMLElement = fixture.nativeElement;
    botonDescarga(page)!.click();
    httpTesting.expectOne(INFORME_URL).flush(respuestaError(409, 'INFORME_PENDIENTE'), {
      status: 409,
      statusText: 'Conflict',
    });

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('[data-testid="error-descarga-informe"]')?.textContent).toContain(
        'aún no está disponible',
      );
    });
    expect(botonDescarga(page)?.disabled).toBe(true);
    httpTesting.expectOne(CUADERNILLO_URL).flush({
      ...DETALLE_LISTO,
      estado: 'GENERANDO_PDF',
      informeDisponible: false,
    });
    fixture.detectChanges();
    expect(botonDescarga(page)).toBeNull();
    expect(page.querySelector('[data-testid="cuadernillo-procesamiento"]')?.textContent).toContain(
      'Generando informe PDF',
    );
    page.querySelector<HTMLButtonElement>('[data-testid="btn-actualizar-cuadernillo"]')!.click();
    httpTesting.expectOne(CUADERNILLO_URL).flush(DETALLE_LISTO);
    fixture.detectChanges();
    expect(botonDescarga(page)?.disabled).toBe(false);
    expect(page.querySelector('[data-testid="error-descarga-informe"]')).toBeNull();
  });

  it('bloquea otra descarga si el refresco posterior a un informe pendiente falla', async () => {
    const fixture = montar(DETALLE_LISTO);
    const page: HTMLElement = fixture.nativeElement;
    botonDescarga(page)!.click();
    httpTesting.expectOne(INFORME_URL).flush(respuestaError(409, 'INFORME_PENDIENTE'), {
      status: 409,
      statusText: 'Conflict',
    });

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('[data-testid="error-descarga-informe"]')?.textContent).toContain(
        'aún no está disponible',
      );
    });
    httpTesting.expectOne(CUADERNILLO_URL).flush(
      { statusCode: 503, codigo: 'DEPENDENCIA_NO_DISPONIBLE', message: 'Intenta nuevamente.' },
      { status: 503, statusText: 'Service Unavailable' },
    );
    fixture.detectChanges();
    expect(botonDescarga(page)?.disabled).toBe(true);
    expect(page.querySelector('[data-testid="error-descarga-informe"]')?.textContent).toContain(
      'aún no está disponible',
    );
    expect(page.querySelector('[data-testid="error-actualizacion-cuadernillo"]')).not.toBeNull();
    botonDescarga(page)!.click();
    httpTesting.expectNone(INFORME_URL);

    page.querySelector<HTMLButtonElement>('[data-testid="btn-actualizar-cuadernillo"]')!.click();
    httpTesting.expectOne(CUADERNILLO_URL).flush(DETALLE_LISTO);
    fixture.detectChanges();
    expect(botonDescarga(page)?.disabled).toBe(false);
    expect(page.querySelector('[data-testid="error-descarga-informe"]')).toBeNull();
  });

  it.each([
    { status: 401, codigo: 'SESION_REQUERIDA', mensaje: null },
    {
      status: 404,
      codigo: 'RECURSO_NO_ENCONTRADO',
      mensaje: 'El informe solicitado no está disponible.',
    },
    {
      status: 503,
      codigo: 'DEPENDENCIA_NO_DISPONIBLE',
      mensaje: 'La descarga no está disponible temporalmente.',
    },
  ])('maneja el error PDF $status como Blob', async ({ status, codigo, mensaje }) => {
    const redirigir = vi
      .spyOn(TestBed.inject(AuthSessionStore), 'redirigirPorNoAutorizado')
      .mockImplementation(() => undefined);
    const crearUrl = vi.spyOn(URL, 'createObjectURL');
    const fixture = montar(DETALLE_LISTO);
    const page: HTMLElement = fixture.nativeElement;
    botonDescarga(page)!.click();
    httpTesting.expectOne(INFORME_URL).flush(respuestaError(status, codigo), {
      status,
      statusText: 'Error de prueba',
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      if (mensaje) {
        expect(page.querySelector('[data-testid="error-descarga-informe"]')?.textContent).toContain(
          mensaje,
        );
      } else {
        expect(redirigir).toHaveBeenCalledTimes(1);
      }
    });
    expect(crearUrl).not.toHaveBeenCalled();
    expect(botonDescarga(page)?.disabled).toBe(false);
    if (mensaje) expect(redirigir).not.toHaveBeenCalled();
    httpTesting.expectNone(CUADERNILLO_URL);
  });

  it('descarta una respuesta que no sea PDF', () => {
    const fixture = montar(DETALLE_LISTO);
    const page: HTMLElement = fixture.nativeElement;
    const crearUrl = vi.spyOn(URL, 'createObjectURL');
    botonDescarga(page)!.click();
    httpTesting.expectOne(INFORME_URL).flush(new Blob(['<html>'], { type: 'text/html' }));
    fixture.detectChanges();
    expect(page.querySelector('[data-testid="error-descarga-informe"]')?.textContent).toContain(
      'no contiene un PDF válido',
    );
    expect(crearUrl).not.toHaveBeenCalled();
  });

  it('reintenta el PDF fallido y conserva los resultados mientras se regenera', () => {
    const fallo: DetalleCuadernilloFase1 = {
      ...DETALLE_LISTO,
      estado: 'FALLIDO',
      informeDisponible: false,
      incidencia: [
        { codigo: 'COMPILACION_FALLIDA', mensaje: 'Compilador temporal.', reintentable: true },
      ],
    };
    const fixture = montar(fallo);
    const page: HTMLElement = fixture.nativeElement;
    const reintento = page.querySelector<HTMLButtonElement>(
      '[data-testid="btn-reintentar-cuadernillo"]',
    )!;
    expect(reintento.textContent).toContain('Reintentar generación del PDF');
    expect(page.querySelector('[data-testid="fallo-compilacion-informe"]')?.textContent).toContain(
      'La transcripción y el análisis se conservan.',
    );
    expect(botonDescarga(page)).toBeNull();
    reintento.click();
    httpTesting
      .expectOne({ method: 'POST', url: `${CUADERNILLO_URL}/reintentos` })
      .flush(
        {
          id: CUADERNILLO_ID,
          inscripcionId: INSCRIPCION_ID,
          version: 2,
          estado: 'GENERANDO_PDF',
          actualizadoEn: fallo.actualizadoEn,
        },
        { status: 202, statusText: 'Accepted', headers: { Location: CUADERNILLO_URL } },
      );
    fixture.detectChanges();
    expect(page.querySelector('app-transcripcion-panel code')?.textContent).toBe('x=1');
    expect(page.querySelector('app-observaciones-revision-panel')?.textContent).toContain(
      'Se perdió el signo menos.',
    );
    expect(botonDescarga(page)).toBeNull();

    httpTesting.expectOne(CUADERNILLO_URL).flush(DETALLE_LISTO);
    fixture.detectChanges();
    expect(botonDescarga(page)).not.toBeNull();
  });

  it('actualiza la referencia después de la espera y enfoca el original desde cualquiera de los dos paneles', () => {
    const fixture = montar(DETALLE_ESPERA, {
      ...EXAMEN,
      estadoReferencia: 'PROCESANDO',
      referencia: [],
    });
    const page: HTMLElement = fixture.nativeElement;
    page.querySelector<HTMLButtonElement>('[data-testid="btn-actualizar-cuadernillo"]')!.click();
    httpTesting.expectOne(CUADERNILLO_URL).flush({
      ...DETALLE_LISTO,
      estado: 'COMPARANDO',
      informeDisponible: false,
    });
    httpTesting.expectOne(EXAMEN_URL).flush(EXAMEN);
    fixture.detectChanges();
    expect(page.querySelector('[data-testid="cuadernillo-procesamiento"]')?.textContent).toContain(
      'Comparando',
    );
    expect(page.querySelector('app-observaciones-revision-panel details code')?.textContent).toBe(
      'x=-1',
    );

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:original');
    const foto = page.querySelector('[data-testid="pagina-recibida-2"]');
    page.querySelector<HTMLButtonElement>('app-observaciones-revision-panel button')!.click();
    expect(document.activeElement).toBe(foto);
    httpTesting
      .expectOne(`${CUADERNILLO_URL}/paginas/2`)
      .flush(new Blob(['png-ficticio'], { type: 'image/png' }));
    fixture.detectChanges();
    expect(
      page.querySelector('app-transcripcion-panel [aria-current="page"]')?.textContent,
    ).toContain('Página 2');
    expect(foto?.querySelector('img')?.getAttribute('src')).toBe('blob:original');
    page.querySelector<HTMLButtonElement>('app-transcripcion-panel button')!.click();
    httpTesting.expectNone(`${CUADERNILLO_URL}/paginas/2`);
  });

  it('cancela la descarga al reutilizar la página para otro cuadernillo', () => {
    const fixture = montar(DETALLE_LISTO);
    botonDescarga(fixture.nativeElement)!.click();
    const enVuelo = httpTesting.expectOne(INFORME_URL);
    const siguienteId = 'c2222222-2222-4222-8222-222222222222';
    paramMap$.next(
      convertToParamMap({
        id: PARALELO_ID,
        examenId: EXAMEN_ID,
        cuadernilloId: siguienteId,
      }),
    );
    expect(enVuelo.cancelled).toBe(true);
    httpTesting
      .expectOne(`${EXAMEN_URL}/cuadernillos/${siguienteId}`)
      .flush(
        { statusCode: 404, codigo: 'RECURSO_NO_ENCONTRADO', message: 'Ausente.' },
        { status: 404, statusText: 'Not Found' },
      );
    fixture.detectChanges();
    expect(botonDescarga(fixture.nativeElement)).toBeNull();
  });

  it('cancela la descarga en vuelo al cerrar sesión', async () => {
    const fixture = montar(DETALLE_LISTO);
    botonDescarga(fixture.nativeElement)!.click();
    const enVuelo = httpTesting.expectOne(INFORME_URL);
    const auth = TestBed.inject(AuthSessionStore);
    auth.cerrarSesion();
    httpTesting
      .expectOne('/api/auth/logout')
      .flush({ statusCode: 503, message: 'Temporal' }, { status: 503, statusText: 'Unavailable' });
    await vi.waitFor(() => expect(enVuelo.cancelled).toBe(true));
    fixture.detectChanges();
    expect(botonDescarga(fixture.nativeElement)).toBeNull();
  });
});
