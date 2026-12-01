import type {
  AddIncidentActionRequestDto,
  DispatchOperatorCandidateDto,
  IncidentAction,
  IncidentActionDto,
  IncidentDetail,
  IncidentDetailDto,
  IncidentHandlingMode,
  IncidentListItem,
  IncidentListItemDto,
  IncidentPlaybook,
  IncidentPlaybookDto,
  IncidentPriority,
  IncidentSource,
  IncidentStatus,
  IncidentStatusDto,
  IncidentStatusFilter,
  IncidentSummaryDto,
  IncidentTransition,
  IncidentWorkflowStage,
  LockerDispatchIncidentItem,
  LockerDispatchIncidentItemDto,
  LockerDispatchQueueItem,
  LockerDispatchQueueItemDto,
  LockerDispatchStatus,
  LockerDispatchSummary,
  LockerDispatchSummaryDto,
  UpdateIncidentStatusRequestDto,
} from '@/types/incident';

import {
  INCIDENT_ACTION_TYPE_LABELS,
  INCIDENT_TEXT_MAX_LENGTH,
  INCIDENT_TYPE_LABELS,
  UNKNOWN_INCIDENT_LABEL,
} from '@/constants/incident';
import { ApiError, apiRequest } from '@/services/api-client';

const STATUSES = ['Open', 'Investigating', 'Resolved', 'Escalated'] as const;
const SOURCES = ['Resident', 'Shipper', 'Guest', 'System'] as const;
const HANDLING_MODES = [
  'Remote',
  'RemoteThenOnSite',
  'OnSiteRequired',
] as const;
const WORKFLOW_STAGES = [
  'Submitted',
  'Acknowledged',
  'RemoteTroubleshooting',
  'QueuedForSiteVisit',
  'OperatorEnRoute',
  'OperatorOnSite',
  'WaitingMaintenance',
  'EscalatedToAdmin',
  'Resolved',
] as const;
const DISPATCH_STATUSES = [
  'Queued',
  'EnRoute',
  'OnSite',
  'Completed',
  'Cancelled',
] as const;

function mapEnum<T extends string>(
  value: unknown,
  names: readonly T[],
  fallback: T,
): T {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return names[value] ?? fallback;
  }

  if (
    typeof value === 'string' &&
    (names as readonly string[]).includes(value)
  ) {
    return value as T;
  }

  return fallback;
}

export function toIncidentStatus(value: unknown): IncidentStatus {
  return mapEnum<IncidentStatus>(value, STATUSES, 'Unknown');
}

export function toIncidentSource(value: unknown): IncidentSource {
  return mapEnum<IncidentSource>(value, SOURCES, 'Unknown');
}

export function toIncidentHandlingMode(value: unknown): IncidentHandlingMode {
  return mapEnum<IncidentHandlingMode>(value, HANDLING_MODES, 'Remote');
}

export function toIncidentWorkflowStage(
  value: unknown,
  fallbackStatus?: IncidentStatus,
): IncidentWorkflowStage {
  if (value !== undefined && value !== null) {
    return mapEnum<IncidentWorkflowStage>(value, WORKFLOW_STAGES, 'Unknown');
  }
  switch (fallbackStatus) {
    case 'Resolved':
      return 'Resolved';
    case 'Escalated':
      return 'EscalatedToAdmin';
    case 'Investigating':
      return 'Acknowledged';
    default:
      return 'Submitted';
  }
}

export function toDispatchStatus(value: unknown): LockerDispatchStatus {
  return mapEnum<LockerDispatchStatus>(value, DISPATCH_STATUSES, 'Unknown');
}

export function toIncidentPriority(value: unknown): IncidentPriority {
  if (
    value === 'Critical' ||
    value === 'High' ||
    value === 'Medium' ||
    value === 'Low'
  ) {
    return value;
  }
  return 'Medium';
}

export function toIncidentStatusDto(
  status: IncidentTransition,
): IncidentStatusDto {
  return STATUSES.indexOf(status) as IncidentStatusDto;
}

