import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, exhaustMap, filter, switchMap, takeUntil, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type {
  InscripcionFase1 as Phase1Enrollment,
  ResultadoImportacion as ImportResult,
} from '../../../core/contracts/openapi.generated';
import { readHttpError } from '../../../core/http/http-error.util';
import { SectionsApiService } from './sections-api.service';

/** Contract 0.2.0 sets a binary file limit of 2 MiB. */
export const ROSTER_MAXIMUM_BYTES = 2 * 1024 * 1024;

const ROSTER_MIME_TYPES = new Set([
  'text/csv',
  'application/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export interface RejectedRosterRow {
  readonly row: number;
  readonly code: string;
}

function validateRosterFile(file: File): string | null {
  if (file.size === 0) {
    return 'El archivo seleccionado está vacío. Elige un CSV o XLSX válido.';
  }
  if (file.size > ROSTER_MAXIMUM_BYTES) {
    return 'El archivo supera el límite permitido de 2 MiB. Reduce su tamaño e intenta nuevamente.';
  }
  const name = file.name.trim().toLowerCase();
  const mime = file.type.trim().toLowerCase();
  const extensionValid = name.endsWith('.csv') || name.endsWith('.xlsx');
  if (!extensionValid && !ROSTER_MIME_TYPES.has(mime)) {
    return 'Formato no admitido. Selecciona un archivo CSV (UTF-8) o XLSX de una hoja.';
  }
  return null;
}

function readRowsRejected(
  body: Record<string, unknown> | null,
): readonly RejectedRosterRow[] {
  const raw = body?.['filas'];
  if (!Array.isArray(raw)) {
    return [];
  }
  const rows: RejectedRosterRow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const registration = item as Record<string, unknown>;
    if (
      typeof registration['fila'] === 'number' &&
      Number.isInteger(registration['fila']) &&
      registration['fila'] >= 1 &&
      typeof registration['codigo'] === 'string' &&
      registration['codigo'].trim()
    ) {
      rows.push({ row: registration['fila'], code: registration['codigo'] });
    }
  }
  return rows;
}

export type RosterListState =
  | { readonly type: 'loading' }
  | { readonly type: 'empty' }
  | { readonly type: 'error'; readonly message: string }
  | {
      readonly type: 'loaded';
      readonly enrollments: readonly Phase1Enrollment[];
    };

export type RosterImportState =
  | { readonly type: 'idle' }
  | { readonly type: 'uploading'; readonly nameFile: string }
  | {
      readonly type: 'success';
      readonly result: ImportResult;
      readonly nameFile: string;
    }
  | {
      readonly type: 'rejected-error';
      readonly title: string;
      readonly message: string;
      readonly rows: readonly RejectedRosterRow[];
      readonly fileAction: string;
    }
  | {
      readonly type: 'unconfirmed-result';
      readonly message: string;
      readonly nameFile: string;
    };

@Injectable()
export class SectionRosterStore {
  private readonly api = inject(SectionsApiService);
  private readonly authStore = inject(AuthSessionStore);

  private readonly load$ = new Subject<{
    readonly sectionId: string;
    readonly keepCurrentList: boolean;
    readonly noticeToClear?: RosterImportState;
  }>();
  private readonly import$ = new Subject<{
    readonly sectionId: string;
    readonly file: File;
  }>();

  private readonly _list = signal<RosterListState>({ type: 'loading' });
  private readonly _import = signal<RosterImportState>({
    type: 'idle',
  });
  private readonly _refreshError = signal<string | null>(null);
  private readonly logout$ = toObservable(this.authStore.hideAcademicContent).pipe(filter(Boolean));
  private currentSectionId = '';

  readonly list = this._list.asReadonly();
  readonly import = this._import.asReadonly();
  readonly refreshError = this._refreshError.asReadonly();
  readonly totalStudents = computed(() => {
    const current = this._list();
    return current.type === 'loaded' ? current.enrollments.length : 0;
  });

