import { HttpClient, type HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type Observable, timeout } from 'rxjs';
import { BROWSER_NAVIGATION } from './browser-navigation.token';
import { resolveApiUrl } from '../config/api-url';

export const LOGOUT_TIMEOUT_MS = 10_000;

@Injectable({
  providedIn: 'root',
})
export class AuthApiService {
  private readonly http = inject(HttpClient);
  private readonly browserNavigation = inject(BROWSER_NAVIGATION);

  startGoogleSignIn(): void {
    this.browserNavigation.navigateTo(resolveApiUrl('/api/auth/google'));
  }

  logout(): Observable<HttpResponse<void>> {
    return this.http
      .post<void>('/api/auth/logout', null, {
        withCredentials: true,
        observe: 'response',
      })
      .pipe(timeout(LOGOUT_TIMEOUT_MS));
  }
}
