import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ConteoAsignacionesPipe } from '../../../../shared/pipes/conteo-asignaciones.pipe';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import { MisParalelosStore } from '../../data-access/mis-paralelos.store';
import { ParaleloCardComponent } from '../../ui/paralelo-card/paralelo-card.component';

@Component({
  selector: 'app-mis-paralelos-page',
  imports: [
    RouterLink,
    EstadoConsultaComponent,
    ParaleloCardComponent,
    ConteoAsignacionesPipe,
  ],
  providers: [MisParalelosStore],
  templateUrl: './mis-paralelos-page.component.html',
  styleUrl: './mis-paralelos-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MisParalelosPageComponent implements OnInit {
  protected readonly store = inject(MisParalelosStore);

  ngOnInit(): void {
    this.store.cargar();
  }

  protected reintentar(): void {
    this.store.cargar();
  }
}
