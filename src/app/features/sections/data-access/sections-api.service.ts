import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  CrearElementoFase1Data as CreatePhase1ElementData,
  CrearElementoFase1Responses as CreatePhase1ElementResponses,
  CrearParaleloFase1Data as CreatePhase1SectionData,
  CrearParaleloFase1Responses as CreatePhase1SectionResponses,
  EliminarElementoFase1Data as DeletePhase1ElementData,
  EliminarElementoFase1Responses as DeletePhase1ElementResponses,
  ImportarNominaFase1Data as ImportPhase1RosterData,
  ImportarNominaFase1Responses as ImportPhase1RosterResponses,
  ListarElementosFase1Responses as ListPhase1ElementsResponses,
  ListarNominaFase1Responses as ListPhase1RosterResponses,
  ListarSemestresFase1Responses as ListPhase1SemestersResponses,
} from '../../../core/contracts/openapi.generated';
import type { SectionSummary } from './section-summary.model';

const ROSTER_FILE_FIELD: keyof ImportPhase1RosterData['body'] = 'archivo';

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
}
