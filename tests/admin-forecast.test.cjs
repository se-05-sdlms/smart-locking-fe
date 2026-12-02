const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

function harness(request = async () => undefined) {
  const cache = new Map();

  class ApiError extends Error {
    constructor(status, message = '', code, errors) {
      super(message);
      this.status = status;
      this.code = code;
      this.errors = errors;
    }
  }

  function load(name) {
    if (name === '@/services/api-client') {
      return { ApiError, apiRequest: request };
    }

    if (cache.has(name)) {
      return cache.get(name).exports;
    }

    assert.equal(name, '@/services/admin-forecast-service');
    const filename = path.join(__dirname, '..', 'src', `${name.slice(2)}.ts`);
    const code = ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const module = { exports: {} };

    cache.set(name, module);
    new Function('require', 'module', 'exports', code)(
      load,
      module,
      module.exports,
    );

    return module.exports;
  }

  return {
    service: load('@/services/admin-forecast-service'),
    ApiError,
  };
}

function makeLocker(overrides = {}) {
  const actionOverrides = overrides.actionOverrides ?? {};
  const { actionOverrides: _ignored, ...rest } = overrides;

  return {
    lockerId: 'locker-1',
    lockerCode: 'LK-01',
    currentOccupiedCompartments: 8,
    totalOperationalCompartments: 10,
    forecastOccupiedCompartments: 10,
    forecastOccupancyPercent: 100,
    riskLevel: 'critical',
    reason: 'Bắt đầu thiếu 3 ngăn vào 18:00–24:00 hôm nay.',
    peakShortfallCompartments: 3,
    firstShortfallCompartments: 3,
    firstShortfallStart: '2026-06-15T18:00:00+07:00',
    firstShortfallEnd: '2026-06-15T24:00:00+07:00',
    firstShortfallLabel: '18:00–24:00 hôm nay',
    peakShortfallLabel: '18:00–24:00 hôm nay',
    assignedOperator: {
      userId: 'op-1',
      fullName: 'Nguyễn Văn A',
    },
    forecastSnapshot:
      'v1|peak=3|peakSlot=2026-06-15T18:00:00+07:00|first=3|firstSlot=2026-06-15T18:00:00+07:00|deadline=2026-06-15T18:00:00+07:00',
    suggestedActions: [
      {
        actionType: 'NotifyOperator',
        title: 'Báo Operator kiểm tra tủ',
        description: 'Kiểm tra tủ',
        targetCompartmentsToFree: 3,
        deadlineAt: '2026-06-15T18:00:00+07:00',
        lastExecutedAt: null,
        overdueParcelCount: 0,
        doorOpenCompartmentCount: 0,
        ...actionOverrides,
      },
    ],
    ...rest,
  };
}

test('getNotifyOperatorStaleMessage flags forecast shift from 3@18h to 1@12h even with same operator', () => {
  const { service } = harness();
  const reviewed = makeLocker();
  const current = makeLocker({
    reason: 'Bắt đầu thiếu 1 ngăn vào 12:00–18:00 hôm nay.',
    peakShortfallCompartments: 1,
    firstShortfallCompartments: 1,
    firstShortfallStart: '2026-06-15T12:00:00+07:00',
    firstShortfallEnd: '2026-06-15T18:00:00+07:00',
    firstShortfallLabel: '12:00–18:00 hôm nay',
    peakShortfallLabel: '12:00–18:00 hôm nay',
    forecastSnapshot:
      'v1|peak=1|peakSlot=2026-06-15T12:00:00+07:00|first=1|firstSlot=2026-06-15T12:00:00+07:00|deadline=2026-06-15T12:00:00+07:00',
    actionOverrides: {
      targetCompartmentsToFree: 1,
      deadlineAt: '2026-06-15T12:00:00+07:00',
    },
  });

  const message = service.getNotifyOperatorStaleMessage(reviewed, current);
  assert.match(message, /Dự báo đã thay đổi/);
});

test('getNotifyOperatorStaleMessage ignores running-slot now drift when snapshot and stable fields match', () => {
  const { service } = harness();
  const snapshot =
    'v1|peak=2|peakSlot=2026-06-15T06:00:00+07:00|first=2|firstSlot=2026-06-15T06:00:00+07:00|deadline=none';
  const reviewed = makeLocker({
    peakShortfallCompartments: 2,
    firstShortfallCompartments: 2,
    firstShortfallStart: '2026-06-15T08:00:00+07:00',
    firstShortfallEnd: '2026-06-15T12:00:00+07:00',
    firstShortfallLabel: '08:00–12:00 hôm nay',
    peakShortfallLabel: '08:00–12:00 hôm nay',
    forecastSnapshot: snapshot,
    actionOverrides: {
      targetCompartmentsToFree: 2,
      deadlineAt: null,
    },
  });
  const current = makeLocker({
    peakShortfallCompartments: 2,
    firstShortfallCompartments: 2,
    firstShortfallStart: '2026-06-15T08:05:00+07:00',
    firstShortfallEnd: '2026-06-15T12:00:00+07:00',
    firstShortfallLabel: '08:05–12:00 hôm nay',
    peakShortfallLabel: '08:05–12:00 hôm nay',
    forecastSnapshot: snapshot,
    actionOverrides: {
      targetCompartmentsToFree: 2,
      deadlineAt: null,
    },
  });

  assert.equal(service.getNotifyOperatorStaleMessage(reviewed, current), null);
});

test('getNotifyOperatorStaleMessage treats equivalent ISO deadline offsets (+07:00 vs Z) as unchanged', () => {
  const { service } = harness();
  const reviewed = makeLocker({
    actionOverrides: {
      deadlineAt: '2026-06-15T18:00:00+07:00',
    },
  });
  const current = makeLocker({
    actionOverrides: {
      deadlineAt: '2026-06-15T11:00:00Z',
    },
  });

  assert.equal(service.getNotifyOperatorStaleMessage(reviewed, current), null);
});

