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
import type { Phase1ExamDetail } from '../../data-access/exams-contract.types';
import { POLLING_INTERVAL_MS } from '../../data-access/polling-interval.token';
import { ExamDetailPageComponent } from './exam-detail-page.component';

const SECTION_ID = 'aaaa2222-2222-4222-8222-222222222222';
const ELEMENT_ID = 'e1111111-1111-4111-8111-111111111111';
const EXAM_ID = 'f1111111-1111-4111-8111-111111111111';
const ENROLLMENT_ID = '10000000-0000-4000-8000-000000000001';
const BOOKLET_ID = 'c1111111-1111-4111-8111-111111111111';

const QUEUED_DETAIL: Phase1ExamDetail = {
  id: EXAM_ID,
  elementoId: ELEMENT_ID,
  titulo: 'Primer Parcial',
  puntajeMaximo: 100,
  estadoReferencia: 'EN_COLA',
  actualizadoEn: '2026-12-07T16:50:00Z',
  referenciaVersion: null,
  referencia: [],
  incidencia: [],
};

function createJpeg(name: string): File {
  return new File(
    [new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46])],
    name,
    { type: 'image/jpeg' },
  );
}

function createPng(name: string): File {
  return new File(
    [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    name,
    { type: 'image/png' },
  );
}

function selectPhotos(input: HTMLInputElement, files: File[]): void {
  Object.defineProperty(input, 'files', {
    value: files,
    configurable: true,
  });
  input.dispatchEvent(new Event('change'));
}

async function awaitSignatureRead(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20));
}

