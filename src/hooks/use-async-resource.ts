import { useCallback, useEffect, useRef, useState } from 'react';

export type AsyncResource<T> =
  | { status: 'loading'; data?: T }
  | { status: 'error'; message: string; data?: T }
  | { status: 'success'; data: T };

type ResourceEntry<T> = {
  state: AsyncResource<T>;
  deps: readonly unknown[];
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
  }));
  const [request, setRequest] = useState({ id: 0, silent: false });
  const loadRef = useRef(load);
  const errorRef = useRef(toErrorMessage);
  const depsRef = useRef<readonly unknown[]>([...deps]);
  const latestDepsRef = useRef(deps);
  const requestEpochRef = useRef(0);

  loadRef.current = load;
  errorRef.current = toErrorMessage;
  latestDepsRef.current = deps;

  useEffect(() => {
    const controller = new AbortController();
    const epoch = requestEpochRef.current + 1;
    requestEpochRef.current = epoch;
    const depsSnapshot = [...deps];
    const depsChanged = !sameDeps(depsRef.current, depsSnapshot);
    depsRef.current = depsSnapshot;
    const preserveData = !depsChanged && request.silent;

    if (!preserveData) {
      setEntry({
        state: { status: 'loading' },
        deps: depsSnapshot,
      });
    }

    loadRef
      .current(controller.signal)
      .then((data) => {
        if (controller.signal.aborted || requestEpochRef.current !== epoch) return;
        setEntry({ state: { status: 'success', data }, deps: depsSnapshot });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || requestEpochRef.current !== epoch) return;
        setEntry((current) => ({
          state: {
            status: 'error',
            message: errorRef.current(error),
            ...(preserveData && sameDeps(current.deps, depsSnapshot)
              ? { data: current.state.data }
              : {}),
          },
          deps: depsSnapshot,
        }));
      });

    return () => controller.abort();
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
        };
      });
    },
    [],
  );

  const reload = useCallback(
    () => setRequest((current) => ({ id: current.id + 1, silent: false })),
    [],
  );
  const refresh = useCallback(
    () => setRequest((current) => ({ id: current.id + 1, silent: true })),
    [],
  );

  const state: AsyncResource<T> = sameDeps(entry.deps, deps)
    ? entry.state
    : { status: 'loading' };

  return { state, setState, reload, refresh };
}
