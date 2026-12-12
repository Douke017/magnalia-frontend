import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';

@Component({
  selector: 'app-exam-statement-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialog
      aria-label="Enunciado original"
      data-testid="viewer-exam-statement"
      (cancel)="close($event)"
    >
      <header>
        <strong>Enunciado original</strong>
        <div class="actions">
          <a
            [href]="url()"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="link-exam-statement-nueva-tab"
            >Abrir en pestaña</a
          >
          <button type="button" data-testid="btn-close-exam-statement" (click)="close()">
            Cerrar
          </button>
        </div>
      </header>
      @if (pdfUrl(); as pdf) {
        <iframe [src]="pdf" title="Enunciado original en PDF"></iframe>
      } @else if (!isPdf()) {
        <img [src]="url()" alt="Enunciado original del examen" data-testid="image-exam-statement" />
      }
    </dialog>
  `,
  styles: [
    `
      dialog {
        position: fixed;
        inset: 0;
        margin: auto;
        width: min(55rem, 94vw);
        max-height: 90dvh;
        overflow: auto;
        padding: 0.85rem;
        color: var(--ink);
        background: var(--surface);
        border: 1px solid var(--rule-strong);
        border-radius: var(--radius-lg);
      }
      dialog::backdrop {
        background: rgb(0 0 0 / 0.52);
      }
      header,
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        align-items: center;
      }
      header {
        justify-content: space-between;
        margin-bottom: 0.75rem;
      }
      a,
      button {
        display: inline-flex;
        align-items: center;
        min-height: var(--touch-min);
        padding: 0.4rem 0.75rem;
        border: 1px solid var(--rule-strong);
        border-radius: var(--radius-sm);
        background: var(--surface-subtle);
        color: var(--burgundy-pro);
        text-decoration: none;
        font-weight: 600;
      }
      iframe {
        display: block;
        width: 100%;
        height: min(70dvh, 55rem);
        border: 0;
      }
      img {
        display: block;
        max-width: 100%;
        height: auto;
        margin: auto;
      }
    `,
  ],
})
export class ExamStatementDialogComponent {
  readonly url = input.required<string>();
  readonly isPdf = input.required<boolean>();
  readonly dismissed = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly pdfUrl = computed(() =>
    this.isPdf() && this.url().startsWith('blob:')
      ? this.sanitizer.bypassSecurityTrustResourceUrl(this.url())
      : null,
  );

  constructor() {
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      dialog.querySelector('button')?.focus({ preventScroll: true });
    });
  }

  protected close(event?: Event): void {
    event?.preventDefault();
    this.dialog().nativeElement.close?.();
    this.dismissed.emit();
  }
}
