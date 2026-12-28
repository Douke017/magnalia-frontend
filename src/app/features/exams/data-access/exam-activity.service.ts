import { DestroyRef, Injectable, effect, inject } from '@angular/core';
import {
  EMPTY,
  Subject,
  Subscription,
  catchError,
  exhaustMap,
  from,
  type Observable,
  tap,
  mergeMap,
  timer,
} from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import { NotificationStore } from '../../../core/notifications/notification.store';
import { ExamsApiService } from './exams-api.service';
import type { Phase1Booklet, Phase1Exam } from './exams-contract.types';
import { BOOKLET_STATUS_DISPLAY, REFERENCE_STATUS_DISPLAY } from './exams-contract.types';
import type { ExamScope } from './reference-iteration.ports';

interface Watch extends ExamScope {
  readonly bookletId?: string;
  readonly version?: number;
  readonly status: string;
  readonly changed: number;
  readonly checked: number;
}

function resource(scope: ExamScope, bookletId?: string): string[] {
  const link = ['/paralelos', scope.sectionId, 'examenes', scope.examId];
  return bookletId ? [...link, 'cuadernillos', bookletId] : link;
}

// The detail screens already receive SSE. Reconcile only outstanding jobs whose last
// read is stale, grouping them by list endpoint even when the user changed screens.
const RECONCILE_MS = 10000;
@Injectable()
export class ExamActivityService {
  private readonly api = inject(ExamsApiService);
  private readonly auth = inject(AuthSessionStore);
  private readonly notices = inject(NotificationStore);
  private readonly pending = new Map<string, Watch>();
  private readonly changes = new Subject<Watch>();
  readonly refreshed = this.changes.asObservable();
  private polling?: Subscription;

  constructor() {
    effect(() => {
      if (this.auth.hideAcademicContent()) this.clear();
    });
    inject(DestroyRef).onDestroy(() => {
      this.clear();
      this.changes.complete();
    });
  }

  reference(sectionId: string, exam: Phase1Exam) {
    const status = exam.estadoReferencia;
    this.observe(
      {
        sectionId,
        examId: exam.id,
        status,
        changed: Date.parse(exam.actualizadoEn),
        checked: Date.now(),
      },
      REFERENCE_STATUS_DISPLAY[status].active,
    );
  }

  booklet(scope: ExamScope, booklet: Phase1Booklet) {
    this.observe(
      {
        sectionId: scope.sectionId,
        examId: scope.examId,
        bookletId: booklet.id,
        version: booklet.version,
        status: booklet.estado,
        changed: Date.parse(booklet.actualizadoEn),
        checked: Date.now(),
      },
      BOOKLET_STATUS_DISPLAY[booklet.estado].active,
    );
  }

  forgetBooklet(scope: ExamScope, bookletId:string):void {
    const key=resource(scope,bookletId).join('/');
    this.pending.delete(key);
    this.notices.dismiss(key);
    this.stopIfEmpty();
  }

  private observe(job: Watch, active: boolean) {
    if (this.auth.hideAcademicContent()) return;
    const link = resource(job, job.bookletId);
    const key = link.join('/');
    const previous = this.pending.get(key);
    if (
      previous &&
      ((job.version ?? 0) < (previous.version ?? 0) ||
        (job.version === previous.version && job.changed < previous.changed))
    )
      return;
    if (active) {
      if (!previous) this.notices.dismiss(key);
      this.pending.set(key, job);
      this.polling ??= timer(RECONCILE_MS, RECONCILE_MS)
        .pipe(exhaustMap(() => this.reconcile()))
        .subscribe();
      return;
    }
    // Loading an already finished resource must not replay an old notification.
    if (!previous) return;
    this.pending.delete(key);
    if (previous.version === job.version) {
      const success = job.status === 'LISTO' || job.status === 'LISTA';
      const title = job.bookletId ? 'El examen' : 'La solución de referencia';
      const message = success
        ? job.bookletId
          ? 'El procesamiento del examen terminó.'
          : 'La solución de referencia está lista.'
        : job.status === 'REQUIERE_REVISION'
          ? title + ' requiere revisión.'
          : title + ' no pudo procesarse.';
      this.notices.notify({ key, link, message, tone: success ? 'success' : 'attention' });
    }
    this.stopIfEmpty();
  }

  private reconcile() {
    const groups = new Map<string, Watch[]>();
    for (const job of this.pending.values()) {
      if (Date.now() - job.checked < RECONCILE_MS - 100 || this.auth.hideAcademicContent())
        continue;
      const group = job.bookletId
        ? 'booklets/' + job.sectionId + '/' + job.examId
        : 'references/' + job.sectionId;
      const list = groups.get(group) ?? [];
      list.push(job);
      groups.set(group, list);
    }
    return from(groups.values()).pipe(
      mergeMap((jobs) => {
        const { sectionId, examId, bookletId } = jobs[0];
        const read: Observable<readonly (Phase1Exam | Phase1Booklet)[]> = bookletId
          ? this.api.listBooklets(sectionId, examId)
          : this.api.listExams(sectionId);
        return read.pipe(
          tap((items) => {
            for (const job of jobs) {
              const key = resource(job, job.bookletId).join('/');
              if (this.pending.get(key) !== job) continue;
              const item = items.find(
                (candidate) => candidate.id === (job.bookletId ?? job.examId),
              );
              if (!item || ('version' in item && item.version !== job.version)) {
                this.pending.delete(key);
                this.stopIfEmpty();
                continue;
              }
              if ('estadoReferencia' in item) this.reference(sectionId, item);
              else this.booklet(job, item);
              if (this.pending.get(key)?.status !== job.status) this.changes.next(job);
            }
          }),
          catchError((error: unknown) => {
            const status =
              error && typeof error === 'object' && 'status' in error ? error.status : 0;
            if (status === 401) {
              this.clear();
              this.auth.redirectOnUnauthorized();
            }
            if (status === 403 || status === 404) {
              for (const job of jobs) this.pending.delete(resource(job, job.bookletId).join('/'));
              this.stopIfEmpty();
            }
            return EMPTY;
          }),
        );
      }, 3),
    );
  }

  private stopIfEmpty() {
    if (this.pending.size) return;
    this.polling?.unsubscribe();
    this.polling = undefined;
  }

  private clear() {
    this.pending.clear();
    this.stopIfEmpty();
    this.notices.clear();
  }
}
