import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SubjectRubricStore } from './subject-rubric.store';

const SECTION_ID = 'aaaa2222-2222-4222-8222-222222222222';
const TEACHER_SUBJECT_ID = 'bbbb2222-2222-4222-8222-222222222222';

describe('SubjectRubricStore', () => {
  let httpTesting: HttpTestingController;
  let store: SubjectRubricStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        SubjectRubricStore,
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    store = TestBed.inject(SubjectRubricStore);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('keeps criterion edits in RAM signals, previews affected exams, and reuses Idempotency-Key across transient failures', () => {
    store.load(SECTION_ID);

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/rubrica`).flush({
      docenteMateriaId: TEACHER_SUBJECT_ID,
      materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
      confirmada: false,
      confirmadaEn: null,
      rubricaHash: null,
      criterios: [
        {
          id: 'c1111111-1111-4111-8111-111111111111',
          grupoCodigo: 'GENERAL',
          orden: 1,
          nombre: 'Planteamiento',
          descripcion: 'Plantea el modelo matemático.',
          activo: true,
        },
      ],
    });

    expect(store.state().type).toBe('loaded');
    expect(store.drafts()).toHaveLength(1);
    expect(store.hasDirtyChanges()).toBe(true);

    store.addCriterion();
    expect(store.drafts()).toHaveLength(2);
    expect(store.validationError()).not.toBeNull();

    const addedKey = store.drafts()[1]!.draftKey;
    store.updateCriterion(addedKey, {
      grupoCodigo: 'limites',
      nombre: 'Justificación de límite',
      descripcion: 'Identifica la forma indeterminada.',
    });
    expect(store.validationError()).toBeNull();

    store.requestImpactPreview();
    expect(store.preview().type).toBe('loading');

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/rubrica/impacto`).flush({
      tipoCambio: 'RUBRICA_ASIGNATURA',
      docenteMateriaId: TEACHER_SUBJECT_ID,
      materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
      semestreVigente: {
        id: '11111111-1111-4111-8111-111111111111',
        periodo: '1-2026',
      },
      afectados: [
        {
          examenId: 'e1111111-1111-4111-8111-111111111111',
          titulo: 'Primer Parcial',
          paraleloId: SECTION_ID,
          designacion: 'Paralelo 1',
          estadoCiclo: 'ABIERTO',
          puntajeTotal: 25.5,
        },
      ],
      excluidosCerrados: [],
    });

    expect(store.preview().type).toBe('ready');

    store.confirmSave();
    const firstPut = httpTesting.expectOne({
      method: 'PUT',
      url: `/api/paralelos/${SECTION_ID}/rubrica`,
    });
    const firstIdempotencyKey = firstPut.request.headers.get('Idempotency-Key');
    expect(firstIdempotencyKey).toMatch(/^[0-9a-f-]{36}$/iu);
    expect(firstPut.request.body).toEqual({
      rubricaHashBase: null,
      criterios: [
        {
          id: 'c1111111-1111-4111-8111-111111111111',
          grupoCodigo: 'GENERAL',
          orden: 1,
          nombre: 'Planteamiento',
          descripcion: 'Plantea el modelo matemático.',
          activo: true,
        },
        {
          grupoCodigo: 'LIMITES',
          orden: 1,
          nombre: 'Justificación de límite',
          descripcion: 'Identifica la forma indeterminada.',
          activo: true,
        },
      ],
    });
    firstPut.flush(
      { statusCode: 503, message: 'Temporalmente ocupado.' },
      { status: 503, statusText: 'Service Unavailable' },
    );
    expect(store.save().type).toBe('error');

    store.confirmSave();
    const secondPut = httpTesting.expectOne({
      method: 'PUT',
      url: `/api/paralelos/${SECTION_ID}/rubrica`,
    });
    expect(secondPut.request.headers.get('Idempotency-Key')).toBe(
      firstIdempotencyKey,
    );
    secondPut.flush({
      rubrica: {
        docenteMateriaId: TEACHER_SUBJECT_ID,
        materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
        confirmada: true,
        confirmadaEn: '2026-03-10T12:00:00.000Z',
        rubricaHash: 'a'.repeat(64),
        criterios: [
          {
            id: 'c1111111-1111-4111-8111-111111111111',
            grupoCodigo: 'GENERAL',
            orden: 1,
            nombre: 'Planteamiento',
            descripcion: 'Plantea el modelo matemático.',
            activo: true,
          },
          {
            id: 'c2222222-2222-4222-8222-222222222222',
            grupoCodigo: 'LIMITES',
            orden: 1,
            nombre: 'Justificación de límite',
            descripcion: 'Identifica la forma indeterminada.',
            activo: true,
          },
        ],
      },
      impacto: {
        tipoCambio: 'RUBRICA_ASIGNATURA',
        docenteMateriaId: TEACHER_SUBJECT_ID,
        materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
        semestreVigente: {
          id: '11111111-1111-4111-8111-111111111111',
          periodo: '1-2026',
        },
        afectados: [
          {
            examenId: 'e1111111-1111-4111-8111-111111111111',
            titulo: 'Primer Parcial',
            paraleloId: SECTION_ID,
            designacion: 'Paralelo 1',
            estadoCiclo: 'ABIERTO',
            puntajeTotal: 25.5,
          },
        ],
        excluidosCerrados: [],
      },
    });

    expect(store.save().type).toBe('saved');
    expect(store.hasDirtyChanges()).toBe(false);
    expect(store.preview().type).toBe('closed');
  });
});
