import type { IncidentDetail } from '@/types/incident';
import type {
  OperatorCompartment,
  OperatorLockerDetail,
} from '@/types/operator-locker';

import { Button, Card, Chip, Skeleton } from '@heroui/react';
import ArrowRotateRight from '@gravity-ui/icons/ArrowRotateRight';

import {
  COMPARTMENT_OPERATIONAL_STATUS_DISPLAY,
  CONNECTION_STATUS_DISPLAY,
  DOOR_STATUS_DISPLAY,
  LOCKER_OPERATIONAL_STATUS_DISPLAY,
} from '@/constants/operator-locker';

type IncidentLockerStatusCardProps = {
  incident: IncidentDetail;
  locker: OperatorLockerDetail | null;
  status: 'idle' | 'loading' | 'success' | 'error';
  errorMessage?: string;
  onRefresh: () => void;
};

const dateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
});

function formatStoredAt(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? '—' : dateTimeFormatter.format(date);
}

function normalizePhone(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');

  if (digits.startsWith('84') && digits.length >= 10) {
    return `0${digits.slice(2)}`;
  }

  return digits;
}

function findReportedCompartment(
  incident: IncidentDetail,
  compartments: OperatorCompartment[],
): OperatorCompartment | null {
  if (incident.lockerCompartmentId) {
    const byId = compartments.find(
      (c) => c.id === incident.lockerCompartmentId,
    );

    if (byId) return byId;
  }

  if (incident.lockerCompartmentCode) {
    const byCode = compartments.find(
      (c) => c.code === incident.lockerCompartmentCode,
    );

    if (byCode) return byCode;
  }

  const targetCode = incident.parcelCode ?? incident.returnCode;

  if (targetCode) {
    return (
      compartments.find((c) => c.packageInfo?.code === targetCode) ?? null
    );
  }

  return null;
}

function formatPackageType(type: 'Delivery' | 'Return') {
  return type === 'Return' ? 'Đơn trả hàng' : 'Đơn giao hàng';
}

