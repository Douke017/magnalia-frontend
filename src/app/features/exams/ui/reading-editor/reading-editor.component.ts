import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { CorreccionLectura } from '../../../../core/contracts/openapi.generated';
import { EquationEditorComponent } from '../../../../shared/ui/math-expression/equation-editor.component';
import {
  formatPoints,
  type Phase1BookletDetail,
  type TranscribedStep,
} from '../../data-access/exams-contract.types';
import type { PagePreviewState } from '../../data-access/booklet-tracking.store';

@Component({
  selector: 'app-reading-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reading-editor.component.html',
  styleUrl: './reading-editor.component.css',
  imports: [EquationEditorComponent, ReactiveFormsModule],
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

  protected payload(): CorreccionLectura | null {
    const step = this.step();
    const item = this.item();
    const latex = this.latex().trim();
    const changed = !!step && latex !== (step.latex ?? '').trim();
    if (step && (!step.pasoId || (changed && (!latex || latex.length > 4096)))) return null;
    if (!item && !changed) return null;
    if (item && !this.score().valid) return null;
    return {
      actualizadoEnBase: this.booklet().actualizadoEn,
      ...(changed && step?.pasoId ? { lectura: { pasoId: step.pasoId, latex } } : {}),
      ...(item
        ? {
            puntaje: {
              ejercicioId: item.ejercicioId,
              puntos: Number(this.score().value.replace(',', '.')),
            },
          }
        : {}),
    };
  }
  constructor() {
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