export function formatIncidentType(type: string) {
  return INCIDENT_TYPE_LABELS[type] ?? UNKNOWN_INCIDENT_LABEL;
}

export function formatIncidentActionType(actionType: string) {
  return INCIDENT_ACTION_TYPE_LABELS[actionType] ?? UNKNOWN_INCIDENT_LABEL;
}

// ---------------------------------------------------------------------------
// DTO -> view model
// ---------------------------------------------------------------------------

export function mapDispatchSummary(
  dto: LockerDispatchSummaryDto | null | undefined,
): LockerDispatchSummary | null {
  if (!dto) return null;
  return {
    id: dto.id,
    status: toDispatchStatus(dto.status),
    operatorUserId: dto.operatorUserId,
    operatorName: dto.operatorName,
    estimatedMinutes: dto.estimatedMinutes,
    estimatedArrivalAt: dto.estimatedArrivalAt,
    departedAt: dto.departedAt,
    arrivedAt: dto.arrivedAt,
    affectedIncidentCount: dto.affectedIncidentCount,
    version: dto.version ?? 1,
  };
}

export function mapPlaybook(
  dto: IncidentPlaybookDto | null | undefined,
): IncidentPlaybook | null {
  if (!dto) return null;
  return {
    category: dto.category,
    categoryLabel: dto.categoryLabel,
    handlingMode: toIncidentHandlingMode(dto.handlingMode),
    summary: dto.summary,
    steps: dto.steps ?? [],
  };
}

export function mapIncidentListItem(
  dto: IncidentListItemDto,
): IncidentListItem {
  const status = toIncidentStatus(dto.status);
  return {
    id: dto.id,
    type: dto.type,
    source: toIncidentSource(dto.source),
    status,
    title: dto.title,
    lockerId: dto.lockerId,
    lockerCode: dto.lockerCode,
    lockerAddress: dto.lockerAddress,
    parcelCode: dto.parcelCode,
    returnCode: dto.returnCode,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
    referenceCode:
      dto.referenceCode || `INC-${dto.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`,
    category: dto.category ?? null,
    priority: toIncidentPriority(dto.priority),
    handlingMode:
      dto.handlingMode !== undefined
        ? toIncidentHandlingMode(dto.handlingMode)
        : 'Remote',
    workflowStage: toIncidentWorkflowStage(dto.workflowStage, status),
    requiresSiteVisit: Boolean(dto.requiresSiteVisit),
    dueAt: dto.dueAt ?? null,
    isOverdue: Boolean(dto.isOverdue),
    assignedOperatorUserId: dto.assignedOperatorUserId ?? null,
    assignedOperatorName: dto.assignedOperatorName ?? null,
    activeDispatch: mapDispatchSummary(dto.activeDispatch),
    reporterName: dto.reporterName ?? null,
  };
}

export function mapIncidentAction(dto: IncidentActionDto): IncidentAction {
  return {
    id: dto.id,
    actionByName: dto.actionByName,
    actionType: dto.actionType,
    fromStatus:
      dto.fromStatus === null ? null : toIncidentStatus(dto.fromStatus),
    toStatus: dto.toStatus === null ? null : toIncidentStatus(dto.toStatus),
    notes: dto.notes,
    createdAt: dto.createdAt,
  };
}

export function mapIncidentDetail(dto: IncidentDetailDto): IncidentDetail {
  return {
    ...mapIncidentListItem(dto),
    description: dto.description,
    evidenceUrl: dto.evidenceUrl,
    lockerCompartmentId: dto.lockerCompartmentId,
    reporterPhone: dto.reporterPhone ?? null,
    lockerCompartmentCode: dto.lockerCompartmentCode,
    assignedOperatorName: dto.assignedOperatorName,
    resolutionSummary: dto.resolutionSummary,
    escalatedAt: dto.escalatedAt,
    resolvedAt: dto.resolvedAt,
    acknowledgedAt: dto.acknowledgedAt ?? null,
    // Newest first in the timeline; the backend returns oldest first.
    actions: dto.actions
      .map(mapIncidentAction)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    playbook: mapPlaybook(dto.playbook),
    linkedMaintenanceRequestId: dto.linkedMaintenanceRequestId ?? null,
    linkedMaintenanceStatus: dto.linkedMaintenanceStatus ?? null,
    nextActionLabel: dto.nextActionLabel ?? null,
    allowedActions: Array.isArray(dto.allowedActions) ? dto.allowedActions : null,
    slaEscalationId: dto.slaEscalationId ?? null,
  };
}

