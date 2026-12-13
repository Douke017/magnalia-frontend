import { NgTemplateOutlet } from '@angular/common';
import {
  DOCUMENT,
  ChangeDetectionStrategy,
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
import { filter, finalize, takeUntil } from 'rxjs';
import { AuthSessionStore } from '../../../../core/auth/auth-session.store';
import { readHttpError } from '../../../../core/http/http-error.util';
import { MathExpressionComponent } from '../../../../shared/ui/math-expression/math-expression.component';
import { SectionNavigationDirective } from '../../../../shared/ui/section-navigation/section-navigation.directive';
import { EXAM_LIMITS, generateIdempotencyKey } from '../../data-access/exams-contract.types';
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
  if (!/^\d+(?:[.,]\d+)?$/u.test(value)) return undefined;
  const maximum = Number(value.replace(',', '.'));
  return maximum > 0 && maximum <= EXAM_LIMITS.MAX_ALLOWED_SCORE ? maximum : undefined;
}

function resolvedExpectedResult(exercise: ReferenceExercise): string {
  const existing = exercise.criterioResultado?.resultadoEsperado?.trim();
  if (existing) return existing;
  const lastStep = exercise.pasos.at(-1)?.latex?.trim() ?? '';
  return lastStep.slice(0, 512);
}

