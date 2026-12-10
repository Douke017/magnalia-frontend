import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { TranscribedStep } from '../../data-access/exams-contract.types';

@Component({
  selector: 'app-transcription-panel',
  standalone: true,
  templateUrl: './transcription-panel.component.html',
  styleUrl: './transcription-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TranscriptionPanelComponent {
  readonly steps = input.required<readonly TranscribedStep[]>();
  readonly activePage = input<number | null>(null);
  readonly selectPage = output<number>();

  protected readonly exercises = computed(() => {
    const byExercise = new Map<string, TranscribedStep[]>();
    for (const step of this.steps()) {
      const group = byExercise.get(step.ejercicio) ?? [];
      group.push(step);
      byExercise.set(step.ejercicio, group);
    }
    return Array.from(byExercise, ([exercise, steps]) => ({
      exercise,
      steps: steps.sort((a, b) => a.pagina - b.pagina || a.paso - b.paso),
    }));
  });
}
