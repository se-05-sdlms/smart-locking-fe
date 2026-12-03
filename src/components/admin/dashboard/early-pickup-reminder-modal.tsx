import type {
  AtRiskLocker,
  EarlyPickupCandidatesResponse,
  EarlyPickupReviewedForecast,
} from '@/services/admin-forecast-service';

import CircleCheck from '@gravity-ui/icons/CircleCheck';
import CircleExclamation from '@gravity-ui/icons/CircleExclamation';
import Xmark from '@gravity-ui/icons/Xmark';
import {
  Alert,
  Button,
  Checkbox,
  Chip,
  Description,
  Label,
  Modal,
  Skeleton,
  Spinner,
  TextArea,
  TextField,
  toast,
} from '@heroui/react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  getEarlyPickupCandidates,
  getEarlyPickupReminderStaleMessage,
  getForecastActionErrorMessage,
  hasEarlyPickupForecastChanged,
  mergeEarlyPickupReviewedForecast,
  sendEarlyPickupReminders,
  toReviewedEarlyPickupForecast,
} from '@/services/admin-forecast-service';
import { ApiError } from '@/services/api-client';

type EarlyPickupReminderModalProps = {
  locker: AtRiskLocker;
  currentLocker?: AtRiskLocker;
  canSend: boolean;
  refreshError?: string;
  isRetryingForecast?: boolean;
  onRetryForecast?: () => void;
  onClose: () => void;
  onCompleted: () => void;
};

type ReminderFocusTarget =
  | 'alert'
  | 'loadAlert'
  | 'submit'
  | 'selectRecommended'
  | 'retryCandidates'
  | 'reloadForecast'
  | 'close';

const dateTimeFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
  timeStyle: 'short',
});

function formatStoredDuration(oldestStoredAt: string) {
  const diffHours = Math.max(
    1,
    Math.round((Date.now() - new Date(oldestStoredAt).getTime()) / 3_600_000),
  );

  if (diffHours < 24) {
    return `Đã lưu ${diffHours} giờ`;
  }

  const days = Math.floor(diffHours / 24);
  const remainHours = diffHours % 24;

  return remainHours > 0
    ? `Đã lưu ${days} ngày ${remainHours} giờ`
    : `Đã lưu ${days} ngày`;
}

function hasUsableDialogFocus(
  dialogEl: Element | null,
  activeEl: Element | null,
): boolean {
  if (!dialogEl || !activeEl || activeEl === document.body) return false;
  if (activeEl === dialogEl) return false;
  if (!dialogEl.contains(activeEl)) return false;
  if ('disabled' in activeEl && (activeEl as HTMLButtonElement).disabled) {
    return false;
  }

  return true;
}

