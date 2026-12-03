import { apiRequest, ApiError } from '@/services/api-client';

export type ForecastAssignedOperator = {
  userId: string;
  fullName: string;
};

export type ForecastSuggestedAction = {
  actionType: 'EarlyPickupReminder' | 'NotifyOperator' | string;
  title: string;
  description: string;
  targetCompartmentsToFree: number;
  deadlineAt: string | null;
  lastExecutedAt: string | null;
  eligibleResidentCount?: number | null;
  overdueParcelCount?: number | null;
  doorOpenCompartmentCount?: number | null;
  maxTargetCompartmentsToFree?: number | null;
  remainingShortfallCompartments?: number | null;
};

export type AtRiskLocker = {
  lockerId: string;
  lockerCode: string;
  currentOccupiedCompartments: number;
  totalOperationalCompartments: number;
  forecastOccupiedCompartments: number;
  forecastOccupancyPercent: number;
  riskLevel: 'normal' | 'high' | 'critical';
  reason: string;
  allocatableCompartments?: number;
  doorOpenCompartments?: number;
  activeReservationCount?: number;
  returnBlockedCompartments?: number;
  peakShortfallCompartments?: number;
  firstShortfallCompartments?: number;
  firstShortfallStart?: string | null;
  firstShortfallEnd?: string | null;
  firstShortfallLabel?: string | null;
  peakShortfallLabel?: string | null;
  confidence?: 'low' | 'medium' | 'high' | string;
  assignedOperator?: ForecastAssignedOperator | null;
  suggestedActions?: ForecastSuggestedAction[] | null;
  forecastSnapshot?: string | null;
};

export type AdminForecast = {
  generatedAt: string;
  horizonDays: number;
  currentOccupiedCompartments: number;
  totalOperationalCompartments: number;
  forecastPeakOccupiedCompartments: number;
  forecastPeakOccupancyPercent: number;
  dailyForecast: Array<{
    date: string;
    forecastIncomingParcels: number;
    forecastPickedUpParcels: number;
    forecastOccupiedCompartments: number;
    forecastOccupancyPercent: number;
    isDemandEventDay: boolean;
  }>;
  atRiskLockers: AtRiskLocker[];
  totalAllocatableCompartments?: number;
};

export type EarlyPickupCandidate = {
  residentUserId: string;
  residentName: string;
  parcelCount: number;
  oldestStoredAt: string;
  nearestPickupDueAt: string;
  nearestMaxStorageUntil: string;
  isOverdue: boolean;
  recommendedSelected: boolean;
};

export type EarlyPickupCandidatesResponse = {
  lockerId: string;
  lockerCode: string;
  allocatableCompartments: number;
  peakShortfallCompartments: number;
  firstShortfallLabel: string | null;
  firstShortfallStart: string | null;
  previewMessageTemplate: string;
  candidates: EarlyPickupCandidate[];
  firstShortfallCompartments?: number | null;
  peakShortfallLabel?: string | null;
  reason?: string | null;
  forecastSnapshot?: string | null;
};

export type EarlyPickupReviewedForecast = {
  lockerId: string;
  lockerCode: string;
  reason: string;
  peakShortfallCompartments: number;
  firstShortfallCompartments?: number | null;
  firstShortfallStart?: string | null;
  firstShortfallLabel?: string | null;
  peakShortfallLabel?: string | null;
  forecastSnapshot?: string | null;
};

export type SendEarlyPickupRemindersRequest = {
  residentUserIds: string[];
  shortfallWindowLabel?: string | null;
  customNote?: string | null;
  expectedForecastSnapshot?: string | null;
};

export type SendEarlyPickupRemindersResponse = {
  lockerId: string;
  sentCount: number;
  skippedCount: number;
  executedAt: string;
};

export type NotifyForecastOperatorRequest = {
  expectedOperatorUserId: string;
  targetCompartmentsToFree: number;
  deadlineAt?: string | null;
  note?: string | null;
  expectedForecastSnapshot?: string | null;
};

export type NotifyForecastOperatorResponse = {
  lockerId: string;
  operatorUserId: string;
  operatorName: string;
  notifiedAt: string;
};

