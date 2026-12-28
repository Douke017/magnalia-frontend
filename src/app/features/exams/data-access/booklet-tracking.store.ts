import { DOCUMENT, DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  filter,
  forkJoin,
  finalize,
  from,
  fromEvent,
  merge,
  mergeMap,
  switchMap,
  takeUntil,
  tap,
  timer,
} from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type {
  CorreccionLectura,
  ElementoFase1,
  InscripcionFase1 as Phase1Enrollment,
} from '../../../core/contracts/openapi.generated';
import { readHttpError, readHttpErrorAsync } from '../../../core/http/http-error.util';
import { SectionsApiService } from '../../sections/data-access/sections-api.service';
import type { SectionSummary } from '../../sections/data-access/section-summary.model';
import { ExamActivityService } from './exam-activity.service';
import { ExamsApiService } from './exams-api.service';
import type { ExamStatementPreviewState } from './exam-detail.store';
import { type Phase1BookletDetail, type Phase1ExamDetail } from './exams-contract.types';
import { POLLING_INTERVAL_MS } from './polling-interval.token';
import { EXAM_UPDATES } from './reference-iteration.ports';

export type BookletDetailState =
  | { readonly type: 'loading' }
  | { readonly type: 'invalid' }
  | { readonly type: 'not-found' }
  | { readonly type: 'error'; readonly message: string }
  | {
      readonly type: 'loaded';
      readonly booklet: Phase1BookletDetail;
    };

export type PagePreviewState =
  | { readonly type: 'loading' }
  | { readonly type: 'ready'; readonly url: string }
  | { readonly type: 'error'; readonly message: string };

export type BookletRetryState =
  | { readonly type: 'idle' }
  | { readonly type: 'submitting' }
  | { readonly type: 'error'; readonly message: string };

type ReportDownloadState =
  | { readonly type: 'idle' | 'downloading' }
  | { readonly type: 'error' | 'pending'; readonly message: string };

interface BookletContext {
  readonly sectionId: string;
  readonly examId: string;
  readonly bookletId: string;
}

function nameReport(disposition: string | null): string {
  const parts = /^\s*attachment\s*;\s*filename\s*=\s*(?:"([^"]+)"|([^;\s]+))(?:\s*;|\s*$)/i.exec(
    disposition ?? '',
  );
  const name = parts?.[1] ?? parts?.[2] ?? '';
  const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\.pdf$/i;
  return /^[a-z0-9][a-z0-9 _-]{0,95}\.pdf$/i.test(name) && !reserved.test(name)
    ? name
    : 'informe-cuadernillo.pdf';
}

