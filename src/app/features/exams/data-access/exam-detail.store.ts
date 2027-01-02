import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  filter,
  from,
  fromEvent,
  merge,
  switchMap,
  takeUntil,
  tap,
  timer,
} from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type {
  ElementoFase1 as Phase1Element,
  InscripcionFase1 as Phase1Enrollment,
} from '../../../core/contracts/openapi.generated';
import {
  readHttpError,
  readHttpErrorAsync,
} from '../../../core/http/http-error.util';
import type { SectionSummary } from '../../sections/data-access/section-summary.model';
import { SectionsApiService } from '../../sections/data-access/sections-api.service';
import { ExamActivityService } from './exam-activity.service';
import { ExamsApiService } from './exams-api.service';
import {
  type BookletUploadPayload,
  type Phase1Booklet,
  type Phase1ExamDetail,
  generateIdempotencyKey,
} from './exams-contract.types';
import { POLLING_INTERVAL_MS } from './polling-interval.token';
import { EXAM_UPDATES } from './reference-iteration.ports';

export type ExamDetailState =
  | { readonly type: 'loading' }
  | { readonly type: 'invalid' }
  | { readonly type: 'not-found' }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'loaded'; readonly exam: Phase1ExamDetail };

export type ExamStatementPreviewState =
  | { readonly type: 'idle' }
  | { readonly type: 'loading' }
  | {
      readonly type: 'ready';
      readonly url: string;
      readonly mime: string;
      readonly isPdf: boolean;
    }
  | { readonly type: 'error'; readonly message: string };

export type CaptureRosterState =
  | { readonly type: 'loading' }
  | { readonly type: 'empty' }
  | { readonly type: 'error'; readonly message: string }
  | {
      readonly type: 'loaded';
      readonly enrollments: readonly Phase1Enrollment[];
    };

export type BookletListState =
  | { readonly type: 'loading' }
  | { readonly type: 'empty' }
  | { readonly type: 'error'; readonly message: string }
  | {
      readonly type: 'loaded';
      readonly booklets: readonly Phase1Booklet[];
    };

export type BookletSubmissionState =
  | { readonly type: 'idle' }
  | { readonly type: 'submitting' }
  | {
      readonly type: 'received';
      readonly bookletId: string;
      readonly version: number;
    }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'unconfirmed'; readonly message: string };

export type ReferenceRetryState =
  | { readonly type: 'idle' }
  | { readonly type: 'submitting' }
  | { readonly type: 'error'; readonly message: string };

interface ExamContext {
  readonly sectionId: string;
  readonly examId: string;
}

function fingerprintBooklet(payload: BookletUploadPayload): string {
  const pages = payload.pages
    .map((f, idx) => `${idx}:${f.name}:${f.size}:${f.lastModified}`)
    .join(';');
  return `${payload.enrollmentId}|${payload.completePages === true}|${pages}`;
}

@Injectable()
export class ExamDetailStore {
  private readonly activity = inject(ExamActivityService, { optional: true });
  private readonly examsApi = inject(ExamsApiService);
  private readonly sectionsApi = inject(SectionsApiService);
  private readonly authStore = inject(AuthSessionStore);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pollingIntervalMs = inject(POLLING_INTERVAL_MS);
  private readonly updates = inject(EXAM_UPDATES, { optional: true });
  private readonly scope$ = new Subject<ExamContext | null>();
  private readonly cancelContext$ = new Subject<void>();
  private readonly stopExamRead$ = new Subject<void>();
  private readonly logout$ = toObservable(this.authStore.hideAcademicContent).pipe(filter(Boolean));
  private readonly loadSection$ = new Subject<string>();
  private readonly _section = signal<SectionSummary | null>(null);
  readonly section = this._section.asReadonly();

