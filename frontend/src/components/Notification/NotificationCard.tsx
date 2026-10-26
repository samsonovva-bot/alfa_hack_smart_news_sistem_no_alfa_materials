import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Newspaper, RefreshCw } from 'lucide-react';
import { usePush } from '../../api/hooks';
import { Button } from '../UI/Button';
import { Skeleton } from '../UI/Skeleton';
import { useToast } from '../UI/Toast';
import { track } from '../../telemetry/tracker';
import { useExposure } from '../../telemetry/visibility';

export function NotificationCard() {
  const query = usePush();
  const toast = useToast();
  const ref = useRef<HTMLElement>(null);
  const notification = query.data;
  const impression = useExposure(
    ref,
    notification?.push_flag && notification.notification_id
      ? {
          kind: 'notification',
          contentId: notification.notification_id,
          deliveryId: notification.delivery_id,
          notificationId: notification.notification_id,
        }
      : null,
  );
  useEffect(() => {
    if (query.isError) toast();
  }, [query.isError, toast]);
  if (query.isPending || query.isFetching)
    return (
      <section
        className="panel notification-loading"
        data-testid="service-notification"
        data-state="loading"
        aria-busy="true"
      >
        <Skeleton />
        <Skeleton className="short" />
      </section>
    );
  if (query.isError || !notification)
    return (
      <section
        className="panel error-inline"
        data-testid="service-notification"
        data-state="error"
        role="alert"
      >
        <span>Не удалось загрузить уведомления</span>
        <Button onClick={() => void query.refetch()} aria-label="Повторить загрузку уведомлений">
          <RefreshCw size={16} />
          Повторить
        </Button>
      </section>
    );
  if (!notification.push_flag)
    return (
      <section
        className="panel notification-empty"
        data-testid="service-notification"
        data-state="empty"
        data-delivery-id={notification.delivery_id}
      >
        <Newspaper size={21} />
        <span>Нет актуальных уведомлений</span>
      </section>
    );
  return (
    <section
      ref={ref}
      className="service-notification"
      data-testid="service-notification"
      data-state="ready"
      data-notification-id={notification.notification_id ?? undefined}
      data-delivery-id={notification.delivery_id}
    >
      <div className="notification-symbol">
        <Newspaper size={26} strokeWidth={1.5} />
      </div>
      <div className="notification-content">
        <span className="eyebrow">
          НОВОСТНЫЕ РЕКОМЕНДАЦИИ <i />
        </span>
        <h2>События, которые важны вашему бизнесу</h2>
        <p>{notification.text}</p>
      </div>
      <Link
        to="/feed"
        className="button button-primary"
        data-testid="notification-details"
        onClick={() =>
          track('notification_details_clicked', {
            notification_id: notification.notification_id,
            delivery_id: notification.delivery_id,
            impression_event_id: impression.current,
            target_route: '/feed',
          })
        }
      >
        Подробнее
        <ArrowUpRight size={18} />
      </Link>
    </section>
  );
}
