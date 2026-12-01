import type { HubConnection } from '@microsoft/signalr';
import type { LockerRealtimeEvent } from '@/services/locker-realtime-events';

import { HubConnectionBuilder } from '@microsoft/signalr';
import { useEffect, useRef } from 'react';

import { readAuthSession } from '@/auth/auth-storage';
import { getApiUrl } from '@/config/api';
import { parseRealtimeEvent } from '@/services/locker-realtime-events';

export type UseOperationsRealtimeOptions = {
  /**
   * Keep the Operations Hub connection open via the user group even when
   * `lockerIds` is empty (e.g., Admin views receiving `operationUpdated`
   * broadcasts while no active lockers are currently listed).
   */
  connectWhenEmpty?: boolean;
};

type ActiveRealtimeConnection = {
  connection: HubConnection;
  connected: boolean;
  subscribedIds: Set<string>;
  subscribeCurrent: () => Promise<void>;
};

export function useOperationsRealtime(
  lockerIds: string[],
  refresh: () => void,
  /** Optional: receives each validated event (alerts, toasts) before the refresh. */
  onEvent?: (event: LockerRealtimeEvent) => void,
  options?: UseOperationsRealtimeOptions,
) {
  const connectWhenEmpty = options?.connectWhenEmpty ?? false;
  const normalizedLockerIds = [...new Set(lockerIds.filter(Boolean))].sort();
  const lockerKey = normalizedLockerIds.join(',');
  const shouldConnect = Boolean(lockerKey) || connectWhenEmpty;
  const refreshRef = useRef(refresh);
  const onEventRef = useRef(onEvent);
  const lockerKeyRef = useRef(lockerKey);
  const activeConnectionRef = useRef<ActiveRealtimeConnection | null>(null);

  lockerKeyRef.current = lockerKey;

  useEffect(() => {
    refreshRef.current = refresh;
    onEventRef.current = onEvent;
  }, [refresh, onEvent]);

  useEffect(() => {
    if (!shouldConnect) return;

    let disposed = false;
    let needsRefreshOnStart = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const connection = new HubConnectionBuilder()
      .withUrl(getApiUrl('/hubs/operations'), {
        accessTokenFactory: () => readAuthSession()?.accessToken ?? '',
        // Auth uses the bearer token, not cookies. Sending credentials makes
        // the browser reject the backend's wildcard CORS origin (dev config).
        withCredentials: false,
      })
      .withAutomaticReconnect([0, 2_000, 10_000, 30_000])
      .build();

    const activeEntry: ActiveRealtimeConnection = {
      connection,
      connected: false,
      subscribedIds: new Set(),
      subscribeCurrent: async () => {
        if (disposed || !activeEntry.connected) return;

        const targetIds = lockerKeyRef.current
          ? lockerKeyRef.current.split(',').filter(Boolean)
          : [];
        const targetSet = new Set(targetIds);

        for (const existingId of activeEntry.subscribedIds) {
          if (!targetSet.has(existingId)) {
            activeEntry.subscribedIds.delete(existingId);
          }
        }

        const pendingIds = targetIds.filter(
          (lockerId) => !activeEntry.subscribedIds.has(lockerId),
        );

        if (pendingIds.length === 0) return;

        const results = await Promise.allSettled(
          pendingIds.map((lockerId) =>
            connection.invoke('SubscribeLocker', lockerId),
          ),
        );

        results.forEach((result, index) => {
          if (result.status === 'fulfilled') {
            activeEntry.subscribedIds.add(pendingIds[index]);
          }
        });
      },
    };

    activeConnectionRef.current = activeEntry;

    const queueRefresh = () => {
      if (disposed) return;

      if (refreshTimer) globalThis.clearTimeout(refreshTimer);
      refreshTimer = globalThis.setTimeout(() => {
        if (!disposed) refreshRef.current();
      }, 100);
    };
    const scheduleStart = () => {
      if (disposed) return;

      if (retryTimer) globalThis.clearTimeout(retryTimer);
      retryTimer = globalThis.setTimeout(() => {
        if (!disposed) void start();
      }, 5_000);
    };
    const start = async () => {
      if (disposed) return;

      try {
        await connection.start();

        if (disposed) {
          await connection.stop();
          return;
        }

        activeEntry.connected = true;
        activeEntry.subscribedIds.clear();
        await activeEntry.subscribeCurrent();

        if (needsRefreshOnStart) {
          needsRefreshOnStart = false;
          queueRefresh();
        }
      } catch {
        activeEntry.connected = false;
        activeEntry.subscribedIds.clear();
        await connection.stop();
        if (!disposed) {
          needsRefreshOnStart = true;
          scheduleStart();
        }
      }
    };

    connection.on('operationUpdated', (payload: unknown) => {
      if (disposed) return;

      const event = parseRealtimeEvent(payload);

      if (event) onEventRef.current?.(event);
      queueRefresh();
    });
    connection.onreconnected(() => {
      if (disposed) return;

      activeEntry.connected = true;
      activeEntry.subscribedIds.clear();
      void activeEntry
        .subscribeCurrent()
        .then(queueRefresh)
        .catch(() => undefined);
    });
    connection.onclose(() => {
      if (disposed) return;

      activeEntry.connected = false;
      activeEntry.subscribedIds.clear();
      needsRefreshOnStart = true;
      scheduleStart();
    });
    void start();

    return () => {
      disposed = true;
      activeEntry.connected = false;
      activeEntry.subscribedIds.clear();

      if (activeConnectionRef.current === activeEntry) {
        activeConnectionRef.current = null;
      }

      if (retryTimer) globalThis.clearTimeout(retryTimer);
      if (refreshTimer) globalThis.clearTimeout(refreshTimer);
      connection.off('operationUpdated');
      void connection.stop();
    };
  }, [shouldConnect]);

  useEffect(() => {
    if (!shouldConnect) return;

    const activeEntry = activeConnectionRef.current;

    if (!activeEntry?.connected) return;

    void activeEntry.subscribeCurrent().catch(() => undefined);
  }, [lockerKey, shouldConnect]);
}
