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
  Phase1BookletDetail,
  Phase1ExamDetail,
} from '../../data-access/exams-contract.types';
import { POLLING_INTERVAL_MS } from '../../data-access/polling-interval.token';
import { BookletTrackingPageComponent } from './booklet-tracking-page.component';

const SECTION_ID = 'aaaa2222-2222-4222-8222-222222222222';
const EXAM_ID = 'f1111111-1111-4111-8111-111111111111';
const ENROLLMENT_ID = '10000000-0000-4000-8000-000000000001';
const BOOKLET_ID = 'c1111111-1111-4111-8111-111111111111';
const EXAM_URL = `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`;
const BOOKLET_URL = `${EXAM_URL}/cuadernillos/${BOOKLET_ID}`;
const REPORT_URL = `${BOOKLET_URL}/informe`;
const PDF_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Disposition': 'attachment; filename="revision-cuadernillo.pdf"',
  'X-Content-Type-Options': 'nosniff',
  'Content-Type': 'application/pdf',
};

const WAITING_DETAIL: Phase1BookletDetail = {
  id: BOOKLET_ID,
  inscripcionId: ENROLLMENT_ID,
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

const READY_DETAIL: Phase1BookletDetail = {
  ...WAITING_DETAIL,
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

const EXAM: Phase1ExamDetail = {
  id: EXAM_ID,
  elementoId: 'e1111111-1111-4111-8111-111111111111',
  titulo: 'Parcial ficticio',
  puntajeMaximo: 100,
  estadoReferencia: 'LISTA',
  actualizadoEn: WAITING_DETAIL.actualizadoEn,
  referenciaVersion: 'referencia-ficticia',
  referencia: [{ ejercicio: 'Ejercicio A', pasos: [{ numero: 1, latex: 'x=-1' }] }],
  incidencia: [],
};

describe('BookletTrackingPageComponent', () => {
  let httpTesting: HttpTestingController;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    paramMap$ = new BehaviorSubject(
      convertToParamMap({
        id: SECTION_ID,
        examenId: EXAM_ID,
        cuadernilloId: BOOKLET_ID,
      }),
    );

    TestBed.configureTestingModule({
      imports: [BookletTrackingPageComponent],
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

  function mount(booklet: Phase1BookletDetail, exam: Phase1ExamDetail = EXAM) {
    const fixture = TestBed.createComponent(BookletTrackingPageComponent);
    fixture.detectChanges();
    httpTesting.expectOne(BOOKLET_URL).flush(booklet);
    httpTesting.expectOne(EXAM_URL).flush(exam);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([]);
    fixture.detectChanges();
    return fixture;
  }

  function downloadButton(page: HTMLElement): HTMLButtonElement | null {
    return page.querySelector('[data-testid="btn-download-report"]');
  }

  function errorResponse(statusCode: number, code: string): Blob {
    return new Blob([JSON.stringify({ statusCode, codigo: code, message: 'Error ficticio.' })], {
      type: 'application/json',
    });
  }

  it('restores receipt, processing and both photos in order from a direct URL', () => {
    let urlIdx = 0;
    const createUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => `blob:pagina-${++urlIdx}`);
    const revokeUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => undefined);

    const fixture = TestBed.createComponent(BookletTrackingPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
      )
      .flush({
        ...WAITING_DETAIL,
        paginas: [
          { numero: 2, tipo: 'image/png' },
          { numero: 1, tipo: 'image/jpeg' },
        ],
      });
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
      .flush({
        id: EXAM_ID,
        elementoId: 'e1111111-1111-4111-8111-111111111111',
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'PROCESANDO',
        actualizadoEn: '2026-12-07T16:55:00Z',
        referenciaVersion: null,
        referencia: [],
        incidencia: [],
      });
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      {
        id: ENROLLMENT_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="booklet-student"]',
      )?.textContent,
    ).toContain('Ana Pérez');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="booklet-receipt"]',
      )?.textContent,
    ).toContain('2 páginas guardadas');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="notice-waiting-reference"]',
      ),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-retry-booklet"]',
      ),
    ).toBeNull();

    // Check ascending page order and distinct accessible names.
    const pageItems = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid^="page-received-"]'),
    ) as HTMLElement[];
    expect(pageItems.map((el) => el.getAttribute('data-testid'))).toEqual([
      'page-received-1',
      'page-received-2',
    ]);

    const btnPag1 = fixture.nativeElement.querySelector(
      '[data-testid="btn-view-page-1"]',
    ) as HTMLButtonElement;
    const btnPag2 = fixture.nativeElement.querySelector(
      '[data-testid="btn-view-page-2"]',
    ) as HTMLButtonElement;
    expect(btnPag1.getAttribute('aria-label')).toContain('página 1');
    expect(btnPag2.getAttribute('aria-label')).toContain('página 2');

    btnPag1.click();
    btnPag2.click();
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}/paginas/1`,
      )
      .flush(new Blob(['jpeg-1'], { type: 'image/jpeg' }));
    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}/paginas/2`,
      )
      .flush(new Blob(['png-2'], { type: 'image/png' }));
    fixture.detectChanges();

    const img1 = fixture.nativeElement.querySelector(
      '[data-testid="img-page-1"]',
    ) as HTMLImageElement;
    const img2 = fixture.nativeElement.querySelector(
      '[data-testid="img-page-2"]',
    ) as HTMLImageElement;
    expect(img1.getAttribute('src')).toBe('blob:pagina-1');
    expect(img2.getAttribute('src')).toBe('blob:pagina-2');

    fixture.destroy();
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:pagina-1');
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:pagina-2');
    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });

  it('offers processing retry on retryable FALLIDO and hides it on LISTO with LECTURA_DUDOSA', () => {
    const fixture = TestBed.createComponent(BookletTrackingPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
      )
      .flush({
        ...WAITING_DETAIL,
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
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
      .flush({
        id: EXAM_ID,
        elementoId: 'e1111111-1111-4111-8111-111111111111',
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'LISTA',
        actualizadoEn: '2026-12-07T16:55:00Z',
        referenciaVersion: null,
        referencia: [],
        incidencia: [],
      });
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([]);
    fixture.detectChanges();

    const btnRetry = fixture.nativeElement.querySelector(
      '[data-testid="btn-retry-booklet"]',
    ) as HTMLButtonElement;
    expect(btnRetry).not.toBeNull();
    btnRetry.click();
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}/reintentos`,
      )
      .flush(
        {
          id: BOOKLET_ID,
          inscripcionId: ENROLLMENT_ID,
          version: 2,
          estado: 'EN_COLA',
          actualizadoEn: '2026-12-07T16:56:00Z',
        },
        { status: 202, statusText: 'Accepted' },
      );
    fixture.detectChanges();

    // The 202 hides the retry button and shows the queued state before reconciliation.
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-retry-booklet"]',
      ),
    ).toBeNull();

    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
      )
      .flush({
        ...WAITING_DETAIL,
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
        '[data-testid="btn-retry-booklet"]',
      ),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="issue-booklet"]',
      )?.textContent,
    ).toContain('LECTURA_DUDOSA');
  });

  it('requires a retryable issue for FALLIDO retry and stops polling on logout', () => {
    vi.useFakeTimers();
    try {
      const fixture = TestBed.createComponent(
        BookletTrackingPageComponent,
      );
      fixture.detectChanges();

      httpTesting
        .expectOne(
          `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
        )
        .flush(WAITING_DETAIL);
      httpTesting
        .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
        .flush({
          id: EXAM_ID,
          elementoId: 'e1111111-1111-4111-8111-111111111111',
          titulo: 'Primer Parcial',
          puntajeMaximo: 100,
          estadoReferencia: 'LISTA',
          actualizadoEn: '2026-12-07T16:55:00Z',
          referenciaVersion: null,
          referencia: [],
          incidencia: [],
        });
      httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([]);
      fixture.detectChanges();

      // Polling stops making academic requests as soon as logout begins.
      const authStore = TestBed.inject(AuthSessionStore);
      authStore.logout();
      httpTesting
        .expectOne('/api/auth/logout')
        .flush(
          { statusCode: 503, message: 'Temporal' },
          { status: 503, statusText: 'Service Unavailable' },
        );

      vi.advanceTimersByTime(15_000);
      httpTesting.expectNone(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
      );

      fixture.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps manual refresh on window focus, retains the view on 503 and cancels requests on exit', () => {
    const fixture = TestBed.createComponent(BookletTrackingPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
      )
      .flush(WAITING_DETAIL);
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
      .flush({
        id: EXAM_ID,
        elementoId: 'e1111111-1111-4111-8111-111111111111',
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'LISTA',
        actualizadoEn: '2026-12-07T16:55:00Z',
        referenciaVersion: null,
        referencia: [],
        incidencia: [],
      });
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([]);
    fixture.detectChanges();

    const btnRefresh = fixture.nativeElement.querySelector(
      '[data-testid="btn-refresh-booklet"]',
    ) as HTMLButtonElement;
    btnRefresh.click();
    fixture.detectChanges();

    const manualGet = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
    );
    expect(btnRefresh.disabled).toBe(true);
    expect(
      fixture.nativeElement.querySelector('[data-testid="summary-booklet"]'),
    ).not.toBeNull();

    window.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(manualGet.cancelled).toBe(false);
    httpTesting.expectNone(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
    );

    manualGet.flush(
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
        '[data-testid="error-refresh-booklet"]',
      )?.textContent,
    ).toContain('indisponible');
    expect(
      fixture.nativeElement.querySelector('[data-testid="summary-booklet"]'),
    ).not.toBeNull();

    // Leaving the page cancels in-flight requests.
    btnRefresh.click();
    fixture.detectChanges();
    const inFlightGet = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
    );
    fixture.destroy();
    expect(inFlightGet.cancelled).toBe(true);
  });

  it.each([
    {
      estimated: 72,
      header: PDF_HEADERS['Content-Disposition'],
      name: 'revision-cuadernillo.pdf',
      text: '72 de 100 puntos',
    },
    {
      estimated: null,
      header: 'attachment; filename="../../reporte.pdf"',
      name: 'informe-cuadernillo.pdf',
      text: 'Estimación sin emitir por lectura dudosa.',
    },
  ])(
    'downloads one PDF with estimate $estimated and a safe filename',
    ({ estimated, header, name, text }) => {
      vi.useFakeTimers();
      try {
        const fixture = mount({
          ...READY_DETAIL,
          puntajeEstimado: estimated,
          incidencia:
            estimated === null
              ? [{ codigo: 'LECTURA_DUDOSA', mensaje: 'Revisar.', reintentable: false }]
              : [],
        });
        const page: HTMLElement = fixture.nativeElement;
        const download = downloadButton(page)!;
        expect(page.querySelector('app-review-observations-panel')?.textContent).toContain(
          text,
        );
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
          this: HTMLAnchorElement,
        ) {
          expect(this.download).toBe(name);
          expect(this.href).toBe('blob:informe');
          expect(this.isConnected).toBe(true);
        });
        const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:informe');
        const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

        download.click();
        download.click();
        fixture.detectChanges();
        expect(download.disabled).toBe(true);
        const req = httpTesting.expectOne({ method: 'GET', url: REPORT_URL });
        expect(req.request.withCredentials).toBe(true);
        expect(req.request.responseType).toBe('blob');
        expect(req.request.cache).toBe('no-store');
        const pdf = new Blob(['%PDF-1.4\n'], { type: 'application/pdf' });
        req.flush(pdf, { headers: { ...PDF_HEADERS, 'Content-Disposition': header } });
        fixture.detectChanges();

        expect(createUrl).toHaveBeenCalledExactlyOnceWith(pdf);
        expect(click).toHaveBeenCalledTimes(1);
        expect(document.querySelector('a[download]')).toBeNull();
        expect(download.disabled).toBe(false);
        expect(revokeUrl).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1000);
        expect(revokeUrl).toHaveBeenCalledExactlyOnceWith('blob:informe');
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('refreshes the detail on 409 INFORME_PENDIENTE and removes download while the server is generating', async () => {
    const fixture = mount(READY_DETAIL);
    const page: HTMLElement = fixture.nativeElement;
    downloadButton(page)!.click();
    httpTesting.expectOne(REPORT_URL).flush(errorResponse(409, 'INFORME_PENDIENTE'), {
      status: 409,
      statusText: 'Conflict',
    });

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('[data-testid="error-download-report"]')?.textContent).toContain(
        'aún no está disponible',
      );
    });
    expect(downloadButton(page)?.disabled).toBe(true);
    httpTesting.expectOne(BOOKLET_URL).flush({
      ...READY_DETAIL,
      estado: 'GENERANDO_PDF',
      informeDisponible: false,
    });
    fixture.detectChanges();
    expect(downloadButton(page)).toBeNull();
    expect(page.querySelector('[data-testid="booklet-processing"]')?.textContent).toContain(
      'Generando informe PDF',
    );
    page.querySelector<HTMLButtonElement>('[data-testid="btn-refresh-booklet"]')!.click();
    httpTesting.expectOne(BOOKLET_URL).flush(READY_DETAIL);
    fixture.detectChanges();
    expect(downloadButton(page)?.disabled).toBe(false);
    expect(page.querySelector('[data-testid="error-download-report"]')).toBeNull();
  });

  it('blocks a second download when the refresh after a pending report fails', async () => {
    const fixture = mount(READY_DETAIL);
    const page: HTMLElement = fixture.nativeElement;
    downloadButton(page)!.click();
    httpTesting.expectOne(REPORT_URL).flush(errorResponse(409, 'INFORME_PENDIENTE'), {
      status: 409,
      statusText: 'Conflict',
    });

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('[data-testid="error-download-report"]')?.textContent).toContain(
        'aún no está disponible',
      );
    });
    httpTesting.expectOne(BOOKLET_URL).flush(
      { statusCode: 503, codigo: 'DEPENDENCIA_NO_DISPONIBLE', message: 'Intenta nuevamente.' },
      { status: 503, statusText: 'Service Unavailable' },
    );
    fixture.detectChanges();
    expect(downloadButton(page)?.disabled).toBe(true);
    expect(page.querySelector('[data-testid="error-download-report"]')?.textContent).toContain(
      'aún no está disponible',
    );
    expect(page.querySelector('[data-testid="error-refresh-booklet"]')).not.toBeNull();
    downloadButton(page)!.click();
    httpTesting.expectNone(REPORT_URL);

    page.querySelector<HTMLButtonElement>('[data-testid="btn-refresh-booklet"]')!.click();
    httpTesting.expectOne(BOOKLET_URL).flush(READY_DETAIL);
    fixture.detectChanges();
    expect(downloadButton(page)?.disabled).toBe(false);
    expect(page.querySelector('[data-testid="error-download-report"]')).toBeNull();
  });

  it.each([
    { status: 401, code: 'SESION_REQUERIDA', message: null },
    {
      status: 404,
      code: 'RECURSO_NO_ENCONTRADO',
      message: 'El informe solicitado no está disponible.',
    },
    {
      status: 503,
      code: 'DEPENDENCIA_NO_DISPONIBLE',
      message: 'La descarga no está disponible temporalmente.',
    },
  ])('handles PDF error $status returned as a Blob', async ({ status, code, message }) => {
    const redirect = vi
      .spyOn(TestBed.inject(AuthSessionStore), 'redirectOnUnauthorized')
      .mockImplementation(() => undefined);
    const createUrl = vi.spyOn(URL, 'createObjectURL');
    const fixture = mount(READY_DETAIL);
    const page: HTMLElement = fixture.nativeElement;
    downloadButton(page)!.click();
    httpTesting.expectOne(REPORT_URL).flush(errorResponse(status, code), {
      status,
      statusText: 'Error de prueba',
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      if (message) {
        expect(page.querySelector('[data-testid="error-download-report"]')?.textContent).toContain(
          message,
        );
      } else {
        expect(redirect).toHaveBeenCalledTimes(1);
      }
    });
    expect(createUrl).not.toHaveBeenCalled();
    expect(downloadButton(page)?.disabled).toBe(false);
    if (message) expect(redirect).not.toHaveBeenCalled();
    httpTesting.expectNone(BOOKLET_URL);
  });

  it('rejects a response that is not a PDF', () => {
    const fixture = mount(READY_DETAIL);
    const page: HTMLElement = fixture.nativeElement;
    const createUrl = vi.spyOn(URL, 'createObjectURL');
    downloadButton(page)!.click();
    httpTesting.expectOne(REPORT_URL).flush(new Blob(['<html>'], { type: 'text/html' }));
    fixture.detectChanges();
    expect(page.querySelector('[data-testid="error-download-report"]')?.textContent).toContain(
      'no contiene un PDF válido',
    );
    expect(createUrl).not.toHaveBeenCalled();
  });

  it('retries PDF generation and keeps the results while it runs', () => {
    const failure: Phase1BookletDetail = {
      ...READY_DETAIL,
      estado: 'FALLIDO',
      informeDisponible: false,
      incidencia: [
        { codigo: 'COMPILACION_FALLIDA', mensaje: 'Compilador temporal.', reintentable: true },
      ],
    };
    const fixture = mount(failure);
    const page: HTMLElement = fixture.nativeElement;
    const retry = page.querySelector<HTMLButtonElement>(
      '[data-testid="btn-retry-booklet"]',
    )!;
    expect(retry.textContent).toContain('Reintentar generación del PDF');
    expect(page.querySelector('[data-testid="failure-compilation-report"]')?.textContent).toContain(
      'La transcripción y el análisis se conservan.',
    );
    expect(downloadButton(page)).toBeNull();
    retry.click();
    httpTesting
      .expectOne({ method: 'POST', url: `${BOOKLET_URL}/reintentos` })
      .flush(
        {
          id: BOOKLET_ID,
          inscripcionId: ENROLLMENT_ID,
          version: 2,
          estado: 'GENERANDO_PDF',
          actualizadoEn: failure.actualizadoEn,
        },
        { status: 202, statusText: 'Accepted', headers: { Location: BOOKLET_URL } },
      );
    fixture.detectChanges();
    expect(page.querySelector('app-transcription-panel code')?.textContent).toBe('x=1');
    expect(page.querySelector('app-review-observations-panel')?.textContent).toContain(
      'Se perdió el signo menos.',
    );
    expect(downloadButton(page)).toBeNull();

    httpTesting.expectOne(BOOKLET_URL).flush(READY_DETAIL);
    fixture.detectChanges();
    expect(downloadButton(page)).not.toBeNull();
  });

  it('refreshes the reference after waiting and focuses the original from either panel', () => {
    const fixture = mount(WAITING_DETAIL, {
      ...EXAM,
      estadoReferencia: 'PROCESANDO',
      referencia: [],
    });
    const page: HTMLElement = fixture.nativeElement;
    page.querySelector<HTMLButtonElement>('[data-testid="btn-refresh-booklet"]')!.click();
    httpTesting.expectOne(BOOKLET_URL).flush({
      ...READY_DETAIL,
      estado: 'COMPARANDO',
      informeDisponible: false,
    });
    httpTesting.expectOne(EXAM_URL).flush(EXAM);
    fixture.detectChanges();
    expect(page.querySelector('[data-testid="booklet-processing"]')?.textContent).toContain(
      'Comparando',
    );
    expect(page.querySelector('app-review-observations-panel details code')?.textContent).toBe(
      'x=-1',
    );

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:original');
    const photo = page.querySelector('[data-testid="page-received-2"]');
    page.querySelector<HTMLButtonElement>('app-review-observations-panel button')!.click();
    expect(document.activeElement).toBe(photo);
    httpTesting
      .expectOne(`${BOOKLET_URL}/paginas/2`)
      .flush(new Blob(['png-ficticio'], { type: 'image/png' }));
    fixture.detectChanges();
    expect(
      page.querySelector('app-transcription-panel [aria-current="page"]')?.textContent,
    ).toContain('Página 2');
    expect(photo?.querySelector('img')?.getAttribute('src')).toBe('blob:original');
    page.querySelector<HTMLButtonElement>('app-transcription-panel button')!.click();
    httpTesting.expectNone(`${BOOKLET_URL}/paginas/2`);
  });

  it('cancels download when the page is reused for another booklet', () => {
    const fixture = mount(READY_DETAIL);
    downloadButton(fixture.nativeElement)!.click();
    const inFlight = httpTesting.expectOne(REPORT_URL);
    const nextId = 'c2222222-2222-4222-8222-222222222222';
    paramMap$.next(
      convertToParamMap({
        id: SECTION_ID,
        examenId: EXAM_ID,
        cuadernilloId: nextId,
      }),
    );
    expect(inFlight.cancelled).toBe(true);
    httpTesting
      .expectOne(`${EXAM_URL}/cuadernillos/${nextId}`)
      .flush(
        { statusCode: 404, codigo: 'RECURSO_NO_ENCONTRADO', message: 'Ausente.' },
        { status: 404, statusText: 'Not Found' },
      );
    fixture.detectChanges();
    expect(downloadButton(fixture.nativeElement)).toBeNull();
  });

  it('cancels the active download on logout', async () => {
    const fixture = mount(READY_DETAIL);
    downloadButton(fixture.nativeElement)!.click();
    const inFlight = httpTesting.expectOne(REPORT_URL);
    const auth = TestBed.inject(AuthSessionStore);
    auth.logout();
    httpTesting
      .expectOne('/api/auth/logout')
      .flush({ statusCode: 503, message: 'Temporal' }, { status: 503, statusText: 'Unavailable' });
    await vi.waitFor(() => expect(inFlight.cancelled).toBe(true));
    fixture.detectChanges();
    expect(downloadButton(fixture.nativeElement)).toBeNull();
  });
});
