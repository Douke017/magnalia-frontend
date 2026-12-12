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
import { EquationEditorComponent } from '../../../../shared/ui/math-expression/equation-editor.component';
import { MathExpressionComponent } from '../../../../shared/ui/math-expression/math-expression.component';
import { SectionNavigationDirective } from '../../../../shared/ui/section-navigation/section-navigation.directive';
import {
  parseMath,
  serializeMath,
  type MathNode,
} from '../../../../shared/ui/math-expression/math-expression';
import { generateIdempotencyKey } from '../../data-access/exams-contract.types';
import type {
  Phase1ExamDetail,
  ReferenceExercise,
  ReferenceStep,
} from '../../data-access/exams-contract.types';
import {
  REFERENCE_CONFIRMATION,
  type ExamScope,
} from '../../data-access/reference-iteration.ports';

interface ExerciseEntry {
  readonly anchor: string;
  readonly exercise: ReferenceExercise;
}

interface StepDraft {
  readonly original: ReferenceStep;
  readonly nodes: MathNode[] | null;
  edited: boolean;
  collision?: boolean;
}

interface ExerciseDraft {
  readonly baseVersion: string;
  readonly entry: ExerciseEntry;
  readonly steps: readonly StepDraft[];
}

function draftStep(original: ReferenceStep): StepDraft {
  return { original, nodes: parseMath(original.latex), edited: false };
}

function toSteps(draft: ExerciseDraft): ReferenceStep[] {
  return draft.steps.map(({ original, nodes, edited }) =>
    edited && nodes ? { ...original, latex: serializeMath(nodes) } : original,
  );
}

