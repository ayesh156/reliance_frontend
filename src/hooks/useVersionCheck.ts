import { useEffect, useRef } from 'react';

const VERSION_CHECK_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const ACTIVE_VERSION_KEY = 'reliance_active_build_version';
const PENDING_UPDATE_KEY = 'reliance_pending_build_update';

/**
 * Enterprise Deferred Version Checker Hook
 *
 * Periodically and on window focus checks `/version.json?_t=${Date.now()}` with `cache: 'no-store'`.
 * NEVER forces a mid-session `window.location.reload()` while a user is working!
 * Instead, queues `reliance_pending_build_update` in `localStorage` so the new build
 * activates cleanly on the user's next natural browser refresh (`F5` / reopen).
 */
export function useVersionCheck() {
  const isCheckingRef = useRef(false);

  useEffect(() => {
    let isMounted = true;

    const performVersionCheck = async () => {
      if (!import.meta.env.PROD || isCheckingRef.current) return;
      isCheckingRef.current = true;

      try {
        const response = await fetch(`/version.json?_t=${Date.now()}`, {
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            Pragma: 'no-cache',
          },
        });

        if (!response.ok) return;

        const data = await response.json();
        const serverVersion = data?.version ? String(data.version) : null;
        if (!serverVersion || !isMounted) return;

        const activeVersion = localStorage.getItem(ACTIVE_VERSION_KEY);

        if (!activeVersion) {
          localStorage.setItem(ACTIVE_VERSION_KEY, serverVersion);
        } else if (activeVersion !== serverVersion) {
          // Queue update silently without interrupting active POS carts or forms
          localStorage.setItem(PENDING_UPDATE_KEY, serverVersion);
        }
      } catch {
        // Silently ignore transient offline / network errors
      } finally {
        isCheckingRef.current = false;
      }
    };

    // Check on window focus (user switches to/from tablet or tab)
    const handleFocus = () => {
      performVersionCheck();
    };

    // Check on visibility change (when tab becomes active)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        performVersionCheck();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Periodic check every 5 minutes
    const intervalId = setInterval(performVersionCheck, VERSION_CHECK_INTERVAL_MS);

    // Initial check on mount
    performVersionCheck();

    return () => {
      isMounted = false;
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(intervalId);
    };
  }, []);
}

export default useVersionCheck;
