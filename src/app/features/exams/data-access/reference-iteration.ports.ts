import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';
import type { Phase1ExamDetail, ReferenceStep, ResultCriterion } from './exams-contract.types';

export interface ExamScope {
  readonly sectionId: string;
  readonly examId: string;
}

export interface ReferenceEdit {
  readonly baseVersion: string;
  readonly exerciseId: string;
  readonly idempotencyKey: string;
  readonly steps: readonly ReferenceStep[];
  readonly resultCriterion?: ResultCriterion | null;
}

export type ReferenceConfirmation =
  | { readonly type: 'confirmed'; readonly exam: Phase1ExamDetail }
  | { readonly type: 'conflict'; readonly exam: Phase1ExamDetail };

export interface ReferenceConfirmationPort {
  confirm(scope: ExamScope, edit: ReferenceEdit): Observable<ReferenceConfirmation>;
}

export type ExamUpdate =
  | { readonly type: 'reconnected' | 'reference' | 'unauthorized' | 'reconcile' }
  | { readonly type: 'booklet'; readonly bookletId: string };

export interface ExamUpdatesPort {
  watch(scope: ExamScope): Observable<ExamUpdate>;
}

export const REFERENCE_CONFIRMATION = new InjectionToken<ReferenceConfirmationPort>(
  'REFERENCE_CONFIRMATION',
);
export const EXAM_UPDATES = new InjectionToken<ExamUpdatesPort>('EXAM_UPDATES');