@Component({
  selector: 'app-reference-panel',
  imports: [NgTemplateOutlet, EquationEditorComponent, MathExpressionComponent, SectionNavigationDirective],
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
  private readonly stepEditor = viewChild(EquationEditorComponent);
  private readonly editorHeading = viewChild<ElementRef<HTMLElement>>('editorHeading');
  private attempt: { fingerprint: string; key: string } | undefined;
  protected readonly activeStep = signal(1);
  protected readonly unresolved = signal<readonly StepDraft[]>([]);

  private readonly logout$ = toObservable(this.auth.hideAcademicContent).pipe(filter(Boolean));

  protected readonly draft = signal<ExerciseDraft | null>(null);
  protected readonly saving = signal(false);
  protected readonly hasCollisions = computed(
    () => this.draft()?.steps.some((step) => step.collision) ?? false,
  );
  protected readonly message = signal('');
  protected readonly confirmed = signal(false);
  protected readonly available = this.confirmation !== null;
  protected readonly entries = computed(() =>
    this.exam().referencia.map((exercise) => ({
      anchor: 'ejercicio-' + exercise.ejercicioId,
      exercise,
    })),
  );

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
    return groups.map((group) => ({
      ...group,
      headingAnchor: group.hasSubparts && group.entries[0].exercise.clavePadre
        ? 'grupo-' + group.entries[0].anchor
        : null,
    }));
  });
  protected readonly indexTargets = computed(() =>
    this.index().flatMap(({ headingAnchor, entries }) => [
      ...(headingAnchor ? [headingAnchor] : []),
      ...entries.map(({ anchor }) => anchor),
    ]),
  );

  protected readonly conflicting = computed(() => {
    const draft = this.draft();
    return !!draft && draft.baseVersion !== this.exam().referenciaVersion;
  });

  protected readonly latestEntry = computed(() => {
    const id = this.draft()?.entry.exercise.ejercicioId;
    return this.entries().find((entry) => entry.exercise.ejercicioId === id);
  });

  protected readingEntry(entry: ExerciseEntry): boolean {
    const draft = this.draft();
    if (!draft) return false;
    return (this.conflicting() ? this.latestEntry()?.anchor : draft.entry.anchor) === entry.anchor;
  }

  protected modify(entry: ExerciseEntry): void {
    const version = this.exam().referenciaVersion;
    if (!version || this.draft()) return;
    this.confirmed.set(false);
    this.message.set('');
    this.attempt = undefined;
    this.unresolved.set([]);
    this.activeStep.set(entry.exercise.pasos[0]?.numero ?? 1);
    this.draft.set({ entry, baseVersion: version, steps: entry.exercise.pasos.map(draftStep) });
    this.focusEditor();
  }

  protected selectStep(event: Event): void {
    this.activeStep.set(Number((event.target as HTMLSelectElement).value));
    this.focusEditor();
  }

  private focusEditor(): void {
    afterNextRender(
      () => {
        if (this.stepEditor()) this.stepEditor()?.focus();
        else this.editorHeading()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected replaceStep(step: StepDraft): void {
    const draft = this.draft();
    if (!draft) return;
    this.draft.set({
      ...draft,
      steps: draft.steps.map((item) =>
        item === step ? { ...item, nodes: [{ kind: 'math', value: '' }], edited: true } : item,
      ),
    });
    this.focusEditor();
  }

  protected cancel(): void {
    const anchor = this.draft()?.entry.anchor;
    this.draft.set(null);
    this.unresolved.set([]);
    this.attempt = undefined;
    this.message.set('');
    if (anchor) this.focusModify(anchor);
  }

  private focusModify(anchor: string): void {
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
    const byNumber = new Map(
      [...this.unresolved(), ...draft.steps.filter((step) => step.edited)].map((step) => [
        step.original.numero,
        step,
      ]),
    );
    const steps = entry.exercise.pasos.map((original) => {
      const local = byNumber.get(original.numero);
      if (!local) return draftStep(original);
      byNumber.delete(original.numero);
      const collision =
        !!local.collision ||
        (original.latex !== local.original.latex &&
          original.latex !== (local.nodes ? serializeMath(local.nodes) : local.original.latex));
      return { ...local, original, collision };
    });
    this.unresolved.set([...byNumber.values()]);
    this.draft.set({ entry, baseVersion, steps });
    if (!steps.some((step) => step.original.numero === this.activeStep())) {
      this.activeStep.set(steps[0]?.original.numero ?? 1);
    }
    this.message.set('');
    this.focusEditor();
  }

  protected resolveStep(step: StepDraft, keepLocal: boolean): void {
    const draft = this.draft();
    if (!draft || this.saving()) return;
    this.draft.set({
      ...draft,
      steps: draft.steps.map((item) =>
        item === step
          ? keepLocal
            ? { ...item, collision: false }
            : draftStep(item.original)
          : item,
      ),
    });
  }

  protected discardRemovedStep(step: StepDraft): void {
    this.unresolved.update((steps) => steps.filter((item) => item !== step));
  }

  protected confirm(): void {
    const draft = this.draft();
    if (
      !this.confirmation ||
      !draft ||
      this.conflicting() ||
      draft.steps.some((step) => step.collision) ||
      this.unresolved().length ||
      this.saving() ||
      this.auth.hideAcademicContent()
    )
      return;
    const steps = toSteps(draft);
    const lengths = steps.map((step) => Array.from(step.latex).length);
    if (!steps.length || steps.some((step) => !step.latex.trim())) {
      this.message.set('Completa todos los pasos antes de confirmar.');
      return;
    }
    if (
      steps.length > 100 ||
      lengths.some((length) => length > 9000) ||
      lengths.reduce((total, length) => total + length, 0) > 32000
    ) {
      this.message.set(
        'La edición supera el tamaño permitido. Acorta los pasos y vuelve a confirmar.',
      );
      return;
    }
    const scope = this.scope();
    const edit = {
      baseVersion: draft.baseVersion,
      exerciseId: draft.entry.exercise.ejercicioId,
      steps,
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
            this.message.set(
              'No se pudo verificar la versión respondida. Conservamos tu borrador.',
            );
            return;
          }
          this.currentExam.emit(result.exam);
          if (result.type === 'confirmed') {
            this.draft.set(null);
            this.confirmed.set(true);
            this.focusModify(draft.entry.anchor);
          }
        },
        error: (error: unknown) => {
          if (readHttpError(error).status === 401) {
            this.auth.redirectOnUnauthorized();
            return;
          }
          const { status, body, code } = readHttpError(error);
          if (status === 400 && typeof body?.['paso'] === 'number') {
            this.activeStep.set(body['paso']);
            this.message.set('Revisa el contenido del paso indicado antes de volver a confirmar.');
            this.focusEditor();
          } else if (status === 413) {
            this.message.set('La edición supera el tamaño permitido. Conservamos tu borrador.');
          } else if (code === 'REFERENCIA_NO_DISPONIBLE' || code === 'CLAVE_REUTILIZADA') {
            if (code === 'CLAVE_REUTILIZADA') this.attempt = undefined;
            this.message.set(
              'No se pudo confirmar con la referencia actual. Conservamos tu borrador.',
            );
          } else {
            this.message.set(
              'No se pudo confirmar la edición. Conservamos tu borrador. Puedes volver a confirmar.',
            );
          }
        },
      });
  }
}