function mapDispatchIncidentItem(
  dto: LockerDispatchIncidentItemDto,
): LockerDispatchIncidentItem {
  const status = toIncidentStatus(dto.status);
  return {
    id: dto.id,
    referenceCode: dto.referenceCode,
    type: dto.type,
    category: dto.category,
    priority: toIncidentPriority(dto.priority),
    status,
    workflowStage: toIncidentWorkflowStage(dto.workflowStage, status),
    source: toIncidentSource(dto.source),
    title: dto.title,
    compartmentCode: dto.compartmentCode,
    createdAt: dto.createdAt,
    dueAt: dto.dueAt,
    isOverdue: dto.isOverdue,
  };
}

export function mapDispatchQueueItem(
  dto: LockerDispatchQueueItemDto,
): LockerDispatchQueueItem {
  const isOnline =
    dto.lockerConnectionStatus === 0 ||
    dto.lockerConnectionStatus === 'Online';
  const isOperational =
    dto.lockerOperationalStatus === 0 ||
    dto.lockerOperationalStatus === 'Operational';

  return {
    id: dto.id,
    lockerId: dto.lockerId,
    lockerCode: dto.lockerCode,
    lockerAddress: dto.lockerAddress,
    isLockerOnline: isOnline,
    isLockerOperational: isOperational,
    status: toDispatchStatus(dto.status),
    operatorUserId: dto.operatorUserId,
    operatorName: dto.operatorName,
    estimatedMinutes: dto.estimatedMinutes,
    estimatedArrivalAt: dto.estimatedArrivalAt,
    departedAt: dto.departedAt,
    arrivedAt: dto.arrivedAt,
    completedAt: dto.completedAt,
    notes: dto.notes,
    highestPriority: toIncidentPriority(dto.highestPriority),
    earliestDueAt: dto.earliestDueAt,
    isOverdue: dto.isOverdue,
    openIncidentCount: dto.openIncidentCount,
    affectedResidentCount: dto.affectedResidentCount,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
    incidents: (dto.incidents ?? []).map(mapDispatchIncidentItem),
    version: dto.version ?? 1,
    assignedByUserId: dto.assignedByUserId ?? null,
    assignedAt: dto.assignedAt ?? null,
  };
}

// ---------------------------------------------------------------------------
// Rules (mirror IncidentService)
// ---------------------------------------------------------------------------

export function getOperatorTransitions(
  status: IncidentStatus,
): IncidentTransition[] {
  switch (status) {
    case 'Open':
      return ['Investigating', 'Escalated'];
    case 'Investigating':
      return ['Resolved', 'Escalated'];
    default:
      return [];
  }
}

export function getAllowedTransitions(
  status: IncidentStatus,
  role?: string,
): IncidentTransition[] {
  const isAdmin = role === 'Administrator' || role === 'admin';

  if (isAdmin) {
    switch (status) {
      case 'Open':
        return ['Investigating'];
      case 'Investigating':
        return ['Resolved'];
      case 'Escalated':
        return ['Investigating', 'Resolved'];
      default:
        return [];
    }
  }

  switch (status) {
    case 'Open':
      return ['Investigating', 'Escalated'];
    case 'Investigating':
      return ['Resolved', 'Escalated'];
    default:
      return [];
  }
}

export function canAddIncidentAction(status: IncidentStatus, role?: string) {
  if (status === 'Resolved' || status === 'Unknown') return false;
  if (status === 'Escalated' && role !== undefined) {
    return role === 'Administrator' || role === 'admin';
  }
  return true;
}

