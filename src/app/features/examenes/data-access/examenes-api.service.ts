import { HttpClient, HttpHeaders, type HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ListarCuadernillosFase1Response,
  ListarExamenesFase1Response,
  ObtenerCuadernilloFase1Response,
  ObtenerExamenFase1Response,
  RecibirCuadernilloFase1Data,
  RecibirCuadernilloFase1Response,
  RegistrarExamenFase1Data,
  RegistrarExamenFase1Response,
  ReintentarCuadernilloFase1Response,
  ReintentarReferenciaFase1Response,
} from '../../../core/contracts/openapi.generated';
import type {
  CargaCuadernilloPayload,
  CargaEnunciadoPayload,
} from './examenes-contract.types';

const HEADER_IDEMPOTENCY_EXAMEN: keyof RegistrarExamenFase1Data['headers'] =
  'Idempotency-Key';

const HEADER_IDEMPOTENCY_CUADERNILLO: keyof RecibirCuadernilloFase1Data['headers'] =
  'Idempotency-Key';

const CAMPOS_ENUNCIADO: Readonly<{
  elementoId: keyof RegistrarExamenFase1Data['body'];
  titulo: keyof RegistrarExamenFase1Data['body'];
  archivo: keyof RegistrarExamenFase1Data['body'];
  puntajeMaximo: keyof RegistrarExamenFase1Data['body'];
}> = {
  elementoId: 'elementoId',
  titulo: 'titulo',
  archivo: 'archivo',
  puntajeMaximo: 'puntajeMaximo',
};

const CAMPOS_CUADERNILLO: Readonly<{
  inscripcionId: keyof RecibirCuadernilloFase1Data['body'];
  paginas: keyof RecibirCuadernilloFase1Data['body'];
}> = {
  inscripcionId: 'inscripcionId',
  paginas: 'paginas',
};

@Injectable({
  providedIn: 'root',
})
export class ExamenesApiService {
  private readonly http = inject(HttpClient);

  listarExamenes(paraleloId: string): Observable<ListarExamenesFase1Response> {
    return this.http.get<ListarExamenesFase1Response>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/examenes`,
      { withCredentials: true },
    );
  }

  registrarExamen(
    paraleloId: string,
    payload: CargaEnunciadoPayload,
    idempotencyKey: string,
  ): Observable<RegistrarExamenFase1Response> {
    const formData = new FormData();
    formData.append(CAMPOS_ENUNCIADO.elementoId, payload.elementoId);
    formData.append(CAMPOS_ENUNCIADO.titulo, payload.titulo);
    formData.append(
      CAMPOS_ENUNCIADO.archivo,
      payload.archivo,
      payload.archivo.name,
    );
    if (payload.puntajeMaximo !== null) {
      formData.append(
        CAMPOS_ENUNCIADO.puntajeMaximo,
        String(payload.puntajeMaximo),
      );
    }

    return this.http.post<RegistrarExamenFase1Response>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/examenes`,
      formData,
      {
        withCredentials: true,
        headers: new HttpHeaders({
          [HEADER_IDEMPOTENCY_EXAMEN]: idempotencyKey,
        }),
      },
    );
  }

  obtenerExamen(
    paraleloId: string,
    examenId: string,
  ): Observable<ObtenerExamenFase1Response> {
    return this.http.get<ObtenerExamenFase1Response>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/examenes/${encodeURIComponent(examenId)}`,
      { withCredentials: true },
    );
  }

  obtenerEnunciado(paraleloId: string, examenId: string): Observable<Blob> {
    return this.http.get(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/examenes/${encodeURIComponent(examenId)}/enunciado`,
      {
        withCredentials: true,
        responseType: 'blob',
      },
    );
  }

  reintentarReferencia(
    paraleloId: string,
    examenId: string,
  ): Observable<ReintentarReferenciaFase1Response> {
    return this.http.post<ReintentarReferenciaFase1Response>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/examenes/${encodeURIComponent(examenId)}/reintentos`,
      null,
      { withCredentials: true },
    );
  }

  listarCuadernillos(
    paraleloId: string,
    examenId: string,
  ): Observable<ListarCuadernillosFase1Response> {
    return this.http.get<ListarCuadernillosFase1Response>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/examenes/${encodeURIComponent(examenId)}/cuadernillos`,
      { withCredentials: true },
    );
  }

  recibirCuadernillo(
    paraleloId: string,
    examenId: string,
    payload: CargaCuadernilloPayload,
    idempotencyKey: string,
  ): Observable<RecibirCuadernilloFase1Response> {
    const formData = new FormData();
    formData.append(CAMPOS_CUADERNILLO.inscripcionId, payload.inscripcionId);
    for (const pagina of payload.paginas) {
      formData.append(CAMPOS_CUADERNILLO.paginas, pagina, pagina.name);
    }

    return this.http.post<RecibirCuadernilloFase1Response>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/examenes/${encodeURIComponent(examenId)}/cuadernillos`,
      formData,
      {
        withCredentials: true,
        headers: new HttpHeaders({
          [HEADER_IDEMPOTENCY_CUADERNILLO]: idempotencyKey,
        }),
      },
    );
  }

  obtenerCuadernillo(
    paraleloId: string,
    examenId: string,
    cuadernilloId: string,
  ): Observable<ObtenerCuadernilloFase1Response> {
    return this.http.get<ObtenerCuadernilloFase1Response>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/examenes/${encodeURIComponent(examenId)}/cuadernillos/${encodeURIComponent(cuadernilloId)}`,
      { withCredentials: true },
    );
  }

  obtenerPaginaCuadernillo(
    paraleloId: string,
    examenId: string,
    cuadernilloId: string,
    numero: number,
  ): Observable<Blob> {
    return this.http.get(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/examenes/${encodeURIComponent(examenId)}/cuadernillos/${encodeURIComponent(cuadernilloId)}/paginas/${numero}`,
      {
        withCredentials: true,
        responseType: 'blob',
      },
    );
  }

  descargarInformePdf(
    paraleloId: string,
    examenId: string,
    cuadernilloId: string,
  ): Observable<HttpResponse<Blob>> {
    return this.http.get(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/examenes/${encodeURIComponent(examenId)}/cuadernillos/${encodeURIComponent(cuadernilloId)}/informe`,
      {
        withCredentials: true,
        responseType: 'blob',
        observe: 'response',
        cache: 'no-store',
      },
    );
  }

  reintentarCuadernillo(
    paraleloId: string,
    examenId: string,
    cuadernilloId: string,
  ): Observable<ReintentarCuadernilloFase1Response> {
    return this.http.post<ReintentarCuadernilloFase1Response>(
      `/api/paralelos/${encodeURIComponent(paraleloId)}/examenes/${encodeURIComponent(examenId)}/cuadernillos/${encodeURIComponent(cuadernilloId)}/reintentos`,
      null,
      { withCredentials: true },
    );
  }
}
