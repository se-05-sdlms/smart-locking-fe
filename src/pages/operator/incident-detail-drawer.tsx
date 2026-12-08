import type {
  IncidentDetail,
  IncidentPriority,
  IncidentTransition,
  IncidentWorkflowStage,
  LockerDispatchStatus,
} from '@/types/incident';
import type {
  OperatorCompartment,
  OperatorLocker,
  OperatorLockerDetail,
} from '@/types/operator-locker';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  AlertDialog,
  Button,
  Card,
  Chip,
  Description,
  Drawer,
  FieldError,
  Label,
  ListBox,
  Select,
  Separator,
  Skeleton,
  TextArea,
  TextField,
  Typography,
  toast,
} from '@heroui/react';
import ArrowRotateRight from '@gravity-ui/icons/ArrowRotateRight';
import ChevronDown from '@gravity-ui/icons/ChevronDown';
import CircleCheck from '@gravity-ui/icons/CircleCheck';
import CircleExclamation from '@gravity-ui/icons/CircleExclamation';
import LockOpen from '@gravity-ui/icons/LockOpen';
import Xmark from '@gravity-ui/icons/Xmark';

import {
  DispatchDepartureDialog,
  type DispatchDepartureDialogTarget,
} from './dispatch-departure-dialog';
import { EmergencyUnlockDialog } from './emergency-unlock-dialog';
import { IncidentLockerStatusCard } from './incident-locker-status-card';

import {
  INCIDENT_PRIORITY_DISPLAY,
  INCIDENT_SOURCE_LABELS,
  INCIDENT_STATUS_DISPLAY,
  INCIDENT_TEXT_MAX_LENGTH,
  INCIDENT_TRANSITION_TEXT,
  INCIDENT_WORKFLOW_STAGE_DISPLAY,
  LOCKER_DISPATCH_STATUS_DISPLAY,
} from '@/constants/incident';
import { useAuth } from '@/auth/auth-context';
import { useAsyncResource } from '@/hooks/use-async-resource';
import { maintenanceFormHref } from '@/services/maintenance-service';
import { getLockerDetail } from '@/services/operator-locker-service';
import {
  addIncidentAction,
  arriveLockerDispatch,
  assignIncidentOperator,
  canAddIncidentAction,
  formatIncidentActionType,
  formatIncidentType,
  getAllowedTransitions,
  getIncidentDetail,
  getIncidentLoadErrorMessage,
  getIncidentMutationErrorMessage,
  listActiveOperators,
  type OperatorOption,
  requestIncidentSiteVisit,
  updateIncidentStatus,
  validateIncidentText,
} from '@/services/incident-service';

const dateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
});

const timeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeStyle: 'short',
});

export function formatIncidentDateTime(value: string | null | undefined) {
  if (!value) return '—';

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? '—' : dateTimeFormatter.format(date);
}

export function formatShortTime(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? '—' : timeFormatter.format(date);
}

function DisplayChip({
  display,
}: {
  display: { color: React.ComponentProps<typeof Chip>['color']; label: string };
}) {
  return (
    <Chip color={display.color} size="sm" variant="soft">
      {display.label}
    </Chip>
  );
}

export function IncidentStatusChip({
  status,
}: {
  status: IncidentDetail['status'];
}) {
  return <DisplayChip display={INCIDENT_STATUS_DISPLAY[status]} />;
}

export function WorkflowStageChip({ stage }: { stage: IncidentWorkflowStage }) {
  return (
    <DisplayChip
      display={
        INCIDENT_WORKFLOW_STAGE_DISPLAY[stage] ??
        INCIDENT_WORKFLOW_STAGE_DISPLAY.Unknown
      }
    />
  );
}

export function PriorityChip({ priority }: { priority: IncidentPriority }) {
  return (
    <DisplayChip
      display={
        INCIDENT_PRIORITY_DISPLAY[priority] ?? INCIDENT_PRIORITY_DISPLAY.Medium
      }
    />
  );
}

export function DispatchStatusChip({
  status,
}: {
  status: LockerDispatchStatus;
}) {
  return (
    <DisplayChip
      display={
        LOCKER_DISPATCH_STATUS_DISPLAY[status] ??
        LOCKER_DISPATCH_STATUS_DISPLAY.Unknown
      }
    />
  );
}

export function ErrorAlert({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Alert role="alert" status="danger">
      <Alert.Indicator>
        <CircleExclamation aria-hidden="true" className="size-5" />
      </Alert.Indicator>
      <Alert.Content>
        <Alert.Description>{message}</Alert.Description>
      </Alert.Content>
      {onRetry ? (
        <Button size="sm" variant="secondary" onPress={onRetry}>
          <ArrowRotateRight aria-hidden="true" className="size-4" />
          Thử lại
        </Button>
      ) : null}
    </Alert>
  );
}

