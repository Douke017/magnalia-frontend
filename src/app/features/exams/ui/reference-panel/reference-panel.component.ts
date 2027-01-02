import { NgTemplateOutlet } from '@angular/common';
import {
  DOCUMENT,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  computed,
  ElementRef,
  Injector,
  afterNextRender,
  viewChild,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ExamsApiService } from '../../data-access/exams-api.service';
import { filter, finalize, takeUntil, type Subscription } from 'rxjs';
import { AuthSessionStore } from '../../../../core/auth/auth-session.store';
import { readHttpError } from '../../../../core/http/http-error.util';
import { MathExpressionComponent } from '../../../../shared/ui/math-expression/math-expression.component';
import { ExerciseFilterComponent } from '../exercise-filter.component';
import { EXAM_LIMITS, formatPoints, generateIdempotencyKey } from '../../data-access/exams-contract.types';
import type {
  Phase1ExamDetail,
  ReferenceExercise,
  ResultCriterion,
} from '../../data-access/exams-contract.types';
import {
  REFERENCE_CONFIRMATION,
  type ExamScope,
} from '../../data-access/reference-iteration.ports';
import { exerciseDisplayLabel } from '../exercise-key';

interface ExerciseEntry {
  readonly anchor: string;
  readonly label: string;
  readonly exercise: ReferenceExercise;
  readonly scoreable: boolean;
}

interface ExerciseDraft {
  readonly baseVersion: string;
  readonly scope: ExamScope;
  readonly entry: ExerciseEntry;
}

function formatMaximumDraft(criterion?: ResultCriterion | null): string {
  return (
    criterion?.puntajeMaximo?.toLocaleString('en-US', {
      useGrouping: false,
      maximumSignificantDigits: 17,
    }) ?? ''
  );
}

function parseCriterionMaximum(text: string): number | null | undefined {
  const value = text.trim();
  if (!value) return null;
  if (!/^\d+(?:[.,]\d{1,2})?$/u.test(value)) return undefined;
  const maximum = Number(value.replace(',', '.'));
  return maximum > 0 && maximum <= EXAM_LIMITS.MAX_ALLOWED_SCORE ? maximum : undefined;
}

const MAX_EXPECTED_RESULT_LENGTH = 512;

function explicitExpectedResult(exercise: ReferenceExercise): string | null {
  const existing = exercise.criterioResultado?.resultadoEsperado?.trim() ?? '';
  if (!existing || existing.length > MAX_EXPECTED_RESULT_LENGTH) {
    return null;
  }
  return existing;
}

function parseExpectedResult(text: string): string | null {
  const value = text.trim();
  if (!value || value.length > MAX_EXPECTED_RESULT_LENGTH) {
    return null;
  }
  return value;
}

