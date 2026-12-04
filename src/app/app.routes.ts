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
      import('./layout/docente/docente-layout.component').then(
        (m) => m.DocenteLayoutComponent,
      ),
    loadChildren: () =>
      import('./features/paralelos/paralelos.routes').then(
        (m) => m.PARALELOS_ROUTES,
      ),
  },
  { path: '', pathMatch: 'full', redirectTo: 'paralelos' },
  { path: '**', redirectTo: 'paralelos' },
];