@Component({
  selector: 'app-reference-panel',
  imports: [NgTemplateOutlet, MathExpressionComponent, SectionNavigationDirective],
  templateUrl: './reference-panel.component.html',
  styleUrl: './reference-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReferencePanelComponent {
  readonly exam = input.required<Phase1ExamDetail>();
  readonly scope = input.required<ExamScope>();
  readonly openStatement = output<void>();
  readonly currentExam = output<Phase1ExamDetail>();
  private readonly confirmation = inject(REFERENCE_CONFIRMATION, { optional: true });
  private readonly auth = inject(AuthSessionStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly maximumInput = viewChild<ElementRef<HTMLInputElement>>('maximumInput');
  private attempt: { fingerprint: string; key: string } | undefined;

  private readonly logout$ = toObservable(this.auth.hideAcademicContent).pipe(filter(Boolean));

  protected readonly draft = signal<ExerciseDraft | null>(null);
  protected readonly maximumDraft = signal('');
  protected readonly maximumError = computed(
    () => parseCriterionMaximum(this.maximumDraft()) === undefined,
  );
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
    const sum = this.scoreableEntries().reduce(
      (total, entry) => total + (entry.exercise.criterioResultado?.puntajeMaximo ?? 0),
      0,
    );
    return Math.round(sum * 1000) / 1000;
  });
  protected readonly weightSumMismatch = computed(() => {
    const examMax = this.exam().puntajeMaximo;
    return (
      examMax !== null &&
      this.scoreableEntries().length > 0 &&
      this.missingWeightEntries().length === 0 &&
      Math.abs(this.assignedWeightTotal() - examMax) > 0.001
    );
  });

  protected readonly index = computed(() => {
    const groups: { parent?: string; hasSubparts: boolean; entries: ExerciseEntry[] }[] = [];
    const entries = this.entries();
    for (const entry of entries) {
      const parent = entry.exercise.clavePadre ?? undefined;
      const previous = groups.at(-1);
      if (parent && previous && previous.parent === parent) {
        previous.entries.push(entry);
        previous.hasSubparts = true;
      } else {
        groups.push({
          parent: parent ?? entry.exercise.claveEjercicio,
          hasSubparts: parent !== undefined,
          entries: [entry],
        });
      }
    }
    return groups;
  });
  protected readonly indexTargets = computed(() =>
    this.entries().map(({ anchor }) => anchor),
  );

  protected readonly conflicting = computed(() => {
    const draft = this.draft();
    return !!draft && draft.baseVersion !== this.exam().referenciaVersion;
  });

  protected readonly latestEntry = computed(() => {
    const id = this.draft()?.entry.exercise.ejercicioId;
    return this.entries().find((entry) => entry.exercise.ejercicioId === id);
  });

  protected expectedResultFor(entry: ExerciseEntry): string {
    return resolvedExpectedResult(entry.exercise);
  }

  protected readingEntry(entry: ExerciseEntry): boolean {
    const draft = this.draft();
    if (!draft) return false;
    return (this.conflicting() ? this.latestEntry()?.anchor : draft.entry.anchor) === entry.anchor;
  }

  protected editWeight(entry: ExerciseEntry): void {
    const version = this.exam().referenciaVersion;
    if (!version || !entry.scoreable || this.draft()) return;
    this.confirmed.set(false);
    this.confirmedAllWeights.set(false);
    this.message.set('');
    this.attempt = undefined;
    this.maximumDraft.set(formatMaximumDraft(entry.exercise.criterioResultado));
    this.criterionConflict.set(false);
    this.draft.set({ entry, baseVersion: version });
    this.focusMaximumInput();
  }

  private focusMaximumInput(): void {
    afterNextRender(
      () => {
        const element = this.maximumInput()?.nativeElement;
        if (element) {
          element.scrollIntoView?.({ block: 'center' });
          element.focus();
        }
      },
      { injector: this.injector },
    );
  }

  protected cancel(): void {
    const anchor = this.draft()?.entry.anchor;
    this.draft.set(null);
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
    if (localMax === baseMax && !this.criterionConflict()) {
      this.maximumDraft.set(newMax);
    }
    this.criterionConflict.set(
      localMax !== newMax &&
        (this.criterionConflict() || (localMax !== baseMax && newMax !== baseMax)),
    );
    this.draft.set({ entry, baseVersion });
    this.message.set('');
    this.focusMaximumInput();
  }

  protected updateMaximum(value: string): void {
    this.maximumDraft.set(value);
  }

  protected resolveCriterion(keepLocal: boolean): void {
    if (!keepLocal) {
      this.maximumDraft.set(formatMaximumDraft(this.draft()?.entry.exercise.criterioResultado));
    }
    this.criterionConflict.set(false);
  }

  protected confirm(): void {
    const draft = this.draft();
    if (
      !this.confirmation ||
      !draft ||
      this.conflicting() ||
      this.criterionConflict() ||
      this.maximumError() ||
      this.saving() ||
      this.auth.hideAcademicContent()
    )
      return;
    const maximum = parseCriterionMaximum(this.maximumDraft());
    const expected = resolvedExpectedResult(draft.entry.exercise);
    if (maximum === undefined || (maximum !== null && !expected)) {
      this.message.set('Revisa el puntaje máximo ingresado.');
      return;
    }
    const resultCriterion: ResultCriterion | null =
      expected ? { resultadoEsperado: expected, puntajeMaximo: maximum } : null;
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
              this.confirmedAllWeights.set(false);
              this.maximumDraft.set('');
              this.criterionConflict.set(false);
              this.draft.set({
                entry: nextMissing,
                baseVersion: result.exam.referenciaVersion,
              });
              this.focusMaximumInput();
            } else {
              this.confirmedAllWeights.set(wasMissingWeight && remainingMissing.length === 0);
              this.draft.set(null);
              this.focusEditButton(draft.entry.anchor);
            }
          }
        },
        error: (error: unknown) => {
          if (readHttpError(error).status === 401) {
            this.auth.redirectOnUnauthorized();
            return;
          }
          const { status, code } = readHttpError(error);
          if (status === 400) {
            this.message.set('Revisa el puntaje máximo ingresado.');
          } else if (code === 'REFERENCIA_NO_DISPONIBLE' || code === 'CLAVE_REUTILIZADA') {
            if (code === 'CLAVE_REUTILIZADA') this.attempt = undefined;
            this.message.set('No se pudo guardar con la referencia actual. Intenta de nuevo.');
          } else {
            this.message.set('No se pudo guardar el puntaje. Conservamos tu valor.');
          }
        },
      });
  }
}