export function validateIncidentText(value: string, required: boolean) {
  const text = value.trim();

  if (required && !text) return 'Vui lòng nhập nội dung.';

  if (text.length > INCIDENT_TEXT_MAX_LENGTH) {
    return `Nội dung không được vượt quá ${INCIDENT_TEXT_MAX_LENGTH} ký tự.`;
  }

  return undefined;
}

export function buildIncidentStatusRequest(
  transition: IncidentTransition,
  text: string,
): UpdateIncidentStatusRequestDto {
  const value = text.trim() || null;

  return {
    status: toIncidentStatusDto(transition),
    notes: transition === 'Resolved' ? null : value,
    resolutionSummary: transition === 'Resolved' ? value : null,
  };
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

export type IncidentListFilters = {
  lockerId?: string;
  type?: string;
  assignedOperatorUserId?: string;
  requiresSiteVisit?: boolean;
  includeResolved?: boolean;
  awaitingAcknowledgement?: boolean;
};

export async function listOperatorIncidents(
  filter: IncidentStatusFilter,
  signal?: AbortSignal,
  extra?: IncidentListFilters,
): Promise<IncidentListItem[]> {
  const params = new URLSearchParams();
  if (filter !== 'all') params.set('status', filter);
  if (extra?.lockerId) params.set('lockerId', extra.lockerId);
  if (extra?.type) params.set('type', extra.type);
  if (extra?.assignedOperatorUserId)
    params.set('assignedOperatorUserId', extra.assignedOperatorUserId);
  if (extra?.requiresSiteVisit !== undefined)
    params.set('requiresSiteVisit', String(extra.requiresSiteVisit));
  if (extra?.includeResolved !== undefined)
    params.set('includeResolved', String(extra.includeResolved));
  if (extra?.awaitingAcknowledgement)
    params.set('awaitingAcknowledgement', 'true');

  const qs = params.toString();
  const query = qs ? `?${qs}` : '';
  const response = await apiRequest<IncidentListItemDto[]>(
    `/api/operator/incidents${query}`,
    { signal },
  );

  return response.map(mapIncidentListItem);
}

export async function getIncidentSummary(
  signal?: AbortSignal,
): Promise<IncidentSummaryDto> {
  return await apiRequest<IncidentSummaryDto>('/api/operator/incidents/summary', {
    signal,
  });
}

export async function getIncidentDetail(
  incidentId: string,
  signal?: AbortSignal,
): Promise<IncidentDetail> {
  const response = await apiRequest<IncidentDetailDto>(
    `/api/incidents/${encodeURIComponent(incidentId)}`,
    { signal },
  );

  return mapIncidentDetail(response);
}

export async function addIncidentAction(
  incidentId: string,
  notes: string,
): Promise<IncidentDetail> {
  const body: AddIncidentActionRequestDto = { notes: notes.trim() };
  const response = await apiRequest<IncidentDetailDto>(
    `/api/operator/incidents/${encodeURIComponent(incidentId)}/actions`,
    { method: 'POST', body: JSON.stringify(body) },
  );

  return mapIncidentDetail(response);
}

export async function updateIncidentStatus(
  incidentId: string,
  transition: IncidentTransition,
  text: string,
  expectedSlaEscalationId?: string,
): Promise<IncidentDetail> {
  const body = buildIncidentStatusRequest(transition, text);
  if (expectedSlaEscalationId)
    body.expectedSlaEscalationId = expectedSlaEscalationId;
  const response = await apiRequest<IncidentDetailDto>(
    `/api/operator/incidents/${encodeURIComponent(incidentId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  );

  return mapIncidentDetail(response);
}

export async function requestIncidentSiteVisit(
  incidentId: string,
  notes?: string,
): Promise<IncidentDetail> {
  const response = await apiRequest<IncidentDetailDto>(
    `/api/operator/incidents/${encodeURIComponent(incidentId)}/request-site-visit`,
    {
      method: 'POST',
      body: JSON.stringify({ notes: notes?.trim() || null }),
    },
  );

  return mapIncidentDetail(response);
}

export async function startIncidentSiteVisit(
  incidentId: string,
  estimatedMinutes?: number | null,
  notes?: string,
  idempotencyKey?: string | null,
): Promise<IncidentDetail> {
  const response = await apiRequest<IncidentDetailDto>(
    `/api/operator/incidents/${encodeURIComponent(incidentId)}/start-site-visit`,
    {
      method: 'POST',
      body: JSON.stringify({
        estimatedMinutes: estimatedMinutes ?? null,
        notes: notes?.trim() || null,
        idempotencyKey: idempotencyKey?.trim() || null,
      }),
    },
  );

  return mapIncidentDetail(response);
}

export async function assignIncidentOperator(
  incidentId: string,
  operatorUserId: string,
  notes?: string,
): Promise<IncidentDetail> {
  const response = await apiRequest<IncidentDetailDto>(
    `/api/operator/incidents/${encodeURIComponent(incidentId)}/assign`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        operatorUserId,
        notes: notes?.trim() || null,
      }),
    },
  );

  return mapIncidentDetail(response);
}

export async function listLockerDispatches(
  options?: { includeCompleted?: boolean; lockerId?: string; assignedToMe?: boolean },
  signal?: AbortSignal,
): Promise<LockerDispatchQueueItem[]> {
  const params = new URLSearchParams();
  if (options?.includeCompleted) params.set('includeCompleted', 'true');
  if (options?.lockerId) params.set('lockerId', options.lockerId);
  if (options?.assignedToMe) params.set('assignedToMe', 'true');
  const qs = params.toString();
  const response = await apiRequest<LockerDispatchQueueItemDto[]>(
    `/api/operator/dispatches${qs ? `?${qs}` : ''}`,
    { signal },
  );

  return response.map(mapDispatchQueueItem);
}

export async function getDispatchCandidates(
  lockerId: string,
  signal?: AbortSignal,
): Promise<OperatorOption[]> {
  const response = await apiRequest<DispatchOperatorCandidateDto[]>(
    `/api/operator/dispatches/candidates?lockerId=${encodeURIComponent(lockerId)}`,
    { signal },
  );

  return response.map((item) => ({
    id: item.userId,
    name: item.fullName || item.phoneNumber || item.email || item.userId,
    phoneNumber: item.phoneNumber,
  }));
}

export async function assignLockerDispatch(
  dispatchId: string,
  operatorUserId: string,
  expectedOperatorUserId?: string | null,
  expectedVersion?: number,
  notes?: string,
): Promise<LockerDispatchQueueItem> {
  const response = await apiRequest<LockerDispatchQueueItemDto>(
    `/api/operator/dispatches/${encodeURIComponent(dispatchId)}/assign`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        operatorUserId,
        expectedOperatorUserId: expectedOperatorUserId ?? null,
        expectedVersion: expectedVersion ?? null,
        notes: notes?.trim() || null,
      }),
    },
  );

  return mapDispatchQueueItem(response);
}

export async function cancelLockerDispatch(
  dispatchId: string,
  reason: string,
): Promise<LockerDispatchQueueItem> {
  const response = await apiRequest<LockerDispatchQueueItemDto>(
    `/api/operator/dispatches/${encodeURIComponent(dispatchId)}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify({ reason: reason.trim() }),
    },
  );

  return mapDispatchQueueItem(response);
}

