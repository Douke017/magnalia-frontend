import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import {
  AbstractControl,
  FormControl,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import type { ElementoFase1 } from '../../../../core/contracts/openapi.generated';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import {
  ElementosParaleloStore,
  MAX_ELEMENTOS_COMPETENCIA,
  MIN_ELEMENTOS_COMPETENCIA,
} from '../../data-access/elementos-paralelo.store';

interface BorradorRanura {
  readonly id: number;
  readonly control: FormControl<string>;
}

type RanuraElementoVista =
  | {
      readonly tipo: 'registrado';
      readonly clave: string;
      readonly numero: number;
      readonly elemento: ElementoFase1;
    }
  | {
      readonly tipo: 'disponible';
      readonly clave: string;
      readonly numero: number;
      readonly borradorId: number;
      readonly control: FormControl<string>;
      readonly placeholder: string;
    };

const PLACEHOLDERS_ELEMENTO: readonly [string, string, string, string] = [
  'Ej. Límites y continuidad',
  'Ej. Derivadas y aplicaciones',
  'Ej. Integrales definidas',
  'Ej. Series y ecuaciones diferenciales',
];

function nombreNoVacioValidator(
  control: AbstractControl<string>,
): ValidationErrors | null {
  return control.value.trim().length > 0 ? null : { requerido: true };
}

function crearControlRanura(): FormControl<string> {
  return new FormControl('', {
    nonNullable: true,
    validators: [nombreNoVacioValidator, Validators.maxLength(160)],
  });
}

function seleccionarBorradoresVisibles(
  borradores: readonly BorradorRanura[],
  cantidad: number,
): readonly BorradorRanura[] {
  if (cantidad <= 0) {
    return [];
  }
  if (borradores.length <= cantidad) {
    return borradores;
  }

  const activos = [...borradores];
  for (let i = activos.length - 1; i >= 0 && activos.length > cantidad; i--) {
    if (activos[i].control.value.trim().length === 0) {
      activos.splice(i, 1);
    }
  }
  return activos.slice(0, cantidad);
}

@Component({
  selector: 'app-elementos-panel',
  imports: [ReactiveFormsModule, EstadoConsultaComponent],
  providers: [ElementosParaleloStore],
  templateUrl: './elementos-panel.component.html',
  styleUrl: './elementos-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ElementosPanelComponent {
  readonly paraleloId = input.required<string>();

  protected readonly store = inject(ElementosParaleloStore);
  protected readonly minElementos = MIN_ELEMENTOS_COMPETENCIA;
  protected readonly maxElementos = MAX_ELEMENTOS_COMPETENCIA;

  private siguienteBorradorId = 1;
  private readonly ranurasObjetivo = signal<number>(MIN_ELEMENTOS_COMPETENCIA);
  private readonly borradores = signal<readonly BorradorRanura[]>(
    this.crearLoteBorradores(MIN_ELEMENTOS_COMPETENCIA),
  );

  protected readonly totalRanurasVisibles = computed(() =>
    Math.min(
      MAX_ELEMENTOS_COMPETENCIA,
      Math.max(this.ranurasObjetivo(), this.store.totalElementos()),
    ),
  );

  protected readonly puedeHabilitarMas = computed(
    () => this.totalRanurasVisibles() < MAX_ELEMENTOS_COMPETENCIA,
  );

  protected readonly puedeQuitarCuarto = computed(
    () =>
      this.totalRanurasVisibles() > MIN_ELEMENTOS_COMPETENCIA &&
      this.store.totalElementos() <= MIN_ELEMENTOS_COMPETENCIA,
  );

  protected readonly ranuras = computed<readonly RanuraElementoVista[]>(() => {
    const estado = this.store.estado();
    if (estado.tipo !== 'vacio' && estado.tipo !== 'cargado') {
      return [];
    }

    const elementos = estado.tipo === 'cargado' ? estado.elementos : [];
    const limiteVisible = this.totalRanurasVisibles();
    const vista: RanuraElementoVista[] = elementos.map((elemento, indice) => ({
      tipo: 'registrado',
      clave: `reg-${elemento.id}`,
      numero: indice + 1,
      elemento,
    }));

    const disponiblesNecesarios = Math.max(0, limiteVisible - elementos.length);
    const borradoresVisibles = seleccionarBorradoresVisibles(
      this.borradores(),
      disponiblesNecesarios,
    );

    borradoresVisibles.forEach((borrador, offset) => {
      const numero = elementos.length + offset + 1;
      vista.push({
        tipo: 'disponible',
        clave: `borrador-${borrador.id}`,
        numero,
        borradorId: borrador.id,
        control: borrador.control,
        placeholder:
          PLACEHOLDERS_ELEMENTO[numero - 1] ?? PLACEHOLDERS_ELEMENTO[3],
      });
    });

    return vista;
  });

  constructor() {
    effect(() => {
      const id = this.paraleloId();
      untracked(() => {
        this.ranurasObjetivo.set(MIN_ELEMENTOS_COMPETENCIA);
        this.borradores.set(
          this.crearLoteBorradores(MIN_ELEMENTOS_COMPETENCIA),
        );
      });
      this.store.cargar(id);
    });

    effect(() => {
      const disponiblesNecesarios = Math.max(
        0,
        this.totalRanurasVisibles() - this.store.totalElementos(),
      );
      untracked(() => {
        const actuales = this.borradores();
        if (actuales.length < disponiblesNecesarios) {
          this.borradores.set([
            ...actuales,
            ...this.crearLoteBorradores(
              disponiblesNecesarios - actuales.length,
            ),
          ]);
        }
      });
    });

    effect(() => {
      const estadoAlta = this.store.alta();
      if (estadoAlta.tipo !== 'guardado' || estadoAlta.borradorId === null) {
        return;
      }
      const borradorIdConfirmado = estadoAlta.borradorId;
      untracked(() => {
        const actuales = this.borradores();
        const objetivo = actuales.find((b) => b.id === borradorIdConfirmado);
        if (!objetivo || objetivo.control.value !== estadoAlta.valorEnviado) {
          return;
        }
        const restantes = actuales.filter((b) => b.id !== borradorIdConfirmado);
        const disponiblesNecesarios = Math.max(
          0,
          this.totalRanurasVisibles() - this.store.totalElementos(),
        );
        const faltantes = Math.max(0, disponiblesNecesarios - restantes.length);
        this.borradores.set([
          ...restantes,
          ...this.crearLoteBorradores(faltantes),
        ]);
      });
    });
  }

  protected habilitarCuartoElemento(): void {
    this.ranurasObjetivo.set(MAX_ELEMENTOS_COMPETENCIA);
  }

  protected quitarCuartoElemento(): void {
    this.ranurasObjetivo.set(MIN_ELEMENTOS_COMPETENCIA);
    const disponiblesObjetivo = Math.max(
      0,
      MIN_ELEMENTOS_COMPETENCIA - this.store.totalElementos(),
    );
    const actuales = this.borradores();
    if (actuales.length > disponiblesObjetivo) {
      this.borradores.set(actuales.slice(0, disponiblesObjetivo));
    }
    this.store.limpiarEstadoAlta();
  }

  protected reintentar(): void {
    this.store.reintentar();
  }

  protected alEscribir(): void {
    this.store.limpiarEstadoAlta();
  }

  protected agregar(event: Event, borradorId: number): void {
    event.preventDefault();
    if (
      this.store.alta().tipo === 'guardando' ||
      this.store.eliminandoId() !== null ||
      this.store.cupoCompleto()
    ) {
      return;
    }
    const borrador = this.borradores().find((b) => b.id === borradorId);
    if (!borrador) {
      return;
    }
    borrador.control.markAsTouched();
    if (borrador.control.invalid) {
      return;
    }
    this.store.agregar(borrador.id, borrador.control.value);
  }

  protected eliminar(elemento: ElementoFase1): void {
    this.store.eliminar(elemento);
  }

  protected mostrarErrorRanura(control: FormControl<string>): boolean {
    return control.invalid && (control.touched || control.dirty);
  }

  private crearLoteBorradores(cantidad: number): readonly BorradorRanura[] {
    return Array.from({ length: cantidad }, () => ({
      id: this.siguienteBorradorId++,
      control: crearControlRanura(),
    }));
  }
}
