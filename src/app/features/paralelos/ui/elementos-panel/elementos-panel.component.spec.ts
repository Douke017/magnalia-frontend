import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { ElementosPanelComponent } from './elementos-panel.component';

const PARALELO_ID = 'aaaa2222-2222-4222-8222-222222222222';

describe('ElementosPanelComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ElementosPanelComponent],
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

  it('un GET anterior en vuelo se cancela tras el POST 201 y la lectura nueva conserva ambos elementos', () => {
    const fixture = TestBed.createComponent(ElementosPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    // Retener el GET inicial
    const getInicial = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/elementos`,
    );

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-nombre"]',
    ) as HTMLInputElement;
    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-alta-elemento"]',
    ) as HTMLFormElement;

    input.value = 'Derivadas parciales';
    input.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne(
      (req) =>
        req.method === 'POST' &&
        req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
    );
    expect(postReq.request.body).toEqual({ nombre: 'Derivadas parciales' });

    postReq.flush(
      {
        id: 'e2222222-2222-4222-8222-222222222222',
        nombre: 'Derivadas parciales',
      },
      { status: 201, statusText: 'Created' },
    );
    fixture.detectChanges();

    // El switchMap de carga cancela el GET inicial retenido antes de que pueda sobrescribir el alta
    expect(getInicial.cancelled).toBe(true);
    expect(input.value).toBe('');

    const getAutoritativo = httpTesting.expectOne(
      (req) =>
        req.method === 'GET' &&
        req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
    );
    getAutoritativo.flush([
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombre: 'Límites y continuidad',
      },
      {
        id: 'e2222222-2222-4222-8222-222222222222',
        nombre: 'Derivadas parciales',
      },
    ]);
    fixture.detectChanges();

    const listaTexto = fixture.nativeElement.querySelector(
      '[data-testid="lista-elementos"]',
    )?.textContent as string;
    expect(listaTexto).toContain('Límites y continuidad');
    expect(listaTexto).toContain('Derivadas parciales');
    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-elementos"]')
        ?.textContent,
    ).toContain('2 elementos');
  });

  it('conserva un borrador posterior escrito mientras una creacion anterior sigue en vuelo', () => {
    const fixture = TestBed.createComponent(ElementosPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/elementos`)
      .flush([]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="elementos-vacio"]'),
    ).not.toBeNull();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-nombre"]',
    ) as HTMLInputElement;
    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-alta-elemento"]',
    ) as HTMLFormElement;

    input.value = 'Límites y continuidad';
    input.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postPendiente = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/elementos`,
    );

    // El docente empieza a escribir el segundo elemento mientras espera el 201 del primero
    input.value = 'Derivadas parciales';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    postPendiente.flush(
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombre: 'Límites y continuidad',
      },
      { status: 201, statusText: 'Created' },
    );
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombre: 'Límites y continuidad',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="lista-elementos"]')
        ?.textContent,
    ).toContain('Límites y continuidad');
    expect(input.value).toBe('Derivadas parciales');
  });

  it('si el GET de refresco tras un POST 201 falla, conserva la lista ya cargada y avisa sin borrar la pantalla', () => {
    const fixture = TestBed.createComponent(ElementosPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombre: 'Límites y continuidad',
      },
    ]);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-nombre"]',
    ) as HTMLInputElement;
    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-alta-elemento"]',
    ) as HTMLFormElement;

    input.value = 'Integrales definidas';
    input.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting
      .expectOne(
        (req) =>
          req.method === 'POST' &&
          req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
      )
      .flush(
        {
          id: 'e3333333-3333-4333-8333-333333333333',
          nombre: 'Integrales definidas',
        },
        { status: 201, statusText: 'Created' },
      );
    fixture.detectChanges();

    httpTesting
      .expectOne(
        (req) =>
          req.method === 'GET' &&
          req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
      )
      .error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="lista-elementos"]')
        ?.textContent,
    ).toContain('Límites y continuidad');
    expect(
      fixture.nativeElement.querySelector('[data-testid="elemento-guardado"]')
        ?.textContent,
    ).toContain('Integrales definidas');
    expect(
      fixture.nativeElement.querySelector('[data-testid="elementos-error"]'),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-actualizacion-elementos"]',
      )?.textContent,
    ).toContain('No se pudo actualizar la lista');

    const btnActualizarLista = fixture.nativeElement.querySelector(
      '[data-testid="btn-actualizar-lista-elementos"]',
    ) as HTMLButtonElement;
    btnActualizarLista.click();
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombre: 'Límites y continuidad',
      },
      {
        id: 'e3333333-3333-4333-8333-333333333333',
        nombre: 'Integrales definidas',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="lista-elementos"]')
        ?.textContent,
    ).toContain('Integrales definidas');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-actualizacion-elementos"]',
      ),
    ).toBeNull();
  });

  it('permite reintentar carga ante error y redirige a /login ante 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ElementosPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/elementos`)
      .flush(
        {
          statusCode: 500,
          codigo: 'DEPENDENCIA_NO_DISPONIBLE',
          message: 'Error temporal.',
        },
        { status: 500, statusText: 'Internal Server Error' },
      );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-reintentar-elementos"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/elementos`)
      .flush(
        {
          statusCode: 401,
          codigo: 'SESION_REQUERIDA',
          message: 'Sesión expirada.',
        },
        { status: 401, statusText: 'Unauthorized' },
      );

    expect(navigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { motivo: 'sesion' },
      replaceUrl: true,
    });
  });
});
