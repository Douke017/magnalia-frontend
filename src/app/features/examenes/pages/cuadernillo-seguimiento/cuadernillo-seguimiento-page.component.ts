import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import { CuadernilloSeguimientoStore } from '../../data-access/cuadernillo-seguimiento.store';
import {
  ESTADOS_CUADERNILLO_VISUAL,
  type PaginaRecibida,
} from '../../data-access/examenes-contract.types';
import { ObservacionesRevisionPanelComponent } from '../../ui/observaciones-revision-panel/observaciones-revision-panel.component';
import { TranscripcionPanelComponent } from '../../ui/transcripcion-panel/transcripcion-panel.component';

interface PaginaVista {
  readonly numero: number;
  readonly tipoEtiqueta: string;
  readonly estadoTipo: 'inactivo' | 'cargando' | 'listo' | 'error';
  readonly url: string | null;
  readonly errorMensaje: string | null;
}

@Component({
  selector: 'app-cuadernillo-seguimiento-page',
  imports: [
    RouterLink,
    EstadoConsultaComponent,
    TranscripcionPanelComponent,
    ObservacionesRevisionPanelComponent,
  ],
  providers: [CuadernilloSeguimientoStore],
  templateUrl: './cuadernillo-seguimiento-page.component.html',
  styleUrl: './cuadernillo-seguimiento-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CuadernilloSeguimientoPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly originales = viewChildren<ElementRef<HTMLElement>>('paginaOriginal');
  protected readonly store = inject(CuadernilloSeguimientoStore);

  protected readonly paraleloId = signal('');
  protected readonly examenId = signal('');
  protected readonly paginaActiva = signal<number | null>(null);

  protected readonly falloCompilacion = computed(() => {
    const detalle = this.store.detalle();
    return (
      detalle.tipo === 'cargado' &&
      detalle.cuadernillo.estado === 'FALLIDO' &&
      detalle.cuadernillo.incidencia.some((item) => item.codigo === 'COMPILACION_FALLIDA')
    );
  });

  protected readonly enlaceExamen = computed(() => [
    '/paralelos',
    this.paraleloId(),
    'examenes',
    this.examenId(),
  ]);

  protected readonly metaEstado = computed(() => {
    const estado = this.store.detalle();
    if (estado.tipo !== 'cargado') {
      return null;
    }
    return ESTADOS_CUADERNILLO_VISUAL[estado.cuadernillo.estado];
  });

  protected readonly paginasVista = computed<readonly PaginaVista[]>(() => {
    const estado = this.store.detalle();
    if (estado.tipo !== 'cargado') {
      return [];
    }
    const previews = this.store.paginasPreview();
    return [...estado.cuadernillo.paginas]
      .sort((a, b) => a.numero - b.numero)
      .map((pagina: PaginaRecibida) => {
        const preview = previews[pagina.numero];
        return {
          numero: pagina.numero,
          tipoEtiqueta: pagina.tipo === 'image/png' ? 'PNG' : 'JPEG',
          estadoTipo: preview?.tipo ?? 'inactivo',
          url: preview?.tipo === 'listo' ? preview.url : null,
          errorMensaje: preview?.tipo === 'error' ? preview.mensaje : null,
        };
      });
  });

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        map((params) => ({
          paraleloId: params.get('id') ?? '',
          examenId: params.get('examenId') ?? '',
          cuadernilloId: params.get('cuadernilloId') ?? '',
        })),
        distinctUntilChanged(
          (a, b) =>
            a.paraleloId === b.paraleloId &&
            a.examenId === b.examenId &&
            a.cuadernilloId === b.cuadernilloId,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ paraleloId, examenId, cuadernilloId }) => {
        this.paraleloId.set(paraleloId);
        this.examenId.set(examenId);
        this.paginaActiva.set(null);
        this.store.cargar(paraleloId, examenId, cuadernilloId);
      });
  }

  protected seleccionarPagina(numero: number): void {
    const original = this.originales().find(
      ({ nativeElement }) => nativeElement.dataset['pagina'] === String(numero),
    )?.nativeElement;
    if (original) {
      this.paginaActiva.set(numero);
      this.store.verPagina(numero);
      original.focus({ preventScroll: true });
      original.scrollIntoView?.({ block: 'start' });
    }
  }
}
