import type { Routes } from '@angular/router';

export const SECTIONS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/my-sections/my-sections-page.component').then(
        (m) => m.MySectionsPageComponent,
      ),
    data: { showBackToList: false },
  },
  {
    path: 'nuevo',
    loadComponent: () =>
      import('./pages/new-section/new-section-page.component').then(
        (m) => m.NewSectionPageComponent,
      ),
    data: { showBackToList: true },
  },
  {
    path: ':id/examenes/:examenId/cuadernillos/:cuadernilloId',
    loadComponent: () =>
      import(
        '../exams/pages/booklet-tracking/booklet-tracking-page.component'
      ).then((m) => m.BookletTrackingPageComponent),
    data: { showBackToList: true },
  },
  {
    path: ':id/examenes/:examenId',
    loadComponent: () =>
      import(
        '../exams/pages/exam-detail/exam-detail-page.component'
      ).then((m) => m.ExamDetailPageComponent),
    data: { showBackToList: true },
  },
  {
    path: ':id/examenes',
    loadComponent: () =>
      import(
        '../exams/pages/section-exams/section-exams-page.component'
      ).then((m) => m.SectionExamsPageComponent),
    data: { showBackToList: true },
  },
  {
    path: ':id',
    loadComponent: () =>
      import('./pages/section-detail/section-detail-page.component').then(
        (m) => m.SectionDetailPageComponent,
      ),
    data: { showBackToList: true },
  },
];
