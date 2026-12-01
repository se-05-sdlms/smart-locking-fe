const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

// Execute the actual TS modules with a stubbed API boundary. No HTTP, session or secrets.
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
    if (name === '@/services/api-client') return { ApiError, apiRequest: request };
    if (cache.has(name)) return cache.get(name).exports;
    assert.ok(['@/constants/incident', '@/services/incident-service'].includes(name));
    const filename = path.join(__dirname, '..', 'src', `${name.slice(2)}.ts`);
    const code = ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const module = { exports: {} };
    cache.set(name, module);
    new Function('require', 'module', 'exports', code)(load, module, module.exports);
    return module.exports;
  }
  return {
    service: load('@/services/incident-service'),
    constants: load('@/constants/incident'),
    ApiError,
  };
}

const listItemDto = (overrides = {}) => ({
  id: 'inc-1',
  type: 'Compartment',
  source: 2,
  status: 0,
  title: 'Ngăn A01 không mở được',
  lockerId: 'locker-1',
  lockerCode: 'LK-01',
  lockerAddress: 'Địa chỉ',
  parcelId: null,
  parcelCode: null,
  returnRequestId: null,
  returnCode: null,
  paymentTransactionId: null,
  assignedOperatorUserId: 'op-1',
  createdAt: '2026-10-14T08:00:00Z',
  updatedAt: '2026-10-14T08:00:00Z',
  ...overrides,
});

const actionDto = (id, createdAt, overrides = {}) => ({
  id,
  actionByUserId: 'u',
  actionByName: 'Nhân viên',
  actionType: 'NoteAdded',
  fromStatus: null,
  toStatus: null,
  notes: 'Ghi chú',
  createdAt,
  ...overrides,
});

const detailDto = (overrides = {}) => ({
  ...listItemDto(),
  description: 'Mô tả',
  evidenceUrl: null,
  lockerCompartmentId: null,
  lockerCompartmentCode: 'A01',
  assignedOperatorName: 'Nhân viên',
  resolutionSummary: null,
  escalatedAt: null,
  resolvedAt: null,
  actions: [
    actionDto('a1', '2026-10-14T08:00:00Z', { actionType: 'Created', toStatus: 0, notes: null }),
    actionDto('a2', '2026-10-14T09:00:00Z'),
  ],
  ...overrides,
});

// ---------------------------------------------------------------------------
// Enum mapping and labels
// ---------------------------------------------------------------------------

test('numeric statuses and sources map in backend enum order', () => {
  const { service } = harness();

  assert.deepEqual([0, 1, 2, 3].map(service.toIncidentStatus), ['Open', 'Investigating', 'Resolved', 'Escalated']);
  assert.deepEqual([0, 1, 2, 3].map(service.toIncidentSource), ['Resident', 'Shipper', 'Guest', 'System']);
});

test('string enum names are accepted and unknown values fall back to Unknown', () => {
  const { service } = harness();

  assert.equal(service.toIncidentStatus('Escalated'), 'Escalated');
  assert.equal(service.toIncidentSource('Guest'), 'Guest');
  for (const value of [4, -1, 'Closed', null]) {
    assert.equal(service.toIncidentStatus(value), 'Unknown');
    assert.equal(service.toIncidentSource(value), 'Unknown');
  }
});

test('transition names map back to backend numbers', () => {
  const { service } = harness();

  assert.equal(service.toIncidentStatusDto('Investigating'), 1);
  assert.equal(service.toIncidentStatusDto('Resolved'), 2);
  assert.equal(service.toIncidentStatusDto('Escalated'), 3);
});

test('incident types and action types are translated, unknown ones never leak English', () => {
  const { service } = harness();

  assert.equal(service.formatIncidentType('Compartment'), 'Ngăn tủ');
  assert.equal(service.formatIncidentType('Payment'), 'Thanh toán');
  assert.equal(service.formatIncidentType('Weird'), 'Không xác định');
  assert.equal(service.formatIncidentActionType('StatusChanged'), 'Đổi trạng thái');
  assert.equal(service.formatIncidentActionType('Created'), 'Tạo sự cố');
  assert.equal(service.formatIncidentActionType('Other'), 'Không xác định');
});

test('every backend incident type has a Vietnamese label', () => {
  const { constants } = harness();

  for (const type of ['Locker', 'Compartment', 'Parcel', 'Retrieval', 'Return', 'Payment', 'Other']) {
    assert.ok(constants.INCIDENT_TYPE_LABELS[type], type);
  }
});

// ---------------------------------------------------------------------------
// DTO -> view model
// ---------------------------------------------------------------------------

test('list item maps statuses and keeps related codes', () => {
  const { service } = harness();
  const item = service.mapIncidentListItem(listItemDto({ status: 1, parcelCode: 'P-1' }));

  assert.equal(item.status, 'Investigating');
  assert.equal(item.source, 'Guest');
  assert.equal(item.parcelCode, 'P-1');
});

test('detail timeline is newest first and maps action statuses', () => {
  const { service } = harness();
  const detail = service.mapIncidentDetail(detailDto());

  assert.deepEqual(detail.actions.map((action) => action.id), ['a2', 'a1']);
  assert.equal(detail.actions[1].toStatus, 'Open');
  assert.equal(detail.actions[0].toStatus, null);
  assert.equal(detail.lockerCompartmentCode, 'A01');
});

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

test('operator transitions follow IncidentService.IsValidTransition', () => {
  const { service } = harness();

  assert.deepEqual(service.getOperatorTransitions('Open'), ['Investigating', 'Escalated']);
  assert.deepEqual(service.getOperatorTransitions('Investigating'), ['Resolved', 'Escalated']);
});

test('escalated and resolved incidents offer no operator transition', () => {
  const { service } = harness();

  assert.deepEqual(service.getOperatorTransitions('Escalated'), []);
  assert.deepEqual(service.getOperatorTransitions('Resolved'), []);
  assert.deepEqual(service.getOperatorTransitions('Unknown'), []);
});

test('admin transitions allow investigating/resolving and never escalating', () => {
  const { service } = harness();

  assert.deepEqual(service.getAllowedTransitions('Open', 'Administrator'), ['Investigating']);
  assert.deepEqual(service.getAllowedTransitions('Investigating', 'Administrator'), ['Resolved']);
  assert.deepEqual(service.getAllowedTransitions('Escalated', 'Administrator'), ['Investigating', 'Resolved']);
  assert.deepEqual(service.getAllowedTransitions('Resolved', 'Administrator'), []);
});

test('actions can be added until the incident is resolved', () => {
  const { service } = harness();

  assert.equal(service.canAddIncidentAction('Open'), true);
  assert.equal(service.canAddIncidentAction('Investigating'), true);
  assert.equal(service.canAddIncidentAction('Escalated'), true);
  assert.equal(service.canAddIncidentAction('Resolved'), false);
  assert.equal(service.canAddIncidentAction('Unknown'), false);
});

test('text validation enforces required content and the 4000 character limit', () => {
  const { service } = harness();

  assert.equal(service.validateIncidentText('   ', true), 'Vui lòng nhập nội dung.');
  assert.equal(service.validateIncidentText('', false), undefined);
  assert.equal(service.validateIncidentText('a'.repeat(4000), true), undefined);
  assert.equal(service.validateIncidentText('a'.repeat(4001), false), 'Nội dung không được vượt quá 4000 ký tự.');
});

test('resolving sends resolutionSummary, other transitions send notes', () => {
  const { service } = harness();

  assert.deepEqual(service.buildIncidentStatusRequest('Resolved', '  Đã thay lò xo cửa  '), {
    status: 2,
    notes: null,
    resolutionSummary: 'Đã thay lò xo cửa',
  });
  assert.deepEqual(service.buildIncidentStatusRequest('Escalated', 'Cần thay bo mạch'), {
    status: 3,
    notes: 'Cần thay bo mạch',
    resolutionSummary: null,
  });
  assert.deepEqual(service.buildIncidentStatusRequest('Investigating', '   '), {
    status: 1,
    notes: null,
    resolutionSummary: null,
  });
});

// ---------------------------------------------------------------------------
// API contract
// ---------------------------------------------------------------------------

test('list calls /api/operator/incidents without a filter for "all"', async () => {
  const calls = [];
  const { service } = harness(async (url) => {
    calls.push(url);
    return [listItemDto()];
  });

  const result = await service.listOperatorIncidents('all');

  assert.equal(calls[0], '/api/operator/incidents');
  assert.equal(result[0].status, 'Open');
});

test('list passes the status filter by enum name', async () => {
  const calls = [];
  const { service } = harness(async (url) => {
    calls.push(url);
    return [];
  });

  await service.listOperatorIncidents('Investigating');

  assert.equal(calls[0], '/api/operator/incidents?status=Investigating');
});

test('detail is read from /api/incidents/{id}', async () => {
  const calls = [];
  const { service } = harness(async (url) => {
    calls.push(url);
    return detailDto();
  });

  await service.getIncidentDetail('inc 1');

  assert.equal(calls[0], '/api/incidents/inc%201');
});

test('adding an action POSTs trimmed notes', async () => {
  const calls = [];
  const { service } = harness(async (url, options) => {
    calls.push({ url, options });
    return detailDto();
  });

  await service.addIncidentAction('inc-1', '  Đã kiểm tra tại chỗ  ');

  assert.equal(calls[0].url, '/api/operator/incidents/inc-1/actions');
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].options.body), { notes: 'Đã kiểm tra tại chỗ' });
});

test('status change PATCHes the numeric status with the right text field', async () => {
  const calls = [];
  const { service } = harness(async (url, options) => {
    calls.push({ url, options });
    return detailDto({ status: 2 });
  });

  const result = await service.updateIncidentStatus('inc-1', 'Resolved', 'Đã xử lý xong');

  assert.equal(calls[0].url, '/api/operator/incidents/inc-1/status');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    status: 2,
    notes: null,
    resolutionSummary: 'Đã xử lý xong',
  });
  assert.equal(result.status, 'Resolved');
});

// ---------------------------------------------------------------------------
// Vietnamese error messages
// ---------------------------------------------------------------------------

test('load errors are Vietnamese', () => {
  const { service, ApiError } = harness();
  const message = (status) => service.getIncidentLoadErrorMessage(new ApiError(status, 'raw'));

  assert.equal(message(403), 'Sự cố này không thuộc tủ bạn được phân công.');
  assert.match(message(404), /Không tìm thấy sự cố/);
  assert.match(message(0), /Không thể kết nối/);
  assert.match(message(500), /Máy chủ đang gặp sự cố/);
  assert.equal(service.getIncidentLoadErrorMessage(new Error('x')), 'Không thể tải dữ liệu sự cố. Vui lòng thử lại.');
});

test('mutation errors explain 400 and 409 from the backend', () => {
  const { service, ApiError } = harness();
  const message = (status) => service.getIncidentMutationErrorMessage(new ApiError(status, 'Resolved incidents cannot receive new actions.'));

  assert.match(message(400), /kết quả xử lý hoặc lý do chuyển cấp/);
  assert.match(message(409), /Trạng thái sự cố đã thay đổi/);
  assert.match(message(429), /quá nhanh/);
  assert.equal(service.getIncidentMutationErrorMessage(undefined), 'Không thể cập nhật sự cố. Vui lòng thử lại.');
});

// ---------------------------------------------------------------------------
// Dispatch queue & workflow mappers
// ---------------------------------------------------------------------------

test('maps workflowStage, priority, and activeDispatch cleanly with defaults', () => {
  const { service } = harness();
  const item = service.mapIncidentListItem(listItemDto({
    referenceCode: 'INC-1234ABCD',
    priority: 'Critical',
    workflowStage: 4,
    requiresSiteVisit: true,
    activeDispatch: {
      id: 'disp-1',
      status: 1,
      operatorUserId: 'op-1',
      operatorName: 'Nhân viên A',
      estimatedMinutes: 15,
      estimatedArrivalAt: '2026-11-28T10:00:00Z',
      departedAt: '2026-11-28T09:45:00Z',
      arrivedAt: null,
      affectedIncidentCount: 2,
    },
  }));

  assert.equal(item.referenceCode, 'INC-1234ABCD');
  assert.equal(item.priority, 'Critical');
  assert.equal(item.workflowStage, 'OperatorEnRoute');
  assert.equal(item.activeDispatch?.status, 'EnRoute');
  assert.equal(item.activeDispatch?.affectedIncidentCount, 2);
});