export function EarlyPickupReminderModal({
  locker,
  currentLocker,
  canSend,
  refreshError,
  isRetryingForecast,
  onRetryForecast,
  onClose,
  onCompleted,
}: EarlyPickupReminderModalProps) {
  const [data, setData] = useState<EarlyPickupCandidatesResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isReloadingAfterZero, setIsReloadingAfterZero] = useState(false);
  const [isReloadingForForecast, setIsReloadingForForecast] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [customNote, setCustomNote] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isConflictLocked, setIsConflictLocked] = useState(false);
  const [reviewedForecast, setReviewedForecast] =
    useState<EarlyPickupReviewedForecast>(() =>
      toReviewedEarlyPickupForecast(locker),
    );
  const [forecastReloadNotice, setForecastReloadNotice] = useState<
    string | null
  >(null);
  const [forecastStatusMessage, setForecastStatusMessage] = useState('');
  const [candidateStatusMessage, setCandidateStatusMessage] = useState('');
  const sendingRef = useRef(false);
  const loadSeqRef = useRef(0);
  const activeLoadControllerRef = useRef<AbortController | null>(null);
  const hasHadZeroSentRef = useRef(false);
  const pendingForecastReloadRef = useRef(false);
  const latestCurrentLockerRef = useRef(currentLocker);
  const latestRefreshErrorRef = useRef(refreshError);
  const reviewedForecastRef = useRef(reviewedForecast);
  const onCompletedRef = useRef(onCompleted);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const errorAlertRef = useRef<HTMLDivElement>(null);
  const loadErrorAlertRef = useRef<HTMLDivElement>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const retryCandidatesButtonRef = useRef<HTMLButtonElement>(null);
  const reloadForecastButtonRef = useRef<HTMLButtonElement>(null);
  const selectRecommendedButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const prevRetryingForecastRef = useRef(Boolean(isRetryingForecast));
  const prevRefreshErrorRef = useRef(refreshError);
  const retryInitiatedRef = useRef(false);
  const isMountedRef = useRef(true);
  const activeLockerIdRef = useRef(locker.lockerId);
  const prevLockerIdRef = useRef(locker.lockerId);
  const [focusRequest, setFocusRequest] = useState<{
    target: ReminderFocusTarget;
    onlyIfLost?: boolean;
    seq: number;
  } | null>(null);

  latestCurrentLockerRef.current = currentLocker;
  latestRefreshErrorRef.current = refreshError;
  reviewedForecastRef.current = reviewedForecast;
  onCompletedRef.current = onCompleted;

  const refreshBlockMessage = refreshError
    ? `Không thể xác thực dự báo mới nhất (${refreshError}). Thao tác tạm khóa cho đến khi làm mới dự báo thành công.`
    : null;
  const effectiveCurrentLocker = canSend ? currentLocker : undefined;
  const staleForecastMessage = !refreshError
    ? getEarlyPickupReminderStaleMessage(
        reviewedForecast,
        effectiveCurrentLocker,
        undefined,
      )
    : null;
  const isLockerStillAtRisk =
    canSend &&
    Boolean(currentLocker) &&
    (currentLocker?.peakShortfallCompartments ?? 0) > 0 &&
    (currentLocker?.totalOperationalCompartments ?? 0) > 0 &&
    data?.peakShortfallCompartments !== 0;
  const isForecastStaleWhileAtRisk =
    !refreshError &&
    isLockerStillAtRisk &&
    (Boolean(staleForecastMessage) || isConflictLocked);
  const riskIsActionable =
    isLockerStillAtRisk &&
    !refreshError &&
    !isConflictLocked &&
    !staleForecastMessage;
  const staleBlockMessage = isConflictLocked
    ? (submitError ??
      staleForecastMessage ??
      'Dự báo đã thay đổi. Hãy tải lại thông tin mới nhất trước khi gửi.')
    : staleForecastMessage
      ? staleForecastMessage
      : data?.peakShortfallCompartments === 0
        ? (submitError ??
          'Dự báo đã thay đổi, tủ không còn thiếu ngăn. Hãy đóng hộp thoại để kiểm tra lại.')
        : null;
  const bottomAlertMessage =
    refreshBlockMessage ?? staleBlockMessage ?? submitError;

  const isForecastRefreshing = Boolean(isRetryingForecast);
  const isBusyReloading =
    isLoading || isReloadingAfterZero || isReloadingForForecast;
  const isSubmitHardLocked =
    !riskIsActionable ||
    isBusyReloading ||
    Boolean(loadError) ||
    selectedIds.size === 0;
  const isSubmitBlocked = isSubmitHardLocked || isForecastRefreshing;
  const isSubmitPending =
    isSending || (isForecastRefreshing && !isSubmitHardLocked);

  const requestFocus = useCallback(
    (target: ReminderFocusTarget, onlyIfLost = false) => {
      setFocusRequest((prev) => ({
        target,
        onlyIfLost,
        seq: (prev?.seq ?? 0) + 1,
      }));
    },
    [],
  );

  const fetchCandidates = useCallback(
    async (options?: {
      afterZero?: boolean;
      forForecastUpdate?: boolean;
      fromRetryButton?: boolean;
    }) => {
      activeLoadControllerRef.current?.abort();
      const controller = new AbortController();

      activeLoadControllerRef.current = controller;
      const seq = ++loadSeqRef.current;
      const requestingLockerId = locker.lockerId;
      const targetLockerAtStart = latestCurrentLockerRef.current;
      const previousReviewed = reviewedForecastRef.current;
      const isForecastReload = Boolean(options?.forForecastUpdate);

      if (isForecastReload) {
        pendingForecastReloadRef.current = true;
        setIsReloadingForForecast(true);
        setForecastReloadNotice(null);
        setSelectedIds(new Set());
      } else if (options?.afterZero) {
        setIsReloadingAfterZero(true);
      } else {
        setIsLoading(true);
      }

      if (!options?.fromRetryButton) {
        setLoadError(null);
      }

      try {
        const response = await getEarlyPickupCandidates(
          requestingLockerId,
          controller.signal,
        );

        if (
          controller.signal.aborted ||
          seq !== loadSeqRef.current ||
          !isMountedRef.current ||
          activeLockerIdRef.current !== requestingLockerId
        ) {
          return;
        }

        const nextReviewed = mergeEarlyPickupReviewedForecast(
          response,
          previousReviewed,
          targetLockerAtStart,
        );

        setLoadError(null);
        setData(response);
        setReviewedForecast(nextReviewed);

        if (isForecastReload) {
          setSelectedIds(new Set());

          const liveCurrent = latestCurrentLockerRef.current;
          const liveRefreshError = latestRefreshErrorRef.current;
          const stillStaleMessage = getEarlyPickupReminderStaleMessage(
            nextReviewed,
            liveCurrent,
            liveRefreshError,
          );

          if (response.peakShortfallCompartments === 0) {
            pendingForecastReloadRef.current = false;
            setIsConflictLocked(false);
            setForecastReloadNotice(null);
            setSubmitError(
              'Dự báo đã thay đổi, tủ không còn thiếu ngăn. Hãy đóng hộp thoại để kiểm tra lại.',
            );
            setCandidateStatusMessage(
              'Dự báo đã thay đổi, tủ không còn thiếu ngăn.',
            );
            onCompletedRef.current();
            requestFocus('alert', true);
          } else if (stillStaleMessage !== null) {
            setForecastReloadNotice(null);
            setIsConflictLocked(false);
            setSubmitError(null);
            if (
              !liveCurrent ||
              hasEarlyPickupForecastChanged(
                nextReviewed,
                toReviewedEarlyPickupForecast(liveCurrent),
              )
            ) {
              onCompletedRef.current();
            }
            setCandidateStatusMessage(
              'Dự báo tiếp tục thay đổi. Vui lòng kiểm tra cảnh báo và tải lại.',
            );
            requestFocus('alert', true);
          } else {
            pendingForecastReloadRef.current = false;
            setIsConflictLocked(false);
            setSubmitError(null);
            setForecastReloadNotice(
              'Đã tải lại thông tin dự báo và danh sách mới nhất. Vui lòng kiểm tra lại lời nhắn bổ sung và chọn lại cư dân trước khi gửi.',
            );
            setCandidateStatusMessage(
              'Đã tải lại thông tin dự báo và danh sách cư dân mới nhất.',
            );
            if (response.candidates.length > 0) {
              requestFocus('selectRecommended', true);
            } else {
              requestFocus('close', true);
            }
          }
        } else if (options?.afterZero) {
          setSelectedIds(new Set());

          if (response.peakShortfallCompartments === 0) {
            setSubmitError(
              'Dự báo đã thay đổi, tủ không còn thiếu ngăn. Hãy đóng hộp thoại để kiểm tra lại.',
            );
          } else if (response.candidates.length === 0) {
            setSubmitError(
              'Không còn cư dân nào đủ điều kiện nhận nhắc sớm. Hãy đóng hộp thoại để kiểm tra lại.',
            );
          } else {
            setSubmitError(
              'Các cư dân đã chọn không còn đủ điều kiện tại thời điểm gửi. Danh sách vừa được làm mới, vui lòng chọn lại từ danh sách hiện tại.',
            );
          }

          if (options.fromRetryButton) {
            setCandidateStatusMessage('Đã tải lại danh sách cư dân.');
          }
          requestFocus('alert', true);
        } else {
          const driftedOnInitialLoad = hasEarlyPickupForecastChanged(
            previousReviewed,
            nextReviewed,
          );

          if (driftedOnInitialLoad) {
            setSelectedIds(new Set());
            setForecastReloadNotice(
              'Thông tin dự báo vừa thay đổi khi mở hộp thoại. Vui lòng kiểm tra lại khung giờ và chọn cư dân trước khi gửi.',
            );
            onCompletedRef.current();
            if (response.peakShortfallCompartments === 0) {
              requestFocus('alert', true);
            } else if (response.candidates.length > 0) {
              requestFocus('selectRecommended', true);
            } else {
              requestFocus('close', true);
            }
          } else {
            setSelectedIds(
              new Set(
                response.candidates
                  .filter((item) => item.recommendedSelected)
                  .map((item) => item.residentUserId),
              ),
            );

            if (options?.fromRetryButton) {
              setCandidateStatusMessage('Đã tải lại danh sách cư dân.');
              if (response.peakShortfallCompartments === 0) {
                requestFocus('alert', true);
              } else if (
                response.candidates.some((item) => item.recommendedSelected)
              ) {
                requestFocus('submit', true);
              } else if (response.candidates.length > 0) {
                requestFocus('selectRecommended', true);
              } else {
                requestFocus('close', true);
              }
            }
          }
        }
      } catch (error: unknown) {
        if (
          controller.signal.aborted ||
          seq !== loadSeqRef.current ||
          !isMountedRef.current ||
          activeLockerIdRef.current !== requestingLockerId
        ) {
          return;
        }

        const message = getForecastActionErrorMessage(error);

        setData(null);
        setSelectedIds(new Set());

        if (isForecastReload) {
          setLoadError(
            `${message} Không thể tải lại thông tin dự báo và danh sách mới nhất. Vui lòng thử lại hoặc đóng hộp thoại.`,
          );
          setCandidateStatusMessage(
            'Tải lại thông tin mới nhất thất bại. Vui lòng thử lại.',
          );
          requestFocus('retryCandidates', true);
        } else if (options?.afterZero) {
          setLoadError(
            `${message} Không thể tải lại danh sách cư dân mới nhất. Vui lòng thử tải lại hoặc đóng và mở lại hộp thoại.`,
          );
          setSubmitError(null);
          if (options.fromRetryButton) {
            setCandidateStatusMessage(
              'Tải lại danh sách cư dân thất bại. Vui lòng thử lại.',
            );
            requestFocus('retryCandidates', true);
          } else {
            requestFocus('loadAlert', true);
          }
        } else {
          setLoadError(message);
          if (options?.fromRetryButton) {
            setCandidateStatusMessage(
              'Tải lại danh sách cư dân thất bại. Vui lòng thử lại.',
            );
            requestFocus('retryCandidates', true);
          }
        }
      } finally {
        if (
          !controller.signal.aborted &&
          seq === loadSeqRef.current &&
          isMountedRef.current &&
          activeLockerIdRef.current === requestingLockerId
        ) {
          setIsLoading(false);
          setIsReloadingAfterZero(false);
          setIsReloadingForForecast(false);
        }
      }
    },
    [locker.lockerId, requestFocus],
  );

  useEffect(() => {
    isMountedRef.current = true;
    activeLockerIdRef.current = locker.lockerId;

    if (prevLockerIdRef.current !== locker.lockerId) {
      prevLockerIdRef.current = locker.lockerId;
      hasHadZeroSentRef.current = false;
      pendingForecastReloadRef.current = false;
      setData(null);
      setSelectedIds(new Set());
      setCustomNote('');
      setSubmitError(null);
      setLoadError(null);
      setIsConflictLocked(false);
      setIsReloadingForForecast(false);
      setForecastReloadNotice(null);
      setReviewedForecast(toReviewedEarlyPickupForecast(locker));
      setForecastStatusMessage('');
      setCandidateStatusMessage('');
    }

    void fetchCandidates();

    return () => {
      isMountedRef.current = false;
      activeLoadControllerRef.current?.abort();
    };
  }, [fetchCandidates, locker.lockerId]);

  useLayoutEffect(() => {
    if (!focusRequest) return;

    const dialogEl = closeButtonRef.current?.closest('[role="dialog"]') ?? null;

    if (
      focusRequest.onlyIfLost &&
      hasUsableDialogFocus(dialogEl, document.activeElement)
    ) {
      return;
    }

    if (focusRequest.target === 'loadAlert') {
      loadErrorAlertRef.current?.focus();

      return;
    }

    if (focusRequest.target === 'retryCandidates') {
      (retryCandidatesButtonRef.current ?? loadErrorAlertRef.current)?.focus();

      return;
    }

    if (focusRequest.target === 'reloadForecast') {
      (reloadForecastButtonRef.current ?? errorAlertRef.current)?.focus();

      return;
    }

    if (focusRequest.target === 'selectRecommended') {
      (selectRecommendedButtonRef.current ?? closeButtonRef.current)?.focus();

      return;
    }

    if (focusRequest.target === 'close') {
      closeButtonRef.current?.focus();

      return;
    }

    if (
      focusRequest.target === 'alert' ||
      !submitButtonRef.current ||
      submitButtonRef.current.disabled
    ) {
      errorAlertRef.current?.focus();
    } else {
      submitButtonRef.current.focus();
    }
  }, [focusRequest]);

  useLayoutEffect(() => {
    const wasRetrying = prevRetryingForecastRef.current;
    const hadRefreshError = Boolean(prevRefreshErrorRef.current);
    const currentlyRetrying = Boolean(isRetryingForecast);
    const hasRefreshErrorNow = Boolean(refreshError);

    prevRetryingForecastRef.current = currentlyRetrying;
    prevRefreshErrorRef.current = refreshError;

    const dialogEl = closeButtonRef.current?.closest('[role="dialog"]') ?? null;

    if (wasRetrying && !currentlyRetrying && hasRefreshErrorNow) {
      const userRetried = retryInitiatedRef.current;

      retryInitiatedRef.current = false;
      if (userRetried) {
        setForecastStatusMessage(
          'Làm mới dự báo thất bại. Thao tác vẫn đang tạm khóa.',
        );
      }

      if (!hasUsableDialogFocus(dialogEl, document.activeElement)) {
        if (retryButtonRef.current && !retryButtonRef.current.disabled) {
          retryButtonRef.current.focus();
        } else {
          errorAlertRef.current?.focus();
        }
      }

      return;
    }

    if (!currentlyRetrying && hadRefreshError && !hasRefreshErrorNow) {
      const userRetried = retryInitiatedRef.current;

      retryInitiatedRef.current = false;

      if (userRetried) {
        setForecastStatusMessage(
          !riskIsActionable
            ? 'Đã làm mới dự báo. Dữ liệu đã thay đổi, vui lòng kiểm tra cảnh báo.'
            : 'Đã làm mới dự báo thành công.',
        );
      }

      if (!hasUsableDialogFocus(dialogEl, document.activeElement)) {
        if (!riskIsActionable) {
          errorAlertRef.current?.focus();
        } else if (
          submitButtonRef.current &&
          !submitButtonRef.current.disabled
        ) {
          submitButtonRef.current.focus();
        } else if (
          loadError &&
          retryCandidatesButtonRef.current &&
          !retryCandidatesButtonRef.current.disabled
        ) {
          retryCandidatesButtonRef.current.focus();
        } else if (
          selectRecommendedButtonRef.current &&
          !selectRecommendedButtonRef.current.disabled
        ) {
          selectRecommendedButtonRef.current.focus();
        } else {
          closeButtonRef.current?.focus();
        }
      }
    }
  }, [isRetryingForecast, refreshError, riskIsActionable, loadError]);

  useLayoutEffect(() => {
    const dialogEl = closeButtonRef.current?.closest('[role="dialog"]') ?? null;

    if (
      (!riskIsActionable || Boolean(refreshBlockMessage)) &&
      !isBusyReloading &&
      !hasUsableDialogFocus(dialogEl, document.activeElement)
    ) {
      errorAlertRef.current?.focus();
    }
  }, [isBusyReloading, refreshBlockMessage, riskIsActionable]);

  const toggleResident = (residentUserId: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);

      if (checked) {
        next.add(residentUserId);
      } else {
        next.delete(residentUserId);
      }

      return next;
    });
  };

  const selectRecommended = () => {
    if (!data || !riskIsActionable || isBusyReloading) return;

    setSelectedIds(
      new Set(
        data.candidates
          .filter((item) => item.recommendedSelected)
          .map((item) => item.residentUserId),
      ),
    );
  };

  const clearSelection = () => {
    if (!riskIsActionable || isBusyReloading) return;

    setSelectedIds(new Set());
  };

  const previewText = useMemo(() => {
    const base =
      data?.previewMessageTemplate ??
      `Tủ ${locker.lockerCode} dự kiến đông trong thời gian tới. Nếu thuận tiện, bạn có thể ghé lấy kiện hàng sớm nhé. Xem hạn nhận và phí (nếu có) của từng kiện trong ứng dụng.`;
    const trimmed = customNote.trim();

    return trimmed ? `${base} ${trimmed}` : base;
  }, [customNote, data?.previewMessageTemplate, locker.lockerCode]);

  const handleRetryForecast = () => {
    if (!onRetryForecast || isRetryingForecast || isSending) return;

    retryInitiatedRef.current = true;
    setForecastStatusMessage('');
    if (document.activeElement !== retryButtonRef.current) {
      retryButtonRef.current?.focus();
    }
    onRetryForecast();
  };

  const handleRetryCandidates = () => {
    if (
      isSending ||
      isBusyReloading ||
      isForecastRefreshing ||
      Boolean(refreshError)
    ) {
      return;
    }

    setCandidateStatusMessage('');
    if (document.activeElement !== retryCandidatesButtonRef.current) {
      retryCandidatesButtonRef.current?.focus();
    }
    void fetchCandidates({
      afterZero: hasHadZeroSentRef.current,
      forForecastUpdate:
        Boolean(staleForecastMessage) ||
        isConflictLocked ||
        pendingForecastReloadRef.current,
      fromRetryButton: true,
    });
  };

  const handleReloadForLatestForecast = () => {
    if (
      isSending ||
      isBusyReloading ||
      isForecastRefreshing ||
      Boolean(refreshError)
    ) {
      return;
    }

    setCandidateStatusMessage('');
    if (document.activeElement !== reloadForecastButtonRef.current) {
      reloadForecastButtonRef.current?.focus();
    }
    void fetchCandidates({
      forForecastUpdate: true,
      fromRetryButton: true,
    });
  };

  const handleSubmit = async () => {
    if (sendingRef.current || isSubmitBlocked) {
      return;
    }

    const attemptedIds = Array.from(selectedIds);
    const submittedLockerId = locker.lockerId;

    sendingRef.current = true;
    setIsSending(true);
    setSubmitError(null);

    if (document.activeElement !== submitButtonRef.current) {
      submitButtonRef.current?.focus();
    }

    try {
      const result = await sendEarlyPickupReminders(submittedLockerId, {
        residentUserIds: attemptedIds,
        shortfallWindowLabel: reviewedForecast.firstShortfallLabel ?? null,
        customNote: customNote.trim() || null,
        expectedForecastSnapshot: reviewedForecast.forecastSnapshot ?? null,
      });

      if (
        !isMountedRef.current ||
        activeLockerIdRef.current !== submittedLockerId
      ) {
        return;
      }

      if (result.sentCount === 0) {
        hasHadZeroSentRef.current = true;
        setSelectedIds(new Set());
        setData(null);
        setLoadError(null);
        setForecastReloadNotice(null);
        setSubmitError(
          'Không còn cư dân đã chọn đủ điều kiện nhận nhắc sớm. Đang tải lại danh sách mới nhất...',
        );
        requestFocus('alert');
        onCompleted();
        void fetchCandidates({ afterZero: true });

        return;
      }

      const skippedPart =
        result.skippedCount > 0
          ? ` (bỏ qua ${result.skippedCount} cư dân không còn đủ điều kiện)`
          : '';

      toast.success('Đã gửi nhắc lấy hàng sớm', {
        description: `Tủ ${locker.lockerCode}: đã gửi ${result.sentCount} cư dân${skippedPart}.`,
        indicator: <CircleCheck aria-hidden="true" className="size-5" />,
      });
      onCompleted();
      onClose();
    } catch (error) {
      if (
        !isMountedRef.current ||
        activeLockerIdRef.current !== submittedLockerId
      ) {
        return;
      }

      const isConflict = error instanceof ApiError && error.status === 409;

      if (isConflict) {
        setIsConflictLocked(true);
        setForecastReloadNotice(null);
        onCompleted();
      }
      setSubmitError(getForecastActionErrorMessage(error));
      requestFocus(isConflict ? 'alert' : 'submit');
    } finally {
      if (
        isMountedRef.current &&
        activeLockerIdRef.current === submittedLockerId
      ) {
        sendingRef.current = false;
        setIsSending(false);
      }
    }
  };

  return (
    <Modal isOpen onOpenChange={(open) => !open && !isSending && onClose()}>
      <Modal.Backdrop isDismissable={!isSending}>
        <Modal.Container scroll="inside" size="lg">
          <Modal.Dialog className="flex max-h-full flex-col overflow-hidden [--danger:#B91C1C] [--field-placeholder:#52525B] [--muted:#52525B] dark:[--danger:#F87171] dark:[--field-placeholder:#A1A1AA] dark:[--muted:#A1A1AA]">
            <Modal.CloseTrigger
              aria-label="Đóng hộp thoại nhắc lấy sớm"
              className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC]"
              isDisabled={isSending}
            >
              <Xmark aria-hidden="true" className="size-5" />
            </Modal.CloseTrigger>
            <Modal.Header className="shrink-0 pr-10">
              <Modal.Heading className="text-foreground">
                Duyệt nhắc cư dân lấy sớm · Tủ {locker.lockerCode}
              </Modal.Heading>
            </Modal.Header>
            <div
              aria-atomic="true"
              aria-live="polite"
              className="sr-only"
              role="status"
            >
              {isSending
                ? 'Đang gửi nhắc lấy sớm cho cư dân...'
                : isRetryingForecast
                  ? 'Đang làm mới dự báo vận hành...'
                  : isReloadingForForecast
                    ? 'Đang tải lại thông tin dự báo và danh sách cư dân mới nhất...'
                    : isReloadingAfterZero || (isLoading && Boolean(loadError))
                      ? 'Đang tải lại danh sách cư dân đủ điều kiện...'
                      : forecastStatusMessage || candidateStatusMessage}
            </div>
            <Modal.Body className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden overscroll-contain">
              <Alert status="warning">
                <Alert.Indicator>
                  <CircleExclamation aria-hidden="true" className="size-5" />
                </Alert.Indicator>
                <Alert.Content>
                  <Alert.Description className="text-[#52525B] dark:text-[#D4D4D8]">
                    {reviewedForecast.reason}
                  </Alert.Description>
                </Alert.Content>
              </Alert>

              {loadError ? (
                <Alert
                  ref={loadErrorAlertRef}
                  role="alert"
                  status="danger"
                  tabIndex={-1}
                >
                  <Alert.Indicator>
                    <CircleExclamation aria-hidden="true" className="size-5" />
                  </Alert.Indicator>
                  <Alert.Content>
                    <Alert.Description className="text-[#B91C1C] dark:text-[#FCA5A5]">
                      {loadError}
                    </Alert.Description>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Button
                        ref={retryCandidatesButtonRef}
                        className="h-auto max-w-full whitespace-normal border border-[#D4D4D8] bg-[#FFFFFF] py-1.5 text-left text-[#18181B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC] dark:border-[#3F3F46] dark:bg-[#27272A] dark:text-[#FAFAFA]"
                        isDisabled={
                          isSending ||
                          Boolean(refreshError) ||
                          isForecastRefreshing
                        }
                        isPending={isBusyReloading}
                        size="sm"
                        variant="secondary"
                        onPress={handleRetryCandidates}
                      >
                        {isBusyReloading ? (
                          <>
                            <Spinner
                              aria-hidden="true"
                              color="current"
                              size="sm"
                            />
                            Đang tải lại...
                          </>
                        ) : isForecastStaleWhileAtRisk ||
                          pendingForecastReloadRef.current ? (
                          'Tải lại thông tin mới nhất'
                        ) : (
                          'Tải lại danh sách'
                        )}
                      </Button>
                    </div>
                  </Alert.Content>
                </Alert>
              ) : isBusyReloading ? (
                <div className="space-y-2">
                  <Skeleton className="h-14 rounded-xl" />
                  <Skeleton className="h-14 rounded-xl" />
                  <Skeleton className="h-14 rounded-xl" />
                </div>
              ) : data && data.candidates.length > 0 ? (
                <>
                  {forecastReloadNotice && !bottomAlertMessage ? (
                    <Alert status="accent">
                      <Alert.Indicator>
                        <CircleCheck aria-hidden="true" className="size-5" />
                      </Alert.Indicator>
                      <Alert.Content>
                        <Alert.Description className="text-[#18181B] dark:text-[#FAFAFA]">
                          {forecastReloadNotice}
                        </Alert.Description>
                      </Alert.Content>
                    </Alert>
                  ) : null}

                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <span className="text-sm text-[#52525B] dark:text-[#A1A1AA]">
                      Đã chọn{' '}
                      <strong className="text-foreground">
                        {selectedIds.size}
                      </strong>{' '}
                      / {data.candidates.length} cư dân phù hợp (mỗi cư dân chỉ
                      nhận 1 thông báo gộp)
                    </span>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Button
                        ref={selectRecommendedButtonRef}
                        className="max-w-full whitespace-normal text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC]"
                        isDisabled={
                          isSending || isBusyReloading || !riskIsActionable
                        }
                        size="sm"
                        variant="ghost"
                        onPress={selectRecommended}
                      >
                        Chọn theo gợi ý
                      </Button>
                      <Button
                        className="max-w-full whitespace-normal text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC]"
                        isDisabled={
                          isSending ||
                          isBusyReloading ||
                          !riskIsActionable ||
                          selectedIds.size === 0
                        }
                        size="sm"
                        variant="ghost"
                        onPress={clearSelection}
                      >
                        Bỏ chọn hết
                      </Button>
                    </div>
                  </div>

                  <ul className="max-h-64 divide-y divide-separator overflow-y-auto overflow-x-hidden rounded-xl border border-border">
                    {data.candidates.map((candidate) => {
                      const isChecked = selectedIds.has(
                        candidate.residentUserId,
                      );

                      return (
                        <li
                          key={candidate.residentUserId}
                          className="flex min-w-0 items-start justify-between gap-3 p-3"
                        >
                          <Checkbox
                            className="w-full min-w-0 items-start"
                            isDisabled={
                              isSending || isBusyReloading || !riskIsActionable
                            }
                            isSelected={isChecked}
                            onChange={(checked) =>
                              toggleResident(candidate.residentUserId, checked)
                            }
                          >
                            <Checkbox.Control className="mt-0.5 shrink-0">
                              <Checkbox.Indicator />
                            </Checkbox.Control>
                            <Checkbox.Content className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                              <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                                <span className="break-words">
                                  {candidate.residentName}
                                </span>
                                <Chip size="sm" variant="soft">
                                  {candidate.parcelCount} kiện
                                </Chip>
                                {candidate.isOverdue ? (
                                  <Chip color="danger" size="sm" variant="soft">
                                    Quá hạn
                                  </Chip>
                                ) : null}
                              </span>
                              <span className="mt-0.5 block break-words text-xs text-[#52525B] dark:text-[#A1A1AA]">
                                {formatStoredDuration(candidate.oldestStoredAt)}{' '}
                                · Hạn nhận miễn phí:{' '}
                                {dateTimeFormat.format(
                                  new Date(candidate.nearestPickupDueAt),
                                )}
                              </span>
                            </Checkbox.Content>
                          </Checkbox>
                        </li>
                      );
                    })}
                  </ul>

                  <TextField
                    fullWidth
                    isReadOnly={isSending || isBusyReloading}
                    maxLength={200}
                    value={customNote}
                    onChange={setCustomNote}
                  >
                    <Label>Lời nhắn bổ sung (không bắt buộc)</Label>
                    <TextArea
                      className="placeholder:text-[#52525B] placeholder:opacity-100 dark:placeholder:text-[#A1A1AA]"
                      placeholder="Ví dụ: Quầy bảo vệ hỗ trợ đến 22h nếu bạn cần hỗ trợ."
                      rows={2}
                      variant="secondary"
                    />
                    <Description className="text-[#52525B] dark:text-[#A1A1AA]">
                      Hệ thống luôn giữ nguyên hạn nhận miễn phí thật của cư
                      dân.
                    </Description>
                  </TextField>

                  <div className="rounded-xl bg-surface-secondary p-3">
                    <span className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                      Xem trước nội dung thông báo
                    </span>
                    <p className="mt-1 break-words text-sm text-foreground">
                      {previewText}
                    </p>
                  </div>
                </>
              ) : (
                <p className="text-sm text-[#52525B] dark:text-[#A1A1AA]">
                  Hiện chưa có cư dân phù hợp để nhắc lấy sớm (kiện mới gửi dưới
                  12 giờ hoặc cư dân đã được nhắc gần đây).
                </p>
              )}

              {bottomAlertMessage ? (
                <Alert
                  ref={errorAlertRef}
                  role="alert"
                  status="danger"
                  tabIndex={-1}
                >
                  <Alert.Indicator>
                    <CircleExclamation aria-hidden="true" />
                  </Alert.Indicator>
                  <Alert.Content>
                    <Alert.Description className="text-[#B91C1C] dark:text-[#FCA5A5]">
                      {bottomAlertMessage}
                    </Alert.Description>
                    {refreshBlockMessage && onRetryForecast ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Button
                          ref={retryButtonRef}
                          className="border border-[#D4D4D8] bg-[#FFFFFF] text-[#18181B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC] dark:border-[#3F3F46] dark:bg-[#27272A] dark:text-[#FAFAFA]"
                          isDisabled={isSending}
                          isPending={Boolean(isRetryingForecast)}
                          size="sm"
                          variant="secondary"
                          onPress={handleRetryForecast}
                        >
                          {isRetryingForecast ? (
                            <>
                              <Spinner
                                aria-hidden="true"
                                color="current"
                                size="sm"
                              />
                              Đang thử lại...
                            </>
                          ) : (
                            'Thử lại'
                          )}
                        </Button>
                      </div>
                    ) : isForecastStaleWhileAtRisk && !loadError ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Button
                          ref={reloadForecastButtonRef}
                          className="h-auto max-w-full whitespace-normal border border-[#D4D4D8] bg-[#FFFFFF] py-1.5 text-left text-[#18181B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC] dark:border-[#3F3F46] dark:bg-[#27272A] dark:text-[#FAFAFA]"
                          isDisabled={isSending || isForecastRefreshing}
                          isPending={isReloadingForForecast}
                          size="sm"
                          variant="secondary"
                          onPress={handleReloadForLatestForecast}
                        >
                          {isReloadingForForecast ? (
                            <>
                              <Spinner
                                aria-hidden="true"
                                color="current"
                                size="sm"
                              />
                              Đang tải lại...
                            </>
                          ) : (
                            'Tải lại thông tin mới nhất'
                          )}
                        </Button>
                      </div>
                    ) : null}
                  </Alert.Content>
                </Alert>
              ) : null}
            </Modal.Body>
            <Modal.Footer className="shrink-0 flex-wrap gap-2">
              <Button
                ref={closeButtonRef}
                className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC]"
                isDisabled={isSending}
                variant="ghost"
                onPress={onClose}
              >
                Đóng
              </Button>
              <Button
                ref={submitButtonRef}
                className="bg-[#0068CC] text-[#FFFFFF] [--button-bg:#0068CC] [--button-bg-hover:#0055AA] [--button-bg-pressed:#004A94] [--button-fg:#FFFFFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC]"
                isDisabled={isSubmitHardLocked}
                isPending={isSubmitPending}
                variant="primary"
                onPress={handleSubmit}
              >
                {isSending ? (
                  <>
                    <Spinner aria-hidden="true" color="current" size="sm" />
                    Đang gửi nhắc sớm...
                  </>
                ) : isForecastRefreshing && !isSubmitHardLocked ? (
                  <>
                    <Spinner aria-hidden="true" color="current" size="sm" />
                    Đang cập nhật dự báo...
                  </>
                ) : (
                  `Gửi nhắc sớm (${selectedIds.size} cư dân)`
                )}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
