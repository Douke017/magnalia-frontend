import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { LOGOUT_PENDING_STORAGE_KEY } from '../../../core/auth/logout-pending-storage.token';
import { MisParalelosStore } from './mis-paralelos.store';
import type { ParaleloResumen } from './paralelo-resumen.model';
import { ParaleloDetalleStore } from './paralelo-detalle.store';

const MUESTRA: ParaleloResumen[] = [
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

describe('Stores acotados por pagina (MisParalelosStore y ParaleloDetalleStore)', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        MisParalelosStore,
        ParaleloDetalleStore,
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
  });

  it('MisParalelosStore conserva orden de la API y redirige ante 401 vigente', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const store = TestBed.inject(MisParalelosStore);

    store.cargar();
    httpTesting.expectOne('/api/paralelos').flush(MUESTRA);
    expect(store.estado()).toEqual({ tipo: 'cargado', paralelos: MUESTRA });
    expect(store.totalParalelos()).toBe(2);

    store.cargar();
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

  it('ParaleloDetalleStore cancela la consulta anterior con switchMap al cambiar de UUID', () => {
    const store = TestBed.inject(ParaleloDetalleStore);

    store.cargar(MUESTRA[0].id);
    const firstReq = httpTesting.expectOne(`/api/paralelos/${MUESTRA[0].id}`);

    store.cargar(MUESTRA[1].id);
    expect(firstReq.cancelled).toBe(true);

    const secondReq = httpTesting.expectOne(`/api/paralelos/${MUESTRA[1].id}`);
    secondReq.flush(MUESTRA[1]);

    expect(store.estado()).toEqual({ tipo: 'cargado', paralelo: MUESTRA[1] });
  });

  it('ParaleloDetalleStore distingue 400, 404 y 503 con reintento', () => {
    const store = TestBed.inject(ParaleloDetalleStore);

    store.cargar('no-es-uuid');
    httpTesting
      .expectOne('/api/paralelos/no-es-uuid')
      .flush(
        { statusCode: 400, message: 'UUID inválido.' },
        { status: 400, statusText: 'Bad Request' },
      );
    expect(store.estado()).toEqual({ tipo: 'invalido' });

    store.cargar('cccc3333-3333-4333-8333-333333333333');
    httpTesting
      .expectOne('/api/paralelos/cccc3333-3333-4333-8333-333333333333')
      .flush(
        { statusCode: 404, message: 'Paralelo no encontrado.' },
        { status: 404, statusText: 'Not Found' },
      );
    expect(store.estado()).toEqual({ tipo: 'no-encontrado' });

    store.cargar(MUESTRA[1].id);
    httpTesting
      .expectOne(`/api/paralelos/${MUESTRA[1].id}`)
      .flush(
        { statusCode: 503, message: 'No disponible.' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    expect(store.estado()).toEqual({ tipo: 'error' });

    store.reintentar();
    httpTesting.expectOne(`/api/paralelos/${MUESTRA[1].id}`).flush(MUESTRA[1]);
    expect(store.estado()).toEqual({ tipo: 'cargado', paralelo: MUESTRA[1] });
  });

  it('no dispara consultas mientras exista cierre de sesion pendiente', () => {
    window.sessionStorage.setItem(LOGOUT_PENDING_STORAGE_KEY, '1');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        MisParalelosStore,
        ParaleloDetalleStore,
      ],
    });

    const listaStore = TestBed.inject(MisParalelosStore);
    const detalleStore = TestBed.inject(ParaleloDetalleStore);
    httpTesting = TestBed.inject(HttpTestingController);

    listaStore.cargar();
    detalleStore.cargar(MUESTRA[0].id);

    httpTesting.expectNone('/api/paralelos');
    httpTesting.expectNone(`/api/paralelos/${MUESTRA[0].id}`);
  });
});
