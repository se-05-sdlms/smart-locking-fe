import type { IncidentDetail, LockerDispatchQueueItem } from '@/types/incident';

import { useEffect, useRef, useState } from 'react';
import {
  AlertDialog,
  Button,
  Label,
  TextArea,
  TextField,
  toast,
} from '@heroui/react';
import CircleCheck from '@gravity-ui/icons/CircleCheck';

import { ErrorAlert, formatShortTime } from './incident-detail-drawer';

import { useAuth } from '@/auth/auth-context';
import { DISPATCH_ETA_PRESETS } from '@/constants/incident';
import {
  departLockerDispatch,
  getIncidentMutationErrorMessage,
  startIncidentSiteVisit,
  updateLockerDispatchEta,
} from '@/services/incident-service';

export type DispatchDepartureDialogTarget = {
  id: string;
  lockerCode: string;
  estimatedMinutes: number | null;
  openIncidentCount: number;
};

type DispatchDepartureDialogProps = {
  isOpen: boolean;
  mode: 'depart' | 'update_eta' | 'start_incident';
  dispatch: DispatchDepartureDialogTarget | null;
  onOpenChange: (isOpen: boolean) => void;
  onSuccess: (updated: LockerDispatchQueueItem | IncidentDetail) => void;
};

const createIdempotencyKey = () =>
  typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export function DispatchDepartureDialog({
  isOpen,
  mode,
  dispatch,
  onOpenChange,
  onSuccess,
}: DispatchDepartureDialogProps) {
  const { user } = useAuth();
  const [etaMinutes, setEtaMinutes] = useState<number | null>(
    dispatch?.estimatedMinutes ?? null,
  );
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    createIdempotencyKey(),
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    setEtaMinutes(dispatch?.estimatedMinutes ?? null);
    setNotes('');
    setIdempotencyKey(createIdempotencyKey());
    setError('');
  }, [isOpen, dispatch?.id, dispatch?.estimatedMinutes, mode]);

  const selectEta = (nextMinutes: number | null) => {
    setEtaMinutes(nextMinutes);
    setIdempotencyKey(createIdempotencyKey());
  };

  const changeNotes = (nextNotes: string) => {
    setNotes(nextNotes);
    setIdempotencyKey(createIdempotencyKey());
  };

  const submit = async () => {
    if (!dispatch || pending.current) return;

    pending.current = true;
    setBusy(true);
    setError('');

    try {
      const updated =
        mode === 'start_incident'
          ? await startIncidentSiteVisit(
              dispatch.id,
              etaMinutes,
              notes,
              idempotencyKey,
            )
          : mode === 'update_eta'
            ? await updateLockerDispatchEta(
                dispatch.id,
                etaMinutes,
                notes,
                idempotencyKey,
              )
            : await departLockerDispatch(
                dispatch.id,
                etaMinutes,
                notes,
                idempotencyKey,
              );

      const summary =
        mode === 'start_incident'
          ? (updated as IncidentDetail).activeDispatch
          : (updated as LockerDispatchQueueItem);
      const lockerCode = updated.lockerCode || dispatch.lockerCode;
      const syncedCount =
        (mode === 'start_incident'
          ? (summary as IncidentDetail['activeDispatch'])?.affectedIncidentCount
          : (updated as LockerDispatchQueueItem).openIncidentCount) ||
        dispatch.openIncidentCount;

      let title: string;
      let description: string;

      if (summary?.status === 'OnSite') {
        const arrivedSuffix = summary.arrivedAt
          ? ` tại tủ từ ${formatShortTime(summary.arrivedAt)}`
          : ' tại tủ';

        title =
          mode === 'start_incident'
            ? `Đã ghép vào chuyến đang có mặt tại tủ ${lockerCode}`
            : `Chuyến tại tủ ${lockerCode} đã có mặt`;
        description = `${summary.operatorName ?? 'Nhân viên vận hành'} đã có mặt${arrivedSuffix} · ${mode === 'start_incident' ? `đồng bộ ${syncedCount}` : syncedCount} sự cố`;
      } else {
        const etaDescription = summary?.estimatedArrivalAt
          ? `Dự kiến đến lúc ${formatShortTime(summary.estimatedArrivalAt)}${
              summary.estimatedMinutes
                ? ` (${summary.estimatedMinutes} phút)`
                : ''
            }`
          : 'Đang đến · chưa có giờ dự kiến';
        const joinedOther =
          mode === 'start_incident' &&
          summary?.status === 'EnRoute' &&
          summary.operatorUserId &&
          user?.id &&
          summary.operatorUserId !== user.id;

        title = joinedOther
          ? `Đã ghép vào chuyến đang đến tủ ${lockerCode}`
          : mode === 'update_eta'
            ? `Đã cập nhật thời gian dự kiến đến tủ ${lockerCode}`
            : `Đã cập nhật đang đến tủ ${lockerCode}`;
        description = joinedOther
          ? `${summary.operatorName ?? 'Nhân viên vận hành'} đang đến · ${etaDescription} · đồng bộ ${syncedCount} sự cố`
          : `${etaDescription} · đồng bộ ${syncedCount} sự cố`;
      }

      toast.success(title, {
        description,
        indicator: <CircleCheck aria-hidden="true" className="size-5" />,
      });
      onOpenChange(false);
      onSuccess(updated);
    } catch (err) {
      setError(getIncidentMutationErrorMessage(err));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return (
    <AlertDialog>
      <AlertDialog.Backdrop
        isDismissable={!busy}
        isOpen={isOpen && dispatch !== null}
        onOpenChange={(open) => {
          if (!open && !busy) onOpenChange(false);
        }}
      >
        <AlertDialog.Container size="sm">
          <AlertDialog.Dialog>
            <AlertDialog.Header>
              <AlertDialog.Heading>
                {mode === 'update_eta'
                  ? `Cập nhật thời gian dự kiến đến tủ ${dispatch?.lockerCode ?? ''}`
                  : `Bắt đầu đến tủ ${dispatch?.lockerCode ?? ''}`}
              </AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body className="space-y-4">
              <p className="text-sm text-muted">
                {mode === 'update_eta' ? (
                  <>
                    Cập nhật thời gian dự kiến có mặt tại tủ cho{' '}
                    <strong>{dispatch?.openIncidentCount ?? 0}</strong> sự cố
                    đang mở được ghép chuyến.
                  </>
                ) : mode === 'start_incident' ? (
                  <>
                    Xác nhận bạn đang di chuyển đến tủ{' '}
                    <strong>{dispatch?.lockerCode ?? ''}</strong>. Hệ thống sẽ
                    gắn chuyến, cập nhật trạng thái &quot;Nhân viên vận hành
                    đang đến tủ&quot; và thông báo cho cư dân.
                  </>
                ) : (
                  <>
                    Toàn bộ <strong>{dispatch?.openIncidentCount ?? 0}</strong>{' '}
                    sự cố đang mở tại tủ này sẽ được đồng bộ trạng thái
                    &quot;Nhân viên vận hành đang đến tủ&quot; và gửi thông báo
                    tới người báo cáo.
                  </>
                )}
              </p>

              <div className="space-y-2">
                <p className="text-sm font-medium">
                  {mode === 'update_eta'
                    ? 'Thời gian dự kiến mới từ hiện tại (không bắt buộc)'
                    : 'Thời gian dự kiến đến tủ (không bắt buộc)'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    isDisabled={busy}
                    size="sm"
                    variant={etaMinutes === null ? 'primary' : 'secondary'}
                    onPress={() => selectEta(null)}
                  >
                    Chưa rõ (bỏ trống)
                  </Button>
                  {DISPATCH_ETA_PRESETS.map((minutes) => (
                    <Button
                      key={minutes}
                      isDisabled={busy}
                      size="sm"
                      variant={etaMinutes === minutes ? 'primary' : 'secondary'}
                      onPress={() =>
                        selectEta(etaMinutes === minutes ? null : minutes)
                      }
                    >
                      {minutes} phút
                    </Button>
                  ))}
                </div>
              </div>

              <TextField
                fullWidth
                isDisabled={busy}
                isRequired={false}
                value={notes}
                onChange={changeNotes}
              >
                <Label>Ghi chú nội bộ chuyến đi (không bắt buộc)</Label>
                <TextArea
                  placeholder="Ví dụ: Đang di chuyển qua sảnh B..."
                  rows={3}
                />
              </TextField>

              {error ? <ErrorAlert message={error} /> : null}
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button
                isDisabled={busy}
                variant="ghost"
                onPress={() => onOpenChange(false)}
              >
                Hủy
              </Button>
              <Button
                isDisabled={busy}
                variant="primary"
                onPress={() => void submit()}
              >
                {busy
                  ? 'Đang lưu...'
                  : mode === 'update_eta'
                    ? 'Cập nhật ETA'
                    : 'Xác nhận bắt đầu đi'}
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </AlertDialog>
  );
}
