import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, map, switchMap, throwError, type Observable } from 'rxjs';
import type {
  ConfirmarReferenciaFase1Data,
  ConfirmarReferenciaFase1Response,
} from '../../../core/contracts/openapi.generated';
import { readHttpError } from '../../../core/http/http-error.util';
import { ExamsApiService } from './exams-api.service';
import type {
  ExamScope,
  ReferenceConfirmation,
  ReferenceConfirmationPort,
  ReferenceEdit,
} from './reference-iteration.ports';

const confirmationPath: ConfirmarReferenciaFase1Data['url'] =
  '/api/paralelos/{id}/examenes/{examenId}/referencia/confirmaciones';

@Injectable({ providedIn: 'root' })
export class ReferenceConfirmationService implements ReferenceConfirmationPort {
  private readonly http = inject(HttpClient);
  private readonly api = inject(ExamsApiService);

  confirm(scope: ExamScope, edit: ReferenceEdit): Observable<ReferenceConfirmation> {
    const url = confirmationPath
      .replace('{id}', encodeURIComponent(scope.sectionId))
      .replace('{examenId}', encodeURIComponent(scope.examId));
    const body: ConfirmarReferenciaFase1Data['body'] = {
      ejercicioId: edit.exerciseId,
      referenciaVersionBase: edit.baseVersion,
      pasos: [...edit.steps],
      ...(edit.resultCriterion === undefined ? {} : { criterioResultado: edit.resultCriterion }),
    };
    const headers: ConfirmarReferenciaFase1Data['headers'] = {
      'Idempotency-Key': edit.idempotencyKey,
    };
    const latest = (type: ReferenceConfirmation['type']) =>
      this.api.getExam(scope.sectionId, scope.examId).pipe(map((exam) => ({ type, exam })));

    return this.http
      .post<ConfirmarReferenciaFase1Response>(url, body, {
        headers,
        withCredentials: true,
      })
      .pipe(
        map((): ReferenceConfirmation['type'] => 'confirmed'),
        catchError((error: unknown) => {
          const { status, code } = readHttpError(error);
          return status === 409 && code === 'REFERENCIA_VERSION_OBSOLETA'
            ? ['conflict' as const]
            : throwError(() => error);
        }),
        // An idempotent replay may return an older version than the one now active.
        switchMap(latest),
      );
  }
}
