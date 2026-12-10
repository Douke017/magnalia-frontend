import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { LOGOUT_PENDING_STORAGE_KEY } from '../../../core/auth/logout-pending-storage.token';
import { MySectionsStore } from './my-sections.store';
import type { SectionSummary } from './section-summary.model';
import { SectionDetailStore } from './section-detail.store';

const SAMPLE: SectionSummary[] = [
  {
    id: 'aaaa1111-1111-4111-8111-111111111111',
    designacion: 'Paralelo A',
    materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
    semestre: { periodo: '1-2026' },
  },
  {
    id: 'aaaa2222-2222-4222-8222-222222222222',
    designacion: 'Paralelo B',
    materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
    semestre: { periodo: '1-2026' },
  },
];

describe('Page-scoped section stores', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        MySectionsStore,
        SectionDetailStore,
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
  });

  it('keeps API order in MySectionsStore and redirects on an active 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const store = TestBed.inject(MySectionsStore);

    store.load();
    httpTesting.expectOne('/api/paralelos').flush(SAMPLE);
    expect(store.state()).toEqual({ type: 'loaded', sections: SAMPLE });
    expect(store.totalSections()).toBe(2);

    store.load();
    httpTesting
      .expectOne('/api/paralelos')
      .flush(
        { statusCode: 401, message: 'No autenticado.' },
        { status: 401, statusText: 'Unauthorized' },
      );

    expect(navigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { motivo: 'sesion' },
      replaceUrl: true,
    });
  });

  it('cancels the previous detail request with switchMap when the UUID changes', () => {
    const store = TestBed.inject(SectionDetailStore);

    store.load(SAMPLE[0].id);
    const firstReq = httpTesting.expectOne(`/api/paralelos/${SAMPLE[0].id}`);

    store.load(SAMPLE[1].id);
    expect(firstReq.cancelled).toBe(true);

    const secondReq = httpTesting.expectOne(`/api/paralelos/${SAMPLE[1].id}`);
    secondReq.flush(SAMPLE[1]);

    expect(store.state()).toEqual({ type: 'loaded', section: SAMPLE[1] });
  });

  it('distinguishes 400, 404 and a retryable 503', () => {
    const store = TestBed.inject(SectionDetailStore);

    store.load('no-es-uuid');
    httpTesting
      .expectOne('/api/paralelos/no-es-uuid')
      .flush(
        { statusCode: 400, message: 'UUID inválido.' },
        { status: 400, statusText: 'Bad Request' },
      );
    expect(store.state()).toEqual({ type: 'invalid' });

    store.load('cccc3333-3333-4333-8333-333333333333');
    httpTesting
      .expectOne('/api/paralelos/cccc3333-3333-4333-8333-333333333333')
      .flush(
        { statusCode: 404, message: 'Paralelo no encontrado.' },
        { status: 404, statusText: 'Not Found' },
      );
    expect(store.state()).toEqual({ type: 'not-found' });

    store.load(SAMPLE[1].id);
    httpTesting
      .expectOne(`/api/paralelos/${SAMPLE[1].id}`)
      .flush(
        { statusCode: 503, message: 'No disponible.' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    expect(store.state()).toEqual({ type: 'error' });

    store.retry();
    httpTesting.expectOne(`/api/paralelos/${SAMPLE[1].id}`).flush(SAMPLE[1]);
    expect(store.state()).toEqual({ type: 'loaded', section: SAMPLE[1] });
  });

  it('skips protected requests while logout is pending', () => {
    window.sessionStorage.setItem(LOGOUT_PENDING_STORAGE_KEY, '1');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        MySectionsStore,
        SectionDetailStore,
      ],
    });

    const listStore = TestBed.inject(MySectionsStore);
    const detailStore = TestBed.inject(SectionDetailStore);
    httpTesting = TestBed.inject(HttpTestingController);

    listStore.load();
    detailStore.load(SAMPLE[0].id);

    httpTesting.expectNone('/api/paralelos');
    httpTesting.expectNone(`/api/paralelos/${SAMPLE[0].id}`);
  });
});
