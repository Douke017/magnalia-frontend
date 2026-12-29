import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  CrearElementoFase1Data as CreatePhase1ElementData,
  CrearElementoFase1Responses as CreatePhase1ElementResponses,
  CrearParaleloFase1Data as CreatePhase1SectionData,
  CrearParaleloFase1Responses as CreatePhase1SectionResponses,
  EliminarElementoFase1Data as DeletePhase1ElementData,
  EliminarElementoFase1Responses as DeletePhase1ElementResponses,
  GuardarRubricaAsignaturaFase1Data as SaveSubjectRubricData,
  GuardarRubricaAsignaturaFase1Responses as SaveSubjectRubricResponses,
  ImportarNominaFase1Data as ImportPhase1RosterData,
  ImportarNominaFase1Responses as ImportPhase1RosterResponses,
  ListarElementosFase1Responses as ListPhase1ElementsResponses,
  ListarNominaFase1Responses as ListPhase1RosterResponses,
  ListarSemestresFase1Responses as ListPhase1SemestersResponses,
  ListarVersionesRubricaFase1Responses,
  ObtenerRubricaAsignaturaFase1Data as GetSubjectRubricData,
  ObtenerRubricaAsignaturaFase1Responses as GetSubjectRubricResponses,
  PrevisualizarImpactoRubricaFase1Data as PreviewSubjectRubricImpactData,
  PrevisualizarImpactoRubricaFase1Responses as PreviewSubjectRubricImpactResponses,
} from '../../../core/contracts/openapi.generated';
import type { SectionSummary } from './section-summary.model';

const ROSTER_FILE_FIELD: keyof ImportPhase1RosterData['body'] = 'archivo';
const RUBRIC_IDEMPOTENCY_HEADER: keyof SaveSubjectRubricData['headers'] =
  'Idempotency-Key';

@Injectable({
  providedIn: 'root',
})
export class SectionsApiService {
  private readonly http = inject(HttpClient);

  listSections(): Observable<SectionSummary[]> {
    return this.http.get<SectionSummary[]>('/api/paralelos', {
      withCredentials: true,
    });
  }

  getSection(id: string): Observable<SectionSummary> {
    return this.http.get<SectionSummary>(
      `/api/paralelos/${encodeURIComponent(id)}`,
      { withCredentials: true },
    );
  }

  listSemesters(): Observable<ListPhase1SemestersResponses[200]> {
    return this.http.get<ListPhase1SemestersResponses[200]>('/api/semestres', {
      withCredentials: true,
    });
  }

  createSection(
    payload: CreatePhase1SectionData['body'],
  ): Observable<CreatePhase1SectionResponses[201]> {
    return this.http.post<CreatePhase1SectionResponses[201]>(
      '/api/paralelos',
      payload,
      { withCredentials: true },
    );
  }

  listElements(
    sectionId: string,
  ): Observable<ListPhase1ElementsResponses[200]> {
    return this.http.get<ListPhase1ElementsResponses[200]>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/elementos`,
      { withCredentials: true },
    );
  }

  createElement(
    sectionId: string,
    payload: CreatePhase1ElementData['body'],
  ): Observable<CreatePhase1ElementResponses[201]> {
    return this.http.post<CreatePhase1ElementResponses[201]>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/elementos`,
      payload,
      { withCredentials: true },
    );
  }

  deleteElement(
    sectionId: DeletePhase1ElementData['path']['id'],
    elementId: DeletePhase1ElementData['path']['elementoId'],
  ): Observable<DeletePhase1ElementResponses[204]> {
    return this.http.delete<DeletePhase1ElementResponses[204]>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/elementos/${encodeURIComponent(elementId)}`,
      { withCredentials: true },
    );
  }

  removeEnrollment(sectionId:string,enrollmentId:string):Observable<void>{
    return this.http.delete<void>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/nomina/${encodeURIComponent(enrollmentId)}`,
      { withCredentials:true });
  }

  listRoster(
    sectionId: string,
  ): Observable<ListPhase1RosterResponses[200]> {
    return this.http.get<ListPhase1RosterResponses[200]>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/nomina`,
      { withCredentials: true },
    );
  }

  importRoster(
    sectionId: string,
    file: File,
  ): Observable<ImportPhase1RosterResponses[200]> {
    const formData = new FormData();
    formData.append(ROSTER_FILE_FIELD, file, file.name);
    return this.http.post<ImportPhase1RosterResponses[200]>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/nomina/importaciones`,
      formData,
      { withCredentials: true },
    );
  }

  rubricHistory(sectionId: string): Observable<ListarVersionesRubricaFase1Responses[200]> {
    return this.http.get<ListarVersionesRubricaFase1Responses[200]>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/rubrica/historial`,
      { withCredentials: true },
    );
  }

  getSubjectRubric(
    sectionId: GetSubjectRubricData['path']['id'],
  ): Observable<GetSubjectRubricResponses[200]> {
    return this.http.get<GetSubjectRubricResponses[200]>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/rubrica`,
      { withCredentials: true },
    );
  }

  previewSubjectRubricImpact(
    sectionId: PreviewSubjectRubricImpactData['path']['id'],
  ): Observable<PreviewSubjectRubricImpactResponses[200]> {
    return this.http.get<PreviewSubjectRubricImpactResponses[200]>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/rubrica/impacto`,
      { withCredentials: true },
    );
  }

  saveSubjectRubric(
    sectionId: SaveSubjectRubricData['path']['id'],
    payload: SaveSubjectRubricData['body'],
    idempotencyKey: string,
  ): Observable<SaveSubjectRubricResponses[200]> {
    return this.http.put<SaveSubjectRubricResponses[200]>(
      `/api/paralelos/${encodeURIComponent(sectionId)}/rubrica`,
      payload,
      {
        withCredentials: true,
        headers: new HttpHeaders({
          [RUBRIC_IDEMPOTENCY_HEADER]: idempotencyKey,
        }),
      },
    );
  }
}
