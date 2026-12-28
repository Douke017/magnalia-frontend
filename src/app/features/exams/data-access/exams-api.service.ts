import { HttpClient, HttpHeaders, type HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  CorreccionLectura, CorregirLecturaCuadernilloResponse,
  ListarCuadernillosFase1Response as ListPhase1BookletsResponse,
  ListarExamenesFase1Response as ListPhase1ExamsResponse,
  ObtenerCuadernilloFase1Response as GetPhase1BookletResponse,
  ObtenerExamenFase1Response as GetPhase1ExamResponse,
  PrevisualizarImpactoPonderacionFase1Data as PreviewWeightImpactData,
  PrevisualizarImpactoPonderacionFase1Responses as PreviewWeightImpactResponses,
  RecibirCuadernilloFase1Data as ReceivePhase1BookletData,
  RecibirCuadernilloFase1Response as ReceivePhase1BookletResponse,
  RegistrarExamenFase1Data as RegisterPhase1ExamData,
  RegistrarExamenFase1Response as RegisterPhase1ExamResponse,
  ReintentarCuadernilloFase1Response as RetryPhase1BookletResponse,
  ReintentarReferenciaFase1Response as RetryPhase1ReferenceResponse,
} from '../../../core/contracts/openapi.generated';
import type {
  BookletUploadPayload,
  ExamStatementUploadPayload,
} from './exams-contract.types';

const EXAM_IDEMPOTENCY_HEADER: keyof RegisterPhase1ExamData['headers'] =
  'Idempotency-Key';

const BOOKLET_IDEMPOTENCY_HEADER: keyof ReceivePhase1BookletData['headers'] =
  'Idempotency-Key';

const EXAM_STATEMENT_FIELDS: Readonly<{
  elementId: keyof RegisterPhase1ExamData['body'];
  title: keyof RegisterPhase1ExamData['body'];
  file: keyof RegisterPhase1ExamData['body'];
  maximumScore: keyof RegisterPhase1ExamData['body'];
}> = {
  elementId: 'elementoId',
  title: 'titulo',
  file: 'archivo',
  maximumScore: 'puntajeMaximo',
};

const BOOKLET_FIELDS: Readonly<{
  enrollmentId: keyof ReceivePhase1BookletData['body'];
  pages: keyof ReceivePhase1BookletData['body'];
  completePages: keyof ReceivePhase1BookletData['body'];
}> = {
  enrollmentId: 'inscripcionId',
  completePages: 'hojasCompletas',
  pages: 'paginas',
};

@Injectable({
  providedIn: 'root',
})
export class ExamsApiService {
  private readonly http = inject(HttpClient);

