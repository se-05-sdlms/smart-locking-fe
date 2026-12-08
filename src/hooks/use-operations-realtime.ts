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
  const lockerIdsRef = useRef(normalizedLockerIds);
  const subscribeRef = useRef<(() => Promise<void>) | null>(null);

  lockerIdsRef.current = normalizedLockerIds;

  useEffect(() => {
    refreshRef.current = refresh;
    onEventRef.current = onEvent;
  }, [refresh, onEvent]);

  useEffect(() => {
    if (!shouldConnect) return;

    let disposed = false;
    let connected = false;
    let needsRefreshOnStart = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const subscribedIds = new Set<string>();
    const connection = new HubConnectionBuilder()
      .withUrl(getApiUrl('/hubs/operations'), {
        accessTokenFactory: () => readAuthSession()?.accessToken ?? '',
        // Auth uses the bearer token, not cookies. Sending credentials makes
        // the browser reject the backend's wildcard CORS origin (dev config).
        withCredentials: false,
      })
      .withAutomaticReconnect([0, 2_000, 10_000, 30_000])
      .build();

    const subscribeCurrent = async () => {
      if (disposed || !connected) return;

      const targetIds = lockerIdsRef.current;
      const targetSet = new Set(targetIds);

      for (const existingId of subscribedIds) {
        if (!targetSet.has(existingId)) {
          subscribedIds.delete(existingId);
        }
      }

      const pendingIds = targetIds.filter(
        (lockerId) => !subscribedIds.has(lockerId),
      );

      if (pendingIds.length === 0) return;

      const results = await Promise.allSettled(
        pendingIds.map((lockerId) =>
          connection.invoke('SubscribeLocker', lockerId),
        ),
      );

      results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          subscribedIds.add(pendingIds[index]);
        }
      });
    };

    subscribeRef.current = subscribeCurrent;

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

        connected = true;
        subscribedIds.clear();
        await subscribeCurrent();

        if (needsRefreshOnStart) {
          needsRefreshOnStart = false;
          queueRefresh();
        }
      } catch {
        connected = false;
        subscribedIds.clear();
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

      connected = true;
      subscribedIds.clear();
      void subscribeCurrent()
        .then(queueRefresh)
        .catch(() => undefined);
    });
    connection.onclose(() => {
      if (disposed) return;

      connected = false;
      subscribedIds.clear();
      needsRefreshOnStart = true;
      scheduleStart();
    });
    void start();

    return () => {
      disposed = true;
      connected = false;
      subscribedIds.clear();

      if (subscribeRef.current === subscribeCurrent) {
        subscribeRef.current = null;
      }

      if (retryTimer) globalThis.clearTimeout(retryTimer);
      if (refreshTimer) globalThis.clearTimeout(refreshTimer);
      connection.off('operationUpdated');
      void connection.stop();
    };
  }, [shouldConnect]);

  useEffect(() => {
    if (!shouldConnect) return;

    void subscribeRef.current?.().catch(() => undefined);
  }, [lockerKey, shouldConnect]);
}