test('getNotifyOperatorStaleMessage handles cleared risk, missing locker, operator swap, and fallback field drift without snapshot', () => {
  const { service } = harness();
  const reviewed = makeLocker({ forecastSnapshot: null });

  assert.match(
    service.getNotifyOperatorStaleMessage(reviewed, undefined),
    /đóng hộp thoại/,
  );
  assert.match(
    service.getNotifyOperatorStaleMessage(
      reviewed,
      makeLocker({ peakShortfallCompartments: 0, forecastSnapshot: null }),
    ),
    /đóng hộp thoại/,
  );
  assert.match(
    service.getNotifyOperatorStaleMessage(
      reviewed,
      makeLocker({
        forecastSnapshot: null,
        assignedOperator: { userId: 'op-2', fullName: 'Trần Thị B' },
      }),
    ),
    /Operator phụ trách đã thay đổi/,
  );
  assert.match(
    service.getNotifyOperatorStaleMessage(
      reviewed,
      makeLocker({
        forecastSnapshot: null,
        firstShortfallCompartments: 1,
      }),
    ),
    /Dự báo đã thay đổi/,
  );
});

test('notifyForecastOperator sends expectedForecastSnapshot and admin-edited targetCompartmentsToFree', async () => {
  const calls = [];
  const { service } = harness(async (url, options) => {
    calls.push({ url, options });
    return {
      lockerId: 'locker-1',
      operatorUserId: 'op-1',
      operatorName: 'Nguyễn Văn A',
      notifiedAt: '2026-06-15T08:05:00Z',
    };
  });

  await service.notifyForecastOperator('locker-1', {
    expectedOperatorUserId: 'op-1',
    targetCompartmentsToFree: 5,
    deadlineAt: '2026-06-15T18:00:00+07:00',
    note: 'Ưu tiên kiểm tra',
    expectedForecastSnapshot: 'v1|peak=3|...',
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/Admin/forecast/lockers/locker-1/notify-operator');
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    expectedOperatorUserId: 'op-1',
    targetCompartmentsToFree: 5,
    deadlineAt: '2026-06-15T18:00:00+07:00',
    note: 'Ưu tiên kiểm tra',
    expectedForecastSnapshot: 'v1|peak=3|...',
  });
});

test('getNotifyOperatorTargetBounds caps operator target to operational compartments and computes remaining shortfall', () => {
  const { service } = harness();
  const capped = makeLocker({
    totalOperationalCompartments: 2,
    peakShortfallCompartments: 4,
    firstShortfallCompartments: 4,
    actionOverrides: {
      targetCompartmentsToFree: 2,
      maxTargetCompartmentsToFree: 2,
      remainingShortfallCompartments: 2,
    },
  });

  assert.deepEqual(service.getNotifyOperatorTargetBounds(capped), {
    maxTarget: 2,
    peakShortfall: 4,
    suggestedTarget: 2,
    remainingShortfallAfterMax: 2,
  });

  const normal = makeLocker();
  assert.deepEqual(service.getNotifyOperatorTargetBounds(normal), {
    maxTarget: 10,
    peakShortfall: 3,
    suggestedTarget: 3,
    remainingShortfallAfterMax: 0,
  });
});

test('validateNotifyOperatorTarget enforces integer >= 1 and operational compartment ceiling', () => {
  const { service } = harness();

  assert.deepEqual(service.validateNotifyOperatorTarget('2', 2), {
    value: 2,
    error: null,
  });
  assert.deepEqual(service.validateNotifyOperatorTarget(' 1 ', 2), {
    value: 1,
    error: null,
  });

  assert.match(
    service.validateNotifyOperatorTarget('4', 2).error,
    /không được vượt quá 2 ngăn hoạt động/,
  );
  assert.match(
    service.validateNotifyOperatorTarget('0', 2).error,
    /lớn hơn hoặc bằng 1/,
  );
  assert.match(
    service.validateNotifyOperatorTarget('-1', 2).error,
    /lớn hơn hoặc bằng 1/,
  );
  assert.match(
    service.validateNotifyOperatorTarget('1.5', 2).error,
    /lớn hơn hoặc bằng 1/,
  );
  assert.match(
    service.validateNotifyOperatorTarget('', 2).error,
    /lớn hơn hoặc bằng 1/,
  );
  assert.match(
    service.validateNotifyOperatorTarget('1', 0).error,
    /không còn ngăn hoạt động/,
  );
});

test('getNotifyOperatorStaleMessage catches totalOperationalCompartments or peakShortfallCompartments drift even when capped target matches', () => {
  const { service } = harness();
  const reviewed = makeLocker({
    forecastSnapshot: null,
    totalOperationalCompartments: 2,
    peakShortfallCompartments: 4,
    firstShortfallCompartments: 2,
    actionOverrides: {
      targetCompartmentsToFree: 2,
    },
  });
  const current = makeLocker({
    forecastSnapshot: null,
    totalOperationalCompartments: 2,
    peakShortfallCompartments: 5,
    firstShortfallCompartments: 2,
    actionOverrides: {
      targetCompartmentsToFree: 2,
    },
  });

  assert.match(
    service.getNotifyOperatorStaleMessage(reviewed, current),
    /Dự báo đã thay đổi/,
  );
});

