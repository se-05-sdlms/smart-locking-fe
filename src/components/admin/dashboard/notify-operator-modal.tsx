import type { AtRiskLocker } from '@/services/admin-forecast-service';

import CircleCheck from '@gravity-ui/icons/CircleCheck';
import CircleExclamation from '@gravity-ui/icons/CircleExclamation';
import Xmark from '@gravity-ui/icons/Xmark';
import {
  Alert,
  Button,
  Description,
  FieldError,
  Form,
  Input,
  Label,
  Modal,
  Spinner,
  TextArea,
  TextField,
  toast,
} from '@heroui/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
  getForecastActionErrorMessage,
  getNotifyOperatorAction,
  getNotifyOperatorStaleMessage,
  getNotifyOperatorTargetBounds,
  notifyForecastOperator,
  validateNotifyOperatorTarget,
} from '@/services/admin-forecast-service';
import { ApiError } from '@/services/api-client';

type NotifyOperatorModalProps = {
  locker: AtRiskLocker;
  currentLocker?: AtRiskLocker;
  refreshError?: string;
  isRetryingForecast?: boolean;
  onRetryForecast?: () => void;
  onClose: () => void;
  onCompleted: () => void;
};

const dateTimeFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
  timeStyle: 'short',
});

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

export function NotifyOperatorModal({
  locker,
  currentLocker,
  refreshError,
  isRetryingForecast,
  onRetryForecast,
  onClose,
  onCompleted,
}: NotifyOperatorModalProps) {
  const operatorAction = getNotifyOperatorAction(locker);
  const {
    maxTarget,
    peakShortfall,
    suggestedTarget,
    remainingShortfallAfterMax,
  } = getNotifyOperatorTargetBounds(locker);
  const deadlineAt = operatorAction?.deadlineAt ?? null;
  const operator = locker.assignedOperator;
  const staleMessage = getNotifyOperatorStaleMessage(
    locker,
    currentLocker,
    refreshError,
  );
  const statusSource = currentLocker ?? locker;
  const statusAction = getNotifyOperatorAction(statusSource);
  const overdueCount = statusAction?.overdueParcelCount ?? 0;
  const doorOpenCount =
    statusAction?.doorOpenCompartmentCount ??
    statusSource.doorOpenCompartments ??
    0;

  const [targetValue, setTargetValue] = useState(
    suggestedTarget > 0 ? String(suggestedTarget) : '',
  );
  const [note, setNote] = useState('');
  const [targetError, setTargetError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const pendingRef = useRef(false);
  const [isStale, setIsStale] = useState(false);
  const [forecastStatusMessage, setForecastStatusMessage] = useState('');
  const targetInputRef = useRef<HTMLInputElement>(null);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const errorAlertRef = useRef<HTMLDivElement>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const prevRetryingForecastRef = useRef(Boolean(isRetryingForecast));
  const prevRefreshErrorRef = useRef(refreshError);
  const retryInitiatedRef = useRef(false);
  const isMountedRef = useRef(true);
  const activeLockerIdRef = useRef(locker.lockerId);
  const [focusRequest, setFocusRequest] = useState<{
    target: 'input' | 'alert' | 'submit';
    seq: number;
  } | null>(null);

  const isForecastRefreshing = Boolean(isRetryingForecast);
  const isSubmitHardLocked =
    !operator || maxTarget < 1 || Boolean(staleMessage) || isStale;
  const isSubmitBlocked = isSubmitHardLocked || isForecastRefreshing;
  const isSubmitPending =
    isSending || (isForecastRefreshing && !isSubmitHardLocked);

  const requestFocus = (target: 'input' | 'alert' | 'submit') => {
    setFocusRequest((prev) => ({ target, seq: (prev?.seq ?? 0) + 1 }));
  };

  useEffect(() => {
    isMountedRef.current = true;
    activeLockerIdRef.current = locker.lockerId;

    return () => {
      isMountedRef.current = false;
    };
  }, [locker.lockerId]);

  useLayoutEffect(() => {
    if (!focusRequest) return;

    if (focusRequest.target === 'input') {
      targetInputRef.current?.focus();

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
      const isStillLocked = isSubmitHardLocked;

      if (userRetried) {
        setForecastStatusMessage(
          isStillLocked
            ? 'Đã làm mới dự báo. Dữ liệu đã thay đổi, vui lòng kiểm tra cảnh báo.'
            : 'Đã làm mới dự báo thành công.',
        );
      }

      if (!hasUsableDialogFocus(dialogEl, document.activeElement)) {
        if (isStillLocked) {
          errorAlertRef.current?.focus();
        } else if (
          submitButtonRef.current &&
          !submitButtonRef.current.disabled
        ) {
          submitButtonRef.current.focus();
        } else {
          (targetInputRef.current ?? closeButtonRef.current)?.focus();
        }
      }
    }
  }, [isRetryingForecast, refreshError, isSubmitHardLocked]);

  useLayoutEffect(() => {
    const dialogEl = closeButtonRef.current?.closest('[role="dialog"]') ?? null;

    if (
      (staleMessage || isStale) &&
      !hasUsableDialogFocus(dialogEl, document.activeElement)
    ) {
      errorAlertRef.current?.focus();
    }
  }, [isStale, staleMessage]);

  const alertMessage = refreshError
    ? staleMessage
    : isStale
      ? (submitError ??
        staleMessage ??
        'Dự báo đã thay đổi. Hãy mở lại hộp thoại để kiểm tra lại trước khi gửi.')
      : (staleMessage ?? submitError);

  const trimmedTarget = targetValue.trim();
  const parsedEnteredTarget = /^\d+$/.test(trimmedTarget)
    ? Number(trimmedTarget)
    : NaN;
  const lowerTargetShortfall =
    Number.isSafeInteger(parsedEnteredTarget) &&
    parsedEnteredTarget >= 1 &&
    parsedEnteredTarget < maxTarget
      ? Math.max(0, peakShortfall - parsedEnteredTarget)
      : null;

  const handleRetryForecast = () => {
    if (!onRetryForecast || isRetryingForecast || isSending) return;

    retryInitiatedRef.current = true;
    setForecastStatusMessage('');
    if (document.activeElement !== retryButtonRef.current) {
      retryButtonRef.current?.focus();
    }
    onRetryForecast();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingRef.current || isSubmitBlocked) {
      return;
    }

    const validation = validateNotifyOperatorTarget(targetValue, maxTarget);

    if (validation.error !== null) {
      setTargetError(validation.error);
      requestFocus('input');

      return;
    }

    const submittedLockerId = locker.lockerId;

    pendingRef.current = true;
    setIsSending(true);
    setTargetError(null);
    setSubmitError(null);

    if (document.activeElement !== submitButtonRef.current) {
      submitButtonRef.current?.focus();
    }

    try {
      const response = await notifyForecastOperator(submittedLockerId, {
        expectedOperatorUserId: operator.userId,
        targetCompartmentsToFree: validation.value,
        deadlineAt,
        note: note.trim() || null,
        expectedForecastSnapshot: locker.forecastSnapshot ?? null,
      });

      if (
        !isMountedRef.current ||
        activeLockerIdRef.current !== submittedLockerId
      )
        return;

      toast.success('Đã gửi yêu cầu cho Operator', {
        description: `Đã báo ${response.operatorName} kiểm tra tủ ${locker.lockerCode}.`,
        indicator: <CircleCheck aria-hidden="true" className="size-5" />,
      });
      onCompleted();
      onClose();
    } catch (error) {
      if (
        !isMountedRef.current ||
        activeLockerIdRef.current !== submittedLockerId
      )
        return;

      const becameStale = error instanceof ApiError && error.status === 409;

      setSubmitError(getForecastActionErrorMessage(error));
      if (becameStale) {
        setIsStale(true);
        onCompleted();
      }
      requestFocus(becameStale ? 'alert' : 'submit');
    } finally {
      if (
        isMountedRef.current &&
        activeLockerIdRef.current === submittedLockerId
      ) {
        pendingRef.current = false;
        setIsSending(false);
      }
    }
  };

  return (
    <Modal isOpen onOpenChange={(open) => !open && !isSending && onClose()}>
      <Modal.Backdrop isDismissable={!isSending}>
        <Modal.Container scroll="inside" size="sm">
          <Modal.Dialog className="flex max-h-full flex-col overflow-hidden [--danger:#B91C1C] [--field-placeholder:#52525B] [--muted:#52525B] dark:[--danger:#F87171] dark:[--field-placeholder:#A1A1AA] dark:[--muted:#A1A1AA]">
            <Modal.CloseTrigger
              aria-label="Đóng hộp thoại báo Operator"
              className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC]"
              isDisabled={isSending}
            >
              <Xmark aria-hidden="true" className="size-5" />
            </Modal.CloseTrigger>
            <Modal.Header className="shrink-0 pr-10">
              <Modal.Heading className="text-foreground">
                Báo Operator xử lý tủ {locker.lockerCode}
              </Modal.Heading>
            </Modal.Header>
            <div
              aria-atomic="true"
              aria-live="polite"
              className="sr-only"
              role="status"
            >
              {isSending
                ? 'Đang gửi yêu cầu cho Operator...'
                : isRetryingForecast
                  ? 'Đang làm mới dự báo vận hành...'
                  : forecastStatusMessage}
            </div>
            <Form
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
              validationBehavior="aria"
              onSubmit={handleSubmit}
            >
              <Modal.Body className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain">
                <div className="space-y-1 rounded-xl bg-surface-secondary p-3 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="text-[#52525B] dark:text-[#A1A1AA]">
                      Operator phụ trách
                    </span>
                    <strong className="text-right text-foreground">
                      {locker.assignedOperator?.fullName ?? 'Chưa phân công'}
                    </strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#52525B] dark:text-[#A1A1AA]">
                      Hạn xử lý
                    </span>
                    <strong className="text-right text-foreground tabular-nums">
                      {deadlineAt
                        ? dateTimeFormat.format(new Date(deadlineAt))
                        : 'Cần xử lý ngay'}
                    </strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#52525B] dark:text-[#A1A1AA]">
                      Tình trạng hiện tại
                    </span>
                    <span className="text-right text-foreground tabular-nums">
                      {doorOpenCount} cửa mở · {overdueCount} quá hạn
                    </span>
                  </div>
                </div>

                <TextField
                  fullWidth
                  isRequired
                  inputMode="numeric"
                  isInvalid={Boolean(targetError)}
                  isReadOnly={isSending}
                  value={targetValue}
                  onChange={(value) => {
                    setTargetValue(value);
                    setTargetError(null);
                  }}
                >
                  <Label>Số ngăn cần giải phóng</Label>
                  <Input
                    ref={targetInputRef}
                    className="placeholder:text-[#52525B] placeholder:opacity-100 dark:placeholder:text-[#A1A1AA]"
                    variant="secondary"
                  />
                  <Description className="text-[#52525B] dark:text-[#A1A1AA]">
                    {remainingShortfallAfterMax > 0
                      ? `Tối đa ${maxTarget} ngăn hoạt động (dự báo thiếu đỉnh ${peakShortfall} ngăn, còn thiếu ${remainingShortfallAfterMax} ngăn sau khi giải phóng tối đa).`
                      : `Tối đa ${maxTarget} ngăn hoạt động, dựa trên mức thiếu dự kiến để kịp đón đợt giao tiếp theo.`}
                  </Description>
                  <FieldError className="text-[#B91C1C] dark:text-[#FCA5A5]">
                    {targetError}
                  </FieldError>
                </TextField>

                {remainingShortfallAfterMax > 0 ? (
                  <Alert status="warning">
                    <Alert.Indicator>
                      <CircleExclamation aria-hidden="true" />
                    </Alert.Indicator>
                    <Alert.Content>
                      <Alert.Description className="text-[#52525B] dark:text-[#D4D4D8]">
                        Tủ chỉ có {maxTarget} ngăn hoạt động trong khi dự báo
                        thiếu đỉnh {peakShortfall} ngăn. Dù giải phóng tối đa{' '}
                        {maxTarget} ngăn vẫn còn thiếu{' '}
                        {remainingShortfallAfterMax} ngăn cần xử lý thêm (nhắc
                        cư dân lấy sớm hoặc điều phối lại luồng giao).
                        {lowerTargetShortfall !== null
                          ? ` Với ${parsedEnteredTarget} ngăn đang nhập sẽ còn thiếu ${lowerTargetShortfall} ngăn.`
                          : ''}
                      </Alert.Description>
                    </Alert.Content>
                  </Alert>
                ) : null}

                <TextField
                  fullWidth
                  isReadOnly={isSending}
                  maxLength={300}
                  value={note}
                  onChange={setNote}
                >
                  <Label>Ghi chú cho Operator</Label>
                  <TextArea
                    className="placeholder:text-[#52525B] placeholder:opacity-100 dark:placeholder:text-[#A1A1AA]"
                    placeholder="Ví dụ: Ưu tiên kiểm tra ngăn cửa mở và kiện quá hạn trước khung giờ cao điểm."
                    rows={3}
                    variant="secondary"
                  />
                </TextField>

                {alertMessage ? (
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
                        {alertMessage}
                      </Alert.Description>
                      {refreshError && onRetryForecast ? (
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
                  Hủy
                </Button>
                <Button
                  ref={submitButtonRef}
                  className="bg-[#0068CC] text-[#FFFFFF] [--button-bg:#0068CC] [--button-bg-hover:#0055AA] [--button-bg-pressed:#004A94] [--button-fg:#FFFFFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC]"
                  isDisabled={isSubmitHardLocked}
                  isPending={isSubmitPending}
                  type="submit"
                  variant="primary"
                >
                  {isSending ? (
                    <>
                      <Spinner aria-hidden="true" color="current" size="sm" />
                      Đang gửi yêu cầu...
                    </>
                  ) : isForecastRefreshing && !isSubmitHardLocked ? (
                    <>
                      <Spinner aria-hidden="true" color="current" size="sm" />
                      Đang cập nhật dự báo...
                    </>
                  ) : (
                    'Gửi yêu cầu cho Operator'
                  )}
                </Button>
              </Modal.Footer>
            </Form>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
