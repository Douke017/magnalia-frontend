import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { EMPTY, Subject, catchError, exhaustMap, switchMap, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type { ElementoFase1 as Phase1Element } from '../../../core/contracts/openapi.generated';
import { readHttpError } from '../../../core/http/http-error.util';
import { SectionsApiService } from '../../sections/data-access/sections-api.service';
import { ExamsApiService } from './exams-api.service';
import {
  type ExamStatementUploadPayload,
  type Phase1Exam,
  EXAM_LIMITS,
  generateIdempotencyKey,
} from './exams-contract.types';

export type ElementSelectState =
  | { readonly type: 'loading' }
  | { readonly type: 'empty' }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'loaded'; readonly elements: readonly Phase1Element[] };

export type ExamListState =
  | { readonly type: 'loading' }
  | { readonly type: 'empty' }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'loaded'; readonly exams: readonly Phase1Exam[] };

export type ExamSubmissionState =
  | { readonly type: 'idle' }
  | { readonly type: 'submitting' }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'unconfirmed'; readonly message: string };

const EXAM_STATEMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

function validateExamStatement(payload: ExamStatementUploadPayload): string | null {
  if (payload.file.size === 0) {
    return 'El archivo del enunciado está vacío. Selecciona un PDF, JPG o PNG válido.';
  }
  if (payload.file.size > EXAM_LIMITS.MAX_EXAM_STATEMENT_BYTES) {
    return 'El enunciado supera el límite permitido de 16 MiB.';
  }
  const name = payload.file.name.trim().toLowerCase();
  const mime = payload.file.type.trim().toLowerCase();
  const extensionValid =
    name.endsWith('.pdf') ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    name.endsWith('.png');
  if (!extensionValid && !EXAM_STATEMENT_MIME_TYPES.has(mime)) {
    return 'Formato no admitido. Sube el enunciado en PDF, JPG o PNG.';
  }
  if (
    payload.maximumScore !== null &&
    (!Number.isFinite(payload.maximumScore) ||
      payload.maximumScore <= 0 ||
      payload.maximumScore > EXAM_LIMITS.MAX_ALLOWED_SCORE)
  ) {
    return 'El puntaje máximo debe ser mayor a 0 y hasta 1000.';
  }
  return null;
}

function fingerprintExamStatement(payload: ExamStatementUploadPayload): string {
  return [
    payload.elementId,
    payload.title,
    payload.maximumScore ?? '',
    payload.file.name,
    payload.file.size,
    payload.file.lastModified,
  ].join('|');
}

@Injectable()
export class SectionExamsStore {
  private readonly examsApi = inject(ExamsApiService);
  private readonly sectionsApi = inject(SectionsApiService);
  private readonly authStore = inject(AuthSessionStore);
  private readonly router = inject(Router);

  private readonly loadElements$ = new Subject<string>();
  private readonly loadExams$ = new Subject<{
    readonly sectionId: string;
    readonly noticeToClear?: ExamSubmissionState;
  }>();
  private readonly submitExam$ = new Subject<{
    readonly sectionId: string;
    readonly payload: ExamStatementUploadPayload;
    readonly idempotencyKey: string;
    readonly enrollmentId: string | null;
  }>();

  private readonly _elements = signal<ElementSelectState>({
    type: 'loading',
  });
  private readonly _exams = signal<ExamListState>({
    type: 'loading',
  });
  private readonly _submission = signal<ExamSubmissionState>({ type: 'idle' });

  private currentSectionId = '';
  private currentAttempt: { fingerprint: string; key: string } | null = null;

  readonly elements = this._elements.asReadonly();
  readonly exams = this._exams.asReadonly();
  readonly submission = this._submission.asReadonly();

  readonly elementNamesById = computed<ReadonlyMap<string, string>>(() => {
    const state = this._elements();
    if (state.type !== 'loaded') {
      return new Map();
    }
    return new Map(state.elements.map((el) => [el.id, el.nombre]));
  });