  constructor() {
    this.load$
      .pipe(
        switchMap(({ sectionId, keepCurrentList, noticeToClear }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          const trimmedId = sectionId.trim();
          if (trimmedId !== this.currentSectionId) {
            this._import.set({ type: 'idle' });
          }
          this._refreshError.set(null);
          this.currentSectionId = trimmedId;
          if (!trimmedId) {
            this._list.set({ type: 'empty' });
            return EMPTY;
          }

          if (!keepCurrentList) {
            this._list.set({ type: 'loading' });
          }

          return this.api.listRoster(trimmedId).pipe(
            takeUntil(this.logout$),
            tap((enrollments) => {
              if (noticeToClear && this._import() === noticeToClear) {
                this._import.set({ type: 'idle' });
              }
              if (enrollments.length === 0) {
                this._list.set({ type: 'empty' });
                return;
              }
              this._list.set({ type: 'loaded', enrollments });
            }),
            catchError((err: unknown) => {
              const errorHttp = readHttpError(err);
              if (errorHttp.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }
              const currentState = this._list().type;
              if (
                keepCurrentList &&
                (currentState === 'loaded' || currentState === 'empty')
              ) {
                this._refreshError.set(
                  'No se pudo actualizar la nómina de estudiantes. Puedes reintentar la lectura sin volver a importar.',
                );
                return EMPTY;
              }
              this._list.set({
                type: 'error',
                message:
                  errorHttp.message ??
                  'No se pudo cargar la nómina de estudiantes de este paralelo.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.import$
      .pipe(
        exhaustMap(({ sectionId, file }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }

          const basicError = validateRosterFile(file);
          if (basicError) {
            this._import.set({
              type: 'rejected-error',
              title: `No se envió ${file.name}`,
              message: basicError,
              rows: [],
              fileAction: 'Seleccionar otro archivo',
            });
            return EMPTY;
          }

          this._import.set({
            type: 'uploading',
            nameFile: file.name,
          });

          return this.api.importRoster(sectionId, file).pipe(
            takeUntil(this.logout$),
            tap((result) => {
              if (sectionId !== this.currentSectionId) {
                return;
              }
              this._import.set({
                type: 'success',
                result,
                nameFile: file.name,
              });
              this.load$.next({
                sectionId,
                keepCurrentList: true,
              });
            }),
            catchError((err: unknown) => {
              const errorHttp = readHttpError(err);
              if (errorHttp.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }

              // Classify by HTTP status first. Status 0 or 5xx leaves the result uncertain, even with an ErrorFase1 body.
              if (errorHttp.status === 0 || errorHttp.status >= 500) {
                this._import.set({
                  type: 'unconfirmed-result',
                  message:
                    'No se recibió confirmación definitiva del servidor tras el envío. La importación pudo haberse guardado; actualiza la nómina para verificar el estado actual.',
                  nameFile: file.name,
                });
                return EMPTY;
              }

              if (errorHttp.status === 422) {
                this._import.set({
                  type: 'rejected-error',
                  title: `La importación de ${file.name} fue rechazada`,
                  message: `${errorHttp.message ?? 'El archivo contiene observaciones.'} La nómina anterior permanece sin cambios.`,
                  rows: readRowsRejected(errorHttp.body),
                  fileAction: 'Seleccionar archivo corregido',
                });
                return EMPTY;
              }

              this._import.set({
                type: 'rejected-error',
                title: `No se pudo importar ${file.name}`,
                message:
                  errorHttp.message ??
                  'El servidor rechazó el archivo enviado. Verifica el formato e intenta nuevamente.',
                rows: [],
                fileAction: 'Seleccionar otro archivo',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  removeEnrollment(enrollmentId:string) {
    const sectionId=this.currentSectionId;
    return this.api.removeEnrollment(sectionId,enrollmentId).pipe(
      takeUntil(this.logout$),
      tap({
        next:()=>{
          if (this.currentSectionId!==sectionId) return;
          this._import.set({type:'idle'});
          this.load(sectionId);
        },
        error:(error:unknown)=>{if(readHttpError(error).status===401) this.authStore.redirectOnUnauthorized();}
      }));
  }

  load(sectionId: string): void {
    this.load$.next({
      sectionId,
      keepCurrentList: false,
    });
  }

  retryUpload(): void {
    const current = this._import();
    const listState = this._list().type;
    this.load$.next({
      sectionId: this.currentSectionId,
      keepCurrentList: listState === 'loaded' || listState === 'empty',
      noticeToClear:
        current.type === 'unconfirmed-result' ? current : undefined,
    });
  }

  importFile(file: File): boolean {
    if (!this.currentSectionId || this._import().type === 'uploading') {
      return false;
    }
    this.import$.next({
      sectionId: this.currentSectionId,
      file,
    });
    return true;
  }

  clearResultImport(): void {
    this._import.set({ type: 'idle' });
  }
}