export function IncidentLockerStatusCard({
  incident,
  locker,
  status,
  errorMessage,
  onRefresh,
}: IncidentLockerStatusCardProps) {
  const normalizedReporterPhone = normalizePhone(incident.reporterPhone);
  const compartments = locker?.compartments ?? [];
  const occupiedCount = compartments.filter((c) => c.isOccupied).length;
  const openDoorsCount = compartments.filter(
    (c) => c.doorStatus === 'Open',
  ).length;

  const reportedCompartment = locker
    ? findReportedCompartment(incident, compartments)
    : null;

  const reporterOccupiedCompartments =
    locker && normalizedReporterPhone
      ? compartments.filter(
          (c) =>
            c.isOccupied &&
            c.packageInfo?.phoneNumber &&
            normalizePhone(c.packageInfo.phoneNumber) ===
              normalizedReporterPhone,
        )
      : [];

  const otherReporterCompartments = reportedCompartment
    ? reporterOccupiedCompartments.filter(
        (c) => c.id !== reportedCompartment.id,
      )
    : reporterOccupiedCompartments;

  const connectionDisplay = locker
    ? (CONNECTION_STATUS_DISPLAY[locker.connectionStatus] ??
      CONNECTION_STATUS_DISPLAY.Unknown)
    : null;
  const operationalDisplay = locker
    ? (LOCKER_OPERATIONAL_STATUS_DISPLAY[locker.operationalStatus] ??
      LOCKER_OPERATIONAL_STATUS_DISPLAY.Unknown)
    : null;

  return (
    <Card className="border border-border/70 bg-default/30">
      <Card.Content className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold">
            Tình trạng tủ · {incident.lockerCode}
          </span>
          <Button
            isDisabled={status === 'loading'}
            size="sm"
            variant="ghost"
            onPress={onRefresh}
          >
            <ArrowRotateRight aria-hidden="true" className="size-3.5" />
            Làm mới
          </Button>
        </div>

        {status === 'loading' && !locker ? (
          <div className="space-y-2">
            <Skeleton className="h-5 w-2/3 rounded-lg" />
            <Skeleton className="h-14 w-full rounded-xl" />
          </div>
        ) : null}

        {status === 'error' && !locker ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
            <span>
              {errorMessage || 'Không tải được tình trạng tủ hiện tại.'}
            </span>
            <Button size="sm" variant="secondary" onPress={onRefresh}>
              Thử lại
            </Button>
          </div>
        ) : null}

        {locker && connectionDisplay && operationalDisplay ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip color={connectionDisplay.color} size="sm" variant="soft">
                {connectionDisplay.label}
              </Chip>
              <Chip color={operationalDisplay.color} size="sm" variant="soft">
                {operationalDisplay.label}
              </Chip>
              <Chip size="sm" variant="soft">
                {occupiedCount}/{compartments.length} ngăn có hàng
              </Chip>
              {openDoorsCount > 0 ? (
                <Chip color="warning" size="sm" variant="soft">
                  {openDoorsCount} cửa đang mở
                </Chip>
              ) : null}
            </div>

            {reportedCompartment ? (
              <div className="space-y-2 rounded-xl border border-border/80 bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    Ngăn {reportedCompartment.code}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Chip
                      color={
                        (
                          DOOR_STATUS_DISPLAY[reportedCompartment.doorStatus] ??
                          DOOR_STATUS_DISPLAY.Unknown
                        ).color
                      }
                      size="sm"
                      variant="soft"
                    >
                      {
                        (
                          DOOR_STATUS_DISPLAY[reportedCompartment.doorStatus] ??
                          DOOR_STATUS_DISPLAY.Unknown
                        ).label
                      }
                    </Chip>
                    <Chip
                      color={
                        reportedCompartment.isOccupied ? 'accent' : 'default'
                      }
                      size="sm"
                      variant="soft"
                    >
                      {reportedCompartment.isOccupied
                        ? 'Đang có hàng'
                        : 'Đang trống'}
                    </Chip>
                    <Chip
                      color={
                        (
                          COMPARTMENT_OPERATIONAL_STATUS_DISPLAY[
                            reportedCompartment.operationalStatus
                          ] ?? COMPARTMENT_OPERATIONAL_STATUS_DISPLAY.Unknown
                        ).color
                      }
                      size="sm"
                      variant="soft"
                    >
                      {
                        (
                          COMPARTMENT_OPERATIONAL_STATUS_DISPLAY[
                            reportedCompartment.operationalStatus
                          ] ?? COMPARTMENT_OPERATIONAL_STATUS_DISPLAY.Unknown
                        ).label
                      }
                    </Chip>
                  </div>
                </div>

                {reportedCompartment.packageInfo ? (
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        {formatPackageType(
                          reportedCompartment.packageInfo.type,
                        )}{' '}
                        · {reportedCompartment.packageInfo.code}
                      </span>
                      {normalizedReporterPhone ? (
                        normalizePhone(
                          reportedCompartment.packageInfo.phoneNumber,
                        ) === normalizedReporterPhone ? (
                          <Chip color="success" size="sm" variant="soft">
                            Khớp người báo cáo
                          </Chip>
                        ) : (
                          <Chip color="warning" size="sm" variant="soft">
                            Khác SĐT người báo
                          </Chip>
                        )
                      ) : null}
                    </div>
                    <p className="text-muted">
                      Chủ kiện:{' '}
                      {reportedCompartment.packageInfo.residentName ??
                        'Chưa rõ'}{' '}
                      · SĐT: {reportedCompartment.packageInfo.phoneNumber ?? '—'}{' '}
                      · Gửi lúc{' '}
                      {formatStoredAt(reportedCompartment.packageInfo.storedAt)}
                    </p>
                  </div>
                ) : !reportedCompartment.isOccupied ? (
                  <div className="space-y-1 text-xs text-muted">
                    <p>
                      Ngăn {reportedCompartment.code} hiện đang trống — không có
                      kiện hàng đang gửi.
                    </p>
                    {otherReporterCompartments.length > 0 ? (
                      <p className="font-medium text-warning">
                        Người báo hiện đang có hàng ở ngăn{' '}
                        {otherReporterCompartments
                          .map(
                            (c) =>
                              `${c.code}${c.packageInfo?.code ? ` (${c.packageInfo.code})` : ''}`,
                          )
                          .join(', ')}
                        .
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : otherReporterCompartments.length > 0 ? (
              <div className="space-y-1.5 rounded-xl border border-border/80 bg-surface p-3 text-xs">
                <p className="font-semibold text-foreground">
                  Ngăn người báo đang gửi hàng tại tủ này:
                </p>
                {otherReporterCompartments.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-muted"
                  >
                    <span>
                      <strong className="text-foreground">Ngăn {c.code}</strong>{' '}
                      ·{' '}
                      {
                        (
                          DOOR_STATUS_DISPLAY[c.doorStatus] ??
                          DOOR_STATUS_DISPLAY.Unknown
                        ).label
                      }
                    </span>
                    {c.packageInfo ? (
                      <span>
                        {formatPackageType(c.packageInfo.type)} ·{' '}
                        {c.packageInfo.code}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : normalizedReporterPhone ? (
              <p className="text-xs text-muted">
                Không tìm thấy kiện hàng đang gửi của SĐT{' '}
                {incident.reporterPhone} tại tủ này.
              </p>
            ) : null}
          </div>
        ) : null}
      </Card.Content>
    </Card>
  );
}
