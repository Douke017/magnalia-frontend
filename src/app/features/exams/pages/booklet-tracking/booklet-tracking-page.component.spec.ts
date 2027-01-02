import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import { vi } from 'vitest';
import { AuthSessionStore } from '../../../../core/auth/auth-session.store';
import { LOGOUT_PENDING_STORAGE_KEY } from '../../../../core/auth/logout-pending-storage.token';
import type { Phase1BookletDetail, Phase1ExamDetail } from '../../data-access/exams-contract.types';
import { EXAM_UPDATES, type ExamUpdate } from '../../data-access/reference-iteration.ports';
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
  referenciaComparada: null,
  hojasCompletas: false,
  valoracionPorResultado: null,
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
  referenciaVersion: '205acfdc-0cda-4eb1-855d-d1dfacf43af1',
  referencia: [
    {
      ejercicioId: 'exercise-a',
      claveEjercicio: 'a',
      clavePadre: null,
      ejercicio: 'Ejercicio A',
      criterioResultado: null,
      pasos: [{ numero: 1, latex: 'x=−1' }],
    },
  ],
  incidencia: [],
};

describe('BookletTrackingPageComponent', () => {
  let httpTesting: HttpTestingController;
  let updates$: Subject<ExamUpdate>;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    updates$ = new Subject();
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
        { provide: EXAM_UPDATES, useValue: { watch: () => updates$ } },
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
    flushAcademicContext();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([]);
    fixture.detectChanges();
    return fixture;
  }

  function flushAcademicContext(): void {
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}`).flush({
      id: SECTION_ID,
      designacion: 'Paralelo 1',
      materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
      semestre: { periodo: '2-2026' },
    });
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush([{ id: EXAM.elementoId, nombre: 'Límites y continuidad' }]);
  }

  function previewButton(page: HTMLElement): HTMLButtonElement | null {
    return page.querySelector('[data-testid="btn-preview-report"]');
  }

  function errorResponse(statusCode: number, code: string): Blob {
    return new Blob([JSON.stringify({ statusCode, codigo: code, message: 'Error ficticio.' })], {
      type: 'application/json',
    });
  }

  function editable(assigned = false, withSteps = true) {
    return mount({
      ...READY_DETAIL,
      puedeCorregir: true,
      hojasCompletas: true,
      puntajeEstimado: null,
      observaciones: [],
      transcripcion: (withSteps ? [1, 2] : []).map((paso) => ({
        pasoId: 'step-' + paso,
        ejercicio: assigned ? '3a' : 'b',
        ejercicioId: assigned ? 'item-3a' : null,
        pagina: 1,
        paso,
        latex: '\\frac{2}{2}',
        lectura: 'LEGIBLE',
      })),
      valoracionPorResultado: {
        referenciaVersion: EXAM.referenciaVersion!,
        cuadernilloVersion: 2,
        puntajeMaximo: 2.8,
        subtotal: { puntos: 0, puntajeMaximo: 0 },
        items: ['3a', '3b'].map((ejercicio) => ({
          ejercicio,
          ejercicioId: 'item-' + ejercicio,
          estado: 'PENDIENTE',
          motivo: 'En revisión',
          resultadoLeido: null,
          resultadoEsperado: null,
          puntajeMaximo: 1.4,
          puntos: null,
          evidencia: null,
        })),
      },
    });
  }

  it('edits a single unassigned expression without attaching it to an exercise and refreshes the PDF', async () => {
    const fixture = editable();
    const page: HTMLElement = fixture.nativeElement;
    page.querySelector<HTMLButtonElement>('#tab-booklet-transcripcion')!.click();
    fixture.detectChanges();
    page.querySelector<HTMLButtonElement>('.edit-step')!.click();
    fixture.detectChanges();
    httpTesting.expectNone(BOOKLET_URL + '/paginas/1');
    const editor = page.querySelector('app-reading-editor')!;
    editor.querySelector<HTMLButtonElement>('.sheet')!.click();
    httpTesting
      .expectOne(BOOKLET_URL + '/paginas/1')
      .flush(null, { status: 404, statusText: 'Not found' });
    await Promise.resolve();
    fixture.detectChanges();
    expect(editor.textContent).toContain('Reintentar la carga de la hoja');
    const glyph = editor.querySelectorAll('mn')[1];
    glyph.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(glyph.getAttribute('style')).toContain('outline');
    Array.from(editor.querySelectorAll<HTMLButtonElement>('.keys button'))
      .find((b) => b.textContent.trim() === '4')!
      .click();
    fixture.detectChanges();
    expect(editor.querySelector('textarea')!.value).toBe('\\frac{2}{4}');
    expect(editor.querySelector('.choices, input, .move-step')).toBeNull();
    const save = editor.querySelector<HTMLButtonElement>('.save')!;
    expect(save.disabled).toBe(false);
    save.click();
    save.click();
    const request = httpTesting.expectOne(BOOKLET_URL + '/correcciones');
    expect(request.request.method).toBe('POST');
    expect(request.request.withCredentials).toBe(true);
    expect(request.request.body).toEqual({
      actualizadoEnBase: READY_DETAIL.actualizadoEn,
      lectura: { pasoId: 'step-1', latex: '\\frac{2}{4}' },
    });
    request.flush(
      { id: BOOKLET_ID, estado: 'GENERANDO_PDF', actualizadoEn: '2026-12-09T11:00:00Z' },
      { status: 202, statusText: 'Accepted' },
    );
    fixture.detectChanges();
    expect(page.querySelector('app-reading-editor')).toBeNull();
    expect(previewButton(page)).toBeNull();
    httpTesting.expectOne(BOOKLET_URL).flush(READY_DETAIL);
    fixture.detectChanges();
    expect(previewButton(page)?.disabled).toBe(false);
  });

  it('returns from a pending reading to its original result without losing the action', () => {
    const fixture = editable();
    const page: HTMLElement = fixture.nativeElement;
    const trigger = page.querySelector<HTMLButtonElement>('.review-reading')!;
    trigger.focus();
    trigger.click();
    fixture.detectChanges();
    const back = page.querySelector<HTMLButtonElement>('.fragment-return')!;
    expect(document.activeElement).toBe(back);
    back.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger);
    expect(page.querySelector('#tab-booklet-estimacion')?.getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('bounds the score to the linked exercise and accepts an explicit zero without changing text', () => {
    const fixture = editable(true);
    const page: HTMLElement = fixture.nativeElement;
    page.querySelector<HTMLButtonElement>('#tab-booklet-transcripcion')!.click();
    fixture.detectChanges();
    page.querySelector<HTMLButtonElement>('.edit-step')!.click();
    fixture.detectChanges();
    const editor = page.querySelector('app-reading-editor')!;
    const save = editor.querySelector<HTMLButtonElement>('.save')!;
    const input = editor.querySelector<HTMLInputElement>('input[inputmode=decimal]')!;
    for (const invalid of ['-1', '1,401', '1.41', '5', 'abc', '']) {
      input.value = invalid;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(save.disabled).toBe(true);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      save.click();
      httpTesting.expectNone(BOOKLET_URL + '/correcciones');
    }
    expect(editor.querySelector('.choices, .move-step')).toBeNull();
    input.value = '0';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(save.disabled).toBe(false);
    save.click();
    const req = httpTesting.expectOne(BOOKLET_URL + '/correcciones');
    expect(req.request.body).toEqual({
      actualizadoEnBase: READY_DETAIL.actualizadoEn,
      puntaje: { ejercicioId: 'item-3a', puntos: 0 },
    });
    req.flush({}, { status: 400, statusText: 'Invalid' });
  });

  it('requires explicit points for a pending comment and retains both on conflict', () => {
    const fixture = editable(true);
    const page: HTMLElement = fixture.nativeElement;
    const first = page.querySelector('[data-testid="assessment-item"]')!;
    expect(first.querySelector('.btn-primary')?.textContent?.trim()).toBe('Ver los pasos');
    first.querySelector<HTMLButtonElement>('.grade-item')!.click();
    fixture.detectChanges();
    const editor = page.querySelector('app-reading-editor')!;
    const comment = editor.querySelector<HTMLTextAreaElement>('.feedback textarea')!;
    const score = editor.querySelector<HTMLInputElement>('input[inputmode=decimal]')!;
    const save = editor.querySelector<HTMLButtonElement>('.save')!;
    expect(save.textContent.trim()).toBe('Guardar');
    comment.value = '  Falta justificar el último paso.  ';
    comment.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(save.disabled).toBe(true);
    score.value = '1,1';
    score.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    save.click();
    const request = httpTesting.expectOne(BOOKLET_URL + '/correcciones');
    expect(request.request.body).toEqual({
      actualizadoEnBase: READY_DETAIL.actualizadoEn,
      puntaje: {
        ejercicioId: 'item-3a',
        puntos: 1.1,
        comentarioDocente: 'Falta justificar el último paso.',
      },
    });
    request.flush({}, { status: 409, statusText: 'Conflict' });
    httpTesting.expectOne(BOOKLET_URL).flush(READY_DETAIL);
    fixture.detectChanges();
    expect(editor.textContent).toContain('La resolución cambió');
    expect(comment.value.trim()).toBe('Falta justificar el último paso.');
    expect(score.value).toBe('1,1');
  });

  it('opens a small region enlarged and restores its framing after viewing the whole page', () => {
    const fixture = mount({
      ...READY_DETAIL,
      transcripcion: [{
        ...READY_DETAIL.transcripcion[0],
        region: { x: 620, y: 730, ancho: 240, alto: 90 },
      }],
    });
    const page: HTMLElement = fixture.nativeElement;
    page.querySelector<HTMLButtonElement>('#tab-booklet-transcripcion')!.click();
    fixture.detectChanges();
    page.querySelector<HTMLButtonElement>('.view-step-region')!.click();
    httpTesting.expectOne(BOOKLET_URL + '/paginas/2').flush(new Blob(['png'], { type: 'image/png' }));
    fixture.detectChanges();
    const toggle = page.querySelector<HTMLButtonElement>('[data-testid="btn-toggle-step-region"]')!;
    const stage = page.querySelector<HTMLElement>('.sheet-stage')!;
    expect(stage.style.width).toBe('200%');
    toggle.click();
    fixture.detectChanges();
    expect(stage.style.width).toBe('100%');
    expect(stage.querySelector('.sheet-region')).toBeNull();
    toggle.click();
    fixture.detectChanges();
    expect(stage.style.width).toBe('200%');
    expect(stage.querySelector<HTMLElement>('.sheet-region')?.style.left).toBe('62%');
  });

  it('grades an exercise without any transcription and keeps the draft on conflict', () => {
    const fixture = editable(false, false);
    const page: HTMLElement = fixture.nativeElement;
    page.querySelectorAll<HTMLButtonElement>('.grade-item')[1].click();
    fixture.detectChanges();
    httpTesting.expectNone(BOOKLET_URL + '/paginas/1');
    const editor = page.querySelector('app-reading-editor')!;
    expect(editor.querySelector('app-equation-editor')).toBeNull();
    const field = editor.querySelector<HTMLInputElement>('input[inputmode=decimal]')!;
    expect(field.value).toBe('0');
    const save = editor.querySelector<HTMLButtonElement>('.save')!;
    expect(save.disabled).toBe(false);
    field.value = '1,4';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    save.click();
    const request = httpTesting.expectOne(BOOKLET_URL + '/correcciones');
    expect(request.request.body).toEqual({
      actualizadoEnBase: READY_DETAIL.actualizadoEn,
      puntaje: { ejercicioId: 'item-3b', puntos: 1.4 },
    });
    request.flush({}, { status: 409, statusText: 'Conflict' });
    httpTesting.expectOne(BOOKLET_URL).flush(READY_DETAIL);
    fixture.detectChanges();
    expect(editor.textContent).toContain('La resolución cambió');
    expect(field.value).toBe('1,4');
  });

  it('points to the subject rubric and blocks grading while waiting', () => {
    const fixture = mount({
      ...READY_DETAIL,
      estado: 'ESPERA_RUBRICA',
      informeDisponible: false,
      puntajeEstimado: null,
    });
    const page: HTMLElement = fixture.nativeElement;
    const link = page.querySelector<HTMLAnchorElement>('[data-testid=notice-waiting-rubric] a');
    expect(link?.getAttribute('href')).toBe('/paralelos/' + SECTION_ID + '#seccion-rubrica');
    expect(page.querySelector('.grade-item, .edit-step')).toBeNull();
    expect(previewButton(page)).toBeNull();
  });

  it('shows persisted scores and versions and opens the exact fragment and its page', () => {
    const referenceVersion = 'ff777777-7777-4777-8777-777777777777';
    const fixture = mount({
      ...READY_DETAIL,
      hojasCompletas: true,
      puntajeEstimado: null,
      transcripcion: [
        { ejercicio: 'Ejercicio 3', pagina: 2, paso: 1, latex: 'x=9', lectura: 'LEGIBLE' },
        { ejercicio: 'Ejercicio 3a', pagina: 2, paso: 1, latex: 'x=1', lectura: 'LEGIBLE' },
      ],
      valoracionPorResultado: {
        referenciaVersion: referenceVersion,
        cuadernilloVersion: 2,
        puntajeMaximo: 5,
        subtotal: { puntos: 0, puntajeMaximo: 2 },
        items: [
          {
            ejercicioId: 'item-3a',
            ejercicio: '3a',
            estado: 'INCORRECTO',
            motivo: 'El resultado difiere.',
            resultadoEsperado: '2',
            resultadoLeido: 'x=1',
            puntos: 0,
            puntajeMaximo: 2,
            evidencia: { pagina: 2, paso: 1 },
          },
          {
            ejercicioId: 'item-5',
            ejercicio: '5',
            estado: 'PENDIENTE',
            motivo: 'La lectura es dudosa.',
            resultadoEsperado: null,
            resultadoLeido: null,
            puntos: null,
            puntajeMaximo: 3,
            evidencia: null,
          },
          {
            ejercicioId: 'item-6',
            ejercicio: '6',
            estado: 'CORRECTO',
            motivo: 'Valor equivalente.',
            resultadoEsperado: '3/4',
            resultadoLeido: '3/4',
            puntos: null,
            puntajeMaximo: null,
            evidencia: null,
          },
        ],
      },
    });
    const page: HTMLElement = fixture.nativeElement;
    const rows = [...page.querySelectorAll('[data-testid="assessment-item"]')];
    expect(rows[0].textContent).toContain('0 de 2 puntos');
    expect(rows[1].textContent).toContain('0/3 puntos');
    expect(rows[2].textContent).toContain('Sin puntaje asignado');
    expect(page.querySelector('[data-testid="assessment-subtotal"]')?.textContent.trim()).toBe(
      '0/5 puntos',
    );
    expect(page.querySelector('[data-testid="assessment-total"]')?.textContent.trim()).toBe(
      'Pendiente',
    );
    expect(page.textContent).not.toContain(referenceVersion);
    expect(previewButton(page)?.disabled).toBe(false);

    const fragment = rows[0].querySelector<HTMLButtonElement>('button[aria-label^="Ver los pasos"]')!;
    const original = page.querySelector<HTMLButtonElement>('[data-testid="btn-view-page-2"]')!;
    fragment.click();
    fixture.detectChanges();
    expect(document.activeElement?.id).toBe('cuadernillo-ejercicio-Ejercicio%203a-pagina-2-paso-1');
    original.focus();
    original.click();
    httpTesting
      .expectOne(`${BOOKLET_URL}/paginas/2`)
      .flush(new Blob(['original'], { type: 'image/png' }));
    fixture.detectChanges();
    expect(page.querySelector('[data-testid="img-page-2"]')).not.toBeNull();
    page.querySelector<HTMLButtonElement>('[data-testid="close-photo"]')!.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(original);
  });

  it.each([true, false])(
    'uses the explicit evidence label without falling back to the scored item (fragment present: %s)',
    (present) => {
      const fixture = mount({
        ...READY_DETAIL,
        puntajeEstimado: null,
        transcripcion: [
          { ejercicio: '3c', pagina: 1, paso: 1, latex: 'x=9', lectura: 'LEGIBLE' },
          { ejercicio: 'a', pagina: 1, paso: 1, latex: 'x=1', lectura: 'LEGIBLE' },
          ...(present
            ? [
                {
                  ejercicio: 'Sin identificar',
                  pagina: 1,
                  paso: 1,
                  latex: null,
                  lectura: 'DUDOSA' as const,
                },
              ]
            : []),
        ],
        valoracionPorResultado: {
          referenciaVersion: EXAM.referenciaVersion!,
          cuadernilloVersion: 2,
          puntajeMaximo: 2,
          subtotal: null,
          items: [
            {
              ejercicioId: 'item-3c',
              ejercicio: '3c',
              estado: 'PENDIENTE',
              motivo: 'La lectura es dudosa.',
              resultadoEsperado: '9',
              resultadoLeido: null,
              puntos: null,
              puntajeMaximo: 2,
              evidencia: { pagina: 1, paso: 1, ejercicio: 'Sin identificar' },
            },
          ],
        },
      });
      const page: HTMLElement = fixture.nativeElement;
      expect(page.querySelector('.assessment')?.textContent).not.toContain('Ver página original');
      const fragment = page.querySelector<HTMLButtonElement>('.assessment__evidence .btn-primary');
      if (present) {
        expect(fragment?.textContent.trim()).toBe('Ver los pasos');
        fragment!.click();
        fixture.detectChanges();
        expect(document.activeElement?.textContent).toContain('Fragmento ilegible');
        expect(document.activeElement?.id).toBe(
          'cuadernillo-ejercicio-Sin%20identificar-pagina-1-paso-1',
        );
      } else {
        expect(fragment).toBeNull();
      }
    },
  );

  it('displays a total of zero when the server emits it', () => {
    const fixture = mount({
      ...READY_DETAIL,
      puntajeEstimado: 0,
      valoracionPorResultado: {
        referenciaVersion: EXAM.referenciaVersion!,
        cuadernilloVersion: 2,
        puntajeMaximo: 3,
        subtotal: { puntos: 0, puntajeMaximo: 3 },
        items: [],
      },
    });
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('[data-testid="assessment-total"]')?.textContent.trim()).toBe(
      '0 de 3 puntos',
    );
  });

  it.each([
    {
      total: 15.7,
      subtotalMaximum: 21,
      score3b: 0,
      totalLabel: '15,7 de 21 puntos',
      subtotalLabel: undefined,
    },
    {
      total: null,
      subtotalMaximum: 19.1,
      score3b: null,
      totalLabel: 'Pendiente',
      subtotalLabel: '15,7/21 puntos',
    },
  ])(
    'renders the seven-item assessment with total $total and subtotal maximum $subtotalMaximum',
    ({ total, subtotalMaximum, score3b, totalLabel, subtotalLabel }) => {
      // The acceptance values are expectations for this HTTP fixture, not a persisted assessment.
      const acceptance = [
        { label: '1', score: 3.5, maximum: 3.5 },
        { label: '2', score: 0, maximum: 3.4 },
        { label: '3a', score: 1.9, maximum: 1.9 },
        { label: '3b', score: score3b, maximum: 1.9 },
        { label: '3c', score: 1.9, maximum: 1.9 },
        { label: '4', score: 4.2, maximum: 4.2 },
        { label: '5', score: 4.2, maximum: 4.2 },
      ];
      const referenceVersion = 'ffeeddcc-bbaa-4789-9876-0123456789ab';
      const expected = String.raw`e^{\frac{2}{3}}`;
      const read = String.raw`\boxed{e^{\frac{2}{3}}}`;
      const fixture = mount({
        ...READY_DETAIL,
        version: 3,
        puntajeEstimado: total,
        puntajeMaximo: 100,
        transcripcion: [
          { ejercicio: '3c', pagina: 2, paso: 7, latex: 'x=0', lectura: 'LEGIBLE' },
          { ejercicio: 'Sin identificar', pagina: 2, paso: 7, latex: read, lectura: 'LEGIBLE' },
        ],
        valoracionPorResultado: {
          referenciaVersion: referenceVersion,
          cuadernilloVersion: 3,
          puntajeMaximo: 21,
          subtotal: { puntos: 15.7, puntajeMaximo: subtotalMaximum },
          items: acceptance.map(({ label, score, maximum }) => ({
            ejercicioId: 'item-' + label,
            ejercicio: label,
            estado: score === null ? 'PENDIENTE' : score === 0 ? 'INCONCLUSO' : 'CORRECTO',
            motivo: 'Resultado de prueba.',
            resultadoEsperado: label === '3c' ? expected : null,
            resultadoLeido: label === '3c' ? read : null,
            puntos: score,
            puntajeMaximo: maximum,
            evidencia: label === '3c' ? { pagina: 2, paso: 7, ejercicio: 'Sin identificar' } : null,
          })),
        },
      });

      const page: HTMLElement = fixture.nativeElement;
      const rows = [...page.querySelectorAll('[data-testid="assessment-item"]')];
      expect(rows.map((row) => row.querySelector('h3')?.textContent.trim())).toEqual(
        ['1', '2', '3a', '3b', '3c', '4', '5'].map((label) => `Ejercicio ${label}`),
      );
      expect(
        rows.map((row) => row.querySelector('.assessment__points')?.textContent.trim()),
      ).toEqual([
        '3,5 de 3,5 puntos',
        '0 de 3,4 puntos',
        '1,9 de 1,9 puntos',
        score3b === null ? '0/1,9 puntos' : '0 de 1,9 puntos',
        '1,9 de 1,9 puntos',
        '4,2 de 4,2 puntos',
        '4,2 de 4,2 puntos',
      ]);
      expect(rows[1].querySelector('.state-badge')?.textContent.trim()).toBe('Inconcluso');
      expect(rows[3].querySelector('.state-badge')?.textContent.trim()).toBe(
        score3b === null ? 'Requiere revisión' : 'Inconcluso',
      );
      expect(rows[3].querySelector('.assessment__evidence')).toBeNull();
      expect(page.querySelector('[data-testid="assessment-total"]')?.textContent.trim()).toBe(
        totalLabel,
      );
      expect(page.querySelector('[data-testid="assessment-subtotal"]')?.textContent.trim()).toBe(
        subtotalLabel,
      );
      expect(page.querySelector('[data-testid="assessment-scale"]')?.textContent.trim()).toBe(
        '21 puntos',
      );
      expect(page.textContent).not.toContain(referenceVersion);
      expect(previewButton(page)?.disabled).toBe(false);

      const subpart = rows[4];
      expect(subpart.querySelectorAll('.assessment__values msup mfrac')).toHaveLength(2);
      const viewStep = subpart.querySelector<HTMLButtonElement>('button[aria-label^="Ver los pasos"]')!;
      const viewPage = page.querySelector<HTMLButtonElement>('[data-testid="btn-view-page-2"]')!;
      viewStep.click();
      fixture.detectChanges();
      expect(document.activeElement?.id).toBe(
        'cuadernillo-ejercicio-Sin%20identificar-pagina-2-paso-7',
      );
      viewPage.click();
      httpTesting
        .expectOne(`${BOOKLET_URL}/paginas/2`)
        .flush(new Blob(['original'], { type: 'image/png' }));
      fixture.detectChanges();
      expect(page.querySelector('[data-testid="img-page-2"]')).not.toBeNull();
    },
  );

  it('shows 14/21 for two unlinked answers without treating them as incorrect', () => {
    const items = [
      ['1', 4.2, 4.2],
      ['2', 4.2, 0],
      ['3a', 1.4, 1.4],
      ['3b', 1.4, null],
      ['3c', 1.4, null],
      ['4', 4.2, 4.2],
      ['5', 4.2, 4.2],
    ] as const;
    const page: HTMLElement = mount({
      ...READY_DETAIL,
      puntajeEstimado: null,
      puntajeMaximo: 21,
      valoracionPorResultado: {
        referenciaVersion: EXAM.referenciaVersion!,
        cuadernilloVersion: READY_DETAIL.version,
        puntajeMaximo: 21,
        subtotal: { puntos: 14, puntajeMaximo: 18.2 },
        items: items.map(([ejercicio, puntajeMaximo, puntos]) => ({
          ejercicioId: 'item-' + ejercicio,
          ejercicio,
          puntajeMaximo,
          puntos,
          estado: puntos === null ? 'PENDIENTE' : puntos === 0 ? 'INCORRECTO' : 'CORRECTO',
          motivo: puntos === null ? 'Falta vincular el paso.' : 'Resultado verificado.',
          resultadoLeido: null,
          resultadoEsperado: null,
          evidencia: null,
        })),
      },
    }).nativeElement;
    expect(page.querySelector('[data-testid="booklet-header-estimate"]')?.textContent).toContain(
      '14/21 puntos',
    );
    expect(page.querySelector('[data-testid="assessment-subtotal"]')?.textContent).toContain(
      '14/21 puntos',
    );
    expect(page.querySelector('[data-testid="assessment-total"]')?.textContent).toContain(
      'Pendiente',
    );
    expect(page.textContent).not.toContain('18,2');
    const rows = page.querySelectorAll('[data-testid="assessment-item"]');
    for (const index of [3, 4]) {
      expect(rows[index].textContent).toContain('Requiere revisión');
      expect(rows[index].textContent).toContain('0/1,4 puntos');
    }
    expect(rows[1].textContent).toContain('Incorrecto');
    expect(rows[1].textContent).not.toContain('Requiere revisión');
  });

  it('separates a missing persisted scale from a pending total', () => {
    const fixture = mount({
      ...READY_DETAIL,
      puntajeEstimado: null,
      puntajeMaximo: 21,
      valoracionPorResultado: {
        referenciaVersion: EXAM.referenciaVersion!,
        cuadernilloVersion: 2,
        puntajeMaximo: null,
        subtotal: null,
        items: [],
      },
    });
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('[data-testid="assessment-scale"]')?.textContent.trim()).toBe(
      'No definida',
    );
    expect(page.querySelector('[data-testid="assessment-total"]')?.textContent.trim()).toBe(
      'Pendiente',
    );
    expect(page.querySelector('[data-testid="summary-booklet"]')?.textContent).not.toContain(
      '21 puntos',
    );
  });

  it.each(['3a', '3 (a)', '3.a'])(
    'renders the same score and opens original evidence for %s',
    (label) => {
      const fixture = mount({
        ...READY_DETAIL,
        puntajeEstimado: 2,
        puntajeMaximo: 2,
        transcripcion: [
          { ejercicio: '3', pagina: 1, paso: 1, latex: '2+2=5', lectura: 'LEGIBLE' },
          { ejercicio: label, pagina: 1, paso: 1, latex: 'x=3', lectura: 'LEGIBLE' },
          { ejercicio: '3a', pagina: 1, paso: 2, latex: '2+3=6', lectura: 'LEGIBLE' },
          { ejercicio: '3 (a/b)', pagina: 1, paso: 1, latex: 'z=8', lectura: 'LEGIBLE' },
        ],
        observaciones: [
          {
            ejercicio: '3',
            pagina: 1,
            paso: 1,
            categoria: 'ERROR_SUSTENTADO',
            detalle: 'Corrige la suma.',
          },
          {
            ejercicio: '3a',
            pagina: 1,
            paso: 2,
            categoria: 'ERROR_SUSTENTADO',
            detalle: 'Corrige la suma del inciso.',
          },
          {
            ejercicio: '3 (a/b)',
            pagina: 1,
            paso: 1,
            categoria: 'PROCEDIMIENTO_POR_REVISAR',
            detalle: 'La etiqueta es ambigua.',
          },
        ],
        valoracionPorResultado: {
          referenciaVersion: EXAM.referenciaVersion!,
          cuadernilloVersion: 2,
          puntajeMaximo: 2,
          subtotal: { puntos: 2, puntajeMaximo: 2 },
          items: [
            {
              ejercicioId: 'item-3a',
              ejercicio: '3a',
              estado: 'CORRECTO',
              motivo: 'El resultado es equivalente.',
              resultadoEsperado: '3',
              resultadoLeido: 'x=3',
              puntos: 2,
              puntajeMaximo: 2,
              evidencia: { pagina: 1, paso: 1 },
            },
          ],
        },
      });
      const page: HTMLElement = fixture.nativeElement;
      expect(page.querySelector('[data-testid="assessment-total"]')?.textContent.trim()).toBe(
        '2 de 2 puntos',
      );
      const ratedItem = page.querySelector('[data-testid="assessment-item"]')!;
      expect(ratedItem.textContent).toContain('2 de 2 puntos');
      ratedItem
        .querySelector<HTMLButtonElement>('button[aria-label^="Ver los pasos"]')!
        .click();
      fixture.detectChanges();
      expect(document.activeElement?.id).toBe(
        `cuadernillo-ejercicio-${encodeURIComponent(label)}-pagina-1-paso-1`,
      );

      page.querySelector<HTMLButtonElement>('#tab-booklet-observaciones')!.click();
      fixture.detectChanges();
      const filter = page.querySelector<HTMLButtonElement>('#observaciones-3a-chip')!;
      filter.click();
      fixture.detectChanges();
      const groups = [...page.querySelectorAll('app-review-observations-panel .exercise')];
      const subpart = groups.find(
        (group) => group.querySelector('h3')?.textContent.trim() === 'Ejercicio 3a',
      )!;
      const openEvidence = subpart.querySelector<HTMLButtonElement>(
        '.observation__finding button',
      )!;
      openEvidence.click();

      httpTesting
        .expectOne(`${BOOKLET_URL}/paginas/1`)
        .flush(new Blob(['original'], { type: 'image/jpeg' }));
      fixture.detectChanges();
      const original = page.querySelector<HTMLElement>('[data-testid="viewer-photo"]')!;
      expect(document.activeElement).toBe(original.querySelector('[data-testid="close-photo"]'));
      expect(original.textContent).toContain('Paso 2');
      expect(original.querySelector('img')).not.toBeNull();
      [...original.querySelectorAll('button')]
        .find((button) => button.textContent.trim() === 'Ver los pasos →')!
        .click();
      fixture.detectChanges();
      expect(document.activeElement?.id).toBe('cuadernillo-ejercicio-3a-pagina-1-paso-2');
      page.querySelector<HTMLButtonElement>('.fragment-return')!.click();
      fixture.detectChanges();
      expect(document.activeElement).toBe(openEvidence);
    },
  );

  it('restores receipt, processing and both photos in order from a direct URL', () => {
    let urlIdx = 0;
    const createUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => `blob:pagina-${++urlIdx}`);
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    const fixture = TestBed.createComponent(BookletTrackingPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`)
      .flush({
        ...WAITING_DETAIL,
        paginas: [
          { numero: 2, tipo: 'image/png' },
          { numero: 1, tipo: 'image/jpeg' },
        ],
      });
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`).flush({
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
    flushAcademicContext();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      {
        id: ENROLLMENT_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="booklet-student"]')?.textContent,
    ).toContain('Ana Pérez');
    expect(fixture.nativeElement.querySelectorAll('.page-list__item')).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('.booklet-summary h1')?.textContent).toContain('Ana Pérez');
    expect(fixture.nativeElement.querySelector('.summary-meta dt')?.textContent).toBe('Correo');
    expect(fixture.nativeElement.querySelector('.summary-details')?.textContent).not.toMatch(
      /guardadas|Escala|Hojas completas/u,
    );
    expect(
      fixture.nativeElement.querySelector('[data-testid="notice-waiting-reference"]'),
    ).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="btn-retry-booklet"]')).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="panel-pages-received"]'),
    ).not.toBeNull();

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

    for (const [number, button] of [
      [1, btnPag1],
      [2, btnPag2],
      [1, btnPag1],
    ] as const) {
      button.focus();
      button.click();
      fixture.detectChanges();
      if (createUrlSpy.mock.calls.length < 2) {
        httpTesting
          .expectOne(BOOKLET_URL + '/paginas/' + number)
          .flush(new Blob(['photo'], { type: 'image/jpeg' }));
      } else httpTesting.expectNone(BOOKLET_URL + '/paginas/' + number);
      fixture.detectChanges();
      const viewer: HTMLElement = fixture.nativeElement.querySelector(
        '[data-testid="viewer-photo"]',
      );
      expect(viewer.querySelector('img')?.getAttribute('src')).toBe('blob:pagina-' + number);
      expect(viewer.querySelectorAll('img')).toHaveLength(1);
      viewer.querySelector<HTMLButtonElement>('[data-testid="close-photo"]')!.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[data-testid="viewer-photo"]')).toBeNull();
      expect(document.activeElement).toBe(button);
    }
    expect(createUrlSpy).toHaveBeenCalledTimes(2);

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
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`)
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
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`).flush({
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
    flushAcademicContext();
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
    expect(fixture.nativeElement.querySelector('[data-testid="btn-retry-booklet"]')).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="panel-pages-received"]'),
    ).not.toBeNull();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`)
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

    expect(fixture.nativeElement.querySelector('[data-testid="btn-retry-booklet"]')).toBeNull();
    const issueBanner = fixture.nativeElement.querySelector('[data-testid="issue-booklet"]');
    expect(issueBanner?.classList.contains('notice-warning')).toBe(true);
    expect(issueBanner?.textContent).toContain('Revisión visual recomendada');
    expect(issueBanner?.textContent).not.toContain('LECTURA_DUDOSA');
  });

  it('requires a retryable issue for FALLIDO retry and stops polling on logout', () => {
    vi.useFakeTimers();
    try {
      const fixture = TestBed.createComponent(BookletTrackingPageComponent);
      fixture.detectChanges();

      httpTesting
        .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`)
        .flush(WAITING_DETAIL);
      httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`).flush({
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
      flushAcademicContext();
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

  it('retains the view on a transient event refresh failure and cancels requests on exit', () => {
    const fixture = TestBed.createComponent(BookletTrackingPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`)
      .flush(WAITING_DETAIL);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`).flush({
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
    flushAcademicContext();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([]);
    fixture.detectChanges();

    updates$.next({ type: 'booklet', bookletId: BOOKLET_ID });
    fixture.detectChanges();

    const manualGet = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
    );
    expect(fixture.nativeElement.querySelector('[data-testid="summary-booklet"]')).not.toBeNull();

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
      fixture.nativeElement.querySelector('[data-testid="error-refresh-booklet"]')?.textContent,
    ).toBeUndefined();
    expect(fixture.nativeElement.querySelector('[data-testid="summary-booklet"]')).not.toBeNull();

    // Leaving the page cancels in-flight requests.
    updates$.next({ type: 'booklet', bookletId: BOOKLET_ID });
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
      text: '72 de 100 puntos',
    },
    {
      estimated: null,
      header: 'attachment; filename="../../reporte.pdf"',
      text: 'Estimación sin emitir por lectura dudosa.',
    },
  ])(
    'previews one private PDF with estimate $estimated without starting a download',
    ({ estimated, header, text }) => {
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
        const preview = previewButton(page)!;
        expect(page.textContent).toContain(text);
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:informe');
        const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

        preview.click();
        preview.click();
        fixture.detectChanges();
        expect(preview.disabled).toBe(true);
        const req = httpTesting.expectOne({ method: 'GET', url: REPORT_URL });
        expect(req.request.withCredentials).toBe(true);
        expect(req.request.responseType).toBe('blob');
        expect(req.request.cache).toBe('no-store');
        const pdf = new Blob(['%PDF-1.4\n'], { type: 'application/pdf' });
        req.flush(pdf, { headers: { ...PDF_HEADERS, 'Content-Disposition': header } });
        fixture.detectChanges();

        expect(createUrl).toHaveBeenCalledExactlyOnceWith(pdf);
        expect(click).not.toHaveBeenCalled();
        expect(document.querySelector('a[download]')).toBeNull();
        const dialog = page.querySelector('dialog[aria-label="Informe de la resolución"]')!;
        expect(dialog.querySelector('a')?.href).toBe('blob:informe');
        expect(revokeUrl).not.toHaveBeenCalled();
        dialog.querySelector<HTMLButtonElement>('.close')!.click();
        fixture.detectChanges();
        expect(page.querySelector('dialog')).toBeNull();
        expect(preview.disabled).toBe(false);
        expect(document.activeElement).toBe(preview);
        expect(revokeUrl).toHaveBeenCalledExactlyOnceWith('blob:informe');
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('refreshes the detail on 409 INFORME_PENDIENTE and removes preview while the server is generating', async () => {
    const fixture = mount(READY_DETAIL);
    const page: HTMLElement = fixture.nativeElement;
    previewButton(page)!.click();
    httpTesting.expectOne(REPORT_URL).flush(errorResponse(409, 'INFORME_PENDIENTE'), {
      status: 409,
      statusText: 'Conflict',
    });

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('[data-testid="error-preview-report"]')?.textContent).toContain(
        'aún no está disponible',
      );
    });
    expect(previewButton(page)?.disabled).toBe(true);
    httpTesting.expectOne(BOOKLET_URL).flush({
      ...READY_DETAIL,
      estado: 'GENERANDO_PDF',
      informeDisponible: false,
    });
    fixture.detectChanges();
    expect(previewButton(page)).toBeNull();
    expect(page.querySelector('[data-testid="booklet-processing"]')?.textContent).toContain(
      'Generando informe PDF',
    );
    updates$.next({ type: 'booklet', bookletId: BOOKLET_ID });
    httpTesting.expectOne(BOOKLET_URL).flush(READY_DETAIL);
    fixture.detectChanges();
    expect(previewButton(page)?.disabled).toBe(false);
    expect(page.querySelector('[data-testid="error-preview-report"]')).toBeNull();
  });

  it('blocks a second preview when the refresh after a pending report fails', async () => {
    const fixture = mount(READY_DETAIL);
    const page: HTMLElement = fixture.nativeElement;
    previewButton(page)!.click();
    httpTesting.expectOne(REPORT_URL).flush(errorResponse(409, 'INFORME_PENDIENTE'), {
      status: 409,
      statusText: 'Conflict',
    });

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('[data-testid="error-preview-report"]')?.textContent).toContain(
        'aún no está disponible',
      );
    });
    httpTesting
      .expectOne(BOOKLET_URL)
      .flush(
        { statusCode: 503, codigo: 'DEPENDENCIA_NO_DISPONIBLE', message: 'Intenta nuevamente.' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    fixture.detectChanges();
    expect(previewButton(page)?.disabled).toBe(true);
    expect(page.querySelector('[data-testid="error-preview-report"]')?.textContent).toContain(
      'aún no está disponible',
    );
    expect(page.querySelector('[data-testid="error-refresh-booklet"]')).not.toBeNull();
    previewButton(page)!.click();
    httpTesting.expectNone(REPORT_URL);

    updates$.next({ type: 'booklet', bookletId: BOOKLET_ID });
    httpTesting.expectOne(BOOKLET_URL).flush(READY_DETAIL);
    fixture.detectChanges();
    expect(previewButton(page)?.disabled).toBe(false);
    expect(page.querySelector('[data-testid="error-preview-report"]')).toBeNull();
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
      message: 'La vista previa no está disponible temporalmente.',
    },
  ])('handles PDF error $status returned as a Blob', async ({ status, code, message }) => {
    const redirect = vi
      .spyOn(TestBed.inject(AuthSessionStore), 'redirectOnUnauthorized')
      .mockImplementation(() => undefined);
    const createUrl = vi.spyOn(URL, 'createObjectURL');
    const fixture = mount(READY_DETAIL);
    const page: HTMLElement = fixture.nativeElement;
    previewButton(page)!.click();
    httpTesting.expectOne(REPORT_URL).flush(errorResponse(status, code), {
      status,
      statusText: 'Error de prueba',
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      if (message) {
        expect(page.querySelector('[data-testid="error-preview-report"]')?.textContent).toContain(
          message,
        );
      } else {
        expect(redirect).toHaveBeenCalledTimes(1);
      }
    });
    expect(createUrl).not.toHaveBeenCalled();
    expect(previewButton(page)?.disabled).toBe(false);
    if (message) expect(redirect).not.toHaveBeenCalled();
    httpTesting.expectNone(BOOKLET_URL);
  });

  it('rejects a response that is not a PDF', () => {
    const fixture = mount(READY_DETAIL);
    const page: HTMLElement = fixture.nativeElement;
    const createUrl = vi.spyOn(URL, 'createObjectURL');
    previewButton(page)!.click();
    httpTesting.expectOne(REPORT_URL).flush(new Blob(['<html>'], { type: 'text/html' }));
    fixture.detectChanges();
    expect(page.querySelector('[data-testid="error-preview-report"]')?.textContent).toContain(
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
    const retry = page.querySelector<HTMLButtonElement>('[data-testid="btn-retry-booklet"]')!;
    expect(retry.textContent).toContain('Reintentar generación del PDF');
    expect(page.querySelector('[data-testid="failure-compilation-report"]')?.textContent).toContain(
      'La transcripción y el análisis se conservan.',
    );
    expect(previewButton(page)).toBeNull();
    retry.click();
    httpTesting.expectOne({ method: 'POST', url: `${BOOKLET_URL}/reintentos` }).flush(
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
    expect(page.querySelector('app-transcription-panel math')?.textContent).toBe('x=1');
    expect(page.querySelector('app-review-observations-panel')?.textContent).toContain(
      'Se perdió el signo menos.',
    );
    expect(previewButton(page)).toBeNull();

    httpTesting.expectOne(BOOKLET_URL).flush(READY_DETAIL);
    fixture.detectChanges();
    expect(previewButton(page)).not.toBeNull();
  });

  it('refreshes the exam after waiting and focuses the original from either panel', () => {
    const fixture = mount(WAITING_DETAIL, {
      ...EXAM,
      estadoReferencia: 'PROCESANDO',
      referencia: [],
    });
    const page: HTMLElement = fixture.nativeElement;
    updates$.next({ type: 'booklet', bookletId: BOOKLET_ID });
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
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:original');

    const observation = page.querySelector<HTMLButtonElement>(
      'app-review-observations-panel button',
    )!;
    observation.focus();
    observation.click();
    fixture.detectChanges();
    const photo = page.querySelector('[data-testid="viewer-photo"]')!;
    expect(document.activeElement).toBe(photo.querySelector('[data-testid="close-photo"]'));
    httpTesting
      .expectOne(`${BOOKLET_URL}/paginas/2`)
      .flush(new Blob(['png-ficticio'], { type: 'image/png' }));
    fixture.detectChanges();
    expect(
      page.querySelector('app-transcription-panel [aria-current="page"]')?.textContent,
    ).toContain('Página 2');
    expect(photo?.querySelector('img')?.getAttribute('src')).toBe('blob:original');
    page.querySelector<HTMLButtonElement>('[data-testid="close-photo"]')!.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(observation);
    const exercisePage = page.querySelector<HTMLButtonElement>(
      'app-transcription-panel .exercise__pages button',
    )!;
    exercisePage.click();
    httpTesting.expectNone(`${BOOKLET_URL}/paginas/2`);
    fixture.detectChanges();
    page.querySelector<HTMLButtonElement>('[data-testid="close-photo"]')!.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(exercisePage);
  });

  it('keeps historical observations without attributing them to the current exam reference', () => {
    const newerExam: Phase1ExamDetail = {
      ...EXAM,
      referenciaVersion: 'new-reference',
      referencia: EXAM.referencia.map((exercise) => ({
        ...exercise,
        pasos: [{ numero: 1, latex: 'x=99' }],
      })),
    };
    const page: HTMLElement = mount(READY_DETAIL, newerExam).nativeElement;
    const observations = page.querySelector('app-review-observations-panel');
    expect(observations?.textContent).toContain('Se perdió el signo menos.');
    expect(page.textContent).not.toContain('Referencia comparada');
    expect(page.textContent).not.toContain('x=99');
    expect(previewButton(page)).not.toBeNull();
  });

  it.each([
    { version: 1, referenceVersion: EXAM.referenciaVersion!, latex: 'x=−1' },
    { version: 2, referenceVersion: '205acfdc-0cda-4eb1-855d-d1dfacf43af2', latex: 'x=99' },
  ])(
    'shows only transcription and preserves report preview for booklet version $version',
    ({ version, referenceVersion, latex }) => {
      const currentExam: Phase1ExamDetail = {
        ...EXAM,
        referenciaVersion: '205acfdc-0cda-4eb1-855d-d1dfacf43af2',
        referencia: EXAM.referencia.map((exercise) => ({
          ...exercise,
          pasos: [{ numero: 1, latex: 'x=99' }],
        })),
      };
      const page: HTMLElement = mount(
        {
          ...READY_DETAIL,
          version,
          referenciaComparada: {
            referenciaVersion: referenceVersion,
            cuadernilloVersion: version,
            ejercicios: EXAM.referencia.map((exercise) => ({
              ...exercise,
              pasos: [{ numero: 1, latex }],
            })),
          },
        },
        currentExam,
      ).nativeElement;
      expect(page.querySelector('[data-testid="booklet-version"]')).toBeNull();
      expect(page.querySelector('app-transcription-panel math')?.textContent).toBe('x=1');
      expect(page.textContent).not.toContain(latex);
      expect(page.textContent).not.toContain(referenceVersion);
      expect(page.textContent).not.toContain('Referencia comparada');
      expect(previewButton(page)).not.toBeNull();
    },
  );

  it('shows the available section tabs, switches panels cleanly and restores the statement trigger', () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:enunciado-prueba');
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const fixture = mount(READY_DETAIL);
    const page: HTMLElement = fixture.nativeElement;
    const tablist = page.querySelector('[role="tablist"][aria-label="Secciones de la resolución"]')!;
    const tabs = [...tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map((button) => button.id)).toEqual([
      'tab-booklet-observaciones',
      'tab-booklet-transcripcion',
      'tab-booklet-paginas',
    ]);
    expect(page.textContent).toContain('Cálculo I · Paralelo 1');
    expect(page.textContent).toContain('Límites y continuidad');
    expect(page.querySelector('.summary-meta')?.textContent).not.toContain('Escala');
    expect(page.querySelector('.booklet-summary__estimate')?.textContent).toContain('72 de 100 puntos');
    tabs[1].click();
    fixture.detectChanges();
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(page.querySelector('#panel-booklet-transcripcion')?.hasAttribute('hidden')).toBe(false);
    expect(page.querySelector('#panel-booklet-observaciones')?.hasAttribute('hidden')).toBe(true);

    const trigger = page.querySelector<HTMLButtonElement>('#booklet-view-statement')!;
    trigger.focus();
    trigger.click();
    const original = httpTesting.expectOne(EXAM_URL + '/enunciado');
    expect(original.request.withCredentials).toBe(true);
    original.flush(new Blob(['pdf'], { type: 'application/pdf' }));
    fixture.detectChanges();
    expect(page.querySelector('dialog a')?.getAttribute('target')).toBe('_blank');
    expect(page.querySelector('dialog canvas')).not.toBeNull();
    expect(page.querySelector('dialog iframe')).toBeNull();
    expect(page.querySelector('dialog a')?.getAttribute('href')).toBe('blob:enunciado-prueba');
    page.querySelector<HTMLButtonElement>('dialog button')!.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger);
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(revoke).toHaveBeenCalledWith('blob:enunciado-prueba');
  });

  it('revokes the preview when an update supersedes the displayed report', () => {
    const fixture = mount(READY_DETAIL);
    const page: HTMLElement = fixture.nativeElement;
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:old-report');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    previewButton(page)!.click();
    httpTesting.expectOne(REPORT_URL).flush(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
    fixture.detectChanges();
    expect(page.querySelector('dialog[aria-label="Informe de la resolución"]')).not.toBeNull();

    updates$.next({ type: 'booklet', bookletId: BOOKLET_ID });
    httpTesting.expectOne(BOOKLET_URL).flush({
      ...READY_DETAIL,
      actualizadoEn: '2026-12-07T17:00:00Z',
    });
    fixture.detectChanges();
    expect(page.querySelector('dialog')).toBeNull();
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:old-report');
    expect(previewButton(page)?.disabled).toBe(false);
  });

  it('cancels preview when the page is reused for another booklet', () => {
    const fixture = mount(READY_DETAIL);
    previewButton(fixture.nativeElement)!.click();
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
    expect(previewButton(fixture.nativeElement)).toBeNull();
  });

  it('cancels the active preview on logout', async () => {
    const fixture = mount(READY_DETAIL);
    previewButton(fixture.nativeElement)!.click();
    const inFlight = httpTesting.expectOne(REPORT_URL);
    const auth = TestBed.inject(AuthSessionStore);
    auth.logout();
    httpTesting
      .expectOne('/api/auth/logout')
      .flush({ statusCode: 503, message: 'Temporal' }, { status: 503, statusText: 'Unavailable' });
    await vi.waitFor(() => expect(inFlight.cancelled).toBe(true));
    fixture.detectChanges();
    expect(previewButton(fixture.nativeElement)).toBeNull();
  });

  it('reconciles a newer exam reference version via SSE even when the local exam is already LISTA', () => {
    const version1 = EXAM.referenciaVersion!;
    const version2 = '205acfdc-0cda-4eb1-855d-d1dfacf43af9';
    const fixture = mount(
      {
        ...READY_DETAIL,
        valoracionPorResultado: {
          referenciaVersion: version1,
          cuadernilloVersion: 2,
          puntajeMaximo: 100,
          subtotal: { puntos: 72, puntajeMaximo: 100 },
          items: [
            {
              ejercicioId: 'exercise-a',
              ejercicio: 'Ejercicio A',
              estado: 'INCORRECTO',
              motivo: 'Diferencia de signo.',
              resultadoEsperado: 'x=-1',
              resultadoLeido: 'x=1',
              puntos: 72,
              puntajeMaximo: 100,
              evidencia: { pagina: 2, paso: 1 },
            },
          ],
        },
      },
      { ...EXAM, estadoReferencia: 'LISTA', referenciaVersion: version1 },
    );
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('[data-testid="notice-reference-updated"]')).toBeNull();
    expect(page.querySelector('[data-testid="assessment-total"]')?.textContent.trim()).toBe(
      '72 de 100 puntos',
    );

    updates$.next({ type: 'reference' });
    httpTesting.expectOne(EXAM_URL).flush({
      ...EXAM,
      estadoReferencia: 'LISTA',
      referenciaVersion: version2,
    });
    fixture.detectChanges();

    expect(page.querySelector('[data-testid="notice-reference-updated"]')).not.toBeNull();
    expect(page.querySelector('[data-testid="assessment-total"]')?.textContent.trim()).toBe(
      '72 de 100 puntos',
    );
    expect(page.querySelector('app-review-observations-panel')?.textContent).toContain(
      'Se perdió el signo menos.',
    );
  });

  it('focuses the transcribed step and returns from original evidence only after the target tab is visible', () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    try {
      const fixture = mount({
        ...READY_DETAIL,
        transcripcion: [
          { ejercicio: 'Ejercicio A', pagina: 2, paso: 1, latex: 'x=1', lectura: 'LEGIBLE' },
        ],
        valoracionPorResultado: {
          referenciaVersion: EXAM.referenciaVersion!,
          cuadernilloVersion: 2,
          puntajeMaximo: 100,
          subtotal: { puntos: 72, puntajeMaximo: 100 },
          items: [
            {
              ejercicioId: 'exercise-a',
              ejercicio: 'Ejercicio A',
              estado: 'INCORRECTO',
              motivo: 'Diferencia de signo.',
              resultadoEsperado: 'x=-1',
              resultadoLeido: 'x=1',
              puntos: 72,
              puntajeMaximo: 100,
              evidencia: { pagina: 2, paso: 1 },
            },
          ],
        },
      });
      const page: HTMLElement = fixture.nativeElement;
      const focusLog: { id: string; hiddenAncestor: boolean; hiddenMobilePages: boolean }[] = [];
      const nativeFocus = HTMLElement.prototype.focus;
      const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
        this: HTMLElement,
        options?: FocusOptions,
      ) {
        focusLog.push({
          id: this.id || this.dataset['testid'] || this.tagName,
          hiddenAncestor: this.closest('[hidden]') !== null,
          hiddenMobilePages: this.closest('.booklet-workspace__pages--hidden-mobile') !== null,
        });
        nativeFocus.call(this, options);
      });

      const viewStep = page.querySelector<HTMLButtonElement>('button[aria-label^="Ver los pasos"]')!;
      const viewPage = page.querySelector<HTMLButtonElement>('[data-testid="btn-view-page-2"]')!;
      expect(page.querySelector('#panel-booklet-transcripcion')?.hasAttribute('hidden')).toBe(true);

      viewStep.click();
      expect(focusLog).toHaveLength(0);
      fixture.detectChanges();

      expect(document.activeElement?.id).toBe(
        'cuadernillo-ejercicio-Ejercicio%20A-pagina-2-paso-1',
      );
      expect(focusLog.at(-1)).toEqual({
        id: 'cuadernillo-ejercicio-Ejercicio%20A-pagina-2-paso-1',
        hiddenAncestor: false,
        hiddenMobilePages: false,
      });

      page.querySelector<HTMLButtonElement>('#tab-booklet-paginas')!.click();
      fixture.detectChanges();
      viewPage.focus();
      focusLog.length = 0;

      viewPage.click();
      expect(focusLog.some((entry) => entry.id === 'page-received-2')).toBe(false);
      httpTesting
        .expectOne(`${BOOKLET_URL}/paginas/2`)
        .flush(new Blob(['png'], { type: 'image/png' }));
      fixture.detectChanges();

      const original = page.querySelector<HTMLElement>('[data-testid="viewer-photo"]')!;
      expect(document.activeElement).toBe(original.querySelector('[data-testid="close-photo"]'));
      expect(page.querySelector('#tab-booklet-paginas')?.getAttribute('aria-selected')).toBe(
        'true',
      );
      expect(focusLog.at(-1)).toEqual({
        id: 'close-photo',
        hiddenAncestor: false,
        hiddenMobilePages: false,
      });

      focusLog.length = 0;
      original.querySelector<HTMLButtonElement>('[data-testid="close-photo"]')!.click();
      expect(document.activeElement).not.toBe(viewPage);
      fixture.detectChanges();

      expect(document.activeElement).toBe(viewPage);
      expect(focusLog.at(-1)?.hiddenAncestor).toBe(false);
      focusSpy.mockRestore();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
    }
  });

  it('highlights localized step regions across 90-degree rotation and zoom and sends lectura-only edits for selective revalidation', () => {
    const fixture = mount({
      ...READY_DETAIL,
      puedeCorregir: true,
      hojasCompletas: true,
      transcripcion: [
        {
          pasoId: 'step-1a',
          ejercicioId: 'item-3a',
          ejercicio: '3a',
          pagina: 1,
          paso: 1,
          latex: null,
          lectura: 'DUDOSA',
          region: { x: 100, y: 200, ancho: 500, alto: 150 },
        },
        {
          pasoId: 'step-3b',
          ejercicioId: 'item-3b',
          ejercicio: '3b',
          pagina: 1,
          paso: 1,
          latex: 'y=7',
          lectura: 'LEGIBLE',
        },
      ],
      valoracionPorResultado: {
        referenciaVersion: EXAM.referenciaVersion!,
        cuadernilloVersion: 1,
        puntajeMaximo: 2.8,
        subtotal: { puntos: 1.4, puntajeMaximo: 1.4 },
        items: [
          {
            ejercicioId: 'item-3a',
            ejercicio: '3a',
            estado: 'PENDIENTE',
            motivo: 'Lectura dudosa en el paso citado.',
            resultadoEsperado: 'x=4',
            resultadoLeido: null,
            puntajeMaximo: 1.4,
            puntos: null,
            evidencia: { pagina: 1, paso: 1, ejercicio: '3a' },
          },
          {
            ejercicioId: 'item-3b',
            ejercicio: '3b',
            estado: 'CORRECTO',
            motivo: 'Rama de control verificada.',
            resultadoEsperado: 'y=7',
            resultadoLeido: 'y=7',
            puntajeMaximo: 1.4,
            puntos: 1.4,
            evidencia: { pagina: 1, paso: 1, ejercicio: '3b' },
          },
        ],
      },
    });
    const page: HTMLElement = fixture.nativeElement;
    page.querySelector<HTMLButtonElement>('#tab-booklet-transcripcion')!.click();
    fixture.detectChanges();

    const regionButtons = page.querySelectorAll<HTMLButtonElement>('.view-step-region');
    regionButtons[0].click();
    httpTesting
      .expectOne(BOOKLET_URL + '/paginas/1')
      .flush(new Blob(['png'], { type: 'image/png' }));
    fixture.detectChanges();

    const viewer = page.querySelector<HTMLElement>('[data-testid="viewer-photo"]')!;
    const highlight = viewer.querySelector<HTMLElement>('[data-testid="step-region-highlight"]')!;
    expect(highlight.style.left).toBe('10%');
    expect(highlight.style.top).toBe('20%');
    expect(highlight.style.width).toBe('50%');
    expect(highlight.style.height).toBe('15%');
    expect(viewer.textContent).toContain('Lectura dudosa: verifica el trazo manuscrito original.');

    viewer.querySelector<HTMLButtonElement>('[data-testid="btn-rotate-sheet"]')!.click();
    viewer.querySelector<HTMLButtonElement>('button[aria-label="Ampliar"]')!.click();
    fixture.detectChanges();

    expect(highlight.getAttribute('data-rotation')).toBe('90');
    expect(highlight.style.left).toBe('65%');
    expect(highlight.style.top).toBe('10%');
    expect(highlight.style.width).toBe('15%');
    expect(highlight.style.height).toBe('50%');
    expect(viewer.querySelector<HTMLElement>('.sheet-stage')?.style.width).toBe('150%');

    viewer.querySelector<HTMLButtonElement>('[data-testid="close-photo"]')!.click();
    fixture.detectChanges();

    expect(regionButtons).toHaveLength(1);
    const filters = page.querySelectorAll<HTMLButtonElement>('.exercise-index button');
    filters[1].click();
    fixture.detectChanges();
    page.querySelector<HTMLButtonElement>('.view-step-region')!.click();
    fixture.detectChanges();
    const fullSheetViewer = page.querySelector<HTMLElement>('[data-testid="viewer-photo"]')!;
    expect(fullSheetViewer.querySelector('[data-testid="step-region-highlight"]')).toBeNull();
    expect(
      fullSheetViewer.querySelector('[data-testid="step-region-status"]')?.textContent,
    ).toContain('Sin región delimitada con certeza');
    fullSheetViewer.querySelector<HTMLButtonElement>('[data-testid="close-photo"]')!.click();
    fixture.detectChanges();
    filters[0].click();
    fixture.detectChanges();

    page.querySelector<HTMLButtonElement>('.edit-step')!.click();
    fixture.detectChanges();
    const editor = page.querySelector('app-reading-editor')!;
    const textarea = editor.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = 'x=4';
    textarea.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    editor.querySelector<HTMLButtonElement>('.save')!.click();
    const req = httpTesting.expectOne(BOOKLET_URL + '/correcciones');
    expect(req.request.body).toEqual({
      actualizadoEnBase: READY_DETAIL.actualizadoEn,
      lectura: { pasoId: 'step-1a', latex: 'x=4' },
    });
    req.flush(
      { id: BOOKLET_ID, estado: 'COMPARANDO', actualizadoEn: '2026-12-09T11:05:00Z' },
      { status: 202, statusText: 'Accepted' },
    );
    httpTesting.expectOne(BOOKLET_URL).flush(READY_DETAIL);
    fixture.detectChanges();
  });
});
