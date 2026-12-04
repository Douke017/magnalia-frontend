import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ParaleloResumen } from './paralelo-resumen.model';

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
}
