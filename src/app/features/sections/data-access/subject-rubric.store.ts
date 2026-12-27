import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  filter,
  switchMap,
  takeUntil,
  tap,
} from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type {
  EntradaCriterioRubrica as SaveRubricCriterionInput,
  GuardarRubricaAsignatura as SaveSubjectRubricPayload,
} from '../../../core/contracts/openapi.generated';
import { readHttpError } from '../../../core/http/http-error.util';
import { SectionsApiService } from './sections-api.service';
import type {
  EditableRubricCriterion,
  RubricCriterionFieldPatch,
  SubjectRubric,
  SubjectRubricLoadState,
  SubjectRubricPreviewState,
  SubjectRubricSaveState,
} from './subject-rubric.types';

const GROUP_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,31}$/u;

function createUuidKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function normalizeGroupCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/gu, '_');
}

function mapRubricToDraft(
  rubric: SubjectRubric,
  nextKey: () => string,
): readonly EditableRubricCriterion[] {
  return rubric.criterios.map((item) => ({
    draftKey: `srv-${item.id}-${nextKey()}`,
    id: item.id,
    grupoCodigo: item.grupoCodigo,
    nombre: item.nombre,
    descripcion: item.descripcion,
    activo: item.activo,
  }));
}

function toSaveCriteriaPayload(
  drafts: readonly EditableRubricCriterion[],
): SaveRubricCriterionInput[] {
  const orderByGroup = new Map<string, number>();
  return drafts.map((item) => {
    const group = normalizeGroupCode(item.grupoCodigo);
    const nextOrder = (orderByGroup.get(group) ?? 0) + 1;
    orderByGroup.set(group, nextOrder);
    return {
      ...(item.id ? { id: item.id } : {}),
      grupoCodigo: group,
      orden: nextOrder,
      nombre: item.nombre.trim(),
      descripcion: item.descripcion.trim(),
      activo: item.activo,
    };
  });
}

function validateCriteriaDrafts(
  drafts: readonly EditableRubricCriterion[],
): string | null {
  if (drafts.length === 0) {
    return 'La rúbrica debe conservar al menos un criterio.';
  }
  if (drafts.length > 40) {
    return 'La rúbrica admite hasta 40 criterios por asignatura.';
  }
  if (!drafts.some((item) => item.activo)) {
    return 'Activa al menos un criterio para poder calificar exámenes de la asignatura.';
  }
  for (let index = 0; index < drafts.length; index += 1) {
    const item = drafts[index]!;
    const group = normalizeGroupCode(item.grupoCodigo);
    if (!GROUP_CODE_PATTERN.test(group)) {
      return `El código de grupo del criterio ${index + 1} debe tener entre 2 y 32 caracteres alfanuméricos (por ejemplo GENERAL).`;
    }
    const name = item.nombre.trim();
    if (name.length < 1 || name.length > 120) {
      return `Ingresa un nombre válido (hasta 120 caracteres) en el criterio ${index + 1}.`;
    }
    const description = item.descripcion.trim();
    if (description.length < 1 || description.length > 1000) {
      return `Ingresa la descripción del criterio ${index + 1} (hasta 1000 caracteres).`;
    }
  }
  return null;
}

@Injectable()
export class SubjectRubricStore {
  private readonly api = inject(SectionsApiService);
  private readonly authStore = inject(AuthSessionStore);

  private readonly load$ = new Subject<{
    readonly sectionId: string;
    readonly preserveSaveNotice?: boolean;
  }>();
  private readonly preview$ = new Subject<string>();
  private readonly save$ = new Subject<{
    readonly sectionId: string;
    readonly payload: SaveSubjectRubricPayload;
    readonly idempotencyKey: string;
  }>();
  private readonly logout$ = toObservable(
    this.authStore.hideAcademicContent,
  ).pipe(filter(Boolean));

  private readonly _state = signal<SubjectRubricLoadState>({ type: 'loading' });
  private readonly _drafts = signal<readonly EditableRubricCriterion[]>([]);
  private readonly _preview = signal<SubjectRubricPreviewState>({
    type: 'closed',
  });
  private readonly _save = signal<SubjectRubricSaveState>({ type: 'idle' });

  private activeSectionId = '';
  private draftSeq = 1;
  private saveAttempt: { fingerprint: string; key: string } | null = null;

