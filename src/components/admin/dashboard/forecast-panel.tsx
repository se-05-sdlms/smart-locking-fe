import type {
  AdminForecast,
  AtRiskLocker,
} from '@/services/admin-forecast-service';

import Bell from '@gravity-ui/icons/Bell';
import CircleExclamation from '@gravity-ui/icons/CircleExclamation';
import CircleInfo from '@gravity-ui/icons/CircleInfo';
import Persons from '@gravity-ui/icons/Persons';
import { Alert, Button, Card, Chip, Popover, Skeleton } from '@heroui/react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { EarlyPickupReminderModal } from '@/components/admin/dashboard/early-pickup-reminder-modal';
import { NotifyOperatorModal } from '@/components/admin/dashboard/notify-operator-modal';

type ForecastPanelProps = {
  data?: AdminForecast;
  isLoading: boolean;
  isRefreshing?: boolean;
  error?: string;
  onActionCompleted?: () => void;
  onRetry?: () => void;
};

const numberFormat = new Intl.NumberFormat('vi-VN');
const timeFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
});
const dateTimeFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
  timeStyle: 'short',
});

const riskLabel = {
  normal: 'Bình thường',
  high: 'Nguy cơ cao',
  critical: 'Nguy cơ rất cao',
} as const;

function formatBreakdown(locker: AtRiskLocker) {
  const details: string[] = [];

  if (locker.doorOpenCompartments && locker.doorOpenCompartments > 0) {
    details.push(`${locker.doorOpenCompartments} cửa mở`);
  }
  if (locker.activeReservationCount && locker.activeReservationCount > 0) {
    details.push(`${locker.activeReservationCount} đang giữ`);
  }
  if (
    locker.returnBlockedCompartments &&
    locker.returnBlockedCompartments > 0
  ) {
    details.push(`${locker.returnBlockedCompartments} hàng trả`);
  }

  return details.length > 0 ? ` (${details.join(', ')})` : '';
}

type ModalOrigin = {
  lockerId: string;
  lockerIndex: number;
  action: 'reminder' | 'operator';
};

function isUsableButton(
  button: HTMLButtonElement | null | undefined,
): button is HTMLButtonElement {
  return Boolean(
    button &&
      button.isConnected &&
      !button.disabled &&
      button.getAttribute('aria-disabled') !== 'true',
  );
}

