import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { ROSTER_MAXIMUM_BYTES } from '../../data-access/section-roster.store';
import { RosterPanelComponent } from './roster-panel.component';

const SECTION_ID = 'aaaa2222-2222-4222-8222-222222222222';

const INITIAL_ROSTER = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    nombre: 'Ana Pérez',
    correo: 'ana.perez@ucb.edu.bo',
  },
];

function selectFile(input: HTMLInputElement, file: File): void {
  Object.defineProperty(input, 'files', {
    value: [file],
    configurable: true,
  });
  input.dispatchEvent(new Event('change'));
}

describe('RosterPanelComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [RosterPanelComponent],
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
    vi.restoreAllMocks();
  });

  it('asks before removing only the enrollment and keeps the student on conflict', () => {
    const fixture = TestBed.createComponent(RosterPanelComponent);
    fixture.componentRef.setInput('sectionId',SECTION_ID);
    fixture.detectChanges();
    const url=`/api/paralelos/${SECTION_ID}/nomina`;
    httpTesting.expectOne(url).flush(INITIAL_ROSTER);
    fixture.detectChanges();
    const page:HTMLElement=fixture.nativeElement;
    const click=(selector:string)=>{
      page.querySelector<HTMLButtonElement>(selector)!.click();
      fixture.detectChanges();
    };
    click('.remove');
    expect(page.querySelector('dialog')?.textContent).toContain(INITIAL_ROSTER[0].nombre);
    click('dialog footer button');
    httpTesting.expectNone(req=>req.method==='DELETE');
    click('.remove');
    click('dialog .confirm');
    const target=url+'/'+INITIAL_ROSTER[0].id;
    httpTesting.expectOne({method:'DELETE',url:target}).flush({message:'Hay resoluciones.'},{status:409,statusText:'Conflict'});
    fixture.detectChanges();
    expect(page.querySelector('dialog [role=alert]')?.textContent).toContain('Hay resoluciones.');
    click('dialog .confirm');
    httpTesting.expectOne({method:'DELETE',url:target}).flush(null,{status:204,statusText:'No Content'});
    httpTesting.expectOne(url).flush([]);
    fixture.detectChanges();
    expect(page.querySelector('[data-testid=roster-empty]')).not.toBeNull();
  });

  it('uploads a multiline CSV with 1000 records in the archivo field and refreshes the roster', () => {
    const fixture = TestBed.createComponent(RosterPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="roster-empty"]'),
    ).not.toBeNull();

    const otherRegistros = Array.from(
      { length: 999 },
      (_, idx) => `Estudiante ${idx + 2},est${idx + 2}@ucb.edu.bo`,
    );
    const multilineCsv = [
      'nombre,correo',
      '"Pérez\nGómez, Ana",ana.perez@ucb.edu.bo',
      ...otherRegistros,
    ].join('\n');

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-file-roster"]',
    ) as HTMLInputElement;
    selectFile(
      input,
      new File([multilineCsv], 'nomina-1000.csv', { type: 'text/csv' }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-import-roster"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const postReq = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/nomina/importaciones`,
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
      fixture.nativeElement.querySelector('[data-testid="result-import"]')
        ?.textContent,
    ).toContain('2');

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      ...INITIAL_ROSTER,
      {
        id: '10000000-0000-4000-8000-000000000002',
        nombre: 'Luis Rojas',
        correo: 'luis@ucb.edu.bo',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="count-roster"]')
        ?.textContent,
    ).toContain('2 estudiantes');
    const linkReview = fixture.nativeElement.querySelector(
      `[data-testid="btn-review-${INITIAL_ROSTER[0].id}"]`,
    ) as HTMLAnchorElement;
    expect(linkReview?.textContent?.trim()).toBe('Revisar resolución');
    expect(linkReview?.getAttribute('aria-label')).toBe(
      `Revisar resolución de ${INITIAL_ROSTER[0].nombre}`,
    );
    expect(linkReview?.getAttribute('href')).toContain(
      `/paralelos/${SECTION_ID}/examenes`,
    );
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="instructions-template"]',
      )?.textContent,
    ).not.toContain('2 MiB');
  });

  it('preserves the roster after 422 NOMINA_INVALIDA and shows NOMINA_VACIA and rejected rows', () => {
    const fixture = TestBed.createComponent(RosterPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina`)
      .flush(INITIAL_ROSTER);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-file-roster"]',
    ) as HTMLInputElement;
    selectFile(
      input,
      new File(['nombre,correo\n'], 'vacia.csv', { type: 'text/csv' }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-import-roster"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina/importaciones`)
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
      '[data-testid="error-import-roster"]',
    )?.textContent as string;
    expect(errorPanel).toContain('Archivo sin datos');
    expect(errorPanel).toContain('solo contiene la cabecera');
    expect(errorPanel).toContain('Fila 3');
    expect(errorPanel).toContain('Fila 5');
    expect(errorPanel).toContain('permanece sin cambios');

    expect(
      fixture.nativeElement.querySelector('[data-testid="list-roster"]')
        ?.textContent,
    ).toContain('Ana Pérez');
  });

  it('rejects files over 2 MiB and unsupported formats before sending HTTP', () => {
    const fixture = TestBed.createComponent(RosterPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina`)
      .flush(INITIAL_ROSTER);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-file-roster"]',
    ) as HTMLInputElement;
    selectFile(
      input,
      new File([new Uint8Array(ROSTER_MAXIMUM_BYTES + 1)], 'pesado.csv', {
        type: 'text/csv',
      }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-import-roster"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting.expectNone(`/api/paralelos/${SECTION_ID}/nomina/importaciones`);
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-import-roster"]',
      )?.textContent,
    ).toContain('2 MiB');

    selectFile(
      input,
      new File(['%PDF-1.7'], 'nomina.pdf', { type: 'application/pdf' }),
    );
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-import-roster"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting.expectNone(`/api/paralelos/${SECTION_ID}/nomina/importaciones`);
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-import-roster"]',
      )?.textContent,
    ).toContain('Formato no admitido');
  });

  it('keeps roster refresh after 503 or connection loss and recovers saved enrollments', () => {
    const fixture = TestBed.createComponent(RosterPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina`)
      .flush(INITIAL_ROSTER);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-file-roster"]',
    ) as HTMLInputElement;
    selectFile(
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
        '[data-testid="btn-import-roster"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    // A 503 with a valid ErrorFase1 body can occur after Nest saves the roster.
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina/importaciones`)
      .flush(
        {
          statusCode: 503,
          codigo: 'DEPENDENCIA_NO_DISPONIBLE',
          message: 'Servicio temporalmente no disponible.',
        },
        { status: 503, statusText: 'Service Unavailable' },
      );
    fixture.detectChanges();

    const notice = fixture.nativeElement.querySelector(
      '[data-testid="import-without-confirm"]',
    )?.textContent as string;
    expect(notice).toContain('sin confirmar');

    const btnRefresh = fixture.nativeElement.querySelector(
      '[data-testid="btn-refresh-roster-without-confirm"]',
    ) as HTMLButtonElement;
    btnRefresh.click();
    fixture.detectChanges();

    // If roster refresh returns 503, keep the warning until retry returns 200.
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina`)
      .flush(
        { statusCode: 503, codigo: 'DEPENDENCIA_NO_DISPONIBLE', message: 'Temporal.' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="import-without-confirm"]',
      ),
    ).not.toBeNull();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-retry-roster"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      ...INITIAL_ROSTER,
      {
        id: '10000000-0000-4000-8000-000000000009',
        nombre: 'Carlos Vega',
        correo: 'carlos.vega@ucb.edu.bo',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="list-roster"]')
        ?.textContent,
    ).toContain('Carlos Vega');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="import-without-confirm"]',
      ),
    ).toBeNull();
  });

  it('keeps the file picker disabled and retains the files when a recovery GET completes during a POST', () => {
    const fixture = TestBed.createComponent(RosterPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina`)
      .flush(INITIAL_ROSTER);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-file-roster"]',
    ) as HTMLInputElement;
    const btnImport = fixture.nativeElement.querySelector(
      '[data-testid="btn-import-roster"]',
    ) as HTMLButtonElement;

    // 1. The first submission returns an ambiguous 503.
    selectFile(
      input,
      new File(['nombre,correo\nUno,uno@ucb.edu.bo\n'], 'primero.csv', {
        type: 'text/csv',
      }),
    );
    fixture.detectChanges();
    btnImport.click();
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina/importaciones`)
      .flush(
        { statusCode: 503, codigo: 'DEPENDENCIA_NO_DISPONIBLE', message: 'Temporal' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    fixture.detectChanges();

    // 2. Start roster refresh and hold its GET response.
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-refresh-roster-without-confirm"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    const recoveryGet = httpTesting.expectOne(
      (req) =>
        req.method === 'GET' && req.url === `/api/paralelos/${SECTION_ID}/nomina`,
    );

    // 3. Select and submit a second file while the GET is pending.
    selectFile(
      input,
      new File(['nombre,correo\nDos,dos@ucb.edu.bo\n'], 'segundo.csv', {
        type: 'text/csv',
      }),
    );
    fixture.detectChanges();
    btnImport.click();
    fixture.detectChanges();

    const secondPost = httpTesting.expectOne(
      (req) =>
        req.method === 'POST' &&
        req.url === `/api/paralelos/${SECTION_ID}/nomina/importaciones`,
    );
    expect(input.disabled).toBe(true);

    // 4. Completing the earlier GET leaves the file picker disabled during upload.
    recoveryGet.flush(INITIAL_ROSTER);
    fixture.detectChanges();
    expect(input.disabled).toBe(true);
    expect(btnImport.textContent).toContain('Importando…');

    // 5. Refresh the roster successfully after the second POST completes.
    secondPost.flush({ creadas: 1, existentes: 1 });
    fixture.detectChanges();
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina`)
      .flush(INITIAL_ROSTER);
    fixture.detectChanges();
    expect(input.disabled).toBe(false);
  });

  it('redirects to /login when the import returns 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(RosterPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina`)
      .flush(INITIAL_ROSTER);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-file-roster"]',
    ) as HTMLInputElement;
    selectFile(
      input,
      new File(['nombre,correo\nAna,ana@ucb.edu.bo\n'], 'nomina.csv', {
        type: 'text/csv',
      }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-import-roster"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina/importaciones`)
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

  it('preserves the already-loaded roster table when the background GET refresh after a 200 import fails', () => {
    const fixture = TestBed.createComponent(RosterPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina`)
      .flush(INITIAL_ROSTER);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-file-roster"]',
    ) as HTMLInputElement;
    selectFile(
      input,
      new File(['nombre,correo\nNuevo,nuevo@ucb.edu.bo\n'], 'nuevo.csv', {
        type: 'text/csv',
      }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-import-roster"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina/importaciones`)
      .flush({ creadas: 1, existentes: 0 });
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/nomina`)
      .flush(
        { statusCode: 503, codigo: 'DEPENDENCIA_NO_DISPONIBLE', message: 'Temporal' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="list-roster"]')
        ?.textContent,
    ).toContain('Ana Pérez');
    expect(
      fixture.nativeElement.querySelector('[data-testid="error-refresh-roster"]'),
    ).not.toBeNull();
  });
});
