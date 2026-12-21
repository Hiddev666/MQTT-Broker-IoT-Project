import { DeliveryStatus } from '@smartbox/contracts';
import type { BackendRepository } from '../types.js';

export interface DashboardSummary {
  activeDeliveries: number;
  completedToday: number;
  failedToday: number;
  devicesOnline: number;
  pendingCommands: number;
  failedPublishCount: number;
  serverTime: string;
}

export class DashboardService {
  constructor(private readonly repository: BackendRepository) {}

  async summary(): Promise<DashboardSummary> {
    const now = new Date();
    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const [activeDeliveries, completedToday, failedToday, devicesOnline, pendingCommands, failedPublishCount] =
      await Promise.all([
        this.repository.countActiveDeliveries(),
        this.repository.countDeliveriesByStatus(DeliveryStatus.COMPLETED, since),
        this.repository.countDeliveriesByStatus(DeliveryStatus.FAILED, since),
        this.repository.countOnlineDevices(),
        this.repository.countPendingCommands(now.toISOString()),
        this.repository.getMetric('failedPublishCount'),
      ]);

    return {
      activeDeliveries,
      completedToday,
      failedToday,
      devicesOnline,
      pendingCommands,
      failedPublishCount,
      serverTime: now.toISOString(),
    };
  }
}
