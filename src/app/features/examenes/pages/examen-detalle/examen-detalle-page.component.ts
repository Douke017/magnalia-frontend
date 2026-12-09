import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import {
  type CargaCuadernilloPayload,
  ESTADOS_CUADERNILLO_VISUAL,
  ESTADOS_REFERENCIA_VISUAL,
} from '../../data-access/examenes-contract.types';
import { ExamenDetalleStore } from '../../data-access/examen-detalle.store';
import { CapturaCuadernilloPanelComponent } from '../../ui/captura-cuadernillo-panel/captura-cuadernillo-panel.component';

interface CuadernilloListaVista {
  readonly id: string;
  readonly estudianteNombre: string;
  readonly estudianteCorreo: string;
  readonly versionTexto: string;
  readonly estadoEtiqueta: string;
  readonly estadoTono: 'progreso' | 'ok' | 'aviso' | 'error';
  readonly enlace: readonly string[];
}

@Component({
  selector: 'app-examen-detalle-page',
  imports: [
    RouterLink,
    EstadoConsultaComponent,
    CapturaCuadernilloPanelComponent,
  ],
  providers: [ExamenDetalleStore],
  templateUrl: './examen-detalle-page.component.html',
  styleUrl: './examen-detalle-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExamenDetallePageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ExamenDetalleStore);

  protected readonly paraleloId = signal('');
  protected readonly examenId = signal('');
  protected readonly inscripcionId = signal('');

  protected readonly enlaceExamenes = computed(() => [
    '/paralelos',
    this.paraleloId(),
    'examenes',
  ]);

  protected readonly consultaExamenes = computed(() => {
    const id = this.inscripcionId();
    return id ? { inscripcionId: id } : null;
  });

  protected readonly metaReferencia = computed(() => {
    const estado = this.store.examen();
    if (estado.tipo !== 'cargado') {
      return null;
    }
    return ESTADOS_REFERENCIA_VISUAL[estado.examen.estadoReferencia];
  });

  protected readonly cuadernillosVista = computed<
    readonly CuadernilloListaVista[]
  >(() => {
    const estado = this.store.cuadernillos();
    if (estado.tipo !== 'cargado') {
      return [];
    }
    const pId = this.paraleloId();
    const eId = this.examenId();
    const mapa = this.store.inscripcionesPorId();
    return estado.cuadernillos.map((item) => {
      const est = mapa.get(item.inscripcionId);
      const meta = ESTADOS_CUADERNILLO_VISUAL[item.estado];
      return {
        id: item.id,
        estudianteNombre: est?.nombre ?? 'Estudiante inscrito',
        estudianteCorreo: est?.correo ?? '',
        versionTexto: `v${item.version}`,
        estadoEtiqueta: meta.etiqueta,
        estadoTono: meta.tono,
        enlace: ['/paralelos', pId, 'examenes', eId, 'cuadernillos', item.id],
      };
    });
  });

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        map((params) => ({
          paraleloId: params.get('id') ?? '',
          examenId: params.get('examenId') ?? '',
        })),
        distinctUntilChanged(
          (a, b) => a.paraleloId === b.paraleloId && a.examenId === b.examenId,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ paraleloId, examenId }) => {
        this.paraleloId.set(paraleloId);
        this.examenId.set(examenId);
        this.store.cargar(paraleloId, examenId);
      });

    this.route.queryParamMap
      ?.pipe(
        map((params) => params.get('inscripcionId')?.trim() ?? ''),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((inscripcionId) => {
        this.inscripcionId.set(inscripcionId);
      });
  }

  protected alEnviarCuadernillo(payload: CargaCuadernilloPayload): void {
    this.store.enviarCuadernillo(payload);
  }
}