@Component({
  selector: 'app-reference-panel',
  imports: [NgTemplateOutlet, MathExpressionComponent, ExerciseFilterComponent],
  templateUrl: './reference-panel.component.html',
  styleUrl: './reference-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReferencePanelComponent {
  readonly exam = input.required<Phase1ExamDetail>();
  readonly scope = input.required<ExamScope>();
  readonly openStatement = output<void>();
  readonly currentExam = output<Phase1ExamDetail>();
  private readonly api = inject(ExamsApiService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private impactRequest?: Subscription;
  protected readonly impact = signal<{ message: string; allowed: boolean; retry: boolean } | null>(null);
  private readonly confirmation = inject(REFERENCE_CONFIRMATION, { optional: true });
  private readonly auth = inject(AuthSessionStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly maximumInput = viewChild<ElementRef<HTMLInputElement>>('maximumInput');
  private readonly expectedInput = viewChild<ElementRef<HTMLTextAreaElement>>('expectedInput');
  private attempt: { fingerprint: string; key: string } | undefined;

  private readonly logout$ = toObservable(this.auth.hideAcademicContent).pipe(filter(Boolean));

  protected readonly draft = signal<ExerciseDraft | null>(null);
  protected readonly expectedDraft = signal('');
  protected readonly editingExpected = signal(false);
  protected readonly maximumDraft = signal('');
  protected readonly maximumError = computed(
    () => parseCriterionMaximum(this.maximumDraft()) === undefined,
  );
  protected readonly expectedError = computed(() => {
    const editing = this.draft();
    if (!editing) return false;
    return parseExpectedResult(this.expectedDraft()) === null;
  });
  protected readonly expectedPreview = computed(() => this.expectedDraft().trim());
  protected readonly criterionConflict = signal(false);
  protected readonly saving = signal(false);
  protected readonly message = signal('');
  protected readonly confirmed = signal(false);
  protected readonly confirmedAllWeights = signal(false);
  protected readonly available = this.confirmation !== null;
  protected readonly entries = computed<readonly ExerciseEntry[]>(() => {
    const reference = this.exam().referencia;
    const parentKeys = new Set(reference.map(({ clavePadre }) => clavePadre));
    return reference.map((exercise) => ({
      anchor: 'ejercicio-' + exercise.ejercicioId,
      label: exerciseDisplayLabel(exercise.ejercicio),
      exercise,
      scoreable: !parentKeys.has(exercise.claveEjercicio),
    }));
  });
  protected readonly scoreableEntries = computed(() =>
    this.entries().filter((entry) => entry.scoreable),
  );
  protected readonly missingWeightEntries = computed(() =>
    this.scoreableEntries().filter(
      (entry) => entry.exercise.criterioResultado?.puntajeMaximo == null,
    ),
  );
  protected readonly assignedWeightCount = computed(
    () => this.scoreableEntries().length - this.missingWeightEntries().length,
  );
  protected readonly hasNextMissingWeight = computed(() => {
    const editingId = this.draft()?.entry.exercise.ejercicioId;
    if (!editingId) return false;
    return this.missingWeightEntries().some((entry) => entry.exercise.ejercicioId !== editingId);
  });
  protected readonly assignedWeightTotal = computed(() => {
    const sumCents = this.scoreableEntries().reduce(
      (total, entry) =>
        total +
        Math.round((entry.exercise.criterioResultado?.puntajeMaximo ?? 0) * 100),
      0,
    );
    return sumCents / 100;
  });
  protected readonly weightSumMismatch = computed(() => {
    const examMax = this.exam().puntajeMaximo;
    return (
      examMax !== null &&
      this.scoreableEntries().length > 0 &&
      this.missingWeightEntries().length === 0 &&
      Math.round(this.assignedWeightTotal() * 100) !== Math.round(examMax * 100)
    );
  });

  protected readonly format = formatPoints;
  protected readonly chosen = signal<string | null>(null);
  protected readonly options = computed(() =>
    this.entries().map(({anchor, label}) => ({key: anchor, label})),
  );
  protected readonly selected = computed(() => {
    const key = this.draft()?.entry.anchor ?? this.chosen();
    return this.entries().find(entry => entry.anchor === key) ?? this.entries()[0];
  });

  protected readonly projectedTotal = computed(() => {
    const draft = this.draft();
    const latest = this.latestEntry();
    if (!draft || !latest || this.conflicting()) return this.assignedWeightTotal();
    const value = parseCriterionMaximum(this.maximumDraft());
    if (value === undefined) return this.assignedWeightTotal();
    const current = latest.exercise.criterioResultado?.puntajeMaximo ?? 0;
    return (Math.round(this.assignedWeightTotal() * 100) - Math.round(current * 100) +
      Math.round((value ?? 0) * 100)) / 100;
  });

  protected readonly conflicting = computed(() => {
    const draft = this.draft();
    return !!draft && (draft.baseVersion !== this.exam().referenciaVersion ||
      draft.scope.examId !== this.scope().examId || draft.scope.sectionId !== this.scope().sectionId ||
      draft.scope.examId !== this.exam().id);
  });

  protected readonly latestEntry = computed(() => {
    const id = this.draft()?.entry.exercise.ejercicioId;
    return this.entries().find((entry) => entry.exercise.ejercicioId === id);
  });

  protected expectedResultFor(entry: ExerciseEntry): string | null {
    return explicitExpectedResult(entry.exercise);
  }

  protected readingEntry(entry: ExerciseEntry): boolean {
    const draft = this.draft();
    if (!draft) return false;
    return (this.conflicting() ? this.latestEntry()?.anchor : draft.entry.anchor) === entry.anchor;
  }

  protected loadImpact(): void {
    const { sectionId, examId } = this.scope();
    const draft = this.draft();
    this.impactRequest?.unsubscribe();
    this.impact.set(null);
    if (!draft || this.auth.hideAcademicContent()) return;
    const current = () => this.draft() === draft && this.scope().sectionId === sectionId &&
      this.scope().examId === examId && this.exam().id === examId && !this.auth.hideAcademicContent();
    this.impactRequest = this.api.previewWeightImpact(sectionId, examId)
      .pipe(takeUntil(this.logout$), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (!current()) return;
          const [item] = result.afectados;
          const term = result.semestreVigente;
          if (!term || result.afectados.length !== 1 || !item || item.examenId !== examId ||
              item.paraleloId !== sectionId || item.estadoCiclo === 'CERRADO' ||
              result.excluidosCerrados.length > 0) {
            this.impact.set({ allowed: false, retry: true,
              message: 'El enunciado está cerrado, fuera del semestre vigente o no coincide con la selección.' });
            return;
          }
          this.impact.set({ allowed: true, retry: false,
            message: `${result.materia.nombre} · ${term.periodo} · Paralelo ${item.designacion}. El cambio de ponderación o solución afecta solo a «${item.titulo}».` });
        },
        error: () => {
          if (current()) this.impact.set({ allowed: false, retry: true,
            message: 'No se pudo verificar el alcance. Conservamos el borrador.' });
        },
      });
  }

  protected editWeight(entry: ExerciseEntry): void {
    const version = this.exam().referenciaVersion;
    if (!version || !entry.scoreable || this.draft()) return;
    this.confirmed.set(false);
    this.confirmedAllWeights.set(false);
    this.message.set('');
    this.attempt = undefined;
    this.expectedDraft.set(entry.exercise.criterioResultado?.resultadoEsperado?.trim() ?? '');
    this.editingExpected.set(explicitExpectedResult(entry.exercise) === null);
    this.maximumDraft.set(formatMaximumDraft(entry.exercise.criterioResultado));
    this.criterionConflict.set(false);
    this.chosen.set(entry.anchor);
    this.draft.set({ entry, baseVersion: version, scope: this.scope() });
    this.loadImpact();
    this.focusEditorInput();
  }

  private focusEditorInput(): void {
    afterNextRender(
      () => {
        const element = this.editingExpected()
          ? (this.expectedInput()?.nativeElement ?? this.maximumInput()?.nativeElement)
          : this.maximumInput()?.nativeElement;
        if (element) {
          element.scrollIntoView?.({ block: 'center' });
          element.focus();
        }
      },
      { injector: this.injector },
    );
  }

  protected enableExpectedEdit(): void {
    this.editingExpected.set(true);
    this.focusEditorInput();
  }

  protected updateExpected(value: string): void {
    this.expectedDraft.set(value);
  }

  protected cancel(): void {
    const anchor = this.draft()?.entry.anchor;
    this.impactRequest?.unsubscribe();
    this.impact.set(null);
    this.draft.set(null);
    this.editingExpected.set(false);
    this.attempt = undefined;
    this.message.set('');
    if (anchor) this.focusEditButton(anchor);
  }

  private focusEditButton(anchor: string): void {
    afterNextRender(
      () => {
        const article = this.document.getElementById(anchor);
        const target =
          article?.querySelector<HTMLButtonElement>('.exercise-header button') ??
          this.document.getElementById('solucion-referencia');
        target?.focus();
      },
      { injector: this.injector },
    );
  }

  protected keepDraftOnLatest(): void {
    const draft = this.draft();
    const entry = this.latestEntry();
    const baseVersion = this.exam().referenciaVersion;
    if (!draft || !entry || !baseVersion || !this.conflicting() || this.saving()) return;
    const baseMax = formatMaximumDraft(draft.entry.exercise.criterioResultado);
    const newMax = formatMaximumDraft(entry.exercise.criterioResultado);
    const localMax = this.maximumDraft().trim().replace(',', '.');
    const baseExpected = draft.entry.exercise.criterioResultado?.resultadoEsperado?.trim() ?? '';
    const newExpected = entry.exercise.criterioResultado?.resultadoEsperado?.trim() ?? '';
    const localExpected = this.expectedDraft().trim();

    if (localMax === baseMax && !this.criterionConflict()) {
      this.maximumDraft.set(newMax);
    }
    if (localExpected === baseExpected && !this.criterionConflict()) {
      this.expectedDraft.set(newExpected);
    }
    const maxChangedByBoth = localMax !== newMax && localMax !== baseMax && newMax !== baseMax;
    const expectedChangedByBoth =
      localExpected !== newExpected &&
      localExpected !== baseExpected &&
      newExpected !== baseExpected;
    this.criterionConflict.set(
      (localMax !== newMax || localExpected !== newExpected) &&
        (this.criterionConflict() || maxChangedByBoth || expectedChangedByBoth),
    );
    if (explicitExpectedResult(entry.exercise) === null) {
      this.editingExpected.set(true);
    }
    this.draft.set({ entry, baseVersion, scope: this.scope() });
    this.loadImpact();
    this.message.set('');
    this.focusEditorInput();
  }

  protected updateMaximum(value: string): void {
    this.maximumDraft.set(value);
  }

  protected resolveCriterion(keepLocal: boolean): void {
    if (!keepLocal) {
      const criterion = this.draft()?.entry.exercise.criterioResultado;
      this.maximumDraft.set(formatMaximumDraft(criterion));
      this.expectedDraft.set(criterion?.resultadoEsperado?.trim() ?? '');
    }
    this.criterionConflict.set(false);
  }

  protected confirm(): void {
    const draft = this.draft();
    if (
      !this.confirmation ||
      !this.impact()?.allowed ||
      this.exam().estadoCiclo === 'CERRADO' ||
      !draft ||
      this.conflicting() ||
      this.criterionConflict() ||
      this.maximumError() ||
      this.expectedError() ||
      this.saving() ||
      this.auth.hideAcademicContent()
    )
      return;
    const maximum = parseCriterionMaximum(this.maximumDraft());
    const expected = parseExpectedResult(this.expectedDraft());
    if (maximum === undefined) {
      this.message.set('Revisa el puntaje máximo ingresado.');
      return;
    }
    if (!expected) {
      this.message.set(
        'Ingresa un resultado esperado válido (entre 1 y 512 caracteres) antes de guardar.',
      );
      return;
    }
    const resultCriterion: ResultCriterion = {
      resultadoEsperado: expected,
      puntajeMaximo: maximum,
    };
    const scope = this.scope();
    const edit = {
      baseVersion: draft.baseVersion,
      exerciseId: draft.entry.exercise.ejercicioId,
      steps: draft.entry.exercise.pasos,
      resultCriterion,
    };
    const fingerprint = JSON.stringify([scope, edit]);
    if (this.attempt?.fingerprint !== fingerprint) {
      this.attempt = { fingerprint, key: generateIdempotencyKey() };
    }
    this.saving.set(true);
    this.message.set('');
    // Lock this editor in the submit event itself. Otherwise another input
    // can land on the outgoing exercise before Angular paints the busy state.
    this.changeDetector.detectChanges();
    this.confirmation
      .confirm(scope, { ...edit, idempotencyKey: this.attempt.key })
      .pipe(
        takeUntil(this.logout$),
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (
            this.auth.hideAcademicContent() ||
            this.scope().examId !== scope.examId ||
            this.scope().sectionId !== scope.sectionId
          )
            return;
          if (
            result.exam.id !== scope.examId ||
            !result.exam.referenciaVersion ||
            result.exam.referenciaVersion === draft.baseVersion
          ) {
            this.message.set('No se pudo guardar el puntaje. Conservamos tu valor.');
            return;
          }
          const wasMissingWeight = draft.entry.exercise.criterioResultado?.puntajeMaximo == null;
          this.currentExam.emit(result.exam);
          if (result.type === 'confirmed') {
            this.attempt = undefined;
            this.confirmed.set(true);
            const parentKeys = new Set(result.exam.referencia.map(({ clavePadre }) => clavePadre));
            const remainingMissing = result.exam.referencia
              .filter(
                (exercise) =>
                  !parentKeys.has(exercise.claveEjercicio) &&
                  exercise.criterioResultado?.puntajeMaximo == null,
              )
              .map((exercise): ExerciseEntry => ({
                anchor: 'ejercicio-' + exercise.ejercicioId,
                label: exerciseDisplayLabel(exercise.ejercicio),
                exercise,
                scoreable: true,
              }));
            const nextMissing = wasMissingWeight
              ? remainingMissing.find(
                  (entry) => entry.exercise.ejercicioId !== draft.entry.exercise.ejercicioId,
                )
              : undefined;
            if (nextMissing && result.exam.referenciaVersion) {
              this.chosen.set(nextMissing.anchor);
              this.confirmedAllWeights.set(false);
              this.expectedDraft.set(
                nextMissing.exercise.criterioResultado?.resultadoEsperado?.trim() ?? '',
              );
              this.editingExpected.set(explicitExpectedResult(nextMissing.exercise) === null);
              this.maximumDraft.set('');
              this.criterionConflict.set(false);
              this.draft.set({
                scope,
                entry: nextMissing,
                baseVersion: result.exam.referenciaVersion,
              });
              this.loadImpact();
              this.focusEditorInput();
            } else {
              this.confirmedAllWeights.set(wasMissingWeight && remainingMissing.length === 0);
              this.editingExpected.set(false);
              this.draft.set(null);
              this.focusEditButton(draft.entry.anchor);
            }
          }
        },
        error: (error: unknown) => {
          const { status, code, message } = readHttpError(error);
          if (status === 401) {
            this.auth.redirectOnUnauthorized();
            return;
          }
          if (code === 'CONFLICTO_ACADEMICO') {
            this.message.set(message ?? 'Revisa el semestre del paralelo antes de guardar.');
          } else if (status === 400) {
            this.message.set('Revisa el puntaje máximo ingresado.');
          } else if (code === 'REFERENCIA_NO_DISPONIBLE') {
            this.message.set(message ?? 'El solucionario no está disponible. Conservamos tu valor.');
          } else if (code === 'CLAVE_REUTILIZADA') {
            this.attempt = undefined;
            this.message.set('No se pudo guardar con el solucionario actual. Intenta de nuevo.');
          } else {
            this.message.set('No se pudo guardar el puntaje. Conservamos tu valor.');
          }
        },
      });
  }
}
