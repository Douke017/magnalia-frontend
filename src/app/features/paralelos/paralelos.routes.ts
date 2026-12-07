import type { Routes } from '@angular/router';

export const PARALELOS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/mis-paralelos/mis-paralelos-page.component').then(
        (m) => m.MisParalelosPageComponent,
      ),
    data: { mostrarVolverLista: false },
  },
  {
    path: 'nuevo',
    loadComponent: () =>
      import('./pages/nuevo-paralelo/nuevo-paralelo-page.component').then(
        (m) => m.NuevoParaleloPageComponent,
      ),
    data: { mostrarVolverLista: true },
  },
  {
    path: ':id',
    loadComponent: () =>
      import('./pages/paralelo-detalle/paralelo-detalle-page.component').then(
        (m) => m.ParaleloDetallePageComponent,
      ),
    data: { mostrarVolverLista: true },
  },
];