export async function departLockerDispatch(
  dispatchId: string,
  estimatedMinutes?: number | null,
  notes?: string,
  idempotencyKey?: string | null,
): Promise<LockerDispatchQueueItem> {
  const response = await apiRequest<LockerDispatchQueueItemDto>(
    `/api/operator/dispatches/${encodeURIComponent(dispatchId)}/depart`,
    {
      method: 'POST',
      body: JSON.stringify({
        estimatedMinutes: estimatedMinutes ?? null,
        notes: notes?.trim() || null,
        idempotencyKey: idempotencyKey?.trim() || null,
      }),
    },
  );

  return mapDispatchQueueItem(response);
}

export async function updateLockerDispatchEta(
  dispatchId: string,
  estimatedMinutes?: number | null,
  notes?: string,
  idempotencyKey?: string | null,
): Promise<LockerDispatchQueueItem> {
  const response = await apiRequest<LockerDispatchQueueItemDto>(
    `/api/operator/dispatches/${encodeURIComponent(dispatchId)}/eta`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        estimatedMinutes: estimatedMinutes ?? null,
        notes: notes?.trim() || null,
        idempotencyKey: idempotencyKey?.trim() || null,
      }),
    },
  );

  return mapDispatchQueueItem(response);
}

export async function arriveLockerDispatch(
  dispatchId: string,
  notes?: string,
): Promise<LockerDispatchQueueItem> {
  const response = await apiRequest<LockerDispatchQueueItemDto>(
    `/api/operator/dispatches/${encodeURIComponent(dispatchId)}/arrive`,
    {
      method: 'POST',
      body: JSON.stringify({ notes: notes?.trim() || null }),
    },
  );

  return mapDispatchQueueItem(response);
}

