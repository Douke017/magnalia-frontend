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
import { EXAM_LIMITS } from '../../data-access/exams-contract.types';
import { SectionExamsPageComponent } from './section-exams-page.component';

const SECTION_ID = 'aaaa2222-2222-4222-8222-222222222222';
const ELEMENT_ID = 'e1111111-1111-4111-8111-111111111111';
const EXAM_ID = 'f1111111-1111-4111-8111-111111111111';
const ENROLLMENT_ID = '10000000-0000-4000-8000-000000000001';

function selectFile(input: HTMLInputElement, file: File): void {
  Object.defineProperty(input, 'files', {
    value: [file],
    configurable: true,
  });
  input.dispatchEvent(new Event('change'));
}

describe('SectionExamsPageComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let queryParamMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    paramMap$ = new BehaviorSubject(convertToParamMap({ id: SECTION_ID }));
    queryParamMap$ = new BehaviorSubject(convertToParamMap({}));

    TestBed.configureTestingModule({
      imports: [SectionExamsPageComponent],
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

  it('links to /paralelos/:id to manage elements when the section has none', () => {
    const fixture = TestBed.createComponent(SectionExamsPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`).flush([]);
    fixture.detectChanges();

    const linkElements = fixture.nativeElement.querySelector(
      '[data-testid="btn-go-elements-section"]',
    ) as HTMLAnchorElement;
    expect(linkElements.getAttribute('href')).toBe(
      `/paralelos/${SECTION_ID}`,
    );
  });

  it('posts a multipart exam statement, reuses its idempotency key after a lost response and opens the detail on 202', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SectionExamsPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([
      { id: ELEMENT_ID, nombre: 'Derivadas parciales' },
    ]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`).flush([]);
    fixture.detectChanges();

    const selectEl = fixture.nativeElement.querySelector(
      '[data-testid="select-element-exam"]',
    ) as HTMLSelectElement;
    const inputTitle = fixture.nativeElement.querySelector(
      '[data-testid="input-title-exam"]',
    ) as HTMLInputElement;
    const inputFile = fixture.nativeElement.querySelector(
      '[data-testid="input-file-exam-statement"]',
    ) as HTMLInputElement;
    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-register-exam"]',
    ) as HTMLFormElement;

    selectEl.value = ELEMENT_ID;
    selectEl.dispatchEvent(new Event('change'));
    inputTitle.value = 'Primer Parcial';
    inputTitle.dispatchEvent(new Event('input'));
    selectFile(
      inputFile,
      new File(['%PDF-1.7 enunciado'], 'parcial-1.pdf', {
        type: 'application/pdf',
      }),
    );
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const post1 = httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`);
    expect(post1.request.method).toBe('POST');
    expect(post1.request.withCredentials).toBe(true);
    const clave1 = post1.request.headers.get('Idempotency-Key');
    expect(clave1).toMatch(/^[0-9a-f-]{36}$/i);

    const body1 = post1.request.body as FormData;
    expect(body1.get('elementoId')).toBe(ELEMENT_ID);
    expect(body1.get('titulo')).toBe('Primer Parcial');
    expect(body1.get('puntajeMaximo')).toBeNull();
    expect(body1.get('archivo')).toBeInstanceOf(File);

    post1.error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="exam-without-confirm"]'),
    ).not.toBeNull();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-retry-submission-exam"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const post2 = httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`);
    expect(post2.request.headers.get('Idempotency-Key')).toBe(clave1);

    post2.flush(
      {
        id: EXAM_ID,
        elementoId: ELEMENT_ID,
        titulo: 'Primer Parcial',
        puntajeMaximo: null,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-07T16:50:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      SECTION_ID,
      'examenes',
      EXAM_ID,
    ]);
  });

  it('rejects exam statements larger than 16 MiB before sending HTTP', () => {
    const fixture = TestBed.createComponent(SectionExamsPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([
      { id: ELEMENT_ID, nombre: 'Derivadas parciales' },
    ]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`).flush([]);
    fixture.detectChanges();

    const selectEl = fixture.nativeElement.querySelector(
      '[data-testid="select-element-exam"]',
    ) as HTMLSelectElement;
    const inputTitle = fixture.nativeElement.querySelector(
      '[data-testid="input-title-exam"]',
    ) as HTMLInputElement;
    const inputFile = fixture.nativeElement.querySelector(
      '[data-testid="input-file-exam-statement"]',
    ) as HTMLInputElement;

    selectEl.value = ELEMENT_ID;
    selectEl.dispatchEvent(new Event('change'));
    inputTitle.value = 'Examen pesado';
    inputTitle.dispatchEvent(new Event('input'));
    selectFile(
      inputFile,
      new File(
        [new Uint8Array(EXAM_LIMITS.MAX_EXAM_STATEMENT_BYTES + 1)],
        'enunciado-grande.pdf',
        { type: 'application/pdf' },
      ),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-register-exam"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting.expectNone(
      (req) =>
        req.method === 'POST' &&
        req.url === `/api/paralelos/${SECTION_ID}/examenes`,
    );
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-registration-exam"]')
        ?.textContent,
    ).toContain('16 MiB');
  });

  it('preserves inscripcionId from the roster in exam links and on registration', () => {
    queryParamMap$.next(convertToParamMap({ inscripcionId: ENROLLMENT_ID }));
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SectionExamsPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([
      { id: ELEMENT_ID, nombre: 'Derivadas parciales' },
    ]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`).flush([
      {
        id: EXAM_ID,
        elementoId: ELEMENT_ID,
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'LISTA',
        actualizadoEn: '2026-12-07T16:50:00Z',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="notice-student-preselected"]',
      ),
    ).not.toBeNull();

    const linkExam = fixture.nativeElement.querySelector(
      `[data-testid="exam-${EXAM_ID}"]`,
    ) as HTMLAnchorElement;
    expect(linkExam.getAttribute('href')).toBe(
      `/paralelos/${SECTION_ID}/examenes/${EXAM_ID}?inscripcionId=${ENROLLMENT_ID}`,
    );

    const selectEl = fixture.nativeElement.querySelector(
      '[data-testid="select-element-exam"]',
    ) as HTMLSelectElement;
    const inputTitle = fixture.nativeElement.querySelector(
      '[data-testid="input-title-exam"]',
    ) as HTMLInputElement;
    const inputFile = fixture.nativeElement.querySelector(
      '[data-testid="input-file-exam-statement"]',
    ) as HTMLInputElement;

    selectEl.value = ELEMENT_ID;
    selectEl.dispatchEvent(new Event('change'));
    inputTitle.value = 'Segundo Parcial';
    inputTitle.dispatchEvent(new Event('input'));
    selectFile(
      inputFile,
      new File(['%PDF-1.7'], 'parcial-2.pdf', { type: 'application/pdf' }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="form-register-exam"]',
      ) as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const newId = 'f2222222-2222-4222-8222-222222222222';
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`).flush(
      {
        id: newId,
        elementoId: ELEMENT_ID,
        titulo: 'Segundo Parcial',
        puntajeMaximo: null,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-07T16:55:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(navigateSpy).toHaveBeenCalledWith(
      ['/paralelos', SECTION_ID, 'examenes', newId],
      { queryParams: { inscripcionId: ENROLLMENT_ID } },
    );
  });

  it('validates maximum score through input events for blank, zero, limit and positive decimal values', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SectionExamsPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([
      { id: ELEMENT_ID, nombre: 'Derivadas parciales' },
    ]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`).flush([]);
    fixture.detectChanges();

    const selectEl = fixture.nativeElement.querySelector(
      '[data-testid="select-element-exam"]',
    ) as HTMLSelectElement;
    const inputTitle = fixture.nativeElement.querySelector(
      '[data-testid="input-title-exam"]',
    ) as HTMLInputElement;
    const inputScore = fixture.nativeElement.querySelector(
      '[data-testid="input-score-exam"]',
    ) as HTMLInputElement;
    const inputFile = fixture.nativeElement.querySelector(
      '[data-testid="input-file-exam-statement"]',
    ) as HTMLInputElement;
    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-register-exam"]',
    ) as HTMLFormElement;

    selectEl.value = ELEMENT_ID;
    selectEl.dispatchEvent(new Event('change'));
    inputTitle.value = 'Parcial decimal';
    inputTitle.dispatchEvent(new Event('input'));
    selectFile(
      inputFile,
      new File(['%PDF-1.7'], 'parcial-dec.pdf', { type: 'application/pdf' }),
    );

    // Reject negatives, 100.01 and values with more than two decimals on the client before sending a POST.
    inputScore.value = '-0.01';
    inputScore.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    httpTesting.expectNone(`/api/paralelos/${SECTION_ID}/examenes`);
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-exam-score"]'),
    ).not.toBeNull();

    inputScore.value = '100.01';
    inputScore.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    httpTesting.expectNone(`/api/paralelos/${SECTION_ID}/examenes`);
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-exam-score"]'),
    ).not.toBeNull();

    inputScore.value = '0.005';
    inputScore.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    httpTesting.expectNone(`/api/paralelos/${SECTION_ID}/examenes`);
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-exam-score"]'),
    ).not.toBeNull();

    for (const bound of ['0', '100']) {
      inputScore.value = bound;
      inputScore.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[data-testid="error-exam-score"]')).toBeNull();
    }

    // An empty value is valid.
    inputScore.value = '';
    inputScore.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-exam-score"]'),
    ).toBeNull();

    // A positive decimal with up to two decimals sends a multipart POST and navigates on 202.
    inputScore.value = '0.05';
    inputScore.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-exam-score"]'),
    ).toBeNull();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes`,
    );
    expect((postReq.request.body as FormData).get('puntajeMaximo')).toBe(
      '0.05',
    );
    postReq.flush(
      {
        id: EXAM_ID,
        elementoId: ELEMENT_ID,
        titulo: 'Parcial decimal',
        puntajeMaximo: 0.05,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-08T02:45:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      SECTION_ID,
      'examenes',
      EXAM_ID,
    ]);
  });

  it('submits an exam in section B even while a previous upload in section A is still in flight', () => {
    const sectionB = 'bbbb3333-3333-4333-8333-333333333333';
    const elementB = 'e2222222-2222-4222-8222-222222222222';
    const examB = 'f3333333-3333-4333-8333-333333333333';
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SectionExamsPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush([{ id: ELEMENT_ID, nombre: 'Límites' }]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`).flush([]);
    fixture.detectChanges();

    const fillAndSubmit = (elementId: string, title: string, filename: string) => {
      const selectEl = fixture.nativeElement.querySelector(
        '[data-testid="select-element-exam"]',
      ) as HTMLSelectElement;
      const inputTitle = fixture.nativeElement.querySelector(
        '[data-testid="input-title-exam"]',
      ) as HTMLInputElement;
      const inputFile = fixture.nativeElement.querySelector(
        '[data-testid="input-file-exam-statement"]',
      ) as HTMLInputElement;
      const form = fixture.nativeElement.querySelector(
        '[data-testid="form-register-exam"]',
      ) as HTMLFormElement;

      selectEl.value = elementId;
      selectEl.dispatchEvent(new Event('change'));
      inputTitle.value = title;
      inputTitle.dispatchEvent(new Event('input'));
      selectFile(inputFile, new File(['%PDF-1.7 ' + title], filename, { type: 'application/pdf' }));
      fixture.detectChanges();
      form.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
    };

    fillAndSubmit(ELEMENT_ID, 'Parcial A', 'parcial-a.pdf');
    const postA = httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`);
    const keyA = postA.request.headers.get('Idempotency-Key');

    paramMap$.next(convertToParamMap({ id: sectionB }));
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${sectionB}/elementos`)
      .flush([{ id: elementB, nombre: 'Integrales' }]);
    httpTesting.expectOne(`/api/paralelos/${sectionB}/examenes`).flush([]);
    fixture.detectChanges();

    fillAndSubmit(elementB, 'Parcial B', 'parcial-b.pdf');
    const postB = httpTesting.expectOne(`/api/paralelos/${sectionB}/examenes`);
    expect(postB.request.method).toBe('POST');
    expect(postB.request.headers.get('Idempotency-Key')).not.toBe(keyA);

    postA.flush(
      {
        id: EXAM_ID,
        elementoId: ELEMENT_ID,
        titulo: 'Parcial A',
        puntajeMaximo: null,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-10T10:00:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );
    expect(navigateSpy).not.toHaveBeenCalled();

    postB.flush(
      {
        id: examB,
        elementoId: elementB,
        titulo: 'Parcial B',
        puntajeMaximo: null,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-10T10:01:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );
    expect(navigateSpy).toHaveBeenCalledWith(['/paralelos', sectionB, 'examenes', examB]);
  });

  it('reuses the same Idempotency-Key when returning A -> B -> A after a lost response and reselecting the same PDF', () => {
    const sectionB = 'bbbb4444-4444-4444-8444-444444444444';
    const elementB = 'e3333333-3333-4333-8333-333333333333';
    const examB = 'f4444444-4444-4444-8444-444444444444';
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SectionExamsPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush([{ id: ELEMENT_ID, nombre: 'Límites' }]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`).flush([]);
    fixture.detectChanges();

    const fillAndSubmit = (elementId: string, title: string, file: File) => {
      const selectEl = fixture.nativeElement.querySelector(
        '[data-testid="select-element-exam"]',
      ) as HTMLSelectElement;
      const inputTitle = fixture.nativeElement.querySelector(
        '[data-testid="input-title-exam"]',
      ) as HTMLInputElement;
      const inputFile = fixture.nativeElement.querySelector(
        '[data-testid="input-file-exam-statement"]',
      ) as HTMLInputElement;
      const form = fixture.nativeElement.querySelector(
        '[data-testid="form-register-exam"]',
      ) as HTMLFormElement;

      selectEl.value = elementId;
      selectEl.dispatchEvent(new Event('change'));
      inputTitle.value = title;
      inputTitle.dispatchEvent(new Event('input'));
      selectFile(inputFile, file);
      fixture.detectChanges();
      form.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
    };

    const fileA = new File(['%PDF-1.7 parcial A'], 'parcial-a.pdf', {
      type: 'application/pdf',
      lastModified: 1700000000000,
    });
    const fileB = new File(['%PDF-1.7 parcial B'], 'parcial-b.pdf', {
      type: 'application/pdf',
      lastModified: 1700000001000,
    });

    fillAndSubmit(ELEMENT_ID, 'Parcial A', fileA);
    const postA1 = httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`);
    const keyA1 = postA1.request.headers.get('Idempotency-Key');

    paramMap$.next(convertToParamMap({ id: sectionB }));
    fixture.detectChanges();
    httpTesting
      .expectOne(`/api/paralelos/${sectionB}/elementos`)
      .flush([{ id: elementB, nombre: 'Integrales' }]);
    httpTesting.expectOne(`/api/paralelos/${sectionB}/examenes`).flush([]);
    fixture.detectChanges();

    postA1.error(new ProgressEvent('error'));
    fixture.detectChanges();

    fillAndSubmit(elementB, 'Parcial B', fileB);
    const postB = httpTesting.expectOne(`/api/paralelos/${sectionB}/examenes`);
    const keyB = postB.request.headers.get('Idempotency-Key');
    expect(keyB).not.toBe(keyA1);

    paramMap$.next(convertToParamMap({ id: SECTION_ID }));
    fixture.detectChanges();
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush([{ id: ELEMENT_ID, nombre: 'Límites' }]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`).flush([]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="exam-without-confirm"]'),
    ).not.toBeNull();

    fillAndSubmit(ELEMENT_ID, 'Parcial A', fileA);
    const postA2 = httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`);
    expect(postA2.request.headers.get('Idempotency-Key')).toBe(keyA1);

    postB.flush(
      {
        id: examB,
        elementoId: elementB,
        titulo: 'Parcial B',
        puntajeMaximo: null,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-10T10:01:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );
    expect(navigateSpy).not.toHaveBeenCalled();

    postA2.flush(
      {
        id: EXAM_ID,
        elementoId: ELEMENT_ID,
        titulo: 'Parcial A',
        puntajeMaximo: null,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-10T10:02:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );
    expect(navigateSpy).toHaveBeenCalledWith(['/paralelos', SECTION_ID, 'examenes', EXAM_ID]);
  });

  it('preserves the Idempotency-Key when checking exams returns empty after a lost response', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SectionExamsPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush([{ id: ELEMENT_ID, nombre: 'Derivadas parciales' }]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`).flush([]);
    fixture.detectChanges();

    const selectEl = fixture.nativeElement.querySelector(
      '[data-testid="select-element-exam"]',
    ) as HTMLSelectElement;
    const inputTitle = fixture.nativeElement.querySelector(
      '[data-testid="input-title-exam"]',
    ) as HTMLInputElement;
    const inputFile = fixture.nativeElement.querySelector(
      '[data-testid="input-file-exam-statement"]',
    ) as HTMLInputElement;
    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-register-exam"]',
    ) as HTMLFormElement;

    const file = new File(['%PDF-1.7 parcial'], 'parcial-1.pdf', {
      type: 'application/pdf',
      lastModified: 1700000002000,
    });

    selectEl.value = ELEMENT_ID;
    selectEl.dispatchEvent(new Event('change'));
    inputTitle.value = 'Primer Parcial';
    inputTitle.dispatchEvent(new Event('input'));
    selectFile(inputFile, file);
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const post1 = httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`);
    const key1 = post1.request.headers.get('Idempotency-Key');
    post1.error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="exam-without-confirm"]'),
    ).not.toBeNull();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-check-exams-without-confirm"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`).flush([]);
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const post2 = httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes`);
    expect(post2.request.headers.get('Idempotency-Key')).toBe(key1);
    post2.flush(
      {
        id: EXAM_ID,
        elementoId: ELEMENT_ID,
        titulo: 'Primer Parcial',
        puntajeMaximo: null,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-14T10:00:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(navigateSpy).toHaveBeenCalledWith(['/paralelos', SECTION_ID, 'examenes', EXAM_ID]);
  });
});
