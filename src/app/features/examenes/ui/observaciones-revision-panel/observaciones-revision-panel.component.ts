import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type {
  EjercicioReferencia,
  EstadoCuadernillo,
  IncidenciaProceso,
  ObservacionFase1,
} from '../../data-access/examenes-contract.types';

function claveEjercicio(ejercicio: string): string {
  // Conserva la misma identidad que ComparadorAritmetico en el backend.
  const etiqueta = ejercicio
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/^(?:ejercicio|problema|inciso)\s+/u, '');
  return (
    /^(\d+[a-z]?(?:\.\d+[a-z]?)*)(?:$|\s*[.:)–—-]\s*|\s+)/u.exec(etiqueta)?.[1] ?? etiqueta
  );
}

@Component({
  selector: 'app-observaciones-revision-panel',
  standalone: true,
  templateUrl: './observaciones-revision-panel.component.html',
  styleUrl: './observaciones-revision-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ObservacionesRevisionPanelComponent {
  readonly observaciones = input.required<readonly ObservacionFase1[]>();
  readonly referencia = input<readonly EjercicioReferencia[]>([]);
  readonly estado = input.required<EstadoCuadernillo>();
  readonly puntajeEstimado = input.required<number | null>();
  readonly puntajeMaximo = input.required<number | null>();
  readonly incidencia = input<readonly IncidenciaProceso[]>([]);
  readonly seleccionarPagina = output<number>();

  protected readonly categorias = {
    ERROR_SUSTENTADO: { texto: 'Error sustentado', clase: 'estado-badge--error' },
    DUDA_DE_LECTURA: { texto: 'Duda de lectura', clase: 'estado-badge--aviso' },
    PROCEDIMIENTO_POR_REVISAR: {
      texto: 'Procedimiento por revisar',
      clase: 'estado-badge--progreso',
    },
  } satisfies Record<ObservacionFase1['categoria'], { texto: string; clase: string }>;

  protected readonly lecturaDudosaSinEstimacion = computed(
    () =>
      this.estado() === 'LISTO' &&
      this.puntajeEstimado() === null &&
      this.incidencia().some(({ codigo }) => codigo === 'LECTURA_DUDOSA'),
  );

  protected readonly ejercicios = computed(() => {
    const porEjercicio = new Map<string, ObservacionFase1[]>();
    for (const observacion of this.observaciones()) {
      const grupo = porEjercicio.get(observacion.ejercicio) ?? [];
      grupo.push(observacion);
      porEjercicio.set(observacion.ejercicio, grupo);
    }
    const referencia = this.referencia();
    return Array.from(porEjercicio, ([ejercicio, observaciones]) => {
      const clave = claveEjercicio(ejercicio);
      return {
        ejercicio,
        observaciones,
        referencias: referencia.filter((entrada) => claveEjercicio(entrada.ejercicio) === clave),
      };
    });
  });
}
