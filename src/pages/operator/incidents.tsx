import type {
  IncidentListItem,
  IncidentStatusFilter,
  LockerDispatchQueueItem,
} from '@/types/incident';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert,
  AlertDialog,
  Button,
  Card,
  Chip,
  Label,
  ListBox,
  SearchField,
  Select,
  Skeleton,
  Table,
  Tabs,
  TextArea,
  TextField,
  toast,
} from '@heroui/react';
import ArrowRotateRight from '@gravity-ui/icons/ArrowRotateRight';
import ChevronDown from '@gravity-ui/icons/ChevronDown';
import ChevronRight from '@gravity-ui/icons/ChevronRight';
import CircleCheck from '@gravity-ui/icons/CircleCheck';
import CircleExclamation from '@gravity-ui/icons/CircleExclamation';
import CircleInfo from '@gravity-ui/icons/CircleInfo';
import Funnel from '@gravity-ui/icons/Funnel';
import Magnifier from '@gravity-ui/icons/Magnifier';
import Xmark from '@gravity-ui/icons/Xmark';

import { DispatchDepartureDialog } from './dispatch-departure-dialog';
import {
  DispatchStatusChip,
  formatIncidentDateTime,
  formatShortTime,
  type IncidentChangedEvent,
  IncidentDetailDrawer,
  IncidentStatusChip,
  PriorityChip,
  WorkflowStageChip,
} from './incident-detail-drawer';

import { useAuth } from '@/auth/auth-context';
import {
  INCIDENT_OPEN_STATUS_FILTER_OPTIONS,
  INCIDENT_SOURCE_LABELS,
  INCIDENT_TYPE_LABELS,
} from '@/constants/incident';
import { useAsyncResource } from '@/hooks/use-async-resource';
import { useOperationsRealtime } from '@/hooks/use-operations-realtime';
import {
  arriveLockerDispatch,
  assignLockerDispatch,
  completeLockerDispatch,
  formatIncidentType,
  getDispatchCandidates,
  getIncidentLoadErrorMessage,
  getIncidentMutationErrorMessage,
  getIncidentSummary,
  listActiveOperators,
  listLockerDispatches,
  listOperatorIncidents,
  type OperatorOption,
} from '@/services/incident-service';

function matchesKeyword(incident: IncidentListItem, keyword: string) {
  const needle = keyword.trim().toLocaleLowerCase('vi');

  if (!needle) return true;

  return [
    incident.referenceCode,
    incident.title,
    incident.lockerCode,
    incident.lockerAddress,
    incident.assignedOperatorName ?? '',
  ]
    .filter(Boolean)
    .some((value) => value.toLocaleLowerCase('vi').includes(needle));
}

type IncidentPageTab =
  | 'open'
  | 'investigating'
  | 'dispatch'
  | 'incidents'
  | 'resolved';

type DispatchModalState =
  | { kind: 'assign'; dispatch: LockerDispatchQueueItem }
  | { kind: 'arrive'; dispatch: LockerDispatchQueueItem }
  | { kind: 'complete'; dispatch: LockerDispatchQueueItem }
  | null;

type DepartureModalState = {
  mode: 'depart' | 'update_eta';
  dispatch: LockerDispatchQueueItem;
} | null;

const INCIDENT_TAB_CLASS =
  '!h-auto min-h-8 !w-auto max-w-full flex-1 basis-[calc(50%-0.25rem)] justify-center px-3 py-1.5 text-center leading-snug whitespace-normal text-[#52525B] hover:text-[#18181B] hover:opacity-100 data-[hovered=true]:text-[#18181B] data-[hovered=true]:opacity-100 focus-visible:text-[#18181B] focus-visible:opacity-100 focus-visible:ring-[#0068CC] data-[focus-visible=true]:text-[#18181B] data-[focus-visible=true]:opacity-100 data-[focus-visible=true]:ring-[#0068CC] data-[selected=true]:text-segment-foreground sm:flex-initial sm:basis-auto sm:whitespace-nowrap';