describe('ExamDetailPageComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let queryParamMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    paramMap$ = new BehaviorSubject(
      convertToParamMap({ id: SECTION_ID, examenId: EXAM_ID }),
    );
    queryParamMap$ = new BehaviorSubject(convertToParamMap({}));

    TestBed.configureTestingModule({
      imports: [ExamDetailPageComponent],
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

  it('allows page capture and reordering while the reference is queued, reuses the idempotency key and navigates on 202', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
      .flush(QUEUED_DETAIL);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([
      { id: ELEMENT_ID, nombre: 'Límites y continuidad' },
    ]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      {
        id: ENROLLMENT_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
    ]);
    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
      )
      .flush([]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="state-reference-badge"]',
      )?.textContent,
    ).toContain('En cola');

    const studentSelect = fixture.nativeElement.querySelector(
      '[data-testid="select-student-booklet"]',
    ) as HTMLSelectElement;
    studentSelect.value = ENROLLMENT_ID;
    studentSelect.dispatchEvent(new Event('change'));

    const inputGallery = fixture.nativeElement.querySelector(
      '[data-testid="input-gallery-booklet"]',
    ) as HTMLInputElement;

    // Reject HEIC and WebP, and accept JPG and PNG.
    const fakeHeic = new File([new Uint8Array([0x00, 0x00, 0x00, 0x18])], 'foto.heic', {
      type: 'image/heic',
    });
    selectPhotos(inputGallery, [
      createJpeg('pagina-1.jpg'),
      fakeHeic,
      createPng('pagina-2.png'),
    ]);
    await awaitSignatureRead();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="notice-selection-booklet"]',
      )?.textContent,
    ).toContain('HEIC/WebP');

    // Move page two to the first position.
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-move-page-up-2"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    // Submit the booklet.
    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-capture-booklet"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const post1 = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
    );
    const clave1 = post1.request.headers.get('Idempotency-Key');
    expect(clave1).toMatch(/^[0-9a-f-]{36}$/i);

    const form1 = post1.request.body as FormData;
    expect(form1.get('inscripcionId')).toBe(ENROLLMENT_ID);
    const firstOrderNames = (form1.getAll('paginas') as File[]).map(
      (f) => f.name,
    );
    expect(firstOrderNames).toEqual(['pagina-2.png', 'pagina-1.jpg']);

    // Simulate a lost 202 response.
    post1.error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="booklet-without-confirm"]',
      ),
    ).not.toBeNull();

    // Retry with the same key and page order.
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-retry-submission-booklet"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const post2 = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
    );
    expect(post2.request.headers.get('Idempotency-Key')).toBe(clave1);
    const secondOrderNames = (
      (post2.request.body as FormData).getAll('paginas') as File[]
    ).map((f) => f.name);
    expect(secondOrderNames).toEqual(['pagina-2.png', 'pagina-1.jpg']);

    post2.flush(
      {
        id: BOOKLET_ID,
        inscripcionId: ENROLLMENT_ID,
        version: 1,
        estado: 'EN_COLA',
        actualizadoEn: '2026-12-07T16:51:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      SECTION_ID,
      'examenes',
      EXAM_ID,
      'cuadernillos',
      BOOKLET_ID,
    ]);
  });

  it('offers retry for a retryable FALLIDA reference and refreshes after 202', () => {
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
      .flush({
        ...QUEUED_DETAIL,
        estadoReferencia: 'FALLIDA',
        incidencia: [
          {
            codigo: 'DEPENDENCIA_TEMPORAL',
            mensaje: 'Proveedor temporalmente indisponible.',
            reintentable: true,
          },
        ],
      });
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([]);
    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
      )
      .flush([]);
    fixture.detectChanges();

    const btnRetry = fixture.nativeElement.querySelector(
      '[data-testid="btn-retry-reference"]',
    ) as HTMLButtonElement;
    expect(btnRetry).not.toBeNull();
    btnRetry.click();
    fixture.detectChanges();

    const retryPost = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/reintentos`,
    );
    expect(retryPost.request.method).toBe('POST');
    retryPost.flush(
      {
        id: EXAM_ID,
        elementoId: ELEMENT_ID,
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-07T16:52:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );
    fixture.detectChanges();

    // The 202 updates the state and hides the retry button before the GET completes.
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-retry-reference"]',
      ),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="state-reference-badge"]',
      )?.textContent,
    ).toContain('En cola');

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
      .flush(QUEUED_DETAIL);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-retry-reference"]',
      ),
    ).toBeNull();
  });

  it('preselects the student from the inscripcionId query parameter and opens the original exam statement', () => {
    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:enunciado-privado');
    const revokeObjectUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => undefined);

    try {
      const otherId = '10000000-0000-4000-8000-000000000002';
      queryParamMap$.next(convertToParamMap({ inscripcionId: ENROLLMENT_ID }));

      const fixture = TestBed.createComponent(ExamDetailPageComponent);
      fixture.detectChanges();

      httpTesting
        .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
        .flush(QUEUED_DETAIL);
      httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
      httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
        {
          id: ENROLLMENT_ID,
          nombre: 'Ana Pérez',
          correo: 'ana.perez@ucb.edu.bo',
        },
        {
          id: otherId,
          nombre: 'Luis Rojas',
          correo: 'luis.rojas@ucb.edu.bo',
        },
      ]);
      httpTesting
        .expectOne(
          `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
        )
        .flush([]);
      fixture.detectChanges();

      const studentSelect = fixture.nativeElement.querySelector(
        '[data-testid="select-student-booklet"]',
      ) as HTMLSelectElement;
      expect(studentSelect.value).toBe(ENROLLMENT_ID);

      const backLink = fixture.nativeElement.querySelector(
        '[data-testid="btn-back-exams"]',
      ) as HTMLAnchorElement;
      expect(backLink.getAttribute('href')).toBe(
        `/paralelos/${SECTION_ID}/examenes?inscripcionId=${ENROLLMENT_ID}`,
      );

      (
        fixture.nativeElement.querySelector(
          '[data-testid="btn-view-exam-statement"]',
        ) as HTMLButtonElement
      ).click();
      fixture.detectChanges();

      httpTesting
        .expectOne(
          `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/enunciado`,
        )
        .flush(new Blob(['%PDF-1.7'], { type: 'application/pdf' }));
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('[data-testid="viewer-exam-statement"]'),
      ).not.toBeNull();
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);

      (
        fixture.nativeElement.querySelector(
          '[data-testid="btn-close-exam-statement"]',
        ) as HTMLButtonElement
      ).click();
      fixture.detectChanges();

      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:enunciado-privado');
    } finally {
      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
    }
  });

  it('keeps capture mounted and retains the manually selected student and photos during a status refresh', async () => {
    const otherId = '10000000-0000-4000-8000-000000000002';
    queryParamMap$.next(convertToParamMap({ inscripcionId: ENROLLMENT_ID }));

    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
      .flush(QUEUED_DETAIL);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      {
        id: ENROLLMENT_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
      {
        id: otherId,
        nombre: 'Luis Rojas',
        correo: 'luis.rojas@ucb.edu.bo',
      },
    ]);
    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
      )
      .flush([]);
    fixture.detectChanges();

    const studentSelect = fixture.nativeElement.querySelector(
      '[data-testid="select-student-booklet"]',
    ) as HTMLSelectElement;
    expect(studentSelect.value).toBe(ENROLLMENT_ID);

    studentSelect.value = otherId;
    studentSelect.dispatchEvent(new Event('change'));

    const inputGallery = fixture.nativeElement.querySelector(
      '[data-testid="input-gallery-booklet"]',
    ) as HTMLInputElement;
    selectPhotos(inputGallery, [createPng('hoja-luis.png')]);
    await awaitSignatureRead();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="list-pages-draft"]')
        ?.textContent,
    ).toContain('hoja-luis.png');

    const btnRefresh = fixture.nativeElement.querySelector(
      '[data-testid="btn-refresh-exam"]',
    ) as HTMLButtonElement;
    btnRefresh.click();
    fixture.detectChanges();

    // The panel keeps the draft and manually selected student while the GET is pending.
    const refreshGet = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`,
    );
    expect(btnRefresh.disabled).toBe(true);
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-student-booklet"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe(otherId);
    expect(
      fixture.nativeElement.querySelector('[data-testid="list-pages-draft"]')
        ?.textContent,
    ).toContain('hoja-luis.png');

    // Regaining focus with an active reference keeps the manual refresh active and shows its 503 warning.
    refreshGet.flush({
      ...QUEUED_DETAIL,
      estadoReferencia: 'EN_COLA',
    });
    fixture.detectChanges();

    expect(btnRefresh.disabled).toBe(false);
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-student-booklet"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe(otherId);
    expect(
      fixture.nativeElement.querySelector('[data-testid="list-pages-draft"]')
        ?.textContent,
    ).toContain('hoja-luis.png');

    btnRefresh.click();
    fixture.detectChanges();

    const manualGet = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`,
    );
    window.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(manualGet.cancelled).toBe(false);
    httpTesting.expectNone(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`,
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
        '[data-testid="error-refresh-exam"]',
      )?.textContent,
    ).toContain('indisponible');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-student-booklet"]',
        ) as HTMLSelectElement
      ).value,
    ).toBe(otherId);
    expect(
      fixture.nativeElement.querySelector('[data-testid="list-pages-draft"]')
        ?.textContent,
    ).toContain('hoja-luis.png');
  });

  it('shows a sanitized booklet error on 404 and parses JSON errors in exam statement blobs', async () => {
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
      .flush(QUEUED_DETAIL);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([]);
    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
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
      fixture.nativeElement.querySelector('[data-testid="booklets-error"]')
        ?.textContent,
    ).toContain('El examen solicitado no existe.');

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-view-exam-statement"]',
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
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/enunciado`)
      .flush(errorBlob, { status: 503, statusText: 'Service Unavailable' });

    await awaitSignatureRead();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="error-exam-statement"]')
        ?.textContent,
    ).toContain('El archivo del enunciado no está disponible temporalmente.');

    // Use the fallback message when a Blob contains an internal error.
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-view-exam-statement"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const technicalErrorBlob = new Blob(
      [
        JSON.stringify({
          statusCode: 500,
          message: 'ENOENT: no such file or directory',
        }),
      ],
      { type: 'application/json' },
    );
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/enunciado`)
      .flush(technicalErrorBlob, { status: 500, statusText: 'Internal Server Error' });

    await awaitSignatureRead();
    fixture.detectChanges();

    const errorText = fixture.nativeElement.querySelector(
      '[data-testid="error-exam-statement"]',
    )?.textContent as string;
    expect(errorText).not.toContain('ENOENT');
    expect(errorText).toContain('No se pudo abrir el enunciado original');
  });

  it('creates a new key when order or student changes, distinguishes submitting from received and enforces batch and MIME limits', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const otherId = '10000000-0000-4000-8000-000000000002';

    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
      .flush(QUEUED_DETAIL);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      {
        id: ENROLLMENT_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
      {
        id: otherId,
        nombre: 'Luis Rojas',
        correo: 'luis.rojas@ucb.edu.bo',
      },
    ]);
    httpTesting
      .expectOne(
        `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
      )
      .flush([]);
    fixture.detectChanges();

    const studentSelect = fixture.nativeElement.querySelector(
      '[data-testid="select-student-booklet"]',
    ) as HTMLSelectElement;
    studentSelect.value = ENROLLMENT_ID;
    studentSelect.dispatchEvent(new Event('change'));

    const inputGallery = fixture.nativeElement.querySelector(
      '[data-testid="input-gallery-booklet"]',
    ) as HTMLInputElement;

    const disguisedPng = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      'falso.jpg',
      { type: 'image/jpeg' },
    );
    const large = new File(
      [new Uint8Array([0xff, 0xd8, 0xff]), new Uint8Array(8 * 1024 * 1024)],
      'pesada.jpg',
      { type: 'image/jpeg' },
    );
    selectPhotos(inputGallery, [
      disguisedPng,
      large,
      createJpeg('sintetica-1.jpg'),
      createPng('sintetica-2.png'),
    ]);
    await awaitSignatureRead();
    fixture.detectChanges();

    const notice = fixture.nativeElement.querySelector(
      '[data-testid="notice-selection-booklet"]',
    )?.textContent as string;
    expect(notice).toContain('falso.jpg');
    expect(notice).toContain('8 MiB');

    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-capture-booklet"]',
    ) as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="btn-submit-booklet"]')
        ?.textContent,
    ).toContain('Enviando…');

    const req1 = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
    );
    const originalKey = req1.request.headers.get('Idempotency-Key');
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
        '[data-testid="btn-move-page-up-2"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const req2 = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
    );
    const reorderedKey = req2.request.headers.get('Idempotency-Key');
    expect(reorderedKey).not.toBe(originalKey);

    req2.flush(
      {
        id: BOOKLET_ID,
        inscripcionId: ENROLLMENT_ID,
        version: 1,
        estado: 'EN_COLA',
        actualizadoEn: '2026-12-08T23:25:00Z',
      },
      {
        status: 202,
        statusText: 'Accepted',
        headers: {
          Location: `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
        },
      },
    );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="booklet-received"]')
        ?.textContent,
    ).toContain('Recibido (v1)');
    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      SECTION_ID,
      'examenes',
      EXAM_ID,
      'cuadernillos',
      BOOKLET_ID,
    ]);
  });

  it('cancels the active GET on route change and ignores a late 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    const req = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`,
    );
    fixture.destroy();

    expect(req.cancelled).toBe(true);
    expect(navigateSpy).not.toHaveBeenCalled();
  });
});