  private readonly loadExam$ = new Subject<{
    readonly context: ExamContext;
    readonly silent: boolean;
    readonly manual?: boolean;
  }>();
  private readonly loadElements$ = new Subject<string>();
  private readonly loadRoster$ = new Subject<string>();
  private readonly loadBooklets$ = new Subject<{
    readonly context: ExamContext;
    readonly silent: boolean;
    readonly manual?: boolean;
    readonly noticeToClear?: BookletSubmissionState;
  }>();
  private readonly loadExamStatement$ = new Subject<ExamContext>();
  private readonly retryRef$ = new Subject<ExamContext>();
  private readonly submitBooklet$ = new Subject<{
    readonly context: ExamContext;
    readonly payload: BookletUploadPayload;
    readonly idempotencyKey: string;
  }>();

  private readonly _exam = signal<ExamDetailState>({ type: 'loading' });
  private readonly _elements = signal<readonly Phase1Element[]>([]);
  private readonly _examStatement = signal<ExamStatementPreviewState>({
    type: 'idle',
  });
  private readonly _roster = signal<CaptureRosterState>({ type: 'loading' });
  private readonly _booklets = signal<BookletListState>({
    type: 'loading',
  });
  private readonly _submissionBooklet = signal<BookletSubmissionState>({
    type: 'idle',
  });
  private readonly _retryRef = signal<ReferenceRetryState>({
    type: 'idle',
  });
  private readonly _refreshingExam = signal(false);
  private readonly _examRefreshError = signal<string | null>(null);
  private readonly _refreshingBooklets = signal(false);
  private readonly _bookletRefreshError = signal<string | null>(null);

  private currentContext: ExamContext | null = null;
  private bookletAttempt: { fingerprint: string; key: string } | null = null;
  private activeStatementUrl: string | null = null;

  readonly exam = this._exam.asReadonly();
  readonly examStatement = this._examStatement.asReadonly();
  readonly roster = this._roster.asReadonly();
  readonly booklets = this._booklets.asReadonly();
  readonly submissionBooklet = this._submissionBooklet.asReadonly();
  readonly referenceRetry = this._retryRef.asReadonly();
  readonly refreshingExam = this._refreshingExam.asReadonly();
  readonly examRefreshError =
    this._examRefreshError.asReadonly();
  readonly refreshingBooklets =
    this._refreshingBooklets.asReadonly();
  readonly bookletRefreshError =
    this._bookletRefreshError.asReadonly();

  readonly nameElement = computed(() => {
    const state = this._exam();
    if (state.type !== 'loaded') {
      return '';
    }
    const found = this._elements().find(
      (item) => item.id === state.exam.elementoId,
    );
    return found?.nombre ?? '';
  });

  readonly enrollmentsById = computed<
    ReadonlyMap<string, Phase1Enrollment>
  >(() => {
    const state = this._roster();
    if (state.type !== 'loaded') {
      return new Map();
    }
    return new Map(state.enrollments.map((item) => [item.id, item]));
  });

  readonly canRetryReference = computed(() => {
    const state = this._exam();
    if (state.type !== 'loaded') {
      return false;
    }
    const { estadoReferencia: referenceStatus, incidencia: issue } = state.exam;
    return (
      (referenceStatus === 'FALLIDA' ||
        referenceStatus === 'REQUIERE_REVISION') &&
      issue[0]?.reintentable === true
    );
  });