export async function getAdminForecast(signal?: AbortSignal) {
  return apiRequest<AdminForecast>('/api/Admin/forecast?horizonDays=7', {
    signal,
  });
}

export async function getEarlyPickupCandidates(
  lockerId: string,
  signal?: AbortSignal,
) {
  return apiRequest<EarlyPickupCandidatesResponse>(
    `/api/Admin/forecast/lockers/${lockerId}/early-pickup-candidates`,
    { signal },
  );
}

export async function sendEarlyPickupReminders(
  lockerId: string,
  payload: SendEarlyPickupRemindersRequest,
) {
  return apiRequest<SendEarlyPickupRemindersResponse>(
    `/api/Admin/forecast/lockers/${lockerId}/early-pickup-reminders`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function notifyForecastOperator(
  lockerId: string,
  payload: NotifyForecastOperatorRequest,
) {
  return apiRequest<NotifyForecastOperatorResponse>(
    `/api/Admin/forecast/lockers/${lockerId}/notify-operator`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function getAdminForecastErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 0) return 'Không thể kết nối đến máy chủ.';
    if (error.status === 401) return 'Phiên đăng nhập đã hết hạn.';
    if (error.status === 403) return 'Bạn không có quyền xem dự báo vận hành.';
  }

  return 'Không thể tải dự báo vận hành.';
}

export function normalizeDeadlineTimestamp(
  value?: string | null,
): number | string | null {
  const trimmed = value?.trim();

  if (!trimmed) {
    return null;
  }

  const parsed = Date.parse(trimmed);

  return Number.isNaN(parsed) ? trimmed : parsed;
}

export function getNotifyOperatorAction(
  locker?: AtRiskLocker | null,
): ForecastSuggestedAction | undefined {
  return locker?.suggestedActions?.find(
    (item) => item.actionType === 'NotifyOperator',
  );
}

export type NotifyOperatorTargetBounds = {
  maxTarget: number;
  peakShortfall: number;
  suggestedTarget: number;
  remainingShortfallAfterMax: number;
};

export function getNotifyOperatorTargetBounds(
  locker: AtRiskLocker,
): NotifyOperatorTargetBounds {
  const operatorAction = getNotifyOperatorAction(locker);
  const maxTarget = Math.max(
    0,
    operatorAction?.maxTargetCompartmentsToFree ??
      locker.totalOperationalCompartments,
  );
  const peakShortfall = Math.max(
    0,
    locker.peakShortfallCompartments ??
      operatorAction?.targetCompartmentsToFree ??
      0,
  );
  const rawTarget = Math.max(
    1,
    operatorAction?.targetCompartmentsToFree ?? (peakShortfall || 1),
  );
  const suggestedTarget = maxTarget > 0 ? Math.min(rawTarget, maxTarget) : 0;
  const remainingShortfallAfterMax = Math.max(
    0,
    operatorAction?.remainingShortfallCompartments ?? peakShortfall - maxTarget,
  );

  return {
    maxTarget,
    peakShortfall,
    suggestedTarget,
    remainingShortfallAfterMax,
  };
}

export function validateNotifyOperatorTarget(
  rawValue: string,
  maxTarget: number,
): { value: number; error: null } | { value: null; error: string } {
  const trimmed = rawValue.trim();

  if (!/^\d+$/.test(trimmed)) {
    return {
      value: null,
      error: 'Số ngăn cần giải phóng phải là số nguyên lớn hơn hoặc bằng 1.',
    };
  }

  const parsed = Number(trimmed);

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return {
      value: null,
      error: 'Số ngăn cần giải phóng phải là số nguyên lớn hơn hoặc bằng 1.',
    };
  }

  if (maxTarget < 1) {
    return {
      value: null,
      error: 'Tủ hiện không còn ngăn hoạt động để giải phóng.',
    };
  }

  if (parsed > maxTarget) {
    return {
      value: null,
      error: `Số ngăn cần giải phóng không được vượt quá ${maxTarget} ngăn hoạt động của tủ.`,
    };
  }

  return { value: parsed, error: null };
}

