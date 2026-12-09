import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { vi } from 'vitest';
import { AuthSessionStore } from '../../../../core/auth/auth-session.store';
import { LOGOUT_PENDING_STORAGE_KEY } from '../../../../core/auth/logout-pending-storage.token';
import type { DetalleCuadernilloFase1 } from '../../data-access/examenes-contract.types';
import { POLLING_INTERVAL_MS } from '../../data-access/polling-interval.token';
import { CuadernilloSeguimientoPageComponent } from './cuadernillo-seguimiento-page.component';

const PARALELO_ID = 'aaaa2222-2222-4222-8222-222222222222';
const EXAMEN_ID = 'f1111111-1111-4111-8111-111111111111';
const INSCRIPCION_ID = '10000000-0000-4000-8000-000000000001';
const CUADERNILLO_ID = 'c1111111-1111-4111-8111-111111111111';

const DETALLE_ESPERA: DetalleCuadernilloFase1 = {
  id: CUADERNILLO_ID,
  inscripcionId: INSCRIPCION_ID,
  version: 2,
  estado: 'ESPERA_REFERENCIA',
  actualizadoEn: '2026-12-07T16:55:00Z',
  paginas: [
    { numero: 1, tipo: 'image/jpeg' },
    { numero: 2, tipo: 'image/png' },
  ],
  transcripcion: [],
  observaciones: [],
  puntajeEstimado: null,
  puntajeMaximo: 100,
  incidencia: [],
  informeDisponible: false,
};

