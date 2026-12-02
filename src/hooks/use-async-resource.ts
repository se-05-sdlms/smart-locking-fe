import { useCallback, useEffect, useRef, useState } from 'react';

export type AsyncResource<T> =
  | { status: 'loading'; data?: T }
  | { status: 'error'; message: string; data?: T }
  | { status: 'success'; data: T };

type ResourceEntry<T> = {
  state: AsyncResource<T>;
  deps: readonly unknown[];
  isRefreshing: boolean;
};

function sameDeps(a: readonly unknown[], b: readonly unknown[]) {
  return (
    a.length === b.length &&
    a.every((value, index) => Object.is(value, b[index]))
  );
}

/**
 * Loads data with cancellation, retry and silent refresh.
 * - `reload()` shows the loading state (used by "Thử lại").
 * - `refresh()` keeps the current data on screen while refetching for the same deps
 *   (used by realtime events and after mutations).
 * - Dependency changes discard prior query data immediately so stale rows/errors never bleed across filters or tabs.
 */
export function useAsyncResource<T>(
  load: (signal: AbortSignal) => Promise<T>,
  toErrorMessage: (error: unknown) => string,
  deps: readonly unknown[],
) {
  const [entry, setEntry] = useState<ResourceEntry<T>>(() => ({
    state: { status: 'loading' },
    deps: [...deps],
    isRefreshing: false,
  }));
  const [request, setRequest] = useState({ id: 0, silent: false });
  const loadRef = useRef(load);
  const errorRef = useRef(toErrorMessage);
  const depsRef = useRef<readonly unknown[]>([...deps]);
  const latestDepsRef = useRef(deps);
  const generationRef = useRef(0);
  const activeControllerRef = useRef<AbortController | null>(null);

  loadRef.current = load;
  errorRef.current = toErrorMessage;
  latestDepsRef.current = deps;

  const invalidateActiveRequest = useCallback(() => {
    generationRef.current += 1;
    activeControllerRef.current?.abort();
    activeControllerRef.current = null;
  }, []);

  useEffect(() => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();

    activeControllerRef.current = controller;
    const generation = ++generationRef.current;
    const depsSnapshot = [...deps];
    const depsChanged = !sameDeps(depsRef.current, depsSnapshot);

    depsRef.current = depsSnapshot;
    const preserveData = !depsChanged && request.silent;

    if (!preserveData) {
      setEntry({
        state: { status: 'loading' },
        deps: depsSnapshot,
        isRefreshing: false,
      });
    } else {
      setEntry((current) =>
        current.isRefreshing ? current : { ...current, isRefreshing: true },
      );
    }

    const isStale = () =>
      controller.signal.aborted ||
      generation !== generationRef.current ||
      !sameDeps(latestDepsRef.current, depsSnapshot);

    loadRef
      .current(controller.signal)
      .then((data) => {
        if (isStale()) return;
        setEntry({
          state: { status: 'success', data },
          deps: depsSnapshot,
          isRefreshing: false,
        });
      })
      .catch((error: unknown) => {
        if (isStale()) return;
        setEntry((current) => ({
          state: {
            status: 'error',
            message: errorRef.current(error),
            ...(preserveData && sameDeps(current.deps, depsSnapshot)
              ? { data: current.state.data }
              : {}),
          },
          deps: depsSnapshot,
          isRefreshing: false,
        }));
      });

    return () => {
      if (generation === generationRef.current) {
        generationRef.current += 1;
      }
      controller.abort();
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null;
      }
    };
  }, [request, ...deps]);

  const setState = useCallback(
    (
      updater:
        | AsyncResource<T>
        | ((current: AsyncResource<T>) => AsyncResource<T>),
    ) => {
      setEntry((current) => {
        const currentState = sameDeps(current.deps, latestDepsRef.current)
          ? current.state
          : ({ status: 'loading' } as AsyncResource<T>);
        const nextState =
          typeof updater === 'function' ? updater(currentState) : updater;

        return {
          state: nextState,
          deps: [...latestDepsRef.current],
          isRefreshing: sameDeps(current.deps, latestDepsRef.current)
            ? current.isRefreshing
            : false,
        };
      });
    },
    [],
  );

  const reload = useCallback(() => {
    invalidateActiveRequest();
    setEntry({
      state: { status: 'loading' },
      deps: [...latestDepsRef.current],
      isRefreshing: false,
    });
    setRequest((current) => ({ id: current.id + 1, silent: false }));
  }, [invalidateActiveRequest]);

  const refresh = useCallback(() => {
    invalidateActiveRequest();
    setEntry((current) =>
      sameDeps(current.deps, latestDepsRef.current)
        ? { ...current, isRefreshing: true }
        : current,
    );
    setRequest((current) => ({ id: current.id + 1, silent: true }));
  }, [invalidateActiveRequest]);

  const isSameDeps = sameDeps(entry.deps, deps);
  const state: AsyncResource<T> = isSameDeps
    ? entry.state
    : { status: 'loading' };
  const isRefreshing = isSameDeps ? entry.isRefreshing : false;

  return { state, setState, reload, refresh, isRefreshing };
}
