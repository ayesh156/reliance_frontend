import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

/**
 * Global dynamic import & chunk preload failure interceptor:
 * Automatically triggers a clean page reload when Vite detects a missing or outdated
 * JS chunk (e.g. after a new build deployment or stale cache).
 */
window.addEventListener('vite:preloadError', (event) => {
  console.warn('[Vite] Chunk preload failure detected, refreshing page for latest assets...', event);
  const reloadKey = 'vite_preload_reload_ts';
  const lastReload = sessionStorage.getItem(reloadKey);
  const now = Date.now();
  // Prevent infinite refresh loop (minimum 10s cooldown)
  if (!lastReload || now - parseInt(lastReload, 10) > 10000) {
    sessionStorage.setItem(reloadKey, String(now));
    window.location.reload();
  }
});

// Intercept unhandled module script MIME-type error on SPA navigations
window.addEventListener('error', (event) => {
  const msg = event?.message || '';
  if (
    msg.includes('Failed to load module script') ||
    msg.includes('Expected a JavaScript module script') ||
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Loading chunk')
  ) {
    console.warn('[App] Dynamic chunk MIME/loading error detected, reloading...', msg);
    const reloadKey = 'chunk_mime_reload_ts';
    const lastReload = sessionStorage.getItem(reloadKey);
    const now = Date.now();
    if (!lastReload || now - parseInt(lastReload, 10) > 10000) {
      sessionStorage.setItem(reloadKey, String(now));
      window.location.reload();
    }
  }
});

/**
 * Deferred Hard-Refresh on Natural User Reload
 * When a new build lands on the server, we never interrupt an active cashier/sales rep session.
 * Instead, the new worker is downloaded in the background and flagged in localStorage.
 * On the user's NEXT natural browser refresh (F5 / pull-to-refresh / app launch), we:
 * 1. Detect pending update or waiting worker.
 * 2. Purge all browser caches (caches.keys()).
 * 3. Instruct the waiting Service Worker to SKIP_WAITING.
 * 4. Perform a single clean hard reload so the newest assets mount with zero stale cache.
 */
const ACTIVE_VERSION_KEY = 'reliance_active_build_version';
const PENDING_UPDATE_KEY = 'reliance_pending_build_update';
const HARD_RELOAD_GUARD_KEY = 'reliance_hard_reloaded_version';

/**
 * Deferred Hard-Refresh on Natural User Reload (Executed BEFORE createRoot):
 * Never interrupts an active cashier or admin mid-session.
 * On natural page load / F5 / reopen, checks:
 * 1. Queued `reliance_pending_build_update` in localStorage
 * 2. Waiting Service Worker (`reg.waiting`)
 * 3. Live `/version.json?_t=...` (1500ms timeout) vs `reliance_active_build_version`
 * If a newer build is available and not yet reloaded in this session, purges Cache Storage,
 * activates any waiting SW (`SKIP_WAITING`), and executes a single clean `window.location.reload()`.
 */
async function applyPendingUpdateOnReload(): Promise<boolean> {
  if (typeof window === 'undefined' || !import.meta.env.PROD) return false;

  try {
    const pendingBuild = localStorage.getItem(PENDING_UPDATE_KEY);
    const activeVersion = localStorage.getItem(ACTIVE_VERSION_KEY);

    const reg = 'serviceWorker' in navigator
      ? await navigator.serviceWorker.getRegistration().catch(() => undefined)
      : undefined;

    let remoteVersion: string | null = null;
    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`/version.json?_t=${Date.now()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        if (data?.version) remoteVersion = String(data.version);
      }
    } catch {
      // Offline or timeout — rely on pendingBuild / reg.waiting
    }

    const hasNewRemote = Boolean(activeVersion && remoteVersion && remoteVersion !== activeVersion);
    const needsUpdate = Boolean(pendingBuild || reg?.waiting || hasNewRemote);
    const targetVersion = remoteVersion || pendingBuild || (reg?.waiting ? String(Date.now()) : null);
    const alreadyReloadedFor = sessionStorage.getItem(HARD_RELOAD_GUARD_KEY);

    if (needsUpdate && targetVersion && alreadyReloadedFor !== targetVersion) {
      sessionStorage.setItem(HARD_RELOAD_GUARD_KEY, targetVersion);
      localStorage.removeItem(PENDING_UPDATE_KEY);
      localStorage.setItem(ACTIVE_VERSION_KEY, targetVersion);

      if ('caches' in window) {
        const keys = await caches.keys().catch(() => [] as string[]);
        await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
      }

      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        await new Promise((resolve) => setTimeout(resolve, 400));
      }

      window.location.reload();
      return true;
    }

    if (remoteVersion && !activeVersion) {
      localStorage.setItem(ACTIVE_VERSION_KEY, remoteVersion);
    }
  } catch {
    // Fail open so app always boots
  }

  return false;
}

/**
 * Enterprise PWA Service Worker Background Update & App Shell Lifecycle
 * - Service Worker registration is strictly restricted to PRODUCTION environments.
 * - During active user sessions, updates are deferred to avoid discarding unsaved POS bills.
 * - New builds are activated seamlessly on the next natural user reload.
 */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        if (registration.waiting) {
          localStorage.setItem(PENDING_UPDATE_KEY, String(Date.now()));
        }

        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (newWorker) {
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                localStorage.setItem(PENDING_UPDATE_KEY, String(Date.now()));
              }
            });
          }
        });

        const checkForUpdates = () => {
          registration.update().catch(() => {});
          fetch(`/version.json?_t=${Date.now()}`, { cache: 'no-store' })
            .then((r) => r.json())
            .then((data) => {
              const currentVersion = localStorage.getItem(ACTIVE_VERSION_KEY);
              if (currentVersion && data?.version && String(data.version) !== currentVersion) {
                localStorage.setItem(PENDING_UPDATE_KEY, String(data.version));
              } else if (data?.version && !currentVersion) {
                localStorage.setItem(ACTIVE_VERSION_KEY, String(data.version));
              }
            })
            .catch(() => {});
        };

        window.addEventListener('focus', checkForUpdates);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            checkForUpdates();
          }
        });

        setInterval(checkForUpdates, 30 * 60 * 1000);
      })
      .catch((error) => {
        console.error('[PWA] Service Worker registration failed:', error);
      });
  });
}

// In local development, proactively unregister any previously registered service workers
if (!import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      registration.unregister().catch(() => {});
    }
  }).catch(() => {});
}

// Fallback safeguard to fade out startup splash screen if network/auth delays
if (typeof window !== 'undefined') {
  setTimeout(() => {
    const splash = document.getElementById('pwa-splash-screen');
    if (splash && !splash.classList.contains('pointer-events-none')) {
      splash.classList.add('pointer-events-none');
      splash.style.transition = 'opacity 300ms cubic-bezier(0.4, 0, 0.2, 1)';
      splash.style.opacity = '0';
      splash.style.pointerEvents = 'none';
      setTimeout(() => splash.remove(), 350);
    }
  }, 1200);
}

async function bootstrapApp() {
  const reloading = await applyPendingUpdateOnReload();
  if (reloading) return;

  const rootElement = document.getElementById('root');
  if (rootElement) {
    createRoot(rootElement).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  }
}

bootstrapApp();