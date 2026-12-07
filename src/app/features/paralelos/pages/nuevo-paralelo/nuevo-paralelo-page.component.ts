import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  effect,
  inject,
} from '@angular/core';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { EtiquetaSemestrePipe } from '../../../../shared/pipes/etiqueta-semestre.pipe';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import { NuevoParaleloStore } from '../../data-access/nuevo-paralelo.store';

function textoRequeridoValidator(
  control: AbstractControl<string>,
): ValidationErrors | null {
  return control.value.trim().length > 0 ? null : { requerido: true };
}

@Component({
  selector: 'app-nuevo-paralelo-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    EstadoConsultaComponent,
    EtiquetaSemestrePipe,
  ],
  providers: [NuevoParaleloStore],
  templateUrl: './nuevo-paralelo-page.component.html',
  styleUrl: './nuevo-paralelo-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NuevoParaleloPageComponent implements OnInit {
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly store = inject(NuevoParaleloStore);

  protected readonly formulario = this.fb.group({
    materiaCodigo: [
      '',
      [textoRequeridoValidator, Validators.maxLength(32)],
    ],
    materiaNombre: [
      '',
      [textoRequeridoValidator, Validators.maxLength(200)],
    ],
    semestreId: ['', [Validators.required]],
    designacion: [
      '',
      [textoRequeridoValidator, Validators.maxLength(60)],
    ],
  });

  constructor() {
    effect(() => {
      const estado = this.store.semestres();
      if (estado.tipo !== 'cargado') {
        return;
      }
      const seleccionado = this.formulario.controls.semestreId.value;
      if (
        seleccionado &&
        !estado.semestres.some((semestre) => semestre.id === seleccionado)
      ) {
        this.formulario.controls.semestreId.reset('');
      }
    });
  }

  ngOnInit(): void {
    this.store.cargarSemestres();
  }

  protected reintentarSemestres(): void {
    this.store.cargarSemestres();
  }

  protected alModificarCampo(): void {
    this.store.limpiarErrorEnvio();
  }

  protected enviar(): void {
    if (this.store.envio().tipo === 'enviando') {
      return;
    }
    this.formulario.markAllAsTouched();
    if (this.formulario.invalid) {
      return;
    }

    const valores = this.formulario.getRawValue();
    const estadoSemestres = this.store.semestres();
    if (
      estadoSemestres.tipo !== 'cargado' ||
      !estadoSemestres.semestres.some(
        (semestre) => semestre.id === valores.semestreId,
      )
    ) {
      this.formulario.controls.semestreId.reset('');
      this.formulario.controls.semestreId.markAsTouched();
      return;
    }

    this.store.registrar({
      materia: {
        codigo: valores.materiaCodigo.trim(),
        nombre: valores.materiaNombre.trim(),
      },
      semestreId: valores.semestreId,
      designacion: valores.designacion.trim(),
    });
  }

  protected mostrarErrorCampo(
    nombreCampo:
      | 'materiaCodigo'
      | 'materiaNombre'
      | 'semestreId'
      | 'designacion',
  ): boolean {
    const control = this.formulario.controls[nombreCampo];
    return control.invalid && (control.touched || control.dirty);
  }
}
