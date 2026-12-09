import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import { NominaParaleloStore } from '../../data-access/nomina-paralelo.store';

interface FilaRechazadaVista {
  readonly clave: string;
  readonly etiqueta: string;
  readonly descripcion: string;
}

interface FilaEstudianteVista {
  readonly id: string;
  readonly numero: number;
  readonly nombre: string;
  readonly correo: string;
  readonly enlaceRevisar: readonly string[];
  readonly consultaRevisar: Readonly<{ inscripcionId: string }>;
}

const TEXTOS_FILA_NOMINA: Readonly<Record<string, string>> = {
  NOMINA_VACIA:
    'El archivo solo contiene la cabecera y no tiene filas de estudiantes para importar.',
  CABECERA_INVALIDA:
    'La cabecera debe tener exactamente las columnas «nombre» y «correo».',
  NOMBRE_REQUERIDO: 'Falta el nombre completo del estudiante.',
  CORREO_INVALIDO: 'El correo electrónico no tiene un formato válido.',
  IDENTIDAD_EN_CONFLICTO:
    'El correo entra en conflicto con otra identidad registrada o con otra fila del archivo.',
};

function formatearTamanoArchivo(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  return `${bytes} B`;
}

@Component({
  selector: 'app-nomina-panel',
  imports: [EstadoConsultaComponent, RouterLink],
  providers: [NominaParaleloStore],
  templateUrl: './nomina-panel.component.html',
  styleUrl: './nomina-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NominaPanelComponent {
  readonly paraleloId = input.required<string>();

  protected readonly store = inject(NominaParaleloStore);
  private readonly archivoInput =
    viewChild<ElementRef<HTMLInputElement>>('archivoInput');

  protected readonly archivoSeleccionado = signal<File | null>(null);

  protected readonly tamanoArchivoSeleccionado = computed(() => {
    const archivo = this.archivoSeleccionado();
    return archivo ? formatearTamanoArchivo(archivo.size) : '';
  });

  protected readonly estudiantesVista = computed<readonly FilaEstudianteVista[]>(
    () => {
      const estado = this.store.lista();
      if (estado.tipo !== 'cargado') {
        return [];
      }
      const enlaceBase = ['/paralelos', this.paraleloId(), 'examenes'] as const;
      return estado.inscripciones.map((estudiante, idx) => ({
        id: estudiante.id,
        numero: idx + 1,
        nombre: estudiante.nombre,
        correo: estudiante.correo,
        enlaceRevisar: enlaceBase,
        consultaRevisar: { inscripcionId: estudiante.id },
      }));
    },
  );

  protected readonly filasRechazadas = computed<readonly FilaRechazadaVista[]>(
    () => {
      const estado = this.store.importacion();
      if (estado.tipo !== 'error-rechazado' || estado.filas.length === 0) {
        return [];
      }
      return estado.filas.map((errorFila, indice) => ({
        clave: `${errorFila.fila}-${errorFila.codigo}-${indice}`,
        etiqueta:
          errorFila.codigo === 'NOMINA_VACIA'
            ? 'Archivo sin datos'
            : `Fila ${errorFila.fila}`,
        descripcion:
          TEXTOS_FILA_NOMINA[errorFila.codigo] ??
          `Observación en el registro (${errorFila.codigo}).`,
      }));
    },
  );

  constructor() {
    effect(() => {
      const id = this.paraleloId();
      untracked(() => {
        this.archivoSeleccionado.set(null);
        this.limpiarInputArchivo();
      });
      this.store.cargar(id);
    });
  }

  protected reintentarCarga(): void {
    this.store.reintentarCarga();
  }

  protected alSeleccionarArchivo(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    const archivo = inputEl?.files?.[0] ?? null;
    this.archivoSeleccionado.set(archivo);
    if (archivo) {
      this.store.limpiarResultadoImportacion();
    }
  }

  protected importar(): void {
    const archivo = this.archivoSeleccionado();
    if (!archivo) {
      return;
    }

    if (this.store.importarArchivo(archivo)) {
      this.archivoSeleccionado.set(null);
      this.limpiarInputArchivo();
    }
  }

  protected elegirOtroArchivo(): void {
    this.archivoSeleccionado.set(null);
    this.limpiarInputArchivo();
    const inputEl = this.archivoInput()?.nativeElement;
    if (inputEl) {
      inputEl.focus();
      inputEl.click();
    }
  }

  private limpiarInputArchivo(): void {
    const inputEl = this.archivoInput()?.nativeElement;
    if (inputEl) {
      inputEl.value = '';
    }
  }
}
