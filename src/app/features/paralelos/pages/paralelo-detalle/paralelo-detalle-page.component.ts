import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import { ParaleloDetalleStore } from '../../data-access/paralelo-detalle.store';
import { ParaleloDetalleCardComponent } from '../../ui/paralelo-detalle-card/paralelo-detalle-card.component';

@Component({
  selector: 'app-paralelo-detalle-page',
  imports: [EstadoConsultaComponent, ParaleloDetalleCardComponent],
  providers: [ParaleloDetalleStore],
  templateUrl: './paralelo-detalle-page.component.html',
  styleUrl: './paralelo-detalle-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParaleloDetallePageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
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
}