export default function OperatorIncidentsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Administrator';

  const [activeTab, setActiveTab] = useState<IncidentPageTab>(
    isAdmin ? 'dispatch' : 'open',
  );
  const [statusFilter, setStatusFilter] = useState<IncidentStatusFilter>(
    isAdmin ? 'all' : 'Open',
  );
  const [typeFilter, setTypeFilter] = useState('all');
  const [siteFilter, setSiteFilter] = useState<'all' | 'site' | 'remote'>(
    'all',
  );
  const [operatorFilter, setOperatorFilter] = useState('all');
  const [keyword, setKeyword] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedIncidentId = searchParams.get('incident');

  const [operators, setOperators] = useState<OperatorOption[]>([]);
  const [assignedToMeOnly, setAssignedToMeOnly] = useState(false);

  const [dispatchModal, setDispatchModal] = useState<DispatchModalState>(null);
  const [departureModal, setDepartureModal] =
    useState<DepartureModalState>(null);
  const [modalText, setModalText] = useState('');
  const [assignCandidateId, setAssignCandidateId] = useState('');
  const [assignCandidates, setAssignCandidates] = useState<OperatorOption[]>([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [modalError, setModalError] = useState('');
  const [modalBusy, setModalBusy] = useState(false);
  const modalPending = useRef(false);

  useEffect(() => {
    if (!linkedIncidentId) return;

    setSelectedId(linkedIncidentId);
    setIsDrawerOpen(true);
    setActiveTab(isAdmin ? 'incidents' : 'investigating');
    setSearchParams(
      (params) => {
        params.delete('incident');

        return params;
      },
      { replace: true },
    );
  }, [linkedIncidentId, isAdmin, setSearchParams]);

  useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    void listActiveOperators(controller.signal)
      .then(setOperators)
      .catch(() => undefined);
    return () => controller.abort();
  }, [isAdmin]);

  const effectiveStatusFilter: IncidentStatusFilter = isAdmin
    ? activeTab === 'resolved'
      ? 'Resolved'
      : statusFilter === 'Resolved'
        ? 'all'
        : statusFilter
    : activeTab === 'investigating'
      ? 'Investigating'
      : 'all';

  const awaitingAcknowledgement = !isAdmin && activeTab !== 'investigating';
  const includeResolved = isAdmin
    ? activeTab === 'resolved'
      ? undefined
      : false
    : undefined;

  const loadIncidents = useCallback(
    (signal: AbortSignal) =>
      listOperatorIncidents(effectiveStatusFilter, signal, {
        type: typeFilter === 'all' ? undefined : typeFilter,
        assignedOperatorUserId:
          isAdmin && operatorFilter !== 'all' ? operatorFilter : undefined,
        requiresSiteVisit:
          siteFilter === 'all' ? undefined : siteFilter === 'site',
        includeResolved,
        awaitingAcknowledgement,
      }),
    [
      effectiveStatusFilter,
      typeFilter,
      operatorFilter,
      siteFilter,
      includeResolved,
      awaitingAcknowledgement,
      isAdmin,
    ],
  );

  const loadDispatches = useCallback(
    (signal: AbortSignal) =>
      listLockerDispatches(
        { includeCompleted: false, assignedToMe: !isAdmin && assignedToMeOnly },
        signal,
      ),
    [isAdmin, assignedToMeOnly],
  );

  const loadSummary = useCallback(
    (signal: AbortSignal) => getIncidentSummary(signal),
    [],
  );

  const {
    state: incidentsState,
    reload: reloadIncidents,
    refresh: refreshIncidents,
  } = useAsyncResource(loadIncidents, getIncidentLoadErrorMessage, [
    effectiveStatusFilter,
    typeFilter,
    operatorFilter,
    siteFilter,
    includeResolved,
    awaitingAcknowledgement,
    isAdmin,
  ]);

  const {
    state: dispatchState,
    reload: reloadDispatches,
    refresh: refreshDispatches,
  } = useAsyncResource(loadDispatches, getIncidentLoadErrorMessage, [
    isAdmin,
    assignedToMeOnly,
  ]);

  const { state: summaryState, refresh: refreshSummary } = useAsyncResource(
    loadSummary,
    getIncidentLoadErrorMessage,
    [],
  );

  const refreshAll = useCallback(() => {
    refreshIncidents();
    refreshDispatches();
    refreshSummary();
  }, [refreshIncidents, refreshDispatches, refreshSummary]);

  const handleIncidentChanged = useCallback(
    (event?: IncidentChangedEvent) => {
      if (event?.kind === 'acknowledged' && event.incident) {
        const acknowledged = event.incident;
        if (!isAdmin) {
          if (keyword.trim() && !matchesKeyword(acknowledged, keyword)) {
            setKeyword('');
          }
          if (typeFilter !== 'all' && acknowledged.type !== typeFilter) {
            setTypeFilter('all');
          }
          if (
            (siteFilter === 'site' && !acknowledged.requiresSiteVisit) ||
            (siteFilter === 'remote' && acknowledged.requiresSiteVisit)
          ) {
            setSiteFilter('all');
          }
          setActiveTab('investigating');
        } else if (activeTab === 'incidents' && statusFilter === 'Open') {
          setStatusFilter('Investigating');
        }
      }
      refreshAll();
    },
    [
      isAdmin,
      activeTab,
      statusFilter,
      keyword,
      typeFilter,
      siteFilter,
      refreshAll,
    ],
  );

  const incidents = useMemo(
    () => incidentsState.data ?? [],
    [incidentsState.data],
  );
  const dispatches = useMemo(
    () => dispatchState.data ?? [],
    [dispatchState.data],
  );
  const visibleIncidents = useMemo(
    () => incidents.filter((incident) => matchesKeyword(incident, keyword)),
    [incidents, keyword],
  );
  const openTabCount = useMemo(() => {
    if (!isAdmin) {
      return (
        summaryState.data?.awaitingAcknowledgement ??
        summaryState.data?.open ??
        (activeTab === 'open' ? incidents.length : 0)
      );
    }
    return summaryState.data
      ? summaryState.data.open +
          summaryState.data.investigating +
          summaryState.data.escalated
      : incidents.filter((item) => item.status !== 'Resolved').length;
  }, [isAdmin, activeTab, summaryState.data, incidents]);
  const investigatingTabCount = useMemo(() => {
    return (
      summaryState.data?.investigating ??
      (activeTab === 'investigating'
        ? incidents.filter((item) => item.status === 'Investigating').length
        : 0)
    );
  }, [activeTab, summaryState.data, incidents]);
  const resolvedTabCount = useMemo(() => {
    return (
      summaryState.data?.resolved ??
      (activeTab === 'resolved'
        ? incidents.filter((item) => item.status === 'Resolved').length
        : 0)
    );
  }, [activeTab, summaryState.data, incidents]);

  const realtimeLockerIds = useMemo(
    () => [
      ...new Set([
        ...incidents.map((item) => item.lockerId),
        ...dispatches.map((item) => item.lockerId),
      ]),
    ],
    [incidents, dispatches],
  );

  useOperationsRealtime(realtimeLockerIds, refreshAll, undefined, {
    connectWhenEmpty: Boolean(user),
  });

  const openIncidentById = (incidentId: string) => {
    setSelectedId(incidentId);
    setIsDrawerOpen(true);
  };

  const openModal = (next: DispatchModalState) => {
    setDispatchModal(next);
    setModalText('');
    setModalError('');
    if (next?.kind === 'assign') {
      setAssignCandidateId(next.dispatch.operatorUserId ?? '');
      setAssignCandidates([]);
      setCandidatesLoading(true);
      void getDispatchCandidates(next.dispatch.lockerId)
        .then((items) => {
          setAssignCandidates(items);
          if (!next.dispatch.operatorUserId && items.length > 0) {
            setAssignCandidateId(items[0].id);
          }
        })
        .catch(() => setModalError('Không thể tải danh sách nhân viên phụ trách tủ.'))
        .finally(() => setCandidatesLoading(false));
    }
  };

  const submitDispatchModal = async () => {
    if (!dispatchModal || modalPending.current) return;

    if (dispatchModal.kind === 'assign' && !assignCandidateId) {
      setModalError('Vui lòng chọn nhân viên phụ trách tủ.');
      return;
    }

    modalPending.current = true;
    setModalBusy(true);
    setModalError('');

    try {
      if (dispatchModal.kind === 'assign') {
        await assignLockerDispatch(
          dispatchModal.dispatch.id,
          assignCandidateId,
          dispatchModal.dispatch.operatorUserId,
          dispatchModal.dispatch.version,
          modalText,
        );
        toast.success(
          `Đã giao chuyến xử lý tủ ${dispatchModal.dispatch.lockerCode}`,
          {
            indicator: <CircleCheck aria-hidden="true" className="size-5" />,
          },
        );
      } else if (dispatchModal.kind === 'arrive') {
        await arriveLockerDispatch(dispatchModal.dispatch.id, modalText);
        toast.success(
          `Đã xác nhận có mặt tại tủ ${dispatchModal.dispatch.lockerCode}`,
          {
            description: `Đã thông báo tới ${dispatchModal.dispatch.affectedResidentCount} cư dân đang chờ`,
            indicator: <CircleCheck aria-hidden="true" className="size-5" />,
          },
        );
      } else {
        await completeLockerDispatch(dispatchModal.dispatch.id, modalText);
        toast.success(
          `Đã hoàn tất chuyến xử lý tủ ${dispatchModal.dispatch.lockerCode}`,
          {
            indicator: <CircleCheck aria-hidden="true" className="size-5" />,
          },
        );
      }
      setDispatchModal(null);
      refreshAll();
    } catch (error) {
      setModalError(getIncidentMutationErrorMessage(error));
    } finally {
      modalPending.current = false;
      setModalBusy(false);
    }
  };

  const summary = summaryState.data;

  const renderDispatchQueue = () => {
    if (dispatchState.status === 'loading' && !dispatchState.data) {
      return (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }, (_, idx) => (
            <Skeleton key={idx} className="h-52 w-full rounded-2xl" />
          ))}
        </div>
      );
    }

    if (dispatchState.status === 'error' && !dispatchState.data) {
      return (
        <Alert role="alert" status="danger">
          <Alert.Indicator>
            <CircleExclamation aria-hidden="true" className="size-5" />
          </Alert.Indicator>
          <Alert.Content>
            <Alert.Description>{dispatchState.message}</Alert.Description>
          </Alert.Content>
          <Button size="sm" variant="secondary" onPress={reloadDispatches}>
            <ArrowRotateRight aria-hidden="true" className="size-4" />
            Thử lại
          </Button>
        </Alert>
      );
    }

    if (!dispatches.length) {
      return (
        <Alert status="default">
          <Alert.Indicator>
            <CircleInfo aria-hidden="true" className="size-5" />
          </Alert.Indicator>
          <Alert.Content>
            <Alert.Title>Không có tủ nào đang chờ xử lý tại hiện trường</Alert.Title>
            <Alert.Description>
              Các sự cố cần tới tủ (không mở được ngăn, lỗi tủ, mở khóa từ xa thất bại) sẽ tự động được gom theo tủ vào hàng đợi này theo thứ tự khẩn cấp &amp; hạn SLA.
            </Alert.Description>
          </Alert.Content>
        </Alert>
      );
    }

    return (
      <div className="grid gap-4 lg:grid-cols-2">
        {dispatches.map((dispatch, index) => {
          const hasDispatchableIncident = dispatch.incidents.some(
            (item) =>
              item.status === 'Investigating' &&
              item.workflowStage !== 'WaitingMaintenance',
          );
          return (
          <Card
            key={dispatch.id}
            className={`min-w-0 ${
              dispatch.isOverdue
                ? 'border border-danger/50'
                : dispatch.status === 'EnRoute' || dispatch.status === 'OnSite'
                  ? 'border border-accent/40'
                  : ''
            }`}
          >
            <Card.Content className="space-y-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted">
                      #{index + 1}
                    </span>
                    <span className="text-base font-bold">
                      {dispatch.lockerCode}
                    </span>
                    <Chip
                      color={dispatch.isLockerOnline ? 'success' : 'danger'}
                      size="sm"
                      variant="soft"
                    >
                      {dispatch.isLockerOnline ? 'Online' : 'Offline'}
                    </Chip>
                    <PriorityChip priority={dispatch.highestPriority} />
                    {dispatch.isOverdue ? (
                      <Chip color="danger" size="sm" variant="soft">
                        Quá hạn SLA
                      </Chip>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted">{dispatch.lockerAddress}</p>
                </div>
                <DispatchStatusChip status={dispatch.status} />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-default/40 px-3 py-2 text-xs">
                <span>
                  <strong>{dispatch.openIncidentCount}</strong> sự cố đang mở ·{' '}
                  <strong>{dispatch.affectedResidentCount}</strong> người chờ
                </span>
                <span>
                  Hạn SLA gần nhất:{' '}
                  <strong className={dispatch.isOverdue ? 'text-danger' : ''}>
                    {formatIncidentDateTime(dispatch.earliestDueAt)}
                  </strong>
                </span>
              </div>

              {dispatch.status === 'EnRoute' ? (
                <p className="text-sm text-accent">
                  {dispatch.operatorName ?? 'Nhân viên'} đang di chuyển
                  {dispatch.estimatedArrivalAt ? (
                    <>
                      {' '}
                      · Dự kiến đến lúc{' '}
                      <strong>
                        {formatShortTime(dispatch.estimatedArrivalAt)}
                      </strong>
                      {dispatch.estimatedMinutes
                        ? ` (${dispatch.estimatedMinutes} phút)`
                        : ''}
                    </>
                  ) : (
                    ' · chưa có giờ dự kiến'
                  )}
                  .
                </p>
              ) : dispatch.status === 'OnSite' ? (
                <p className="text-sm text-warning">
                  {dispatch.operatorName ?? 'Nhân viên'} đã có mặt tại tủ từ{' '}
                  <strong>{formatShortTime(dispatch.arrivedAt)}</strong>.
                </p>
              ) : dispatch.operatorName ? (
                <p className="text-xs text-muted">
                  Phụ trách dự kiến: {dispatch.operatorName}
                </p>
              ) : null}

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted">
                  Danh sách sự cố tại tủ này
                </p>
                <ul className="divide-y divide-border rounded-xl border border-border">
                  {dispatch.incidents.map((item) => (
                    <li key={item.id}>
                      <button
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition hover:bg-default/50"
                        type="button"
                        onClick={() => openIncidentById(item.id)}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">
                            <span className="mr-1.5 text-xs text-muted">
                              {item.referenceCode}
                            </span>
                            {item.title}
                          </p>
                          <p className="text-xs text-muted">
                            {formatIncidentType(item.type)}
                            {item.compartmentCode
                              ? ` · Ngăn ${item.compartmentCode}`
                              : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <WorkflowStageChip stage={item.workflowStage} />
                          <ChevronRight
                            aria-hidden="true"
                            className="size-4 text-muted"
                          />
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {dispatch.status === 'Queued' && isAdmin ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onPress={() => openModal({ kind: 'assign', dispatch })}
                  >
                    {dispatch.operatorUserId ? 'Đổi người đi' : 'Giao chuyến'}
                  </Button>
                ) : null}

                {dispatch.status === 'Queued' &&
                !isAdmin &&
                (!dispatch.operatorUserId ||
                  dispatch.operatorUserId === user?.id) ? (
                  hasDispatchableIncident ? (
                    <Button
                      size="sm"
                      variant="primary"
                      onPress={() =>
                        setDepartureModal({ mode: 'depart', dispatch })
                      }
                    >
                      Bắt đầu đến tủ
                    </Button>
                  ) : (
                    <span className="text-xs text-muted">
                      {dispatch.incidents.some(
                        (item) => item.status === 'Open',
                      )
                        ? 'Cần tiếp nhận ít nhất 1 sự cố trong chuyến trước khi bắt đầu đến tủ.'
                        : 'Chuyến chưa có sự cố đủ điều kiện xuất phát.'}
                    </span>
                  )
                ) : null}

                {dispatch.status === 'Queued' &&
                !isAdmin &&
                dispatch.operatorUserId &&
                dispatch.operatorUserId !== user?.id ? (
                  <span className="text-xs text-muted">
                    Đang giao cho {dispatch.operatorName ?? 'nhân viên khác'}
                  </span>
                ) : null}

                {dispatch.status === 'EnRoute' &&
                !isAdmin &&
                dispatch.operatorUserId === user?.id ? (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      onPress={() => openModal({ kind: 'arrive', dispatch })}
                    >
                      Xác nhận đã tới tủ
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        setDepartureModal({ mode: 'update_eta', dispatch })
                      }
                    >
                      Cập nhật ETA
                    </Button>
                  </>
                ) : null}

                {dispatch.status === 'OnSite' &&
                (isAdmin || dispatch.operatorUserId === user?.id) ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onPress={() => openModal({ kind: 'complete', dispatch })}
                  >
                    Hoàn tất chuyến xử lý
                  </Button>
                ) : null}
              </div>
            </Card.Content>
          </Card>
          );
        })}
      </div>
    );
  };

  const renderIncidentsTable = () => {
    if (incidentsState.status === 'loading' && !incidentsState.data) {
      return (
        <div
          aria-busy="true"
          aria-label="Đang tải danh sách sự cố"
          className="flex flex-col gap-3"
        >
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      );
    }

    if (incidentsState.status === 'error' && !incidentsState.data) {
      return (
        <Alert role="alert" status="danger">
          <Alert.Indicator>
            <CircleExclamation aria-hidden="true" className="size-5" />
          </Alert.Indicator>
          <Alert.Content>
            <Alert.Description>{incidentsState.message}</Alert.Description>
          </Alert.Content>
          <Button size="sm" variant="secondary" onPress={reloadIncidents}>
            <ArrowRotateRight aria-hidden="true" className="size-4" />
            Thử lại
          </Button>
        </Alert>
      );
    }

    if (!visibleIncidents.length) {
      return (
        <Alert status="default">
          <Alert.Indicator>
            <CircleInfo aria-hidden="true" className="size-5" />
          </Alert.Indicator>
          <Alert.Content>
            <Alert.Title>
              {incidents.length
                ? 'Không tìm thấy sự cố phù hợp'
                : 'Không có sự cố'}
            </Alert.Title>
            <Alert.Description>
              {incidents.length
                ? 'Hãy thử đổi từ khóa hoặc bộ lọc.'
                : 'Chưa có sự cố nào ở bộ lọc đã chọn.'}
            </Alert.Description>
          </Alert.Content>
        </Alert>
      );
    }

    return (
      <Table className="w-full min-w-0 max-w-full">
        <Table.ScrollContainer>
          <Table.Content aria-label="Danh sách sự cố">
            <Table.Header>
              <Table.Column isRowHeader id="title">
                Mã / Sự cố
              </Table.Column>
              <Table.Column id="type">Loại &amp; Ưu tiên</Table.Column>
              <Table.Column id="locker">Tủ</Table.Column>
              <Table.Column id="stage">Tiến độ xử lý</Table.Column>
              <Table.Column id="assignee">Người phụ trách</Table.Column>
              <Table.Column id="sla">Hạn SLA</Table.Column>
              <Table.Column id="status">Trạng thái</Table.Column>
              <Table.Column id="action">Thao tác</Table.Column>
            </Table.Header>
            <Table.Body>
              {visibleIncidents.map((incident) => (
                <Table.Row key={incident.id} id={incident.id}>
                  <Table.Cell>
                    <div className="max-w-72 space-y-0.5">
                      <span className="block text-xs font-medium text-muted">
                        {incident.referenceCode} ·{' '}
                        {INCIDENT_SOURCE_LABELS[incident.source]}
                      </span>
                      <span className="block text-wrap font-semibold">
                        {incident.title}
                      </span>
                    </div>
                  </Table.Cell>
                  <Table.Cell>
                    <div className="flex flex-col items-start gap-1">
                      <span className="text-sm">
                        {formatIncidentType(incident.type)}
                      </span>
                      <PriorityChip priority={incident.priority} />
                    </div>
                  </Table.Cell>
                  <Table.Cell>{incident.lockerCode}</Table.Cell>
                  <Table.Cell>
                    <div className="flex flex-col items-start gap-1">
                      <WorkflowStageChip stage={incident.workflowStage} />
                      {incident.activeDispatch?.status === 'EnRoute' &&
                      incident.activeDispatch.estimatedArrivalAt ? (
                        <span className="text-xs text-accent">
                          Dự kiến{' '}
                          {formatShortTime(
                            incident.activeDispatch.estimatedArrivalAt,
                          )}
                        </span>
                      ) : null}
                    </div>
                  </Table.Cell>
                  <Table.Cell>
                    {incident.assignedOperatorName ?? 'Chưa có'}
                  </Table.Cell>
                  <Table.Cell>
                    <span
                      className={
                        incident.isOverdue
                          ? 'text-xs font-semibold text-danger'
                          : 'text-xs text-muted'
                      }
                    >
                      {formatIncidentDateTime(incident.dueAt)}
                      {incident.isOverdue ? ' · Quá hạn' : ''}
                    </span>
                  </Table.Cell>
                  <Table.Cell>
                    <IncidentStatusChip status={incident.status} />
                  </Table.Cell>
                  <Table.Cell>
                    <Button
                      aria-label={`Chi tiết sự cố ${incident.referenceCode}`}
                      size="sm"
                      variant="ghost"
                      onPress={() => openIncidentById(incident.id)}
                    >
                      Chi tiết
                      <ChevronRight aria-hidden="true" className="size-4" />
                    </Button>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
    );
  };

  return (
    <section className="mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-5">
      {summary ? (
        <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Mới tiếp nhận', value: summary.open, tone: 'text-accent' },
            {
              label: 'Đang xử lý',
              value: summary.investigating,
              tone: 'text-warning',
            },
            {
              label: 'Chờ tới tủ',
              value: summary.queuedForSiteVisit,
              tone: 'text-warning',
            },
            {
              label: 'Đang đến / Tại tủ',
              value: summary.enRoute + summary.onSite,
              tone: 'text-accent',
            },
            {
              label: 'Quá hạn / Chuyển cấp',
              value: summary.overdue || summary.escalated,
              tone: 'text-danger',
            },
            {
              label: 'Đã giải quyết',
              value: summary.resolved,
              tone: 'text-success',
            },
          ].map((kpi) => (
            <Card key={kpi.label} className="min-w-0">
              <Card.Content className="p-3.5">
                <p className="break-words text-xs text-muted">{kpi.label}</p>
                <p className={`mt-1 text-2xl font-bold ${kpi.tone}`}>
                  {kpi.value}
                </p>
              </Card.Content>
            </Card>
          ))}
        </div>
      ) : null}

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <Tabs
          className="w-full min-w-0 max-w-full sm:w-auto"
          selectedKey={activeTab}
          onSelectionChange={(key) => setActiveTab(key as IncidentPageTab)}
        >
          <Tabs.ListContainer className="w-full min-w-0 max-w-full">
            <Tabs.List
              aria-label="Chế độ xem sự cố"
              className="!flex !w-full !min-w-0 !flex-wrap items-stretch gap-1 sm:!w-auto sm:!flex-nowrap"
            >
              {isAdmin ? (
                <>
                  <Tabs.Tab className={INCIDENT_TAB_CLASS} id="dispatch">
                    Cần điều phối ({dispatches.length})
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab className={INCIDENT_TAB_CLASS} id="incidents">
                    Sự cố đang mở ({openTabCount})
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab className={INCIDENT_TAB_CLASS} id="resolved">
                    Đã giải quyết ({resolvedTabCount})
                    <Tabs.Indicator />
                  </Tabs.Tab>
                </>
              ) : (
                <>
                  <Tabs.Tab className={INCIDENT_TAB_CLASS} id="open">
                    Cần tiếp nhận ({openTabCount})
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab className={INCIDENT_TAB_CLASS} id="investigating">
                    Đang xử lý ({investigatingTabCount})
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab className={INCIDENT_TAB_CLASS} id="dispatch">
                    Chuyến đến tủ ({dispatches.length})
                    <Tabs.Indicator />
                  </Tabs.Tab>
                </>
              )}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          {!isAdmin && activeTab === 'dispatch' ? (
            <Button
              size="sm"
              variant={assignedToMeOnly ? 'primary' : 'secondary'}
              onPress={() => setAssignedToMeOnly((prev) => !prev)}
            >
              Chuyến của tôi
            </Button>
          ) : null}
          {isAdmin && activeTab === 'incidents' ? (
            <Button
              size="sm"
              variant={statusFilter === 'Open' ? 'primary' : 'secondary'}
              onPress={() =>
                setStatusFilter((prev) => (prev === 'Open' ? 'all' : 'Open'))
              }
            >
              Chưa tiếp nhận
            </Button>
          ) : null}
          {isAdmin && activeTab === 'incidents' ? (
            <Button
              size="sm"
              variant={statusFilter === 'Escalated' ? 'primary' : 'secondary'}
              onPress={() =>
                setStatusFilter((prev) =>
                  prev === 'Escalated' ? 'all' : 'Escalated',
                )
              }
            >
              Chuyển cấp
            </Button>
          ) : null}
          <Button
            isDisabled={
              incidentsState.status === 'loading' ||
              dispatchState.status === 'loading'
            }
            variant="secondary"
            onPress={refreshAll}
          >
            <ArrowRotateRight aria-hidden="true" className="size-4" />
            Làm mới
          </Button>
        </div>
      </div>

      {activeTab === 'dispatch' ? (
        renderDispatchQueue()
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <SearchField
              fullWidth
              aria-label="Tìm theo mã, tiêu đề, tủ hoặc nhân viên"
              className="sm:max-w-xs"
              value={keyword}
              variant="secondary"
              onChange={setKeyword}
            >
              <SearchField.Group>
                <SearchField.SearchIcon>
                  <Magnifier aria-hidden="true" className="size-4" />
                </SearchField.SearchIcon>
                <SearchField.Input placeholder="Tìm mã INC, tiêu đề, mã tủ..." />
                <SearchField.ClearButton aria-label="Xóa từ khóa">
                  <Xmark aria-hidden="true" className="size-4" />
                </SearchField.ClearButton>
              </SearchField.Group>
            </SearchField>

            {isAdmin && activeTab === 'incidents' ? (
              <Select
                aria-label="Lọc theo trạng thái"
                className="w-full sm:w-48"
                value={statusFilter}
                variant="secondary"
                onChange={(value) =>
                  setStatusFilter(value as IncidentStatusFilter)
                }
              >
                <Select.Trigger>
                  <Funnel aria-hidden="true" className="size-4 text-accent" />
                  <Select.Value />
                  <Select.Indicator>
                    <ChevronDown aria-hidden="true" className="size-4" />
                  </Select.Indicator>
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {INCIDENT_OPEN_STATUS_FILTER_OPTIONS.map((option) => (
                      <ListBox.Item
                        key={option.value}
                        id={option.value}
                        textValue={option.label}
                      >
                        {option.label}
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            ) : null}

            <Select
              aria-label="Lọc theo loại sự cố"
              className="w-full sm:w-44"
              value={typeFilter}
              variant="secondary"
              onChange={(value) => setTypeFilter(String(value))}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator>
                  <ChevronDown aria-hidden="true" className="size-4" />
                </Select.Indicator>
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  <ListBox.Item id="all" textValue="Tất cả loại">
                    Tất cả loại
                  </ListBox.Item>
                  {Object.entries(INCIDENT_TYPE_LABELS).map(([key, label]) => (
                    <ListBox.Item key={key} id={key} textValue={label}>
                      {label}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>

            <Select
              aria-label="Lọc theo hình thức xử lý"
              className="w-full sm:w-44"
              value={siteFilter}
              variant="secondary"
              onChange={(value) =>
                setSiteFilter(value as 'all' | 'site' | 'remote')
              }
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator>
                  <ChevronDown aria-hidden="true" className="size-4" />
                </Select.Indicator>
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  <ListBox.Item id="all" textValue="Mọi hình thức">
                    Mọi hình thức
                  </ListBox.Item>
                  <ListBox.Item id="site" textValue="Cần đến tủ">
                    Cần đến tủ
                  </ListBox.Item>
                  <ListBox.Item id="remote" textValue="Xử lý từ xa">
                    Xử lý từ xa
                  </ListBox.Item>
                </ListBox>
              </Select.Popover>
            </Select>

            {isAdmin && operators.length > 0 ? (
              <Select
                aria-label="Lọc theo nhân viên phụ trách"
                className="w-full sm:w-52"
                value={operatorFilter}
                variant="secondary"
                onChange={(value) => setOperatorFilter(String(value))}
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator>
                    <ChevronDown aria-hidden="true" className="size-4" />
                  </Select.Indicator>
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item id="all" textValue="Tất cả nhân viên">
                      Tất cả nhân viên
                    </ListBox.Item>
                    {operators.map((op) => (
                      <ListBox.Item key={op.id} id={op.id} textValue={op.name}>
                        {op.name}
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            ) : null}
          </div>

          {renderIncidentsTable()}
        </>
      )}

      {selectedId ? (
        <IncidentDetailDrawer
          key={selectedId}
          incidentId={selectedId}
          isOpen={isDrawerOpen}
          onChanged={handleIncidentChanged}
          onOpenChange={setIsDrawerOpen}
        />
      ) : null}

      <AlertDialog>
        <AlertDialog.Backdrop
          isDismissable={!modalBusy}
          isOpen={dispatchModal !== null}
          onOpenChange={(open) => {
            if (!open && !modalBusy) setDispatchModal(null);
          }}
        >
          <AlertDialog.Container size="sm">
            <AlertDialog.Dialog>
              <AlertDialog.Header>
                <AlertDialog.Heading>
                  {dispatchModal?.kind === 'assign'
                    ? `Giao chuyến xử lý tủ ${dispatchModal.dispatch.lockerCode}`
                    : dispatchModal?.kind === 'arrive'
                      ? `Xác nhận đã tới tủ ${dispatchModal.dispatch.lockerCode}`
                      : `Hoàn tất chuyến xử lý tủ ${dispatchModal?.dispatch.lockerCode ?? ''}`}
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body className="space-y-4">
                {dispatchModal?.kind === 'assign' ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted">
                      Chọn nhân viên vận hành có quyền phụ trách tủ{' '}
                      <strong>{dispatchModal.dispatch.lockerCode}</strong>.
                    </p>
                    {candidatesLoading ? (
                      <Skeleton className="h-10 w-full rounded-xl" />
                    ) : assignCandidates.length === 0 ? (
                      <Alert status="warning">
                        <Alert.Content>
                          <Alert.Description>
                            Chưa có nhân viên vận hành nào đang được phân công tại tủ này.
                          </Alert.Description>
                        </Alert.Content>
                      </Alert>
                    ) : (
                      <Select
                        aria-label="Chọn nhân viên đi tủ"
                        className="w-full"
                        value={assignCandidateId || undefined}
                        variant="secondary"
                        onChange={(val) => setAssignCandidateId(String(val))}
                      >
                        <Select.Trigger>
                          <Select.Value />
                          <Select.Indicator>
                            <ChevronDown aria-hidden="true" className="size-4" />
                          </Select.Indicator>
                        </Select.Trigger>
                        <Select.Popover>
                          <ListBox>
                            {assignCandidates.map((op) => (
                              <ListBox.Item
                                key={op.id}
                                id={op.id}
                                textValue={op.name}
                              >
                                {op.name}
                              </ListBox.Item>
                            ))}
                          </ListBox>
                        </Select.Popover>
                      </Select>
                    )}
                  </div>
                ) : dispatchModal?.kind === 'arrive' ? (
                  <p className="text-sm text-muted">
                    Xác nhận bạn đã có mặt tại tủ{' '}
                    <strong>{dispatchModal.dispatch.lockerCode}</strong>. Hệ
                    thống sẽ thông báo tới toàn bộ cư dân đang chờ tại tủ này.
                  </p>
                ) : dispatchModal?.kind === 'complete' ? (
                  <p className="text-sm text-muted">
                    Sự cố trong chuyến cần có kết quả, phiếu bảo trì đang mở
                    hoặc chuyển cấp thủ công. Với sự cố tự chuyển cấp do quá
                    hạn, hãy tiếp nhận và ghi hướng xử lý trước khi kết thúc
                    chuyến.
                  </p>
                ) : null}

                <TextField
                  fullWidth
                  isDisabled={modalBusy}
                  isRequired={false}
                  value={modalText}
                  onChange={setModalText}
                >
                  <Label>
                    {dispatchModal?.kind === 'complete'
                      ? 'Kết quả xử lý tại tủ'
                      : 'Ghi chú nội bộ (không bắt buộc)'}
                  </Label>
                  <TextArea
                    placeholder={
                      dispatchModal?.kind === 'complete'
                        ? 'Ví dụ: Đã kiểm tra khóa ngăn và reset tủ thành công...'
                        : 'Ví dụ: Ghi chú phối hợp nội bộ...'
                    }
                    rows={3}
                  />
                </TextField>

                {modalError ? (
                  <Alert role="alert" status="danger">
                    <Alert.Indicator>
                      <CircleExclamation
                        aria-hidden="true"
                        className="size-5"
                      />
                    </Alert.Indicator>
                    <Alert.Content>
                      <Alert.Description>{modalError}</Alert.Description>
                    </Alert.Content>
                  </Alert>
                ) : null}
              </AlertDialog.Body>
              <AlertDialog.Footer>
                <Button
                  isDisabled={modalBusy}
                  variant="ghost"
                  onPress={() => setDispatchModal(null)}
                >
                  Hủy
                </Button>
                <Button
                  isDisabled={modalBusy}
                  variant="primary"
                  onPress={() => void submitDispatchModal()}
                >
                  {modalBusy ? 'Đang lưu...' : 'Xác nhận'}
                </Button>
              </AlertDialog.Footer>
            </AlertDialog.Dialog>
          </AlertDialog.Container>
        </AlertDialog.Backdrop>
      </AlertDialog>

      <DispatchDepartureDialog
        dispatch={departureModal?.dispatch ?? null}
        isOpen={departureModal !== null}
        mode={departureModal?.mode ?? 'depart'}
        onOpenChange={(open) => {
          if (!open) setDepartureModal(null);
        }}
        onSuccess={() => {
          refreshAll();
        }}
      />
    </section>
  );
}
