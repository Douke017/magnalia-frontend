import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  CrearElementoFase1Data,
  CrearElementoFase1Responses,
  CrearParaleloFase1Data,
  CrearParaleloFase1Responses,
  EliminarElementoFase1Data,
  EliminarElementoFase1Responses,
  ImportarNominaFase1Data,
  ImportarNominaFase1Responses,
  ListarElementosFase1Responses,
  ListarNominaFase1Responses,
  ListarSemestresFase1Responses,
} from '../../../core/contracts/openapi.generated';
import type { ParaleloResumen } from './paralelo-resumen.model';

const CAMPO_ARCHIVO_NOMINA: keyof ImportarNominaFase1Data['body'] = 'archivo';

@Injectable({
  providedIn: 'root',
})
export class ParalelosApiService {
  private readonly http = inject(HttpClient);

  listarParalelos(): Observable<ParaleloResumen[]> {
    return this.http.get<ParaleloResumen[]>('/api/paralelos', {
      withCredentials: true,
    });
  }

  obtenerParalelo(id: string): Observable<ParaleloResumen> {
    return this.http.get<ParaleloResumen>(
      `/api/paralelos/${encodeURIComponent(id)}`,
      { withCredentials: true },
    );
  }

  listarSemestres(): Observable<ListarSemestresFase1Responses[200]> {
    return this.http.get<ListarSemestresFase1Responses[200]>('/api/semestres', {
      withCredentials: true,
    });
  }

  crearParalelo(
    payload: CrearParaleloFase1Data['body'],
  ): Observable<CrearParaleloFase1Responses[201]> {
    return this.http.post<CrearParaleloFase1Responses[201]>(
      '/api/paralelos',
      payload,
      { withCredentials: true },
    );
  }

  listarElementos(
    paraleloId: string,
  ): Observable<ListarElementosFase1Responses[200]> {
    return this.http.get<ListarElementosFase1Responses[200]>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/elementos`,
      { withCredentials: true },
    );
  }

  crearElemento(
    paraleloId: string,
    payload: CrearElementoFase1Data['body'],
  ): Observable<CrearElementoFase1Responses[201]> {
    return this.http.post<CrearElementoFase1Responses[201]>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/elementos`,
      payload,
      { withCredentials: true },
    );
  }

  eliminarElemento(
    paraleloId: EliminarElementoFase1Data['path']['id'],
    elementoId: EliminarElementoFase1Data['path']['elementoId'],
  ): Observable<EliminarElementoFase1Responses[204]> {
    return this.http.delete<EliminarElementoFase1Responses[204]>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/elementos/${encodeURIComponent(elementoId)}`,
      { withCredentials: true },
    );
  }

  listarNomina(
    paraleloId: string,
  ): Observable<ListarNominaFase1Responses[200]> {
    return this.http.get<ListarNominaFase1Responses[200]>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/nomina`,
      { withCredentials: true },
    );
  }

  importarNomina(
    paraleloId: string,
    archivo: File,
  ): Observable<ImportarNominaFase1Responses[200]> {
    const formData = new FormData();
    formData.append(CAMPO_ARCHIVO_NOMINA, archivo, archivo.name);
    return this.http.post<ImportarNominaFase1Responses[200]>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/nomina/importaciones`,
      formData,
      { withCredentials: true },
    );
  }
}