export function getNotifyOperatorStaleMessage(
  reviewedLocker: AtRiskLocker,
  currentLocker?: AtRiskLocker,
  refreshError?: string,
): string | null {
  if (refreshError) {
    return `Không thể xác thực dự báo mới nhất (${refreshError}). Thao tác tạm khóa cho đến khi làm mới dự báo thành công.`;
  }

  if (!currentLocker || (currentLocker.peakShortfallCompartments ?? 0) === 0) {
    return 'Dự báo đã thay đổi. Hãy đóng hộp thoại để kiểm tra lại.';
  }

  if (
    currentLocker.assignedOperator?.userId !==
    reviewedLocker.assignedOperator?.userId
  ) {
    return 'Operator phụ trách đã thay đổi. Hãy mở lại hộp thoại để xác nhận người nhận.';
  }

  const reviewedAction = getNotifyOperatorAction(reviewedLocker);
  const currentAction = getNotifyOperatorAction(currentLocker);

  if (!currentAction) {
    return 'Dự báo đã thay đổi. Hãy đóng hộp thoại để kiểm tra lại.';
  }

  const snapshotChanged =
    Boolean(
      reviewedLocker.forecastSnapshot || currentLocker.forecastSnapshot,
    ) && reviewedLocker.forecastSnapshot !== currentLocker.forecastSnapshot;
  const reviewedTarget =
    reviewedAction?.targetCompartmentsToFree ??
    reviewedLocker.peakShortfallCompartments ??
    0;
  const currentTarget =
    currentAction.targetCompartmentsToFree ??
    currentLocker.peakShortfallCompartments ??
    0;
  const deadlineChanged =
    normalizeDeadlineTimestamp(reviewedAction?.deadlineAt) !==
    normalizeDeadlineTimestamp(currentAction.deadlineAt);
  const firstShortfallChanged =
    (reviewedLocker.firstShortfallCompartments ?? 0) !==
    (currentLocker.firstShortfallCompartments ?? 0);
  const capacityChanged =
    reviewedLocker.totalOperationalCompartments !==
    currentLocker.totalOperationalCompartments;
  const peakShortfallChanged =
    (reviewedLocker.peakShortfallCompartments ?? 0) !==
    (currentLocker.peakShortfallCompartments ?? 0);

  if (
    snapshotChanged ||
    reviewedTarget !== currentTarget ||
    deadlineChanged ||
    firstShortfallChanged ||
    capacityChanged ||
    peakShortfallChanged
  ) {
    return 'Dự báo đã thay đổi. Hãy mở lại hộp thoại để kiểm tra lại trước khi gửi.';
  }

  return null;
}

export function toReviewedEarlyPickupForecast(
  locker: AtRiskLocker,
): EarlyPickupReviewedForecast {
  return {
    lockerId: locker.lockerId,
    lockerCode: locker.lockerCode,
    reason: locker.reason,
    peakShortfallCompartments: locker.peakShortfallCompartments ?? 0,
    firstShortfallCompartments: locker.firstShortfallCompartments ?? null,
    firstShortfallStart: locker.firstShortfallStart ?? null,
    firstShortfallLabel: locker.firstShortfallLabel ?? null,
    peakShortfallLabel: locker.peakShortfallLabel ?? null,
    forecastSnapshot: locker.forecastSnapshot ?? null,
  };
}

export function buildShortfallReasonFallback(
  lockerCode: string,
  peakShortfall: number,
  firstShortfall?: number | null,
  firstLabel?: string | null,
  peakLabel?: string | null,
): string {
  const normalizedFirstLabel = firstLabel?.trim() || null;
  const normalizedPeakLabel = peakLabel?.trim() || null;

  if (peakShortfall > 0 && normalizedFirstLabel) {
    const startReason = `Bắt đầu thiếu ${firstShortfall ?? peakShortfall} ngăn vào ${normalizedFirstLabel}.`;

    if (normalizedPeakLabel && normalizedPeakLabel !== normalizedFirstLabel) {
      return `${startReason} Thiếu nhiều nhất ${peakShortfall} ngăn vào ${normalizedPeakLabel}.`;
    }

    return startReason;
  }

  return `Tủ ${lockerCode} đang có nguy cơ thiếu ngăn trong 48 giờ tới.`;
}