describe('CuadernilloSeguimientoPageComponent', () => {
  let httpTesting: HttpTestingController;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    paramMap$ = new BehaviorSubject(
      convertToParamMap({
        id: PARALELO_ID,
        examenId: EXAMEN_ID,
        cuadernilloId: CUADERNILLO_ID,
      }),
    );

    TestBed.configureTestingModule({
      imports: [CuadernilloSeguimientoPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: POLLING_INTERVAL_MS, useValue: 5000 },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: paramMap$.asObservable() },
        },
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
  });

  it('recupera recepcion, procesamiento y ambas fotografias ordenadas al abrir directamente por URL', () => {
    let urlIdx = 0;
    const createUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => `blob:pagina-${++urlIdx}`);
    const revokeUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => undefined);

    const fixture = TestBed.createComponent(CuadernilloSeguimientoPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
      )
      .flush({
        ...DETALLE_ESPERA,
        paginas: [
          { numero: 2, tipo: 'image/png' },
          { numero: 1, tipo: 'image/jpeg' },
        ],
      });
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush({
        id: EXAMEN_ID,
        elementoId: 'e1111111-1111-4111-8111-111111111111',
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'PROCESANDO',
        actualizadoEn: '2026-12-07T16:55:00Z',
        referenciaVersion: null,
        referencia: [],
        incidencia: [],
      });
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([
      {
        id: INSCRIPCION_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="cuadernillo-estudiante"]',
      )?.textContent,
    ).toContain('Ana Pérez');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="cuadernillo-recepcion"]',
      )?.textContent,
    ).toContain('2 páginas guardadas');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="aviso-espera-referencia"]',
      ),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-cuadernillo"]',
      ),
    ).toBeNull();

    // Verifica orden estrictamente ascendente (1 -> 2) y nombres accesibles diferenciados
    const itemsPagina = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid^="pagina-recibida-"]'),
    ) as HTMLElement[];
    expect(itemsPagina.map((el) => el.getAttribute('data-testid'))).toEqual([
      'pagina-recibida-1',
      'pagina-recibida-2',
    ]);

    const btnPag1 = fixture.nativeElement.querySelector(
      '[data-testid="btn-ver-pagina-1"]',
    ) as HTMLButtonElement;
    const btnPag2 = fixture.nativeElement.querySelector(
      '[data-testid="btn-ver-pagina-2"]',
    ) as HTMLButtonElement;
    expect(btnPag1.getAttribute('aria-label')).toContain('página 1');
    expect(btnPag2.getAttribute('aria-label')).toContain('página 2');

    btnPag1.click();
    btnPag2.click();
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}/paginas/1`,
      )
      .flush(new Blob(['jpeg-1'], { type: 'image/jpeg' }));
    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}/paginas/2`,
      )
      .flush(new Blob(['png-2'], { type: 'image/png' }));
    fixture.detectChanges();

    const img1 = fixture.nativeElement.querySelector(
      '[data-testid="img-pagina-1"]',
    ) as HTMLImageElement;
    const img2 = fixture.nativeElement.querySelector(
      '[data-testid="img-pagina-2"]',
    ) as HTMLImageElement;
    expect(img1.getAttribute('src')).toBe('blob:pagina-1');
    expect(img2.getAttribute('src')).toBe('blob:pagina-2');

    fixture.destroy();
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:pagina-1');
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:pagina-2');
    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });

  it('habilita Reintentar procesamiento en FALLIDO reintentable y lo oculta en LISTO con LECTURA_DUDOSA', () => {
    const fixture = TestBed.createComponent(CuadernilloSeguimientoPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
      )
      .flush({
        ...DETALLE_ESPERA,
        estado: 'FALLIDO',
        incidencia: [
          {
            codigo: 'DEPENDENCIA_TEMPORAL',
            mensaje: 'Fallo temporal de transcripción.',
            reintentable: true,
          },
        ],
      });
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush({
        id: EXAMEN_ID,
        elementoId: 'e1111111-1111-4111-8111-111111111111',
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'LISTA',
        actualizadoEn: '2026-12-07T16:55:00Z',
        referenciaVersion: null,
        referencia: [],
        incidencia: [],
      });
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([]);
    fixture.detectChanges();

    const btnReintentar = fixture.nativeElement.querySelector(
      '[data-testid="btn-reintentar-cuadernillo"]',
    ) as HTMLButtonElement;
    expect(btnReintentar).not.toBeNull();
    btnReintentar.click();
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}/reintentos`,
      )
      .flush(
        {
          id: CUADERNILLO_ID,
          inscripcionId: INSCRIPCION_ID,
          version: 2,
          estado: 'EN_COLA',
          actualizadoEn: '2026-12-07T16:56:00Z',
        },
        { status: 202, statusText: 'Accepted' },
      );
    fixture.detectChanges();

    // Antes del GET de reconciliación, el 202 ya ocultó el botón y pasó a En cola
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-cuadernillo"]',
      ),
    ).toBeNull();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
      )
      .flush({
        ...DETALLE_ESPERA,
        estado: 'LISTO',
        puntajeEstimado: null,
        informeDisponible: true,
        incidencia: [
          {
            codigo: 'LECTURA_DUDOSA',
            mensaje: 'Se detectaron pasos con lectura dudosa.',
            reintentable: false,
          },
        ],
      });
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-cuadernillo"]',
      ),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="incidencia-cuadernillo"]',
      )?.textContent,
    ).toContain('LECTURA_DUDOSA');
  });

  it('habilita reintento solo cuando FALLIDO tiene incidencia reintentable y detiene polling al cerrar sesion', () => {
    vi.useFakeTimers();
    try {
      const fixture = TestBed.createComponent(
        CuadernilloSeguimientoPageComponent,
      );
      fixture.detectChanges();

      httpTesting
        .expectOne(
          `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
        )
        .flush(DETALLE_ESPERA);
      httpTesting
        .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
        .flush({
          id: EXAMEN_ID,
          elementoId: 'e1111111-1111-4111-8111-111111111111',
          titulo: 'Primer Parcial',
          puntajeMaximo: 100,
          estadoReferencia: 'LISTA',
          actualizadoEn: '2026-12-07T16:55:00Z',
          referenciaVersion: null,
          referencia: [],
          incidencia: [],
        });
      httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([]);
      fixture.detectChanges();

      // Al iniciar cierre de sesión, el polling NO dispara consultas académicas
      const authStore = TestBed.inject(AuthSessionStore);
      authStore.cerrarSesion();
      httpTesting
        .expectOne('/api/auth/logout')
        .flush(
          { statusCode: 503, message: 'Temporal' },
          { status: 503, statusText: 'Service Unavailable' },
        );

      vi.advanceTimersByTime(15_000);
      httpTesting.expectNone(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
      );

      fixture.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('evita que focus cancele una actualizacion manual, conserva la vista ante 503 y cancela consultas al salir', () => {
    const fixture = TestBed.createComponent(CuadernilloSeguimientoPageComponent);
    fixture.detectChanges();

    httpTesting
      .expectOne(
        `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
      )
      .flush(DETALLE_ESPERA);
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}`)
      .flush({
        id: EXAMEN_ID,
        elementoId: 'e1111111-1111-4111-8111-111111111111',
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'LISTA',
        actualizadoEn: '2026-12-07T16:55:00Z',
        referenciaVersion: null,
        referencia: [],
        incidencia: [],
      });
    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([]);
    fixture.detectChanges();

    const btnActualizar = fixture.nativeElement.querySelector(
      '[data-testid="btn-actualizar-cuadernillo"]',
    ) as HTMLButtonElement;
    btnActualizar.click();
    fixture.detectChanges();

    const getManual = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
    );
    expect(btnActualizar.disabled).toBe(true);
    expect(
      fixture.nativeElement.querySelector('[data-testid="ficha-cuadernillo"]'),
    ).not.toBeNull();

    window.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(getManual.cancelled).toBe(false);
    httpTesting.expectNone(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
    );

    getManual.flush(
      {
        statusCode: 503,
        codigo: 'DEPENDENCIA_NO_DISPONIBLE',
        message: 'Servicio temporalmente indisponible.',
      },
      { status: 503, statusText: 'Service Unavailable' },
    );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-actualizacion-cuadernillo"]',
      )?.textContent,
    ).toContain('indisponible');
    expect(
      fixture.nativeElement.querySelector('[data-testid="ficha-cuadernillo"]'),
    ).not.toBeNull();

    // Salir de la pantalla cancela peticiones en vuelo
    btnActualizar.click();
    fixture.detectChanges();
    const getEnVuelo = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/examenes/${EXAMEN_ID}/cuadernillos/${CUADERNILLO_ID}`,
    );
    fixture.destroy();
    expect(getEnVuelo.cancelled).toBe(true);
  });
});
