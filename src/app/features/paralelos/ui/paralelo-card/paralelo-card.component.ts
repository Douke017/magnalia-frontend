import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { EtiquetaSemestrePipe } from '../../../../shared/pipes/etiqueta-semestre.pipe';
import type { ParaleloResumen } from '../../data-access/paralelo-resumen.model';

@Component({
  selector: 'app-paralelo-card',
  imports: [RouterLink, EtiquetaSemestrePipe],
  templateUrl: './paralelo-card.component.html',
  styleUrl: './paralelo-card.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParaleloCardComponent {
  readonly paralelo = input.required<ParaleloResumen>();

  protected readonly etiquetaAccesible = computed(() => {
    const item = this.paralelo();
    return `${item.materia.nombre}, ${item.materia.codigo}, ${item.designacion}, Semestre ${item.semestre.periodo}`;
  });
}
