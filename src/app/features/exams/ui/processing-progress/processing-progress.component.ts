import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';
import type { BookletStatus, ReferenceStatus } from '../../data-access/exams-contract.types';
import { bookletProgress, referenceProgress, type LocalProgress } from './processing-progress';

@Component({
  selector: 'app-processing-progress',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './processing-progress.component.html',
  styleUrl: './processing-progress.component.css',
})
export class ProcessingProgressComponent {
  readonly reference = input<ReferenceStatus | 'UPLOADING'>();
  readonly booklet = input<BookletStatus | 'LOCAL' | 'UPLOADING'>();
  readonly updatedAt = input<string>();
  readonly local = input<LocalProgress>();
  private readonly now = signal(Date.now());
  private readonly started = computed(() => {
    const stamp = Date.parse(this.updatedAt() ?? '');
    return Number.isFinite(stamp) ? Math.min(Date.now(), stamp) : Date.now();
  });

  protected readonly progress = computed(() => {
    const elapsed = Math.max(0, (this.now() - this.started()) / 1000);
    const reference = this.reference();
    const booklet = this.booklet();
    if (reference) return referenceProgress(reference, elapsed);
    return booklet ? bookletProgress(booklet, elapsed, this.local()) : null;
  });

  constructor() {
    effect((onCleanup) => {
      const state = this.reference() ?? this.booklet();
      if (
        !state ||
        !['PROCESANDO', 'TRANSCRIBIENDO', 'COMPARANDO', 'GENERANDO_PDF'].includes(state)
      )
        return;
      this.now.set(Date.now());
      const interval = setInterval(() => this.now.set(Date.now()), 1000);
      onCleanup(() => clearInterval(interval));
    });
  }
}