  constructor() {
    this.loadElements$
      .pipe(
        switchMap((sectionId) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._elements.set({ type: 'loading' });
          return this.sectionsApi.listElements(sectionId).pipe(
            tap((list) => {
              if (list.length === 0) {
                this._elements.set({ type: 'empty' });
                return;
              }
              this._elements.set({ type: 'loaded', elements: list });
            }),
            catchError((err: unknown) => {
              const errorHttp = readHttpError(err);
              if (errorHttp.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }
              this._elements.set({
                type: 'error',
                message:
                  errorHttp.message ??
                  'No se pudieron cargar los elementos de competencia de este paralelo.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.loadExams$
      .pipe(
        switchMap(({ sectionId, noticeToClear }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._exams.set({ type: 'loading' });
          return this.examsApi.listExams(sectionId).pipe(
            tap((list) => {
              if (noticeToClear && this._submission() === noticeToClear) {
                this._submission.set({ type: 'idle' });
                this.currentAttempt = null;
              }
              if (list.length === 0) {
                this._exams.set({ type: 'empty' });
                return;
              }
              this._exams.set({ type: 'loaded', exams: list });
            }),
            catchError((err: unknown) => {
              const errorHttp = readHttpError(err);
              if (errorHttp.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }
              this._exams.set({
                type: 'error',
                message:
                  errorHttp.message ??
                  'No se pudieron consultar los exámenes de este paralelo.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.submitExam$
      .pipe(
        exhaustMap(({ sectionId, payload, idempotencyKey, enrollmentId }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }

          const errorBasico = validateExamStatement(payload);
          if (errorBasico) {
            this._submission.set({ type: 'error', message: errorBasico });
            return EMPTY;
          }

          this._submission.set({ type: 'submitting' });
          return this.examsApi
            .registerExam(sectionId, payload, idempotencyKey)
            .pipe(
              tap((exam) => {
                if (sectionId !== this.currentSectionId) {
                  return;
                }
                this.currentAttempt = null;
                this._submission.set({ type: 'idle' });
                const destination = [
                  '/paralelos',
                  sectionId,
                  'examenes',
                  exam.id,
                ];
                if (enrollmentId) {
                  void this.router.navigate(destination, {
                    queryParams: { inscripcionId: enrollmentId },
                  });
                } else {
                  void this.router.navigate(destination);
                }
              }),
              catchError((err: unknown) => {
                const errorHttp = readHttpError(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirectOnUnauthorized();
                  return EMPTY;
                }
                if (errorHttp.status === 0 || errorHttp.status >= 500) {
                  this._submission.set({
                    type: 'unconfirmed',
                    message:
                      'No se recibió confirmación del servidor. Puedes reintentar con la misma clave o consultar la lista de exámenes para verificar si ya fue registrado.',
                  });
                  return EMPTY;
                }
                if (
                  errorHttp.status === 409 &&
                  errorHttp.code === 'CLAVE_REUTILIZADA'
                ) {
                  this.currentAttempt = null;
                  this._submission.set({
                    type: 'error',
                    message:
                      errorHttp.message ??
                      'La clave de envío ya fue utilizada con otros datos. Revisa la lista de exámenes o vuelve a enviar como nuevo intento.',
                  });
                  this.loadExams$.next({ sectionId });
                  return EMPTY;
                }
                this.currentAttempt = null;
                this._submission.set({
                  type: 'error',
                  message:
                    errorHttp.message ??
                    'No se pudo registrar el examen. Revisa el enunciado y los datos ingresados.',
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
    const trimmedId = sectionId.trim();
    if (trimmedId !== this.currentSectionId) {
      this.currentAttempt = null;
      this._submission.set({ type: 'idle' });
    }
    this.currentSectionId = trimmedId;
    if (!trimmedId) {
      this._elements.set({ type: 'empty' });
      this._exams.set({ type: 'empty' });
      return;
    }
    this.loadElements$.next(trimmedId);
    this.loadExams$.next({ sectionId: trimmedId });
  }

  retryElements(): void {
    if (this.currentSectionId) {
      this.loadElements$.next(this.currentSectionId);
    }
  }

  retryExams(): void {
    if (!this.currentSectionId) {
      return;
    }
    const current = this._submission();
    this.loadExams$.next({
      sectionId: this.currentSectionId,
      noticeToClear: current.type === 'unconfirmed' ? current : undefined,
    });
  }

  register(
    payload: ExamStatementUploadPayload,
    enrollmentId: string | null = null,
  ): boolean {
    if (!this.currentSectionId || this._submission().type === 'submitting') {
      return false;
    }
    const fingerprint = fingerprintExamStatement(payload);
    if (!this.currentAttempt || this.currentAttempt.fingerprint !== fingerprint) {
      this.currentAttempt = { fingerprint, key: generateIdempotencyKey() };
    }
    this.submitExam$.next({
      sectionId: this.currentSectionId,
      payload,
      idempotencyKey: this.currentAttempt.key,
      enrollmentId: enrollmentId?.trim() || null,
    });
    return true;
  }

  invalidateAttempt(): void {
    this.currentAttempt = null;
    if (
      this._submission().type === 'error' ||
      this._submission().type === 'unconfirmed'
    ) {
      this._submission.set({ type: 'idle' });
    }
  }
}
