import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { ElementsPanelComponent } from './elements-panel.component';

const SECTION_ID = 'aaaa2222-2222-4222-8222-222222222222';

describe('ElementsPanelComponent', () => {
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ElementsPanelComponent],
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

  it('starts with three slots, supports a fourth and prevents creation beyond four elements', () => {
    const fixture = TestBed.createComponent(ElementsPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush([]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="count-elements"]')
        ?.textContent,
    ).toContain('0 / 3');
    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(3);

    const btnEnableFourth = fixture.nativeElement.querySelector(
      '[data-testid="btn-enable-fourth-element"]',
    ) as HTMLButtonElement;
    expect(btnEnableFourth).not.toBeNull();
    btnEnableFourth.click();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="count-elements"]')
        ?.textContent,
    ).toContain('0 / 4');
    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(4);
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="btn-enable-fourth-element"]',
      ),
    ).toBeNull();

    const input4 = fixture.nativeElement.querySelector(
      '[data-testid="input-element-4"]',
    ) as HTMLInputElement;
    input4.value = 'Borrador temporal';
    input4.dispatchEvent(new Event('input'));

    const btnRemoveFourth = fixture.nativeElement.querySelector(
      '[data-testid="btn-remove-fourth-element"]',
    ) as HTMLButtonElement;
    expect(btnRemoveFourth).not.toBeNull();
    btnRemoveFourth.click();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="count-elements"]')
        ?.textContent,
    ).toContain('0 / 3');
    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(3);

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-enable-fourth-element"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="input-element-4"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('');

    const input1 = fixture.nativeElement.querySelector(
      '[data-testid="input-element-1"]',
    ) as HTMLInputElement;
    const form1 = fixture.nativeElement.querySelector(
      '[data-testid="form-element-1"]',
    ) as HTMLFormElement;

    input1.value = 'Límites y continuidad';
    input1.dispatchEvent(new Event('input'));
    form1.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const postReq = httpTesting.expectOne(
      (req) =>
        req.method === 'POST' &&
        req.url === `/api/paralelos/${SECTION_ID}/elementos`,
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

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([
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
      fixture.nativeElement.querySelector('[data-testid="count-elements"]')
        ?.textContent,
    ).toContain('4 / 4');
    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(0);
    expect(
      fixture.nativeElement.querySelector('[data-testid="list-elements"]')
        ?.textContent,
    ).toContain('Series numéricas');
  });

  it('retains the draft in slot one when slot two is saved first', () => {
    const fixture = TestBed.createComponent(ElementsPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush([]);
    fixture.detectChanges();

    const input1 = fixture.nativeElement.querySelector(
      '[data-testid="input-element-1"]',
    ) as HTMLInputElement;
    const input2 = fixture.nativeElement.querySelector(
      '[data-testid="input-element-2"]',
    ) as HTMLInputElement;
    const form2 = fixture.nativeElement.querySelector(
      '[data-testid="form-element-2"]',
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
        req.url === `/api/paralelos/${SECTION_ID}/elementos`,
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

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([
      {
        id: 'e2222222-2222-4222-8222-222222222222',
        nombre: 'Elemento guardado fuera de orden',
      },
    ]);
    fixture.detectChanges();

    const visibleDraftInput = fixture.nativeElement.querySelector(
      '[data-testid="input-element-2"]',
    ) as HTMLInputElement;
    expect(visibleDraftInput.value).toBe('Borrador anterior sin enviar');

    const visibleDraftForm = fixture.nativeElement.querySelector(
      '[data-testid="form-element-2"]',
    ) as HTMLFormElement;
    visibleDraftForm.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const draftPost = httpTesting.expectOne(
      (req) =>
        req.method === 'POST' &&
        req.url === `/api/paralelos/${SECTION_ID}/elementos`,
    );
    expect(draftPost.request.body).toEqual({
      nombre: 'Borrador anterior sin enviar',
    });
    draftPost.flush(
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombre: 'Borrador anterior sin enviar',
      },
      { status: 201, statusText: 'Created' },
    );
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([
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
      fixture.nativeElement.querySelector('[data-testid="count-elements"]')
        ?.textContent,
    ).toContain('2 / 3');
  });

  it('keeps drafts in other slots while a creation request is in flight', () => {
    const fixture = TestBed.createComponent(ElementsPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush([]);
    fixture.detectChanges();

    const input1 = fixture.nativeElement.querySelector(
      '[data-testid="input-element-1"]',
    ) as HTMLInputElement;
    const form1 = fixture.nativeElement.querySelector(
      '[data-testid="form-element-1"]',
    ) as HTMLFormElement;
    const input2 = fixture.nativeElement.querySelector(
      '[data-testid="input-element-2"]',
    ) as HTMLInputElement;

    input1.value = 'Límites y continuidad';
    input1.dispatchEvent(new Event('input'));
    form1.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const pendingPost = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/elementos`,
    );

    input2.value = 'Derivadas parciales';
    input2.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    pendingPost.flush(
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombre: 'Límites y continuidad',
      },
      { status: 201, statusText: 'Created' },
    );
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombre: 'Límites y continuidad',
      },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="list-elements"]')
        ?.textContent,
    ).toContain('Límites y continuidad');
    const currentInput2 = fixture.nativeElement.querySelector(
      '[data-testid="input-element-2"]',
    ) as HTMLInputElement;
    expect(currentInput2.value).toBe('Derivadas parciales');
  });

  it('keeps the list and offers refresh when the GET after 201 fails', () => {
    const fixture = TestBed.createComponent(ElementsPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombre: 'Límites y continuidad',
      },
    ]);
    fixture.detectChanges();

    const input2 = fixture.nativeElement.querySelector(
      '[data-testid="input-element-2"]',
    ) as HTMLInputElement;
    const form2 = fixture.nativeElement.querySelector(
      '[data-testid="form-element-2"]',
    ) as HTMLFormElement;

    input2.value = 'Integrales definidas';
    input2.dispatchEvent(new Event('input'));
    form2.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting
      .expectOne(
        (req) =>
          req.method === 'POST' &&
          req.url === `/api/paralelos/${SECTION_ID}/elementos`,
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
          req.url === `/api/paralelos/${SECTION_ID}/elementos`,
      )
      .error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="list-elements"]')
        ?.textContent,
    ).toContain('Límites y continuidad');
    expect(
      fixture.nativeElement.querySelector('[data-testid="element-saved"]')
        ?.textContent,
    ).toContain('Integrales definidas');
    expect(
      fixture.nativeElement.querySelector('[data-testid="elements-error"]'),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-refresh-elements"]',
      )?.textContent,
    ).toContain('No se pudo actualizar la lista');

    const btnRefreshList = fixture.nativeElement.querySelector(
      '[data-testid="btn-refresh-list-elements"]',
    ) as HTMLButtonElement;
    btnRefreshList.click();
    fixture.detectChanges();

    const heldRefreshGet = httpTesting.expectOne(
      (req) =>
        req.method === 'GET' &&
        req.url === `/api/paralelos/${SECTION_ID}/elementos`,
    );

    const input3 = fixture.nativeElement.querySelector(
      '[data-testid="input-element-3"]',
    ) as HTMLInputElement;
    const form3 = fixture.nativeElement.querySelector(
      '[data-testid="form-element-3"]',
    ) as HTMLFormElement;

    input3.value = 'Series numéricas';
    input3.dispatchEvent(new Event('input'));
    form3.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpTesting
      .expectOne(
        (req) =>
          req.method === 'POST' &&
          req.url === `/api/paralelos/${SECTION_ID}/elementos`,
      )
      .flush(
        {
          id: 'e4444444-4444-4444-8444-444444444444',
          nombre: 'Series numéricas',
        },
        { status: 201, statusText: 'Created' },
      );
    fixture.detectChanges();

    expect(heldRefreshGet.cancelled).toBe(true);

    httpTesting
      .expectOne(
        (req) =>
          req.method === 'GET' &&
          req.url === `/api/paralelos/${SECTION_ID}/elementos`,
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
      fixture.nativeElement.querySelector('[data-testid="list-elements"]')
        ?.textContent,
    ).toContain('Series numéricas');
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="error-refresh-elements"]',
      ),
    ).toBeNull();
  });

  it('offers retry after load errors and redirects to /login on 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ElementsPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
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
        '[data-testid="btn-retry-elements"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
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

  it('removes an element on DELETE 204 and shows the reason on 409', () => {
    const fixture = TestBed.createComponent(ElementsPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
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
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush([elem1, elem2]);
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        `[data-testid="btn-delete-element-${elem1.id}"]`,
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const del409 = httpTesting.expectOne(
      (req) =>
        req.method === 'DELETE' &&
        req.url === `/api/paralelos/${SECTION_ID}/elementos/${elem1.id}`,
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
      fixture.nativeElement.querySelector('[data-testid="error-creation-element"]')
        ?.textContent,
    ).toContain('exámenes registrados');

    (
      fixture.nativeElement.querySelector(
        `[data-testid="btn-delete-element-${elem2.id}"]`,
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const del204 = httpTesting.expectOne(
      (req) =>
        req.method === 'DELETE' &&
        req.url === `/api/paralelos/${SECTION_ID}/elementos/${elem2.id}`,
    );
    del204.flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();

    // The deleted card leaves the DOM before refresh finishes, preventing a second DELETE.
    expect(
      fixture.nativeElement.querySelector(
        `[data-testid="btn-delete-element-${elem2.id}"]`,
      ),
    ).toBeNull();
    httpTesting.expectNone(
      (req) =>
        req.method === 'DELETE' &&
        req.url === `/api/paralelos/${SECTION_ID}/elementos/${elem2.id}`,
    );

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush([elem1]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="element-saved"]')
        ?.textContent,
    ).toContain('Se quitó el elemento');
    expect(
      fixture.nativeElement.querySelector('[data-testid="count-elements"]')
        ?.textContent,
    ).toContain('1 / 3');
  });

  it('adds the fourth element on POST 201 and blocks a fifth while the GET is pending', () => {
    const fixture = TestBed.createComponent(ElementsPanelComponent);
    fixture.componentRef.setInput('sectionId', SECTION_ID);
    fixture.detectChanges();

    const initialThree = [
      { id: 'e1111111-1111-4111-8111-111111111111', nombre: 'Elemento 1' },
      { id: 'e2222222-2222-4222-8222-222222222222', nombre: 'Elemento 2' },
      { id: 'e3333333-3333-4333-8333-333333333333', nombre: 'Elemento 3' },
    ];
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush(initialThree);
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-enable-fourth-element"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const input4 = fixture.nativeElement.querySelector(
      '[data-testid="input-element-4"]',
    ) as HTMLInputElement;
    const form4 = fixture.nativeElement.querySelector(
      '[data-testid="form-element-4"]',
    ) as HTMLFormElement;

    input4.value = 'Elemento 4';
    input4.dispatchEvent(new Event('input'));
    form4.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const fourthCreated = {
      id: 'e4444444-4444-4444-8444-444444444444',
      nombre: 'Elemento 4',
    };
    httpTesting
      .expectOne(
        (req) =>
          req.method === 'POST' &&
          req.url === `/api/paralelos/${SECTION_ID}/elementos`,
      )
      .flush(fourthCreated, { status: 201, statusText: 'Created' });
    fixture.detectChanges();

    // The fourth element fills the last slot while the authoritative GET is pending.
    expect(
      fixture.nativeElement.querySelector('[data-testid="count-elements"]')
        ?.textContent,
    ).toContain('4 / 4');
    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(0);
    expect(
      fixture.nativeElement.querySelector(
        `[data-testid="element-${fourthCreated.id}"]`,
      ),
    ).not.toBeNull();

    httpTesting
      .expectOne(
        (req) =>
          req.method === 'GET' &&
          req.url === `/api/paralelos/${SECTION_ID}/elementos`,
      )
      .flush([...initialThree, fourthCreated]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelectorAll('input[type="text"]').length,
    ).toBe(0);
  });
});
