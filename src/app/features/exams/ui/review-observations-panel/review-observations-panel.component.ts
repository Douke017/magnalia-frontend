import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type {
  ReferenceExercise,
  BookletStatus,
  ProcessingIssue,
  Phase1Observation,
} from '../../data-access/exams-contract.types';

function exerciseKey(exercise: string): string {
  // Match the arithmetic comparator's exercise keys in the backend.
  const label = exercise
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/^(?:ejercicio|problema|inciso)\s+/u, '');
  return (
    /^(\d+[a-z]?(?:\.\d+[a-z]?)*)(?:$|\s*[.:)–—-]\s*|\s+)/u.exec(label)?.[1] ?? label
  );
}

@Component({
  selector: 'app-review-observations-panel',
  standalone: true,
  templateUrl: './review-observations-panel.component.html',
  styleUrl: './review-observations-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReviewObservationsPanelComponent {
  readonly observations = input.required<readonly Phase1Observation[]>();
  readonly reference = input<readonly ReferenceExercise[]>([]);
  readonly state = input.required<BookletStatus>();
  readonly estimatedScore = input.required<number | null>();
  readonly maximumScore = input.required<number | null>();
  readonly issue = input<readonly ProcessingIssue[]>([]);
  readonly selectPage = output<number>();

  protected readonly categories = {
    ERROR_SUSTENTADO: { text: 'Error sustentado', cssClass: 'state-badge--error' },
    DUDA_DE_LECTURA: { text: 'Duda de lectura', cssClass: 'state-badge--warning' },
    PROCEDIMIENTO_POR_REVISAR: {
      text: 'Procedimiento por revisar',
      cssClass: 'state-badge--progress',
    },
  } satisfies Record<Phase1Observation['categoria'], { text: string; cssClass: string }>;

  protected readonly uncertainReadingWithoutEstimate = computed(
    () =>
      this.state() === 'LISTO' &&
      this.estimatedScore() === null &&
      this.issue().some(({ codigo: code }) => code === 'LECTURA_DUDOSA'),
  );

  protected readonly exercises = computed(() => {
    const byExercise = new Map<string, Phase1Observation[]>();
    for (const observation of this.observations()) {
      const group = byExercise.get(observation.ejercicio) ?? [];
      group.push(observation);
      byExercise.set(observation.ejercicio, group);
    }
    const reference = this.reference();
    return Array.from(byExercise, ([exercise, observations]) => {
      const key = exerciseKey(exercise);
      return {
        exercise,
        observations,
        references: reference.filter((entry) => exerciseKey(entry.ejercicio) === key),
      };
    });
  });
}
