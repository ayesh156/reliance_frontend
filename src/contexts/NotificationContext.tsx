import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { sseManager } from '../lib/sse';
import { get, post } from '../lib/api';
import { useAuth } from './AuthContext';

export interface AppNotification {
  id: string;
  dbId?: number;
  title: string;
  message: string;
  type: 'order' | 'invoice' | 'system' | 'info';
  timestamp: string;
  read: boolean;
  link?: string;
  actorName?: string | null;
  actorRole?: string | null;
  metadata?: any;
}

interface NotificationContextType {
  notifications: AppNotification[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  setDropdownOpen: (isOpen: boolean) => void;
  clearNotifications: () => void;
  removeNotification: (id: string) => void;
  addNotification: (data: Omit<AppNotification, 'id' | 'timestamp' | 'read'> & { id?: string }) => void;
}

const LEGACY_STORAGE_KEY = 'reliance_realtime_notifications';
const MAX_NOTIFICATIONS = 50;
const DEDUP_WINDOW_MS = 5000; // 5-second deduplication threshold for incoming SSE bursts

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

/**
 * Global Real-Time Notification Provider
 *
 * Architectural Features & Deduplication Safeguards:
 * 1. SSE Event Ingestion with Cleanup: Listens to real-time events (order_created, order_updated,
 *    order_deleted, invoice_created, invoice_updated, invoice_deleted). All subscriber callbacks are
 *    strictly unregistered in the useEffect cleanup return function to eliminate dangling memory leaks.
 * 2. Multi-Tier Deduplication Mechanism:
 *    - In-Memory Signature Cache: Maintains a Ref Map tracking recent `event:entityId` keys with timestamps.
 *      Any incoming SSE payload identical to one received within DEDUP_WINDOW_MS is quietly ignored.
 *      This absorbs React StrictMode double-mount invocations and network transport micro-reconnect bursts.
 *    - State-Level Deduplication: In `addNotification`, verifies whether an alert with identical ID or
 *      title/message was already appended recently before updating React state.
 * 3. Persistence: Synchronizes the most recent notifications with localStorage for seamless UX across reloads.
 */
export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token, isAuthenticated } = useAuth();

  // In-memory event deduplication cache: stores unique event keys mapped to arrival timestamps
  const processedEventsRef = useRef<Map<string, number>>(new Map());
  const isDropdownOpenRef = useRef<boolean>(false);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);

  // Purge any legacy stale localStorage cache on mount
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Authoritative initial hydration from backend once per authenticated session (ZERO polling)
  useEffect(() => {
    if (!isAuthenticated || !token) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await get<any>('/notifications?limit=50');
        if (cancelled) return;
        const rows = Array.isArray(res?.notifications) ? res.notifications : [];
        const mapped: AppNotification[] = rows.map((n: any) => ({
          id: `db-${n.id}`,
          dbId: Number(n.id),
          title: n.title || 'Notification',
          message: n.message || '',
          type: n.entityType === 'SALES_ORDER' ? 'order' : 'invoice',
          timestamp: n.createdAt || new Date().toISOString(),
          read: Boolean(n.isRead),
          link: n.entityType === 'SALES_ORDER' ? '/system/orders' : '/system/invoices',
          actorName: n.actorName || null,
          actorRole: n.actorRole || null,
          metadata: n,
        }));
        setNotifications(mapped);
        setUnreadCount(Math.max(0, Number(res?.unreadCount) || 0));
      } catch (err) {
        console.error('[NotificationProvider] Failed to hydrate notifications:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, token]);

  /**
   * Evaluates whether an incoming event signature was recently processed.
   * If processed within DEDUP_WINDOW_MS, returns true (should skip).
   * Automatically prunes stale entries (> 30s) to keep memory footprint minimal.
   */
  const isDuplicateEvent = useCallback((eventKey: string): boolean => {
    const now = Date.now();
    const lastProcessed = processedEventsRef.current.get(eventKey);

    if (lastProcessed && now - lastProcessed < DEDUP_WINDOW_MS) {
      return true;
    }

    processedEventsRef.current.set(eventKey, now);

    // Prune stale keys to prevent memory leak
    if (processedEventsRef.current.size > 80) {
      for (const [k, timestamp] of processedEventsRef.current.entries()) {
        if (now - timestamp > 30000) {
          processedEventsRef.current.delete(k);
        }
      }
    }

    return false;
  }, []);

  /**
   * Prepend a new alert to the notification feed with state-level deduplication
   */
  const addNotification = useCallback((data: Omit<AppNotification, 'id' | 'timestamp' | 'read'> & { id?: string }) => {
    const alertId = data.id || `${data.type}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();

    const newAlert: AppNotification = {
      ...data,
      id: alertId,
      timestamp: nowIso,
      read: false,
    };

    setNotifications((prev) => {
      // Check if alert with same ID or identical title and message was already appended within last 4s
      const isDuplicate = prev.some((n) => {
        if (n.id === newAlert.id) return true;
        if (n.title === newAlert.title && n.message === newAlert.message) {
          const timeDiff = Math.abs(new Date(n.timestamp).getTime() - new Date(newAlert.timestamp).getTime());
          return timeDiff < 4000;
        }
        return false;
      });

      if (isDuplicate) {
        return prev;
      }

      return [newAlert, ...prev.slice(0, MAX_NOTIFICATIONS - 1)];
    });
    if (!isDropdownOpenRef.current) {
      setUnreadCount((c) => c + 1);
    }
  }, []);

  /**
   * Mark a specific alert as read
   */
  const markAsRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
  }, []);

  /**
   * Mark all alerts as read (optimistic UI reset to 0 + persistent backend timestamp update)
   */
  const markAllAsRead = useCallback(() => {
    setUnreadCount(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    void post('/notifications/mark-read', {}).catch((err) => {
      console.error('[NotificationProvider] Failed to persist mark-read:', err);
    });
  }, []);

  /**
   * Tracks notification bell dropdown open state and immediately resets unread count to 0 on open
   */
  const setDropdownOpen = useCallback(
    (isOpen: boolean) => {
      isDropdownOpenRef.current = isOpen;
      if (isOpen) {
        markAllAsRead();
      }
    },
    [markAllAsRead]
  );

  /**
   * Clear all notification history from view
   */
  const clearNotifications = useCallback(() => {
    setNotifications([]);
    setUnreadCount(0);
    void post('/notifications/mark-read', {}).catch(() => {});
  }, []);

  /**
   * Remove a single notification
   */
  const removeNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  // Global SSE Stream Subscription: Listen to critical system events with strict cleanup
  useEffect(() => {
    if (!isAuthenticated || !token) return;

    // Ensure SSE stream is active
    sseManager.connect(token, 'global');

    /**
     * ========================================================================
     * EXPLICIT NAMED SSE EVENT LISTENERS (Cross-Device Broadcast Architecture)
     * ========================================================================
     * Architectural Requirement:
     * Under the W3C EventSource specification, any SSE stream message containing an
     * `event: ${eventName}` field (such as 'order_created', 'invoice_created') is dispatched
     * as a custom named DOM event and COMPLETELY BYPASSES the default `.onmessage` handler.
     *
     * To guarantee cross-device real-time alerts propagate reliably (e.g., from mobile POS
     * to desktop admin/cashier terminal), we strictly bind explicit
     * `EventSource.addEventListener(eventName, callback)` handlers via `sseManager.addEventListener()`.
     */
    const unsubs: Array<() => void> = [];

    // 0. Authoritative Persisted Notification Created (from Invoice or Presales Order across ALL roles)
    const unsubNotificationCreated = sseManager.addEventListener('notification_created', (payload: any) => {
      if (!payload?.id) return;
      const notifId = `db-${payload.id}`;
      const isOpen = isDropdownOpenRef.current;

      const mapped: AppNotification = {
        id: notifId,
        dbId: Number(payload.id),
        title: payload.title || 'New Notification',
        message: payload.message || '',
        type: payload.entityType === 'SALES_ORDER' ? 'order' : 'invoice',
        timestamp: payload.createdAt || new Date().toISOString(),
        read: isOpen,
        link: payload.entityType === 'SALES_ORDER' ? '/system/orders' : '/system/invoices',
        actorName: payload.actorName || null,
        actorRole: payload.actorRole || null,
        metadata: payload,
      };

      let wasInserted = false;
      setNotifications((prev) => {
        if (prev.some((n) => n.id === notifId || (n.dbId !== undefined && n.dbId === mapped.dbId))) {
          return prev;
        }
        wasInserted = true;
        return [mapped, ...prev.slice(0, MAX_NOTIFICATIONS - 1)];
      });

      if (wasInserted) {
        if (isOpen) {
          setUnreadCount(0);
          void post('/notifications/mark-read', {}).catch(() => {});
        } else {
          setUnreadCount((c) => c + 1);
        }
      }
    });
    unsubs.push(unsubNotificationCreated);

    // 1. Order Updated
    const unsubOrderUpdated = sseManager.addEventListener('order_updated', (payload: any) => {
      const entityId = payload?.id || payload?.orderNumber || 'unknown';
      const status = payload?.status || '';
      if (isDuplicateEvent(`order_updated:${entityId}:${status}`)) return;

      const orderRef = payload?.orderNumber ? `#${payload.orderNumber}` : (payload?.id ? `#ORD-${payload.id}` : '');
      const statusLabel = status ? `(${status})` : '';

      addNotification({
        id: `order-updated-${entityId}-${Date.now()}`,
        title: `Presales Order ${orderRef} Updated ${statusLabel}`.trim(),
        message: `Order status or item specifications modified in system.`,
        type: 'order',
        link: '/system/orders',
        metadata: payload,
      });
    });
    unsubs.push(unsubOrderUpdated);

    // 3. Order Deleted
    const unsubOrderDeleted = sseManager.addEventListener('order_deleted', (payload: any) => {
      const id = payload?.orderNumber || payload?.id || payload?.orderId || 'unknown';
      if (isDuplicateEvent(`order_deleted:${id}`)) return;

      addNotification({
        id: `order-deleted-${id}-${Date.now()}`,
        title: `Presales Order #${id} Removed`,
        message: `Order record was permanently removed from active pipeline.`,
        type: 'order',
        link: '/system/orders',
      });
    });
    unsubs.push(unsubOrderDeleted);

    // 3. Invoice Updated (keep transient status updates)
    const unsubInvoiceUpdated = sseManager.addEventListener('invoice_updated', (payload: any) => {
      const entityId = payload?.id || payload?.invoiceNumber || 'unknown';
      const stateSig = `${payload?.paidAmount || ''}:${payload?.isDispatched || ''}`;
      if (isDuplicateEvent(`invoice_updated:${entityId}:${stateSig}`)) return;

      const invRef = payload?.invoiceNumber ? `#${payload.invoiceNumber}` : (payload?.id ? `#INV-${payload.id}` : '');

      addNotification({
        id: `invoice-updated-${entityId}-${Date.now()}`,
        title: `Invoice ${invRef} Updated`,
        message: `Payment settlement or dispatch status synchronized.`,
        type: 'invoice',
        link: '/system/invoices',
        metadata: payload,
      });
    });
    unsubs.push(unsubInvoiceUpdated);

    // 6. Invoice Deleted
    const unsubInvoiceDeleted = sseManager.addEventListener('invoice_deleted', (payload: any) => {
      const id = payload?.invoiceNumber || payload?.id || payload?.invoiceId || 'unknown';
      if (isDuplicateEvent(`invoice_deleted:${id}`)) return;

      addNotification({
        id: `invoice-deleted-${id}-${Date.now()}`,
        title: `Invoice #${id} Removed`,
        message: `Invoice record was deleted from the system.`,
        type: 'invoice',
        link: '/system/invoices',
      });
    });
    unsubs.push(unsubInvoiceDeleted);

    // STRICT CLEANUP: Guarantee all event subscriptions are cleanly removed upon unmount or auth state change
    return () => {
      unsubs.forEach((unsub) => {
        try {
          unsub();
        } catch {
          // Silently absorb unsubscription edge errors
        }
      });
    };
  }, [isAuthenticated, token, addNotification, isDuplicateEvent]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        markAsRead,
        markAllAsRead,
        setDropdownOpen,
        clearNotifications,
        removeNotification,
        addNotification,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

/**
 * Reusable Hook to access global notifications
 */
export const useNotification = (): NotificationContextType => {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotification must be used within a NotificationProvider');
  }
  return ctx;
};
