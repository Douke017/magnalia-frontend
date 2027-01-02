import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  input,
  output,
} from '@angular/core';

@Component({
  selector: 'app-exercise-filter',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="exercise-index" aria-label="Índice de ejercicios">
      @for (option of options(); track option.key) {
        <button
          type="button"
          class="section-nav__button"
          [id]="chipId(option.key)"
          [attr.aria-pressed]="active() === option.key"
          [disabled]="locked() && option.key !== active()"
          (click)="choose(option.key)"
        >
          {{ option.label }}
        </button>
      }
    </nav>
    <ng-content />
  `,
  styles: `
    :host {
      position: sticky;
      top: calc(var(--top-height, 60px) + var(--return-height, 0px));
      z-index: 3;
      min-width: 0;
      display: block;
      background: var(--surface);
      border-bottom: 1px solid var(--rule);
      padding-block: 5px;
    }
    nav {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      scrollbar-width: thin;
      padding: 3px;
    }
    button {
      flex: none;
      white-space: nowrap;
      font-size: 0.82rem;
      min-height: 44px;
      padding: 6px 11px;
    }
    button:disabled {
      opacity: 0.55;
    }
  `,
})
export class ExerciseFilterComponent {
  readonly options = input.required<readonly { key: string; label: string }[]>();
  readonly active = input.required<string>();
  readonly prefix = input.required<string>();
  readonly locked = input(false);
  readonly selected = output<string>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    afterRenderEffect(() => {
      this.active();
      const button = this.host.nativeElement.querySelector<HTMLElement>('[aria-pressed="true"]');
      const strip = button?.parentElement;
      if (!button || !strip || !strip.clientWidth) return;
      const target = button.getBoundingClientRect();
      const viewport = strip.getBoundingClientRect();
      if (target.left < viewport.left) strip.scrollLeft += target.left - viewport.left;
      if (target.right > viewport.right) strip.scrollLeft += target.right - viewport.right;
    });
  }

  protected chipId(key: string): string {
    return `${this.prefix()}-${encodeURIComponent(key)}-chip`;
  }

  protected choose(key: string): void {
    if (this.locked()) return;
    const host = this.host.nativeElement;
    const top = parseFloat(getComputedStyle(host).top);
    if (host.getBoundingClientRect().top <= top + 1) {
      host.parentElement?.scrollIntoView?.({ block: 'start' });
    }
    this.selected.emit(key);
  }
}