test('departLockerDispatch POSTs estimatedMinutes and notes', async () => {
  const calls = [];
  const { service } = harness(async (url, options) => {
    calls.push({ url, options });
    return {
      id: 'disp-1',
      lockerId: 'locker-1',
      lockerCode: 'LK-01',
      lockerAddress: 'Sảnh A',
      lockerConnectionStatus: 0,
      lockerOperationalStatus: 0,
      status: 1,
      operatorUserId: 'op-1',
      operatorName: 'Hùng',
      estimatedMinutes: 15,
      estimatedArrivalAt: '2026-11-28T10:00:00Z',
      departedAt: '2026-11-28T09:45:00Z',
      arrivedAt: null,
      completedAt: null,
      notes: 'Đang ra tủ',
      highestPriority: 'High',
      earliestDueAt: '2026-11-28T10:15:00Z',
      isOverdue: false,
      openIncidentCount: 2,
      affectedResidentCount: 2,
      createdAt: '2026-11-28T09:40:00Z',
      updatedAt: '2026-11-28T09:45:00Z',
      incidents: [],
    };
  });

  const result = await service.departLockerDispatch('disp-1', 15, '  Đang ra tủ  ');
  assert.equal(calls[0].url, '/api/operator/dispatches/disp-1/depart');
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    estimatedMinutes: 15,
    notes: 'Đang ra tủ',
    idempotencyKey: null,
  });
  assert.equal(result.status, 'EnRoute');
  assert.equal(result.isLockerOnline, true);
});

test('startIncidentSiteVisit POSTs /start-site-visit with idempotencyKey and maps IncidentDetail', async () => {
  const calls = [];
  const { service } = harness(async (url, options) => {
    calls.push({ url, options });
    return detailDto({
      status: 1,
      workflowStage: 4,
      requiresSiteVisit: true,
      activeDispatch: {
        id: 'disp-1',
        status: 1,
        operatorUserId: 'op-1',
        operatorName: 'Hùng',
        estimatedMinutes: 20,
        estimatedArrivalAt: '2026-11-28T10:05:00Z',
        departedAt: '2026-11-28T09:45:00Z',
        arrivedAt: null,
        affectedIncidentCount: 1,
      },
    });
  });

  const started = await service.startIncidentSiteVisit('inc-1', 20, '  Xuất phát ngay  ', 'idem-start-1');
  assert.equal(calls[0].url, '/api/operator/incidents/inc-1/start-site-visit');
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    estimatedMinutes: 20,
    notes: 'Xuất phát ngay',
    idempotencyKey: 'idem-start-1',
  });
  assert.equal(started.workflowStage, 'OperatorEnRoute');
  assert.equal(started.activeDispatch?.status, 'EnRoute');
});

test('assignLockerDispatch PATCHes expectedVersion and expectedOperatorUserId', async () => {
  const calls = [];
  const { service } = harness(async (url, options) => {
    calls.push({ url, options });
    return {
      id: 'disp-1',
      lockerId: 'locker-1',
      lockerCode: 'LK-01',
      lockerAddress: 'Sảnh A',
      lockerConnectionStatus: 0,
      lockerOperationalStatus: 0,
      status: 0,
      operatorUserId: 'op-1',
      operatorName: 'Hùng',
      estimatedMinutes: null,
      estimatedArrivalAt: null,
      departedAt: null,
      arrivedAt: null,
      completedAt: null,
      notes: null,
      highestPriority: 'High',
      earliestDueAt: null,
      isOverdue: false,
      openIncidentCount: 1,
      affectedResidentCount: 1,
      createdAt: '2026-11-28T09:40:00Z',
      updatedAt: '2026-11-28T09:45:00Z',
      incidents: [],
      version: 2,
    };
  });

  const updated = await service.assignLockerDispatch('disp-1', 'op-1', null, 1, 'Giao ca sáng');
  assert.equal(calls[0].url, '/api/operator/dispatches/disp-1/assign');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    operatorUserId: 'op-1',
    expectedOperatorUserId: null,
    expectedVersion: 1,
    notes: 'Giao ca sáng',
  });
  assert.equal(updated.version, 2);
});

test('completeLockerDispatch sends resolutionSummary without bulk resolve flag', async () => {
  const calls = [];
  const { service } = harness(async (url, options) => {
    calls.push({ url, options });
    return {
      id: 'disp-1',
      lockerId: 'locker-1',
      lockerCode: 'LK-01',
      lockerAddress: 'Sảnh A',
      lockerConnectionStatus: 0,
      lockerOperationalStatus: 0,
      status: 3,
      operatorUserId: 'op-1',
      operatorName: 'Hùng',
      estimatedMinutes: 15,
      estimatedArrivalAt: null,
      departedAt: null,
      arrivedAt: null,
      completedAt: '2026-11-28T10:00:00Z',
      notes: 'Xong',
      highestPriority: 'High',
      earliestDueAt: null,
      isOverdue: false,
      openIncidentCount: 0,
      affectedResidentCount: 1,
      createdAt: '2026-11-28T09:40:00Z',
      updatedAt: '2026-11-28T10:00:00Z',
      incidents: [],
    };
  });

  await service.completeLockerDispatch('disp-1', 'Xong');
  assert.equal(calls[0].url, '/api/operator/dispatches/disp-1/complete');
  assert.deepEqual(JSON.parse(calls[0].options.body), { resolutionSummary: 'Xong' });
});

test('mapIncidentDetail preserves reporterName, nextActionLabel, and allowedActions', () => {
  const { service } = harness();
  const detail = service.mapIncidentDetail(detailDto({
    reporterName: 'Nguyễn Văn A',
    reporterPhone: '0901234567',
    nextActionLabel: 'Chờ Admin giao chuyến đến tủ.',
    allowedActions: ['add_note', 'assign_dispatch'],
  }));
  assert.equal(detail.reporterName, 'Nguyễn Văn A');
  assert.equal(detail.reporterPhone, '0901234567');
  assert.equal(detail.nextActionLabel, 'Chờ Admin giao chuyến đến tủ.');
  assert.deepEqual(detail.allowedActions, ['add_note', 'assign_dispatch']);
});

test('departLockerDispatch keeps estimatedMinutes null when omitted', async () => {
  const calls = [];
  const { service } = harness(async (url, options) => {
    calls.push({ url, options });
    return {
      id: 'disp-1',
      lockerId: 'locker-1',
      lockerCode: 'LK-01',
      lockerAddress: 'Sảnh A',
      lockerConnectionStatus: 0,
      lockerOperationalStatus: 0,
      status: 1,
      operatorUserId: 'op-1',
      operatorName: 'Hùng',
      estimatedMinutes: null,
      estimatedArrivalAt: null,
      departedAt: '2026-11-28T09:45:00Z',
      arrivedAt: null,
      completedAt: null,
      notes: 'Đi ngay',
      highestPriority: 'High',
      earliestDueAt: null,
      isOverdue: false,
      openIncidentCount: 1,
      affectedResidentCount: 1,
      createdAt: '2026-11-28T09:40:00Z',
      updatedAt: '2026-11-28T09:45:00Z',
      incidents: [],
    };
  });

  const result = await service.departLockerDispatch('disp-1', null, 'Đi ngay');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    estimatedMinutes: null,
    notes: 'Đi ngay',
    idempotencyKey: null,
  });
  assert.equal(result.estimatedMinutes, null);
  assert.equal(result.estimatedArrivalAt, null);
});

test('mapIncidentDetail distinguishes explicit empty allowedActions from omitted field', () => {
  const { service } = harness();
  const denied = service.mapIncidentDetail(detailDto({ allowedActions: [] }));
  const legacy = service.mapIncidentDetail(detailDto());
  assert.deepEqual(denied.allowedActions, []);
  assert.equal(legacy.allowedActions, null);
});

test('updateLockerDispatchEta PATCHes /eta and preserves null ETA when omitted', async () => {
  const calls = [];
  const { service, constants } = harness(async (url, options) => {
    calls.push({ url, options });
    return {
      id: 'disp-1',
      lockerId: 'locker-1',
      lockerCode: 'LK-01',
      lockerAddress: 'Sảnh A',
      lockerConnectionStatus: 0,
      lockerOperationalStatus: 0,
      status: 1,
      operatorUserId: 'op-1',
      operatorName: 'Hùng',
      estimatedMinutes: 30,
      estimatedArrivalAt: '2026-11-28T10:30:00Z',
      departedAt: '2026-11-28T09:45:00Z',
      arrivedAt: null,
      completedAt: null,
      notes: 'Kẹt xe',
      highestPriority: 'High',
      earliestDueAt: null,
      isOverdue: false,
      openIncidentCount: 2,
      affectedResidentCount: 2,
      createdAt: '2026-11-28T09:40:00Z',
      updatedAt: '2026-11-28T10:00:00Z',
      incidents: [],
    };
  });

  const updated = await service.updateLockerDispatchEta('disp-1', 30, '  Kẹt xe  ', 'idem-eta-1');
  assert.equal(calls[0].url, '/api/operator/dispatches/disp-1/eta');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    estimatedMinutes: 30,
    notes: 'Kẹt xe',
    idempotencyKey: 'idem-eta-1',
  });
  assert.equal(updated.estimatedMinutes, 30);
  assert.equal(updated.estimatedArrivalAt, '2026-11-28T10:30:00Z');
  assert.equal(constants.INCIDENT_ACTION_TYPE_LABELS.DispatchEtaUpdated, 'Cập nhật thời gian dự kiến đến');

  await service.updateLockerDispatchEta('disp-1', null);
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    estimatedMinutes: null,
    notes: null,
    idempotencyKey: null,
  });
});

// ---------------------------------------------------------------------------
// Behavioral UI harness for OperatorIncidentsPage & shared Departure/ETA dialog
// ---------------------------------------------------------------------------

