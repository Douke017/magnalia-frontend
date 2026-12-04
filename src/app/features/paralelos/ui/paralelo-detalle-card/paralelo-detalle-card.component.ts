import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { EtiquetaSemestrePipe } from '../../../../shared/pipes/etiqueta-semestre.pipe';
import type { ParaleloResumen } from '../../data-access/paralelo-resumen.model';

@Component({
  selector: 'app-paralelo-detalle-card',
  imports: [EtiquetaSemestrePipe],
  templateUrl: './paralelo-detalle-card.component.html',
  styleUrl: './paralelo-detalle-card.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParaleloDetalleCardComponent {
  readonly paralelo = input.required<ParaleloResumen>();
}
