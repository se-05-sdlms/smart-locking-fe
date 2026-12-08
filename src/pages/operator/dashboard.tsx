import { Button, Chip } from '@heroui/react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  PageContainer,
  PageHeader,
  SectionCard,
  StatStrip,
  StatTile,
} from '@/components/ui/page-layout';
import { useOperationsRealtime } from '@/hooks/use-operations-realtime';
import { useLockerAlerts } from '@/hooks/use-locker-alerts';
import { CONNECTION_STATUS_DISPLAY } from '@/constants/operator-locker';
import {
  operationsService,
  type OperationalLocker,
} from '@/services/operations-service';

export default function OperatorDashboardPage() {
  const navigate = useNavigate();
  const [lockers, setLockers] = useState<OperationalLocker[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setLockers(await operationsService.lockers());
      setError('');
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Không thể tải dữ liệu vận hành.',
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  const onLockerEvent = useLockerAlerts(lockers);

  useOperationsRealtime(
    lockers.map((locker) => locker.id),
    () => void load(),
    onLockerEvent,
  );

  const available = lockers.reduce(
    (sum, locker) => sum + locker.activeCompartments,
    0,
  );
  const parcels = lockers.reduce(
    (sum, locker) => sum + locker.storedParcels,
    0,
  );
  const incidents = lockers.reduce(
    (sum, locker) => sum + locker.openIncidents,
    0,
  );

  return (
    <PageContainer>
      <PageHeader
        actions={
          <>
            <Button
              variant="secondary"
              onPress={() => navigate('/operator/overdue-clearance')}
            >
              Xử lý hàng quá hạn ({parcels})
            </Button>
            <Button onPress={() => navigate('/operator/maintenance')}>
              Quản lý bảo trì
            </Button>
          </>
        }
        description="Trạng thái trực tiếp trong phạm vi được phân công."
        title="Vận hành locker"
      />
      {error ? (
        <div className="rounded-[16px] border border-danger/20 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </div>
      ) : null}
      <StatStrip columns={3}>
        <StatTile label="Tủ được giao" value={lockers.length} />
        <StatTile label="Ngăn hoạt động" tone="success" value={available} />
        <StatTile
          label="Sự cố cần xử lý"
          tone={incidents > 0 ? 'danger' : 'default'}
          value={incidents}
        />
      </StatStrip>
      <div className="grid gap-4 lg:grid-cols-2">
        {lockers.map((locker) => (
          <SectionCard
            key={locker.id}
            actions={
              <Chip
                color={CONNECTION_STATUS_DISPLAY[locker.connection].color}
                variant="soft"
              >
                {CONNECTION_STATUS_DISPLAY[locker.connection].label}
              </Chip>
            }
            description={locker.address}
            title={locker.code}
          >
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-[14px] bg-surface-secondary px-3 py-3">
                <strong className="block text-2xl font-semibold tabular-nums text-foreground">
                  {locker.activeCompartments}
                </strong>
                <span className="text-xs text-muted">Ngăn hoạt động</span>
              </div>
              <div className="rounded-[14px] bg-surface-secondary px-3 py-3">
                <strong className="block text-2xl font-semibold tabular-nums text-foreground">
                  {locker.storedParcels}
                </strong>
                <span className="text-xs text-muted">Kiện đang lưu</span>
              </div>
              <div className="rounded-[14px] bg-surface-secondary px-3 py-3">
                <strong className="block text-2xl font-semibold tabular-nums text-foreground">
                  {locker.openIncidents}
                </strong>
                <span className="text-xs text-muted">Sự cố mở</span>
              </div>
            </div>
          </SectionCard>
        ))}
      </div>
    </PageContainer>
  );
}
