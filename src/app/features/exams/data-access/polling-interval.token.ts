import { InjectionToken } from '@angular/core';

export const POLLING_INTERVAL_MS = new InjectionToken<number>(
  'POLLING_INTERVAL_MS',
  {
    providedIn: 'root',
    factory: () => 5000,
  },
);