function mountIncidentsPage({ role = 'LockerOperator', userId = 'op-1', request, signalr = null, initialSearch = '' }) {
  const vm = require('node:vm');
  const componentSlots = new Map();
  const effects = [];
  let activeSlots = [];
  let cursor = 0;
  let tree = null;
  let queued = false;
  let mounted = true;
  const toasts = [];
  const navigations = [];

  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const schedule = () => {
    if (!mounted || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (mounted) render();
    });
  };
  const react = {
    useState(initial) {
      const i = cursor++;
      activeSlots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      const slot = activeSlots[i];
      return [
        slot.value,
        (next) => {
          const val = typeof next === 'function' ? next(slot.value) : next;
          if (!Object.is(val, slot.value)) {
            slot.value = val;
            schedule();
          }
        },
      ];
    },
    useRef(initial) {
      const i = cursor++;
      activeSlots[i] ??= { current: initial };
      return activeSlots[i];
    },
    useCallback(fn, deps) {
      const i = cursor++;
      if (!same(activeSlots[i]?.deps, deps)) activeSlots[i] = { deps, value: fn };
      return activeSlots[i].value;
    },
    useMemo(fn, deps) {
      const i = cursor++;
      if (!same(activeSlots[i]?.deps, deps)) activeSlots[i] = { deps, value: fn() };
      return activeSlots[i].value;
    },
    useEffect(fn, deps) {
      const i = cursor++;
      if (same(activeSlots[i]?.deps, deps)) return;
      const prev = activeSlots[i];
      const slot = { deps };
      activeSlots[i] = slot;
      effects.push(() => {
        prev?.cleanup?.();
        slot.cleanup = fn();
      });
    },
  };

  let componentCounter = 0;
  let currentPath = 'root';
  const renderComponent = (fn, props) => {
    const name = fn.name || `anon_${componentCounter++}`;
    const key = `${currentPath}>${name}`;
    if (!componentSlots.has(key)) componentSlots.set(key, []);
    const prevSlots = activeSlots;
    const prevCursor = cursor;
    const prevPath = currentPath;
    activeSlots = componentSlots.get(key);
    cursor = 0;
    currentPath = key;
    try {
      return fn(props ?? {});
    } finally {
      activeSlots = prevSlots;
      cursor = prevCursor;
      currentPath = prevPath;
    }
  };
  const tag = (type, props) => {
    if (typeof type === 'function' && !type.isMockUi) {
      return renderComponent(type, props);
    }
    return { type, props: props ?? {} };
  };
  const uiComp = (name) => Object.assign(() => null, { isMockUi: true, displayName: name });
  const compound = (name, subs = []) => {
    const fn = uiComp(name);
    for (const sub of subs) fn[sub] = uiComp(`${name}.${sub}`);
    return fn;
  };
  const heroui = {
    Alert: compound('Alert', ['Indicator', 'Content', 'Title', 'Description']),
    AlertDialog: compound('AlertDialog', ['Backdrop', 'Container', 'Dialog', 'Header', 'Heading', 'Body', 'Footer', 'Icon']),
    Button: uiComp('Button'),
    Card: compound('Card', ['Content']),
    Checkbox: uiComp('Checkbox'),
    Chip: uiComp('Chip'),
    Description: uiComp('Description'),
    Drawer: compound('Drawer', ['Backdrop', 'Content', 'Dialog', 'CloseTrigger', 'Header', 'Heading', 'Body']),
    FieldError: uiComp('FieldError'),
    Label: uiComp('Label'),
    ListBox: compound('ListBox', ['Item']),
    SearchField: compound('SearchField', ['Group', 'SearchIcon', 'Input', 'ClearButton']),
    Select: compound('Select', ['Trigger', 'Value', 'Indicator', 'Popover']),
    Separator: uiComp('Separator'),
    Skeleton: uiComp('Skeleton'),
    Table: compound('Table', ['ScrollContainer', 'Content', 'Header', 'Column', 'Body', 'Row', 'Cell']),
    Tabs: compound('Tabs', ['ListContainer', 'List', 'Tab', 'Indicator']),
    TextArea: uiComp('TextArea'),
    TextField: uiComp('TextField'),
    Typography: uiComp('Typography'),
    toast: {
      success(title, opts) {
        toasts.push({ kind: 'success', title, opts });
      },
    },
  };

  class ApiError extends Error {
    constructor(status, message = '', code, errors) {
      super(message);
      this.status = status;
      this.code = code;
      this.errors = errors;
    }
  }

  const cache = new Map();
  let searchParams = new URLSearchParams(initialSearch);
  function compile(filePath) {
    if (cache.has(filePath)) return cache.get(filePath).exports;
    const mod = { exports: {} };
    cache.set(filePath, mod);
    const code = ts.transpileModule(readFileSync(filePath, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    vm.runInNewContext(code, {
      module: mod,
      exports: mod.exports,
      Error,
      URLSearchParams,
      AbortController,
      Date,
      Intl,
      JSON,
      crypto: globalThis.crypto,
      setTimeout,
      clearTimeout,
      globalThis: { setTimeout, clearTimeout },
      require(id) {
        if (id === 'react') return react;
        if (id === 'react/jsx-runtime') return { jsx: tag, jsxs: tag, Fragment: 'Fragment' };
        if (id === 'react-router-dom') {
          return {
            useNavigate: () => (href) => navigations.push(href),
            useSearchParams: () => [
              searchParams,
              (updater) => {
                searchParams = typeof updater === 'function' ? updater(searchParams) : updater;
              },
            ],
          };
        }
        if (id === '@heroui/react') return heroui;
        if (id.startsWith('@gravity-ui/icons/')) return uiComp(id);
        if (id === '@/auth/auth-context') return { useAuth: () => ({ user: { id: userId, role } }) };
        if (id === '@/services/api-client') return { ApiError, apiRequest: request };
        if (id === '@/hooks/use-operations-realtime') {
          return signalr
            ? compile(path.join(__dirname, '../src/hooks/use-operations-realtime.ts'))
            : { useOperationsRealtime: () => {} };
        }
        if (id === '@microsoft/signalr' && signalr) return signalr;
        if (id === '@/auth/auth-storage') return { readAuthSession: () => ({ accessToken: 'test-token' }) };
        if (id === '@/config/api') return { getApiUrl: (p) => p };
        if (id === '@/services/locker-realtime-events') {
          return compile(path.join(__dirname, '../src/services/locker-realtime-events.ts'));
        }
        if (id === '@/services/maintenance-service') return { maintenanceFormHref: () => '/maintenance/new' };
        if (id === '@/services/operator-locker-service') return { getLockerDetail: async () => ({ compartments: [] }) };
        if (id === './emergency-unlock-dialog') return { EmergencyUnlockDialog: uiComp('EmergencyUnlockDialog') };
        if (id === '@/constants/incident') return compile(path.join(__dirname, '../src/constants/incident.ts'));
        if (id === '@/services/incident-service') return compile(path.join(__dirname, '../src/services/incident-service.ts'));
        if (id === '@/hooks/use-async-resource') return compile(path.join(__dirname, '../src/hooks/use-async-resource.ts'));
        if (id === './dispatch-departure-dialog') return compile(path.join(__dirname, '../src/pages/operator/dispatch-departure-dialog.tsx'));
        if (id === './incident-detail-drawer') return compile(path.join(__dirname, '../src/pages/operator/incident-detail-drawer.tsx'));
        throw new Error(`Unexpected import ${id}`);
      },
    });
    return mod.exports;
  }

  const pageMod = compile(path.join(__dirname, '../src/pages/operator/incidents.tsx'));
  function render() {
    componentCounter = 0;
    tree = renderComponent(pageMod.default, {});
    while (effects.length) effects.shift()();
  }
  function nodes(val, acc = []) {
    if (Array.isArray(val)) val.forEach((c) => nodes(c, acc));
    else if (val && typeof val === 'object') {
      acc.push(val);
      nodes(val.props?.children, acc);
    }
    return acc;
  }
  const text = (val) =>
    typeof val === 'string' || typeof val === 'number'
      ? String(val)
      : Array.isArray(val)
        ? val.map(text).join('')
        : val
          ? text(val.props?.children)
          : '';

  render();
  return {
    toasts,
    ApiError,
    find: (displayName) => nodes(tree).filter((n) => n.type?.displayName === displayName),
    button: (label) => nodes(tree).find((n) => (n.type === 'button' || n.type?.displayName === 'Button') && text(n).includes(label)),
    buttonExact: (label) => nodes(tree).find((n) => n.type?.displayName === 'Button' && text(n).trim() === label),
    buttons: (label) => nodes(tree).filter((n) => (n.type === 'button' || n.type?.displayName === 'Button') && text(n).includes(label)),
    openDialogButton: (label) => {
      const openBackdrop = nodes(tree).find((n) => n.type?.displayName === 'AlertDialog.Backdrop' && n.props?.isOpen === true);
      if (!openBackdrop) return undefined;
      return nodes(openBackdrop).find((n) => n.type?.displayName === 'Button' && text(n).includes(label));
    },
    openDialogButtons: (label) => {
      const openBackdrop = nodes(tree).find((n) => n.type?.displayName === 'AlertDialog.Backdrop' && n.props?.isOpen === true);
      if (!openBackdrop) return [];
      return nodes(openBackdrop).filter((n) => n.type?.displayName === 'Button' && text(n).includes(label));
    },
    text: () => text(tree),
    async flush() {
      for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r));
    },
    unmount() {
      mounted = false;
      for (const bucket of componentSlots.values()) {
        bucket.forEach((s) => s?.cleanup?.());
      }
    },
  };
}

