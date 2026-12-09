import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import {
  ESTADOS_REFERENCIA_VISUAL,
  type ExamenFase1,
  LIMITES_EXAMENES,
  formatearTamanoBinario,
} from '../../data-access/examenes-contract.types';
import { ExamenesParaleloStore } from '../../data-access/examenes-paralelo.store';

interface ExamenResumenVista {
  readonly id: string;
  readonly titulo: string;
  readonly elementoNombre: string;
  readonly puntajeTexto: string;
  readonly estadoEtiqueta: string;
  readonly estadoTono: 'progreso' | 'ok' | 'aviso' | 'error';
  readonly enlace: readonly string[];
  readonly queryParams: Readonly<{ inscripcionId: string }> | null;
}

function textoRequeridoValidator(
  control: AbstractControl<string>,
): ValidationErrors | null {
  return control.value.trim().length > 0 ? null : { requerido: true };
}

function puntajeOpcionalValidator(
  control: AbstractControl<number | null>,
): ValidationErrors | null {
  const valor = control.value;
  if (valor === null) {
    return null;
  }
  if (
    typeof valor !== 'number' ||
    !Number.isFinite(valor) ||
    valor <= 0 ||
    valor > LIMITES_EXAMENES.PUNTAJE_MAXIMO_LIMITE
  ) {
    return { puntajeInvalido: true };
  }
  return null;
}

@Component({
  selector: 'app-examenes-paralelo-page',
  imports: [ReactiveFormsModule, RouterLink, EstadoConsultaComponent],
  providers: [ExamenesParaleloStore],
  templateUrl: './examenes-paralelo-page.component.html',
  styleUrl: './examenes-paralelo-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExamenesParaleloPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly store = inject(ExamenesParaleloStore);

  private readonly archivoInput =
    viewChild<ElementRef<HTMLInputElement>>('archivoInput');

  protected readonly paraleloId = signal('');
  protected readonly inscripcionId = signal('');
  protected readonly archivoSeleccionado = signal<File | null>(null);
  protected readonly errorArchivo = signal<string | null>(null);

  protected readonly formulario = this.fb.group({
    elementoId: ['', [Validators.required]],
    titulo: ['', [textoRequeridoValidator, Validators.maxLength(180)]],
    puntajeMaximo: this.fb.control<number | null>(null, [
      puntajeOpcionalValidator,
    ]),
  });

  protected readonly enlaceParalelo = computed(() => [
    '/paralelos',
    this.paraleloId(),
  ]);

  protected readonly tamanoArchivo = computed(() => {
    const archivo = this.archivoSeleccionado();
    return archivo ? formatearTamanoBinario(archivo.size) : '';
  });

  protected readonly enviando = computed(
    () => this.store.envio().tipo === 'enviando',
  );

  protected readonly examenesVista = computed<readonly ExamenResumenVista[]>(
    () => {
      const estado = this.store.examenes();
      if (estado.tipo !== 'cargado') {
        return [];
      }
      const paraleloId = this.paraleloId();
      const inscripcionActual = this.inscripcionId();
      const queryParams = inscripcionActual
        ? { inscripcionId: inscripcionActual }
        : null;
      const nombresElementos = this.store.nombresElementosPorId();
      return estado.examenes.map((examen: ExamenFase1) => {
        const meta = ESTADOS_REFERENCIA_VISUAL[examen.estadoReferencia];
        return {
          id: examen.id,
          titulo: examen.titulo,
          elementoNombre:
            nombresElementos.get(examen.elementoId) ?? 'Elemento del paralelo',
          puntajeTexto:
            examen.puntajeMaximo !== null
              ? `Escala orientativa: ${examen.puntajeMaximo} pts`
              : 'Sin escala de puntaje',
          estadoEtiqueta: meta.etiqueta,
          estadoTono: meta.tono,
          enlace: ['/paralelos', paraleloId, 'examenes', examen.id],
          queryParams,
        };
      });
    },
  );

  constructor() {
    effect(() => {
      const estado = this.store.elementos();
      if (estado.tipo !== 'cargado') {
        return;
      }
      const seleccionado = this.formulario.controls.elementoId.value;
      if (
        seleccionado &&
        !estado.elementos.some((item) => item.id === seleccionado)
      ) {
        this.formulario.controls.elementoId.reset('');
      }
    });
  }

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        map((params) => params.get('id') ?? ''),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((id) => {
        this.paraleloId.set(id);
        this.archivoSeleccionado.set(null);
        this.errorArchivo.set(null);
        this.limpiarInputArchivo();
        this.store.cargar(id);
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

  protected alModificarCampo(): void {
    this.store.invalidarIntento();
  }

  protected alSeleccionarArchivo(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    const archivo = inputEl?.files?.[0] ?? null;
    this.archivoSeleccionado.set(archivo);
    this.errorArchivo.set(null);
    this.store.invalidarIntento();
  }

  protected enviar(event?: Event): void {
    event?.preventDefault();
    if (this.enviando()) {
      return;
    }

    this.formulario.markAllAsTouched();
    const archivo = this.archivoSeleccionado();
    if (!archivo) {
      this.errorArchivo.set('Adjunta el enunciado en PDF, JPG o PNG.');
    } else {
      this.errorArchivo.set(null);
    }

    const estadoElementos = this.store.elementos();
    const valores = this.formulario.getRawValue();
    if (
      estadoElementos.tipo !== 'cargado' ||
      !estadoElementos.elementos.some((el) => el.id === valores.elementoId)
    ) {
      this.formulario.controls.elementoId.reset('');
      this.formulario.controls.elementoId.markAsTouched();
      return;
    }

    if (this.formulario.invalid || !archivo) {
      return;
    }

    this.store.registrar(
      {
        elementoId: valores.elementoId,
        titulo: valores.titulo.trim(),
        archivo,
        puntajeMaximo: valores.puntajeMaximo,
      },
      this.inscripcionId() || null,
    );
  }

  protected mostrarErrorCampo(
    campo: 'elementoId' | 'titulo' | 'puntajeMaximo',
  ): boolean {
    const control = this.formulario.controls[campo];
    return control.invalid && (control.touched || control.dirty);
  }

  private limpiarInputArchivo(): void {
    const inputEl = this.archivoInput()?.nativeElement;
    if (inputEl) {
      inputEl.value = '';
    }
  }
}
