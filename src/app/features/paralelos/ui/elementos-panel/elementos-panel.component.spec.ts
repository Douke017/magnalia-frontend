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

  it('muestra tres cuadros por defecto, permite habilitar un cuarto elemento y bloquea altas adicionales al completar 4', () => {
    const fixture = TestBed.createComponent(ElementosPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/elementos`)
      .flush([]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-elementos"]')
        ?.textContent,
    ).toContain('0 / 3');
    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(3);

    const btnHabilitarCuarto = fixture.nativeElement.querySelector(
      '[data-testid="btn-habilitar-cuarto-elemento"]',
    ) as HTMLButtonElement;
    expect(btnHabilitarCuarto).not.toBeNull();
    btnHabilitarCuarto.click();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-elementos"]')
        ?.textContent,
    ).toContain('0 / 4');
    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(4);
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-habilitar-cuarto-elemento"]',
      ),
    ).toBeNull();

    const input4 = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-4"]',
    ) as HTMLInputElement;
    input4.value = 'Borrador temporal';
    input4.dispatchEvent(new Event('input'));

    const btnQuitarCuarto = fixture.nativeElement.querySelector(
      '[data-testid="btn-quitar-cuarto-elemento"]',
    ) as HTMLButtonElement;
    expect(btnQuitarCuarto).not.toBeNull();
    btnQuitarCuarto.click();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-elementos"]')
        ?.textContent,
    ).toContain('0 / 3');
    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(3);

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-habilitar-cuarto-elemento"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-elemento-4"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('');

    const input1 = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-1"]',
    ) as HTMLInputElement;
    const form1 = fixture.nativeElement.querySelector(
      '[data-testid="form-elemento-1"]',
    ) as HTMLFormElement;

    input1.value = 'Límites y continuidad';
    input1.dispatchEvent(new Event('input'));
    form1.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne(
      (req) =>
        req.method === 'POST' &&
        req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
    );
    expect(postReq.request.body).toEqual({ nombre: 'Límites y continuidad' });

    postReq.flush(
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
      {
        id: 'e2222222-2222-4222-8222-222222222222',
        nombre: 'Derivadas parciales',
      },
      {
        id: 'e3333333-3333-4333-8333-333333333333',
        nombre: 'Integrales múltiples',
      },
      {
        id: 'e4444444-4444-4444-8444-444444444444',
        nombre: 'Series numéricas',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-elementos"]')
        ?.textContent,
    ).toContain('4 / 4');
    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(0);
    expect(
      fixture.nativeElement.querySelector('[data-testid="lista-elementos"]')
        ?.textContent,
    ).toContain('Series numéricas');
  });

  it('conserva el borrador de la ranura 1 al guardar fuera de orden desde la ranura 2', () => {
    const fixture = TestBed.createComponent(ElementosPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/elementos`)
      .flush([]);
    fixture.detectChanges();

    const input1 = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-1"]',
    ) as HTMLInputElement;
    const input2 = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-2"]',
    ) as HTMLInputElement;
    const form2 = fixture.nativeElement.querySelector(
      '[data-testid="form-elemento-2"]',
    ) as HTMLFormElement;

    input1.value = 'Borrador anterior sin enviar';
    input1.dispatchEvent(new Event('input'));
    input2.value = 'Elemento guardado fuera de orden';
    input2.dispatchEvent(new Event('input'));
    form2.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const post2 = httpTesting.expectOne(
      (req) =>
        req.method === 'POST' &&
        req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
    );
    expect(post2.request.body).toEqual({
      nombre: 'Elemento guardado fuera de orden',
    });
    post2.flush(
      {
        id: 'e2222222-2222-4222-8222-222222222222',
        nombre: 'Elemento guardado fuera de orden',
      },
      { status: 201, statusText: 'Created' },
    );
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([
      {
        id: 'e2222222-2222-4222-8222-222222222222',
        nombre: 'Elemento guardado fuera de orden',
      },
    ]);
    fixture.detectChanges();

    const inputBorradorVisible = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-2"]',
    ) as HTMLInputElement;
    expect(inputBorradorVisible.value).toBe('Borrador anterior sin enviar');

    const formBorradorVisible = fixture.nativeElement.querySelector(
      '[data-testid="form-elemento-2"]',
    ) as HTMLFormElement;
    formBorradorVisible.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postBorrador = httpTesting.expectOne(
      (req) =>
        req.method === 'POST' &&
        req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
    );
    expect(postBorrador.request.body).toEqual({
      nombre: 'Borrador anterior sin enviar',
    });
    postBorrador.flush(
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombre: 'Borrador anterior sin enviar',
      },
      { status: 201, statusText: 'Created' },
    );
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${PARALELO_ID}/elementos`).flush([
      {
        id: 'e2222222-2222-4222-8222-222222222222',
        nombre: 'Elemento guardado fuera de orden',
      },
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombre: 'Borrador anterior sin enviar',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-elementos"]')
        ?.textContent,
    ).toContain('2 / 3');
  });

  it('conserva borradores en otra ranura mientras una creacion sigue en vuelo', () => {
    const fixture = TestBed.createComponent(ElementosPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/elementos`)
      .flush([]);
    fixture.detectChanges();

    const input1 = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-1"]',
    ) as HTMLInputElement;
    const form1 = fixture.nativeElement.querySelector(
      '[data-testid="form-elemento-1"]',
    ) as HTMLFormElement;
    const input2 = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-2"]',
    ) as HTMLInputElement;

    input1.value = 'Límites y continuidad';
    input1.dispatchEvent(new Event('input'));
    form1.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postPendiente = httpTesting.expectOne(
      `/api/paralelos/${PARALELO_ID}/elementos`,
    );

    input2.value = 'Derivadas parciales';
    input2.dispatchEvent(new Event('input'));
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
    const input2Actual = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-2"]',
    ) as HTMLInputElement;
    expect(input2Actual.value).toBe('Derivadas parciales');
  });

  it('si el GET de refresco tras un POST 201 falla, conserva la lista y permite Actualizar lista sin cancelar la seguridad', () => {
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

    const input2 = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-2"]',
    ) as HTMLInputElement;
    const form2 = fixture.nativeElement.querySelector(
      '[data-testid="form-elemento-2"]',
    ) as HTMLFormElement;

    input2.value = 'Integrales definidas';
    input2.dispatchEvent(new Event('input'));
    form2.dispatchEvent(new Event('submit'));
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

    const getRefrescoRetenido = httpTesting.expectOne(
      (req) =>
        req.method === 'GET' &&
        req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
    );

    const input3 = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-3"]',
    ) as HTMLInputElement;
    const form3 = fixture.nativeElement.querySelector(
      '[data-testid="form-elemento-3"]',
    ) as HTMLFormElement;

    input3.value = 'Series numéricas';
    input3.dispatchEvent(new Event('input'));
    form3.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting
      .expectOne(
        (req) =>
          req.method === 'POST' &&
          req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
      )
      .flush(
        {
          id: 'e4444444-4444-4444-8444-444444444444',
          nombre: 'Series numéricas',
        },
        { status: 201, statusText: 'Created' },
      );
    fixture.detectChanges();

    expect(getRefrescoRetenido.cancelled).toBe(true);

    httpTesting
      .expectOne(
        (req) =>
          req.method === 'GET' &&
          req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
      )
      .flush([
        {
          id: 'e1111111-1111-4111-8111-111111111111',
          nombre: 'Límites y continuidad',
        },
        {
          id: 'e3333333-3333-4333-8333-333333333333',
          nombre: 'Integrales definidas',
        },
        {
          id: 'e4444444-4444-4444-8444-444444444444',
          nombre: 'Series numéricas',
        },
      ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="lista-elementos"]')
        ?.textContent,
    ).toContain('Series numéricas');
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

  it('permite eliminar un elemento registrado con DELETE 204 y muestra el motivo si recibe 409', () => {
    const fixture = TestBed.createComponent(ElementosPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    const elem1 = {
      id: 'e1111111-1111-4111-8111-111111111111',
      nombre: 'Límites y continuidad',
    };
    const elem2 = {
      id: 'e2222222-2222-4222-8222-222222222222',
      nombre: 'Derivadas parciales',
    };
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/elementos`)
      .flush([elem1, elem2]);
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        `[data-testid="btn-eliminar-elemento-${elem1.id}"]`,
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const del409 = httpTesting.expectOne(
      (req) =>
        req.method === 'DELETE' &&
        req.url === `/api/paralelos/${PARALELO_ID}/elementos/${elem1.id}`,
    );
    expect(del409.request.withCredentials).toBe(true);
    del409.flush(
      {
        statusCode: 409,
        codigo: 'CONFLICTO_ACADEMICO',
        message: 'El elemento tiene exámenes registrados y no puede eliminarse.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="error-alta-elemento"]')
        ?.textContent,
    ).toContain('exámenes registrados');

    (
      fixture.nativeElement.querySelector(
        `[data-testid="btn-eliminar-elemento-${elem2.id}"]`,
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const del204 = httpTesting.expectOne(
      (req) =>
        req.method === 'DELETE' &&
        req.url === `/api/paralelos/${PARALELO_ID}/elementos/${elem2.id}`,
    );
    del204.flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();

    // Con el GET de refresco aún retenido, la tarjeta eliminada ya salió del DOM y no admite un segundo DELETE
    expect(
      fixture.nativeElement.querySelector(
        `[data-testid="btn-eliminar-elemento-${elem2.id}"]`,
      ),
    ).toBeNull();
    httpTesting.expectNone(
      (req) =>
        req.method === 'DELETE' &&
        req.url === `/api/paralelos/${PARALELO_ID}/elementos/${elem2.id}`,
    );

    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/elementos`)
      .flush([elem1]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="elemento-guardado"]')
        ?.textContent,
    ).toContain('Se quitó el elemento');
    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-elementos"]')
        ?.textContent,
    ).toContain('1 / 3');
  });

  it('incorpora de inmediato el cuarto elemento tras POST 201 e impide un quinto alta mientras el GET sigue pendiente', () => {
    const fixture = TestBed.createComponent(ElementosPanelComponent);
    fixture.componentRef.setInput('paraleloId', PARALELO_ID);
    fixture.detectChanges();

    const tresIniciales = [
      { id: 'e1111111-1111-4111-8111-111111111111', nombre: 'Elemento 1' },
      { id: 'e2222222-2222-4222-8222-222222222222', nombre: 'Elemento 2' },
      { id: 'e3333333-3333-4333-8333-333333333333', nombre: 'Elemento 3' },
    ];
    httpTesting
      .expectOne(`/api/paralelos/${PARALELO_ID}/elementos`)
      .flush(tresIniciales);
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-habilitar-cuarto-elemento"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const input4 = fixture.nativeElement.querySelector(
      '[data-testid="input-elemento-4"]',
    ) as HTMLInputElement;
    const form4 = fixture.nativeElement.querySelector(
      '[data-testid="form-elemento-4"]',
    ) as HTMLFormElement;

    input4.value = 'Elemento 4';
    input4.dispatchEvent(new Event('input'));
    form4.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const cuartoCreado = {
      id: 'e4444444-4444-4444-8444-444444444444',
      nombre: 'Elemento 4',
    };
    httpTesting
      .expectOne(
        (req) =>
          req.method === 'POST' &&
          req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
      )
      .flush(cuartoCreado, { status: 201, statusText: 'Created' });
    fixture.detectChanges();

    // Con el GET autoritativo aún retenido, el cuarto elemento ya ocupa el cupo y no queda ninguna ranura de alta
    expect(
      fixture.nativeElement.querySelector('[data-testid="contador-elementos"]')
        ?.textContent,
    ).toContain('4 / 4');
    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(0);
    expect(
      fixture.nativeElement.querySelector(
        `[data-testid="elemento-${cuartoCreado.id}"]`,
      ),
    ).not.toBeNull();

    httpTesting
      .expectOne(
        (req) =>
          req.method === 'GET' &&
          req.url === `/api/paralelos/${PARALELO_ID}/elementos`,
      )
      .flush([...tresIniciales, cuartoCreado]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(0);
  });
});
