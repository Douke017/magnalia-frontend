import type { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'login',
    loadChildren: () =>
      import('./features/auth/auth.routes').then((m) => m.AUTH_ROUTES),
  },
  {
    path: 'paralelos',
    loadComponent: () =>
      import('./layout/teacher/teacher-layout.component').then(
        (m) => m.TeacherLayoutComponent,
      ),
    loadChildren: () =>
      import('./features/sections/sections.routes').then(
        (m) => m.SECTIONS_ROUTES,
      ),
  },
  { path: '', pathMatch: 'full', redirectTo: 'paralelos' },
  { path: '**', redirectTo: 'paralelos' },
];
