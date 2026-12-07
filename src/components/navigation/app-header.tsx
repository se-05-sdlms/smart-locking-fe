import type { AppRole } from '@/config/navigation';
import type { ReactNode } from 'react';

import { Breadcrumbs, Button, Surface, Toolbar, Tooltip } from '@heroui/react';
import Calendar from '@gravity-ui/icons/Calendar';
import CircleQuestion from '@gravity-ui/icons/CircleQuestion';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { NotificationInbox } from '@/components/navigation/notification-inbox';
import { getNavigationItem } from '@/config/navigation';

export function AppHeader({
  role,
  menuTrigger,
}: {
  role: AppRole;
  menuTrigger?: ReactNode;
}) {
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const [now, setNow] = useState(() => new Date());
  const currentItem = getNavigationItem(pathname, role);
  const isOperatorDashboard = pathname === '/operator';
  const isOperatorSettings = pathname === '/operator/settings';
  const headerTitle =
    pathname === '/admin/users'
      ? 'Quản lý người dùng'
      : (currentItem?.label ?? 'Tổng quan');
  const lockerId =
    currentItem?.path === '/operator/lockers'
      ? pathname.slice('/operator/lockers/'.length).split('/')[0]
      : '';
  // Locker URLs use backend UUIDs; show the code passed by the locker list
  // (or a generic label when the page is opened from a direct link).
  const lockerLabel = lockerId
    ? ((state as { lockerCode?: string } | null)?.lockerCode ?? 'Chi tiết tủ')
    : '';
  const overdueParcelId =
    currentItem?.path === '/operator/overdue-clearance'
      ? pathname.slice('/operator/overdue-clearance/'.length).split('/')[0]
      : '';
  // Parcel URLs use backend UUIDs; show the code passed by the overdue list
  // (or a generic label when the page is opened from a direct link).
  const overdueParcelLabel = overdueParcelId
    ? ((state as { parcelCode?: string } | null)?.parcelCode ??
      'Chi tiết bưu kiện')
    : '';

  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 1_000);

    return () => window.clearInterval(interval);
  }, []);

  const date = new Intl.DateTimeFormat('vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(now);
  const time = new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);

  return (
    <Surface className="flex h-16 min-w-0 shrink-0 items-center justify-between gap-2 border-b border-border bg-background/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
      {menuTrigger}
      <div className="min-w-0 flex-1 overflow-hidden">
        {isOperatorDashboard ? (
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">
              Xin chào, Operator
            </h1>
            <p className="truncate text-xs text-muted">
              Tổng quan tình trạng các tủ bạn đang quản lý hôm nay.
            </p>
          </div>
        ) : isOperatorSettings ? (
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">
              Cài đặt
            </h1>
            <p className="truncate text-xs text-muted">
              Thông tin tài khoản Operator
            </p>
          </div>
        ) : currentItem?.path === '/operator/lockers' ||
          currentItem?.path === '/operator/overdue-clearance' ? (
          <Breadcrumbs aria-label="Đường dẫn trang">
            <Breadcrumbs.Item
              className="!text-xl font-semibold tracking-tight"
              onPress={
                lockerId
                  ? () => navigate('/operator/lockers')
                  : overdueParcelId
                    ? () => navigate('/operator/overdue-clearance')
                    : undefined
              }
            >
              {currentItem.path === '/operator/lockers'
                ? 'Tủ của tôi'
                : 'Xử lý quá hạn'}
            </Breadcrumbs.Item>
            {lockerId || overdueParcelId ? (
              <Breadcrumbs.Item className="!text-xl font-semibold tracking-tight">
                {lockerLabel || overdueParcelLabel}
              </Breadcrumbs.Item>
            ) : null}
          </Breadcrumbs>
        ) : (
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {headerTitle}
          </h1>
        )}
      </div>
      <Toolbar aria-label="Thao tác ứng dụng" className="shrink-0 gap-1">
        {isOperatorDashboard ? (
          <time
            className="mr-3 hidden items-center gap-3 sm:flex"
            dateTime={now.toISOString()}
          >
            <Calendar aria-hidden="true" className="size-5 text-accent" />
            <span>
              <span className="block text-sm font-medium capitalize">
                {date}
              </span>
              <span className="block text-xs tabular-nums text-muted">
                {time}
              </span>
            </span>
          </time>
        ) : null}
        <NotificationInbox role={role} />
        <Tooltip>
          <Tooltip.Trigger>
            <Button isIconOnly aria-label="Trợ giúp" size="sm" variant="ghost">
              <CircleQuestion aria-hidden="true" className="size-5" />
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content>Trợ giúp</Tooltip.Content>
        </Tooltip>
      </Toolbar>
    </Surface>
  );
}
