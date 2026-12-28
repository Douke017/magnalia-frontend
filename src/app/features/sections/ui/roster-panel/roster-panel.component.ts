import { RemoveActionComponent } from '../../../../shared/ui/remove-action.component';
import type { Observable } from 'rxjs';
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
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import { materializeBrowserFile } from '../../../../shared/util/materialize-file';
import { SectionRosterStore } from '../../data-access/section-roster.store';

interface RejectedRowView {
  readonly key: string;
  readonly label: string;
  readonly description: string;
}

interface StudentRow {
  readonly remove: () => Observable<void>;
  readonly id: string;
  readonly number: number;
  readonly name: string;
  readonly email: string;
  readonly linkReview: readonly string[];
  readonly queryReview: Readonly<{ inscripcionId: string }>;
}

const ROSTER_ROW_MESSAGES: Readonly<Record<string, string>> = {
  NOMINA_VACIA:
    'El archivo solo contiene la cabecera y no tiene filas de estudiantes para importar.',
  CABECERA_INVALIDA:
    'La cabecera debe tener exactamente las columnas «nombre» y «correo».',
  NOMBRE_REQUERIDO: 'Falta el nombre completo del estudiante.',
  CORREO_INVALIDO: 'El correo electrónico no tiene un formato válido.',
  IDENTIDAD_EN_CONFLICTO:
    'El correo entra en conflicto con otra identidad registrada o con otra fila del archivo.',
};

function formatSizeFile(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  return `${bytes} B`;
}

@Component({
  selector: 'app-roster-panel',
  imports: [RemoveActionComponent, QueryStateComponent, RouterLink],
  providers: [SectionRosterStore],
  templateUrl: './roster-panel.component.html',
  styleUrl: './roster-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RosterPanelComponent {
  readonly sectionId = input.required<string>();

  protected readonly store = inject(SectionRosterStore);
  private readonly fileInput =
    viewChild<ElementRef<HTMLInputElement>>('fileInput');

  protected readonly fileSelected = signal<File | null>(null);
  private fileSelectionSeq = 0;

  protected readonly selectedFileSize = computed(() => {
    const file = this.fileSelected();
    return file ? formatSizeFile(file.size) : '';
  });

  protected readonly studentRows = computed<readonly StudentRow[]>(
    () => {
      const state = this.store.list();
      if (state.type !== 'loaded') {
        return [];
      }
      const linkBase = ['/paralelos', this.sectionId(), 'examenes'] as const;
      return state.enrollments.map((student, idx) => ({
        id: student.id,
        remove: () => this.store.removeEnrollment(student.id),
        number: idx + 1,
        name: student.nombre,
        email: student.correo,
        linkReview: linkBase,
        queryReview: { inscripcionId: student.id },
      }));
    },
  );

  protected readonly rowsRejected = computed<readonly RejectedRowView[]>(
    () => {
      const state = this.store.import();
      if (state.type !== 'rejected-error' || state.rows.length === 0) {
        return [];
      }
      return state.rows.map((errorRow, index) => ({
        key: `${errorRow.row}-${errorRow.code}-${index}`,
        label:
          errorRow.code === 'NOMINA_VACIA'
            ? 'Archivo sin datos'
            : `Fila ${errorRow.row}`,
        description:
          ROSTER_ROW_MESSAGES[errorRow.code] ??
          `Observación en el registro (${errorRow.code}).`,
      }));
    },
  );

  constructor() {
    effect(() => {
      const id = this.sectionId();
      untracked(() => {
        this.fileSelectionSeq += 1;
        this.fileSelected.set(null);
        this.clearInputFile();
      });
      this.store.load(id);
    });

    effect(() => {
      const state = this.store.import();
      if (state.type !== 'idle' && state.type !== 'uploading') {
        untracked(() => this.clearInputFile());
      }
    });
  }

  protected retryUpload(): void {
    this.store.retryUpload();
  }

  protected onFileSelection(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    const file = inputEl?.files?.[0] ?? null;
    const seq = ++this.fileSelectionSeq;
    this.fileSelected.set(file);
    if (file) {
      this.store.clearResultImport();
      void materializeBrowserFile(file).then((detached) => {
        if (this.fileSelectionSeq === seq && this.fileSelected() === file) {
          this.fileSelected.set(detached);
        }
      });
    }
  }

  protected import(): void {
    const file = this.fileSelected();
    if (!file) {
      return;
    }

    if (this.store.importFile(file)) {
      this.fileSelectionSeq += 1;
      this.fileSelected.set(null);
    }
  }

  protected chooseOtherFile(): void {
    this.fileSelected.set(null);
    this.clearInputFile();
    const inputEl = this.fileInput()?.nativeElement;
    if (inputEl) {
      inputEl.focus();
      inputEl.click();
    }
  }

  private clearInputFile(): void {
    const inputEl = this.fileInput()?.nativeElement;
    if (inputEl) {
      inputEl.value = '';
    }
  }
}
