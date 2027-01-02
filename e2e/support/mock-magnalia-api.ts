import type { Page, Route } from '@playwright/test';
import type {
  AltaElemento,
  AltaParalelo,
  ConfirmacionReferencia,
  CorreccionLectura,
  CriterioRubricaFase1,
  CuadernilloFase1,
  DetalleCuadernilloFase1,
  DetalleExamenFase1,
  EjercicioReferencia,
  ElementoFase1,
  ErrorFase1,
  ErrorFilaNomina,
  ExamenFase1,
  GuardarRubricaAsignatura,
  InscripcionFase1,
  ParaleloResumenDto,
  ResultadoGuardarRubricaFase1,
  ResultadoImportacion,
  RubricaAsignaturaFase1,
  SemestreFase1,
  VistaPreviaImpactoPonderacionFase1,
  VistaPreviaImpactoRubricaFase1,
} from '../../src/app/core/contracts/openapi.generated';
import { createMinimalPdfBuffer, createSolidPngBuffer } from './binary-fixtures';

const ACTIVE_SEMESTER_ID = '11111111-1111-4111-8111-111111111111';
const TEACHER_SUBJECT_ID = '22222222-2222-4222-8222-222222222222';
const DEFAULT_TIMESTAMP = '2026-12-28T18:00:00.000Z';

interface SectionRecord {
  readonly summary: ParaleloResumenDto;
  readonly elements: ElementoFase1[];
  readonly roster: InscripcionFase1[];
  readonly exams: Map<string, ExamRecord>;
}

interface ExamRecord {
  summary: ExamenFase1;
  detail: DetalleExamenFase1;
  readonly booklets: Map<string, BookletRecord>;
}

interface BookletRecord {
  summary: CuadernilloFase1;
  detail: DetalleCuadernilloFase1;
}