function matchesReviewedForecastSource(
  response: EarlyPickupCandidatesResponse,
  candidate: {
    lockerId: string;
    peakShortfallCompartments?: number | null;
    firstShortfallCompartments?: number | null;
    firstShortfallStart?: string | null;
    firstShortfallLabel?: string | null;
    peakShortfallLabel?: string | null;
    forecastSnapshot?: string | null;
  },
): boolean {
  if (candidate.lockerId !== response.lockerId) {
    return false;
  }

  if (
    (candidate.peakShortfallCompartments ?? 0) !==
    response.peakShortfallCompartments
  ) {
    return false;
  }

  const responseSnapshot = response.forecastSnapshot?.trim() || null;
  const candidateSnapshot = candidate.forecastSnapshot?.trim() || null;

  if (
    response.forecastSnapshot != null &&
    responseSnapshot !== candidateSnapshot
  ) {
    return false;
  }

  if (
    response.firstShortfallCompartments != null &&
    candidate.firstShortfallCompartments != null &&
    response.firstShortfallCompartments !== candidate.firstShortfallCompartments
  ) {
    return false;
  }

  if (
    response.firstShortfallCompartments != null &&
    candidate.firstShortfallCompartments == null &&
    response.firstShortfallCompartments !== 0
  ) {
    return false;
  }

  if (
    responseSnapshot &&
    candidateSnapshot &&
    responseSnapshot === candidateSnapshot
  ) {
    return true;
  }

  if (
    normalizeDeadlineTimestamp(candidate.firstShortfallStart) !==
    normalizeDeadlineTimestamp(response.firstShortfallStart)
  ) {
    return false;
  }

  if (
    (candidate.firstShortfallLabel?.trim() || null) !==
    (response.firstShortfallLabel?.trim() || null)
  ) {
    return false;
  }

  if (
    response.peakShortfallLabel != null &&
    (response.peakShortfallLabel.trim() || null) !==
      (candidate.peakShortfallLabel?.trim() || null)
  ) {
    return false;
  }

  return true;
}

export function mergeEarlyPickupReviewedForecast(
  response: EarlyPickupCandidatesResponse,
  previousReviewed: EarlyPickupReviewedForecast,
  targetLockerAtStart?: AtRiskLocker,
): EarlyPickupReviewedForecast {
  const matchedTarget =
    targetLockerAtStart &&
    matchesReviewedForecastSource(response, targetLockerAtStart)
      ? targetLockerAtStart
      : undefined;
  const matchedPrevious = matchesReviewedForecastSource(
    response,
    previousReviewed,
  )
    ? previousReviewed
    : undefined;
  const fallbackSource = matchedTarget ?? matchedPrevious;

  const firstShortfallCompartments =
    response.firstShortfallCompartments ??
    fallbackSource?.firstShortfallCompartments ??
    null;
  const peakShortfallLabel =
    response.peakShortfallLabel !== undefined
      ? response.peakShortfallLabel
      : (fallbackSource?.peakShortfallLabel ?? null);
  const forecastSnapshot =
    response.forecastSnapshot !== undefined
      ? response.forecastSnapshot
      : (fallbackSource?.forecastSnapshot ?? null);
  const reason =
    response.reason?.trim() ||
    fallbackSource?.reason ||
    buildShortfallReasonFallback(
      response.lockerCode,
      response.peakShortfallCompartments,
      firstShortfallCompartments,
      response.firstShortfallLabel,
      peakShortfallLabel,
    );

  return {
    lockerId: response.lockerId,
    lockerCode: response.lockerCode,
    reason,
    peakShortfallCompartments: response.peakShortfallCompartments,
    firstShortfallCompartments,
    firstShortfallStart: response.firstShortfallStart ?? null,
    firstShortfallLabel: response.firstShortfallLabel ?? null,
    peakShortfallLabel,
    forecastSnapshot,
  };
}

