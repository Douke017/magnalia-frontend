import { computed } from '@angular/core';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';

export interface Notice {
  readonly key: string;
  readonly message: string;
  readonly link: readonly string[];
  readonly tone: 'success' | 'attention';
}

// Provided by the authenticated shell. Never persisted or shared between sessions.
export const NotificationStore = signalStore(
  withState({ queue: [] as readonly Notice[] }),
  withComputed(({ queue }) => ({
    current: computed(() => queue()[0] ?? null),
    pending: computed(() => Math.max(0, queue().length - 1)),
  })),
  withMethods((store) => ({
    notify(notice: Notice) {
      patchState(store, ({ queue }) => ({
        queue: [...queue.filter((item) => item.key !== notice.key), notice],
      }));
    },
    dismiss(key: string) {
      patchState(store, ({ queue }) => ({ queue: queue.filter((item) => item.key !== key) }));
    },
    clear() {
      patchState(store, { queue: [] });
    },
  })),
);