@Injectable()
export class BookletTrackingStore {
  private readonly activity = inject(ExamActivityService, { optional: true });
  private readonly examsApi = inject(ExamsApiService);
  private readonly sectionsApi = inject(SectionsApiService);
  private readonly authStore = inject(AuthSessionStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly pollingIntervalMs = inject(POLLING_INTERVAL_MS);
  private readonly updates = inject(EXAM_UPDATES, { optional: true });
  private readonly scope$ = new Subject<BookletContext | null>();
  private readonly logout$ = toObservable(this.authStore.hideAcademicContent).pipe(filter(Boolean));
  private readonly cancelContext$ = new Subject<void>();

  private readonly loadDetail$ = new Subject<{
    readonly context: BookletContext;
    readonly silent: boolean;
    readonly manual?: boolean;
  }>();
  private readonly loadExam$ = new Subject<{
    readonly sectionId: string;
    readonly examId: string;
  }>();
  private readonly loadRoster$ = new Subject<string>();
  private readonly loadAcademicContext$ = new Subject<string>();
  private readonly loadStatement$ = new Subject<BookletContext | null>();
  private readonly loadPage$ = new Subject<{
    readonly context: BookletContext;
    readonly number: number;
  }>();
  private readonly retry$ = new Subject<BookletContext>();
  private readonly downloadReport$ = new Subject<BookletContext>();

  private readonly _detail = signal<BookletDetailState>({
    type: 'loading',
  });
  private readonly _exam = signal<Phase1ExamDetail | null>(null);
  private readonly _section = signal<SectionSummary | null>(null);
  private readonly elements = signal<readonly ElementoFase1[]>([]);
  private readonly _statement = signal<ExamStatementPreviewState>({ type: 'idle' });
  private readonly _roster = signal<readonly Phase1Enrollment[]>([]);
  private readonly _pagesPreview = signal<Readonly<Record<number, PagePreviewState>>>({});
  private readonly _retry = signal<BookletRetryState>({
    type: 'idle',
  });
  private readonly _downloadReport = signal<ReportDownloadState>({ type: 'idle' });
  private readonly _refreshingDetail = signal(false);
  private readonly _refreshError = signal<string | null>(null);

  private currentContext: BookletContext | null = null;
  private activeUrls: string[] = [];

  readonly detail = this._detail.asReadonly();
  readonly exam = this._exam.asReadonly();
  readonly section = this._section.asReadonly();
  readonly nameElement = computed(
    () => this.elements().find(({ id }) => id === this._exam()?.elementoId)?.nombre,
  );
  readonly statement = this._statement.asReadonly();
  readonly pagesPreview = this._pagesPreview.asReadonly();
  readonly retry = this._retry.asReadonly();
  readonly downloadReport = this._downloadReport.asReadonly();
  readonly refreshingDetail = this._refreshingDetail.asReadonly();
  readonly refreshError = this._refreshError.asReadonly();

  readonly student = computed<Phase1Enrollment | null>(() => {
    const state = this._detail();
    if (state.type !== 'loaded') {
      return null;
    }
    return this._roster().find((item) => item.id === state.booklet.inscripcionId) ?? null;
  });

  readonly canRetry = computed(() => {
    const state = this._detail();
    if (state.type !== 'loaded') {
      return false;
    }
    const { estado: stage, incidencia: issue } = state.booklet;
    return (
      (stage === 'FALLIDO' || stage === 'REQUIERE_REVISION') &&
      issue.some((item) => item.reintentable)
    );
  });

  readonly showReportDownload = computed(() => {
    const detail = this._detail();
    return (
      detail.type === 'loaded' &&
      detail.booklet.estado === 'LISTO' &&
      detail.booklet.informeDisponible &&
      !this.authStore.hideAcademicContent()
    );
  });

  readonly canDownloadReport = computed(() => {
    const { type } = this._downloadReport();
    return (
      this.showReportDownload() &&
      type !== 'pending' &&
      type !== 'downloading' &&
      !this._refreshingDetail()
    );
  });

  constructor() {
    this.activity?.refreshed.pipe(takeUntilDestroyed()).subscribe((job) => {
      const context = this.currentContext;
      if (!context || job.sectionId !== context.sectionId || job.examId !== context.examId) return;
      if (job.bookletId === context.bookletId) this.loadDetail$.next({ context, silent: true });
      if (!job.bookletId) this.loadExam$.next(context);
    });
    this.destroyRef.onDestroy(() => {
      this.revokeUrls();
      this.clearStatement();
    });

    toObservable(this.authStore.hideAcademicContent)
      .pipe(filter(Boolean), takeUntilDestroyed())
      .subscribe(() => {
        this.cancelContext$.next();
        this.revokeUrls();
        this._pagesPreview.set({});
        this._downloadReport.set({ type: 'idle' });
        this.closeStatement();
      });

    this.loadDetail$
      .pipe(
        switchMap(({ context, silent, manual }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          const currentState = this._detail();
          const sameBookletLoaded =
            currentState.type === 'loaded' && currentState.booklet.id === context.bookletId;

          this._refreshingDetail.set(true);
          if (manual) {
            this._refreshError.set(null);
          } else if (!silent && !sameBookletLoaded) {
            this._detail.set({ type: 'loading' });
            this._refreshError.set(null);
          }

          return this.examsApi
            .getBooklet(context.sectionId, context.examId, context.bookletId)
            .pipe(
              tap((booklet) => {
                this.activity?.booklet(context, booklet);
                const wasInitial = !silent && !sameBookletLoaded;
                this._refreshingDetail.set(false);
                this._refreshError.set(null);
                this._detail.set({ type: 'loaded', booklet });
                if (
                  booklet.estado === 'LISTO' &&
                  booklet.informeDisponible &&
                  this._downloadReport().type === 'pending'
                ) {
                  this._downloadReport.set({ type: 'idle' });
                }
                const stageChange =
                  currentState.type === 'loaded' && currentState.booklet.estado !== booklet.estado;
                const needsReference =
                  booklet.estado === 'COMPARANDO' ||
                  booklet.estado === 'GENERANDO_PDF' ||
                  booklet.estado === 'LISTO' ||
                  booklet.observaciones.length > 0;
                if (
                  wasInitial ||
                  ((stageChange || manual) &&
                    needsReference &&
                    this._exam()?.estadoReferencia !== 'LISTA')
                ) {
                  this.loadExam$.next({
                    sectionId: context.sectionId,
                    examId: context.examId,
                  });
                }
                if (wasInitial) {
                  this.loadRoster$.next(context.sectionId);
                  this.loadAcademicContext$.next(context.sectionId);
                  if (!this.authStore.hideAcademicContent()) this.scope$.next(context);
                }
              }),
              catchError((err: unknown) => {
                this._refreshingDetail.set(false);
                const errorHttp = readHttpError(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirectOnUnauthorized();
                  return EMPTY;
                }
                if (sameBookletLoaded) {
                  if (manual) {
                    this._refreshError.set(
                      errorHttp.message ??
                        'No se pudo actualizar el estado del cuadernillo. Intenta nuevamente.',
                    );
                  }
                  return EMPTY;
                }
                if (errorHttp.status === 400) {
                  this._detail.set({ type: 'invalid' });
                  return EMPTY;
                }
                if (errorHttp.status === 404) {
                  this._detail.set({ type: 'not-found' });
                  return EMPTY;
                }
                this._detail.set({
                  type: 'error',
                  message: errorHttp.message ?? 'No se pudo consultar el estado del cuadernillo.',
                });
                return EMPTY;
              }),
              takeUntil(this.cancelContext$),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.loadExam$
      .pipe(
        switchMap(({ sectionId, examId }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          return this.examsApi.getExam(sectionId, examId).pipe(
            tap((exam) => this._exam.set(exam)),
            catchError((err: unknown) => {
              if (readHttpError(err).status === 401) {
                this.authStore.redirectOnUnauthorized();
              }
              return EMPTY;
            }),
            takeUntil(this.cancelContext$),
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
          return this.sectionsApi.listRoster(sectionId).pipe(
            tap((enrollments) => this._roster.set(enrollments)),
            catchError((err: unknown) => {
              if (readHttpError(err).status === 401) {
                this.authStore.redirectOnUnauthorized();
              }
              return EMPTY;
            }),
            takeUntil(this.cancelContext$),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.loadAcademicContext$
      .pipe(
        switchMap((id) => {
          const recover = (error: unknown) => {
            if (readHttpError(error).status === 401) this.authStore.redirectOnUnauthorized();
            return [null];
          };
          return forkJoin({
            section: this.sectionsApi.getSection(id).pipe(catchError(recover)),
            elements: this.sectionsApi.listElements(id).pipe(catchError(recover)),
          }).pipe(takeUntil(this.cancelContext$));
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ section, elements }) => {
        if (this.authStore.hideAcademicContent()) return;
        this._section.set(section);
        this.elements.set(elements ?? []);
      });

    this.loadStatement$
      .pipe(
        switchMap((context) => {
          this.clearStatement();
          if (!context || this.authStore.hideAcademicContent()) return EMPTY;
          this._statement.set({ type: 'loading' });
          return this.examsApi.getExamStatement(context.sectionId, context.examId).pipe(
            tap((blob) =>
              this._statement.set({
                type: 'ready',
                url: URL.createObjectURL(blob),
                mime: blob.type,
                isPdf: blob.type === 'application/pdf',
              }),
            ),
            catchError((error: unknown) =>
              from(readHttpErrorAsync(error)).pipe(
                tap(({ status, message }) => {
                  if (status === 401) this.authStore.redirectOnUnauthorized();
                  else
                    this._statement.set({
                      type: 'error',
                      message: message ?? 'No se pudo abrir el enunciado original.',
                    });
                }),
              ),
            ),
            takeUntil(this.cancelContext$),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.loadPage$
      .pipe(
        mergeMap(({ context, number }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._pagesPreview.update((prev) => ({
            ...prev,
            [number]: { type: 'loading' },
          }));
          return this.examsApi
            .getBookletPage(context.sectionId, context.examId, context.bookletId, number)
            .pipe(
              tap((blob) => {
                if (this.authStore.hideAcademicContent()) {
                  return;
                }
                const url = URL.createObjectURL(blob);
                this.activeUrls.push(url);
                this._pagesPreview.update((prev) => ({
                  ...prev,
                  [number]: { type: 'ready', url },
                }));
              }),
              catchError((err: unknown) =>
                from(readHttpErrorAsync(err)).pipe(
                  switchMap((errorHttp) => {
                    if (this.authStore.hideAcademicContent()) {
                      return EMPTY;
                    }
                    if (errorHttp.status === 401) {
                      this.authStore.redirectOnUnauthorized();
                      return EMPTY;
                    }
                    this._pagesPreview.update((prev) => ({
                      ...prev,
                      [number]: {
                        type: 'error',
                        message: errorHttp.message ?? 'No se pudo cargar la fotografía original.',
                      },
                    }));
                    return EMPTY;
                  }),
                ),
              ),
              takeUntil(this.cancelContext$),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.retry$
      .pipe(
        exhaustMap((context) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._retry.set({ type: 'submitting' });
          return this.examsApi
            .retryBooklet(context.sectionId, context.examId, context.bookletId)
            .pipe(
              tap((updated) => {
                this.activity?.booklet(context, updated);
                const currentState = this._detail();
                if (currentState.type === 'loaded' && currentState.booklet.id === updated.id) {
                  this._detail.set({
                    type: 'loaded',
                    booklet: {
                      ...currentState.booklet,
                      estado: updated.estado,
                      actualizadoEn: updated.actualizadoEn,
                      incidencia: [],
                    },
                  });
                }
                this._retry.set({ type: 'idle' });
                this.loadDetail$.next({ context, silent: true });
              }),
              catchError((err: unknown) => {
                const errorHttp = readHttpError(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirectOnUnauthorized();
                  return EMPTY;
                }
                if (errorHttp.status === 409 && errorHttp.code === 'REINTENTO_NO_DISPONIBLE') {
                  this._retry.set({ type: 'idle' });
                  this.loadDetail$.next({ context, silent: true });
                  return EMPTY;
                }
                this._retry.set({
                  type: 'error',
                  message:
                    errorHttp.message ?? 'No se pudo solicitar el reintento del cuadernillo.',
                });
                return EMPTY;
              }),
              takeUntil(this.cancelContext$),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.downloadReport$
      .pipe(
        exhaustMap((context) => {
          this._downloadReport.set({ type: 'downloading' });
          return this.examsApi
            .downloadReportPdf(context.sectionId, context.examId, context.bookletId)
            .pipe(
              tap(({ body, headers }) => {
                if (this.authStore.hideAcademicContent()) {
                  return;
                }
                if (!body?.size || body.type !== 'application/pdf') {
                  this._downloadReport.set({
                    type: 'error',
                    message: 'La respuesta no contiene un PDF válido. Intenta nuevamente.',
                  });
                  return;
                }
                this.saveReport(body, nameReport(headers.get('Content-Disposition')));
              }),
              catchError((error: unknown) =>
                from(readHttpErrorAsync(error)).pipe(
                  tap(({ status, code }) => {
                    if (this.authStore.hideAcademicContent()) {
                      return;
                    }
                    if (status === 401) {
                      this.authStore.redirectOnUnauthorized();
                      return;
                    }
                    if (status === 409 && code === 'INFORME_PENDIENTE') {
                      this._downloadReport.set({
                        type: 'pending',
                        message:
                          'El informe aún no está disponible. Consulta el estado del cuadernillo.',
                      });
                      this.refreshState();
                      return;
                    }
                    this._downloadReport.set({
                      type: 'error',
                      message:
                        status === 404
                          ? 'El informe solicitado no está disponible.'
                          : status === 503
                            ? 'La descarga no está disponible temporalmente. Intenta nuevamente.'
                            : 'No se pudo descargar el informe. Intenta nuevamente.',
                    });
                  }),
                ),
              ),
              takeUntil(this.cancelContext$),
              finalize(() => {
                if (this._downloadReport().type === 'downloading') {
                  this._downloadReport.set({ type: 'idle' });
                }
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    const ticks$ =
      typeof window !== 'undefined'
        ? merge(timer(this.pollingIntervalMs, this.pollingIntervalMs), fromEvent(window, 'online'))
        : timer(this.pollingIntervalMs, this.pollingIntervalMs);

    this.scope$
      .pipe(
        switchMap((context) =>
          context && this.updates
            ? this.updates.watch(context).pipe(
                takeUntil(this.logout$),
                catchError(() => EMPTY),
              )
            : EMPTY,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        const context = this.currentContext;
        if (!context || this.authStore.hideAcademicContent()) return;
        if (event.type === 'unauthorized') {
          this.authStore.redirectOnUnauthorized();
          return;
        }
        if (this._detail().type !== 'loaded') return;
        if (
          event.type === 'reconnected' ||
          event.type === 'reconcile' ||
          (event.type === 'booklet' && event.bookletId === context.bookletId)
        ) {
          this.loadDetail$.next({ context, silent: true });
        }
        if (event.type !== 'booklet') {
          this.loadExam$.next(context);
        }
      });

    if (!this.updates)
      ticks$.pipe(takeUntilDestroyed()).subscribe(() => {
        if (
          !this.currentContext ||
          this._detail().type !== 'loaded' ||
          this._refreshingDetail() ||
          this.authStore.hideAcademicContent()
        ) {
          return;
        }
        this.loadDetail$.next({
          context: this.currentContext,
          silent: true,
        });
      });
  }

  load(sectionId: string, examId: string, bookletId: string): void {
    const pId = sectionId.trim();
    const eId = examId.trim();
    const cId = bookletId.trim();
    const change =
      !this.currentContext ||
      this.currentContext.sectionId !== pId ||
      this.currentContext.examId !== eId ||
      this.currentContext.bookletId !== cId;

    if (change) {
      this.scope$.next(null);
      this.cancelContext$.next();
      this.revokeUrls();
      this._pagesPreview.set({});
      this._retry.set({ type: 'idle' });
      this._downloadReport.set({ type: 'idle' });
      this._refreshingDetail.set(false);
      this._refreshError.set(null);
      this._exam.set(null);
      this._section.set(null);
      this.elements.set([]);
      this.closeStatement();
      this._roster.set([]);
      this._detail.set({ type: 'loading' });
    }

    if (!pId || !eId || !cId) {
      this.currentContext = null;
      this._detail.set({ type: 'invalid' });
      return;
    }

    const context: BookletContext = {
      sectionId: pId,
      examId: eId,
      bookletId: cId,
    };
    this.currentContext = context;
    this.loadDetail$.next({ context, silent: false });
  }

  openStatement(): void {
    if (this.currentContext && this._statement().type !== 'loading')
      this.loadStatement$.next(this.currentContext);
  }

  closeStatement(): void {
    this.loadStatement$.next(null);
  }

  private clearStatement(): void {
    const statement = this._statement();
    if (statement.type === 'ready') URL.revokeObjectURL(statement.url);
    this._statement.set({ type: 'idle' });
  }

  refreshState(): void {
    if (!this.currentContext) {
      return;
    }
    const alreadyLoaded = this._detail().type === 'loaded';
    this.loadDetail$.next({
      context: this.currentContext,
      silent: alreadyLoaded,
      manual: alreadyLoaded,
    });
  }

  viewPage(number: number): void {
    if (!this.currentContext) {
      return;
    }
    const current = this._pagesPreview()[number];
    if (current?.type === 'loading' || current?.type === 'ready') {
      return;
    }
    this.loadPage$.next({ context: this.currentContext, number });
  }

  readonly savingReading = signal(false);
  readonly readingError = signal('');

  correctReading(change:CorreccionLectura, onSaved:()=>void):void{
    const context=this.currentContext;
    if(!context || this.savingReading() || this.authStore.hideAcademicContent())return;
    this.readingError.set('');
    this.savingReading.set(true);
    this.examsApi.correctReading(context.sectionId,context.examId,context.bookletId,change).pipe(
      takeUntil(this.cancelContext$),takeUntil(this.logout$),takeUntilDestroyed(this.destroyRef),
      finalize(()=>this.savingReading.set(false))
    ).subscribe({
      next:updated=>{
        const loaded=this._detail();
        if(loaded.type!=='loaded' || loaded.booklet.id!==updated.id)return;
        this._detail.set({type:'loaded',booklet:{...loaded.booklet,...updated,informeDisponible:false,incidencia:[]}});
        this._downloadReport.set({type:'idle'});
        this.activity?.booklet(context,updated);
        onSaved();
        this.loadDetail$.next({context,silent:true});
      },
      error:(error:unknown)=>{
        const http=readHttpError(error);
        if(http.status===401){this.authStore.redirectOnUnauthorized();return;}
        if(http.status===409){
          this.readingError.set('El cuadernillo cambió. Cierra el editor y revisa la versión actual antes de volver a guardar.');
          this.loadDetail$.next({context,silent:true});
          return;
        }
        this.readingError.set(http.message??'No se pudo guardar. Revisa tu conexión e inténtalo otra vez.');
      },
    });
  }

  requestRetry(): void {
    if (this.currentContext && this.canRetry()) {
      this.retry$.next(this.currentContext);
    }
  }

  requestDownloadReport(): void {
    if (this.currentContext && this.canDownloadReport()) {
      this.downloadReport$.next(this.currentContext);
    }
  }

  private saveReport(pdf: Blob, name: string): void {
    const url = URL.createObjectURL(pdf);
    const link = this.document.createElement('a');
    link.href = url;
    link.download = name;
    link.hidden = true;
    try {
      this.document.body.append(link);
      link.click();
    } finally {
      link.remove();
      // The browser needs to read the URL after the download is triggered.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  private revokeUrls(): void {
    for (const url of this.activeUrls) {
      URL.revokeObjectURL(url);
    }
    this.activeUrls = [];
  }
}
