import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiBaseUrlInterceptor, clearBearerSessionToken } from './api-url';

describe('apiBaseUrlInterceptor token scoping', () => {
  let http: HttpClient;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    (globalThis as Record<string, unknown>)['__MAGNALIA_CONFIG__'] = {
      apiBaseUrl: 'https://api.magnalia.example',
    };
    sessionStorage.setItem('magnalia.session.bearer', 'secret-bearer-token');

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiBaseUrlInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    clearBearerSessionToken();
    delete (globalThis as Record<string, unknown>)['__MAGNALIA_CONFIG__'];
    vi.restoreAllMocks();
  });

  it('attaches Authorization Bearer exclusively to /api/ requests and never leaks it to static or external URLs', () => {
    http.get('/api/paralelos').subscribe();
    const apiReq = httpTesting.expectOne('https://api.magnalia.example/api/paralelos');
    expect(apiReq.request.headers.get('Authorization')).toBe('Bearer secret-bearer-token');
    apiReq.flush([]);

    http.get('/assets/icon.svg', { responseType: 'text' }).subscribe();
    const assetReq = httpTesting.expectOne('/assets/icon.svg');
    expect(assetReq.request.headers.has('Authorization')).toBe(false);
    assetReq.flush('<svg/>');

    http.get('https://storage.external.example/presigned-object').subscribe();
    const externalReq = httpTesting.expectOne('https://storage.external.example/presigned-object');
    expect(externalReq.request.headers.has('Authorization')).toBe(false);
    externalReq.flush({});
  });
});
