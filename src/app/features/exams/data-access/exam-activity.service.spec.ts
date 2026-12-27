import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import { NotificationStore } from '../../../core/notifications/notification.store';
import { ExamActivityService } from './exam-activity.service';
import { ExamsApiService } from './exams-api.service';
import type { Phase1Booklet, Phase1Exam } from './exams-contract.types';

const scope = { sectionId: 'group', examId: 'exam' };
const exam: Phase1Exam = {
  id: 'exam',
  elementoId: 'element',
  titulo: '',
  puntajeMaximo: null,
  estadoReferencia: 'EN_COLA',
  actualizadoEn: '2026-12-26T00:00:00Z',
};
const booklet: Phase1Booklet = {
  id: 'booklet',
  estado: 'EN_COLA',
  version: 1,
  actualizadoEn: exam.actualizadoEn,
  inscripcionId: 'enrollment',
};

describe('teacher session notifications', () => {
  const hidden = signal(false);
  const listExams = vi.fn<ExamsApiService['listExams']>();
  const listBooklets = vi.fn<ExamsApiService['listBooklets']>();
  const redirect = vi.fn();
  const setup = () => ({
    jobs: TestBed.inject(ExamActivityService),
    notices: TestBed.inject(NotificationStore),
  });
  beforeEach(() => {
    vi.useFakeTimers();
    hidden.set(false);
    TestBed.configureTestingModule({
      providers: [
        NotificationStore,
        ExamActivityService,
        { provide: ExamsApiService, useValue: { listBooklets, listExams } },
        {
          provide: AuthSessionStore,
          useValue: { hideAcademicContent: hidden, redirectOnUnauthorized: redirect },
        },
      ],
    });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.resetAllMocks();
  });
  it('announces a transition once, skips historical results and frees the timer', () => {
    const { jobs, notices } = setup();
    const complete = { ...exam, estadoReferencia: 'LISTA' as const };
    jobs.reference('group', complete);
    expect(notices.current()).toBeNull();
    jobs.reference('group', exam);
    jobs.reference('group', complete);
    jobs.reference('group', complete);
    expect(notices.queue()).toHaveLength(1);
    expect(notices.current()?.link).toEqual(['/paralelos', 'group', 'examenes', 'exam']);
    notices.dismiss(notices.current()!.key);
    expect(notices.current()).toBeNull();
    vi.advanceTimersByTime(30000);
    expect(listExams).not.toHaveBeenCalled();
  });
  it('tracks two booklets together after navigation and uses separate outcomes', () => {
    const { jobs, notices } = setup();
    const other = { ...booklet, id: 'other' };
    jobs.booklet(scope, booklet);
    jobs.booklet(scope, other);
    listBooklets.mockReturnValueOnce(
      of([
        { ...booklet, estado: 'LISTO' },
        { ...other, estado: 'REQUIERE_REVISION' },
      ]),
    );
    vi.advanceTimersByTime(10000);
    expect(listBooklets).toHaveBeenCalledTimes(1);
    expect(notices.queue().map((n) => n.tone)).toEqual(['success', 'attention']);
    expect(notices.current()?.link.at(-1)).toBe(booklet.id);
    expect(JSON.stringify(notices.queue())).not.toContain('enrollment');
    hidden.set(true);
    TestBed.tick();
    expect(notices.queue()).toHaveLength(0);
  });
  it('does not announce an older version, a timeout or an error as success', () => {
    const { jobs, notices } = setup();
    jobs.booklet(scope, { ...booklet, version: 2 });
    jobs.booklet(scope, { ...booklet, estado: 'LISTO' });
    listBooklets
      .mockReturnValueOnce(throwError(() => ({ status: 503 })))
      .mockReturnValueOnce(of([{ ...booklet, version: 2, estado: 'FALLIDO' }]));
    vi.advanceTimersByTime(10000);
    expect(notices.current()).toBeNull();
    vi.advanceTimersByTime(10000);
    expect(notices.current()?.tone).toBe('attention');
  });
  it('ignores a delayed read that overlaps an SSE completion and stops on logout', () => {
    const { jobs, notices } = setup();
    const response = new Subject<Phase1Exam[]>();
    listExams.mockReturnValueOnce(response);
    jobs.reference('group', exam);
    vi.advanceTimersByTime(10000);
    jobs.reference('group', { ...exam, estadoReferencia: 'LISTA' });
    response.next([exam]);
    expect(notices.queue()).toHaveLength(1);
    jobs.booklet(scope, booklet);
    hidden.set(true);
    TestBed.tick();
    vi.advanceTimersByTime(20000);
    expect(listBooklets).not.toHaveBeenCalled();
    expect(notices.queue()).toHaveLength(0);
  });
});