  listExams(sectionId: string): Observable<ListPhase1ExamsResponse> {
    return this.http.get<ListPhase1ExamsResponse>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes`,
      { withCredentials: true },
    );
  }

  registerExam(
    sectionId: string,
    payload: ExamStatementUploadPayload,
    idempotencyKey: string,
  ): Observable<RegisterPhase1ExamResponse> {
    const formData = new FormData();
    formData.append(EXAM_STATEMENT_FIELDS.elementId, payload.elementId);
    formData.append(EXAM_STATEMENT_FIELDS.title, payload.title);
    formData.append(
      EXAM_STATEMENT_FIELDS.file,
      payload.file,
      payload.file.name,
    );
    if (payload.maximumScore !== null) {
      formData.append(
        EXAM_STATEMENT_FIELDS.maximumScore,
        String(payload.maximumScore),
      );
    }

    return this.http.post<RegisterPhase1ExamResponse>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes`,
      formData,
      {
        withCredentials: true,
        headers: new HttpHeaders({
          [EXAM_IDEMPOTENCY_HEADER]: idempotencyKey,
        }),
      },
    );
  }

  getExam(
    sectionId: string,
    examId: string,
  ): Observable<GetPhase1ExamResponse> {
    return this.http.get<GetPhase1ExamResponse>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}`,
      { withCredentials: true },
    );
  }

  getExamStatement(sectionId: string, examId: string): Observable<Blob> {
    return this.http.get(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}/enunciado`,
      {
        withCredentials: true,
        responseType: 'blob',
      },
    );
  }

  retryReference(
    sectionId: string,
    examId: string,
  ): Observable<RetryPhase1ReferenceResponse> {
    return this.http.post<RetryPhase1ReferenceResponse>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}/reintentos`,
      null,
      { withCredentials: true },
    );
  }

  removeBooklet(sectionId:string,examId:string,bookletId:string,actualizadoEnBase:string):Observable<void>{
    return this.http.delete<void>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}/cuadernillos/${encodeURIComponent(bookletId)}`,
      {withCredentials:true, params:{actualizadoEnBase}});
  }

  listBooklets(
    sectionId: string,
    examId: string,
  ): Observable<ListPhase1BookletsResponse> {
    return this.http.get<ListPhase1BookletsResponse>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}/cuadernillos`,
      { withCredentials: true },
    );
  }

  receiveBooklet(
    sectionId: string,
    examId: string,
    payload: BookletUploadPayload,
    idempotencyKey: string,
  ): Observable<ReceivePhase1BookletResponse> {
    const formData = new FormData();
    formData.append(BOOKLET_FIELDS.enrollmentId, payload.enrollmentId);
    if (payload.completePages) formData.append(BOOKLET_FIELDS.completePages, 'true');
    for (const [index,page] of payload.pages.entries()) {
      const extension=page.type==='image/png'?'png':'jpg';
      formData.append(BOOKLET_FIELDS.pages, page, `pagina-${index+1}.${extension}`);
    }

    return this.http.post<ReceivePhase1BookletResponse>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}/cuadernillos`,
      formData,
      {
        withCredentials: true,
        headers: new HttpHeaders({
          [BOOKLET_IDEMPOTENCY_HEADER]: idempotencyKey,
        }),
      },
    );
  }

  getBooklet(
    sectionId: string,
    examId: string,
    bookletId: string,
  ): Observable<GetPhase1BookletResponse> {
    return this.http.get<GetPhase1BookletResponse>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}/cuadernillos/${encodeURIComponent(bookletId)}`,
      { withCredentials: true },
    );
  }

  getBookletPage(
    sectionId: string,
    examId: string,
    bookletId: string,
    number: number,
  ): Observable<Blob> {
    return this.http.get(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}/cuadernillos/${encodeURIComponent(bookletId)}/paginas/${number}`,
      {
        withCredentials: true,
        responseType: 'blob',
      },
    );
  }

  downloadReportPdf(
    sectionId: string,
    examId: string,
    bookletId: string,
  ): Observable<HttpResponse<Blob>> {
    return this.http.get(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}/cuadernillos/${encodeURIComponent(bookletId)}/informe`,
      {
        withCredentials: true,
        responseType: 'blob',
        observe: 'response',
        cache: 'no-store',
      },
    );
  }

  correctReading(
    sectionId: string,
    examId: string,
    bookletId: string,
    change: CorreccionLectura,
  ): Observable<CorregirLecturaCuadernilloResponse> {
    return this.http.post<CorregirLecturaCuadernilloResponse>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}/cuadernillos/${encodeURIComponent(bookletId)}/correcciones`,
      change,
      { withCredentials: true },
    );
  }

  retryBooklet(
    sectionId: string,
    examId: string,
    bookletId: string,
  ): Observable<RetryPhase1BookletResponse> {
    return this.http.post<RetryPhase1BookletResponse>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}/cuadernillos/${encodeURIComponent(bookletId)}/reintentos`,
      null,
      { withCredentials: true },
    );
  }

  previewWeightImpact(
    sectionId: PreviewWeightImpactData['path']['id'],
    examId: PreviewWeightImpactData['path']['examenId'],
  ): Observable<PreviewWeightImpactResponses[200]> {
    return this.http.get<PreviewWeightImpactResponses[200]>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/examenes/${encodeURIComponent(examId)}/impacto-ponderacion`,
      { withCredentials: true },
    );
  }
}
