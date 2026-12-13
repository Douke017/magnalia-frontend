import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  isDevMode,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { apiBaseUrlInterceptor } from './core/config/api-url';
import { createPublishedExamUpdates } from './features/exams/data-access/browser-exam-updates';
import { EXAM_UPDATES, REFERENCE_CONFIRMATION } from './features/exams/data-access/reference-iteration.ports';
import { ReferenceConfirmationService } from './features/exams/data-access/reference-confirmation.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([apiBaseUrlInterceptor])),
    provideRouter(routes),
    { provide: EXAM_UPDATES, useFactory: createPublishedExamUpdates },
    { provide: REFERENCE_CONFIRMATION, useExisting: ReferenceConfirmationService },
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
