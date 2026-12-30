import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterOutlet } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { filter, fromEvent, throttleTime } from 'rxjs';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet],
  template: `
    @if (updateReady()) {
      <aside role="status">
        Hay una nueva versión de Magnalia. Guarda tu trabajo antes de actualizar.
        <button type="button" (click)="reload()">Actualizar</button>
      </aside>
    }
    <router-outlet />
  `,
  styles: `
    aside {
      padding: 0.5rem 1rem;
      background: var(--burgundy-tint);
      color: var(--burgundy-pro);
      text-align: center;
    }
    button {
      min-height: var(--touch-min);
      font-weight: 600;
      text-decoration: underline;
      cursor: pointer;
    }
  `,
})
export class App {
  protected readonly updateReady = signal(false);

  constructor() {
    const updates = inject(SwUpdate, { optional: true });
    if (!updates?.isEnabled) return;

    // A background update must not discard an unsent booklet.
    updates.versionUpdates.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event.type === 'VERSION_READY') this.updateReady.set(true);
    });
    fromEvent(document, 'visibilitychange')
      .pipe(
        filter(() => document.visibilityState === 'visible' && !this.updateReady()),
        throttleTime(5 * 60_000),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        // Angular also checks on navigation. An offline resume can wait for that check.
        void updates.checkForUpdate().catch(() => false);
      });
  }

  protected reload(): void {
    globalThis.location.reload();
  }
}
