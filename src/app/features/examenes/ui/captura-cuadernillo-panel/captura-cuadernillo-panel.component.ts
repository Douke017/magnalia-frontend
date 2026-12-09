import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import {
  type CargaCuadernilloPayload,
  LIMITES_EXAMENES,
  formatearTamanoBinario,
} from '../../data-access/examenes-contract.types';
import type {
  EnvioCuadernilloEstado,
  NominaCapturaEstado,
} from '../../data-access/examen-detalle.store';

interface PaginaBorrador {
  readonly clave: string;
  readonly archivo: File;
  readonly tamanoTexto: string;
}

const FIRMA_JPEG = [0xff, 0xd8, 0xff] as const;
const FIRMA_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function coincideBytes(bytes: Uint8Array, firma: readonly number[]): boolean {
  if (bytes.length < firma.length) {
    return false;
  }
  return firma.every((valor, idx) => bytes[idx] === valor);
}

async function esImagenJpgOPngValida(archivo: File): Promise<boolean> {
  try {
    const buffer = await archivo.slice(0, 8).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const mime = archivo.type.trim().toLowerCase();
    if (coincideBytes(bytes, FIRMA_JPEG)) {
      return !mime || mime === 'image/jpeg';
    }
    if (coincideBytes(bytes, FIRMA_PNG)) {
      return !mime || mime === 'image/png';
    }
    return false;
  } catch {
    return false;
  }
}