  constructor() {
    this.activity?.refreshed.pipe(takeUntilDestroyed()).subscribe((job) => {
      const context = this.currentContext;
      if (!context || job.sectionId !== context.sectionId || job.examId !== context.examId) return;
      if (job.bookletId) this.loadBooklets$.next({ context, silent: true });
      else this.loadExam$.next({ context, silent: true });
    });
    this.destroyRef.onDestroy(() => {
      this.revokeUrlExamStatement();
    });

    this.loadSection$.pipe(
      switchMap((sectionId) => this.sectionsApi.getSection(sectionId).pipe(
        takeUntil(this.cancelContext$),
        takeUntil(this.logout$),
        catchError((error: unknown) => {
          if (readHttpError(error).status === 401) this.authStore.redirectOnUnauthorized();
          return EMPTY;
        }),
      )),
      takeUntilDestroyed(),
    ).subscribe((section) => this._section.set(section));

    this.loadExam$
      .pipe(
        switchMap(({ context, silent, manual }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          const sameExamLoaded =
            this._exam().type === 'loaded' &&
            (this._exam() as { readonly type: 'loaded'; readonly exam: Phase1ExamDetail })
              .exam.id === context.examId;

          this._refreshingExam.set(true);
          if (manual) {
            this._examRefreshError.set(null);
          } else if (!silent && !sameExamLoaded) {
            this._exam.set({ type: 'loading' });
            this._examRefreshError.set(null);
          }

          return this.examsApi
            .getExam(context.sectionId, context.examId)
            .pipe(
              takeUntil(this.stopExamRead$),
              takeUntil(this.logout$),
              tap((detail) => {
                this.activity?.reference(context.sectionId, detail);
                const wasInitial = !silent && !sameExamLoaded;
                this._refreshingExam.set(false);
                this._examRefreshError.set(null);
                this._exam.set({ type: 'loaded', exam: detail });
                if (wasInitial) {
                  this.loadSection$.next(context.sectionId);
                  this.loadElements$.next(context.sectionId);
                  this.loadRoster$.next(context.sectionId);
                  this.loadBooklets$.next({ context, silent: false });
                  if (!this.authStore.hideAcademicContent()) this.scope$.next(context);
                }
              }),
              catchError((err: unknown) => {
                this._refreshingExam.set(false);
                const errorHttp = readHttpError(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirectOnUnauthorized();
                  return EMPTY;
                }
                if (sameExamLoaded) {
                  if (manual) {
                    this._examRefreshError.set(
                      errorHttp.message ??
                        'No se pudo actualizar el estado del enunciado. Intenta nuevamente.',
                    );
                  }
                  return EMPTY;
                }
                if (errorHttp.status === 400) {
                  this._exam.set({ type: 'invalid' });
                  return EMPTY;
                }
                if (errorHttp.status === 404) {
                  this._exam.set({ type: 'not-found' });
                  return EMPTY;
                }
                this._exam.set({
                  type: 'error',
                  message:
                    errorHttp.message ??
                    'No se pudo cargar el detalle del enunciado.',
                });
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.loadElements$
      .pipe(
        switchMap((sectionId) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          return this.sectionsApi.listElements(sectionId).pipe(
            takeUntil(this.cancelContext$),
            takeUntil(this.logout$),
            tap((list) => this._elements.set(list)),
            catchError((err: unknown) => {
              if (readHttpError(err).status === 401) {
                this.authStore.redirectOnUnauthorized();
              }
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.loadRoster$
      .pipe(
        switchMap((sectionId) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._roster.set({ type: 'loading' });
          return this.sectionsApi.listRoster(sectionId).pipe(
            takeUntil(this.cancelContext$),
            takeUntil(this.logout$),
            tap((enrollments) => {
              if (enrollments.length === 0) {
                this._roster.set({ type: 'empty' });
                return;
              }
              this._roster.set({ type: 'loaded', enrollments });
            }),
            catchError((err: unknown) => {
              const errorHttp = readHttpError(err);
              if (errorHttp.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }
              this._roster.set({
                type: 'error',
                message:
                  errorHttp.message ??
                  'No se pudo cargar la nómina de estudiantes.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.loadBooklets$
      .pipe(
        switchMap(({ context, silent, manual, noticeToClear }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          const previous = this._booklets();
          const alreadyLoaded = previous.type === 'loaded' || previous.type === 'empty';
          this._refreshingBooklets.set(true);
          if (manual) {
            this._bookletRefreshError.set(null);
          } else if (!silent && !alreadyLoaded) {
            this._booklets.set({ type: 'loading' });
            this._bookletRefreshError.set(null);
          }
          return this.examsApi
            .listBooklets(context.sectionId, context.examId)
            .pipe(
              takeUntil(this.cancelContext$),
              takeUntil(this.logout$),
              tap((booklets) => {
                this._refreshingBooklets.set(false);
                this._bookletRefreshError.set(null);
                if (
                  noticeToClear &&
                  this._submissionBooklet() === noticeToClear
                ) {
                  this._submissionBooklet.set({ type: 'idle' });
                }
                if (booklets.length === 0) {
                  this._booklets.set({ type: 'empty' });
                  return;
                }
                this._booklets.set({ type: 'loaded', booklets });
              }),
              catchError((err: unknown) => {
                this._refreshingBooklets.set(false);
                const errorHttp = readHttpError(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirectOnUnauthorized();
                  return EMPTY;
                }
                if (alreadyLoaded) {
                  if (manual) {
                    this._bookletRefreshError.set(
                      errorHttp.message ??
                        'No se pudo actualizar la lista de resoluciones. Intenta nuevamente.',
                    );
                  }
                  return EMPTY;
                }
                this._booklets.set({
                  type: 'error',
                  message:
                    errorHttp.message ??
                    'No se pudieron consultar las resoluciones recibidas.',
                });
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.loadExamStatement$
      .pipe(
        switchMap((context) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._examStatement.set({ type: 'loading' });
          return this.examsApi
            .getExamStatement(context.sectionId, context.examId)
            .pipe(
              tap((blob) => {
                this.revokeUrlExamStatement();
                const url = URL.createObjectURL(blob);
                this.activeStatementUrl = url;
                const mime = blob.type || 'application/octet-stream';
                this._examStatement.set({
                  type: 'ready',
                  url,
                  mime,
                  isPdf: mime === 'application/pdf',
                });
              }),
              catchError((err: unknown) =>
                from(readHttpErrorAsync(err)).pipe(
                  switchMap((errorHttp) => {
                    if (errorHttp.status === 401) {
                      this.authStore.redirectOnUnauthorized();
                      return EMPTY;
                    }
                    if (
                      !this.currentContext ||
                      this.currentContext.examId !== context.examId
                    ) {
                      return EMPTY;
                    }
                    this._examStatement.set({
                      type: 'error',
                      message:
                        errorHttp.message ??
                        'No se pudo abrir el enunciado original en este momento.',
                    });
                    return EMPTY;
                  }),
                ),
              ),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.retryRef$
      .pipe(
        exhaustMap((context) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._retryRef.set({ type: 'submitting' });
          return this.examsApi
            .retryReference(context.sectionId, context.examId)
            .pipe(
              tap((updated) => {
                this.activity?.reference(context.sectionId, updated);
                const currentState = this._exam();
                if (
                  currentState.type === 'loaded' &&
                  currentState.exam.id === updated.id
                ) {
                  this._exam.set({
                    type: 'loaded',
                    exam: {
                      ...currentState.exam,
                      estadoReferencia: updated.estadoReferencia,
                      actualizadoEn: updated.actualizadoEn,
                      incidencia: [],
                    },
                  });
                }
                this._retryRef.set({ type: 'idle' });
                this.loadExam$.next({ context, silent: true });
              }),
              catchError((err: unknown) => {
                const errorHttp = readHttpError(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirectOnUnauthorized();
                  return EMPTY;
                }
                if (
                  errorHttp.status === 409 &&
                  errorHttp.code === 'REINTENTO_NO_DISPONIBLE'
                ) {
                  this._retryRef.set({ type: 'idle' });
                  this.loadExam$.next({ context, silent: true });
                  return EMPTY;
                }
                this._retryRef.set({
                  type: 'error',
                  message:
                    errorHttp.message ??
                    'No se pudo solicitar el reintento del solucionario.',
                });
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.submitBooklet$
      .pipe(
        exhaustMap(({ context, payload, idempotencyKey }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._submissionBooklet.set({ type: 'submitting' });
          return this.examsApi
            .receiveBooklet(
              context.sectionId,
              context.examId,
              payload,
              idempotencyKey,
            )
            .pipe(
              tap((booklet) => {
                this.activity?.booklet(context, booklet);
                if (
                  !this.currentContext ||
                  this.currentContext.examId !== context.examId
                ) {
                  return;
                }
                this.bookletAttempt = null;
                this._submissionBooklet.set({
                  type: 'received',
                  bookletId: booklet.id,
                  version: booklet.version,
                });
                void this.router.navigate([
                  '/paralelos',
                  context.sectionId,
                  'examenes',
                  context.examId,
                  'cuadernillos',
                  booklet.id,
                ]);
              }),
              catchError((err: unknown) => {
                const errorHttp = readHttpError(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirectOnUnauthorized();
                  return EMPTY;
                }
                if (errorHttp.status === 0 || errorHttp.status >= 500) {
                  this._submissionBooklet.set({
                    type: 'unconfirmed',
                    message:
                      'Se perdió la conexión antes de confirmar la recepción. Conservamos tus fotos y su orden: puedes reintentar con la misma clave o consultar la lista para verificar si ya fue recibido.',
                  });
                  return EMPTY;
                }
                if (
                  errorHttp.status === 409 &&
                  errorHttp.code === 'CLAVE_REUTILIZADA'
                ) {
                  this.bookletAttempt = null;
                  this._submissionBooklet.set({
                    type: 'error',
                    message:
                      errorHttp.message ??
                      'La clave de envío ya fue usada con otro contenido. Actualizamos la lista para que verifiques las resoluciones recibidas.',
                  });
                  this.loadBooklets$.next({ context, silent: false });
                  return EMPTY;
                }
                this.bookletAttempt = null;
                this._submissionBooklet.set({
                  type: 'error',
                  message:
                    errorHttp.message ??
                    'El servidor rechazó la carga de la resolución. Revisa las páginas e intenta nuevamente.',
                });
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    const fallbackTicks$ = typeof window !== 'undefined'
      ? merge(timer(this.pollingIntervalMs, this.pollingIntervalMs), fromEvent(window, 'online'))
      : timer(this.pollingIntervalMs, this.pollingIntervalMs);

    this.scope$.pipe(
      switchMap((context) => context && this.updates ? this.updates.watch(context).pipe(
        takeUntil(this.logout$),
        catchError(() => EMPTY),
      ) : EMPTY),
      takeUntilDestroyed(),
    ).subscribe((event) => {
      const context = this.currentContext;
      if (!context || this.authStore.hideAcademicContent()) return;
      if (event.type === 'unauthorized') {
        this.authStore.redirectOnUnauthorized();
        return;
      }
      if (this._exam().type !== 'loaded') return;
      if (event.type !== 'booklet') this.loadExam$.next({ context, silent: true });
      if (event.type !== 'reference') this.loadBooklets$.next({ context, silent: true });
    });

    if (!this.updates) fallbackTicks$.pipe(takeUntilDestroyed()).subscribe(() => {
      if (!this.currentContext || this.authStore.hideAcademicContent()) {
        return;
      }
      if (this._exam().type === 'loaded' && !this._refreshingExam()) {
        this.loadExam$.next({
          context: this.currentContext,
          silent: true,
        });
      }
      if (this._exam().type === 'loaded' && !this._refreshingBooklets()) {
        this.loadBooklets$.next({
          context: this.currentContext,
          silent: true,
        });
      }
    });
  }

  load(sectionId: string, examId: string): void {
    const pId = sectionId.trim();
    const eId = examId.trim();
    const change =
      !this.currentContext ||
      this.currentContext.sectionId !== pId ||
      this.currentContext.examId !== eId;

    if (change) {
      this.scope$.next(null);
      this.cancelContext$.next();
      this.stopExamRead$.next();
      this._section.set(null);
      this.revokeUrlExamStatement();
      this._examStatement.set({ type: 'idle' });
      this._submissionBooklet.set({ type: 'idle' });
      this._retryRef.set({ type: 'idle' });
      this._refreshingExam.set(false);
      this._examRefreshError.set(null);
      this._refreshingBooklets.set(false);
      this._bookletRefreshError.set(null);
      this.bookletAttempt = null;
    }

    if (!pId || !eId) {
      this.currentContext = null;
      this._exam.set({ type: 'invalid' });
      return;
    }

    const context: ExamContext = { sectionId: pId, examId: eId };
    this.currentContext = context;
    this.loadExam$.next({ context, silent: false });
  }

  applyReferenceVersion(detail: Phase1ExamDetail): void {
    const context = this.currentContext;
    if (context?.examId !== detail.id || this.authStore.hideAcademicContent()) return;
    const current = this._exam();
    if (current.type === 'loaded' && Date.parse(current.exam.actualizadoEn) > Date.parse(detail.actualizadoEn)) return;
    const hadPendingRead = this._refreshingExam();
    this.stopExamRead$.next();
    this._refreshingExam.set(false);
    this._exam.set({ type: 'loaded', exam: detail });
    if (hadPendingRead) this.loadExam$.next({ context, silent: true });
  }

  removeBooklet(bookletId:string,updatedAt:string){
    const context=this.currentContext;
    if (!context) return EMPTY;
    return this.examsApi.removeBooklet(context.sectionId,context.examId,bookletId,updatedAt).pipe(
      takeUntil(this.logout$),takeUntil(this.cancelContext$),
      tap({
        next:()=>{
          this.activity?.forgetBooklet(context,bookletId);
          const submission=this._submissionBooklet();
          if ('bookletId' in submission && submission.bookletId===bookletId) this._submissionBooklet.set({type:'idle'});
          this.loadBooklets$.next({context,silent:false});
        },
        error:(error:unknown)=>{if(readHttpError(error).status===401) this.authStore.redirectOnUnauthorized();}
      }));
  }

  retryExam(): void {
    if (!this.currentContext) {
      return;
    }
    const alreadyLoaded = this._exam().type === 'loaded';
    this.loadExam$.next({
      context: this.currentContext,
      silent: alreadyLoaded,
      manual: alreadyLoaded,
    });
  }

  retryRoster(): void {
    if (this.currentContext) {
      this.loadRoster$.next(this.currentContext.sectionId);
    }
  }

  retryBooklets(): void {
    if (!this.currentContext) {
      return;
    }
    const current = this._submissionBooklet();
    const alreadyLoaded = this._booklets().type === 'loaded';
    this.loadBooklets$.next({
      context: this.currentContext,
      silent: alreadyLoaded,
      manual: alreadyLoaded,
      noticeToClear: current.type === 'unconfirmed' ? current : undefined,
    });
  }

  openExamStatement(): void {
    if (this.currentContext) {
      this.loadExamStatement$.next(this.currentContext);
    }
  }

  closeExamStatement(): void {
    this.revokeUrlExamStatement();
    this._examStatement.set({ type: 'idle' });
  }

  requestRetryReference(): void {
    if (this.currentContext && this.canRetryReference()) {
      this.retryRef$.next(this.currentContext);
    }
  }

  submitBooklet(payload: BookletUploadPayload): boolean {
    if (
      !this.currentContext ||
      this._submissionBooklet().type === 'submitting'
    ) {
      return false;
    }
    const fingerprint = fingerprintBooklet(payload);
    if (!this.bookletAttempt || this.bookletAttempt.fingerprint !== fingerprint) {
      this.bookletAttempt = { fingerprint, key: generateIdempotencyKey() };
    }
    this.submitBooklet$.next({
      context: this.currentContext,
      payload,
      idempotencyKey: this.bookletAttempt.key,
    });
    return true;
  }

  invalidateAttemptBooklet(): void {
    this.bookletAttempt = null;
    if (
      this._submissionBooklet().type === 'error' ||
      this._submissionBooklet().type === 'unconfirmed'
    ) {
      this._submissionBooklet.set({ type: 'idle' });
    }
  }

  private revokeUrlExamStatement(): void {
    if (this.activeStatementUrl) {
      URL.revokeObjectURL(this.activeStatementUrl);
      this.activeStatementUrl = null;
    }
  }
}
