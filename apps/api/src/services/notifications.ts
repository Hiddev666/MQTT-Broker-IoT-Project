import type { NotificationDto } from '@smartbox/contracts';
import { Errors } from '../errors.js';
import type { BackendRepository, NotificationRecord } from '../types.js';
import type { AuthenticatedPrincipal } from './auth.js';

export function toNotificationDto(notification: NotificationRecord): NotificationDto {
  return {
    id: notification.id,
    deliveryId: notification.deliveryId,
    purpose: notification.purpose,
    status: notification.status,
    recipientMasked: notification.recipientMasked,
    retryCount: notification.retryCount,
    createdAt: notification.createdAt,
  };
}

export class NotificationService {
  constructor(
    private readonly repository: BackendRepository,
    private readonly maxRetries: number,
  ) {}

  async list(input: { page: number; pageSize: number; purpose?: 'OTP_COURIER' | 'DELIVERY_RECEIVED' }): Promise<{
    items: NotificationDto[];
    total: number;
  }> {
    const [notifications, total] = await Promise.all([
      this.repository.listNotifications(input),
      this.repository.countNotifications(input),
    ]);
    return { items: notifications.map(toNotificationDto), total };
  }

  async queueSummary(): Promise<{
    pending: number;
    processing: number;
    sent: number;
    failed: number;
    retry: number;
  }> {
    const all = await this.repository.listNotifications({ page: 1, pageSize: 1000 });
    const summary = { pending: 0, processing: 0, sent: 0, failed: 0, retry: 0 };
    for (const item of all) {
      if (item.status === 'PENDING') summary.pending += 1;
      else if (item.status === 'PROCESSING') summary.processing += 1;
      else if (item.status === 'SENT') summary.sent += 1;
      else if (item.status === 'FAILED') summary.failed += 1;
      else if (item.status === 'RETRY') summary.retry += 1;
    }
    return summary;
  }

  async retry(principal: AuthenticatedPrincipal, id: string): Promise<NotificationDto> {
    const notification = await this.repository.retryNotification({
      notificationId: id,
      now: new Date().toISOString(),
      actorUserId: principal.user.id,
      maxRetries: this.maxRetries,
    });
    if (!notification) throw Errors.conflict('NOTIFICATION_RETRY_LIMIT', 'Notification retry limit reached');
    return toNotificationDto(notification);
  }
}
