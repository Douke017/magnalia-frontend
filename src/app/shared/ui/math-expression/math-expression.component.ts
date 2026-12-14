import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { appendMath, parseMath, type MathNode } from './math-expression';

@Component({
  selector: 'app-math-expression',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span #expression class="expression" [hidden]="unsupported()"></span>
    @if (unsupported()) {
      <span>No se pudo mostrar esta fórmula.</span>
      @if (originalLabel()) {
        <button type="button" (click)="showOriginal.emit()">{{ originalLabel() }}</button>
      }
    }
  `,
  styles: [
    `
      :host {
        display: inline-block;
        max-inline-size: 100%;
        vertical-align: baseline;
        min-inline-size: 0;
        overflow-wrap: anywhere;
      }
      .expression {
        display: inline-block;
        max-inline-size: 100%;
        overflow-x: auto;
        overflow-y: hidden;
        padding-block: 0.3em;
        line-height: 1.5;
        white-space: normal;
        overflow-wrap: anywhere;
        scrollbar-width: thin;
      }
      .expression[hidden] {
        display: none;
      }
      button {
        min-height: 44px;
        margin-inline-start: 0.35rem;
      }
    `,
  ],
})
export class MathExpressionComponent {
  readonly expression = input('');
  readonly nodes = input<readonly MathNode[]>();
  readonly selected = input<MathNode>();
  readonly originalLabel = input('');
  readonly showOriginal = output<void>();
  private readonly target = viewChild<ElementRef<HTMLElement>>('expression');
  protected readonly unsupported = signal(false);

  constructor() {
    effect(() => {
      const target = this.target()?.nativeElement;
      if (!target) return;
      const nodes = this.nodes() ?? parseMath(this.expression());
      this.unsupported.set(nodes === null);
      appendMath(target, nodes ?? [], this.selected());
    });
  }
}
