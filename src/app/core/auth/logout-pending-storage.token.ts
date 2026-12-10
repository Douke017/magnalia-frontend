import { InjectionToken } from '@angular/core';

// Preserve pending logout in tabs opened before the update.
export const LOGOUT_PENDING_STORAGE_KEY = 'magnalia_cierre_pendiente';

export interface LogoutPendingStorage {
  hasPendingLogout(): boolean;
  markPendingLogout(): void;
  clearPendingLogout(): void;
}

function createSessionStorageAdapter(): LogoutPendingStorage {
  return {
    hasPendingLogout: () => {
      try {
        return (
          typeof window !== 'undefined' &&
          window.sessionStorage.getItem(LOGOUT_PENDING_STORAGE_KEY) === '1'
        );
      } catch {
        return false;
      }
    },
    markPendingLogout: () => {
      try {
        if (typeof window !== 'undefined') {
          window.sessionStorage.setItem(LOGOUT_PENDING_STORAGE_KEY, '1');
        }
      } catch {
        // Ignore unavailable session storage.
      }
    },
    clearPendingLogout: () => {
      try {
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(LOGOUT_PENDING_STORAGE_KEY);
        }
      } catch {
        // Ignore unavailable session storage.
      }
    },
  };
}

export const LOGOUT_PENDING_STORAGE = new InjectionToken<LogoutPendingStorage>(
  'LOGOUT_PENDING_STORAGE',
  {
    providedIn: 'root',
    factory: createSessionStorageAdapter,
  },
);
