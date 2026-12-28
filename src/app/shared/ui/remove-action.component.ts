import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Observable } from 'rxjs';
import { readHttpError } from '../../core/http/http-error.util';

@Component({
  selector: 'app-remove-action',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      class="remove"
      type="button"
      [disabled]="disabled()"
      [attr.aria-label]="label() + ' · ' + subject()"
      (click)="open()"
    >
      {{ label() }}
    </button>
    @if (visible()) {
      <dialog #modal [attr.aria-label]="title()" (cancel)="cancel($event)">
        <h2>{{ title() }}</h2>
        <strong>{{ subject() }}</strong>
        <p>{{ description() }}</p>
        @if (message()) {
          <p role="alert">{{ message() }}</p>
        }
        <footer>
          <button type="button" autofocus [disabled]="pending()" (click)="cancel()">
            Cancelar
          </button>
          <button type="button" class="confirm" [disabled]="pending()" (click)="confirm()">
            {{ pending() ? 'Eliminando…' : label() }}
          </button>
        </footer>
      </dialog>
    }
  `,
  styles: `
    :host {
      display: inline-block;
    }
    button {
      cursor: pointer;
      min-height: 44px;
      padding: 6px 12px;
      font: 600 0.86rem var(--font-sans);
      color: var(--ink);
      border: 1px solid var(--rule-strong);
      background: var(--surface);
      border-radius: 9px;
    }
    button:disabled {
      opacity: 0.6;
      cursor: default;
    }
    .remove {
      background: transparent;
      border: 0;
      color: var(--burgundy-pro);
      font-size: 0.81rem;
    }
    .remove:hover {
      background: var(--burgundy-tint);
    }
    dialog {
      width: min(25rem, calc(100% - 28px));
      padding: 20px;
      border: none;
      border-radius: 16px;
      text-align: left;
      color: var(--ink);
      background: var(--surface);
      white-space: normal;
      overflow-wrap: anywhere;
    }
    dialog::backdrop {
      background: #24172070;
    }
    h2 {
      font: 700 1.25rem var(--font-serif);
      margin: 0 0 12px;
    }
    p {
      font: 400 0.93rem/1.5 var(--font-sans);
      color: var(--text-muted);
    }
    [role='alert'] {
      color: var(--status-error-ink);
    }
    footer {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }
    .confirm {
      background: var(--burgundy-pro);
      color: white;
      border-color: transparent;
    }
  `,
})
export class RemoveActionComponent {
  readonly label = input.required<string>();
  readonly title = input.required<string>();
  readonly subject = input.required<string>();
  readonly description = input.required<string>();
  readonly request = input.required<() => Observable<void>>();
  readonly disabled = input(false);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly visible = signal(false);
  protected readonly pending = signal(false);
  protected readonly message = signal('');
  private readonly modal = viewChild<ElementRef<HTMLDialogElement>>('modal');

  constructor() {
    effect(() => {
      const dialog = this.modal()?.nativeElement;
      if (!dialog || dialog.open) return;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.open = true;
    });
  }
  protected open(): void {
    this.message.set('');
    this.visible.set(true);
  }
  protected cancel(event?: Event): void {
    event?.preventDefault();
    if (this.pending()) return;
    this.modal()?.nativeElement.close?.();
    this.visible.set(false);
  }
  protected confirm(): void {
    if (this.pending() || !this.visible() || this.disabled()) return;
    this.pending.set(true);
    this.request()()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.pending.set(false);
          this.cancel();
        },
        error: (error: unknown) => {
          this.pending.set(false);
          const detail = readHttpError(error);
          this.message.set(
            detail.status === 409 && detail.message
              ? detail.message
              : 'No se pudo confirmar la eliminación. Actualiza la lista antes de volver a intentarlo.',
          );
        },
      });
  }
}