function createUuid(sequence: number): string {
  const hex = sequence.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

function buildInitialCalculusReference(): EjercicioReferencia[] {
  const definitions: ReadonlyArray<readonly [string, string, string]> = [
    ['1', '\\text{Composici\\\'on }(f \\circ g)(x) = \\frac{2x^2+6x+5}{(x+1)(x+2)}', '(f∘g)(x)=(2x^2+6x+5)/((x+1)(x+2)), D=ℝ∖{-2,-1}'],
    ['2', '\\text{Demostraci\\\'on }|(7-3x)-(-2)| = 3|x-3| < \\varepsilon', '\\delta = \\frac{\\varepsilon}{3}'],
    ['3a', '\\lim_{x \\to 0} \\frac{2}{\\sqrt{1+x}+\\sqrt{1-x}} = 1', '1'],
    ['3b', '\\lim_{x \\to 0} \\frac{1-\\cos x}{x \\sin x} = \\frac{1}{2}', '1/2'],
    ['3c', '\\lim_{x \\to \\infty} \\left(1 + \\frac{x+1}{3x^2-2}\\right)^{2x+1}', 'e^{2/3}'],
    ['4', '20a - \\frac{193}{2} = \\frac{7}{2}', 'a = 5'],
    ['5', '3a = -15 \\Rightarrow a = -5, b = -16', 'a = -5, b = -16'],
  ];

  return definitions.map(([key, stepLatex, expected], index) => ({
    ejercicioId: createUuid(500 + index),
    claveEjercicio: key,
    clavePadre: key.startsWith('3') ? '3' : null,
    ejercicio: key,
    pasos: [{ numero: 1, latex: stepLatex }],
    criterioResultado: {
      resultadoEsperado: expected,
      puntajeMaximo: null,
    },
  }));
}

function buildDefaultRubricCriteria(): CriterioRubricaFase1[] {
  return [
    {
      id: createUuid(901),
      grupoCodigo: 'GENERAL',
      orden: 1,
      nombre: 'Métodos admitidos',
      descripcion: 'Aplica procedimientos válidos para la asignatura.',
      activo: true,
    },
    {
      id: createUuid(902),
      grupoCodigo: 'GENERAL',
      orden: 2,
      nombre: 'Continuidad algebraica',
      descripcion: 'Justifica las transiciones entre pasos consecutivos.',
      activo: true,
    },
    {
      id: createUuid(903),
      grupoCodigo: 'GENERAL',
      orden: 3,
      nombre: 'Resultado y dominio',
      descripcion: 'Expresa el resultado final con restricciones explícitas.',
      activo: true,
    },
  ];
}

export class MockMagnaliaApi {
  private authenticated = true;
  private failNextLogout = false;
  private sequence = 10;
  private versionCounter = 1;
  private readonly semesters: SemestreFase1[] = [
    { id: ACTIVE_SEMESTER_ID, periodo: '2-2026', vigente: true },
  ];
  private readonly sections = new Map<string, SectionRecord>();
  private readonly historyBySubject = new Map<string, RubricaAsignaturaFase1[]>();
  private readonly rubricsBySubject = new Map<string, RubricaAsignaturaFase1>();
  private nextRosterErrors: ErrorFilaNomina[] | null = null;
  private holdNextExamInProcessing = false;
  deleteBookletRequestsCount = 0;
  lastReadingCorrectionPayload: CorreccionLectura | null = null;

  setAuthenticated(value: boolean): void {
    this.authenticated = value;
  }

  simulateNextLogoutNetworkFailure(): void {
    this.failNextLogout = true;
  }

  rejectNextRosterImport(rows: ErrorFilaNomina[]): void {
    this.nextRosterErrors = rows;
  }

  keepNextExamReferenceProcessing(): void {
    this.holdNextExamInProcessing = true;
  }

  seedSection(input?: {
    readonly code?: string;
    readonly name?: string;
    readonly designation?: string;
    readonly elements?: readonly string[];
    readonly roster?: ReadonlyArray<readonly [string, string]>;
  }): ParaleloResumenDto {
    const code = input?.code ?? 'MAT-101';
    const name = input?.name ?? 'Cálculo I';
    const designation = input?.designation ?? 'Paralelo 1';
    const section = this.getOrCreateSection({
      materia: { codigo: code, nombre: name },
      semestreId: ACTIVE_SEMESTER_ID,
      designacion: designation,
    });
    const record = this.sections.get(section.id)!;
    for (const elementName of input?.elements ?? []) {
      record.elements.push({ id: this.nextId(), nombre: elementName });
    }
    for (const [studentName, email] of input?.roster ?? []) {
      record.roster.push({ id: this.nextId(), nombre: studentName, correo: email });
    }
    return section;
  }

  seedLinearAlgebraReviewFixture(): {
    readonly sectionId: string;
    readonly examId: string;
    readonly bookletId: string;
    readonly controlMotivoClosing: string;
  } {
    const section = this.seedSection({
      code: 'MAT-103',
      name: 'Álgebra Lineal',
      designation: 'Paralelo 1',
      elements: ['Sistemas de ecuaciones lineales'],
      roster: [['Estudiante Ensayo Matriz', 'ensayo.matriz@ucb.edu.bo']],
    });
    const record = this.sections.get(section.id)!;
    const rubric = this.getOrCreateRubric('MAT-103', 'Álgebra Lineal');
    this.rubricsBySubject.set('MAT-103', {
      ...rubric,
      confirmada: true,
      confirmadaEn: DEFAULT_TIMESTAMP,
      rubricaHash: 'c'.repeat(64),
    });

    const examId = this.nextId();
    const referenceVersion = this.nextReferenceVersion();
    const ex1aId = this.nextId();
    const ex1bId = this.nextId();
    const archivedStep1 =
      '\\left\\{\\begin{matrix}x-2y=3\\\\-2x+6y=-5\\end{matrix}\\right.\\Rightarrow\\left[\\begin{array}{cc|c}1&-2&3\\\\-2&6&-5\\end{array}\\right]';
    const archivedStep7 =
      '\\left[\\begin{array}{cc|c}1&0&4\\\\0&1&1/2\\end{array}\\right]\\Rightarrow\\begin{matrix}x=4\\\\y=\\frac{1}{2}\\end{matrix}';

    const referencia: EjercicioReferencia[] = [
      {
        ejercicioId: ex1aId,
        claveEjercicio: '1a',
        clavePadre: '1',
        ejercicio: '1a',
        enunciado: String.raw`\text{Resuelve el sistema por eliminación.}`,
        pasos: [
          { numero: 1, latex: archivedStep1 },
          { numero: 2, latex: archivedStep7 },
        ],
        criterioResultado: {
          resultadoEsperado: archivedStep7,
          puntajeMaximo: 5,
        },
      },
      {
        ejercicioId: ex1bId,
        claveEjercicio: '1b',
        clavePadre: '1',
        ejercicio: '1b',
        enunciado: String.raw`\text{Determina el valor de y.}`,
        pasos: [{ numero: 1, latex: 'y = 7' }],
        criterioResultado: {
          resultadoEsperado: 'y = 7',
          puntajeMaximo: 5,
        },
      },
    ];

    const examSummary: ExamenFase1 = {
      id: examId,
      elementoId: record.elements[0]!.id,
      titulo: 'Parcial Álgebra Lineal',
      estadoReferencia: 'LISTA',
      estadoCiclo: 'ABIERTO',
      puntajeMaximo: 10,
      actualizadoEn: DEFAULT_TIMESTAMP,
    };
    const examDetail: DetalleExamenFase1 = {
      ...examSummary,
      referencia,
      referenciaVersion: referenceVersion,
      incidencia: [],
    };

    const bookletId = this.nextId();
    const controlMotivoClosing = 'Conclusión verificada en rama de control 1b.';
    const longControlMotivo =
      'Resolviste con exactitud la segunda rama del sistema aplicando operaciones elementales válidas y conservando la relación $y = 7$ con verificación explícita en las ecuaciones originales sin pérdida de signos ni fracciones intermedias. ' +
      'Este desarrollo demuestra consistencia algebraica, orden claro entre renglones y cumplimiento íntegro de los criterios confirmados para la asignatura de Álgebra Lineal durante la evaluación parcial. ' +
      'Mantén la práctica de comprobar cada incógnita obtenida antes de cerrar el recuadro de respuesta final en problemas con múltiples ramas independientes. ' +
      controlMotivoClosing;

    const bookletSummary: CuadernilloFase1 = {
      id: bookletId,
      inscripcionId: record.roster[0]!.id,
      version: 1,
      estado: 'LISTO',
      actualizadoEn: DEFAULT_TIMESTAMP,
      puedeEliminar: true,
    };
    const bookletDetail: DetalleCuadernilloFase1 = {
      ...bookletSummary,
      puedeCorregir: true,
      hojasCompletas: true,
      paginas: [{ numero: 1, tipo: 'image/png' }],
      transcripcion: [
        {
          pasoId: this.nextId(),
          ejercicioId: ex1aId,
          ejercicio: '1a',
          pagina: 1,
          paso: 1,
          latex: archivedStep1,
          lectura: 'LEGIBLE',
          region: { x: 100, y: 120, ancho: 780, alto: 160 },
        },
        {
          pasoId: this.nextId(),
          ejercicioId: ex1aId,
          ejercicio: '1a',
          pagina: 1,
          paso: 2,
          latex: null,
          lectura: 'DUDOSA',
          region: { x: 100, y: 340, ancho: 650, alto: 150 },
        },
        {
          pasoId: this.nextId(),
          ejercicioId: ex1aId,
          ejercicio: '1a',
          pagina: 1,
          paso: 3,
          latex: archivedStep7,
          lectura: 'LEGIBLE',
          region: { x: 100, y: 530, ancho: 760, alto: 160 },
        },
        {
          pasoId: this.nextId(),
          ejercicioId: ex1bId,
          ejercicio: '1b',
          pagina: 1,
          paso: 1,
          latex: 'y = 7',
          lectura: 'LEGIBLE',
        },
      ],
      observaciones: [
        {
          ejercicio: '1a',
          pagina: 1,
          paso: 1,
          categoria: 'PROCEDIMIENTO_POR_REVISAR',
          detalle: 'Comprueba el signo del primer coeficiente.',
        },
        {
          ejercicio: '1a',
          pagina: 1,
          paso: 2,
          categoria: 'DUDA_DE_LECTURA',
          detalle: 'No se distingue con certeza el corchete intermedio en la página indicada.',
        },
      ],
      referenciaComparada: {
        referenciaVersion: referenceVersion,
        cuadernilloVersion: 1,
        ejercicios: referencia,
      },
      valoracionPorResultado: {
        referenciaVersion: referenceVersion,
        cuadernilloVersion: 1,
        puntajeMaximo: 10,
        subtotal: { puntos: 5, puntajeMaximo: 5 },
        items: [
          {
            ejercicioId: ex1aId,
            ejercicio: '1a',
            estado: 'PENDIENTE',
            motivo: 'El paso intermedio presenta lectura dudosa y requiere revisión docente.',
            resultadoEsperado: archivedStep7,
            resultadoLeido: null,
            puntajeMaximo: 5,
            puntos: null,
            evidencia: { pagina: 1, paso: 2, ejercicio: '1a' },
          },
          {
            ejercicioId: ex1bId,
            ejercicio: '1b',
            estado: 'CORRECTO',
            motivo: longControlMotivo,
            resultadoEsperado: 'y = 7',
            resultadoLeido: 'y = 7',
            puntajeMaximo: 5,
            puntos: 5,
            evidencia: { pagina: 1, paso: 1, ejercicio: '1b' },
          },
        ],
      },
      puntajeEstimado: null,
      puntajeMaximo: 10,
      incidencia: [
        {
          codigo: 'LECTURA_DUDOSA',
          mensaje: 'Algunos pasos requieren revisión por lectura dudosa.',
          reintentable: false,
        },
      ],
      informeDisponible: true,
    };

    const booklets = new Map<string, BookletRecord>([
      [bookletId, { summary: bookletSummary, detail: bookletDetail }],
    ]);
    record.exams.set(examId, { summary: examSummary, detail: examDetail, booklets });

    return {
      sectionId: section.id,
      examId,
      bookletId,
      controlMotivoClosing,
    };
  }

  completeExamReference(sectionId: string, examId: string): void {
    const exam = this.sections.get(sectionId)?.exams.get(examId);
    if (!exam) {
      throw new Error(`Exam ${examId} not found in section ${sectionId}`);
    }
    const version = this.nextReferenceVersion();
    const timestamp = this.nextTimestamp();
    exam.summary = {
      ...exam.summary,
      estadoReferencia: 'LISTA',
      actualizadoEn: timestamp,
    };
    exam.detail = {
      ...exam.detail,
      estadoReferencia: 'LISTA',
      actualizadoEn: timestamp,
      referenciaVersion: version,
      referencia: buildInitialCalculusReference(),
    };
  }

  completeBookletEvaluation(sectionId: string, examId: string, bookletId: string): void {
    const exam = this.sections.get(sectionId)?.exams.get(examId);
    const booklet = exam?.booklets.get(bookletId);
    if (!exam || !booklet) {
      throw new Error(`Booklet ${bookletId} not found`);
    }
    const referenceVersion = exam.detail.referenciaVersion ?? this.nextReferenceVersion();
    const items = exam.detail.referencia.map((exercise, index) => {
      const maxPoints = exercise.criterioResultado?.puntajeMaximo ?? 0;
      const isIncorrect = index === exam.detail.referencia.length - 1;
      const earned = isIncorrect ? 0 : maxPoints;
      return {
        ejercicioId: exercise.ejercicioId,
        ejercicio: exercise.ejercicio,
        estado: isIncorrect ? ('INCORRECTO' as const) : ('CORRECTO' as const),
        motivo: isIncorrect
          ? 'El signo del término independiente difiere del resultado esperado.'
          : 'El resultado coincide con la referencia.',
        resultadoEsperado: exercise.criterioResultado?.resultadoEsperado ?? null,
        resultadoLeido: isIncorrect ? 'a = 5, b = 16' : (exercise.criterioResultado?.resultadoEsperado ?? null),
        puntajeMaximo: maxPoints,
        puntos: earned,
        evidencia: { pagina: Math.min(3, Math.floor(index / 3) + 1), paso: 1 },
      };
    });
    const earnedTotal =
      Math.round(items.reduce((sum, item) => sum + (item.puntos ?? 0) * 100, 0)) / 100;
    const maxTotal = exam.detail.puntajeMaximo ?? 21;
    const timestamp = this.nextTimestamp();

    booklet.summary = {
      ...booklet.summary,
      estado: 'LISTO',
      actualizadoEn: timestamp,
      puedeEliminar: true,
    };
    booklet.detail = {
      ...booklet.detail,
      estado: 'LISTO',
      actualizadoEn: timestamp,
      puedeCorregir: true,
      puedeEliminar: true,
      puntajeEstimado: earnedTotal,
      puntajeMaximo: maxTotal,
      informeDisponible: true,
      valoracionPorResultado: {
        referenciaVersion: referenceVersion,
        cuadernilloVersion: booklet.detail.version,
        puntajeMaximo: maxTotal,
        items,
        subtotal: { puntos: earnedTotal, puntajeMaximo: maxTotal },
      },
      referenciaComparada: {
        referenciaVersion: referenceVersion,
        cuadernilloVersion: booklet.detail.version,
        ejercicios: exam.detail.referencia,
      },
      observaciones: [
        {
          ejercicio: '5',
          pagina: 3,
          paso: 1,
          categoria: 'ERROR_SUSTENTADO',
          detalle: 'Revisar despeje del sistema lineal en la condición de frontera x = 3.',
        },
      ],
    };
  }

  async attach(page: Page): Promise<void> {
    await page.route('**/api/**', async (route) => {
      await this.handleRoute(route);
    });
  }

  private nextId(): string {
    this.sequence += 1;
    return createUuid(this.sequence);
  }

  private nextReferenceVersion(): string {
    this.versionCounter += 1;
    return this.versionCounter.toString(16).padStart(64, 'a');
  }

  private nextTimestamp(): string {
    this.versionCounter += 1;
    const seconds = (this.versionCounter % 50) + 10;
    return `2026-12-28T18:10:${seconds.toString().padStart(2, '0')}.000Z`;
  }

  private getOrCreateRubric(code: string, name: string): RubricaAsignaturaFase1 {
    const existing = this.rubricsBySubject.get(code);
    if (existing) {
      return existing;
    }
    const created: RubricaAsignaturaFase1 = {
      docenteMateriaId: TEACHER_SUBJECT_ID,
      materia: { codigo: code, nombre: name },
      confirmada: false,
      confirmadaEn: null,
      rubricaHash: null,
      criterios: buildDefaultRubricCriteria(),
    };
    this.rubricsBySubject.set(code, created);
    return created;
  }

  private getOrCreateSection(payload: AltaParalelo): ParaleloResumenDto {
    for (const record of this.sections.values()) {
      if (
        record.summary.materia.codigo === payload.materia.codigo &&
        record.summary.designacion === payload.designacion
      ) {
        return record.summary;
      }
    }
    const id = this.nextId();
    const summary: ParaleloResumenDto = {
      id,
      designacion: payload.designacion,
      materia: payload.materia,
      semestre: { periodo: '2-2026' },
    };
    this.getOrCreateRubric(payload.materia.codigo, payload.materia.nombre);
    this.sections.set(id, {
      summary,
      elements: [],
      roster: [],
      exams: new Map<string, ExamRecord>(),
    });
    return summary;
  }

  private buildRubricImpact(section: SectionRecord): VistaPreviaImpactoRubricaFase1 {
    const affected = [];
    for (const record of this.sections.values()) {
      if (record.summary.materia.codigo !== section.summary.materia.codigo) {
        continue;
      }
      for (const exam of record.exams.values()) {
        if (exam.detail.estadoCiclo !== 'CERRADO') {
          affected.push({
            examenId: exam.detail.id,
            titulo: exam.detail.titulo,
            paraleloId: record.summary.id,
            designacion: record.summary.designacion,
            estadoCiclo: exam.detail.estadoCiclo ?? ('ABIERTO' as const),
            puntajeTotal: exam.detail.puntajeMaximo,
          });
        }
      }
    }
    return {
      impactoHash: 'b'.repeat(64),
      tipoCambio: 'RUBRICA_ASIGNATURA',
      docenteMateriaId: TEACHER_SUBJECT_ID,
      materia: section.summary.materia,
      semestreVigente: { id: ACTIVE_SEMESTER_ID, periodo: '2-2026' },
      afectados: affected,
      excluidosCerrados: [],
    };
  }

  private async fulfillJson(route: Route, status: number, body: unknown): Promise<void> {
    await route.fulfill({
      status,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(body),
    });
  }

  private async handleRoute(route: Route): Promise<void> {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const path = url.pathname;

    if (path === '/api/health' && method === 'GET') {
      await this.fulfillJson(route, 200, { status: 'ok' });
      return;
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      if (this.failNextLogout) {
        this.failNextLogout = false;
        await route.abort('failed');
        return;
      }
      if (!this.authenticated) {
        await this.fulfillJson(route, 401, {
          statusCode: 401,
          message: 'Autenticacion docente requerida.',
        });
        return;
      }
      this.authenticated = false;
      await route.fulfill({ status: 204, body: '' });
      return;
    }

    if (!this.authenticated) {
      await this.fulfillJson(route, 401, {
        statusCode: 401,
        message: 'Autenticacion docente requerida.',
      });
      return;
    }

    if (path === '/api/semestres' && method === 'GET') {
      await this.fulfillJson(route, 200, this.semesters);
      return;
    }

    if (path === '/api/paralelos' && method === 'GET') {
      const list = Array.from(this.sections.values(), (entry) => entry.summary);
      await this.fulfillJson(route, 200, list);
      return;
    }

    if (path === '/api/paralelos' && method === 'POST') {
      const body = request.postDataJSON() as AltaParalelo;
      const created = this.getOrCreateSection(body);
      await this.fulfillJson(route, 201, created);
      return;
    }

    const sectionMatch = /^\/api\/paralelos\/([^/]+)(?:\/(.*))?$/u.exec(path);
    if (!sectionMatch) {
      await this.fulfillJson(route, 404, { statusCode: 404, message: 'No encontrado.' });
      return;
    }

    const sectionId = sectionMatch[1]!;
    const subPath = sectionMatch[2] ?? '';
    const section = this.sections.get(sectionId);
    if (!section) {
      const notFound: ErrorFase1 = {
        statusCode: 404,
        codigo: 'RECURSO_NO_ENCONTRADO',
        message: 'Paralelo no encontrado.',
      };
      await this.fulfillJson(route, 404, notFound);
      return;
    }

    if (subPath === '' && method === 'GET') {
      await this.fulfillJson(route, 200, section.summary);
      return;
    }

    if (subPath === 'elementos' && method === 'GET') {
      await this.fulfillJson(route, 200, section.elements);
      return;
    }

    if (subPath === 'elementos' && method === 'POST') {
      if (section.elements.length >= 4) {
        const conflict: ErrorFase1 = {
          statusCode: 409,
          codigo: 'CONFLICTO_ACADEMICO',
          message: 'El paralelo ya tiene el maximo de 4 elementos.',
        };
        await this.fulfillJson(route, 409, conflict);
        return;
      }
      const payload = request.postDataJSON() as AltaElemento;
      const element: ElementoFase1 = { id: this.nextId(), nombre: payload.nombre.trim() };
      section.elements.push(element);
      await this.fulfillJson(route, 201, element);
      return;
    }

    const deleteElementMatch = /^elementos\/([^/]+)$/u.exec(subPath);
    if (deleteElementMatch && method === 'DELETE') {
      const elementId = deleteElementMatch[1]!;
      const usedByExam = Array.from(section.exams.values()).some(
        (exam) => exam.detail.elementoId === elementId,
      );
      if (usedByExam) {
        const conflict: ErrorFase1 = {
          statusCode: 409,
          codigo: 'CONFLICTO_ACADEMICO',
          message: 'No se puede retirar un elemento asociado a un examen.',
        };
        await this.fulfillJson(route, 409, conflict);
        return;
      }
      const idx = section.elements.findIndex((item) => item.id === elementId);
      if (idx >= 0) {
        section.elements.splice(idx, 1);
      }
      await route.fulfill({ status: 204, body: '' });
      return;
    }

    if (subPath === 'rubrica' && method === 'GET') {
      const rubric = this.getOrCreateRubric(
        section.summary.materia.codigo,
        section.summary.materia.nombre,
      );
      await this.fulfillJson(route, 200, rubric);
      return;
    }

    if (subPath === 'rubrica/historial' && method === 'GET') {
      await this.fulfillJson(route, 200, this.historyBySubject.get(section.summary.materia.codigo) ?? []);
      return;
    }

    if (subPath === 'rubrica/impacto' && method === 'GET') {
      await this.fulfillJson(route, 200, this.buildRubricImpact(section));
      return;
    }

    if (subPath === 'rubrica' && method === 'PUT') {
      const payload = request.postDataJSON() as GuardarRubricaAsignatura;
      const code = section.summary.materia.codigo;
      const prior = this.rubricsBySubject.get(code);
      if (prior?.confirmada) {
        this.historyBySubject.set(code, [prior, ...(this.historyBySubject.get(code) ?? [])]);
      }
      const updatedRubric: RubricaAsignaturaFase1 = {
        docenteMateriaId: TEACHER_SUBJECT_ID,
        materia: section.summary.materia,
        confirmada: true,
        confirmadaEn: this.nextTimestamp(),
        rubricaHash: (this.historyBySubject.get(code)?.length ?? 0).toString(16).padStart(64, 'c'),
        criterios: payload.criterios.map((item, idx) => ({
          id: item.id ?? this.nextId(),
          grupoCodigo: item.grupoCodigo,
          orden: idx + 1,
          nombre: item.nombre,
          descripcion: item.descripcion,
          activo: item.activo,
        })),
      };
      this.rubricsBySubject.set(section.summary.materia.codigo, updatedRubric);
      const outcome: ResultadoGuardarRubricaFase1 = {
        rubrica: updatedRubric,
        impacto: this.buildRubricImpact(section),
      };
      await this.fulfillJson(route, 200, outcome);
      return;
    }

    if (subPath === 'nomina' && method === 'GET') {
      await this.fulfillJson(route, 200, section.roster);
      return;
    }

    if (subPath === 'nomina/importaciones' && method === 'POST') {
      if (this.nextRosterErrors) {
        const errors = this.nextRosterErrors;
        this.nextRosterErrors = null;
        const rejected: ErrorFase1 = {
          statusCode: 422,
          codigo: 'NOMINA_INVALIDA',
          message: 'La nomina contiene filas invalidas y no se aplicaron cambios.',
          filas: errors,
        };
        await this.fulfillJson(route, 422, rejected);
        return;
      }
      const rawBody = request.postDataBuffer()?.toString('utf8') ?? '';
      const csvMatches = Array.from(
        rawBody.matchAll(/"?([^"\r\n,]+)"?,([a-zA-Z0-9._%+-]+@ucb\.edu\.bo)/gu),
      );
      let createdCount = 0;
      let existingCount = 0;
      const incoming =
        csvMatches.length > 0
          ? csvMatches.map((match) => [match[1]!.trim(), match[2]!.trim().toLowerCase()] as const)
          : section.roster.map((entry) => [entry.nombre, entry.correo] as const);

      for (const [name, email] of incoming) {
        if (name.toLowerCase() === 'nombre') {
          continue;
        }
        const already = section.roster.some((row) => row.correo.toLowerCase() === email);
        if (already) {
          existingCount += 1;
        } else {
          section.roster.push({ id: this.nextId(), nombre: name, correo: email });
          createdCount += 1;
        }
      }
      const result: ResultadoImportacion = {
        creadas: createdCount,
        existentes: existingCount,
      };
      await this.fulfillJson(route, 200, result);
      return;
    }

    if (subPath === 'examenes' && method === 'GET') {
      const summaries = Array.from(section.exams.values(), (entry) => entry.summary);
      await this.fulfillJson(route, 200, summaries);
      return;
    }

    if (subPath === 'examenes' && method === 'POST') {
      const raw = request.postDataBuffer()?.toString('utf8') ?? '';
      const extractField = (fieldName: string): string => {
        const pattern = new RegExp(`name="${fieldName}"\\r?\\n\\r?\\n([^\\r\\n]+)`, 'u');
        return pattern.exec(raw)?.[1]?.trim() ?? '';
      };
      const elementId = extractField('elementoId') || section.elements[0]?.id || this.nextId();
      const title = extractField('titulo') || 'Primer Parcial Cálculo I';
      const maxScoreRaw = extractField('puntajeMaximo');
      const maxScore = maxScoreRaw ? Number(maxScoreRaw) : null;
      const examId = this.nextId();
      const holdProcessing = this.holdNextExamInProcessing;
      this.holdNextExamInProcessing = false;
      const status = holdProcessing ? 'PROCESANDO' : 'LISTA';
      const refVersion = holdProcessing ? null : this.nextReferenceVersion();

      const summary: ExamenFase1 = {
        id: examId,
        elementoId: elementId,
        titulo: title,
        puntajeMaximo: maxScore,
        estadoReferencia: status,
        estadoCiclo: 'ABIERTO',
        actualizadoEn: DEFAULT_TIMESTAMP,
      };
      const detail: DetalleExamenFase1 = {
        ...summary,
        referenciaVersion: refVersion,
        referencia: holdProcessing ? [] : buildInitialCalculusReference(),
        incidencia: [],
      };
      section.exams.set(examId, {
        summary,
        detail,
        booklets: new Map<string, BookletRecord>(),
      });
      await route.fulfill({
        status: 202,
        contentType: 'application/json; charset=utf-8',
        headers: { Location: `/api/paralelos/${sectionId}/examenes/${examId}` },
        body: JSON.stringify(summary),
      });
      return;
    }

    const examMatch = /^examenes\/([^/]+)(?:\/(.*))?$/u.exec(subPath);
    if (!examMatch) {
      await this.fulfillJson(route, 404, { statusCode: 404, message: 'No encontrado.' });
      return;
    }

    const examId = examMatch[1]!;
    const examSubPath = examMatch[2] ?? '';
    const exam = section.exams.get(examId);
    if (!exam) {
      await this.fulfillJson(route, 404, {
        statusCode: 404,
        codigo: 'RECURSO_NO_ENCONTRADO',
        message: 'Examen no encontrado.',
      });
      return;
    }

    if (examSubPath === '' && method === 'GET') {
      await this.fulfillJson(route, 200, exam.detail);
      return;
    }

    if (examSubPath === 'enunciado' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/pdf',
        body: createMinimalPdfBuffer(exam.detail.titulo),
      });
      return;
    }

    if (examSubPath === 'eventos' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        headers: { 'Cache-Control': 'no-cache' },
        body: ': connected\n\n',
      });
      return;
    }

    if (examSubPath === 'impacto-ponderacion' && method === 'GET') {
      const impact: VistaPreviaImpactoPonderacionFase1 = {
        tipoCambio: 'PONDERACION_EXAMEN',
        docenteMateriaId: TEACHER_SUBJECT_ID,
        materia: section.summary.materia,
        semestreVigente: { id: ACTIVE_SEMESTER_ID, periodo: '2-2026' },
        afectados: [
          {
            examenId: exam.detail.id,
            titulo: exam.detail.titulo,
            paraleloId: section.summary.id,
            designacion: section.summary.designacion,
            estadoCiclo: exam.detail.estadoCiclo ?? 'ABIERTO',
            puntajeTotal: exam.detail.puntajeMaximo,
          },
        ],
        excluidosCerrados: [],
      };
      await this.fulfillJson(route, 200, impact);
      return;
    }

    if (examSubPath === 'referencia/confirmaciones' && method === 'POST') {
      const payload = request.postDataJSON() as ConfirmacionReferencia;
      const newVersion = this.nextReferenceVersion();
      const timestamp = this.nextTimestamp();
      exam.detail = {
        ...exam.detail,
        actualizadoEn: timestamp,
        referenciaVersion: newVersion,
        referencia: exam.detail.referencia.map((item) =>
          item.ejercicioId === payload.ejercicioId
            ? {
                ...item,
                pasos: payload.pasos,
                criterioResultado: payload.criterioResultado ?? null,
              }
            : item,
        ),
      };
      await this.fulfillJson(route, 201, exam.detail);
      return;
    }

    if (examSubPath === 'cuadernillos' && method === 'GET') {
      const summaries = Array.from(exam.booklets.values(), (entry) => entry.summary);
      await this.fulfillJson(route, 200, summaries);
      return;
    }

    if (examSubPath === 'cuadernillos' && method === 'POST') {
      const raw = request.postDataBuffer()?.toString('utf8') ?? '';
      const enrollmentMatch = /name="inscripcionId"\r?\n\r?\n([^\r\n]+)/u.exec(raw);
      const enrollmentId = enrollmentMatch?.[1]?.trim() ?? section.roster[0]?.id ?? this.nextId();
      const pageCount = Math.max(1, Array.from(raw.matchAll(/name="paginas"/gu)).length);
      const bookletId = this.nextId();
      const rubric = this.getOrCreateRubric(
        section.summary.materia.codigo,
        section.summary.materia.nombre,
      );
      const initialState = rubric.confirmada ? 'LISTO' : 'ESPERA_RUBRICA';
      const timestamp = this.nextTimestamp();

      const summary: CuadernilloFase1 = {
        id: bookletId,
        inscripcionId: enrollmentId,
        version: 1,
        estado: initialState,
        actualizadoEn: timestamp,
        puedeEliminar: initialState === 'LISTO',
      };
      const detail: DetalleCuadernilloFase1 = {
        id: bookletId,
        inscripcionId: enrollmentId,
        version: 1,
        estado: initialState,
        actualizadoEn: timestamp,
        puedeCorregir: false,
        puedeEliminar: false,
        hojasCompletas: true,
        valoracionPorResultado: null,
        paginas: Array.from({ length: pageCount }, (_, index) => ({
          numero: index + 1,
          tipo: 'image/png' as const,
        })),
        transcripcion: [
          {
            pasoId: this.nextId(),
            ejercicioId: exam.detail.referencia[0]?.ejercicioId ?? null,
            ejercicio: '1',
            pagina: 1,
            paso: 1,
            latex: '(f \\circ g)(x) = \\frac{2x^2+6x+5}{(x+1)(x+2)}',
            lectura: 'LEGIBLE',
          },
          {
            pasoId: this.nextId(),
            ejercicioId: exam.detail.referencia[4]?.ejercicioId ?? null,
            ejercicio: '3c',
            pagina: 2,
            paso: 1,
            latex:
              '\\begin{array}{l|l} -3x^2+x-1 & 3x^2+0x-2 \\\\ \\underline{-3x^2+0x+2} & 1 \\\\ \\quad \\quad x+1 & \\end{array}',
            lectura: 'LEGIBLE',
          },
          {
            pasoId: this.nextId(),
            ejercicioId: exam.detail.referencia[6]?.ejercicioId ?? null,
            ejercicio: '5',
            pagina: 3,
            paso: 1,
            latex: '\\textcircled{1} F(x)=ax+b \\quad \\lim_{t \\to 20^-} f(t)',
            lectura: 'LEGIBLE',
          },
        ],
        observaciones: [],
        referenciaComparada: null,
        puntajeEstimado: null,
        puntajeMaximo: exam.detail.puntajeMaximo,
        incidencia: [],
        informeDisponible: false,
      };
      exam.booklets.set(bookletId, { summary, detail });
      if (rubric.confirmada) {
        this.completeBookletEvaluation(sectionId, examId, bookletId);
      }
      const created = exam.booklets.get(bookletId)!;
      await route.fulfill({
        status: 202,
        contentType: 'application/json; charset=utf-8',
        headers: {
          Location: `/api/paralelos/${sectionId}/examenes/${examId}/cuadernillos/${bookletId}`,
        },
        body: JSON.stringify(created.summary),
      });
      return;
    }

    const bookletMatch = /^cuadernillos\/([^/]+)(?:\/(.*))?$/u.exec(examSubPath);
    if (!bookletMatch) {
      await this.fulfillJson(route, 404, { statusCode: 404, message: 'No encontrado.' });
      return;
    }

    const bookletId = bookletMatch[1]!;
    const bookletAction = bookletMatch[2] ?? '';
    const booklet = exam.booklets.get(bookletId);
    if (!booklet) {
      await this.fulfillJson(route, 404, {
        statusCode: 404,
        codigo: 'RECURSO_NO_ENCONTRADO',
        message: 'Resolución no encontrada.',
      });
      return;
    }

    if (bookletAction === '' && method === 'DELETE') {
      this.deleteBookletRequestsCount += 1;
      exam.booklets.delete(bookletId);
      await route.fulfill({ status: 204, body: '' });
      return;
    }

    if (bookletAction === '' && method === 'GET') {
      await this.fulfillJson(route, 200, booklet.detail);
      return;
    }

    if (bookletAction === 'informe' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/pdf',
        headers: {
          'Content-Disposition': `attachment; filename="informe-cuadernillo-${bookletId}-v1.pdf"`,
        },
        body: createMinimalPdfBuffer(`Informe ${bookletId}`),
      });
      return;
    }

    const pagePhotoMatch = /^paginas\/(\d+)$/u.exec(bookletAction);
    if (pagePhotoMatch && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: createSolidPngBuffer(240, 480, 245),
      });
      return;
    }

    if (bookletAction === 'correcciones' && method === 'POST') {
      const payload = request.postDataJSON() as CorreccionLectura;
      this.lastReadingCorrectionPayload = payload;
      const timestamp = this.nextTimestamp();
      const targetStep = payload.lectura
        ? booklet.detail.transcripcion.find((s) => s.pasoId === payload.lectura!.pasoId)
        : undefined;
      const updatedTranscription = booklet.detail.transcripcion.map((step) =>
        payload.lectura && step.pasoId === payload.lectura.pasoId
          ? {
              ...step,
              latexOriginal: step.corregido ? step.latexOriginal : step.latex,
              latex: payload.lectura.latex,
              lectura: 'LEGIBLE' as const,
              corregido: true,
            }
          : step,
      );
      const currentAssessment = booklet.detail.valoracionPorResultado;
      const updatedItems = currentAssessment
        ? currentAssessment.items.map((item) => {
            const revalidated = targetStep?.ejercicioId === item.ejercicioId;
            const points =
              payload.puntaje?.ejercicioId === item.ejercicioId
                ? payload.puntaje.puntos
                : undefined;
            if (!revalidated && points === undefined) return item;
            const reviewed = points !== undefined || item.revisadoPorDocente;
            return {
              ...item,
              estado: revalidated ? ('CORRECTO' as const) : item.estado,
              puntos: points ?? (reviewed ? item.puntos : item.puntajeMaximo),
              revisadoPorDocente: reviewed,
              motivo: reviewed
                ? 'Puntaje asignado por el docente.'
                : 'Revalidación selectiva completada sobre la rama editada.',
              resultadoLeido: reviewed ? null : (payload.lectura?.latex ?? null),
              comentarioDocente: points !== undefined && payload.puntaje?.comentarioDocente !== undefined
                ? payload.puntaje.comentarioDocente.trim() || undefined
                : item.comentarioDocente,
            };
          })
        : [];
      const allScored =
        updatedItems.length > 0 && updatedItems.every((item) => item.puntos !== null);
      const newTotal =
        Math.round(updatedItems.reduce((sum, item) => sum + (item.puntos ?? 0) * 100, 0)) / 100;
      const remainingDoubtful = updatedTranscription.some((step) => step.lectura === 'DUDOSA');

      booklet.detail = {
        ...booklet.detail,
        actualizadoEn: timestamp,
        transcripcion: updatedTranscription,
        observaciones: booklet.detail.observaciones.filter(
          (observation) =>
            !targetStep ||
            observation.ejercicio !== targetStep.ejercicio ||
            observation.pagina !== targetStep.pagina ||
            observation.paso !== targetStep.paso,
        ),
        incidencia: remainingDoubtful ? booklet.detail.incidencia : [],
        puntajeEstimado: currentAssessment && allScored ? newTotal : null,
        valoracionPorResultado: currentAssessment
          ? {
              ...currentAssessment,
              items: updatedItems,
              subtotal: {
                puntos: newTotal,
                puntajeMaximo: currentAssessment.puntajeMaximo ?? 21,
              },
            }
          : null,
      };
      await this.fulfillJson(route, 202, {
        ...booklet.summary,
        actualizadoEn: timestamp,
        estado: targetStep?.ejercicioId ? 'COMPARANDO' : 'GENERANDO_PDF',
      });
      return;
    }

    await this.fulfillJson(route, 404, { statusCode: 404, message: 'Ruta no simulada.' });
  }
}
