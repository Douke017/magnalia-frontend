import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { EtiquetaSemestrePipe } from '../../../../shared/pipes/etiqueta-semestre.pipe';
import { EstadoConsultaComponent } from '../../../../shared/ui/estado-consulta/estado-consulta.component';
import { NuevoParaleloStore } from '../../data-access/nuevo-paralelo.store';

interface OpcionNivelMateria {
  readonly valor: string;
  readonly etiqueta: string;
}

const OPCIONES_NIVEL: readonly OpcionNivelMateria[] = [
  { valor: '', etiqueta: 'Sin nivel' },
  { valor: 'I', etiqueta: 'I' },
  { valor: 'II', etiqueta: 'II' },
  { valor: 'III', etiqueta: 'III' },
  { valor: 'IV', etiqueta: 'IV' },
  { valor: 'V', etiqueta: 'V' },
];

const NUMEROS_PARALELO: readonly number[] = [1, 2, 3, 4, 5, 6, 7];
const MATERIA_NOMBRE_MAX_LENGTH = 200;
const MATERIA_NOMBRE_CHARS_REGEX = /^\p{L}+(?: \p{L}+)*$/u;
const STRICT_ROMAN_NUMERAL_REGEX =
  /^(?=[MDCLXVI])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/i;
const ALLOWED_ROMAN_LEVELS = new Set(['I', 'II', 'III', 'IV', 'V']);

function normalizarTexto(valor: string): string {
  return valor.normalize('NFC').trim().replace(/\s+/g, ' ');
}

function componerNombreMateria(baseCruda: string, nivelCrudo: string): string {
  const base = normalizarTexto(baseCruda);
  const nivel = nivelCrudo.trim();
  if (!base) {
    return '';
  }
  return nivel ? `${base} ${nivel}` : base;
}

function soloLetrasNombreValidator(
  control: AbstractControl<string>,
): ValidationErrors | null {
  const limpio = normalizarTexto(control.value);
  if (!limpio) {
    return { requerido: true };
  }
  if (!MATERIA_NOMBRE_CHARS_REGEX.test(limpio)) {
    return { soloLetras: true };
  }
  const tokens = limpio.split(' ');
  const ultimoToken = tokens[tokens.length - 1];
  if (
    tokens.length > 1 &&
    STRICT_ROMAN_NUMERAL_REGEX.test(ultimoToken) &&
    !ALLOWED_ROMAN_LEVELS.has(ultimoToken.toUpperCase())
  ) {
    return { romanoInvalido: true };
  }
  return null;
}

function longitudNombreCompuestoValidator(
  group: AbstractControl,
): ValidationErrors | null {
  const base = String(group.get('materiaNombreBase')?.value ?? '');
  const nivel = String(group.get('materiaNivel')?.value ?? '');
  return componerNombreMateria(base, nivel).length > MATERIA_NOMBRE_MAX_LENGTH
    ? { nombreCompuestoLargo: true }
    : null;
}

