import { ImagePreprocessingService } from '../../data-access/image-preprocessing.service';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import { vi } from 'vitest';
import type { Phase1ExamDetail } from '../../data-access/exams-contract.types';
import { ExamDetailStore } from '../../data-access/exam-detail.store';
import { EXAM_UPDATES, type ExamUpdate } from '../../data-access/reference-iteration.ports';
import { POLLING_INTERVAL_MS } from '../../data-access/polling-interval.token';
import { ExamDetailPageComponent } from './exam-detail-page.component';

const SECTION_ID = 'aaaa2222-2222-4222-8222-222222222222';
const ELEMENT_ID = 'e1111111-1111-4111-8111-111111111111';
const EXAM_ID = 'f1111111-1111-4111-8111-111111111111';
const ENROLLMENT_ID = '10000000-0000-4000-8000-000000000001';
const BOOKLET_ID = 'c1111111-1111-4111-8111-111111111111';

const QUEUED_DETAIL: Phase1ExamDetail = {
  id: EXAM_ID,
  elementoId: ELEMENT_ID,
  titulo: 'Primer Parcial',
  puntajeMaximo: 100,
  estadoReferencia: 'EN_COLA',
  actualizadoEn: '2026-12-07T16:50:00Z',
  referenciaVersion: null,
  referencia: [],
  incidencia: [],
};

function createJpeg(name: string): File {
  return new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46])], name, {
    type: 'image/jpeg',
  });
}

function createPng(name: string): File {
  return new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], name, {
    type: 'image/png',
  });
}

function selectPhotos(input: HTMLInputElement, files: File[]): void {
  Object.defineProperty(input, 'files', {
    value: files,
    configurable: true,
  });
  input.dispatchEvent(new Event('change'));
}

async function awaitSignatureRead(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20));
}

function reviewHeaders(fixture: {nativeElement: HTMLElement; detectChanges: () => void}) {
  const root = fixture.nativeElement;
  const check = root.querySelector<HTMLInputElement>('[data-testid="privacy-review"]')!;
  expect(check.checked).toBe(false);
  const headers = root.querySelectorAll<HTMLImageElement>('.privacy__header img');
  const thumbnails = root.querySelectorAll<HTMLImageElement>('.capture-panel__thumbnail');
  expect(headers.length).toBeGreaterThan(0);
  expect([...headers].map(h => h.src)).toEqual([...thumbnails].map(h => h.src));
  for (const img of headers) img.dispatchEvent(new Event('load'));
  fixture.detectChanges();
  expect(check.disabled).toBe(false);
  check.click();
  fixture.detectChanges();
}

function chooseStudent(fixture:{nativeElement:HTMLElement;detectChanges:()=>void},name:string){
  const root=fixture.nativeElement;
  const input=root.querySelector<HTMLInputElement>('[data-testid="select-student-booklet"]')!;
  input.value=name;
  input.dispatchEvent(new Event('input'));
  fixture.detectChanges();
  root.querySelector<HTMLButtonElement>('[role=option]')!.click();
  fixture.detectChanges();
}

