import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
} from '@angular/core';
import {
  AbstractControl,
  FormControl,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import { ElementosParaleloStore } from '../../data-access/elementos-paralelo.store';

function nombreNoVacioValidator(
  control: AbstractControl<string>,
): ValidationErrors | null {
  return control.value.trim().length > 0 ? null : { requerido: true };
}

@Component({
  selector: 'app-elementos-panel',
  imports: [ReactiveFormsModule, EstadoConsultaComponent],
  providers: [ElementosParaleloStore],
  templateUrl: './elementos-panel.component.html',
  styleUrl: './elementos-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ElementosPanelComponent {
  readonly paraleloId = input.required<string>();

  protected readonly store = inject(ElementosParaleloStore);
  protected readonly nombreControl = new FormControl('', {
    nonNullable: true,
    validators: [nombreNoVacioValidator, Validators.maxLength(160)],
  });

  constructor() {
    effect(() => {
      this.store.cargar(this.paraleloId());
    });

    effect(() => {
      const estadoAlta = this.store.alta();
      if (
        estadoAlta.tipo === 'guardado' &&
        this.nombreControl.value === estadoAlta.valorEnviado
      ) {
        this.nombreControl.reset('');
      }
    });
  }

  protected reintentar(): void {
    this.store.reintentar();
  }

  protected alEscribir(): void {
    this.store.limpiarEstadoAlta();
  }

  protected agregar(event: Event): void {
    event.preventDefault();
    if (this.store.alta().tipo === 'guardando') {
      return;
    }
    this.nombreControl.markAsTouched();
    if (this.nombreControl.invalid) {
      return;
    }
    this.store.agregar(this.nombreControl.value);
  }

  protected mostrarErrorNombre(): boolean {
    return (
      this.nombreControl.invalid &&
      (this.nombreControl.touched || this.nombreControl.dirty)
    );
  }
}