@Component({
  selector: 'app-nuevo-paralelo-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    EstadoConsultaComponent,
    EtiquetaSemestrePipe,
  ],
  providers: [NuevoParaleloStore],
  templateUrl: './nuevo-paralelo-page.component.html',
  styleUrl: './nuevo-paralelo-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NuevoParaleloPageComponent implements OnInit {
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly store = inject(NuevoParaleloStore);

  protected readonly opcionesNivel = OPCIONES_NIVEL;
  protected readonly numerosParalelo = NUMEROS_PARALELO;

  protected readonly formulario = this.fb.group(
    {
      materiaSigla: [
        '',
        [Validators.required, Validators.pattern(/^[A-Za-z]{3}$/)],
      ],
      materiaNumero: [
        '',
        [Validators.required, Validators.pattern(/^\d{3}$/)],
      ],
      materiaNombreBase: ['', [soloLetrasNombreValidator]],
      materiaNivel: [''],
      semestreId: ['', [Validators.required]],
      paraleloNumero: [
        '',
        [Validators.required, Validators.pattern(/^[1-7]$/)],
      ],
    },
    { validators: [longitudNombreCompuestoValidator] },
  );

  private readonly tickVista = signal(0);
  private semestrePreseleccionado = false;

  protected readonly codigoCompuesto = computed(() => {
    this.tickVista();
    const sigla = this.formulario.controls.materiaSigla.value
      .trim()
      .toUpperCase();
    const numero = this.formulario.controls.materiaNumero.value.trim();
    if (!sigla && !numero) {
      return '';
    }
    return `${sigla || '___'}-${numero || '___'}`;
  });

  protected readonly nombreCompuesto = computed(() => {
    this.tickVista();
    return componerNombreMateria(
      this.formulario.controls.materiaNombreBase.value,
      this.formulario.controls.materiaNivel.value,
    );
  });

  constructor() {
    effect(() => {
      const estado = this.store.semestres();
      if (estado.tipo !== 'cargado') {
        return;
      }
      const seleccionado = this.formulario.controls.semestreId.value;
      if (
        seleccionado &&
        !estado.semestres.some((semestre) => semestre.id === seleccionado)
      ) {
        this.formulario.controls.semestreId.reset('');
        return;
      }
      if (!seleccionado && !this.semestrePreseleccionado) {
        const vigente = estado.semestres.find((semestre) => semestre.vigente);
        if (vigente) {
          this.formulario.controls.semestreId.setValue(vigente.id);
        }
        this.semestrePreseleccionado = true;
      }
    });
  }

  ngOnInit(): void {
    this.store.cargarSemestres();
  }

  protected reintentarSemestres(): void {
    this.store.cargarSemestres();
  }

  protected alEscribirSigla(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    if (inputEl) {
      const limpio = inputEl.value
        .replace(/[^A-Za-z]/g, '')
        .toUpperCase()
        .slice(0, 3);
      if (limpio !== inputEl.value) {
        this.formulario.controls.materiaSigla.setValue(limpio);
      }
    }
    this.alModificarCampo();
  }

  protected alEscribirNumeroCodigo(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    if (inputEl) {
      const limpio = inputEl.value.replace(/\D/g, '').slice(0, 3);
      if (limpio !== inputEl.value) {
        this.formulario.controls.materiaNumero.setValue(limpio);
      }
    }
    this.alModificarCampo();
  }

  protected alModificarCampo(): void {
    this.tickVista.update((n) => n + 1);
    this.store.limpiarErrorEnvio();
  }

  protected enviar(): void {
    if (this.store.envio().tipo === 'enviando') {
      return;
    }
    this.formulario.markAllAsTouched();
    if (this.formulario.invalid) {
      return;
    }

    const valores = this.formulario.getRawValue();
    const estadoSemestres = this.store.semestres();
    if (
      estadoSemestres.tipo !== 'cargado' ||
      !estadoSemestres.semestres.some(
        (semestre) => semestre.id === valores.semestreId,
      )
    ) {
      this.formulario.controls.semestreId.reset('');
      this.formulario.controls.semestreId.markAsTouched();
      return;
    }

    const codigo = `${valores.materiaSigla.trim().toUpperCase()}-${valores.materiaNumero.trim()}`;
    const nombre = componerNombreMateria(
      valores.materiaNombreBase,
      valores.materiaNivel,
    );
    const designacion = `Paralelo ${valores.paraleloNumero}`;

    this.store.registrar({
      materia: { codigo, nombre },
      semestreId: valores.semestreId,
      designacion,
    });
  }

  protected mostrarErrorNombreCompuesto(): boolean {
    const base = this.formulario.controls.materiaNombreBase;
    const nivel = this.formulario.controls.materiaNivel;
    return (
      this.formulario.hasError('nombreCompuestoLargo') &&
      (base.touched || base.dirty || nivel.touched || nivel.dirty)
    );
  }

  protected mostrarErrorCampo(
    nombreCampo:
      | 'materiaSigla'
      | 'materiaNumero'
      | 'materiaNombreBase'
      | 'semestreId'
      | 'paraleloNumero',
  ): boolean {
    const control = this.formulario.controls[nombreCampo];
    return control.invalid && (control.touched || control.dirty);
  }
}
