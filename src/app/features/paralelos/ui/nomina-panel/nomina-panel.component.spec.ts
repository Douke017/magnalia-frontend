import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { NOMINA_MAX_BYTES } from '../../data-access/nomina-paralelo.store';
import { NominaPanelComponent } from './nomina-panel.component';

const PARALELO_ID = 'aaaa2222-2222-4222-8222-222222222222';

const NOMINA_INICIAL = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    nombre: 'Ana Pérez',
    correo: 'ana.perez@ucb.edu.bo',
  },
];

function seleccionarArchivo(input: HTMLInputElement, file: File): void {
  Object.defineProperty(input, 'files', {
    value: [file],
    configurable: true,
  });
  input.dispatchEvent(new Event('change'));
}

describe('NominaPanelComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NominaPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('envia CSV multilinea de 1.000 registros en el campo archivo y refresca la nomina', () => {
    const fixture = TestBed.createComponent(NominaPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="nomina-vacia"]'),
    ).not.toBeNull();

    const otrosRegistros = Array.from(
      { length: 999 },
      (_, idx) => `Estudiante ${idx + 2},est${idx + 2}@ucb.edu.bo`,
    );
    const csvMultilinea = [
      'nombre,correo',
      '"Pérez\nGómez, Ana",ana.perez@ucb.edu.bo',
      ...otrosRegistros,
    ].join('\n');

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-archivo-nomina"]',
    ) as HTMLInputElement;
    seleccionarArchivo(
      input,
      new File([csvMultilinea], 'nomina-1000.csv', { type: 'text/csv' }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-importar-nomina"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const postReq = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/nomina/importaciones`,
    );
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.withCredentials).toBe(true);
    expect(postReq.request.body instanceof FormData).toBe(true);
    expect((postReq.request.body as FormData).get('archivo')).toBeInstanceOf(
      File,
    );

    postReq.flush({ creadas: 2, existentes: 0 });
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="resultado-importacion"]')
        ?.textContent,
    ).toContain('2');

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([
      ...NOMINA_INICIAL,
      {
        id: '10000000-0000-4000-8000-000000000002',
        nombre: 'Luis Rojas',
        correo: 'luis@ucb.edu.bo',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-nomina"]')
        ?.textContent,
    ).toContain('2 estudiantes');
    const enlaceRevisar = fixture.nativeElement.querySelector(
      `[data-testid="btn-revisar-${NOMINA_INICIAL[0].id}"]`,
    ) as HTMLAnchorElement;
    expect(enlaceRevisar?.textContent?.trim()).toBe('Revisar examen');
    expect(enlaceRevisar?.getAttribute('aria-label')).toBe(
      `Revisar examen de ${NOMINA_INICIAL[0].nombre}`,
    );
    expect(enlaceRevisar?.getAttribute('href')).toContain(
      `/paralelos/${PARALELO_ID}/examenes`,
    );
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="instrucciones-plantilla"]',
      )?.textContent,
    ).not.toContain('2 MiB');
  });

  it('ante 422 NOMINA_INVALIDA preserva la nomina previa y muestra NOMINA_VACIA y filas observadas', () => {
    const fixture = TestBed.createComponent(NominaPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/nomina`)
      .flush(NOMINA_INICIAL);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-archivo-nomina"]',
    ) as HTMLInputElement;
    seleccionarArchivo(
      input,
      new File(['nombre,correo\n'], 'vacia.csv', { type: 'text/csv' }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-importar-nomina"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/nomina/importaciones`)
      .flush(
        {
          statusCode: 422,
          codigo: 'NOMINA_INVALIDA',
          message: 'El archivo no contiene estudiantes válidos.',
          filas: [
            { fila: 1, codigo: 'NOMINA_VACIA' },
            { fila: 3, codigo: 'CORREO_INVALIDO' },
            { fila: 5, codigo: 'CODIGO_FUTURO' },
          ],
        },
        { status: 422, statusText: 'Unprocessable Entity' },
      );
    fixture.detectChanges();

    const errorPanel = fixture.nativeElement.querySelector(
      '[data-testid="error-importacion-nomina"]',
    )?.textContent as string;
    expect(errorPanel).toContain('Archivo sin datos');
    expect(errorPanel).toContain('solo contiene la cabecera');
    expect(errorPanel).toContain('Fila 3');
    expect(errorPanel).toContain('Fila 5');
    expect(errorPanel).toContain('permanece sin cambios');

    expect(
      fixture.nativeElement.querySelector('[data-testid="lista-nomina"]')
        ?.textContent,
    ).toContain('Ana Pérez');
  });

  it('bloquea en cliente archivos mayores a 2 MiB o formatos no ofrecidos sin disparar HTTP', () => {
    const fixture = TestBed.createComponent(NominaPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/nomina`)
      .flush(NOMINA_INICIAL);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-archivo-nomina"]',
    ) as HTMLInputElement;
    seleccionarArchivo(
      input,
      new File([new Uint8Array(NOMINA_MAX_BYTES + 1)], 'pesado.csv', {
        type: 'text/csv',
      }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-importar-nomina"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting.expectNone(`/api/paralelos/${PARALELO_ID}/nomina/importaciones`);
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-importacion-nomina"]',
      )?.textContent,
    ).toContain('2 MiB');

    seleccionarArchivo(
      input,
      new File(['%PDF-1.7'], 'nomina.pdf', { type: 'application/pdf' }),
    );
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-importar-nomina"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting.expectNone(`/api/paralelos/${PARALELO_ID}/nomina/importaciones`);
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-importacion-nomina"]',
      )?.textContent,
    ).toContain('Formato no admitido');
  });

  it('ante 503 con ErrorFase1 o perdida de conexion mantiene Actualizar nomina y recupera inscripciones guardadas', () => {
    const fixture = TestBed.createComponent(NominaPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/nomina`)
      .flush(NOMINA_INICIAL);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-archivo-nomina"]',
    ) as HTMLInputElement;
    seleccionarArchivo(
      input,
      new File(
        ['nombre,correo\nCarlos Vega,carlos.vega@ucb.edu.bo\n'],
        'intermediario-503.csv',
        { type: 'text/csv' },
      ),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-importar-nomina"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    // 503 con cuerpo ErrorFase1 válido (ej. intermediario tras guardado en Nest)
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/nomina/importaciones`)
      .flush(
        {
          statusCode: 503,
          codigo: 'DEPENDENCIA_NO_DISPONIBLE',
          message: 'Servicio temporalmente no disponible.',
        },
        { status: 503, statusText: 'Service Unavailable' },
      );
    fixture.detectChanges();

    const aviso = fixture.nativeElement.querySelector(
      '[data-testid="importacion-sin-confirmar"]',
    )?.textContent as string;
    expect(aviso).toContain('sin confirmar');

    const btnActualizar = fixture.nativeElement.querySelector(
      '[data-testid="btn-actualizar-nomina-sin-confirmar"]',
    ) as HTMLButtonElement;
    btnActualizar.click();
    fixture.detectChanges();

    // Si «Actualizar nómina» falla con 503, el aviso sigue visible hasta que «Reintentar» confirme con 200
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/nomina`)
      .flush(
        { statusCode: 503, codigo: 'DEPENDENCIA_NO_DISPONIBLE', message: 'Temporal.' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="importacion-sin-confirmar"]',
      ),
    ).not.toBeNull();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-nomina"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/nomina`).flush([
      ...NOMINA_INICIAL,
      {
        id: '10000000-0000-4000-8000-000000000009',
        nombre: 'Carlos Vega',
        correo: 'carlos.vega@ucb.edu.bo',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="lista-nomina"]')
        ?.textContent,
    ).toContain('Carlos Vega');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="importacion-sin-confirmar"]',
      ),
    ).toBeNull();
  });

  it('si un GET de recuperacion completa mientras hay un POST en curso no desbloquea el selector ni descarta archivos', () => {
    const fixture = TestBed.createComponent(NominaPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/nomina`)
      .flush(NOMINA_INICIAL);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-archivo-nomina"]',
    ) as HTMLInputElement;
    const btnImportar = fixture.nativeElement.querySelector(
      '[data-testid="btn-importar-nomina"]',
    ) as HTMLButtonElement;

    // 1. Primer envío falla con 503 ambiguo
    seleccionarArchivo(
      input,
      new File(['nombre,correo\nUno,uno@ucb.edu.bo\n'], 'primero.csv', {
        type: 'text/csv',
      }),
    );
    fixture.detectChanges();
    btnImportar.click();
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/nomina/importaciones`)
      .flush(
        { statusCode: 503, codigo: 'DEPENDENCIA_NO_DISPONIBLE', message: 'Temporal' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    fixture.detectChanges();

    // 2. Docente pulsa «Actualizar nómina» y el GET queda retenido
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-actualizar-nomina-sin-confirmar"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    const getRecuperacion = httpTesting.expectOne(
      (req) =>
        req.method === 'GET' && req.url === `/api/paralelos/${PARALELO_ID}/nomina`,
    );

    // 3. Mientras el GET sigue pendiente, selecciona y envía un segundo archivo
    seleccionarArchivo(
      input,
      new File(['nombre,correo\nDos,dos@ucb.edu.bo\n'], 'segundo.csv', {
        type: 'text/csv',
      }),
    );
    fixture.detectChanges();
    btnImportar.click();
    fixture.detectChanges();

    const postSegundo = httpTesting.expectOne(
      (req) =>
        req.method === 'POST' &&
        req.url === `/api/paralelos/${PARALELO_ID}/nomina/importaciones`,
    );
    expect(input.disabled).toBe(true);

    // 4. Al completarse el GET previo, el estado debe seguir en subiendo (selector bloqueado)
    getRecuperacion.flush(NOMINA_INICIAL);
    fixture.detectChanges();
    expect(input.disabled).toBe(true);
    expect(btnImportar.textContent).toContain('Importando…');

    // 5. Al cerrar el segundo POST, refresca la nómina con éxito
    postSegundo.flush({ creadas: 1, existentes: 1 });
    fixture.detectChanges();
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/nomina`)
      .flush(NOMINA_INICIAL);
    fixture.detectChanges();
    expect(input.disabled).toBe(false);
  });

  it('redirige a /login si la importacion recibe 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(NominaPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/nomina`)
      .flush(NOMINA_INICIAL);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-archivo-nomina"]',
    ) as HTMLInputElement;
    seleccionarArchivo(
      input,
      new File(['nombre,correo\nAna,ana@ucb.edu.bo\n'], 'nomina.csv', {
        type: 'text/csv',
      }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-importar-nomina"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/nomina/importaciones`)
      .flush(
        {
          statusCode: 401,
          codigo: 'SESION_REQUERIDA',
          message: 'Sesión vencida.',
        },
        { status: 401, statusText: 'Unauthorized' },
      );

    expect(navigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { motivo: 'sesion' },
      replaceUrl: true,
    });
  });
});