test('operator page renders 3 tabs, keeps drawer open & switches to Đang xử lý on acknowledge, preserves tab on failure or other actions', async (t) => {
  const apiCalls = [];
  let failNextTransition = false;
  let openList = [
    listItemDto({ id: 'inc-open-1', referenceCode: 'INC-1001', status: 0, title: 'Ngăn A01 kẹt', assignedOperatorUserId: null }),
  ];
  let investigatingList = [];
  const detailBase = detailDto({
    id: 'inc-open-1',
    referenceCode: 'INC-1001',
    status: 0,
    workflowStage: 0,
    title: 'Ngăn A01 kẹt',
    assignedOperatorUserId: null,
    assignedOperatorName: null,
    allowedActions: ['add_note', 'acknowledge', 'escalate', 'request_site_visit'],
  });

  const h = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    request: async (url, options = {}) => {
      apiCalls.push({ url, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : null });
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 1, open: openList.length, investigating: investigatingList.length, queuedForSiteVisit: 0, enRoute: 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents?awaitingAcknowledgement=true')) return openList;
      if (url.startsWith('/api/operator/incidents?status=Investigating')) return investigatingList;
      if (url.startsWith('/api/operator/dispatches')) return [];
      if (url === '/api/incidents/inc-open-1') return detailBase;
      if (url === '/api/operator/incidents/inc-open-1/status') {
        if (failNextTransition) throw new h.ApiError(409, 'Conflict');
        openList = [];
        investigatingList = [
          listItemDto({ id: 'inc-open-1', referenceCode: 'INC-1001', status: 1, workflowStage: 1, title: 'Ngăn A01 kẹt', assignedOperatorUserId: null }),
        ];
        return {
          ...detailBase,
          status: 1,
          workflowStage: 1,
          allowedActions: ['add_note', 'resolve', 'escalate', 'request_site_visit'],
        };
      }
      if (url === '/api/operator/incidents/inc-open-1/actions') {
        return { ...detailBase, status: 1, workflowStage: 1, allowedActions: ['add_note', 'resolve', 'escalate'] };
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  const tabs = h.find('Tabs.Tab');
  assert.deepEqual(tabs.map((tab) => tab.props.id), ['open', 'investigating', 'dispatch']);
  assert.equal(h.find('Tabs')[0].props.selectedKey, 'open');
  assert.ok(apiCalls.some((c) => c.url === '/api/operator/incidents?awaitingAcknowledgement=true'));
  assert.equal(apiCalls.some((c) => c.url.includes('assignedOperatorUserId')), false);

  // Filter by INC keyword and open drawer
  h.find('SearchField')[0].props.onChange('INC-1001');
  await h.flush();
  h.button('Chi tiết').props.onPress();
  await h.flush();
  assert.equal(h.find('Drawer')[0].props.isOpen, true);

  // Failing acknowledge keeps current tab 'open' and reports error
  failNextTransition = true;
  h.buttonExact('Tiếp nhận xử lý').props.onPress();
  await h.flush();
  h.buttonExact('Tiếp nhận').props.onPress();
  await h.flush();
  assert.equal(h.find('Tabs')[0].props.selectedKey, 'open');
  assert.equal(h.find('Drawer')[0].props.isOpen, true);

  // Successful acknowledge keeps drawer open, switches tab to 'investigating', refreshes investigating list with INC-1001 still visible
  failNextTransition = false;
  h.buttonExact('Tiếp nhận').props.onPress();
  await h.flush();
  assert.equal(h.find('Tabs')[0].props.selectedKey, 'investigating');
  assert.equal(h.find('Drawer')[0].props.isOpen, true);
  assert.ok(apiCalls.some((c) => c.url === '/api/operator/incidents?status=Investigating'));
  assert.ok(h.text().includes('INC-1001'));

  // Other action (adding note) does NOT switch tab
  h.find('Tabs')[0].props.onSelectionChange('open');
  await h.flush();
  h.find('TextField').find((tf) => tf.props.value !== undefined && tf.props.maxLength === 4000)?.props.onChange('Đã gọi kiểm tra');
  await h.flush();
  h.buttonExact('Lưu hành động').props.onPress();
  await h.flush();
  assert.equal(h.find('Tabs')[0].props.selectedKey, 'open');
});

test('Admin notification deep link opens the incident drawer even when the incident is absent from the current list', async (t) => {
  const detail = detailDto({ id: 'inc-bell', title: 'Phiếu mở từ chuông Admin', status: 3 });
  const h = mountIncidentsPage({
    role: 'Administrator',
    userId: 'admin-1',
    initialSearch: '?incident=inc-bell',
    request: async (url) => {
      if (url === '/api/incidents/inc-bell') return detail;
      if (url === '/api/operator/incidents/summary') {
        return {
          total: 0, open: 0, investigating: 0, queuedForSiteVisit: 0,
          enRoute: 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0,
        };
      }
      return [];
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  assert.equal(h.find('Tabs')[0].props.selectedKey, 'incidents');
  assert.equal(h.find('Drawer')[0].props.isOpen, true);
  assert.match(h.text(), /Phiếu mở từ chuông Admin/);
});

test('operator claims an SLA escalation from Cần tiếp nhận and moves to Đang xử lý', async (t) => {
  let accepted = false;
  const detail = detailDto({
    id: 'inc-sla-1',
    status: 3,
    referenceCode: 'INC-SLA-1',
    title: 'Sự cố tự chuyển cấp',
    slaEscalationId: 'sla-action-1',
    allowedActions: ['acknowledge'],
  });
  const acceptedDetail = { ...detail, status: 1, slaEscalationId: null, allowedActions: ['add_note', 'resolve'] };
  const h = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    request: async (url, options = {}) => {
      if (url === '/api/operator/incidents/summary') {
        return {
          total: 1, open: 0, awaitingAcknowledgement: accepted ? 0 : 1,
          investigating: accepted ? 1 : 0, queuedForSiteVisit: 0,
          enRoute: 0, onSite: 0, escalated: accepted ? 0 : 1, resolved: 0, overdue: 1,
        };
      }
      if (url === '/api/operator/incidents?awaitingAcknowledgement=true') return accepted ? [] : [detail];
      if (url === '/api/operator/incidents?status=Investigating') return accepted ? [acceptedDetail] : [];
      if (url === '/api/operator/dispatches') return [];
      if (url === '/api/incidents/inc-sla-1') return accepted ? acceptedDetail : detail;
      if (url === '/api/operator/incidents/inc-sla-1/status') {
        assert.equal(options.method, 'PATCH');
        assert.deepEqual(JSON.parse(options.body), {
          status: 1, notes: null, resolutionSummary: null, expectedSlaEscalationId: 'sla-action-1',
        });
        accepted = true;
        return acceptedDetail;
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();
  assert.match(h.text(), /Cần tiếp nhận \(1\)/);
  h.button('Chi tiết').props.onPress();
  await h.flush();
  assert.match(h.text(), /Hãy chọn Tiếp nhận xử lý trước khi ghi hành động hoặc giải quyết sự cố/);
  assert.doesNotMatch(h.text(), /nhân viên vận hành không thể ghi thêm hành động/);
  h.buttonExact('Tiếp nhận xử lý').props.onPress();
  await h.flush();
  h.buttonExact('Tiếp nhận').props.onPress();
  await h.flush();
  assert.equal(h.find('Tabs')[0].props.selectedKey, 'investigating');
  assert.match(h.text(), /Cần tiếp nhận \(0\)/);
  assert.match(h.text(), /Đang xử lý \(1\)/);
  assert.ok(h.buttonExact('Đánh dấu đã giải quyết'));
  assert.ok(h.buttonExact('Lưu hành động'));
  assert.doesNotMatch(h.text(), /Hãy chọn Tiếp nhận xử lý trước khi/);
});

test('both dispatch queue and detail drawer share the departure/ETA dialog and use server-computed ETA', async (t) => {
  const calls = [];
  let dispatchStatus = 0;
  let serverArrival = null;
  let serverMinutes = null;
  let failEtaUpdate = false;

  const makeDispatchQueueItem = () => ({
    id: 'disp-1',
    lockerId: 'locker-1',
    lockerCode: 'LK-01',
    lockerAddress: 'Sảnh A',
    lockerConnectionStatus: 0,
    lockerOperationalStatus: 0,
    status: dispatchStatus,
    operatorUserId: 'op-1',
    operatorName: 'Hùng',
    estimatedMinutes: serverMinutes,
    estimatedArrivalAt: serverArrival,
    departedAt: dispatchStatus >= 1 ? '2026-11-28T09:00:00Z' : null,
    arrivedAt: null,
    completedAt: null,
    notes: null,
    highestPriority: 'High',
    earliestDueAt: null,
    isOverdue: false,
    openIncidentCount: 1,
    affectedResidentCount: 1,
    createdAt: '2026-11-28T08:50:00Z',
    updatedAt: '2026-11-28T09:00:00Z',
    incidents: [
      { id: 'inc-1', referenceCode: 'INC-2001', type: 'Locker', category: 'LockerMalfunction', priority: 'High', status: 1, workflowStage: dispatchStatus === 0 ? 3 : 4, source: 0, title: 'Tủ mất nguồn', compartmentCode: null, createdAt: '2026-11-28T08:50:00Z', dueAt: null, isOverdue: false },
    ],
  });

  const makeIncidentDetail = () => detailDto({
    id: 'inc-1',
    referenceCode: 'INC-2001',
    status: 1,
    workflowStage: dispatchStatus === 0 ? 3 : 4,
    requiresSiteVisit: true,
    activeDispatch: {
      id: 'disp-1',
      status: dispatchStatus,
      operatorUserId: 'op-1',
      operatorName: 'Hùng',
      estimatedMinutes: serverMinutes,
      estimatedArrivalAt: serverArrival,
      departedAt: dispatchStatus >= 1 ? '2026-11-28T09:00:00Z' : null,
      arrivedAt: null,
      affectedIncidentCount: 1,
    },
    allowedActions: dispatchStatus === 0
      ? ['add_note', 'depart_dispatch', 'resolve']
      : ['add_note', 'arrive_dispatch', 'update_dispatch_eta', 'resolve'],
  });

  const h = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    request: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url, method: options.method ?? 'GET', body });
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 1, open: 0, investigating: 1, queuedForSiteVisit: dispatchStatus === 0 ? 1 : 0, enRoute: dispatchStatus === 1 ? 1 : 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents?')) return [];
      if (url === '/api/operator/dispatches' || url.startsWith('/api/operator/dispatches?')) return [makeDispatchQueueItem()];
      if (url === '/api/incidents/inc-1') return makeIncidentDetail();
      if (url === '/api/operator/dispatches/disp-1/depart') {
        dispatchStatus = 1;
        serverMinutes = body.estimatedMinutes;
        serverArrival = body.estimatedMinutes ? '2026-11-28T09:15:00Z' : null;
        return makeDispatchQueueItem();
      }
      if (url === '/api/operator/dispatches/disp-1/eta') {
        if (failEtaUpdate) throw new h.ApiError(409, 'Conflict');
        serverMinutes = body.estimatedMinutes;
        serverArrival = body.estimatedMinutes ? '2026-11-28T09:45:00Z' : null;
        return makeDispatchQueueItem();
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  h.find('Tabs')[0].props.onSelectionChange('dispatch');
  await h.flush();

  // Trigger depart from dispatch queue card -> opens shared dialog with empty ETA option & presets
  h.buttonExact('Bắt đầu đến tủ').props.onPress();
  await h.flush();
  assert.ok(h.buttonExact('Chưa rõ (bỏ trống)'));
  assert.ok(h.buttonExact('15 phút'));
  assert.equal(calls.some((c) => c.url.endsWith('/depart')), false);
  h.buttonExact('15 phút').props.onPress();
  await h.flush();
  h.buttonExact('Xác nhận bắt đầu đi').props.onPress();
  await h.flush();
  assert.equal(calls.filter((c) => c.url.endsWith('/depart')).length, 1);
  assert.equal(h.toasts.at(-1).opts.description.includes('15 phút'), true);

  // Failed ETA update from queue does not show success toast
  failEtaUpdate = true;
  h.buttonExact('Cập nhật ETA').props.onPress();
  await h.flush();
  h.buttonExact('30 phút').props.onPress();
  await h.flush();
  const toastCountBeforeFail = h.toasts.length;
  h.buttons('Cập nhật ETA').at(-1).props.onPress();
  await h.flush();
  assert.equal(h.toasts.length, toastCountBeforeFail);

  // Successful ETA update retry reuses the same idempotencyKey and refreshes server time
  failEtaUpdate = false;
  h.buttons('Cập nhật ETA').at(-1).props.onPress();
  await h.flush();
  const etaCallsBeforeDrawer = calls.filter((c) => c.url === '/api/operator/dispatches/disp-1/eta');
  assert.equal(etaCallsBeforeDrawer.length, 2);
  assert.equal(etaCallsBeforeDrawer[0].method, 'PATCH');
  assert.equal(etaCallsBeforeDrawer[0].body.estimatedMinutes, 30);
  assert.equal(etaCallsBeforeDrawer[0].body.notes, null);
  assert.ok(typeof etaCallsBeforeDrawer[0].body.idempotencyKey === 'string' && etaCallsBeforeDrawer[0].body.idempotencyKey.length > 0);
  assert.equal(etaCallsBeforeDrawer[1].body.idempotencyKey, etaCallsBeforeDrawer[0].body.idempotencyKey);
  assert.equal(h.toasts.length, toastCountBeforeFail + 1);

  // Open detail drawer for the EnRoute incident -> drawer ALSO opens the shared ETA dialog with a new idempotencyKey
  h.button('INC-2001').props.onClick();
  await h.flush();
  const drawerEtaButton = h.buttons('Cập nhật ETA').find((btn) => btn !== h.buttonExact('Cập nhật ETA'));
  assert.ok(drawerEtaButton);
  drawerEtaButton.props.onPress();
  await h.flush();
  assert.ok(h.openDialogButton('Chưa rõ (bỏ trống)'));
  h.openDialogButton('45 phút').props.onPress();
  await h.flush();
  h.openDialogButtons('Cập nhật ETA').at(-1).props.onPress();
  await h.flush();
  const etaCalls = calls.filter((c) => c.url === '/api/operator/dispatches/disp-1/eta');
  assert.equal(etaCalls.length, 3);
  assert.equal(etaCalls.at(-1).body.estimatedMinutes, 45);
  assert.notEqual(etaCalls.at(-1).body.idempotencyKey, etaCallsBeforeDrawer[1].body.idempotencyKey);
});

test('admin page preserves Cần điều phối and Sự cố đang mở tabs with status and operator filters', async (t) => {
  const calls = [];
  const h = mountIncidentsPage({
    role: 'Administrator',
    userId: 'admin-1',
    request: async (url) => {
      calls.push(url);
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 2, open: 1, investigating: 1, queuedForSiteVisit: 1, enRoute: 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents')) return [listItemDto()];
      if (url === '/api/operator/dispatches') return [];
      if (url.startsWith('/api/Users?')) return { items: [{ id: 'op-1', fullName: 'Hùng', phoneNumber: null, email: null }] };
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  const tabs = h.find('Tabs.Tab');
  assert.deepEqual(tabs.map((tab) => tab.props.id), ['dispatch', 'incidents', 'resolved']);
  assert.equal(h.find('Tabs')[0].props.selectedKey, 'dispatch');
  assert.ok(calls.some((u) => u === '/api/operator/incidents?includeResolved=false'));
});

test('operator starts site visit from acknowledged remote ticket and preserves idempotencyKey until ETA changes', async (t) => {
  const calls = [];
  let startedDispatch = false;
  let failOnce = true;

  const makeDetail = () =>
    detailDto({
      id: 'inc-remote-1',
      referenceCode: 'INC-REMOTE1',
      status: 1,
      workflowStage: startedDispatch ? 4 : 1,
      requiresSiteVisit: startedDispatch,
      assignedOperatorUserId: 'op-1',
      assignedOperatorName: 'Hùng',
      activeDispatch: startedDispatch
        ? {
            id: 'disp-new-1',
            status: 1,
            operatorUserId: 'op-1',
            operatorName: 'Hùng',
            estimatedMinutes: 30,
            estimatedArrivalAt: '2026-11-28T09:30:00Z',
            departedAt: '2026-11-28T09:00:00Z',
            arrivedAt: null,
            affectedIncidentCount: 1,
          }
        : null,
      allowedActions: startedDispatch
        ? ['add_note', 'arrive_dispatch', 'update_dispatch_eta', 'resolve']
        : ['add_note', 'start_site_visit', 'resolve'],
    });

  const h = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    request: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url, method: options.method ?? 'GET', body });
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 1, open: 0, investigating: 1, queuedForSiteVisit: 0, enRoute: startedDispatch ? 1 : 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents?')) {
        return [listItemDto({ id: 'inc-remote-1', referenceCode: 'INC-REMOTE1', status: 1, title: 'Ngăn C01 kẹt', assignedOperatorUserId: 'op-1' })];
      }
      if (url === '/api/operator/dispatches') return [];
      if (url === '/api/incidents/inc-remote-1') return makeDetail();
      if (url === '/api/operator/incidents/inc-remote-1/start-site-visit') {
        if (failOnce) {
          failOnce = false;
          throw new h.ApiError(503, 'Network timeout');
        }
        startedDispatch = true;
        return makeDetail();
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  h.find('Tabs')[0].props.onSelectionChange('investigating');
  await h.flush();
  h.buttonExact('Chi tiết').props.onPress();
  await h.flush();

  assert.ok(h.buttonExact('Bắt đầu đến tủ'));
  h.buttonExact('Bắt đầu đến tủ').props.onPress();
  await h.flush();
  h.openDialogButton('15 phút').props.onPress();
  await h.flush();

  // First attempt fails -> retry with untouched form keeps exact same idempotencyKey
  h.openDialogButton('Xác nhận bắt đầu đi').props.onPress();
  await h.flush();
  const firstKey = calls.find((c) => c.url.endsWith('/start-site-visit'))?.body?.idempotencyKey;
  assert.ok(typeof firstKey === 'string' && firstKey.length > 0);

  failOnce = true;
  h.openDialogButton('Xác nhận bắt đầu đi').props.onPress();
  await h.flush();
  const startCallsAfterRetry = calls.filter((c) => c.url.endsWith('/start-site-visit'));
  assert.equal(startCallsAfterRetry.length, 2);
  assert.equal(startCallsAfterRetry[1].body.idempotencyKey, firstKey);

  // Operator actively changes ETA preset -> generates a NEW idempotencyKey and succeeds
  failOnce = false;
  h.openDialogButton('30 phút').props.onPress();
  await h.flush();
  h.openDialogButton('Xác nhận bắt đầu đi').props.onPress();
  await h.flush();
  const startCallsFinal = calls.filter((c) => c.url.endsWith('/start-site-visit'));
  assert.equal(startCallsFinal.length, 3);
  assert.equal(startCallsFinal[2].body.estimatedMinutes, 30);
  assert.notEqual(startCallsFinal[2].body.idempotencyKey, firstKey);
  assert.equal(h.find('Drawer')[0].props.isOpen, true);
  assert.equal(h.find('Tabs')[0].props.selectedKey, 'investigating');
  assert.ok(h.buttonExact('Xác nhận đã tới tủ'));
  assert.ok(h.buttonExact('Cập nhật ETA'));
});

test('dispatch queue allows self-start on unassigned queued dispatch and shows assignee when owned by another operator', async (t) => {
  const calls = [];
  let unassignedClaimed = false;
  const h = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    request: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url, method: options.method ?? 'GET', body });
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 2, open: 0, investigating: 2, queuedForSiteVisit: unassignedClaimed ? 1 : 2, enRoute: unassignedClaimed ? 1 : 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents?')) return [];
      if (url === '/api/operator/dispatches') {
        return [
          {
            id: 'disp-unassigned',
            lockerId: 'locker-1',
            lockerCode: 'LK-01',
            lockerAddress: 'Sảnh A',
            lockerConnectionStatus: 0,
            lockerOperationalStatus: 0,
            status: unassignedClaimed ? 1 : 0,
            operatorUserId: unassignedClaimed ? 'op-1' : null,
            operatorName: unassignedClaimed ? 'Hùng' : null,
            estimatedMinutes: null,
            estimatedArrivalAt: null,
            departedAt: unassignedClaimed ? '2026-11-28T09:10:00Z' : null,
            arrivedAt: null,
            completedAt: null,
            notes: null,
            highestPriority: 'High',
            earliestDueAt: null,
            isOverdue: false,
            openIncidentCount: 1,
            affectedResidentCount: 1,
            createdAt: '2026-11-28T09:00:00Z',
            updatedAt: '2026-11-28T09:00:00Z',
            incidents: [
              {
                id: 'inc-unassigned-1',
                referenceCode: 'INC-UNAS1',
                type: 'Locker',
                category: 'LockerMalfunction',
                priority: 'High',
                status: 1,
                workflowStage: 3,
                source: 0,
                title: 'Tủ mất nguồn',
                compartmentCode: null,
                createdAt: '2026-11-28T09:00:00Z',
                dueAt: null,
                isOverdue: false,
              },
            ],
          },
          {
            id: 'disp-other',
            lockerId: 'locker-2',
            lockerCode: 'LK-02',
            lockerAddress: 'Sảnh B',
            lockerConnectionStatus: 0,
            lockerOperationalStatus: 0,
            status: 0,
            operatorUserId: 'op-other',
            operatorName: 'Trần Bình',
            estimatedMinutes: null,
            estimatedArrivalAt: null,
            departedAt: null,
            arrivedAt: null,
            completedAt: null,
            notes: null,
            highestPriority: 'Medium',
            earliestDueAt: null,
            isOverdue: false,
            openIncidentCount: 1,
            affectedResidentCount: 1,
            createdAt: '2026-11-28T09:00:00Z',
            updatedAt: '2026-11-28T09:00:00Z',
            incidents: [
              {
                id: 'inc-unassigned-1',
                referenceCode: 'INC-UNAS1',
                type: 'Locker',
                category: 'LockerMalfunction',
                priority: 'High',
                status: 1,
                workflowStage: 3,
                source: 0,
                title: 'Tủ mất nguồn',
                compartmentCode: null,
                createdAt: '2026-11-28T09:00:00Z',
                dueAt: null,
                isOverdue: false,
              },
            ],
          },
        ];
      }
      if (url === '/api/operator/dispatches/disp-unassigned/depart') {
        unassignedClaimed = true;
        return {
          id: 'disp-unassigned',
          lockerId: 'locker-1',
          lockerCode: 'LK-01',
          lockerAddress: 'Sảnh A',
          lockerConnectionStatus: 0,
          lockerOperationalStatus: 0,
          status: 1,
          operatorUserId: 'op-1',
          operatorName: 'Hùng',
          estimatedMinutes: null,
          estimatedArrivalAt: null,
          departedAt: '2026-11-28T09:10:00Z',
          arrivedAt: null,
          completedAt: null,
          notes: null,
          highestPriority: 'High',
          earliestDueAt: null,
          isOverdue: false,
          openIncidentCount: 1,
          affectedResidentCount: 1,
          createdAt: '2026-11-28T09:00:00Z',
          updatedAt: '2026-11-28T09:10:00Z',
          incidents: [],
        };
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  h.find('Tabs')[0].props.onSelectionChange('dispatch');
  await h.flush();

  assert.ok(h.text().includes('Đang giao cho Trần Bình'));
  const startButtons = h.buttons('Bắt đầu đến tủ');
  assert.equal(startButtons.length, 1);

  startButtons[0].props.onPress();
  await h.flush();
  h.openDialogButton('Xác nhận bắt đầu đi').props.onPress();
  await h.flush();

  assert.equal(calls.filter((c) => c.url === '/api/operator/dispatches/disp-unassigned/depart').length, 1);
  assert.ok(h.text().includes('chưa có giờ dự kiến'));
});

test('drawer routes queued-dispatch departure via /start-site-visit, hides CTA/copy on WaitingMaintenance, and formats OnSite/EnRoute merge toasts from API', async (t) => {
  const calls = [];
  let scenario = 'waiting_maint';
  let dispatchStatus = 0;

  const makeListItem = () =>
    listItemDto({
      id: 'inc-drawer-1',
      referenceCode: 'INC-DRAWER1',
      status: 1,
      workflowStage: scenario === 'waiting_maint' ? 6 : 3,
      requiresSiteVisit: true,
      title: 'Sự cố ngăn tủ',
    });

  const makeDetail = () => {
    if (scenario === 'waiting_maint') {
      return detailDto({
        id: 'inc-drawer-1',
        referenceCode: 'INC-DRAWER1',
        status: 1,
        workflowStage: 6,
        requiresSiteVisit: true,
        linkedMaintenanceRequestId: 'maint-1',
        linkedMaintenanceStatus: 'Open',
        activeDispatch: {
          id: 'disp-q-1',
          status: 0,
          operatorUserId: null,
          operatorName: null,
          estimatedMinutes: null,
          estimatedArrivalAt: null,
          departedAt: null,
          arrivedAt: null,
          affectedIncidentCount: 2,
        },
        allowedActions: ['add_note', 'resolve', 'escalate'],
      });
    }
    if (scenario === 'queued_eligible') {
      return detailDto({
        id: 'inc-drawer-1',
        referenceCode: 'INC-DRAWER1',
        status: 1,
        workflowStage: dispatchStatus === 0 ? 3 : 4,
        requiresSiteVisit: true,
        activeDispatch: {
          id: 'disp-q-1',
          status: dispatchStatus,
          operatorUserId: dispatchStatus === 0 ? null : 'op-1',
          operatorName: dispatchStatus === 0 ? null : 'Hùng',
          estimatedMinutes: dispatchStatus === 0 ? null : 15,
          estimatedArrivalAt: dispatchStatus === 0 ? null : '2026-11-28T09:15:00Z',
          departedAt: dispatchStatus === 0 ? null : '2026-11-28T09:00:00Z',
          arrivedAt: null,
          affectedIncidentCount: 2,
        },
        allowedActions:
          dispatchStatus === 0
            ? ['add_note', 'start_site_visit', 'depart_dispatch', 'resolve']
            : ['add_note', 'arrive_dispatch', 'update_dispatch_eta', 'resolve'],
      });
    }
    // onsite_merge or other_enroute_merge
    return detailDto({
      id: 'inc-drawer-1',
      referenceCode: 'INC-DRAWER1',
      status: 1,
      workflowStage: scenario === 'onsite_merge' ? 5 : 4,
      requiresSiteVisit: true,
      activeDispatch:
        scenario === 'onsite_merge'
          ? {
              id: 'disp-onsite',
              status: 2,
              operatorUserId: 'op-other',
              operatorName: 'Trần Bình',
              estimatedMinutes: 15,
              estimatedArrivalAt: '2026-11-28T09:15:00Z',
              departedAt: '2026-11-28T09:00:00Z',
              arrivedAt: '2026-11-28T09:10:00Z',
              affectedIncidentCount: 2,
            }
          : {
              id: 'disp-enroute-other',
              status: 1,
              operatorUserId: 'op-other',
              operatorName: 'Trần Bình',
              estimatedMinutes: 20,
              estimatedArrivalAt: '2026-11-28T09:20:00Z',
              departedAt: '2026-11-28T09:00:00Z',
              arrivedAt: null,
              affectedIncidentCount: 2,
            },
      allowedActions: ['add_note', 'resolve', 'escalate'],
    });
  };

  const h = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    request: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url, method: options.method ?? 'GET', body });
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 1, open: 0, investigating: 1, queuedForSiteVisit: 1, enRoute: 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents?')) return [makeListItem()];
      if (url === '/api/operator/dispatches') return [];
      if (url === '/api/incidents/inc-drawer-1') return makeDetail();
      if (url === '/api/operator/incidents/inc-drawer-1/start-site-visit') {
        if (scenario === 'queued_eligible') {
          dispatchStatus = 1;
          return makeDetail();
        }
        return makeDetail();
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  h.find('Tabs')[0].props.onSelectionChange('investigating');
  await h.flush();
  h.buttonExact('Chi tiết').props.onPress();
  await h.flush();

  // 1. WaitingMaintenance ticket with Queued dispatch MUST NOT offer Bắt đầu đến tủ or misleading prompt copy
  assert.equal(h.buttonExact('Bắt đầu đến tủ'), undefined);
  assert.equal(h.text().includes('bạn có thể bấm Bắt đầu đến tủ'), false);
  assert.ok(h.text().includes('chờ hoàn tất phiếu bảo trì'));

  // 2. Eligible Investigating ticket with Queued dispatch uses /start-site-visit (NOT /dispatches/{id}/depart)
  scenario = 'queued_eligible';
  const eligibleCalls = [];
  const eligibleH = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    request: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      eligibleCalls.push({ url, method: options.method ?? 'GET', body });
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 1, open: 0, investigating: 1, queuedForSiteVisit: 1, enRoute: 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents?')) return [makeListItem()];
      if (url === '/api/operator/dispatches') return [];
      if (url === '/api/incidents/inc-drawer-1') return makeDetail();
      if (url === '/api/operator/incidents/inc-drawer-1/start-site-visit') {
        dispatchStatus = 1;
        return makeDetail();
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => eligibleH.unmount());
  await eligibleH.flush();

  eligibleH.find('Tabs')[0].props.onSelectionChange('investigating');
  await eligibleH.flush();
  eligibleH.buttonExact('Chi tiết').props.onPress();
  await eligibleH.flush();
  assert.ok(eligibleH.buttonExact('Bắt đầu đến tủ'));
  eligibleH.buttonExact('Bắt đầu đến tủ').props.onPress();
  await eligibleH.flush();
  eligibleH.openDialogButton('15 phút').props.onPress();
  await eligibleH.flush();
  eligibleH.openDialogButton('Xác nhận bắt đầu đi').props.onPress();
  await eligibleH.flush();
  assert.equal(eligibleCalls.filter((c) => c.url === '/api/operator/incidents/inc-drawer-1/start-site-visit').length, 1);
  assert.equal(eligibleCalls.some((c) => c.url.endsWith('/depart')), false);

  // 3. Merging into already-OnSite dispatch shows OnSite toast without stale "đang đến" or old ETA minutes
  //    and merging into another operator's EnRoute dispatch names the assigned operator
  const runMergeScenario = async (targetScenario) => {
    scenario = targetScenario;
    let remotePreMerge = true;
    const mh = mountIncidentsPage({
      role: 'LockerOperator',
      userId: 'op-1',
      request: async (url) => {
        if (url.startsWith('/api/operator/incidents/summary')) {
          return { total: 1, open: 0, investigating: 1, queuedForSiteVisit: 0, enRoute: 0, onSite: 1, escalated: 0, resolved: 0, overdue: 0 };
        }
        if (url.startsWith('/api/operator/incidents?')) return [makeListItem()];
        if (url === '/api/operator/dispatches') return [];
        if (url === '/api/incidents/inc-drawer-1') {
          return remotePreMerge
            ? detailDto({
                id: 'inc-drawer-1',
                referenceCode: 'INC-DRAWER1',
                status: 1,
                workflowStage: 1,
                activeDispatch: null,
                allowedActions: ['add_note', 'start_site_visit', 'resolve'],
              })
            : makeDetail();
        }
        if (url === '/api/operator/incidents/inc-drawer-1/start-site-visit') {
          remotePreMerge = false;
          return makeDetail();
        }
        throw new Error(`Unexpected URL ${url}`);
      },
    });
    t.after(() => mh.unmount());
    await mh.flush();

    mh.find('Tabs')[0].props.onSelectionChange('investigating');
    await mh.flush();
    mh.buttonExact('Chi tiết').props.onPress();
    await mh.flush();
    mh.buttonExact('Bắt đầu đến tủ').props.onPress();
    await mh.flush();
    mh.openDialogButton('30 phút').props.onPress();
    await mh.flush();
    mh.openDialogButton('Xác nhận bắt đầu đi').props.onPress();
    await mh.flush();
    return mh;
  };

  const onsiteHarness = await runMergeScenario('onsite_merge');
  const onsiteToast = onsiteHarness.toasts.at(-1);
  assert.ok(onsiteToast.title.includes('Đã ghép vào chuyến đang có mặt tại tủ'));
  assert.equal(onsiteToast.title.includes('đang đến'), false);
  assert.ok(onsiteToast.opts.description.includes('Trần Bình đã có mặt'));
  assert.equal(onsiteToast.opts.description.includes('15 phút'), false);
  assert.equal(onsiteToast.opts.description.includes('Dự kiến đến lúc'), false);

  const enRouteOtherHarness = await runMergeScenario('other_enroute_merge');
  const enRouteOtherToast = enRouteOtherHarness.toasts.at(-1);
  assert.ok(enRouteOtherToast.title.includes('Đã ghép vào chuyến đang đến tủ'));
  assert.ok(enRouteOtherToast.opts.description.includes('Trần Bình đang đến'));
  assert.equal(enRouteOtherHarness.buttonExact('Xác nhận đã tới tủ'), undefined);
});

test('dispatch queue blocks departure on Open-only Queued dispatch and instructs operator to acknowledge first', async (t) => {
  const calls = [];
  const h = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    request: async (url, options = {}) => {
      calls.push({ url, method: options.method ?? 'GET' });
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 1, open: 1, investigating: 0, queuedForSiteVisit: 1, enRoute: 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents?')) return [];
      if (url === '/api/operator/dispatches') {
        return [
          {
            id: 'disp-open-only',
            lockerId: 'locker-1',
            lockerCode: 'LK-OPEN',
            lockerAddress: 'Sảnh C',
            lockerConnectionStatus: 0,
            lockerOperationalStatus: 0,
            status: 0,
            operatorUserId: null,
            operatorName: null,
            estimatedMinutes: null,
            estimatedArrivalAt: null,
            departedAt: null,
            arrivedAt: null,
            completedAt: null,
            notes: null,
            highestPriority: 'Critical',
            earliestDueAt: null,
            isOverdue: false,
            openIncidentCount: 1,
            affectedResidentCount: 1,
            createdAt: '2026-11-28T09:00:00Z',
            updatedAt: '2026-11-28T09:00:00Z',
            incidents: [
              {
                id: 'inc-open-only',
                referenceCode: 'INC-OPEN1',
                type: 'Locker',
                category: 'LockerMalfunction',
                priority: 'Critical',
                status: 0,
                workflowStage: 3,
                source: 0,
                title: 'Tủ mất nguồn',
                compartmentCode: null,
                createdAt: '2026-11-28T09:00:00Z',
                dueAt: null,
                isOverdue: false,
              },
            ],
          },
        ];
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  h.find('Tabs')[0].props.onSelectionChange('dispatch');
  await h.flush();

  assert.equal(h.buttons('Bắt đầu đến tủ').length, 0);
  assert.ok(h.text().includes('Cần tiếp nhận ít nhất 1 sự cố trong chuyến trước khi bắt đầu đến tủ.'));
  assert.equal(calls.some((c) => c.url.endsWith('/depart')), false);
});

test('dispatch queue hides Bắt đầu đến tủ when incidents=[] empty payload and drawer honors start_site_visit after maintenance', async (t) => {
  const calls = [];
  let postMaintDetailAllowed = ['add_note', 'start_site_visit', 'resolve'];
  const h = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    request: async (url, options = {}) => {
      calls.push({ url, method: options.method ?? 'GET' });
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 1, open: 0, investigating: 1, queuedForSiteVisit: 1, enRoute: 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents?')) {
        return [listItemDto({ id: 'inc-post-maint', referenceCode: 'INC-MAINT1', status: 1, workflowStage: 1, title: 'Kiểm tra lại sau bảo trì' })];
      }
      if (url === '/api/operator/dispatches') {
        return [
          {
            id: 'disp-empty-1',
            lockerId: 'locker-empty',
            lockerCode: 'LK-EMPTY',
            lockerAddress: 'Sảnh D',
            lockerConnectionStatus: 0,
            lockerOperationalStatus: 0,
            status: 0,
            operatorUserId: null,
            operatorName: null,
            estimatedMinutes: null,
            estimatedArrivalAt: null,
            departedAt: null,
            arrivedAt: null,
            completedAt: null,
            notes: null,
            highestPriority: 'Medium',
            earliestDueAt: null,
            isOverdue: false,
            openIncidentCount: 0,
            affectedResidentCount: 0,
            createdAt: '2026-11-28T09:00:00Z',
            updatedAt: '2026-11-28T09:00:00Z',
            incidents: [],
          },
        ];
      }
      if (url === '/api/incidents/inc-post-maint') {
        return detailDto({
          id: 'inc-post-maint',
          referenceCode: 'INC-MAINT1',
          status: 1,
          workflowStage: 1,
          linkedMaintenanceRequestId: 'maint-closed-1',
          linkedMaintenanceStatus: 'Closed',
          activeDispatch: null,
          allowedActions: postMaintDetailAllowed,
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  h.find('Tabs')[0].props.onSelectionChange('dispatch');
  await h.flush();
  assert.equal(h.buttons('Bắt đầu đến tủ').length, 0);
  assert.ok(h.text().includes('Chuyến chưa có sự cố đủ điều kiện xuất phát.'));
  assert.equal(calls.some((c) => c.url.endsWith('/depart')), false);

  // Switch to Investigating and open ticket whose maintenance closed -> drawer renders Bắt đầu đến tủ
  h.find('Tabs')[0].props.onSelectionChange('investigating');
  await h.flush();
  h.buttonExact('Chi tiết').props.onPress();
  await h.flush();
  assert.ok(h.buttonExact('Bắt đầu đến tủ'));

  // When locker is blocked by another operator's Queued dispatch (no start_site_visit), drawer hides CTA
  postMaintDetailAllowed = ['add_note', 'resolve'];
  const blockedH = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    request: async (url) => {
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 1, open: 0, investigating: 1, queuedForSiteVisit: 0, enRoute: 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents?')) {
        return [listItemDto({ id: 'inc-post-maint', referenceCode: 'INC-MAINT1', status: 1, workflowStage: 1, title: 'Kiểm tra lại sau bảo trì' })];
      }
      if (url === '/api/operator/dispatches') return [];
      if (url === '/api/incidents/inc-post-maint') {
        return detailDto({
          id: 'inc-post-maint',
          referenceCode: 'INC-MAINT1',
          status: 1,
          workflowStage: 1,
          linkedMaintenanceRequestId: 'maint-closed-1',
          linkedMaintenanceStatus: 'Closed',
          activeDispatch: null,
          nextActionLabel: 'Tủ đang có chuyến chờ giao cho Nhân viên Minh — chưa thể tự xuất phát cho sự cố này.',
          allowedActions: postMaintDetailAllowed,
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => blockedH.unmount());
  await blockedH.flush();
  blockedH.find('Tabs')[0].props.onSelectionChange('investigating');
  await blockedH.flush();
  blockedH.buttonExact('Chi tiết').props.onPress();
  await blockedH.flush();
  assert.equal(blockedH.buttonExact('Bắt đầu đến tủ'), undefined);
  assert.ok(blockedH.text().includes('Nhân viên Minh'));
});


test('listOperatorIncidents only sends includeResolved when explicitly provided and canAddIncidentAction respects Escalated role', async () => {
  const calls = [];
  const { service } = harness(async (url) => {
    calls.push(url);
    return [];
  });

  await service.listOperatorIncidents('all');
  await service.listOperatorIncidents('all', undefined, { includeResolved: false });
  await service.listOperatorIncidents('Resolved');

  assert.deepEqual(calls, [
    '/api/operator/incidents',
    '/api/operator/incidents?includeResolved=false',
    '/api/operator/incidents?status=Resolved',
  ]);

  assert.equal(service.canAddIncidentAction('Escalated', 'Administrator'), true);
  assert.equal(service.canAddIncidentAction('Escalated', 'LockerOperator'), false);
  assert.equal(service.canAddIncidentAction('Escalated'), true);
  assert.equal(service.canAddIncidentAction('Resolved', 'Administrator'), false);
});

test('admin detail drawer on Escalated allows note action and shows reopen CTA without resolved copy; operator & resolved show status-specific copy', async (t) => {
  const adminCalls = [];
  const adminH = mountIncidentsPage({
    role: 'Administrator',
    userId: 'admin-1',
    request: async (url, options = {}) => {
      adminCalls.push({ url, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : null });
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 2, open: 0, investigating: 0, queuedForSiteVisit: 0, enRoute: 0, onSite: 0, escalated: 1, resolved: 1, overdue: 0 };
      }
      if (url === '/api/operator/incidents?includeResolved=false') {
        return [listItemDto({ id: 'inc-esc-1', referenceCode: 'INC-B0600005', status: 3, workflowStage: 7, title: 'Khiếu nại giao nhầm kiện' })];
      }
      if (url === '/api/operator/dispatches') return [];
      if (url.startsWith('/api/Users?')) return { items: [{ id: 'op-1', fullName: 'Hùng', phoneNumber: null, email: null }] };
      if (url === '/api/incidents/inc-esc-1') {
        return detailDto({
          id: 'inc-esc-1',
          referenceCode: 'INC-B0600005',
          status: 3,
          workflowStage: 7,
          resolvedAt: null,
          resolutionSummary: null,
          allowedActions: ['add_note', 'reopen', 'resolve', 'assign_ticket'],
        });
      }
      if (url === '/api/operator/incidents/inc-esc-1/actions') {
        return detailDto({
          id: 'inc-esc-1',
          referenceCode: 'INC-B0600005',
          status: 3,
          workflowStage: 7,
          allowedActions: ['add_note', 'reopen', 'resolve', 'assign_ticket'],
          actions: [
            actionDto('a3', '2026-12-01T02:00:00Z', { actionType: 'NoteAdded', notes: 'Admin đã đối soát log tủ.' }),
          ],
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => adminH.unmount());
  await adminH.flush();

  adminH.find('Tabs')[0].props.onSelectionChange('incidents');
  await adminH.flush();
  adminH.buttonExact('Chi tiết').props.onPress();
  await adminH.flush();

  assert.equal(adminH.text().includes('Sự cố đã được giải quyết, không thể ghi thêm hành động.'), false);
  assert.ok(adminH.buttonExact('Tiếp nhận điều tra'));
  assert.ok(adminH.buttonExact('Đánh dấu đã giải quyết'));
  assert.ok(adminH.buttonExact('Lưu hành động'));

  const noteField = adminH.find('TextField').find((tf) => tf.props.maxLength === 4000);
  noteField.props.onChange('Admin đã đối soát log tủ.');
  await adminH.flush();
  adminH.buttonExact('Lưu hành động').props.onPress();
  await adminH.flush();
  assert.ok(adminCalls.some((c) => c.url === '/api/operator/incidents/inc-esc-1/actions' && c.method === 'POST'));

  // Operator viewing Escalated (both explicit [] and fallback null) gets escalated copy, never resolved copy
  for (const allowed of [[], null]) {
    const opH = mountIncidentsPage({
      role: 'LockerOperator',
      userId: 'op-1',
      request: async (url) => {
        if (url.startsWith('/api/operator/incidents/summary')) {
          return { total: 1, open: 1, investigating: 0, queuedForSiteVisit: 0, enRoute: 0, onSite: 0, escalated: 1, resolved: 0, overdue: 0 };
        }
        if (url.startsWith('/api/operator/incidents?')) {
          return [listItemDto({ id: 'inc-esc-op', referenceCode: 'INC-ESC-OP', status: 3, workflowStage: 7 })];
        }
        if (url === '/api/operator/dispatches') return [];
        if (url === '/api/incidents/inc-esc-op') {
          return detailDto({ id: 'inc-esc-op', referenceCode: 'INC-ESC-OP', status: 3, workflowStage: 7, allowedActions: allowed });
        }
        throw new Error(`Unexpected URL ${url}`);
      },
    });
    t.after(() => opH.unmount());
    await opH.flush();
    opH.buttonExact('Chi tiết').props.onPress();
    await opH.flush();
    assert.equal(opH.text().includes('Sự cố đã được giải quyết, không thể ghi thêm hành động.'), false);
    assert.ok(opH.text().includes('Sự cố đã chuyển cấp lên Quản trị viên, nhân viên vận hành không thể ghi thêm hành động.'));
  }

  // Resolved incident keeps resolved copy
  const resH = mountIncidentsPage({
    role: 'Administrator',
    userId: 'admin-1',
    request: async (url) => {
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 1, open: 0, investigating: 0, queuedForSiteVisit: 0, enRoute: 0, onSite: 0, escalated: 0, resolved: 1, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents')) {
        return [listItemDto({ id: 'inc-res-1', referenceCode: 'INC-4DD2106E', status: 2, workflowStage: 8 })];
      }
      if (url === '/api/operator/dispatches') return [];
      if (url.startsWith('/api/Users?')) return { items: [] };
      if (url === '/api/incidents/inc-res-1') {
        return detailDto({ id: 'inc-res-1', referenceCode: 'INC-4DD2106E', status: 2, workflowStage: 8, allowedActions: [] });
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => resH.unmount());
  await resH.flush();
  resH.find('Tabs')[0].props.onSelectionChange('resolved');
  await resH.flush();
  resH.buttonExact('Chi tiết').props.onPress();
  await resH.flush();
  assert.ok(resH.text().includes('Sự cố đã được giải quyết, không thể ghi thêm hành động.'));
});

test('admin Sự cố đang mở tab keeps open-only filter options with includeResolved=false and Đã giải quyết tab loads Resolved tickets', async (t) => {
  const calls = [];
  const h = mountIncidentsPage({
    role: 'Administrator',
    userId: 'admin-1',
    request: async (url) => {
      calls.push(url);
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 2, open: 0, investigating: 0, queuedForSiteVisit: 0, enRoute: 0, onSite: 0, escalated: 1, resolved: 1, overdue: 0 };
      }
      if (url === '/api/operator/incidents?includeResolved=false') {
        return [listItemDto({ id: 'inc-esc-1', referenceCode: 'INC-B0600005', status: 3, workflowStage: 7, title: 'Phiếu đang mở (chuyển cấp)' })];
      }
      if (url === '/api/operator/incidents?status=Escalated&includeResolved=false') {
        return [listItemDto({ id: 'inc-esc-1', referenceCode: 'INC-B0600005', status: 3, workflowStage: 7, title: 'Phiếu đang mở (chuyển cấp)' })];
      }
      if (url === '/api/operator/incidents?status=Resolved') {
        return [listItemDto({ id: 'inc-res-1', referenceCode: 'INC-4DD2106E', status: 2, workflowStage: 8, title: 'Phiếu đã giải quyết' })];
      }
      if (url === '/api/operator/dispatches') return [];
      if (url.startsWith('/api/Users?')) return { items: [{ id: 'op-1', fullName: 'Hùng', phoneNumber: null, email: null }] };
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  h.find('Tabs')[0].props.onSelectionChange('incidents');
  await h.flush();
  assert.ok(h.text().includes('INC-B0600005'));
  assert.equal(h.text().includes('INC-4DD2106E'), false);

  const statusSelect = h.find('Select').find((s) => s.props['aria-label'] === 'Lọc theo trạng thái');
  assert.ok(statusSelect);
  const statusOptionIds = [];
  const collectOptionIds = (node) => {
    if (!node) return;
    if (Array.isArray(node)) { node.forEach(collectOptionIds); return; }
    if (typeof node === 'object') {
      if ((node.type?.displayName ?? node.type?.name) === 'ListBox.Item' && node.props?.id) {
        statusOptionIds.push(node.props.id);
      }
      if (node.props?.children) collectOptionIds(node.props.children);
    }
  };
  collectOptionIds(statusSelect);
  assert.deepEqual(statusOptionIds, ['all', 'Open', 'Investigating', 'Escalated']);

  h.buttonExact('Chuyển cấp').props.onPress();
  await h.flush();
  assert.ok(calls.includes('/api/operator/incidents?status=Escalated&includeResolved=false'));

  h.find('Tabs')[0].props.onSelectionChange('resolved');
  await h.flush();
  assert.ok(calls.includes('/api/operator/incidents?status=Resolved'));
  assert.ok(h.text().includes('INC-4DD2106E'));
  assert.equal(h.text().includes('INC-B0600005'), false);
});

test('switching tabs clears stale rows while loading, shows Thử lại on error, drops late responses, and keeps data on same-query refresh', async (t) => {
  const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  let openCalls = 0;
  let openPending = null;
  let refreshPending = null;
  let escalatedCalls = 0;

  const h = mountIncidentsPage({
    role: 'Administrator',
    userId: 'admin-1',
    request: async (url) => {
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 2, open: 1, investigating: 0, queuedForSiteVisit: 0, enRoute: 0, onSite: 0, escalated: 1, resolved: 1, overdue: 0 };
      }
      if (url === '/api/operator/dispatches') return [];
      if (url.startsWith('/api/Users?')) return { items: [] };
      if (url === '/api/operator/incidents?status=Resolved') {
        return [listItemDto({ id: 'inc-res-1', referenceCode: 'INC-4DD2106E', status: 2, workflowStage: 8, title: 'Phiếu đã giải quyết' })];
      }
      if (url === '/api/operator/incidents?includeResolved=false') {
        openCalls += 1;
        if (openCalls === 1) {
          return [];
        }
        openPending = deferred();
        return openPending.promise;
      }
      if (url === '/api/operator/incidents?status=Escalated&includeResolved=false') {
        escalatedCalls += 1;
        if (escalatedCalls === 1) {
          return [listItemDto({ id: 'inc-esc-1', referenceCode: 'INC-ESC-CURRENT', status: 3, workflowStage: 7, title: 'Chuyển cấp hiện hành' })];
        }
        refreshPending = deferred();
        return refreshPending.promise;
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  assert.ok(h.text().includes('Cần điều phối'));
  assert.ok(h.text().includes('Sự cố đang mở'));
  assert.ok(h.text().includes('Đã giải quyết'));

  // Load Resolved tab first so INC-4DD2106E is displayed.
  h.find('Tabs')[0].props.onSelectionChange('resolved');
  await h.flush();
  assert.ok(h.text().includes('INC-4DD2106E'));

  // Switch to Sự cố đang mở while request stays pending: stale Resolved row must clear immediately.
  h.find('Tabs')[0].props.onSelectionChange('incidents');
  await h.flush();
  assert.equal(h.text().includes('INC-4DD2106E'), false);
  assert.ok(h.find('Skeleton').length >= 4);

  // Reject the open-tab query: stale Resolved row must stay hidden and "Thử lại" must appear.
  openPending.reject(new Error('Tải danh sách sự cố thất bại'));
  await h.flush();
  assert.equal(h.text().includes('INC-4DD2106E'), false);
  assert.ok(h.text().includes('Không thể tải dữ liệu sự cố. Vui lòng thử lại.'));
  assert.ok(h.find('Alert').length >= 1);
  const retryButton = h.buttonExact('Thử lại');
  assert.ok(retryButton);

  // Retry succeeds and loads open ticket.
  retryButton.props.onPress();
  await h.flush();
  openPending.resolve([listItemDto({ id: 'inc-open-1', referenceCode: 'INC-OPEN-001', status: 0, workflowStage: 0, title: 'Sự cố mở mới' })]);
  await h.flush();
  assert.ok(h.text().includes('INC-OPEN-001'));

  // Rapidly switch resolved -> incidents (slow) -> Escalated filter (fast), then resolve the stale open promise late.
  h.find('Tabs')[0].props.onSelectionChange('resolved');
  await h.flush();
  h.find('Tabs')[0].props.onSelectionChange('incidents');
  await h.flush();
  const lateOpenRequest = openPending;
  h.buttonExact('Chuyển cấp').props.onPress();
  await h.flush();
  assert.ok(h.text().includes('INC-ESC-CURRENT'));

  lateOpenRequest.resolve([listItemDto({ id: 'inc-late', referenceCode: 'INC-LATE-STALE', status: 0, workflowStage: 0, title: 'Phản hồi đến muộn' })]);
  await h.flush();
  assert.equal(h.text().includes('INC-LATE-STALE'), false);
  assert.ok(h.text().includes('INC-ESC-CURRENT'));

  // Same-query refresh preserves current data while pending and updates on resolve.
  h.buttonExact('Làm mới').props.onPress();
  await h.flush();
  assert.ok(h.text().includes('INC-ESC-CURRENT'));
  refreshPending.resolve([listItemDto({ id: 'inc-esc-2', referenceCode: 'INC-ESC-UPDATED', status: 3, workflowStage: 7, title: 'Chuyển cấp sau làm mới' })]);
  await h.flush();
  assert.ok(h.text().includes('INC-ESC-UPDATED'));

  // Client-side keyword search still filters active rows cleanly.
  const searchField = h.find('SearchField')[0];
  assert.ok(searchField);
  searchField.props.onChange('NOT-FOUND-XYZ');
  await h.flush();
  assert.equal(h.text().includes('INC-ESC-UPDATED'), false);
  searchField.props.onChange('INC-ESC-UPDATED');
  await h.flush();
  assert.ok(h.text().includes('INC-ESC-UPDATED'));
});

function createSignalrMock() {
  const connections = [];

  class HubConnectionBuilder {
    withUrl(url, options) {
      this.url = url;
      this.options = options;
      return this;
    }

    withAutomaticReconnect() {
      return this;
    }

    build() {
      const handlers = new Map();
      const reconnectCallbacks = [];
      const closeCallbacks = [];
      const invokes = [];
      const conn = {
        url: this.url,
        startCalls: 0,
        stopCalls: 0,
        invokes,
        async start() {
          conn.startCalls += 1;
        },
        async stop() {
          conn.stopCalls += 1;
        },
        async invoke(method, ...args) {
          invokes.push([method, ...args]);
        },
        on(eventName, cb) {
          handlers.set(eventName, cb);
        },
        off(eventName) {
          handlers.delete(eventName);
        },
        onreconnected(cb) {
          reconnectCallbacks.push(cb);
        },
        onclose(cb) {
          closeCallbacks.push(cb);
        },
        emit(eventName, payload) {
          handlers.get(eventName)?.(payload);
        },
        triggerReconnected() {
          for (const cb of reconnectCallbacks) cb();
        },
        triggerClose() {
          for (const cb of closeCallbacks) cb();
        },
      };
      connections.push(conn);
      return conn;
    }
  }

  return { HubConnectionBuilder, connections };
}

test('admin realtime stays connected when only Resolved history exists, updates list & badges on event without duplicate connections, and reconnects cleanly', async (t) => {
  const signalr = createSignalrMock();
  let currentSummary = {
    total: 1,
    open: 0,
    investigating: 0,
    queuedForSiteVisit: 0,
    enRoute: 0,
    onSite: 0,
    escalated: 0,
    resolved: 1,
    overdue: 0,
  };
  let currentDispatches = [];
  let currentOpenIncidents = [];

  const h = mountIncidentsPage({
    role: 'Administrator',
    userId: 'admin-1',
    signalr,
    request: async (url) => {
      if (url.startsWith('/api/operator/incidents/summary')) return currentSummary;
      if (url === '/api/operator/dispatches') return currentDispatches;
      if (url.startsWith('/api/Users?')) return { items: [] };
      if (url === '/api/operator/incidents?includeResolved=false') return currentOpenIncidents;
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  // Admin opens on default "Cần điều phối" with empty open/dispatch lockerIds:
  // Hub connection opens immediately without invoking SubscribeLocker("").
  assert.equal(signalr.connections.length, 1);
  const conn = signalr.connections[0];
  assert.equal(conn.startCalls, 1);
  assert.deepEqual(conn.invokes, []);

  // Backend raises an operationUpdated event (new incident/dispatch for locker-9).
  currentSummary = {
    total: 2,
    open: 1,
    investigating: 0,
    queuedForSiteVisit: 1,
    enRoute: 0,
    onSite: 0,
    escalated: 0,
    resolved: 1,
    overdue: 0,
  };
  currentOpenIncidents = [
    listItemDto({ id: 'inc-new-9', lockerId: 'locker-9', lockerCode: 'LK-09', referenceCode: 'INC-NEW-009', status: 0, workflowStage: 2, title: 'Cửa tủ kẹt mới' }),
  ];
  currentDispatches = [
    {
      id: 'disp-9',
      lockerId: 'locker-9',
      lockerCode: 'LK-09',
      lockerAddress: 'Tầng 2',
      lockerConnectionStatus: 1,
      lockerOperationalStatus: 0,
      status: 0,
      operatorUserId: null,
      operatorName: null,
      estimatedMinutes: null,
      estimatedArrivalAt: null,
      departedAt: null,
      arrivedAt: null,
      completedAt: null,
      notes: null,
      highestPriority: 'High',
      earliestDueAt: '2026-12-01T12:00:00Z',
      isOverdue: false,
      openIncidentCount: 1,
      affectedResidentCount: 1,
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
      incidents: [
        {
          id: 'inc-new-9',
          referenceCode: 'INC-NEW-009',
          title: 'Cửa tủ kẹt mới',
          type: 0,
          priority: 'High',
          status: 0,
          workflowStage: 2,
          compartmentCode: 'A09',
        },
      ],
    },
  ];

  conn.emit('operationUpdated', {
    type: 'IncidentEscalated',
    entityId: 'inc-new-9',
    lockerId: 'locker-9',
    status: 'QueuedForSiteVisit',
    message: null,
    occurredAt: '2026-12-01T10:00:01Z',
  });
  await new Promise((r) => setTimeout(r, 130));
  await h.flush();

  // Same single HubConnection stays open (no duplicate connection) and subscribes locker-9.
  assert.equal(signalr.connections.length, 1);
  assert.equal(conn.stopCalls, 0);
  assert.deepEqual(conn.invokes, [['SubscribeLocker', 'locker-9']]);
  assert.ok(h.text().includes('INC-NEW-009'));
  const tabTexts = h.find('Tabs.Tab').map((node) => {
    const collect = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : Array.isArray(v) ? v.map(collect).join('') : v ? collect(v.props?.children) : '');
    return collect(node);
  });
  assert.ok(tabTexts.some((txt) => txt.includes('Sự cố đang mở') && txt.includes('1')));

  // Reconnect refreshes and re-subscribes cleanly on the same connection.
  currentDispatches[0].incidents[0].referenceCode = 'INC-RECONN-010';
  conn.triggerReconnected();
  await new Promise((r) => setTimeout(r, 130));
  await h.flush();
  assert.equal(signalr.connections.length, 1);
  assert.deepEqual(conn.invokes, [
    ['SubscribeLocker', 'locker-9'],
    ['SubscribeLocker', 'locker-9'],
  ]);
  assert.ok(h.text().includes('INC-RECONN-010'));
});

test('operator Đang xử lý updates from an Admin acceptance while rows and dispatches are empty', async (t) => {
  const signalr = createSignalrMock();
  let accepted = false;
  const incident = listItemDto({
    id: 'inc-admin-claim',
    referenceCode: 'INC-ADMIN-CLAIM',
    lockerId: 'locker-sla',
    status: 3,
  });
  const h = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    signalr,
    request: async (url) => {
      if (url.startsWith('/api/operator/incidents/summary')) {
        return {
          total: 1, open: 0, awaitingAcknowledgement: accepted ? 0 : 1,
          investigating: accepted ? 1 : 0, queuedForSiteVisit: 0, enRoute: 0,
          onSite: 0, escalated: accepted ? 0 : 1, resolved: 0, overdue: 1,
        };
      }
      if (url === '/api/operator/dispatches') return [];
      if (url === '/api/operator/incidents?awaitingAcknowledgement=true') return accepted ? [] : [incident];
      if (url === '/api/operator/incidents?status=Investigating') return accepted ? [{ ...incident, status: 1 }] : [];
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();
  h.find('Tabs')[0].props.onSelectionChange('investigating');
  await h.flush();

  assert.equal(signalr.connections.length, 1);
  const connection = signalr.connections[0];
  assert.equal(connection.stopCalls, 0);
  assert.match(h.text(), /Cần tiếp nhận \(1\)/);
  assert.match(h.text(), /Đang xử lý \(0\)/);
  assert.doesNotMatch(h.text(), /INC-ADMIN-CLAIM/);

  accepted = true;
  connection.emit('operationUpdated', {
    type: 'IncidentUpdated',
    entityId: incident.id,
    lockerId: incident.lockerId,
    status: 'Investigating',
  });
  await new Promise((resolve) => setTimeout(resolve, 130));
  await h.flush();
  assert.equal(signalr.connections.length, 1);
  assert.equal(connection.stopCalls, 0);
  assert.match(h.text(), /Cần tiếp nhận \(0\)/);
  assert.match(h.text(), /Đang xử lý \(1\)/);
  assert.match(h.text(), /INC-ADMIN-CLAIM/);
});

test('detail action buttons use "Chi tiết sự cố {mã}" for identical-title rows and tabs/summary wrap for 320px reflow', async (t) => {
  const h = mountIncidentsPage({
    role: 'Administrator',
    userId: 'admin-1',
    request: async (url) => {
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 2, open: 2, investigating: 0, queuedForSiteVisit: 0, enRoute: 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url === '/api/operator/dispatches') return [];
      if (url.startsWith('/api/Users?')) return { items: [] };
      if (url === '/api/operator/incidents?includeResolved=false') {
        return [
          listItemDto({ id: 'inc-1', referenceCode: 'INC-AAA11111', title: 'Shipper báo sự cố: Vấn đề khác' }),
          listItemDto({ id: 'inc-2', referenceCode: 'INC-BBB22222', title: 'Shipper báo sự cố: Vấn đề khác' }),
        ];
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => h.unmount());
  await h.flush();

  h.find('Tabs')[0].props.onSelectionChange('incidents');
  await h.flush();

  const detailButtons = h.buttons('Chi tiết');
  assert.deepEqual(
    detailButtons.map((btn) => btn.props['aria-label']),
    ['Chi tiết sự cố INC-AAA11111', 'Chi tiết sự cố INC-BBB22222'],
  );

  const tabList = h.find('Tabs.List')[0];
  assert.ok((tabList.props.className ?? '').includes('!flex-wrap'));
  assert.ok((tabList.props.className ?? '').includes('sm:!flex-nowrap'));
  const tabs = h.find('Tabs.Tab');
  assert.equal(tabs.length, 3);
  assert.ok(tabs.every((tab) => (tab.props.className ?? '').includes('whitespace-normal')));
});

test('operator and admin tabs apply >=4.5:1 unselected/hover/focus contrast classes while preserving 320px reflow and tab switching', async (t) => {
  const expectedClasses = [
    'text-[#52525B]',
    'hover:text-[#18181B]',
    'hover:opacity-100',
    'data-[hovered=true]:text-[#18181B]',
    'data-[hovered=true]:opacity-100',
    'focus-visible:text-[#18181B]',
    'focus-visible:opacity-100',
    'focus-visible:ring-[#0068CC]',
    'data-[focus-visible=true]:text-[#18181B]',
    'data-[focus-visible=true]:opacity-100',
    'data-[focus-visible=true]:ring-[#0068CC]',
    'data-[selected=true]:text-segment-foreground',
    'whitespace-normal',
    'basis-[calc(50%-0.25rem)]',
  ];

  const assertTabsConform = (h, expectedIds) => {
    const tabList = h.find('Tabs.List')[0];
    assert.ok((tabList.props.className ?? '').includes('!flex-wrap'));
    assert.ok((tabList.props.className ?? '').includes('sm:!flex-nowrap'));
    const tabs = h.find('Tabs.Tab');
    assert.deepEqual(
      tabs.map((tab) => tab.props.id),
      expectedIds,
    );
    for (const tab of tabs) {
      const cls = tab.props.className ?? '';
      for (const token of expectedClasses) {
        assert.ok(cls.includes(token), `Tab ${tab.props.id} missing class ${token}`);
      }
    }
  };

  const op = mountIncidentsPage({
    role: 'LockerOperator',
    userId: 'op-1',
    request: async (url) => {
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 0, open: 0, investigating: 0, queuedForSiteVisit: 0, enRoute: 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents')) return [];
      if (url === '/api/operator/dispatches') return [];
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => op.unmount());
  await op.flush();

  assertTabsConform(op, ['open', 'investigating', 'dispatch']);
  op.find('Tabs')[0].props.onSelectionChange('dispatch');
  await op.flush();
  assert.equal(op.find('Tabs')[0].props.selectedKey, 'dispatch');
  assertTabsConform(op, ['open', 'investigating', 'dispatch']);

  const admin = mountIncidentsPage({
    role: 'Administrator',
    userId: 'admin-1',
    request: async (url) => {
      if (url.startsWith('/api/operator/incidents/summary')) {
        return { total: 0, open: 0, investigating: 0, queuedForSiteVisit: 0, enRoute: 0, onSite: 0, escalated: 0, resolved: 0, overdue: 0 };
      }
      if (url.startsWith('/api/operator/incidents')) return [];
      if (url === '/api/operator/dispatches') return [];
      if (url.startsWith('/api/Users?')) return { items: [] };
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  t.after(() => admin.unmount());
  await admin.flush();

  assertTabsConform(admin, ['dispatch', 'incidents', 'resolved']);
  admin.find('Tabs')[0].props.onSelectionChange('resolved');
  await admin.flush();
  assert.equal(admin.find('Tabs')[0].props.selectedKey, 'resolved');
  assertTabsConform(admin, ['dispatch', 'incidents', 'resolved']);
});
