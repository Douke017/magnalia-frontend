import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { captureSessionTokenFromHash } from './app/core/config/api-url';

captureSessionTokenFromHash();

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
