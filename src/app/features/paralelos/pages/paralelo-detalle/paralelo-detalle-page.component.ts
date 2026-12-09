import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import { ParaleloDetalleStore } from '../../data-access/paralelo-detalle.store';
import { ElementosPanelComponent } from '../../ui/elementos-panel/elementos-panel.component';
import { NominaPanelComponent } from '../../ui/nomina-panel/nomina-panel.component';
import { ParaleloDetalleCardComponent } from '../../ui/paralelo-detalle-card/paralelo-detalle-card.component';

@Component({
  selector: 'app-paralelo-detalle-page',
  imports: [
    RouterLink,
    EstadoConsultaComponent,
    ParaleloDetalleCardComponent,
    ElementosPanelComponent,
    NominaPanelComponent,
  ],
  providers: [ParaleloDetalleStore],
  templateUrl: './paralelo-detalle-page.component.html',
  styleUrl: './paralelo-detalle-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParaleloDetallePageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  protected readonly store = inject(ParaleloDetalleStore);

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        map((params) => params.get('id') ?? ''),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((id) => {
        this.store.cargar(id);
      });
  }

  protected reintentar(): void {
    this.store.reintentar();
  }

  protected irASeccion(event: Event, seccionId: string): void {
    event.preventDefault();
    const objetivo = this.document.getElementById(seccionId);
    if (objetivo) {
      objetivo.focus();
      objetivo.scrollIntoView?.({ block: 'start' });
    }
  }
}
