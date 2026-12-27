import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY } from 'rxjs';
import { TeacherLayoutComponent } from '../teacher/teacher-layout.component';
import { ExamDetailPageComponent } from '../../features/exams/pages/exam-detail/exam-detail-page.component';
import { MySectionsPageComponent } from '../../features/sections/pages/my-sections/my-sections-page.component';
import { EXAM_UPDATES } from '../../features/exams/data-access/reference-iteration.ports';

describe('activity across teacher routes', () => {
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });
  it('delivers a notice after leaving the detail page without retaining the previous screen', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: EXAM_UPDATES, useValue: { watch: () => EMPTY } },
        provideRouter([
          {
            path: 'paralelos',
            component: TeacherLayoutComponent,
            children: [
              { path: '', component: MySectionsPageComponent },
              { path: ':id/examenes/:examenId', component: ExamDetailPageComponent },
            ],
          },
        ]),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const harness = await RouterTestingHarness.create();
    const section = '11000000-0000-4000-8000-000000000001';
    const id = '22000000-0000-4000-8000-000000000002';
    const base = '/api/paralelos/' + section;
    const url = base + '/examenes/' + id;
    await harness.navigateByUrl(url.slice(4));
    const exam = {
      id,
      titulo: 'Examen',
      elementoId: 'e',
      puntajeMaximo: null,
      estadoReferencia: 'PROCESANDO',
      actualizadoEn: new Date().toISOString(),
    };
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    http.expectOne(url).flush({ ...exam, referencia: [], referenciaVersion: null, incidencia: [] });
    http
      .expectOne(base)
      .flush({
        id: section,
        materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
        designacion: 'Paralelo 1',
        semestre: { periodo: '1-2026' },
      });
    for (const route of [base + '/elementos', base + '/nomina', url + '/cuadernillos'])
      http.expectOne(route).flush([]);
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelectorAll('app-processing-progress li')).toHaveLength(
      3,
    );
    await harness.navigateByUrl('/paralelos');
    http.expectOne('/api/paralelos').flush([]);
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('app-processing-progress')).toBeNull();
    vi.advanceTimersByTime(10000);
    http.expectOne(base + '/examenes').flush([{ ...exam, estadoReferencia: 'LISTA' }]);
    harness.detectChanges();
    const notice = harness.routeNativeElement?.querySelector('app-notification-outlet aside');
    expect(notice?.textContent).toContain('La solución de referencia está lista.');
    expect(notice?.querySelector('a')?.getAttribute('href')).toBe(url.slice(4));
    notice?.querySelector('button')?.click();
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('app-notification-outlet aside')).toBeNull();
    http.verify();
  });
});