export function hasEarlyPickupForecastChanged(
  a: Pick<
    EarlyPickupReviewedForecast,
    | 'forecastSnapshot'
    | 'peakShortfallCompartments'
    | 'firstShortfallCompartments'
    | 'firstShortfallStart'
    | 'firstShortfallLabel'
    | 'peakShortfallLabel'
  >,
  b: Pick<
    EarlyPickupReviewedForecast,
    | 'forecastSnapshot'
    | 'peakShortfallCompartments'
    | 'firstShortfallCompartments'
    | 'firstShortfallStart'
    | 'firstShortfallLabel'
    | 'peakShortfallLabel'
  >,
): boolean {
  const snapshotA = a.forecastSnapshot?.trim() || null;
  const snapshotB = b.forecastSnapshot?.trim() || null;
  const peakShortfallChanged =
    (a.peakShortfallCompartments ?? 0) !== (b.peakShortfallCompartments ?? 0);
  const firstShortfallChanged =
    a.firstShortfallCompartments != null && b.firstShortfallCompartments != null
      ? a.firstShortfallCompartments !== b.firstShortfallCompartments
      : Boolean(a.firstShortfallCompartments || b.firstShortfallCompartments) &&
        (a.firstShortfallCompartments ?? 0) !==
          (b.firstShortfallCompartments ?? 0);

  if (snapshotA && snapshotB) {
    return (
      snapshotA !== snapshotB || peakShortfallChanged || firstShortfallChanged
    );
  }

  if (snapshotA || snapshotB) {
    return true;
  }

  const firstShortfallStartChanged =
    normalizeDeadlineTimestamp(a.firstShortfallStart) !==
    normalizeDeadlineTimestamp(b.firstShortfallStart);
  const firstShortfallLabelChanged =
    (a.firstShortfallLabel?.trim() || null) !==
    (b.firstShortfallLabel?.trim() || null);
  const normalizedPeakA = a.peakShortfallLabel?.trim() || null;
  const normalizedPeakB = b.peakShortfallLabel?.trim() || null;
  const peakShortfallLabelChanged =
    Boolean(normalizedPeakA && normalizedPeakB) &&
    normalizedPeakA !== normalizedPeakB;

  return (
    peakShortfallChanged ||
    firstShortfallChanged ||
    firstShortfallStartChanged ||
    firstShortfallLabelChanged ||
    peakShortfallLabelChanged
  );
}

export function getEarlyPickupReminderStaleMessage(
  reviewed: EarlyPickupReviewedForecast,
  currentLocker?: AtRiskLocker,
  refreshError?: string,
): string | null {
  if (refreshError) {
    return `Không thể xác thực dự báo mới nhất (${refreshError}). Thao tác tạm khóa cho đến khi làm mới dự báo thành công.`;
  }

  if (
    !currentLocker ||
    (currentLocker.peakShortfallCompartments ?? 0) === 0 ||
    currentLocker.totalOperationalCompartments <= 0
  ) {
    return 'Dự báo đã thay đổi, tủ không còn thiếu ngăn. Hãy đóng hộp thoại để kiểm tra lại.';
  }

  if (
    hasEarlyPickupForecastChanged(
      reviewed,
      toReviewedEarlyPickupForecast(currentLocker),
    )
  ) {
    if (
      (currentLocker.firstShortfallCompartments ?? 0) > 0 &&
      currentLocker.firstShortfallLabel
    ) {
      return `Dự báo tủ ${currentLocker.lockerCode} đã thay đổi (hiện bắt đầu thiếu ${currentLocker.firstShortfallCompartments} ngăn vào ${currentLocker.firstShortfallLabel}). Vui lòng tải lại thông tin mới nhất trước khi gửi.`;
    }

    return `Dự báo tủ ${currentLocker.lockerCode} đã thay đổi. Vui lòng tải lại thông tin mới nhất trước khi gửi.`;
  }

  return null;
}

export function getForecastActionErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 0) return 'Không thể kết nối đến máy chủ.';
    if (error.status === 401) return 'Phiên đăng nhập đã hết hạn.';
    if (error.status === 403)
      return 'Bạn không có quyền thực hiện thao tác này.';
    if (
      (error.status === 400 || error.status === 404 || error.status === 409) &&
      error.message
    ) {
      return error.message;
    }
  }

  return 'Không thể thực hiện hành động xử lý tủ sắp đầy.';
}
