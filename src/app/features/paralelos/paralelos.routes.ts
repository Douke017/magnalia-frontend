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
    path: ':id/examenes/:examenId/cuadernillos/:cuadernilloId',
    loadComponent: () =>
      import(
        '../examenes/pages/cuadernillo-seguimiento/cuadernillo-seguimiento-page.component'
      ).then((m) => m.CuadernilloSeguimientoPageComponent),
    data: { mostrarVolverLista: true },
  },
  {
    path: ':id/examenes/:examenId',
    loadComponent: () =>
      import(
        '../examenes/pages/examen-detalle/examen-detalle-page.component'
      ).then((m) => m.ExamenDetallePageComponent),
    data: { mostrarVolverLista: true },
  },
  {
    path: ':id/examenes',
    loadComponent: () =>
      import(
        '../examenes/pages/examenes-paralelo/examenes-paralelo-page.component'
      ).then((m) => m.ExamenesParaleloPageComponent),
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