@Component({
  selector: 'app-captura-cuadernillo-panel',
  imports: [ReactiveFormsModule, EstadoConsultaComponent],
  templateUrl: './captura-cuadernillo-panel.component.html',
  styleUrl: './captura-cuadernillo-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CapturaCuadernilloPanelComponent {
  readonly paraleloId = input.required<string>();
  readonly nomina = input.required<NominaCapturaEstado>();
  readonly estadoEnvio = input.required<EnvioCuadernilloEstado>();
  readonly inscripcionPreseleccionada = input<string>('');

  readonly enviar = output<CargaCuadernilloPayload>();
  readonly reintentarNomina = output<void>();
  readonly consultarCuadernillos = output<void>();
  readonly cambioBorrador = output<void>();

  private readonly camaraInput =
    viewChild<ElementRef<HTMLInputElement>>('camaraInput');
  private readonly galeriaInput =
    viewChild<ElementRef<HTMLInputElement>>('galeriaInput');

  protected readonly inscripcionControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required],
  });

  protected readonly paginas = signal<readonly PaginaBorrador[]>([]);
  protected readonly avisoSeleccion = signal<string | null>(null);
  private secuenciaPagina = 0;
  private ultimoPreseleccionado = '';

  protected readonly totalBytes = computed(() =>
    this.paginas().reduce((acc, item) => acc + item.archivo.size, 0),
  );

  protected readonly resumenLote = computed(() => {
    const cantidad = this.paginas().length;
    const total = formatearTamanoBinario(this.totalBytes());
    return `${cantidad} / ${LIMITES_EXAMENES.CUADERNILLO_MAX_PAGINAS} páginas · ${total} / 48 MiB`;
  });

  protected readonly limitePaginasAlcanzado = computed(
    () => this.paginas().length >= LIMITES_EXAMENES.CUADERNILLO_MAX_PAGINAS,
  );

  protected readonly enviando = computed(
    () => this.estadoEnvio().tipo === 'enviando',
  );

  protected readonly enlaceNomina = computed(() => [
    '/paralelos',
    this.paraleloId(),
  ]);

  constructor() {
    effect(() => {
      const estado = this.nomina();
      const preseleccionado = this.inscripcionPreseleccionada().trim();
      if (estado.tipo !== 'cargado') {
        return;
      }
      const seleccionado = this.inscripcionControl.value;
      if (
        seleccionado &&
        !estado.inscripciones.some((item) => item.id === seleccionado)
      ) {
        this.inscripcionControl.reset('');
      }

      if (
        preseleccionado &&
        estado.inscripciones.some((item) => item.id === preseleccionado) &&
        (!this.inscripcionControl.value ||
          preseleccionado !== this.ultimoPreseleccionado)
      ) {
        this.inscripcionControl.setValue(preseleccionado);
        this.ultimoPreseleccionado = preseleccionado;
      }
    });

    effect(() => {
      if (this.enviando()) {
        this.inscripcionControl.disable({ emitEvent: false });
      } else {
        this.inscripcionControl.enable({ emitEvent: false });
      }
    });
  }

  protected alCambiarEstudiante(): void {
    this.ultimoPreseleccionado = this.inscripcionPreseleccionada().trim();
    this.avisoSeleccion.set(null);
    this.cambioBorrador.emit();
  }

  protected abrirCamara(): void {
    const inputEl = this.camaraInput()?.nativeElement;
    if (inputEl && !this.enviando() && !this.limitePaginasAlcanzado()) {
      inputEl.click();
    }
  }

  protected abrirGaleria(): void {
    const inputEl = this.galeriaInput()?.nativeElement;
    if (inputEl && !this.enviando() && !this.limitePaginasAlcanzado()) {
      inputEl.click();
    }
  }

  protected async alSeleccionarFotos(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement | null;
    const archivos = inputEl?.files ? Array.from(inputEl.files) : [];
    if (inputEl) {
      inputEl.value = '';
    }
    if (archivos.length === 0 || this.enviando()) {
      return;
    }

    const actuales = [...this.paginas()];
    let acumuladoBytes = this.totalBytes();
    const errores: string[] = [];
    let agregadas = 0;

    for (const archivo of archivos) {
      if (actuales.length >= LIMITES_EXAMENES.CUADERNILLO_MAX_PAGINAS) {
        errores.push(
          `Se alcanzó el máximo de ${LIMITES_EXAMENES.CUADERNILLO_MAX_PAGINAS} páginas por cuadernillo.`,
        );
        break;
      }
      if (archivo.size === 0) {
        errores.push(`«${archivo.name}» está vacío.`);
        continue;
      }
      if (archivo.size > LIMITES_EXAMENES.CUADERNILLO_MAX_FOTO_BYTES) {
        errores.push(`«${archivo.name}» supera el límite de 8 MiB por foto.`);
        continue;
      }
      if (
        acumuladoBytes + archivo.size >
        LIMITES_EXAMENES.CUADERNILLO_MAX_LOTE_BYTES
      ) {
        errores.push(
          `«${archivo.name}» excede el límite total de 48 MiB del lote.`,
        );
        continue;
      }
      const esValida = await esImagenJpgOPngValida(archivo);
      if (!esValida) {
        errores.push(
          `«${archivo.name}» no es JPG ni PNG (HEIC/WebP no admitidos; en iPhone usa Cámara > Formatos > Más compatible o exporta como JPG).`,
        );
        continue;
      }

      this.secuenciaPagina += 1;
      actuales.push({
        clave: `pag-${this.secuenciaPagina}`,
        archivo,
        tamanoTexto: formatearTamanoBinario(archivo.size),
      });
      acumuladoBytes += archivo.size;
      agregadas += 1;
    }

    if (this.enviando()) {
      return;
    }
    if (agregadas > 0) {
      this.paginas.set(actuales);
      this.cambioBorrador.emit();
    }
    this.avisoSeleccion.set(errores.length > 0 ? errores.join(' ') : null);
  }

  protected moverPagina(indice: number, desplazamiento: -1 | 1): void {
    const destino = indice + desplazamiento;
    const lista = [...this.paginas()];
    if (
      this.enviando() ||
      indice < 0 ||
      destino < 0 ||
      destino >= lista.length
    ) {
      return;
    }
    const [movida] = lista.splice(indice, 1);
    lista.splice(destino, 0, movida);
    this.paginas.set(lista);
    this.avisoSeleccion.set(null);
    this.cambioBorrador.emit();
  }

  protected quitarPagina(indice: number): void {
    if (this.enviando()) {
      return;
    }
    const lista = this.paginas().filter((_, idx) => idx !== indice);
    this.paginas.set(lista);
    this.avisoSeleccion.set(null);
    this.cambioBorrador.emit();
  }

  protected enviarCuadernillo(event?: Event): void {
    event?.preventDefault();
    if (this.enviando()) {
      return;
    }

    const estadoNomina = this.nomina();
    this.inscripcionControl.markAsTouched();
    const inscripcionId = this.inscripcionControl.value;

    if (
      estadoNomina.tipo !== 'cargado' ||
      !estadoNomina.inscripciones.some((item) => item.id === inscripcionId)
    ) {
      this.inscripcionControl.reset('');
      this.inscripcionControl.markAsTouched();
      return;
    }

    const listaPaginas = this.paginas();
    if (listaPaginas.length === 0) {
      this.avisoSeleccion.set(
        'Agrega al menos una fotografía JPG o PNG antes de enviar el cuadernillo.',
      );
      return;
    }

    this.avisoSeleccion.set(null);
    this.enviar.emit({
      inscripcionId,
      paginas: listaPaginas.map((item) => item.archivo),
    });
  }

  protected mostrarErrorEstudiante(): boolean {
    return (
      this.inscripcionControl.invalid &&
      (this.inscripcionControl.touched || this.inscripcionControl.dirty)
    );
  }
}