export async function completeLockerDispatch(
  dispatchId: string,
  resolutionSummary?: string,
): Promise<LockerDispatchQueueItem> {
  const response = await apiRequest<LockerDispatchQueueItemDto>(
    `/api/operator/dispatches/${encodeURIComponent(dispatchId)}/complete`,
    {
      method: 'POST',
      body: JSON.stringify({
        resolutionSummary: resolutionSummary?.trim() || null,
      }),
    },
  );

  return mapDispatchQueueItem(response);
}

export type OperatorOption = {
  id: string;
  name: string;
  phoneNumber: string | null;
};

export async function listActiveOperators(
  signal?: AbortSignal,
): Promise<OperatorOption[]> {
  const response = await apiRequest<{
    items: Array<{
      id: string;
      fullName: string;
      phoneNumber: string | null;
      email: string | null;
    }>;
  }>('/api/Users?Role=LockerOperator&Status=Active&PageSize=100', { signal });

  return (response.items ?? []).map((item) => ({
    id: item.id,
    name: item.fullName || item.phoneNumber || item.email || item.id,
    phoneNumber: item.phoneNumber,
  }));
}

// ---------------------------------------------------------------------------
// Vietnamese error messages
// ---------------------------------------------------------------------------

function commonErrorMessage(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;

  if (error.status === 0) {
    return 'Không thể kết nối đến máy chủ. Vui lòng thử lại.';
  }

  if (error.status === 401) {
    return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  }

  if (error.status === 403) {
    return 'Sự cố này không thuộc tủ bạn được phân công.';
  }

  if (error.status === 404) {
    return 'Không tìm thấy sự cố. Sự cố có thể đã bị gỡ khỏi phạm vi của bạn.';
  }

  if (error.status === 408) {
    return 'Máy chủ phản hồi quá chậm. Vui lòng thử lại.';
  }

  if (error.status === 429) {
    return 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.';
  }

  if (error.status >= 500) {
    return 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.';
  }

  return null;
}

export function getIncidentLoadErrorMessage(error: unknown) {
  return (
    commonErrorMessage(error) ??
    'Không thể tải dữ liệu sự cố. Vui lòng thử lại.'
  );
}

export function getIncidentMutationErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 400) {
      return 'Thông tin chưa hợp lệ. Kiểm tra nội dung bắt buộc (kết quả xử lý hoặc lý do chuyển cấp).';
    }

    if (error.status === 409) {
      if (error.message && /[\u00C0-\u1EF9]/.test(error.message)) {
        return error.message;
      }
      return 'Trạng thái sự cố đã thay đổi hoặc không cho phép thao tác này. Vui lòng tải lại.';
    }
  }

  return (
    commonErrorMessage(error) ?? 'Không thể cập nhật sự cố. Vui lòng thử lại.'
  );
}
