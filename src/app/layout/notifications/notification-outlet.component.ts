import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NotificationStore } from '../../core/notifications/notification.store';

@Component({
  selector: 'app-notification-outlet',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: ` <div aria-live="polite" aria-atomic="true">
    @if (notices.current(); as notice) {
      <aside [class.warning]="notice.tone === 'attention'" aria-label="Notificación">
        <div>
          <strong>{{ notice.message }}</strong>
          @if (notices.pending() > 0) {
            <small>{{ notices.pending() }} más</small>
          }
        </div>
        <a [routerLink]="notice.link" (click)="notices.dismiss(notice.key)">Ver</a>
        <button
          type="button"
          aria-label="Cerrar notificación"
          (click)="notices.dismiss(notice.key)"
        >
          ×
        </button>
      </aside>
    }
  </div>`,
  styles: `
    aside {
      position: fixed;
      z-index: 80;
      right: 1rem;
      bottom: max(1rem, env(safe-area-inset-bottom));
      display: flex;
      align-items: center;
      gap: 0.35rem;
      width: min(26rem, calc(100vw - 2rem));
      padding: 0.65rem 0.55rem 0.65rem 1rem;
      background: var(--surface-elevated);
      color: var(--ink);
      border: 1px solid var(--rule);
      border-left: 4px solid #176049;
      box-shadow: var(--shadow-editorial);
      border-radius: var(--radius-md);
      font-size: 0.875rem;
      box-sizing: border-box;
    }
    aside.warning {
      border-left-color: var(--burgundy-pro);
    }
    aside div {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    small {
      display: block;
      color: var(--text-muted);
    }
    button,
    a {
      background: none;
      cursor: pointer;
      color: var(--burgundy-pro);
      display: grid;
      place-items: center;
      border: none;
      min-height: 44px;
      min-width: 44px;
      font-weight: 700;
    }
    button {
      font-size: 1.4rem;
    }
  `,
})
export class NotificationOutletComponent {
  protected readonly notices = inject(NotificationStore);
}
