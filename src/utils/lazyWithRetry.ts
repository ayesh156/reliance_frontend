import { lazy, type ComponentType } from 'react';

const CHUNK_RETRY_GUARD_KEY = 'reliance_chunk_retry_guard';

/**
 * Wraps React.lazy with automatic ChunkLoadError recovery.
 * If an idle tab attempts to navigate to a route chunk replaced by a newer server deployment,
 * purges Cache Storage and executes a single session-guarded reload so navigation never white-screens.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      const mod = await factory();
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(CHUNK_RETRY_GUARD_KEY);
      }
      return mod;
    } catch (error: any) {
      const msg = String(error?.message || error || '');
      const isChunkError =
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed') ||
        msg.includes('Loading chunk') ||
        msg.includes('ChunkLoadError');

      const alreadyRetried = typeof window !== 'undefined' ? sessionStorage.getItem(CHUNK_RETRY_GUARD_KEY) : '1';
      if (isChunkError && !alreadyRetried && typeof window !== 'undefined') {
        sessionStorage.setItem(CHUNK_RETRY_GUARD_KEY, String(Date.now()));
        if ('caches' in window) {
          try {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          } catch {
            // Ignore cache cleanup errors
          }
        }
        window.location.reload();
        return new Promise<{ default: T }>(() => {});
      }
      throw error;
    }
  });
}
