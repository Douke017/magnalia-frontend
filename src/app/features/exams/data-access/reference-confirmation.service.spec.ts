import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import type { Phase1ExamDetail } from './exams-contract.types';
import { ReferenceConfirmationService } from './reference-confirmation.service';

describe('ReferenceConfirmationService', () => {
  const scope = { sectionId: 'section', examId: 'exam' };
  const examPath = '/api/paralelos/section/examenes/exam';
  const edit = {
    baseVersion: 'd4de7142-0134-40e9-b74a-915365e8f689',
    exerciseId: 'f30d7148-239a-4376-a511-3b600b38e6c0',
    idempotencyKey: 'e7ed3a12-0402-47b1-a126-17abc47a4e8f',
    steps: [{ numero: 1, latex: 'x=2' }],
  };
  const current: Phase1ExamDetail = {
    id: scope.examId,
    elementoId: 'element',
    titulo: 'Examen regular',
    puntajeMaximo: null,
    estadoReferencia: 'LISTA',
    actualizadoEn: '2026-12-10T12:00:00Z',
    referenciaVersion: 'f17dac93-ee25-4003-8137-8fbe230709d5',
    referencia: [],
    incidencia: [],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  it('posts the exercise UUID and keeps the canonical version after an idempotent replay', () => {
    const result = vi.fn();
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(ReferenceConfirmationService).confirm(scope, edit).subscribe(result);
    const post = http.expectOne({ method: 'POST', url: examPath + '/referencia/confirmaciones' });
    expect(post.request.withCredentials).toBe(true);
    expect(post.request.headers.get('Idempotency-Key')).toBe(edit.idempotencyKey);
    expect(post.request.body).toEqual({
      ejercicioId: edit.exerciseId,
      referenciaVersionBase: edit.baseVersion,
      pasos: edit.steps,
    });
    post.flush(
      { ...current, referenciaVersion: '26341760-fcd7-4ca9-8d3b-2dc136159dc4' },
      {
        status: 201,
        statusText: 'Created',
        headers: { Location: examPath },
      },
    );
    const get = http.expectOne({ method: 'GET', url: examPath });
    expect(get.request.withCredentials).toBe(true);
    get.flush(current);
    expect(result).toHaveBeenCalledExactlyOnceWith({ type: 'confirmed', exam: current });
    http.verify();
  });

  it('reconciles a stale base and forwards a different conflict without a GET', () => {
    const result = vi.fn();
    const error = vi.fn();
    const http = TestBed.inject(HttpTestingController);
    const service = TestBed.inject(ReferenceConfirmationService);
    service.confirm(scope, edit).subscribe(result);
    const path = examPath + '/referencia/confirmaciones';
    const conflict = { status: 409, statusText: 'Conflict' };
    http.expectOne(path).flush({ codigo: 'REFERENCIA_VERSION_OBSOLETA' }, conflict);
    http.expectOne(examPath).flush(current);
    expect(result).toHaveBeenCalledExactlyOnceWith({ type: 'conflict', exam: current });

    service.confirm(scope, edit).subscribe({ error });
    http.expectOne(path).flush({ codigo: 'CLAVE_REUTILIZADA' }, conflict);
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ status: 409 }));
    http.verify();
  });
});