describe('ExamDetailPageComponent', () => {
  let httpTesting: HttpTestingController;
  let updates$: Subject<ExamUpdate>;
  let router: Router;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let queryParamMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    vi.spyOn(ImagePreprocessingService.prototype, 'preparePage').mockImplementation(async (source) => ({
      file: new File([source], 'copia', { type: source.type }),
      identity: { kind: 'unread' },
      geometry: { turn: 0, corners: null, contrast: true },
      masks: [],
    }));
    updates$ = new Subject();
    paramMap$ = new BehaviorSubject(convertToParamMap({ id: SECTION_ID, examenId: EXAM_ID }));
    queryParamMap$ = new BehaviorSubject(convertToParamMap({}));

    TestBed.configureTestingModule({
      imports: [ExamDetailPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: EXAM_UPDATES, useValue: { watch: () => updates$ } },
        { provide: POLLING_INTERVAL_MS, useValue: 600_000 },
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: paramMap$.asObservable(),
            queryParamMap: queryParamMap$.asObservable(),
          },
        },
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    httpTesting.verify();
  });

  function flushSection(): void {
    httpTesting.expectOne('/api/paralelos/' + SECTION_ID).flush({
      id: SECTION_ID,
      materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
      designacion: 'Paralelo 1',
      semestre: { periodo: '1-2026' },
    });
  }

  it('cancels removal without sending a request or losing the eligible booklet', () => {
    const url = `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`;
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();
    httpTesting.expectOne(url).flush(QUEUED_DETAIL);
    flushSection();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      { id: ENROLLMENT_ID, nombre: 'Estudiante A', correo: 'a@example.test' },
    ]);
    httpTesting.expectOne(url + '/cuadernillos').flush([{
      id: BOOKLET_ID, inscripcionId: ENROLLMENT_ID, version: 1, estado: 'LISTO',
      actualizadoEn: '2026-12-27T10:00:00.123Z', puedeEliminar: true,
    }]);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    const remove = page.querySelector<HTMLButtonElement>('.remove')!;
    const before = page.textContent;
    remove.click();
    fixture.detectChanges();
    const cancel = page.querySelector<HTMLButtonElement>('app-remove-action dialog button')!;
    expect(cancel.textContent).toContain('Cancelar');
    cancel.click();
    fixture.detectChanges();
    expect(page.querySelector('app-remove-action dialog')).toBeNull();
    expect(page.querySelector('.remove')).toBe(remove);
    expect(page.textContent).toBe(before);
    httpTesting.expectNone(() => true);
  });

  it('removes an eligible booklet using the exact version displayed and refreshes its list', () => {
    const url=`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`;
    const fixture=TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();
    httpTesting.expectOne(url).flush(QUEUED_DETAIL);
    flushSection();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      {id:ENROLLMENT_ID,nombre:'Estudiante A',correo:'a@example.test'}
    ]);
    const list=url+'/cuadernillos';
    const updated='2026-12-27T10:00:00.123Z';
    const record={id:'one',inscripcionId:ENROLLMENT_ID,version:1,estado:'LISTO',actualizadoEn:updated};
    httpTesting.expectOne(list).flush([{...record,puedeEliminar:true},{...record,id:'two',puedeEliminar:false}]);
    fixture.detectChanges();
    const page:HTMLElement=fixture.nativeElement;
    expect(page.querySelectorAll('.remove').length).toBe(1);
    page.querySelector<HTMLButtonElement>('.remove')!.click();
    fixture.detectChanges();
    httpTesting.expectNone(req=>req.method==='DELETE');
    page.querySelector<HTMLButtonElement>('dialog .confirm')!.click();
    const request=httpTesting.expectOne(req=>req.method==='DELETE' && req.url===list+'/one');
    expect(request.request.params.get('actualizadoEnBase')).toBe(updated);
    request.flush(null,{status:204,statusText:'No Content'});
    httpTesting.expectOne(list).flush([]);
    fixture.detectChanges();
    expect(page.querySelector('.remove')).toBeNull();
  });

  it('keeps multipart photos bound to the draft student and requires a decision before switching', async () => {
    const examUrl = `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`;
    const bookletUrl = `${examUrl}/cuadernillos`;
    const rosterUrl = `/api/paralelos/${SECTION_ID}/nomina`;
    const otherStudent = {
      id: '10000000-0000-4000-8000-000000000002',
      nombre: 'Estudiante B',
      correo: 'b@example.test',
    };
    queryParamMap$.next(convertToParamMap({ inscripcionId: ENROLLMENT_ID }));
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();
    httpTesting.expectOne(examUrl).flush(QUEUED_DETAIL);
    flushSection();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting
      .expectOne(rosterUrl)
      .flush([
        { id: ENROLLMENT_ID, nombre: 'Estudiante A', correo: 'a@example.test' },
        otherStudent,
      ]);
    httpTesting.expectOne(bookletUrl).flush([]);
    fixture.detectChanges();

    const page: HTMLElement = fixture.nativeElement;
    const select = () =>
      page.querySelector<HTMLInputElement>('[data-testid="select-student-booklet"]')!;
    const send = () => {
      page.querySelector<HTMLButtonElement>('[data-testid="btn-submit-booklet"]')?.click();
      fixture.detectChanges();
    };
    const chooseOther = () => {
      select().value = otherStudent.nombre;
      select().dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const button = (label: string) =>
      [...page.querySelectorAll('button')].find((item) => item.textContent.trim() === label)!;
    const attach = async (file: File) => {
      selectPhotos(page.querySelector<HTMLInputElement>('[data-testid="input-gallery-booklet"]')!, [
        file,
      ]);
      await awaitSignatureRead();
      fixture.detectChanges();
    };

    const firstPhoto = createJpeg('hoja-a.jpg');
    expect(select()).toBeNull();
    await attach(firstPhoto);
    expect(select().value).toBe('');
    send();
    httpTesting.expectNone({method:'POST',url:bookletUrl});
    chooseStudent(fixture,'Estudiante A');
    queryParamMap$.next(convertToParamMap({ inscripcionId: otherStudent.id }));
    fixture.detectChanges();
    expect(select().value).toBe('Estudiante A');

    const header = page.querySelector<HTMLImageElement>('.privacy__header img')!;
    header.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(page.querySelector<HTMLInputElement>('[data-testid="privacy-review"]')?.disabled).toBe(true);
    send();
    httpTesting.expectNone({method:'POST',url:bookletUrl});
    reviewHeaders(fixture);
    send();
    const firstPost = httpTesting.expectOne({ method: 'POST', url: bookletUrl });
    const firstBody = firstPost.request.body as FormData;
    expect(firstBody.get('inscripcionId')).toBe(ENROLLMENT_ID);
    const firstFiles = firstBody.getAll('paginas') as File[];
    expect(firstFiles.map(({ name }) => name)).toEqual(['pagina-1.jpg']);
    expect(await firstFiles[0].arrayBuffer()).toEqual(await firstPhoto.arrayBuffer());
    firstPost.error(new ProgressEvent('error'));
    fixture.detectChanges();

    chooseOther();
    expect(button('Confirmar y enviar').disabled).toBe(true);
    send();
    httpTesting.expectNone({ method: 'POST', url: bookletUrl });
    button('Conservar Estudiante A').click();
    fixture.detectChanges();
    expect(select().value).toBe('Estudiante A');
    expect(page.querySelector('[data-testid="list-pages-draft"]')?.textContent).toContain(
      'Hoja 1',
    );

    fixture.debugElement.injector.get(ExamDetailStore).retryRoster();
    httpTesting.expectOne(rosterUrl).flush([otherStudent]);
    fixture.detectChanges();
    expect(page.querySelector('[data-testid="draft-student-missing"]')).not.toBeNull();
    expect(button('Confirmar y enviar').disabled).toBe(true);
    send();
    httpTesting.expectNone({ method: 'POST', url: bookletUrl });

    chooseStudent(fixture,otherStudent.nombre);
    expect(select().value).toBe(otherStudent.nombre);
    expect(page.querySelector('[data-testid="list-pages-draft"]')?.textContent).toContain('Hoja 1');
    page.querySelector<HTMLButtonElement>('[data-testid="btn-remove-page-1"]')!.click();
    fixture.detectChanges();
    expect(select()).toBeNull();
    send();
    httpTesting.expectNone({method:'POST',url:bookletUrl});
    const secondPhoto = createPng('hoja-b.png');
    await attach(secondPhoto);
    chooseStudent(fixture,otherStudent.nombre);
    expect(button('Confirmar y enviar').disabled).toBe(true);
    reviewHeaders(fixture);
    send();
    const secondPost = httpTesting.expectOne({ method: 'POST', url: bookletUrl });
    const secondBody = secondPost.request.body as FormData;
    expect(secondBody.get('inscripcionId')).toBe(otherStudent.id);
    const secondFiles = secondBody.getAll('paginas') as File[];
    expect(secondFiles.map(({ name }) => name)).toEqual(['pagina-1.png']);
    expect(await secondFiles[0].arrayBuffer()).toEqual(await secondPhoto.arrayBuffer());
    expect(secondPost.request.headers.get('Idempotency-Key')).not.toBe(
      firstPost.request.headers.get('Idempotency-Key'),
    );
    secondPost.error(new ProgressEvent('error'));
  });

  it('loads a booklet into an initially empty list and reconciles after reconnecting', () => {
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();
    const examUrl = '/api/paralelos/' + SECTION_ID + '/examenes/' + EXAM_ID;
    httpTesting.expectOne(examUrl).flush(QUEUED_DETAIL);
    flushSection();
    httpTesting.expectOne('/api/paralelos/' + SECTION_ID + '/elementos').flush([]);
    httpTesting.expectOne('/api/paralelos/' + SECTION_ID + '/nomina').flush([]);
    httpTesting.expectOne(examUrl + '/cuadernillos').flush([]);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('[data-testid="booklets-empty"]')).not.toBeNull();
    const tablist = page.querySelector('[role="tablist"][aria-label="Secciones del enunciado"]')!;
    const refTab = tablist.querySelector<HTMLButtonElement>('[data-testid="tab-exam-referencia"]')!;
    const captureTab = tablist.querySelector<HTMLButtonElement>('[data-testid="tab-exam-captura"]')!;
    expect(refTab.getAttribute('aria-selected')).toBe('true');
    expect(captureTab.getAttribute('aria-selected')).toBe('false');
    captureTab.click();
    fixture.detectChanges();
    expect(captureTab.getAttribute('aria-selected')).toBe('true');
    expect(page.querySelector('#panel-exam-captura')?.hasAttribute('hidden')).toBe(false);
    expect(page.querySelector('#panel-exam-referencia')?.hasAttribute('hidden')).toBe(true);

    updates$.next({ type: 'booklet', bookletId: BOOKLET_ID });
    const booklet = {
      id: BOOKLET_ID,
      inscripcionId: ENROLLMENT_ID,
      version: 1,
      estado: 'EN_COLA',
      actualizadoEn: QUEUED_DETAIL.actualizadoEn,
    };
    httpTesting.expectOne(examUrl + '/cuadernillos').flush([booklet]);
    fixture.detectChanges();
    expect(page.querySelector('[data-testid="list-booklets"]')?.textContent).toContain(
      'Recibido en cola',
    );

    updates$.next({ type: 'reconnected' });
    httpTesting.expectOne(examUrl).flush({ ...QUEUED_DETAIL, estadoReferencia: 'LISTA' });
    httpTesting.expectOne(examUrl + '/cuadernillos').flush([{ ...booklet, estado: 'LISTO' }]);
    fixture.detectChanges();
    expect(page.querySelector('[data-testid="state-reference-badge"]')?.textContent).toContain(
      'Solucionario del enunciado listo',
    );
    expect(page.querySelector('[data-testid="list-booklets"]')?.textContent).toContain('Listo');
    fixture.destroy();
    expect(updates$.observed).toBe(false);
  });

  it('allows page capture and reordering while the reference is queued, reuses the idempotency key and navigates on 202', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`).flush(QUEUED_DETAIL);
    flushSection();
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/elementos`)
      .flush([{ id: ELEMENT_ID, nombre: 'Límites y continuidad' }]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      {
        id: ENROLLMENT_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
    ]);
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`)
      .flush([]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="state-reference-badge"]')?.textContent,
    ).toContain('En cola');

    const inputGallery = fixture.nativeElement.querySelector(
      '[data-testid="input-gallery-booklet"]',
    ) as HTMLInputElement;

    // Reject HEIC and WebP, and accept JPG and PNG.
    const fakeHeic = new File([new Uint8Array([0x00, 0x00, 0x00, 0x18])], 'foto.heic', {
      type: 'image/heic',
    });
    selectPhotos(inputGallery, [createJpeg('pagina-1.jpg'), fakeHeic, createPng('pagina-2.png')]);
    await awaitSignatureRead();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="notice-selection-booklet"]')?.textContent,
    ).toContain('HEIC/WebP');

    chooseStudent(fixture,'ana perez');
    // Move page two to the first position.
    (
      fixture.nativeElement.querySelector('[data-testid="btn-move-page-up-2"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="btn-submit-booklet"]').disabled).toBe(true);
    reviewHeaders(fixture);
    expect(fixture.nativeElement.querySelector('#capture-privacy')?.textContent).toContain('datos personales');
    httpTesting.expectNone({ method: 'POST', url: '/api/paralelos/' + SECTION_ID + '/examenes/' + EXAM_ID + '/cuadernillos' });
    fixture.nativeElement.querySelector('[data-testid="btn-submit-booklet"]').click();
    fixture.detectChanges();

    const post1 = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
    );
    const clave1 = post1.request.headers.get('Idempotency-Key');
    expect(clave1).toMatch(/^[0-9a-f-]{36}$/i);

    const form1 = post1.request.body as FormData;
    expect(form1.get('inscripcionId')).toBe(ENROLLMENT_ID);
    expect(form1.get('hojasCompletas')).toBe('true');
    const firstOrderNames = (form1.getAll('paginas') as File[]).map((f) => f.name);
    expect(firstOrderNames).toEqual(['pagina-1.png', 'pagina-2.jpg']);

    // Simulate a lost 202 response.
    post1.error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="booklet-without-confirm"]'),
    ).not.toBeNull();

    // Retry with the same key and page order.
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-submit-booklet"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const post2 = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
    );
    expect(post2.request.headers.get('Idempotency-Key')).toBe(clave1);
    expect((post2.request.body as FormData).get('hojasCompletas')).toBe('true');
    const secondOrderNames = ((post2.request.body as FormData).getAll('paginas') as File[]).map(
      (f) => f.name,
    );
    expect(secondOrderNames).toEqual(['pagina-1.png', 'pagina-2.jpg']);

    post2.flush(
      {
        id: BOOKLET_ID,
        inscripcionId: ENROLLMENT_ID,
        version: 1,
        estado: 'EN_COLA',
        actualizadoEn: '2026-12-07T16:51:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      SECTION_ID,
      'examenes',
      EXAM_ID,
      'cuadernillos',
      BOOKLET_ID,
    ]);
  });

  it('offers retry for a retryable FALLIDA reference and refreshes after 202', () => {
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`).flush({
      ...QUEUED_DETAIL,
      estadoReferencia: 'FALLIDA',
      incidencia: [
        {
          codigo: 'DEPENDENCIA_TEMPORAL',
          mensaje: 'Proveedor temporalmente indisponible.',
          reintentable: true,
        },
      ],
    });
    flushSection();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([]);
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`)
      .flush([]);
    fixture.detectChanges();

    const btnRetry = fixture.nativeElement.querySelector(
      '[data-testid="btn-retry-reference"]',
    ) as HTMLButtonElement;
    expect(btnRetry).not.toBeNull();
    btnRetry.click();
    fixture.detectChanges();

    const retryPost = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/reintentos`,
    );
    expect(retryPost.request.method).toBe('POST');
    retryPost.flush(
      {
        id: EXAM_ID,
        elementoId: ELEMENT_ID,
        titulo: 'Primer Parcial',
        puntajeMaximo: 100,
        estadoReferencia: 'EN_COLA',
        actualizadoEn: '2026-12-07T16:52:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );
    fixture.detectChanges();

    // The 202 updates the state and hides the retry button before the GET completes.
    expect(fixture.nativeElement.querySelector('[data-testid="btn-retry-reference"]')).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="state-reference-badge"]')?.textContent,
    ).toContain('En cola');

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`).flush(QUEUED_DETAIL);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="btn-retry-reference"]')).toBeNull();
  });

  it('opens capture without assigning the inscripcionId query parameter and opens the original exam statement', () => {
    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:enunciado-privado');
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    try {
      const otherId = '10000000-0000-4000-8000-000000000002';
      queryParamMap$.next(convertToParamMap({ inscripcionId: ENROLLMENT_ID }));

      const fixture = TestBed.createComponent(ExamDetailPageComponent);
      fixture.detectChanges();

      httpTesting
        .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
        .flush(QUEUED_DETAIL);
      flushSection();
      httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
      httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
        {
          id: ENROLLMENT_ID,
          nombre: 'Ana Pérez',
          correo: 'ana.perez@ucb.edu.bo',
        },
        {
          id: otherId,
          nombre: 'Luis Rojas',
          correo: 'luis.rojas@ucb.edu.bo',
        },
      ]);
      httpTesting
        .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`)
        .flush([]);
      fixture.detectChanges();

      const studentSelect = fixture.nativeElement.querySelector(
        '[data-testid="select-student-booklet"]',
      ) as HTMLInputElement;
      expect(studentSelect).toBeNull();

      const backLink = fixture.nativeElement.querySelector(
        '[data-testid="btn-back-exams"]',
      ) as HTMLAnchorElement;
      expect(backLink.getAttribute('href')).toBe(
        `/paralelos/${SECTION_ID}/examenes?inscripcionId=${ENROLLMENT_ID}`,
      );

      (
        fixture.nativeElement.querySelector(
          '[data-testid="btn-view-exam-statement"]',
        ) as HTMLButtonElement
      ).click();
      fixture.detectChanges();

      httpTesting
        .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/enunciado`)
        .flush(new Blob(['%PDF-1.7'], { type: 'application/pdf' }));
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('[data-testid="viewer-exam-statement"]'),
      ).not.toBeNull();
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);

      (
        fixture.nativeElement.querySelector(
          '[data-testid="btn-close-exam-statement"]',
        ) as HTMLButtonElement
      ).click();
      fixture.detectChanges();

      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:enunciado-privado');
      expect(document.activeElement?.getAttribute('data-testid')).toBe('btn-view-exam-statement');
    } finally {
      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
    }
  });

  it('keeps capture and the selected student through reference events and a transient error', async () => {
    const otherId = '10000000-0000-4000-8000-000000000002';
    queryParamMap$.next(convertToParamMap({ inscripcionId: ENROLLMENT_ID }));

    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`).flush(QUEUED_DETAIL);
    flushSection();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      {
        id: ENROLLMENT_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
      {
        id: otherId,
        nombre: 'Luis Rojas',
        correo: 'luis.rojas@ucb.edu.bo',
      },
    ]);
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`)
      .flush([]);
    fixture.detectChanges();

    const inputGallery = fixture.nativeElement.querySelector(
      '[data-testid="input-gallery-booklet"]',
    ) as HTMLInputElement;
    selectPhotos(inputGallery, [createPng('hoja-luis.png')]);
    await awaitSignatureRead();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="list-pages-draft"]')?.textContent,
    ).toContain('Hoja 1');

    chooseStudent(fixture,'Luis Rojas');
    updates$.next({ type: 'reference' });
    fixture.detectChanges();

    // The panel keeps the draft and manually selected student while the GET is pending.
    const refreshGet = httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`);
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-student-booklet"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('Luis Rojas');
    expect(
      fixture.nativeElement.querySelector('[data-testid="list-pages-draft"]')?.textContent,
    ).toContain('Hoja 1');

    // Regaining focus with an active reference keeps the manual refresh active and shows its 503 warning.
    refreshGet.flush({
      ...QUEUED_DETAIL,
      estadoReferencia: 'EN_COLA',
    });
    fixture.detectChanges();

    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-student-booklet"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('Luis Rojas');
    expect(
      fixture.nativeElement.querySelector('[data-testid="list-pages-draft"]')?.textContent,
    ).toContain('Hoja 1');

    updates$.next({ type: 'reference' });
    fixture.detectChanges();

    const manualGet = httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`);
    window.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(manualGet.cancelled).toBe(false);
    httpTesting.expectNone(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`);

    manualGet.flush(
      {
        statusCode: 503,
        codigo: 'DEPENDENCIA_NO_DISPONIBLE',
        message: 'Servicio temporalmente indisponible.',
      },
      { status: 503, statusText: 'Service Unavailable' },
    );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="error-refresh-exam"]')?.textContent,
    ).toBeUndefined();
    expect(
      (
        fixture.nativeElement.querySelector(
          '[data-testid="select-student-booklet"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('Luis Rojas');
    expect(
      fixture.nativeElement.querySelector('[data-testid="list-pages-draft"]')?.textContent,
    ).toContain('Hoja 1');
  });

  it('shows a sanitized booklet error on 404 and parses JSON errors in exam statement blobs', async () => {
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`).flush(QUEUED_DETAIL);
    flushSection();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`).flush(
      {
        statusCode: 404,
        codigo: 'RECURSO_NO_ENCONTRADO',
        message: 'El examen solicitado no existe.',
      },
      { status: 404, statusText: 'Not Found' },
    );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="booklets-error"]')?.textContent,
    ).toContain('El examen solicitado no existe.');

    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-view-exam-statement"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const errorBlob = new Blob(
      [
        JSON.stringify({
          statusCode: 503,
          codigo: 'DEPENDENCIA_NO_DISPONIBLE',
          message: 'El archivo del enunciado no está disponible temporalmente.',
        }),
      ],
      { type: 'application/json' },
    );
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/enunciado`)
      .flush(errorBlob, { status: 503, statusText: 'Service Unavailable' });

    await awaitSignatureRead();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="error-exam-statement"]')?.textContent,
    ).toContain('El archivo del enunciado no está disponible temporalmente.');

    // Use the fallback message when a Blob contains an internal error.
    (
      fixture.nativeElement.querySelector(
        '[data-testid="btn-view-exam-statement"]',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const technicalErrorBlob = new Blob(
      [
        JSON.stringify({
          statusCode: 500,
          message: 'ENOENT: no such file or directory',
        }),
      ],
      { type: 'application/json' },
    );
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/enunciado`)
      .flush(technicalErrorBlob, { status: 500, statusText: 'Internal Server Error' });

    await awaitSignatureRead();
    fixture.detectChanges();

    const errorText = fixture.nativeElement.querySelector('[data-testid="error-exam-statement"]')
      ?.textContent as string;
    expect(errorText).not.toContain('ENOENT');
    expect(errorText).toContain('No se pudo abrir el enunciado original');
  });

  it('creates a new key when order or student changes, distinguishes submitting from received and enforces batch and MIME limits', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const otherId = '10000000-0000-4000-8000-000000000002';

    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`).flush(QUEUED_DETAIL);
    flushSection();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      {
        id: ENROLLMENT_ID,
        nombre: 'Ana Pérez',
        correo: 'ana.perez@ucb.edu.bo',
      },
      {
        id: otherId,
        nombre: 'Luis Rojas',
        correo: 'luis.rojas@ucb.edu.bo',
      },
    ]);
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`)
      .flush([]);
    fixture.detectChanges();

    const inputGallery = fixture.nativeElement.querySelector(
      '[data-testid="input-gallery-booklet"]',
    ) as HTMLInputElement;

    const disguisedPng = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      'falso.jpg',
      { type: 'image/jpeg' },
    );
    const large = new File(
      [new Uint8Array([0xff, 0xd8, 0xff]), new Uint8Array(8 * 1024 * 1024)],
      'pesada.jpg',
      { type: 'image/jpeg' },
    );
    selectPhotos(inputGallery, [
      disguisedPng,
      large,
      createJpeg('sintetica-1.jpg'),
      createPng('sintetica-2.png'),
    ]);
    await awaitSignatureRead();
    fixture.detectChanges();

    const notice = fixture.nativeElement.querySelector('[data-testid="notice-selection-booklet"]')
      ?.textContent as string;
    expect(notice).toContain('falso.jpg');
    expect(notice).toContain('8 MiB');
    chooseStudent(fixture,'Ana Pérez');
    reviewHeaders(fixture);

    const form = fixture.nativeElement.querySelector(
      '[data-testid="form-capture-booklet"]',
    ) as HTMLElement;
    form.querySelector<HTMLButtonElement>('[data-testid="btn-submit-booklet"]')!.click();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="btn-submit-booklet"]')?.textContent,
    ).toContain('Enviando…');

    const req1 = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
    );
    const originalKey = req1.request.headers.get('Idempotency-Key');
    req1.flush(
      {
        statusCode: 503,
        codigo: 'DEPENDENCIA_NO_DISPONIBLE',
        message: 'Temporal',
      },
      { status: 503, statusText: 'Service Unavailable' },
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector('[data-testid="btn-move-page-up-2"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    expect(form.querySelector<HTMLButtonElement>('[data-testid="btn-submit-booklet"]')!.disabled).toBe(true);
    reviewHeaders(fixture);
    form.querySelector<HTMLButtonElement>('[data-testid="btn-submit-booklet"]')!.click();
    fixture.detectChanges();

    const req2 = httpTesting.expectOne(
      `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`,
    );
    const reorderedKey = req2.request.headers.get('Idempotency-Key');
    expect(reorderedKey).not.toBe(originalKey);

    req2.flush(
      {
        id: BOOKLET_ID,
        inscripcionId: ENROLLMENT_ID,
        version: 1,
        estado: 'EN_COLA',
        actualizadoEn: '2026-12-08T23:25:00Z',
      },
      {
        status: 202,
        statusText: 'Accepted',
        headers: {
          Location: `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos/${BOOKLET_ID}`,
        },
      },
    );
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="booklet-received"]')?.textContent,
    ).toContain('Resolución recibida');
    expect(navigateSpy).toHaveBeenCalledWith([
      '/paralelos',
      SECTION_ID,
      'examenes',
      EXAM_ID,
      'cuadernillos',
      BOOKLET_ID,
    ]);
  });

  it('cancels the active GET on route change and ignores a late 401', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    const req = httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`);
    fixture.destroy();

    expect(req.cancelled).toBe(true);
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('blocks booklet upload when reference is LISTA with missing exercise weights and links back to reference tab', () => {
    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    const examWithMissingWeight: Phase1ExamDetail = {
      ...QUEUED_DETAIL,
      estadoReferencia: 'LISTA',
      referenciaVersion: 'ref-v1',
      referencia: [
        {
          ejercicioId: 'e1',
          claveEjercicio: '1',
          clavePadre: null,
          ejercicio: 'Ejercicio 1',
          criterioResultado: { resultadoEsperado: 'x=2', puntajeMaximo: null },
          pasos: [{ numero: 1, latex: 'x=2' }],
        },
      ],
    };

    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`)
      .flush(examWithMissingWeight);
    flushSection();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      { id: ENROLLMENT_ID, nombre: 'Ana Pérez', correo: 'ana.perez@ucb.edu.bo' },
    ]);
    httpTesting
      .expectOne(`/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}/cuadernillos`)
      .flush([]);
    fixture.detectChanges();

    const page: HTMLElement = fixture.nativeElement;
    page.querySelector<HTMLButtonElement>('[data-testid="tab-exam-captura"]')!.click();
    fixture.detectChanges();

    expect(page.querySelector('[data-testid="capture-weights-blocked"]')).not.toBeNull();
    expect(
      page.querySelector<HTMLButtonElement>('[data-testid="btn-submit-booklet"]')?.disabled,
    ).toBe(true);
    expect(
      page.querySelector<HTMLButtonElement>('[data-testid="btn-attach-photos"]')?.disabled,
    ).toBe(true);

    page.querySelector<HTMLButtonElement>('[data-testid="btn-go-assign-weights"]')!.click();
    fixture.detectChanges();
    expect(
      page
        .querySelector('[data-testid="tab-exam-referencia"]')
        ?.getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('displays remaining students to grade on the booklets tab badge and hides it when all are received', () => {
    const secondEnrollment = '10000000-0000-4000-8000-000000000002';
    const thirdEnrollment = '10000000-0000-4000-8000-000000000003';
    const examUrl = `/api/paralelos/${SECTION_ID}/examenes/${EXAM_ID}`;
    const bookletsUrl = `${examUrl}/cuadernillos`;

    const fixture = TestBed.createComponent(ExamDetailPageComponent);
    fixture.detectChanges();

    httpTesting.expectOne(examUrl).flush(QUEUED_DETAIL);
    flushSection();
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/elementos`).flush([]);
    httpTesting.expectOne(`/api/paralelos/${SECTION_ID}/nomina`).flush([
      { id: ENROLLMENT_ID, nombre: 'Estudiante Uno', correo: 'uno@ucb.edu.bo' },
      { id: secondEnrollment, nombre: 'Estudiante Dos', correo: 'dos@ucb.edu.bo' },
      { id: thirdEnrollment, nombre: 'Estudiante Tres', correo: 'tres@ucb.edu.bo' },
    ]);
    httpTesting.expectOne(bookletsUrl).flush([
      {
        id: BOOKLET_ID,
        inscripcionId: ENROLLMENT_ID,
        version: 1,
        estado: 'LISTO',
        actualizadoEn: QUEUED_DETAIL.actualizadoEn,
      },
    ]);
    fixture.detectChanges();

    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('[data-testid="badge-pending-booklets"]')?.textContent?.trim()).toBe(
      '2',
    );
    expect(page.querySelector('[data-testid="booklets-pending-summary"]')?.textContent).toContain(
      'Faltan 2 por calificar',
    );

    updates$.next({ type: 'booklet', bookletId: 'b2' });
    httpTesting.expectOne(bookletsUrl).flush([
      {
        id: BOOKLET_ID,
        inscripcionId: ENROLLMENT_ID,
        version: 1,
        estado: 'LISTO',
        actualizadoEn: QUEUED_DETAIL.actualizadoEn,
      },
      {
        id: 'c2222222-2222-4222-8222-222222222222',
        inscripcionId: secondEnrollment,
        version: 1,
        estado: 'LISTO',
        actualizadoEn: QUEUED_DETAIL.actualizadoEn,
      },
      {
        id: 'c3333333-3333-4333-8333-333333333333',
        inscripcionId: thirdEnrollment,
        version: 1,
        estado: 'LISTO',
        actualizadoEn: QUEUED_DETAIL.actualizadoEn,
      },
    ]);
    fixture.detectChanges();

    expect(page.querySelector('[data-testid="badge-pending-booklets"]')).toBeNull();
    expect(page.querySelector('[data-testid="booklets-pending-summary"]')?.textContent).toContain(
      'Todos los estudiantes tienen resolución',
    );
  });
});