  readonly state = this._state.asReadonly();
  readonly drafts = this._drafts.asReadonly();
  readonly preview = this._preview.asReadonly();
  readonly save = this._save.asReadonly();

  readonly activeCount = computed(
    () => this._drafts().filter((item) => item.activo).length,
  );

  readonly validationError = computed(() =>
    validateCriteriaDrafts(this._drafts()),
  );

  readonly hasDirtyChanges = computed(() => {
    const current = this._state();
    if (current.type !== 'loaded') {
      return false;
    }
    if (!current.rubric.confirmada) {
      return true;
    }
    const normalizedDraft = JSON.stringify(toSaveCriteriaPayload(this._drafts()));
    const normalizedServer = JSON.stringify(
      current.rubric.criterios.map((item) => ({
        id: item.id,
        grupoCodigo: item.grupoCodigo,
        orden: item.orden,
        nombre: item.nombre,
        descripcion: item.descripcion,
        activo: item.activo,
      })),
    );
    return normalizedDraft !== normalizedServer;
  });

  constructor() {
    this.load$
      .pipe(
        switchMap(({ sectionId, preserveSaveNotice }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._state.set({ type: 'loading' });
          this._preview.set({ type: 'closed' });
          if (!preserveSaveNotice) {
            this._save.set({ type: 'idle' });
          }
          return this.api.getSubjectRubric(sectionId).pipe(
            takeUntil(this.logout$),
            tap((rubric) => {
              this.applyLoadedRubric(rubric);
            }),
            catchError((err: unknown) => {
              const parsed = readHttpError(err);
              if (parsed.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }
              this._state.set({
                type: 'error',
                message:
                  parsed.message ??
                  'No se pudo cargar la rúbrica de la asignatura.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.preview$
      .pipe(
        switchMap((sectionId) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._preview.set({ type: 'loading' });
          return this.api.previewSubjectRubricImpact(sectionId).pipe(
            takeUntil(this.logout$),
            tap((impact) => {
              this._preview.set({ type: 'ready', impact });
            }),
            catchError((err: unknown) => {
              const parsed = readHttpError(err);
              if (parsed.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }
              this._preview.set({
                type: 'error',
                message:
                  parsed.message ??
                  'No se pudo consultar la vista previa de exámenes afectados.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.save$
      .pipe(
        exhaustMap(({ sectionId, payload, idempotencyKey }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._save.set({ type: 'saving' });
          return this.api
            .saveSubjectRubric(sectionId, payload, idempotencyKey)
            .pipe(
              takeUntil(this.logout$),
              tap((outcome) => {
                this.saveAttempt = null;
                this.applyLoadedRubric(outcome.rubrica);
                this._preview.set({ type: 'closed' });
                const count = outcome.impacto.afectados.length;
                const impactSuffix =
                  count === 0
                    ? 'No hay exámenes abiertos ni reabiertos afectados en el semestre vigente.'
                    : count === 1
                      ? 'Se aplicará a 1 examen vigente de la asignatura.'
                      : `Se aplicará a ${count} exámenes vigentes de la asignatura.`;
                this._save.set({
                  type: 'saved',
                  message: `Rúbrica confirmada y sincronizada en la asignatura. ${impactSuffix}`,
                  affectedCount: count,
                });
              }),
              catchError((err: unknown) => {
                const parsed = readHttpError(err);
                if (parsed.status === 401) {
                  this.authStore.redirectOnUnauthorized();
                  return EMPTY;
                }
                if (err instanceof HttpErrorResponse && err.status === 409) {
                  this.saveAttempt = null;
                  this._preview.set({ type: 'closed' });
                  this._save.set({
                    type: 'conflict',
                    message:
                      parsed.message ??
                      'La rúbrica fue modificada desde otro paralelo. Recargamos la versión vigente.',
                  });
                  if (parsed.code === 'RUBRICA_IMPACTO_OBSOLETO') {
                    // Preserve the conflict notice while the teacher reviews the new scope.
                    this.preview$.next(sectionId);
                    return EMPTY;
                  }
                  this.load$.next({
                    sectionId,
                    preserveSaveNotice: true,
                  });
                  return EMPTY;
                }
                if (parsed.status !== 0 && parsed.status < 500) {
                  this.saveAttempt = null;
                }
                this._save.set({
                  type: 'error',
                  message:
                    parsed.message ??
                    'No se pudo guardar la rúbrica de la asignatura. Intenta nuevamente.',
                });
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  load(sectionId: string): void {
    const clean = sectionId.trim();
    if (!clean) {
      return;
    }
    if (clean === this.activeSectionId && this._state().type === 'loaded') {
      return;
    }
    this.activeSectionId = clean;
    this.saveAttempt = null;
    this.load$.next({ sectionId: clean });
  }

  retry(): void {
    if (!this.activeSectionId) {
      return;
    }
    this.load$.next({ sectionId: this.activeSectionId });
  }

  addCriterion(): void {
    if (this._save().type === 'saving' || this._drafts().length >= 40) {
      return;
    }
    this.clearTransientSaveNotice();
    this._preview.set({ type: 'closed' });
    this._drafts.update((list) => [
      ...list,
      {
        draftKey: `new-${this.nextDraftKey()}`,
        grupoCodigo: 'GENERAL',
        nombre: '',
        descripcion: '',
        activo: true,
      },
    ]);
  }

  updateCriterion(draftKey: string, patch: RubricCriterionFieldPatch): void {
    if (this._save().type === 'saving') {
      return;
    }
    this.clearTransientSaveNotice();
    this._preview.set({ type: 'closed' });
    this._drafts.update((list) =>
      list.map((item) =>
        item.draftKey === draftKey ? { ...item, ...patch } : item,
      ),
    );
  }

  removeCriterion(draftKey: string): void {
    if (this._save().type === 'saving' || this._drafts().length <= 1) {
      return;
    }
    this.clearTransientSaveNotice();
    this._preview.set({ type: 'closed' });
    this._drafts.update((list) =>
      list.filter((item) => item.draftKey !== draftKey),
    );
  }

  resetDrafts(): void {
    const current = this._state();
    if (current.type !== 'loaded' || this._save().type === 'saving') {
      return;
    }
    this.saveAttempt = null;
    this._preview.set({ type: 'closed' });
    this._save.set({ type: 'idle' });
    this._drafts.set(mapRubricToDraft(current.rubric, () => this.nextDraftKey()));
  }

  requestImpactPreview(): void {
    if (
      !this.activeSectionId ||
      this._state().type !== 'loaded' ||
      this.validationError() !== null ||
      this._save().type === 'saving'
    ) {
      return;
    }
    this.clearTransientSaveNotice();
    this.preview$.next(this.activeSectionId);
  }

  closeImpactPreview(): void {
    if (this._save().type === 'saving') {
      return;
    }
    this._preview.set({ type: 'closed' });
  }

  confirmSave(): void {
    const current = this._state();
    if (
      !this.activeSectionId ||
      current.type !== 'loaded' ||
      this.validationError() !== null ||
      this._save().type === 'saving'
    ) {
      return;
    }
    const preview = this._preview();
    if (preview.type !== 'ready' || !preview.impact.impactoHash ||
        preview.impact.docenteMateriaId !== current.rubric.docenteMateriaId) return;
    const payload: SaveSubjectRubricPayload = {
      impactoHashBase: preview.impact.impactoHash,
      rubricaHashBase: current.rubric.rubricaHash,
      criterios: toSaveCriteriaPayload(this._drafts()),
    };
    const fingerprint = JSON.stringify([this.activeSectionId, payload]);
    if (!this.saveAttempt || this.saveAttempt.fingerprint !== fingerprint) {
      this.saveAttempt = { fingerprint, key: createUuidKey() };
    }
    this.save$.next({
      sectionId: this.activeSectionId,
      payload,
      idempotencyKey: this.saveAttempt.key,
    });
  }

  private applyLoadedRubric(rubric: SubjectRubric): void {
    this._state.set({ type: 'loaded', rubric });
    this._drafts.set(mapRubricToDraft(rubric, () => this.nextDraftKey()));
  }

  private clearTransientSaveNotice(): void {
    if (this._save().type !== 'idle' && this._save().type !== 'saving') {
      this._save.set({ type: 'idle' });
    }
  }

  private nextDraftKey(): string {
    const seq = this.draftSeq;
    this.draftSeq += 1;
    return String(seq);
  }
}