export function OptionSelect({
  ariaLabel,
  className,
  options,
  prefix,
  value,
  onChange,
}: {
  ariaLabel: string;
  className?: string;
  options: ReadonlyArray<{ id: string; label: string }>;
  prefix?: React.ReactNode;
  value: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      aria-label={ariaLabel}
      className={className}
      value={value}
      variant="secondary"
      onChange={(next) => onChange(String(next))}
    >
      <Select.Trigger>
        {prefix}
        <Select.Value />
        <Select.Indicator>
          <ChevronDown aria-hidden="true" className="size-4" />
        </Select.Indicator>
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map((option) => (
            <ListBox.Item
              key={option.id}
              id={option.id}
              textValue={option.label}
            >
              {option.label}
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(7.5rem,0.75fr)_1.25fr] gap-4 py-2">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-sm font-medium text-foreground">
        {children}
      </dd>
    </div>
  );
}

function Timeline({ incident }: { incident: IncidentDetail }) {
  if (!incident.actions.length) {
    return <p className="text-sm text-muted">Chưa có hoạt động nào.</p>;
  }

  return (
    <ol aria-label="Dòng thời gian xử lý" className="space-y-4">
      {incident.actions.map((action) => (
        <li key={action.id} className="border-l-2 border-border pl-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">
              {formatIncidentActionType(action.actionType)}
            </span>
            {action.toStatus ? (
              <IncidentStatusChip status={action.toStatus} />
            ) : null}
          </div>
          <p className="mt-1 text-xs text-muted">
            {action.actionByName} · {formatIncidentDateTime(action.createdAt)}
          </p>
          {action.notes ? (
            <p className="mt-2 whitespace-pre-wrap text-sm">{action.notes}</p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export type IncidentChangedEvent = {
  kind: 'acknowledged' | 'other';
  incident?: IncidentDetail;
};

type IncidentDetailDrawerProps = {
  incidentId: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Called after a successful mutation so the list and dispatch queue can refresh. */
  onChanged: (event?: IncidentChangedEvent) => void;
};

export function IncidentDetailDrawer({
  incidentId,
  isOpen,
  onOpenChange,
  onChanged,
}: IncidentDetailDrawerProps) {
  const load = useCallback(
    (signal: AbortSignal) => getIncidentDetail(incidentId, signal),
    [incidentId],
  );
  const { state, setState, reload } = useAsyncResource(
    load,
    getIncidentLoadErrorMessage,
    [incidentId],
  );
  const incident = state.data;
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'Administrator';

  const [note, setNote] = useState('');
  const [noteSubmitted, setNoteSubmitted] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);

  const [pendingTransition, setPendingTransition] = useState<{
    status: IncidentTransition;
    slaEscalationId?: string;
  } | null>(null);
  const transition = pendingTransition?.status ?? null;
  const [transitionText, setTransitionText] = useState('');
  const [transitionSubmitted, setTransitionSubmitted] = useState(false);
  const [transitionError, setTransitionError] = useState('');
  const [isChangingStatus, setIsChangingStatus] = useState(false);

  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [siteVisitPromptOpen, setSiteVisitPromptOpen] = useState(false);
  const [siteVisitReason, setSiteVisitReason] = useState('');
  const [dispatchEtaMode, setDispatchEtaMode] = useState<
    'depart' | 'update_eta' | 'start_incident' | null
  >(null);

  const [operators, setOperators] = useState<OperatorOption[]>([]);
  const [selectedOperatorId, setSelectedOperatorId] = useState('');

  const [unlockTarget, setUnlockTarget] = useState<{
    locker: OperatorLocker;
    compartment: OperatorCompartment;
  } | null>(null);
  const [isLoadingUnlock, setIsLoadingUnlock] = useState(false);

  const [lockerDetail, setLockerDetail] = useState<OperatorLockerDetail | null>(
    null,
  );
  const [lockerStatus, setLockerStatus] = useState<
    'idle' | 'loading' | 'success' | 'error'
  >('idle');
  const [lockerError, setLockerError] = useState('');
  const [lockerRefreshKey, setLockerRefreshKey] = useState(0);

  const reloadLocker = useCallback(() => {
    setLockerRefreshKey((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!isOpen || !incident?.lockerId) {
      return;
    }

    const controller = new AbortController();

    setLockerStatus('loading');
    setLockerError('');
    if (lockerDetail && lockerDetail.id !== incident.lockerId) {
      setLockerDetail(null);
    }

    void getLockerDetail(incident.lockerId, controller.signal)
      .then((detail) => {
        if (controller.signal.aborted) return;
        setLockerDetail(detail);
        setLockerStatus('success');
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setLockerStatus('error');
        setLockerError(getIncidentLoadErrorMessage(error));
      });

    return () => controller.abort();
  }, [isOpen, incident?.lockerId, lockerRefreshKey]);

  const pending = useRef(false);

  useEffect(() => {
    if (!isAdmin || !isOpen) return;
    const controller = new AbortController();

    void listActiveOperators(controller.signal)
      .then((list) => setOperators(list))
      .catch(() => undefined);

    return () => controller.abort();
  }, [isAdmin, isOpen]);

  useEffect(() => {
    if (incident?.assignedOperatorUserId) {
      setSelectedOperatorId(incident.assignedOperatorUserId);
    }
  }, [incident?.assignedOperatorUserId]);

  const applyUpdate = (
    updated: IncidentDetail,
    kind: IncidentChangedEvent['kind'] = 'other',
  ) => {
    setState({ status: 'success', data: updated });
    onChanged({ kind, incident: updated });
  };

  const saveNote = async () => {
    setNoteSubmitted(true);
    if (!incident || validateIncidentText(note, true) || pending.current)
      return;

    pending.current = true;
    setIsSavingNote(true);
    setNoteError('');

    try {
      applyUpdate(await addIncidentAction(incident.id, note));
      setNote('');
      setNoteSubmitted(false);
      toast.success('Đã ghi nhận hành động', {
        indicator: <CircleCheck aria-hidden="true" className="size-5" />,
      });
    } catch (error) {
      setNoteError(getIncidentMutationErrorMessage(error));
    } finally {
      pending.current = false;
      setIsSavingNote(false);
    }
  };

  const openTransition = (next: IncidentTransition) => {
    setPendingTransition({
      status: next,
      slaEscalationId:
        next === 'Investigating'
          ? (incident?.slaEscalationId ?? undefined)
          : undefined,
    });
    setTransitionText('');
    setTransitionSubmitted(false);
    setTransitionError('');
  };

  const closeTransition = () => {
    if (isChangingStatus) return;
    setPendingTransition(null);
  };

  const isReopeningEscalated =
    isAdmin &&
    incident?.status === 'Escalated' &&
    transition === 'Investigating';
  const transitionCopy = transition
    ? isReopeningEscalated
      ? {
          ...INCIDENT_TRANSITION_TEXT[transition],
          button: 'Tiếp nhận điều tra',
          title: 'Tiếp nhận điều tra sự cố',
          confirm: 'Tiếp nhận điều tra',
        }
      : INCIDENT_TRANSITION_TEXT[transition]
    : null;
  const transitionValidation = transition
    ? validateIncidentText(
        transitionText,
        INCIDENT_TRANSITION_TEXT[transition].fieldRequired,
      )
    : undefined;

  const confirmTransition = async () => {
    setTransitionSubmitted(true);
    if (!incident || !transition || transitionValidation || pending.current) {
      return;
    }

    pending.current = true;
    setIsChangingStatus(true);
    setTransitionError('');

    try {
      const slaEscalationId = pendingTransition?.slaEscalationId;
      const isAcknowledging =
        incident.status === 'Open' || Boolean(slaEscalationId);
      const updated = await updateIncidentStatus(
        incident.id,
        transition,
        transitionText,
        slaEscalationId,
      );

      applyUpdate(
        updated,
        transition === 'Investigating' && isAcknowledging
          ? 'acknowledged'
          : 'other',
      );
      toast.success(INCIDENT_TRANSITION_TEXT[transition].success, {
        description: incident.title,
        indicator: <CircleCheck aria-hidden="true" className="size-5" />,
      });
      setPendingTransition(null);
    } catch (error) {
      setTransitionError(getIncidentMutationErrorMessage(error));
      if (pendingTransition?.slaEscalationId) {
        reload();
        onChanged();
      }
    } finally {
      pending.current = false;
      setIsChangingStatus(false);
    }
  };

  const runAction = async (fn: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setActionBusy(true);
    setActionError('');
    try {
      await fn();
    } catch (error) {
      setActionError(getIncidentMutationErrorMessage(error));
    } finally {
      pending.current = false;
      setActionBusy(false);
    }
  };

  const handleRequestSiteVisit = () => {
    if (!incident) return;
    const reason = siteVisitReason.trim();

    if (!reason) {
      setActionError('Vui lòng nhập lý do cần nhân viên tới tủ.');

      return;
    }

    return runAction(async () => {
      applyUpdate(await requestIncidentSiteVisit(incident.id, reason));
      setSiteVisitPromptOpen(false);
      setSiteVisitReason('');
      toast.success('Đã xếp lịch nhân viên đến tủ', {
        description: incident.lockerCode,
        indicator: <CircleCheck aria-hidden="true" className="size-5" />,
      });
    });
  };

  const handleArriveDispatch = () => {
    const activeDispatch = incident?.activeDispatch;

    if (!incident || !activeDispatch) return;

    return runAction(async () => {
      await arriveLockerDispatch(activeDispatch.id);
      toast.success('Đã xác nhận có mặt tại tủ', {
        description: incident.lockerCode,
        indicator: <CircleCheck aria-hidden="true" className="size-5" />,
      });
      reload();
      onChanged({ kind: 'other', incident });
    });
  };

  const handleAssignOperator = () => {
    if (!incident || !selectedOperatorId) return;

    return runAction(async () => {
      applyUpdate(
        await assignIncidentOperator(incident.id, selectedOperatorId),
      );
      toast.success('Đã cập nhật người phụ trách sự cố', {
        indicator: <CircleCheck aria-hidden="true" className="size-5" />,
      });
    });
  };

  const handleOpenEmergencyUnlock = async () => {
    if (!incident?.lockerCompartmentId || isLoadingUnlock) return;
    if (lockerDetail && lockerDetail.id === incident.lockerId) {
      const cachedCompartment = lockerDetail.compartments.find(
        (c) => c.id === incident.lockerCompartmentId,
      );

      if (cachedCompartment) {
        setUnlockTarget({ locker: lockerDetail, compartment: cachedCompartment });

        return;
      }
    }
    setIsLoadingUnlock(true);
    setActionError('');
    try {
      const detail = await getLockerDetail(incident.lockerId);
      const compartment = detail.compartments.find(
        (c) => c.id === incident.lockerCompartmentId,
      );

      if (!compartment) {
        setActionError('Không tìm thấy thông tin ngăn tủ để mở khẩn cấp.');

        return;
      }
      setUnlockTarget({ locker: detail, compartment });
    } catch (error) {
      setActionError(getIncidentMutationErrorMessage(error));
    } finally {
      setIsLoadingUnlock(false);
    }
  };

  const isAllowed = (action: string) =>
    incident
      ? incident.allowedActions === null
        ? true
        : incident.allowedActions.includes(action)
      : false;
  const rawTransitions = incident
    ? getAllowedTransitions(incident.status, user?.role)
    : [];
  const canClaimSlaEscalation =
    incident?.status === 'Escalated' &&
    Boolean(incident.slaEscalationId) &&
    isAllowed('acknowledge');
  const transitions: IncidentTransition[] = canClaimSlaEscalation
    ? ['Investigating']
    : incident
      ? incident.allowedActions !== null
        ? rawTransitions.filter((next) => {
            if (next === 'Investigating') {
              return incident.status === 'Open'
                ? isAllowed('acknowledge')
                : isAllowed('reopen');
            }
            if (next === 'Resolved') return isAllowed('resolve');
            if (next === 'Escalated') return isAllowed('escalate');

            return false;
          })
        : rawTransitions
      : [];
  const canAddAction = incident
    ? incident.allowedActions !== null
      ? incident.allowedActions.includes('add_note')
      : canAddIncidentAction(incident.status, user?.role)
    : false;
  const hasOpenMaintenance = Boolean(
    incident?.linkedMaintenanceRequestId &&
      incident?.linkedMaintenanceStatus &&
      (incident.linkedMaintenanceStatus === 'Open' ||
        incident.linkedMaintenanceStatus === 'InProgress'),
  );
  const isBlockedByMaintenance = Boolean(
    incident?.workflowStage === 'WaitingMaintenance' || hasOpenMaintenance,
  );
  const canStartSiteVisitInDrawer = Boolean(
    incident &&
      !isAdmin &&
      incident.status === 'Investigating' &&
      !isBlockedByMaintenance &&
      isAllowed('start_site_visit'),
  );
  const dispatchDialogTarget: DispatchDepartureDialogTarget | null =
    incident && dispatchEtaMode === 'start_incident'
      ? {
          id: incident.id,
          lockerCode: incident.lockerCode,
          estimatedMinutes: null,
          openIncidentCount:
            incident.activeDispatch?.affectedIncidentCount ?? 1,
        }
      : incident?.activeDispatch && dispatchEtaMode
        ? {
            id: incident.activeDispatch.id,
            lockerCode: incident.lockerCode,
            estimatedMinutes: incident.activeDispatch.estimatedMinutes,
            openIncidentCount: incident.activeDispatch.affectedIncidentCount,
          }
        : null;

  return (
    <>
      <Drawer isOpen={isOpen} onOpenChange={onOpenChange}>
        <Drawer.Backdrop>
          <Drawer.Content placement="right">
            <Drawer.Dialog className="w-full sm:max-w-xl">
              <Drawer.CloseTrigger aria-label="Đóng chi tiết sự cố">
                <Xmark aria-hidden="true" className="size-5" />
              </Drawer.CloseTrigger>
              <Drawer.Header>
                <Drawer.Heading>
                  Chi tiết sự cố{' '}
                  {incident?.referenceCode ? `· ${incident.referenceCode}` : ''}
                </Drawer.Heading>
              </Drawer.Header>
              <Drawer.Body>
                {state.status === 'loading' && !incident ? (
                  <div
                    aria-busy="true"
                    aria-label="Đang tải chi tiết sự cố"
                    className="space-y-3"
                  >
                    <Skeleton className="h-6 w-2/3 rounded-lg" />
                    <Skeleton className="h-24 w-full rounded-xl" />
                    <Skeleton className="h-40 w-full rounded-xl" />
                  </div>
                ) : null}

                {state.status === 'error' && !incident ? (
                  <div className="space-y-3">
                    <ErrorAlert message={state.message} />
                    <Button size="sm" variant="secondary" onPress={reload}>
                      <ArrowRotateRight aria-hidden="true" className="size-4" />
                      Thử lại
                    </Button>
                  </div>
                ) : null}

                {incident ? (
                  <div className="space-y-5">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <IncidentStatusChip status={incident.status} />
                        <WorkflowStageChip stage={incident.workflowStage} />
                        <PriorityChip priority={incident.priority} />
                        <Chip size="sm" variant="soft">
                          {formatIncidentType(incident.type)}
                        </Chip>
                        {incident.isOverdue ? (
                          <Chip color="danger" size="sm" variant="soft">
                            Quá hạn SLA
                          </Chip>
                        ) : null}
                      </div>
                      <Typography type="h5">{incident.title}</Typography>
                      <p className="whitespace-pre-wrap text-sm">
                        {incident.description}
                      </p>
                      {incident.evidenceUrl ? (
                        <a
                          className="inline-block text-xs font-medium text-accent underline underline-offset-2"
                          href={incident.evidenceUrl}
                          rel="noreferrer"
                          target="_blank"
                        >
                          Xem ảnh bằng chứng đính kèm
                        </a>
                      ) : null}
                    </div>

                    {incident.activeDispatch ? (
                      <Card className="border border-accent/25 bg-accent/5">
                        <Card.Content className="space-y-3 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <DispatchStatusChip
                                status={incident.activeDispatch.status}
                              />
                              <span className="text-xs text-muted">
                                {incident.activeDispatch.affectedIncidentCount}{' '}
                                sự cố cùng tủ đang ghép chuyến
                              </span>
                            </div>
                            {incident.activeDispatch.operatorName ? (
                              <span className="text-xs font-semibold">
                                Phụ trách:{' '}
                                {incident.activeDispatch.operatorName}
                              </span>
                            ) : null}
                          </div>

                          {incident.activeDispatch.status === 'EnRoute' ? (
                            incident.activeDispatch.estimatedArrivalAt ? (
                              <p className="text-sm">
                                Dự kiến có mặt tại tủ lúc{' '}
                                <strong>
                                  {formatShortTime(
                                    incident.activeDispatch.estimatedArrivalAt,
                                  )}
                                </strong>
                                {incident.activeDispatch.estimatedMinutes
                                  ? ` (${incident.activeDispatch.estimatedMinutes} phút)`
                                  : ''}
                                .
                              </p>
                            ) : (
                              <p className="text-sm text-muted">
                                Đang di chuyển tới tủ · Chưa có giờ dự kiến.
                              </p>
                            )
                          ) : null}

                          {incident.activeDispatch.status === 'Queued' ? (
                            <p className="text-xs text-muted">
                              {incident.activeDispatch.operatorUserId &&
                              incident.activeDispatch.operatorUserId !==
                                user?.id ? (
                                <>
                                  Chuyến chờ đang do{' '}
                                  <strong>
                                    {incident.activeDispatch.operatorName ??
                                      'nhân viên khác'}
                                  </strong>{' '}
                                  phụ trách.
                                </>
                              ) : isAdmin &&
                                !incident.activeDispatch.operatorUserId ? (
                                'Chuyến đang chờ — Operator phụ trách tủ có thể tự bấm Bắt đầu đến tủ hoặc Admin giao chuyến.'
                              ) : isBlockedByMaintenance ? (
                                incident.activeDispatch.operatorUserId ===
                                user?.id ? (
                                  'Chuyến chờ đang giao cho bạn, nhưng phiếu này đang chờ hoàn tất phiếu bảo trì.'
                                ) : (
                                  'Phiếu này đang chờ hoàn tất phiếu bảo trì — chuyến chờ của tủ vẫn giữ cho các sự cố khác cùng tủ.'
                                )
                              ) : incident.status === 'Open' ? (
                                incident.activeDispatch.operatorUserId ===
                                user?.id ? (
                                  'Chuyến chờ đang giao cho bạn — hãy bấm Tiếp nhận xử lý trước khi bắt đầu đến tủ.'
                                ) : (
                                  'Chuyến đang chờ xuất phát — hãy bấm Tiếp nhận xử lý trước khi bắt đầu đến tủ.'
                                )
                              ) : canStartSiteVisitInDrawer ? (
                                incident.activeDispatch.operatorUserId ===
                                user?.id ? (
                                  'Chuyến đã giao cho bạn — bấm Bắt đầu đến tủ và chọn giờ dự kiến khi xuất phát.'
                                ) : (
                                  'Chuyến đang chờ xuất phát — bạn có thể bấm Bắt đầu đến tủ và chọn giờ dự kiến.'
                                )
                              ) : incident.activeDispatch.operatorUserId ===
                                user?.id ? (
                                'Chuyến chờ đang giao cho bạn.'
                              ) : (
                                'Chuyến đang chờ xuất phát.'
                              )}
                            </p>
                          ) : null}

                          {incident.activeDispatch.status === 'EnRoute' &&
                          incident.activeDispatch.operatorUserId &&
                          incident.activeDispatch.operatorUserId !==
                            user?.id ? (
                            <p className="text-xs text-muted">
                              <strong>
                                {incident.activeDispatch.operatorName ??
                                  'Nhân viên vận hành'}
                              </strong>{' '}
                              đang di chuyển tới tủ.
                            </p>
                          ) : null}

                          {incident.activeDispatch.status === 'OnSite' ? (
                            <p className="text-sm">
                              {incident.activeDispatch.arrivedAt ? (
                                <>
                                  Đã có mặt tại tủ từ{' '}
                                  <strong>
                                    {formatShortTime(
                                      incident.activeDispatch.arrivedAt,
                                    )}
                                  </strong>
                                  .{' '}
                                </>
                              ) : null}
                              Kiểm tra và ghi kết quả cho từng sự cố.
                            </p>
                          ) : null}

                          {incident.status !== 'Resolved' && !isAdmin ? (
                            <div className="flex flex-wrap gap-2">
                              {incident.activeDispatch.status === 'Queued' &&
                              (!incident.activeDispatch.operatorUserId ||
                                incident.activeDispatch.operatorUserId ===
                                  user?.id) &&
                              canStartSiteVisitInDrawer ? (
                                <Button
                                  isDisabled={actionBusy}
                                  size="sm"
                                  variant="primary"
                                  onPress={() =>
                                    setDispatchEtaMode('start_incident')
                                  }
                                >
                                  Bắt đầu đến tủ
                                </Button>
                              ) : null}
                              {incident.activeDispatch.status === 'EnRoute' &&
                              incident.activeDispatch.operatorUserId ===
                                user?.id ? (
                                <>
                                  {isAllowed('arrive_dispatch') ? (
                                    <Button
                                      isDisabled={actionBusy}
                                      size="sm"
                                      variant="primary"
                                      onPress={() =>
                                        void handleArriveDispatch()
                                      }
                                    >
                                      Xác nhận đã tới tủ
                                    </Button>
                                  ) : null}
                                  {isAllowed('update_dispatch_eta') ? (
                                    <Button
                                      isDisabled={actionBusy}
                                      size="sm"
                                      variant="secondary"
                                      onPress={() =>
                                        setDispatchEtaMode('update_eta')
                                      }
                                    >
                                      Cập nhật ETA
                                    </Button>
                                  ) : null}
                                </>
                              ) : null}
                            </div>
                          ) : null}
                        </Card.Content>
                      </Card>
                    ) : null}

                    {incident.nextActionLabel ? (
                      <Alert status="accent">
                        <Alert.Content>
                          <Alert.Title>Việc tiếp theo</Alert.Title>
                          <Alert.Description>
                            {incident.nextActionLabel}
                          </Alert.Description>
                        </Alert.Content>
                      </Alert>
                    ) : null}

                    <IncidentLockerStatusCard
                      errorMessage={lockerError}
                      incident={incident}
                      locker={
                        lockerDetail?.id === incident.lockerId
                          ? lockerDetail
                          : null
                      }
                      status={lockerStatus}
                      onRefresh={reloadLocker}
                    />

                    <dl>
                      <DetailRow label="Mã sự cố">
                        {incident.referenceCode}
                      </DetailRow>
                      <DetailRow label="Người báo cáo">
                        {incident.reporterName || 'Chưa có thông tin'}
                      </DetailRow>
                      <DetailRow label="Liên hệ người báo">
                        {incident.reporterPhone &&
                        incident.reporterPhone !== 'Chưa có thông tin' ? (
                          <a
                            className="text-accent underline-offset-2 hover:underline"
                            href={`tel:${incident.reporterPhone}`}
                          >
                            {incident.reporterPhone}
                          </a>
                        ) : (
                          <span>Chưa có thông tin</span>
                        )}
                      </DetailRow>
                      <DetailRow label="Nguồn báo cáo">
                        {INCIDENT_SOURCE_LABELS[incident.source]}
                      </DetailRow>
                      <DetailRow label="Tủ">
                        {incident.lockerCode} · {incident.lockerAddress}
                      </DetailRow>
                      {incident.lockerCompartmentCode ? (
                        <DetailRow label="Ngăn">
                          {incident.lockerCompartmentCode}
                        </DetailRow>
                      ) : null}
                      {incident.parcelCode ? (
                        <DetailRow label="Bưu kiện">
                          {incident.parcelCode}
                        </DetailRow>
                      ) : null}
                      {incident.returnCode ? (
                        <DetailRow label="Hàng gửi trả">
                          {incident.returnCode}
                        </DetailRow>
                      ) : null}
                      <DetailRow label="Người phụ trách">
                        {incident.assignedOperatorName ?? 'Chưa phân công'}
                      </DetailRow>
                      <DetailRow label="Hạn SLA">
                        <span
                          className={
                            incident.isOverdue ? 'text-danger' : undefined
                          }
                        >
                          {formatIncidentDateTime(incident.dueAt)}
                          {incident.isOverdue ? ' · Quá hạn' : ''}
                        </span>
                      </DetailRow>
                      <DetailRow label="Thời điểm báo">
                        {formatIncidentDateTime(incident.createdAt)}
                      </DetailRow>
                      {incident.linkedMaintenanceRequestId ? (
                        <DetailRow label="Phiếu bảo trì">
                          #
                          {incident.linkedMaintenanceRequestId
                            .replace(/-/g, '')
                            .slice(0, 8)
                            .toUpperCase()}
                          {incident.linkedMaintenanceStatus
                            ? ` · ${incident.linkedMaintenanceStatus}`
                            : ''}
                        </DetailRow>
                      ) : null}
                      {incident.escalatedAt ? (
                        <DetailRow label="Chuyển cấp lúc">
                          {formatIncidentDateTime(incident.escalatedAt)}
                        </DetailRow>
                      ) : null}
                      {incident.resolvedAt ? (
                        <DetailRow label="Giải quyết lúc">
                          {formatIncidentDateTime(incident.resolvedAt)}
                        </DetailRow>
                      ) : null}
                      {incident.resolutionSummary ? (
                        <DetailRow label="Kết quả xử lý">
                          {incident.resolutionSummary}
                        </DetailRow>
                      ) : null}
                    </dl>

                    {actionError ? <ErrorAlert message={actionError} /> : null}

                    {incident.status !== 'Resolved' ? (
                      <div className="flex flex-wrap gap-2">
                        {incident.lockerCompartmentId &&
                        isAllowed('emergency_unlock') ? (
                          <Button
                            isDisabled={isLoadingUnlock}
                            size="sm"
                            variant="danger-soft"
                            onPress={() => void handleOpenEmergencyUnlock()}
                          >
                            <LockOpen aria-hidden="true" className="size-4" />
                            {isLoadingUnlock
                              ? 'Đang tải ngăn...'
                              : 'Mở khóa khẩn cấp ngăn này'}
                          </Button>
                        ) : null}

                        {canStartSiteVisitInDrawer &&
                        !incident.activeDispatch ? (
                          <Button
                            isDisabled={actionBusy}
                            size="sm"
                            variant="primary"
                            onPress={() => setDispatchEtaMode('start_incident')}
                          >
                            Bắt đầu đến tủ
                          </Button>
                        ) : null}

                        {!incident.requiresSiteVisit &&
                        !incident.activeDispatch &&
                        !isBlockedByMaintenance &&
                        incident.status !== 'Escalated' &&
                        isAllowed('request_site_visit') ? (
                          <Button
                            isDisabled={actionBusy}
                            size="sm"
                            variant="secondary"
                            onPress={() =>
                              setSiteVisitPromptOpen((prev) => !prev)
                            }
                          >
                            Yêu cầu đến tủ
                          </Button>
                        ) : null}

                        {!isAdmin && isAllowed('create_maintenance') ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onPress={() =>
                              navigate(
                                maintenanceFormHref({
                                  lockerId: incident.lockerId,
                                  compartmentId: incident.lockerCompartmentId,
                                  incidentId: incident.id,
                                }),
                              )
                            }
                          >
                            Tạo phiếu bảo trì từ sự cố
                          </Button>
                        ) : null}
                      </div>
                    ) : null}

                    {siteVisitPromptOpen &&
                    !incident.requiresSiteVisit &&
                    !incident.activeDispatch ? (
                      <div className="space-y-2 rounded-xl border border-border p-3">
                        <TextField
                          fullWidth
                          isRequired
                          value={siteVisitReason}
                          onChange={setSiteVisitReason}
                        >
                          <Label>Lý do cần nhân viên tới tủ</Label>
                          <TextArea
                            placeholder="Ví dụ: Đã thử mở từ xa nhưng ngăn vẫn kẹt cơ khí..."
                            rows={2}
                          />
                        </TextField>
                        <div className="flex gap-2">
                          <Button
                            isDisabled={actionBusy}
                            size="sm"
                            variant="primary"
                            onPress={() => void handleRequestSiteVisit()}
                          >
                            Gửi yêu cầu tới tủ
                          </Button>
                          <Button
                            isDisabled={actionBusy}
                            size="sm"
                            variant="ghost"
                            onPress={() => {
                              setSiteVisitPromptOpen(false);
                              setSiteVisitReason('');
                            }}
                          >
                            Hủy
                          </Button>
                        </div>
                      </div>
                    ) : null}

                    {isAdmin &&
                    incident.status !== 'Resolved' &&
                    operators.length > 0 &&
                    isAllowed('assign_ticket') ? (
                      <div className="space-y-2 rounded-xl border border-border p-3">
                        <p className="text-xs font-semibold text-muted">
                          Phân công / Chuyển người phụ trách (Admin)
                        </p>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <OptionSelect
                            ariaLabel="Chọn nhân viên vận hành"
                            className="flex-1"
                            options={operators.map((op) => ({
                              id: op.id,
                              label: op.name,
                            }))}
                            value={selectedOperatorId || undefined}
                            onChange={setSelectedOperatorId}
                          />
                          <Button
                            isDisabled={
                              actionBusy ||
                              !selectedOperatorId ||
                              selectedOperatorId ===
                                incident.assignedOperatorUserId
                            }
                            size="sm"
                            variant="secondary"
                            onPress={() => void handleAssignOperator()}
                          >
                            Giao xử lý
                          </Button>
                        </div>
                      </div>
                    ) : null}

                    {incident.status === 'Escalated' ? (
                      <Alert status="warning">
                        <Alert.Indicator>
                          <CircleExclamation
                            aria-hidden="true"
                            className="size-5"
                          />
                        </Alert.Indicator>
                        <Alert.Content>
                          <Alert.Description>
                            {isAdmin
                              ? 'Sự cố đã chuyển cấp lên Quản trị viên. Bạn có thể tiếp nhận điều tra hoặc đóng giải quyết sự cố này.'
                              : canClaimSlaEscalation
                                ? 'Sự cố tự động chuyển cấp do quá hạn. Bạn có thể tiếp nhận xử lý.'
                                : 'Sự cố đã chuyển cấp lên Quản trị viên xử lý.'}
                          </Alert.Description>
                        </Alert.Content>
                      </Alert>
                    ) : null}

                    {transitions.length ? (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        {transitions.map((next) => (
                          <Button
                            key={next}
                            fullWidth
                            variant={
                              next === 'Escalated' ? 'danger-soft' : 'primary'
                            }
                            onPress={() => openTransition(next)}
                          >
                            {isAdmin &&
                            incident.status === 'Escalated' &&
                            next === 'Investigating'
                              ? 'Tiếp nhận điều tra'
                              : INCIDENT_TRANSITION_TEXT[next].button}
                          </Button>
                        ))}
                      </div>
                    ) : null}

                    <Separator />

                    {canAddAction ? (
                      <div className="space-y-3">
                        <TextField
                          fullWidth
                          isRequired
                          isDisabled={isSavingNote}
                          isInvalid={
                            noteSubmitted &&
                            Boolean(validateIncidentText(note, true))
                          }
                          maxLength={INCIDENT_TEXT_MAX_LENGTH}
                          value={note}
                          onChange={setNote}
                        >
                          <Label>Ghi nhận hành động tại hiện trường</Label>
                          <TextArea
                            placeholder="Ví dụ: Đã kiểm tra, cửa ngăn kẹt do lò xo, đã reset thiết bị..."
                            rows={3}
                          />
                          <Description>
                            {note.trim().length}/{INCIDENT_TEXT_MAX_LENGTH}
                          </Description>
                          <FieldError>
                            {validateIncidentText(note, true)}
                          </FieldError>
                        </TextField>
                        {noteError ? <ErrorAlert message={noteError} /> : null}
                        <Button
                          isDisabled={isSavingNote}
                          variant="secondary"
                          onPress={() => void saveNote()}
                        >
                          {isSavingNote ? 'Đang lưu...' : 'Lưu hành động'}
                        </Button>
                      </div>
                    ) : (
                      <p className="text-sm text-muted">
                        {incident.status === 'Resolved'
                          ? 'Sự cố đã được giải quyết, không thể ghi thêm hành động.'
                          : canClaimSlaEscalation
                            ? 'Hãy chọn Tiếp nhận xử lý trước khi ghi hành động hoặc giải quyết sự cố.'
                            : incident.status === 'Escalated'
                              ? 'Sự cố đã chuyển cấp lên Quản trị viên, nhân viên vận hành không thể ghi thêm hành động.'
                              : 'Hiện không thể ghi thêm hành động ở trạng thái này.'}
                      </p>
                    )}

                    <Separator />

                    <div className="space-y-3">
                      <Typography type="h6">Dòng thời gian xử lý</Typography>
                      <Timeline incident={incident} />
                    </div>
                  </div>
                ) : null}
              </Drawer.Body>
            </Drawer.Dialog>
          </Drawer.Content>
        </Drawer.Backdrop>
      </Drawer>

      <AlertDialog>
        <AlertDialog.Backdrop
          isDismissable={!isChangingStatus}
          isOpen={transition !== null}
          onOpenChange={(open) => {
            if (!open) closeTransition();
          }}
        >
          <AlertDialog.Container size="sm">
            <AlertDialog.Dialog>
              <AlertDialog.Header>
                <AlertDialog.Icon
                  status={transition === 'Escalated' ? 'danger' : 'warning'}
                >
                  <CircleExclamation aria-hidden="true" className="size-6" />
                </AlertDialog.Icon>
                <AlertDialog.Heading>
                  {transitionCopy?.title}
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body className="space-y-4">
                <p className="text-sm">{transitionCopy?.description}</p>
                {transitionCopy ? (
                  <TextField
                    fullWidth
                    isDisabled={isChangingStatus}
                    isInvalid={
                      transitionSubmitted && Boolean(transitionValidation)
                    }
                    isRequired={transitionCopy.fieldRequired}
                    maxLength={INCIDENT_TEXT_MAX_LENGTH}
                    value={transitionText}
                    onChange={setTransitionText}
                  >
                    <Label>{transitionCopy.fieldLabel}</Label>
                    <TextArea rows={4} />
                    <FieldError>{transitionValidation}</FieldError>
                  </TextField>
                ) : null}
                {transitionError ? (
                  <ErrorAlert message={transitionError} />
                ) : null}
              </AlertDialog.Body>
              <AlertDialog.Footer>
                <Button
                  isDisabled={isChangingStatus}
                  variant="ghost"
                  onPress={closeTransition}
                >
                  Hủy
                </Button>
                <Button
                  isDisabled={isChangingStatus}
                  variant={transition === 'Escalated' ? 'danger' : 'primary'}
                  onPress={() => void confirmTransition()}
                >
                  {isChangingStatus
                    ? 'Đang cập nhật...'
                    : transitionCopy?.confirm}
                </Button>
              </AlertDialog.Footer>
            </AlertDialog.Dialog>
          </AlertDialog.Container>
        </AlertDialog.Backdrop>
      </AlertDialog>

      {unlockTarget && incident ? (
        <EmergencyUnlockDialog
          compartment={unlockTarget.compartment}
          incidentId={incident.id}
          isOpen={unlockTarget !== null}
          locker={unlockTarget.locker}
          onAttempted={() => {
            reload();
            reloadLocker();
            onChanged();
          }}
          onOpenChange={(open) => {
            if (!open) setUnlockTarget(null);
          }}
        />
      ) : null}

      <DispatchDepartureDialog
        dispatch={dispatchDialogTarget}
        isOpen={dispatchEtaMode !== null && dispatchDialogTarget !== null}
        mode={dispatchEtaMode ?? 'depart'}
        onOpenChange={(open) => {
          if (!open) setDispatchEtaMode(null);
        }}
        onSuccess={(updated) => {
          if (dispatchEtaMode === 'start_incident' && 'actions' in updated) {
            applyUpdate(updated, 'other');

            return;
          }
          reload();
          onChanged({ kind: 'other', incident: incident ?? undefined });
        }}
      />
    </>
  );
}