test('NotifyOperatorModal enforces target bounds, shows remaining shortfall warning, uses empty neutral default note, and sends snapshot with 409 lock', () => {
  const source = readFileSync(
    path.join(
      __dirname,
      '..',
      'src',
      'components',
      'admin',
      'dashboard',
      'notify-operator-modal.tsx',
    ),
    'utf8',
  );

  assert.match(
    source,
    /const operatorAction = getNotifyOperatorAction\(locker\);/,
  );
  assert.match(
    source,
    /getNotifyOperatorTargetBounds\(locker\)/,
  );
  assert.match(
    source,
    /const staleMessage = getNotifyOperatorStaleMessage\(\s*locker,\s*currentLocker,\s*refreshError,?\s*\);/,
  );
  assert.match(
    source,
    /const validation = validateNotifyOperatorTarget\(targetValue, maxTarget\);/,
  );
  assert.match(
    source,
    /targetCompartmentsToFree:\s*validation\.value,[\s\S]*note:\s*note\.trim\(\) \|\| null,[\s\S]*expectedForecastSnapshot:\s*locker\.forecastSnapshot \?\? null/,
  );
  assert.match(
    source,
    /remainingShortfallAfterMax > 0 \? \(\s*<Alert status="warning">/,
  );
  assert.match(
    source,
    /const \[note, setNote\] = useState\(''\);/,
  );
  assert.doesNotMatch(
    source,
    /useState\(\s*doorOpenCount > 0 \|\| overdueCount > 0/,
  );
  assert.match(
    source,
    /const becameStale = error instanceof ApiError && error\.status === 409;[\s\S]*if \(becameStale\)\s*\{\s*setIsStale\(true\);\s*onCompleted\(\);\s*\}/,
  );
});

test('getNotifyOperatorStaleMessage locks submit when refreshError is present even if locker matches', () => {
  const { service } = harness();
  const reviewed = makeLocker();
  const current = makeLocker();

  const message = service.getNotifyOperatorStaleMessage(
    reviewed,
    current,
    'Không thể kết nối đến máy chủ.',
  );

  assert.match(message, /Không thể xác thực dự báo mới nhất/);
  assert.match(message, /tạm khóa/);
});

test('useAsyncResource exposes atomic isRefreshing during background refresh, retry from error, and recovery', async () => {
  const states = [];
  const cleanups = [];
  const effects = [];
  let cursor = 0;

  function renderWithReactStub(load) {
    function useState(init) {
      const i = cursor++;

      if (!(i in states)) {
        states[i] = typeof init === 'function' ? init() : init;
      }

      const set = (updater) => {
        states[i] = typeof updater === 'function' ? updater(states[i]) : updater;
      };

      return [states[i], set];
    }

    function useRef(init) {
      const i = cursor++;

      if (!(i in states)) {
        states[i] = { current: init };
      }

      return states[i];
    }

    function useCallback(fn) {
      return fn;
    }

    function useEffect(fn, deps) {
      const i = cursor++;
      const prev = states[i];
      const changed =
        !prev ||
        deps.length !== prev.deps.length ||
        deps.some((d, idx) => !Object.is(d, prev.deps[idx]));

      if (changed) {
        states[i] = { deps };
        effects.push(() => {
          if (cleanups[i]) cleanups[i]();
          const c = fn();

          cleanups[i] = typeof c === 'function' ? c : undefined;
        });
      }
    }

    const code = ts.transpileModule(
      readFileSync(
        path.join(__dirname, '..', 'src', 'hooks', 'use-async-resource.ts'),
        'utf8',
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText;
    const mod = { exports: {} };
    const req = (name) => {
      if (name === 'react') {
        return { useState, useRef, useCallback, useEffect };
      }
      throw new Error(`Unexpected import ${name}`);
    };

    new Function('require', 'module', 'exports', code)(req, mod, mod.exports);

    return () => {
      cursor = 0;
      const res = mod.exports.useAsyncResource(load, (e) => e.message, []);

      while (effects.length) effects.shift()();

      return res;
    };
  }

  let deferred;
  let calls = 0;
  const runRender = renderWithReactStub(
    () =>
      new Promise((resolve, reject) => {
        calls++;
        deferred = { resolve, reject };
      }),
  );

  // 1. Initial load
  let current = runRender();
  assert.equal(calls, 1);
  assert.equal(current.state.status, 'loading');
  assert.equal(current.isRefreshing, false);

  deferred.resolve({ value: 'v1' });
  await new Promise((r) => setImmediate(r));
  current = runRender();
  assert.equal(current.state.status, 'success');
  assert.deepEqual(current.state.data, { value: 'v1' });
  assert.equal(current.isRefreshing, false);

  // 2. Background refresh fails -> synchronous isRefreshing=true on VERY FIRST render & retains prior data
  current.refresh();
  current = runRender();
  assert.equal(calls, 2);
  assert.equal(current.state.status, 'success');
  assert.equal(current.isRefreshing, true);

  deferred.reject(new Error('500 failed'));
  await new Promise((r) => setImmediate(r));
  current = runRender();
  assert.equal(current.state.status, 'error');
  assert.equal(current.state.message, '500 failed');
  assert.deepEqual(current.state.data, { value: 'v1' });
  assert.equal(current.isRefreshing, false);

  // 3. Retry from error -> synchronous isRefreshing=true while keeping error state + data
  current.refresh();
  current = runRender();
  assert.equal(calls, 3);
  assert.equal(current.state.status, 'error');
  assert.equal(current.state.message, '500 failed');
  assert.deepEqual(current.state.data, { value: 'v1' });
  assert.equal(current.isRefreshing, true);

  // Repeated error
  deferred.reject(new Error('500 again'));
  await new Promise((r) => setImmediate(r));
  current = runRender();
  assert.equal(current.state.status, 'error');
  assert.equal(current.state.message, '500 again');
  assert.deepEqual(current.state.data, { value: 'v1' });
  assert.equal(current.isRefreshing, false);

  // 4. Retry succeeds -> synchronous isRefreshing=true, then atomic success + isRefreshing false
  current.refresh();
  current = runRender();
  assert.equal(calls, 4);
  assert.equal(current.state.status, 'error');
  assert.equal(current.isRefreshing, true);

  deferred.resolve({ value: 'v2' });
  await new Promise((r) => setImmediate(r));
  current = runRender();
  assert.equal(current.state.status, 'success');
  assert.deepEqual(current.state.data, { value: 'v2' });
  assert.equal(current.isRefreshing, false);
});

test('NotifyOperatorModal and EarlyPickupReminderModal enforce 320px scroll/wrap, contrast, pending focus, in-modal retry, and fresh reminder eligibility', () => {
  const { service } = harness();
  assert.equal(service.filterVerifiedEarlyPickupCandidates, undefined);

  const operatorSource = readFileSync(
    path.join(
      __dirname,
      '..',
      'src',
      'components',
      'admin',
      'dashboard',
      'notify-operator-modal.tsx',
    ),
    'utf8',
  );
  const reminderSource = readFileSync(
    path.join(
      __dirname,
      '..',
      'src',
      'components',
      'admin',
      'dashboard',
      'early-pickup-reminder-modal.tsx',
    ),
    'utf8',
  );
  const panelSource = readFileSync(
    path.join(
      __dirname,
      '..',
      'src',
      'components',
      'admin',
      'dashboard',
      'forecast-panel.tsx',
    ),
    'utf8',
  );
  const dashboardSource = readFileSync(
    path.join(__dirname, '..', 'src', 'pages', 'admin', 'dashboard.tsx'),
    'utf8',
  );

  // (1) & (2) Scrollable 320px modal bodies, pinned footers, wrapping bulk actions, stacked Checkbox.Content
  assert.match(operatorSource, /<Modal\.Container scroll="inside" size="sm">/);
  assert.match(operatorSource, /className="flex min-h-0 flex-1 flex-col overflow-hidden"/);
  assert.match(operatorSource, /<Modal\.Body className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain">/);
  assert.match(operatorSource, /<Modal\.Footer className="shrink-0 flex-wrap gap-2">/);

  assert.match(reminderSource, /<Modal\.Container scroll="inside" size="lg">/);
  assert.match(reminderSource, /flex min-w-0 flex-wrap items-center gap-2/);
  assert.match(reminderSource, /Checkbox\.Content className="flex min-w-0 flex-1 flex-col items-start gap-0\.5"/);

  // (3) High contrast colors >= 4.5:1
  assert.match(operatorSource, /bg-\[#0068CC\] text-\[#FFFFFF\]/);
  assert.match(operatorSource, /--danger:#B91C1C/);
  assert.match(operatorSource, /--muted:#52525B/);
  assert.match(operatorSource, /placeholder:text-\[#52525B\] placeholder:opacity-100/);

  // (4) Slow POST + forecast refresh loading lock: keep Submit focusable via isPending, share isSubmitBlocked with handleSubmit, non-stealing retry focus
  assert.match(operatorSource, /isReadOnly=\{isSending\}/);
  assert.match(operatorSource, /role="status"/);
  assert.doesNotMatch(operatorSource, /isDisabled=\{\s*isSending\s*\|\|/);
  assert.match(operatorSource, /const isSubmitBlocked = isSubmitHardLocked \|\| isForecastRefreshing;/);
  assert.match(operatorSource, /if \(pendingRef\.current \|\| isSubmitBlocked\)/);
  assert.match(operatorSource, /isDisabled=\{isSubmitHardLocked\}[\s\S]*?isPending=\{isSubmitPending\}/);
  assert.match(operatorSource, /function hasUsableDialogFocus/);
  assert.match(operatorSource, /if \(!hasUsableDialogFocus\(dialogEl, document\.activeElement\)\)/);
  assert.doesNotMatch(operatorSource, /if \(userRetried \|\|/);
  assert.match(operatorSource, /useLayoutEffect/);

  assert.match(reminderSource, /isReadOnly=\{isSending \|\| (isBusyReloading|isReloadingAfterZero)\}/);
  assert.match(reminderSource, /role="status"/);
  assert.doesNotMatch(reminderSource, /isDisabled=\{\s*!riskIsActionable[^}]*?isSending/);
  assert.match(reminderSource, /const isSubmitBlocked = isSubmitHardLocked \|\| isForecastRefreshing;/);
  assert.match(reminderSource, /if \(sendingRef\.current \|\| isSubmitBlocked\)/);
  assert.match(reminderSource, /isDisabled=\{isSubmitHardLocked\}[\s\S]*?isPending=\{isSubmitPending\}/);
  assert.match(reminderSource, /function hasUsableDialogFocus/);
  assert.match(reminderSource, /if \(!hasUsableDialogFocus\(dialogEl, document\.activeElement\)\)/);
  assert.doesNotMatch(reminderSource, /if \(userRetried \|\|/);
  assert.match(reminderSource, /useLayoutEffect/);

  // (5) Forecast 500 keeps stale snapshot timestamp, locks buttons, propagates refreshError + in-modal Thử lại
  assert.match(panelSource, /const hasRefreshError = Boolean\(error\);/);
  assert.match(panelSource, /Cập nhật\s+lúc \{formattedUpdatedAt\}/);
  assert.match(panelSource, /isDisabled=\{hasRefreshError \|\| eligibleCount === 0\}/);
  assert.match(panelSource, /isDisabled=\{\s*hasRefreshError \|\| !locker\.assignedOperator/);
  assert.match(panelSource, /refreshError=\{hasRefreshError \? error : undefined\}/);
  assert.match(panelSource, /key=\{reminderTarget\.lockerId\}/);
  assert.match(panelSource, /key=\{operatorTarget\.lockerId\}/);
  assert.match(panelSource, /isRetryingForecast=\{Boolean\(isRefreshing \|\| isLoading\)\}/);
  assert.match(panelSource, /onRetryForecast=\{onRetry\}/);
  assert.match(dashboardSource, /isRefreshing:\s*isRefreshingForecast/);
  assert.match(dashboardSource, /isRefreshing=\{isRefreshingForecast\}/);

  assert.match(operatorSource, /onPress=\{handleRetryForecast\}/);
  assert.match(operatorSource, /isPending=\{Boolean\(isRetryingForecast\)\}/);
  assert.match(operatorSource, /const alertMessage = refreshError[\s\S]*\? staleMessage[\s\S]*: isStale/);
  assert.match(reminderSource, /onPress=\{handleRetryForecast\}/);
  assert.match(reminderSource, /isPending=\{Boolean\(isRetryingForecast\)\}/);
  assert.match(reminderSource, /isConflictLocked/);

  // (6) Zero-sent uses fresh GET as sole source of truth (no session-long ID ban), clears selection, supports Tải lại danh sách without duplicate alert
  assert.doesNotMatch(reminderSource, /filterVerifiedEarlyPickupCandidates|rejectedIdsRef/);
  assert.match(reminderSource, /setData\(null\);[\s\S]*fetchCandidates\(\{\s*afterZero:\s*true/);
  assert.match(reminderSource, /loadErrorAlertRef/);
  assert.match(reminderSource, /Tải lại danh sách/);
  assert.match(reminderSource, /\{loadError \? \([\s\S]*(isBusyReloading|isLoading \|\| isReloadingAfterZero) \?/);

  // (7) Per-locker accessible names and deadline on row
  assert.match(panelSource, /aria-label=\{`Duyệt nhắc sớm \(\$\{eligibleCount\}\) cho tủ \$\{locker\.lockerCode\}`\}/);
  assert.match(panelSource, /aria-label=\{`Báo Operator cho tủ \$\{locker\.lockerCode\}`\}/);
  assert.match(panelSource, /Hạn xử lý:/);
});


test('useAsyncResource synchronously invalidates in-flight GET A on refresh/reload even when A settles before React cleanup', async () => {
  function createControlledHarness(load) {
    const slots = [];
    const cleanups = [];
    const pendingEffects = [];
    let cursor = 0;
    let cleanupCount = 0;
    let stateWriteCount = 0;

    const code = ts.transpileModule(
      readFileSync(
        path.join(__dirname, '..', 'src', 'hooks', 'use-async-resource.ts'),
        'utf8',
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText;

    function useState(init) {
      const i = cursor++;

      if (!(i in slots)) {
        slots[i] = typeof init === 'function' ? init() : init;
      }

      const set = (updater) => {
        stateWriteCount++;
        slots[i] = typeof updater === 'function' ? updater(slots[i]) : updater;
      };

      return [slots[i], set];
    }

    function useRef(init) {
      const i = cursor++;

      if (!(i in slots)) {
        slots[i] = { current: init };
      }

      return slots[i];
    }

    function useCallback(fn) {
      return fn;
    }

    function useEffect(fn, deps) {
      const i = cursor++;
      const prev = slots[i];
      const changed =
        !prev ||
        deps.length !== prev.deps.length ||
        deps.some((d, idx) => !Object.is(d, prev.deps[idx]));

      if (changed) {
        slots[i] = { deps };
        pendingEffects.push({ i, fn });
      }
    }

    const mod = { exports: {} };
    const req = (name) => {
      if (name === 'react') {
        return { useState, useRef, useCallback, useEffect };
      }
      throw new Error(`Unexpected import ${name}`);
    };

    new Function('require', 'module', 'exports', code)(req, mod, mod.exports);

    return {
      renderOnly(deps = []) {
        cursor = 0;
        return mod.exports.useAsyncResource(load, (e) => e.message, deps);
      },
      flushEffects() {
        while (pendingEffects.length) {
          const { i, fn } = pendingEffects.shift();

          if (cleanups[i]) {
            cleanupCount++;
            cleanups[i]();
            cleanups[i] = undefined;
          }

          const nextCleanup = fn();

          cleanups[i] =
            typeof nextCleanup === 'function' ? nextCleanup : undefined;
        }
      },
      unmount() {
        for (let i = 0; i < cleanups.length; i++) {
          if (cleanups[i]) {
            cleanupCount++;
            cleanups[i]();
            cleanups[i] = undefined;
          }
        }
      },
      getCleanupCount: () => cleanupCount,
      getStateWriteCount: () => stateWriteCount,
    };
  }

  const calls = [];
  const h = createControlledHarness((signal) => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const record = { index: calls.length + 1, signal, resolve, reject };

    calls.push(record);
    return promise;
  });
  const tick = () => new Promise((r) => setImmediate(r));

  // Baseline v0 settles cleanly
  let snap = h.renderOnly();
  h.flushEffects();
  assert.equal(calls.length, 1);
  calls[0].resolve({ value: 'v0' });
  await tick();
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'success');
  assert.deepEqual(snap.state.data, { value: 'v0' });
  assert.equal(snap.isRefreshing, false);

  // 1) GET A pending -> refresh() for GET B -> A RESOLVES BEFORE cleanup runs
  snap.refresh();
  snap = h.renderOnly();
  h.flushEffects();
  assert.equal(calls.length, 2);
  const reqA1 = calls[1];
  const cleanupsBeforeRefresh1 = h.getCleanupCount();

  assert.equal(reqA1.signal.aborted, false);
  snap.refresh();
  assert.equal(reqA1.signal.aborted, true);
  assert.equal(h.getCleanupCount(), cleanupsBeforeRefresh1);

  snap = h.renderOnly();
  assert.equal(snap.isRefreshing, true);
  assert.deepEqual(snap.state.data, { value: 'v0' });

  // Resolve A1 before cleanup/B starts (simulating promise settling ignoring signal before cleanup runs)
  reqA1.resolve({ value: 'stale-A1' });
  await tick();
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'success');
  assert.deepEqual(snap.state.data, { value: 'v0' });
  assert.equal(snap.isRefreshing, true);

  // Flush runs A1 cleanup & starts B1 -> remains locked until B1 settles
  h.flushEffects();
  assert.equal(h.getCleanupCount(), cleanupsBeforeRefresh1 + 1);
  assert.equal(calls.length, 3);
  const reqB1 = calls[2];

  snap = h.renderOnly();
  assert.equal(snap.isRefreshing, true);
  reqB1.resolve({ value: 'fresh-B1' });
  await tick();
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'success');
  assert.deepEqual(snap.state.data, { value: 'fresh-B1' });
  assert.equal(snap.isRefreshing, false);

  // 2) GET A pending -> refresh() for GET B -> A REJECTS BEFORE cleanup runs
  snap.refresh();
  h.renderOnly();
  h.flushEffects();
  assert.equal(calls.length, 4);
  const reqA2 = calls[3];
  const cleanupsBeforeRefresh2 = h.getCleanupCount();

  snap = h.renderOnly();
  snap.refresh();
  assert.equal(reqA2.signal.aborted, true);
  assert.equal(h.getCleanupCount(), cleanupsBeforeRefresh2);

  reqA2.reject(new Error('stale-A2-error'));
  await tick();
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'success');
  assert.deepEqual(snap.state.data, { value: 'fresh-B1' });
  assert.equal(snap.isRefreshing, true);

  h.flushEffects();
  assert.equal(calls.length, 5);
  const reqB2 = calls[4];

  reqB2.reject(new Error('real-B2-error'));
  await tick();
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'error');
  assert.equal(snap.state.message, 'real-B2-error');
  assert.deepEqual(snap.state.data, { value: 'fresh-B1' });
  assert.equal(snap.isRefreshing, false);

  // 3) GET A pending -> reload() for GET B -> A settles (resolve & reject) BEFORE cleanup
  snap.refresh();
  h.renderOnly();
  h.flushEffects();
  assert.equal(calls.length, 6);
  const reqA3 = calls[5];
  const cleanupsBeforeReload = h.getCleanupCount();

  snap.reload();
  assert.equal(reqA3.signal.aborted, true);
  assert.equal(h.getCleanupCount(), cleanupsBeforeReload);
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'loading');
  assert.equal(snap.isRefreshing, false);

  reqA3.resolve({ value: 'stale-A3' });
  await tick();
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'loading');

  h.flushEffects();
  assert.equal(calls.length, 7);
  const reqB3 = calls[6];

  // Interrupt B3 with reload again and reject B3 before cleanup
  snap.reload();
  assert.equal(reqB3.signal.aborted, true);
  reqB3.reject(new Error('stale-B3-err'));
  await tick();
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'loading');

  h.flushEffects();
  assert.equal(calls.length, 8);
  calls[7].resolve({ value: 'fresh-after-reload' });
  await tick();
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'success');
  assert.deepEqual(snap.state.data, { value: 'fresh-after-reload' });
  assert.equal(snap.isRefreshing, false);

  // 4) Consecutive rapid refresh() / refresh() / reload() / refresh() -> only final request writes
  snap.refresh();
  snap = h.renderOnly();
  h.flushEffects();
  const r1 = calls[8];

  snap.refresh();
  snap.refresh();
  assert.equal(r1.signal.aborted, true);
  snap = h.renderOnly();
  assert.equal(snap.isRefreshing, true);
  r1.reject(new Error('stale-r1'));
  await tick();
  snap = h.renderOnly();
  assert.equal(snap.isRefreshing, true);
  assert.deepEqual(snap.state.data, { value: 'fresh-after-reload' });

  h.flushEffects();
  const r2 = calls[9];

  assert.equal(r2.signal.aborted, false);
  snap.reload();
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'loading');
  assert.equal(r2.signal.aborted, true);
  h.flushEffects();
  const r3 = calls[10];

  snap = h.renderOnly();
  snap.refresh();
  assert.equal(r3.signal.aborted, true);
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'loading');
  r3.resolve({ value: 'stale-r3' });
  await tick();
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'loading');
  h.flushEffects();
  const r4 = calls[11];

  r4.resolve({ value: 'final-chained' });
  await tick();
  snap = h.renderOnly();
  assert.equal(snap.state.status, 'success');
  assert.deepEqual(snap.state.data, { value: 'final-chained' });
  assert.equal(snap.isRefreshing, false);

  // 5) Unmount cleanup aborts pending request and suppresses late resolve/reject state writes
  snap.refresh();
  h.renderOnly();
  h.flushEffects();
  const lastPendingResolve = calls[12];
  const writesBeforeUnmountResolve = h.getStateWriteCount();

  h.unmount();
  assert.equal(lastPendingResolve.signal.aborted, true);
  lastPendingResolve.resolve({ value: 'after-unmount' });
  await tick();
  assert.equal(h.getStateWriteCount(), writesBeforeUnmountResolve);
  snap = h.renderOnly();
  assert.deepEqual(snap.state.data, { value: 'final-chained' });

  // Also verify unmount suppresses late rejection on a fresh mounted hook instance
  const rejectCalls = [];
  const hReject = createControlledHarness((signal) => {
    let reject;
    const promise = new Promise((_, rej) => {
      reject = rej;
    });

    rejectCalls.push({ signal, reject });
    return promise;
  });

  hReject.renderOnly();
  hReject.flushEffects();
  const writesBeforeUnmountReject = hReject.getStateWriteCount();

  hReject.unmount();
  assert.equal(rejectCalls[0].signal.aborted, true);
  rejectCalls[0].reject(new Error('after-unmount-error'));
  await tick();
  assert.equal(hReject.getStateWriteCount(), writesBeforeUnmountReject);
  assert.equal(hReject.renderOnly().state.status, 'loading');
});

test('getEarlyPickupReminderStaleMessage detects forecast shifts while ignoring benign generatedAt/offset drift', () => {
  const { service } = harness();
  const initialLocker = makeLocker({
    lockerCode: 'QA-TU-02',
    reason:
      'Bắt đầu thiếu 1 ngăn vào Ngày mai, 06:00–09:00. Thiếu nhiều nhất 4 ngăn vào Ngày mai, 16:00–21:00.',
    peakShortfallCompartments: 4,
    firstShortfallCompartments: 1,
    firstShortfallStart: '2026-12-03T06:00:00+07:00',
    firstShortfallLabel: 'Ngày mai, 06:00–09:00',
    peakShortfallLabel: 'Ngày mai, 16:00–21:00',
    forecastSnapshot: 'fixture-v1',
  });
  const reviewed = service.toReviewedEarlyPickupForecast(initialLocker);

  // Equivalent ISO offset (+07:00 vs Z) + benign allocatable/occupancy drift with same snapshot must NOT lock
  assert.equal(
    service.getEarlyPickupReminderStaleMessage(
      reviewed,
      makeLocker({
        lockerCode: 'QA-TU-02',
        allocatableCompartments: 1,
        forecastOccupancyPercent: 95,
        peakShortfallCompartments: 4,
        firstShortfallCompartments: 1,
        firstShortfallStart: '2026-12-02T23:00:00Z',
        firstShortfallLabel: 'Ngày mai, 06:00–09:00',
        peakShortfallLabel: 'Ngày mai, 16:00–21:00',
        forecastSnapshot: 'fixture-v1',
      }),
    ),
    null,
  );

  // Running-slot `now` tick (08:00 -> 08:05) with identical snapshot and counts must NOT lock
  const runningSlotSnap =
    'v1|cap=8|peak=2|peakSlot=2026-06-15T06:00:00+07:00|first=2|firstSlot=2026-06-15T06:00:00+07:00|deadline=none';
  const runningSlotReviewed = service.toReviewedEarlyPickupForecast(
    makeLocker({
      lockerCode: 'QA-TU-02',
      peakShortfallCompartments: 2,
      firstShortfallCompartments: 2,
      firstShortfallStart: '2026-06-15T08:00:00+07:00',
      firstShortfallLabel: '08:00–12:00 hôm nay',
      peakShortfallLabel: '08:00–12:00 hôm nay',
      forecastSnapshot: runningSlotSnap,
    }),
  );

  assert.equal(
    service.getEarlyPickupReminderStaleMessage(
      runningSlotReviewed,
      makeLocker({
        lockerCode: 'QA-TU-02',
        peakShortfallCompartments: 2,
        firstShortfallCompartments: 2,
        firstShortfallStart: '2026-06-15T08:05:00+07:00',
        firstShortfallLabel: '08:05–12:00 hôm nay',
        peakShortfallLabel: '08:05–12:00 hôm nay',
        forecastSnapshot: runningSlotSnap,
      }),
    ),
    null,
  );

  // Shift while locker stays at risk (shortfall 1 @ 06:00 ngày mai -> 3 @ 18:00 hôm nay) MUST lock with clear updated window
  const shiftedMsg = service.getEarlyPickupReminderStaleMessage(
    reviewed,
    makeLocker({
      lockerCode: 'QA-TU-02',
      peakShortfallCompartments: 4,
      firstShortfallCompartments: 3,
      firstShortfallStart: '2026-12-02T18:00:00+07:00',
      firstShortfallLabel: 'Hôm nay, 18:00–21:00',
      peakShortfallLabel: 'Ngày mai, 16:00–21:00',
      forecastSnapshot: 'fixture-v2',
    }),
  );

  assert.match(shiftedMsg, /QA-TU-02/);
  assert.match(shiftedMsg, /3 ngăn/);
  assert.match(shiftedMsg, /Hôm nay, 18:00–21:00/);
  assert.match(shiftedMsg, /Tải lại thông tin mới nhất|tải lại thông tin mới nhất/i);

  // Shift when forecastSnapshot is omitted on both sides still catches field drift
  const noSnapshotReviewed = service.toReviewedEarlyPickupForecast(
    makeLocker({
      lockerCode: 'QA-TU-02',
      peakShortfallCompartments: 4,
      firstShortfallCompartments: 1,
      firstShortfallStart: '2026-12-03T06:00:00+07:00',
      firstShortfallLabel: 'Ngày mai, 06:00–09:00',
      peakShortfallLabel: 'Ngày mai, 16:00–21:00',
      forecastSnapshot: null,
    }),
  );

  assert.match(
    service.getEarlyPickupReminderStaleMessage(
      noSnapshotReviewed,
      makeLocker({
        lockerCode: 'QA-TU-02',
        peakShortfallCompartments: 4,
        firstShortfallCompartments: 3,
        firstShortfallStart: '2026-12-02T18:00:00+07:00',
        firstShortfallLabel: 'Hôm nay, 18:00–21:00',
        peakShortfallLabel: 'Ngày mai, 16:00–21:00',
        forecastSnapshot: null,
      }),
    ),
    /Hôm nay, 18:00–21:00/,
  );

  // Cleared risk / missing locker / refreshError lock
  assert.match(
    service.getEarlyPickupReminderStaleMessage(reviewed, undefined),
    /không còn thiếu ngăn/,
  );
  assert.match(
    service.getEarlyPickupReminderStaleMessage(
      reviewed,
      makeLocker({ peakShortfallCompartments: 0 }),
    ),
    /không còn thiếu ngăn/,
  );
  assert.match(
    service.getEarlyPickupReminderStaleMessage(
      reviewed,
      initialLocker,
      'Mạng gián đoạn',
    ),
    /Không thể xác thực dự báo mới nhất/,
  );
});

test('mergeEarlyPickupReviewedForecast handles BE snapshots, legacy fixtures without snapshot, and refuses stale responses', () => {
  const { service } = harness();
  const v1Reviewed = service.toReviewedEarlyPickupForecast(
    makeLocker({
      lockerId: 'locker-qa-2',
      lockerCode: 'QA-TU-02',
      peakShortfallCompartments: 4,
      firstShortfallCompartments: 1,
      firstShortfallStart: '2026-12-03T06:00:00+07:00',
      firstShortfallLabel: 'Ngày mai, 06:00–09:00',
      peakShortfallLabel: 'Ngày mai, 16:00–21:00',
      forecastSnapshot: 'fixture-v1',
    }),
  );
  const v2Locker = makeLocker({
    lockerId: 'locker-qa-2',
    lockerCode: 'QA-TU-02',
    reason:
      'Bắt đầu thiếu 3 ngăn vào Hôm nay, 18:00–21:00. Thiếu nhiều nhất 4 ngăn vào Ngày mai, 16:00–21:00.',
    peakShortfallCompartments: 4,
    firstShortfallCompartments: 3,
    firstShortfallStart: '2026-12-02T18:00:00+07:00',
    firstShortfallLabel: 'Hôm nay, 18:00–21:00',
    peakShortfallLabel: 'Ngày mai, 16:00–21:00',
    forecastSnapshot: 'fixture-v2',
  });

  // 1) Legacy candidates response without optional snapshot/reason that matches v2Locker adopts v2 fields cleanly
  const legacyV2Response = {
    lockerId: 'locker-qa-2',
    lockerCode: 'QA-TU-02',
    allocatableCompartments: 0,
    peakShortfallCompartments: 4,
    firstShortfallLabel: 'Hôm nay, 18:00–21:00',
    firstShortfallStart: '2026-12-02T18:00:00+07:00',
    previewMessageTemplate: 'Preview v2',
    candidates: [],
  };
  const syncedLegacy = service.mergeEarlyPickupReviewedForecast(
    legacyV2Response,
    v1Reviewed,
    v2Locker,
  );

  assert.equal(syncedLegacy.forecastSnapshot, 'fixture-v2');
  assert.equal(syncedLegacy.firstShortfallCompartments, 3);
  assert.equal(
    service.getEarlyPickupReminderStaleMessage(syncedLegacy, v2Locker),
    null,
  );

  // 2) Stale v1 candidates response when dashboard is already v2 must NOT adopt v2 fields and must remain stale
  const staleV1Response = {
    lockerId: 'locker-qa-2',
    lockerCode: 'QA-TU-02',
    allocatableCompartments: 0,
    peakShortfallCompartments: 4,
    firstShortfallLabel: 'Ngày mai, 06:00–09:00',
    firstShortfallStart: '2026-12-03T06:00:00+07:00',
    previewMessageTemplate: 'Preview v1',
    candidates: [],
  };
  const staleMerged = service.mergeEarlyPickupReviewedForecast(
    staleV1Response,
    v1Reviewed,
    v2Locker,
  );

  assert.equal(staleMerged.firstShortfallLabel, 'Ngày mai, 06:00–09:00');
  assert.notEqual(
    service.getEarlyPickupReminderStaleMessage(staleMerged, v2Locker),
    null,
  );
});

test('sendEarlyPickupReminders includes expectedForecastSnapshot and shortfallWindowLabel in POST payload', async () => {
  const calls = [];
  const { service } = harness(async (url, options) => {
    calls.push({ url, options });
    return {
      lockerId: 'locker-qa-2',
      sentCount: 1,
      skippedCount: 0,
      executedAt: '2026-12-02T10:00:00Z',
    };
  });

  await service.sendEarlyPickupReminders('locker-qa-2', {
    residentUserIds: ['res-1'],
    shortfallWindowLabel: 'Hôm nay, 18:00–21:00',
    customNote: 'QA: lấy trước 18:00 hôm nay',
    expectedForecastSnapshot: 'fixture-v2',
  });

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    '/api/Admin/forecast/lockers/locker-qa-2/early-pickup-reminders',
  );
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    residentUserIds: ['res-1'],
    shortfallWindowLabel: 'Hôm nay, 18:00–21:00',
    customNote: 'QA: lấy trước 18:00 hôm nay',
    expectedForecastSnapshot: 'fixture-v2',
  });
});

test('EarlyPickupReminderModal and ForecastPanel wire stale-forecast reload and safe post-close focus recovery', () => {
  const modalSource = readFileSync(
    path.join(
      __dirname,
      '..',
      'src',
      'components',
      'admin',
      'dashboard',
      'early-pickup-reminder-modal.tsx',
    ),
    'utf8',
  );
  const panelSource = readFileSync(
    path.join(
      __dirname,
      '..',
      'src',
      'components',
      'admin',
      'dashboard',
      'forecast-panel.tsx',
    ),
    'utf8',
  );

  assert.match(modalSource, /getEarlyPickupReminderStaleMessage\(/);
  assert.match(modalSource, /Tải lại thông tin mới nhất/);
  assert.match(modalSource, /\[locker\.lockerId,\s*requestFocus\]/);
  assert.match(
    modalSource,
    /expectedForecastSnapshot:\s*reviewedForecast\.forecastSnapshot \?\? null/,
  );
  assert.doesNotMatch(
    modalSource,
    /handleSubmit[\s\S]*?setCustomNote\(''\)/,
  );

  assert.match(
    panelSource,
    /<EarlyPickupReminderModal[\s\S]*currentLocker=\{data\.atRiskLockers\.find\(/,
  );
  assert.match(panelSource, /forecastHeadingRef/);
  assert.match(panelSource, /tabIndex=\{-1\}/);
  assert.match(panelSource, /resolveCloseFocusTarget/);
  assert.match(panelSource, /setTriggerButtonRef/);
});

test('EarlyPickupReminderModal clears 409 conflict lock when reload confirms A matching dashboard even if A was previously rejected', () => {
  const modalSource = readFileSync(
    path.join(
      __dirname,
      '..',
      'src',
      'components',
      'admin',
      'dashboard',
      'early-pickup-reminder-modal.tsx',
    ),
    'utf8',
  );

  assert.doesNotMatch(modalSource, /rejectedForecastRef/);
  assert.doesNotMatch(modalSource, /unchangedFromRejected/);
  assert.match(
    modalSource,
    /const isConflict = error instanceof ApiError && error\.status === 409;[\s\S]*?setIsConflictLocked\(true\);[\s\S]*?onCompleted\(\);/,
  );
  assert.match(
    modalSource,
    /if \(isForecastReload\) \{[\s\S]*?setSelectedIds\(new Set\(\)\);[\s\S]*?getEarlyPickupReminderStaleMessage\([\s\S]*?nextReviewed,\s*liveCurrent,\s*liveRefreshError,[\s\S]*?else if \(stillStaleMessage !== null\)[\s\S]*?else \{[\s\S]*?setIsConflictLocked\(false\);[\s\S]*?setSubmitError\(null\);/,
  );
});
