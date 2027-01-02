import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  computed,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { CorreccionLectura } from '../../../../core/contracts/openapi.generated';
import { EquationEditorComponent } from '../../../../shared/ui/math-expression/equation-editor.component';
import { MathExpressionComponent } from '../../../../shared/ui/math-expression/math-expression.component';
import {
  formatPoints,
  type Phase1BookletDetail,
  type TranscribedStep,
} from '../../data-access/exams-contract.types';
import type { PagePreviewState } from '../../data-access/booklet-tracking.store';
import { centerStepRegion, projectStepRegion, stepFrameInset } from '../step-region';

@Component({
  selector: 'app-reading-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reading-editor.component.html',
  styleUrl: './reading-editor.component.css',
  imports: [EquationEditorComponent, MathExpressionComponent, ReactiveFormsModule],
})
export class ReadingEditorComponent {
  readonly step = input.required<TranscribedStep | null>();
  readonly exerciseId = input.required<string | null>();
  readonly booklet = input.required<Phase1BookletDetail>();
  readonly preview = input<PagePreviewState>();
  readonly saving = input(false);
  readonly error = input('');
  readonly save = output<CorreccionLectura>();
  readonly dismiss = output<void>();
  readonly retry = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('editor');
  protected readonly format = formatPoints;
  protected readonly expand = signal(false);
  protected readonly zoom = signal(false);
  protected readonly quarterTurns = signal(0);
  protected readonly naturalSize = signal<{
    readonly width: number;
    readonly height: number;
  } | null>(null);
  private readonly marker = viewChild<ElementRef<HTMLElement>>('marker');
  private readonly frame = viewChild<ElementRef<HTMLElement>>('frame');
  protected readonly stepFrameInset = stepFrameInset;
  protected readonly projectedRegion = computed(() =>
    projectStepRegion(this.step()?.region, this.quarterTurns()),
  );
  protected readonly sideways = computed(() => this.quarterTurns() % 2 === 1);
  protected readonly rotationDegrees = computed(() => this.quarterTurns() * 90);
  protected readonly stageAspectRatio = computed(() => {
    if (!this.sideways()) return null;
    const size = this.naturalSize() ?? { width: 3, height: 4 };
    return `${size.height} / ${size.width}`;
  });
  protected readonly sidewaysWidthPct = computed(() => {
    const size = this.naturalSize() ?? { width: 3, height: 4 };
    return (size.width / size.height) * 100;
  });
  protected readonly sidewaysHeightPct = computed(() => {
    const size = this.naturalSize() ?? { width: 3, height: 4 };
    return (size.height / size.width) * 100;
  });
  protected readonly latex = linkedSignal(() => this.step()?.latex ?? '');
  protected readonly item = computed(() =>
    this.booklet().valoracionPorResultado?.items.find((i) => i.ejercicioId === this.exerciseId()),
  );
  protected readonly score = computed(() => {
    const item = this.item();
    const maximum = item?.puntajeMaximo;
    return new FormControl(String(item?.puntos ?? 0).replace('.', ','), {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.pattern(/^\d+(?:[.,]\d{1,2})?$/u),
        (control) =>
          maximum == null || Number(String(control.value).replace(',', '.')) > maximum
            ? { maximum: true }
            : null,
      ],
    });
  });

  protected readonly feedback = computed(
    () =>
      new FormControl(this.item()?.comentarioDocente ?? '', {
        nonNullable: true,
        validators: [Validators.maxLength(1000)],
      }),
  );

  protected payload(): CorreccionLectura | null {
    const step = this.step();
    const item = this.item();
    const latex = this.latex().trim();
    const changed = !!step && latex !== (step.latex ?? '').trim();
    const comment = this.feedback().value.trim();
    const commentChanged = comment !== (item?.comentarioDocente ?? '');
    const includeScore = !!item && (!step || this.score().dirty || commentChanged);
    if (step && (!step.pasoId || (changed && (!latex || latex.length > 4096)))) return null;
    if (commentChanged && item?.puntos === null && !this.score().dirty) return null;
    if (!includeScore && !changed) return null;
    if (includeScore && (!this.score().valid || !this.feedback().valid)) return null;
    return {
      actualizadoEnBase: this.booklet().actualizadoEn,
      ...(changed && step?.pasoId ? { lectura: { pasoId: step.pasoId, latex } } : {}),
      ...(includeScore && item
        ? {
            puntaje: {
              ejercicioId: item.ejercicioId,
              ...(commentChanged ? { comentarioDocente: comment } : {}),
              puntos: Number(this.score().value.replace(',', '.')),
            },
          }
        : {}),
    };
  }
  constructor() {
    afterRenderEffect(() => {
      const marker = this.marker();
      const frame = this.frame();
      if (!marker || !frame || !this.naturalSize() || !this.projectedRegion()) return;
      // Recenter on zoom, but leave manual scrolling alone between changes.
      this.zoom();
      centerStepRegion(frame.nativeElement, marker.nativeElement);
    });
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.open = true;
    });
  }
  protected toggleSheet(): void {
    this.expand.update((open) => !open);
    if (this.expand() && !this.preview()) this.retry.emit();
  }
  protected rotateSheet(): void {
    this.quarterTurns.update((turns) => (turns + 1) % 4);
  }
  protected onImageLoad(event: Event): void {
    const target = event.currentTarget;
    if (target instanceof HTMLImageElement && target.naturalWidth > 0 && target.naturalHeight > 0) {
      this.naturalSize.set({
        width: target.naturalWidth,
        height: target.naturalHeight,
      });
    }
  }
  protected cancel(event?: Event): void {
    event?.preventDefault();
    if (!this.saving()) {
      this.dialog().nativeElement.close?.();
      this.dismiss.emit();
    }
  }
  protected submit(): void {
    const data = this.payload();
    if (data && !this.saving()) this.save.emit(data);
  }
}