export function ForecastPanel({
  data,
  isLoading,
  isRefreshing,
  error,
  onActionCompleted,
  onRetry,
}: ForecastPanelProps) {
  const [reminderTarget, setReminderTarget] = useState<AtRiskLocker | null>(
    null,
  );
  const [operatorTarget, setOperatorTarget] = useState<AtRiskLocker | null>(
    null,
  );
  const forecastHeadingRef = useRef<HTMLHeadingElement>(null);
  const panelRetryButtonRef = useRef<HTMLButtonElement>(null);
  const triggerButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const lastModalOriginRef = useRef<ModalOrigin | null>(null);
  const wasModalOpenRef = useRef(false);
  const latestAtRiskLockersRef = useRef<AtRiskLocker[]>(
    data?.atRiskLockers ?? [],
  );

  latestAtRiskLockersRef.current = data?.atRiskLockers ?? [];
  const isAnyModalOpen = Boolean(reminderTarget || operatorTarget);

  useEffect(() => {
    const wasOpen = wasModalOpenRef.current;

    wasModalOpenRef.current = isAnyModalOpen;
    if (!wasOpen || isAnyModalOpen) {
      return;
    }

    const origin = lastModalOriginRef.current;

    lastModalOriginRef.current = null;

    const resolveCloseFocusTarget = (): HTMLElement | null => {
      if (origin) {
        const sameTrigger = triggerButtonRefs.current.get(
          `${origin.lockerId}:${origin.action}`,
        );

        if (isUsableButton(sameTrigger)) {
          return sameTrigger;
        }

        const otherAction =
          origin.action === 'reminder' ? 'operator' : 'reminder';
        const siblingTrigger = triggerButtonRefs.current.get(
          `${origin.lockerId}:${otherAction}`,
        );

        if (isUsableButton(siblingTrigger)) {
          return siblingTrigger;
        }
      }

      const lockers = latestAtRiskLockersRef.current;

      if (lockers.length > 0) {
        const startIndex = origin
          ? Math.max(0, Math.min(origin.lockerIndex, lockers.length - 1))
          : 0;
        const candidateIndices: number[] = [];

        for (let idx = startIndex; idx < lockers.length; idx += 1) {
          candidateIndices.push(idx);
        }
        for (let idx = startIndex - 1; idx >= 0; idx -= 1) {
          candidateIndices.push(idx);
        }

        const actionOrder: Array<'reminder' | 'operator'> =
          origin?.action === 'operator'
            ? ['operator', 'reminder']
            : ['reminder', 'operator'];

        for (const idx of candidateIndices) {
          const lockerId = lockers[idx]?.lockerId;

          if (!lockerId) continue;

          for (const action of actionOrder) {
            const candidateButton = triggerButtonRefs.current.get(
              `${lockerId}:${action}`,
            );

            if (isUsableButton(candidateButton)) {
              return candidateButton;
            }
          }
        }
      }

      if (isUsableButton(panelRetryButtonRef.current)) {
        return panelRetryButtonRef.current;
      }

      if (forecastHeadingRef.current?.isConnected) {
        return forecastHeadingRef.current;
      }

      return null;
    };

    const restoreFocus = () => {
      const target = resolveCloseFocusTarget();

      if (!target) {
        return false;
      }

      target.focus();

      return document.activeElement === target;
    };

    let rafId: number | null = null;

    if (!restoreFocus()) {
      rafId = window.requestAnimationFrame(() => {
        if (document.activeElement === document.body) {
          restoreFocus();
        }
      });
    }

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [isAnyModalOpen]);

  const setTriggerButtonRef =
    (lockerId: string, action: 'reminder' | 'operator') =>
    (element: HTMLButtonElement | null) => {
      const key = `${lockerId}:${action}`;

      if (element) {
        triggerButtonRefs.current.set(key, element);
      } else {
        triggerButtonRefs.current.delete(key);
      }
    };

  if (isLoading && !data) return <Skeleton className="h-72 rounded-2xl" />;
  if (error && !data) {
    return (
      <Card>
        <Card.Content>
          <Alert role="alert" status="danger">
            <Alert.Indicator>
              <CircleExclamation aria-hidden="true" className="size-5" />
            </Alert.Indicator>
            <Alert.Content>
              <Alert.Description className="text-[#B91C1C] dark:text-[#FCA5A5]">
                {error}
              </Alert.Description>
            </Alert.Content>
            {onRetry ? (
              <Button
                ref={panelRetryButtonRef}
                className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC]"
                isPending={Boolean(isRefreshing)}
                size="sm"
                variant="secondary"
                onPress={onRetry}
              >
                Thử lại
              </Button>
            ) : null}
          </Alert>
        </Card.Content>
      </Card>
    );
  }
  if (!data) return null;

  const hasRefreshError = Boolean(error);
  const formattedUpdatedAt = dateTimeFormat.format(new Date(data.generatedAt));

  const handleCompleted = () => {
    onActionCompleted?.();
  };

  return (
    <>
      <Card>
        <Card.Header>
          <div className="flex items-center gap-2">
            <Card.Title
              ref={forecastHeadingRef}
              className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC]"
              tabIndex={-1}
            >
              Dự báo vận hành
            </Card.Title>
            <Popover>
              <Button
                isIconOnly
                aria-label="Cách tính dự báo vận hành"
                size="sm"
                variant="ghost"
              >
                <CircleInfo aria-hidden="true" className="size-4" />
              </Button>
              <Popover.Content className="w-[min(26rem,calc(100vw-2rem))]">
                <Popover.Dialog
                  aria-label="Cách tính dự báo vận hành"
                  className="space-y-3 p-3 text-sm"
                >
                  <Popover.Heading className="font-semibold">
                    Cách tính dự báo
                  </Popover.Heading>
                  <p>
                    Hệ thống tính theo giờ Việt Nam (UTC+7), xuất phát từ số
                    ngăn thực sự cấp được (đã trừ kiện đang lưu, hàng trả, lượt
                    giữ chỗ và ngăn chưa đóng cửa).
                  </p>
                  <p>
                    Nhu cầu đến gồm kiện gửi thành công và các lượt bị từ chối
                    do hết ngăn (đã lọc trùng thử lại), dự báo theo 4 khung giờ
                    trong 48 giờ tới và trung bình 7 ngày kèm hệ số ngày sale.
                  </p>
                  <p className="text-muted">
                    Trong mỗi khung giờ, hệ thống tính lượng hàng đến trước khi
                    trừ lượt lấy để tránh bỏ sót lúc tủ đầy. Admin có thể duyệt
                    hành động khi dự báo thiếu ngăn trong 48 giờ tới.
                  </p>
                </Popover.Dialog>
              </Popover.Content>
            </Popover>
          </div>
          <Card.Description>
            48 giờ tới theo khung giờ & {data.horizonDays} ngày tới · Cập nhật
            lúc {formattedUpdatedAt} · Giờ Việt Nam
          </Card.Description>
        </Card.Header>
        <Card.Content className="gap-4">
          {hasRefreshError ? (
            <Alert role="alert" status="danger">
              <Alert.Indicator>
                <CircleExclamation aria-hidden="true" className="size-5" />
              </Alert.Indicator>
              <Alert.Content>
                <Alert.Description className="text-[#B91C1C] dark:text-[#FCA5A5]">
                  {error} Đang hiển thị bản dự báo gần nhất lúc{' '}
                  {formattedUpdatedAt} (giờ Việt Nam). Các thao tác tạm khóa cho
                  đến khi làm mới thành công.
                </Alert.Description>
              </Alert.Content>
              {onRetry ? (
                <Button
                  ref={panelRetryButtonRef}
                  className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068CC]"
                  isPending={Boolean(isRefreshing)}
                  size="sm"
                  variant="secondary"
                  onPress={onRetry}
                >
                  Thử lại
                </Button>
              ) : null}
            </Alert>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <span className="text-xs text-muted">
                Đang dùng / Khả dụng thực tế
              </span>
              <strong className="mt-1 block text-2xl tabular-nums">
                {numberFormat.format(data.currentOccupiedCompartments)} /{' '}
                {numberFormat.format(data.totalOperationalCompartments)}
              </strong>
              {typeof data.totalAllocatableCompartments === 'number' ? (
                <span className="text-xs text-muted">
                  Còn {numberFormat.format(data.totalAllocatableCompartments)}{' '}
                  ngăn cấp được ngay
                </span>
              ) : null}
            </div>
            <div>
              <span className="text-xs text-muted">Đỉnh dự kiến</span>
              <strong className="mt-1 block text-2xl tabular-nums">
                {numberFormat.format(data.forecastPeakOccupancyPercent)}%
              </strong>
            </div>
            <div>
              <span className="text-xs text-muted">Tủ cần xử lý</span>
              <strong className="mt-1 block text-2xl tabular-nums">
                {numberFormat.format(data.atRiskLockers.length)}
              </strong>
            </div>
          </div>

          {data.dailyForecast.length ? (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {data.dailyForecast.map((day) => (
                <div
                  key={day.date}
                  className="min-w-24 rounded-lg bg-surface-secondary p-2 text-center"
                >
                  <span className="block text-xs text-muted">
                    {day.date.slice(8, 10)}/{day.date.slice(5, 7)}
                  </span>
                  <strong className="block text-sm tabular-nums">
                    {day.forecastOccupancyPercent}%
                  </strong>
                  {day.isDemandEventDay ? (
                    <span className="text-[11px] text-warning">
                      Sau ngày sale
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {data.atRiskLockers.length ? (
            <ul className="divide-y divide-separator">
              {data.atRiskLockers.map((locker, lockerIndex) => {
                const reminderAction = locker.suggestedActions?.find(
                  (item) => item.actionType === 'EarlyPickupReminder',
                );
                const operatorAction = locker.suggestedActions?.find(
                  (item) => item.actionType === 'NotifyOperator',
                );
                const eligibleCount =
                  reminderAction?.eligibleResidentCount ?? 0;
                const actionDeadlineAt =
                  operatorAction?.deadlineAt ??
                  reminderAction?.deadlineAt ??
                  null;
                const shortfall = locker.firstShortfallCompartments ?? 0;
                const allocatable =
                  locker.allocatableCompartments ??
                  Math.max(
                    0,
                    locker.totalOperationalCompartments -
                      locker.currentOccupiedCompartments,
                  );

                return (
                  <li
                    key={locker.lockerId}
                    className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold">
                            {locker.lockerCode}
                          </span>
                          <Chip
                            color={
                              locker.riskLevel === 'critical'
                                ? 'danger'
                                : 'warning'
                            }
                            size="sm"
                            variant="soft"
                          >
                            {shortfall > 0 && locker.firstShortfallLabel
                              ? `Thiếu ${shortfall} ngăn · ${locker.firstShortfallLabel}`
                              : `${riskLabel[locker.riskLevel]} (${locker.forecastOccupancyPercent}%)`}
                          </Chip>
                          {locker.confidence === 'low' ? (
                            <Chip size="sm" variant="soft">
                              Dữ liệu ít
                            </Chip>
                          ) : null}
                        </div>
                        <p className="text-sm text-foreground">
                          {locker.reason}
                        </p>
                        <p className="text-xs text-muted">
                          Còn {numberFormat.format(allocatable)}/
                          {numberFormat.format(
                            locker.totalOperationalCompartments,
                          )}{' '}
                          ngăn cấp được{formatBreakdown(locker)} ·{' '}
                          {locker.assignedOperator ? (
                            <span>
                              Phụ trách: {locker.assignedOperator.fullName}
                            </span>
                          ) : (
                            <Link
                              aria-label={`Chưa phân công Operator cho tủ ${locker.lockerCode}`}
                              className="text-warning underline-offset-2 hover:underline"
                              to="/admin/lockers"
                            >
                              Chưa phân công Operator
                            </Link>
                          )}
                          {operatorAction ? (
                            <>
                              {' · '}
                              <span>
                                Hạn xử lý:{' '}
                                <span className="font-medium text-foreground tabular-nums">
                                  {actionDeadlineAt
                                    ? dateTimeFormat.format(
                                        new Date(actionDeadlineAt),
                                      )
                                    : 'Cần xử lý ngay'}
                                </span>
                              </span>
                            </>
                          ) : null}
                        </p>
                      </div>

                      {reminderAction && operatorAction ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            ref={setTriggerButtonRef(
                              locker.lockerId,
                              'reminder',
                            )}
                            aria-label={`Duyệt nhắc sớm (${eligibleCount}) cho tủ ${locker.lockerCode}`}
                            isDisabled={hasRefreshError || eligibleCount === 0}
                            size="sm"
                            variant="secondary"
                            onPress={() => {
                              lastModalOriginRef.current = {
                                lockerId: locker.lockerId,
                                lockerIndex,
                                action: 'reminder',
                              };
                              setReminderTarget(locker);
                            }}
                          >
                            <Persons aria-hidden="true" className="size-4" />
                            Duyệt nhắc sớm ({eligibleCount})
                          </Button>
                          <Button
                            ref={setTriggerButtonRef(
                              locker.lockerId,
                              'operator',
                            )}
                            aria-label={`Báo Operator cho tủ ${locker.lockerCode}`}
                            isDisabled={
                              hasRefreshError || !locker.assignedOperator
                            }
                            size="sm"
                            variant="secondary"
                            onPress={() => {
                              lastModalOriginRef.current = {
                                lockerId: locker.lockerId,
                                lockerIndex,
                                action: 'operator',
                              };
                              setOperatorTarget(locker);
                            }}
                          >
                            <Bell aria-hidden="true" className="size-4" />
                            Báo Operator
                          </Button>
                        </div>
                      ) : null}
                    </div>

                    {reminderAction?.lastExecutedAt ||
                    operatorAction?.lastExecutedAt ? (
                      <div className="flex flex-wrap gap-3 text-[11px] text-muted">
                        {reminderAction?.lastExecutedAt ? (
                          <span>
                            Đã nhắc sớm lúc{' '}
                            {timeFormat.format(
                              new Date(reminderAction.lastExecutedAt),
                            )}
                          </span>
                        ) : null}
                        {operatorAction?.lastExecutedAt ? (
                          <span>
                            Đã báo Operator lúc{' '}
                            {timeFormat.format(
                              new Date(operatorAction.lastExecutedAt),
                            )}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">
              Chưa có tủ nào có nguy cơ đầy trong kỳ dự báo.
            </p>
          )}
        </Card.Content>
      </Card>

      {reminderTarget ? (
        <EarlyPickupReminderModal
          key={reminderTarget.lockerId}
          canSend={data.atRiskLockers.some(
            (locker) =>
              locker.lockerId === reminderTarget.lockerId &&
              (locker.peakShortfallCompartments ?? 0) > 0,
          )}
          currentLocker={data.atRiskLockers.find(
            (locker) => locker.lockerId === reminderTarget.lockerId,
          )}
          isRetryingForecast={Boolean(isRefreshing || isLoading)}
          locker={reminderTarget}
          refreshError={hasRefreshError ? error : undefined}
          onClose={() => setReminderTarget(null)}
          onCompleted={handleCompleted}
          onRetryForecast={onRetry}
        />
      ) : null}

      {operatorTarget ? (
        <NotifyOperatorModal
          key={operatorTarget.lockerId}
          currentLocker={data.atRiskLockers.find(
            (locker) => locker.lockerId === operatorTarget.lockerId,
          )}
          isRetryingForecast={Boolean(isRefreshing || isLoading)}
          locker={operatorTarget}
          refreshError={hasRefreshError ? error : undefined}
          onClose={() => setOperatorTarget(null)}
          onCompleted={handleCompleted}
          onRetryForecast={onRetry}
        />
      ) : null}
    </>
  );
}
