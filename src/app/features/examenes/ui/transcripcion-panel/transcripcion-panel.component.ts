import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { PasoTranscrito } from '../../data-access/examenes-contract.types';

@Component({
  selector: 'app-transcripcion-panel',
  standalone: true,
  templateUrl: './transcripcion-panel.component.html',
  styleUrl: './transcripcion-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TranscripcionPanelComponent {
  readonly pasos = input.required<readonly PasoTranscrito[]>();
  readonly paginaActiva = input<number | null>(null);
  readonly seleccionarPagina = output<number>();

  protected readonly ejercicios = computed(() => {
    const porEjercicio = new Map<string, PasoTranscrito[]>();
    for (const paso of this.pasos()) {
      const grupo = porEjercicio.get(paso.ejercicio) ?? [];
      grupo.push(paso);
      porEjercicio.set(paso.ejercicio, grupo);
    }
    return Array.from(porEjercicio, ([ejercicio, pasos]) => ({
      ejercicio,
      pasos: pasos.sort((a, b) => a.pagina - b.pagina || a.paso - b.paso),
    }));
  });
}
