import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { RouterLink } from '@angular/router';

export type EstadoConsultaVariante =
  | 'cargando'
  | 'vacio'
  | 'error'
  | 'no-encontrado';

@Component({
  selector: 'app-estado-consulta',
  imports: [RouterLink],
  templateUrl: './estado-consulta.component.html',
  styleUrl: './estado-consulta.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EstadoConsultaComponent {
  readonly variante = input.required<EstadoConsultaVariante>();
  readonly titulo = input.required<string>();
  readonly mensaje = input<string | null>(null);
  readonly textoAccion = input<string | null>(null);
  readonly enlaceAccion = input<string | readonly string[] | null>(null);
  readonly nivelEncabezado = input<'h1' | 'h2' | 'p'>('h2');
  readonly testId = input<string | null>(null);
  readonly accionTestId = input<string | null>(null);

  readonly accion = output<void>();

  protected readonly esAlerta = computed(
    () =>
      this.variante() === 'error' || this.variante() === 'no-encontrado',
  );

  protected readonly ariaRole = computed(() =>
    this.esAlerta() ? 'alert' : 'status',
  );

  protected readonly ariaLive = computed(() =>
    this.esAlerta() ? 'assertive' : 'polite',
  );

  protected onAccionClick(): void {
    this.accion.emit();
  }
}
