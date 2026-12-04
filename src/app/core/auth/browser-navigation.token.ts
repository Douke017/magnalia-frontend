import { InjectionToken } from '@angular/core';

export interface BrowserNavigation {
  navigateTo(url: string): void;
}

export const BROWSER_NAVIGATION = new InjectionToken<BrowserNavigation>(
  'BROWSER_NAVIGATION',
  {
    providedIn: 'root',
    factory: () => ({
      navigateTo: (url: string) => {
        window.location.assign(url);
      },
    }),
  },
);
