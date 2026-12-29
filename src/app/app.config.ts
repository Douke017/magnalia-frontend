import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  isDevMode,
  provideBrowserGlobalErrorListeners,
  provideEnvironmentInitializer,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { apiBaseUrlInterceptor, getServiceWorkerUrl } from './core/config/api-url';
import { createPublishedExamUpdates } from './features/exams/data-access/browser-exam-updates';
import { EXAM_UPDATES, REFERENCE_CONFIRMATION } from './features/exams/data-access/reference-iteration.ports';
import { ReferenceConfirmationService } from './features/exams/data-access/reference-confirmation.service';

function purgeLegacyUnstampedServiceWorker(): void {
  const swUrl = getServiceWorkerUrl();
  if (isDevMode() || swUrl === 'ngsw-worker.js') {
    return;
  }
  const container = globalThis.navigator?.serviceWorker;
  if (!container?.getRegistrations) {
    return;
  }
  void container
    .getRegistrations()
    .then(async (registrations) => {
      const legacy = registrations.filter((reg) =>
        [reg.active?.scriptURL, reg.waiting?.scriptURL, reg.installing?.scriptURL].some((url) =>
          url?.endsWith('/ngsw-worker.js'),
        ),
      );
      if (!legacy.length) {
        return;
      }
      await Promise.all(legacy.map((reg) => reg.unregister()));
      if (globalThis.caches?.keys) {
        const names = await globalThis.caches.keys();
        await Promise.all(
          names.filter((name) => name.startsWith('ngsw:')).map((name) => globalThis.caches.delete(name)),
        );
      }
    })
    .catch(() => undefined);
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([apiBaseUrlInterceptor])),
    provideRouter(routes),
    { provide: EXAM_UPDATES, useFactory: createPublishedExamUpdates },
    { provide: REFERENCE_CONFIRMATION, useExisting: ReferenceConfirmationService },
    provideEnvironmentInitializer(purgeLegacyUnstampedServiceWorker),
    provideServiceWorker(getServiceWorkerUrl(), {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
