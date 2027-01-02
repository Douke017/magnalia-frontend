import { ExerciseFilterComponent } from '../exercise-filter.component';
import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MathExpressionComponent } from '../../../../shared/ui/math-expression/math-expression.component';
import { isReliableStepRegion } from '../step-region';
import type { TranscribedStep } from '../../data-access/exams-contract.types';
import {
  compareExerciseLabels,
  exerciseDisplayLabel,
  exerciseKey,
  exerciseParent,
  isUnidentifiedExercise,
} from '../exercise-key';

interface Exercise {
  readonly key: string;
  readonly id: string;
  readonly label: string;
  readonly steps: TranscribedStep[];
}

const exerciseId = (key: string) => 'cuadernillo-ejercicio-' + encodeURIComponent(key);
const UNIDENTIFIED = 'sin identificar';

@Component({
  selector: 'app-transcription-panel',
  imports: [MathExpressionComponent, ExerciseFilterComponent],
  templateUrl: './transcription-panel.component.html',
  styleUrl: './transcription-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TranscriptionPanelComponent {
  private readonly document = inject(DOCUMENT);
  readonly steps = input.required<readonly TranscribedStep[]>();
  readonly labels = input<ReadonlyMap<string, string>>(new Map());
  private stepKey(step: TranscribedStep): string {
    const resolved = step.ejercicioId ? this.labels().get(step.ejercicioId) : undefined;
    if (resolved) return exerciseKey(resolved);
    return (step.pasoId && step.ejercicioId === null) || isUnidentifiedExercise(step.ejercicio)
      ? UNIDENTIFIED
      : exerciseKey(step.ejercicio);
  }

  readonly activePage = input<number | null>(null);
  readonly editStep = output<TranscribedStep>();
  readonly viewStep = output<TranscribedStep>();
  readonly canEdit = input(false);
  readonly selectPage = output<number>();

  protected readonly hasRegion = isReliableStepRegion;

  protected stepId(step: TranscribedStep): string {
    return `${exerciseId(step.ejercicio)}-pagina-${step.pagina}-paso-${step.paso}`;
  }

  protected readonly filter = signal<string | null>(null);

  activateStep(step: TranscribedStep): void {
    this.filter.set(this.stepKey(step));
  }

  focusStep(step: TranscribedStep): void {
    this.document
      .getElementById(
        'cuadernillo-ejercicio-' + encodeURIComponent(this.stepKey(step)) + '-chip',
      )
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    const target = this.document.getElementById(this.stepId(step));
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'center' });
  }

  protected readonly exercises = computed(() => {
    const entries = new Map<string, Exercise>();
    function entry(key: string, label: string): Exercise {
      let exercise = entries.get(key);
      if (!exercise) {
        exercise = {
          key,
          label: exerciseDisplayLabel(exerciseParent(key) ? key : label),
          id: exerciseId(key),
          steps: [],
        };
        entries.set(key, exercise);
      }
      return exercise;
    }

    for (const step of this.steps()) {
      const key = this.stepKey(step);
      entry(
        key,
        key === UNIDENTIFIED
          ? 'Sin identificar'
          : (step.ejercicioId && this.labels().get(step.ejercicioId)) || step.ejercicio,
      ).steps.push(step);
    }

    for (const exercise of entries.values()) {
      // Distinct labels can restart numbering within the same page. Keep the reader's order there.
      const mixedLabels = new Set(exercise.steps.map((step) => step.ejercicio)).size > 1;
      exercise.steps.sort((a, b) => a.pagina - b.pagina || (mixedLabels ? 0 : a.paso - b.paso));
    }
    return [...entries.values()].sort((a, b) => compareExerciseLabels(a.label, b.label));
  });

  protected readonly selected = computed(() => {
    const exercises = this.exercises();
    const current = exercises.find(({ key }) => key === this.filter()) ?? exercises[0];
    if (!current) return null;
    return {
      ...current,
      unidentified: current.key === UNIDENTIFIED,
      pages: [...new Set(current.steps.map(({ pagina }) => pagina))].sort((a, b) => a - b),
    };
  });

  protected openPage(page: number, event: Event): void {
    if (event.currentTarget instanceof HTMLElement) {
      event.currentTarget.focus({ preventScroll: true });
    }
    this.selectPage.emit(page);
  }
}
