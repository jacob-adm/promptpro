import { getAppSettings } from '../config/appConfig';

interface PerformanceMetric {
  name: string;
  value: number;
  timestamp: Date;
  metadata?: Record<string, unknown>;
}

interface PerformanceReport {
  metrics: PerformanceMetric[];
  summary: {
    averageResponseTime: number;
    memoryUsage: number;
    cpuUsage: number;
    errorRate: number;
  };
}

class PerformanceMonitor {
  private static instance: PerformanceMonitor;
  private metrics: PerformanceMetric[] = [];
  private readonly maxMetrics = 1000;
  private readonly reportInterval = 60000; // 1 minute

  private constructor() {
    if (getAppSettings().performanceMonitoringEnabled) {
      this.startMonitoring();
    }
  }

  public static getInstance(): PerformanceMonitor {
    if (!PerformanceMonitor.instance) {
      PerformanceMonitor.instance = new PerformanceMonitor();
    }
    return PerformanceMonitor.instance;
  }

  private startMonitoring(): void {
    setInterval(() => {
      this.collectSystemMetrics();
    }, this.reportInterval);
  }

  public trackMetric(name: string, value: number, metadata?: Record<string, unknown>): void {
    if (!getAppSettings().performanceMonitoringEnabled) return;

    const metric: PerformanceMetric = {
      name,
      value,
      timestamp: new Date(),
      metadata,
    };

    this.metrics.push(metric);
    this.pruneMetrics();
  }

  private pruneMetrics(): void {
    if (this.metrics.length > this.maxMetrics) {
      this.metrics = this.metrics.slice(-this.maxMetrics);
    }
  }

  private async collectSystemMetrics(): Promise<void> {
    try {
      const memoryUsage = process.memoryUsage();
      const cpuUsage = process.cpuUsage();

      this.trackMetric('memory.heapUsed', memoryUsage.heapUsed);
      this.trackMetric('memory.rss', memoryUsage.rss);
      this.trackMetric('cpu.user', cpuUsage.user);
      this.trackMetric('cpu.system', cpuUsage.system);
    } catch (error) {
      console.error('Failed to collect system metrics:', error);
    }
  }

  public getMetrics(name?: string): PerformanceMetric[] {
    return name
      ? this.metrics.filter((metric) => metric.name === name)
      : this.metrics;
  }

  public generateReport(): PerformanceReport {
    const recentMetrics = this.metrics.slice(-100);
    const responseTimes = recentMetrics
      .filter((m) => m.name === 'responseTime')
      .map((m) => m.value);

    const errors = recentMetrics.filter((m) => m.name === 'error').length;

    return {
      metrics: recentMetrics,
      summary: {
        averageResponseTime: responseTimes.length
          ? responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length
          : 0,
        memoryUsage: process.memoryUsage().heapUsed,
        cpuUsage: process.cpuUsage().user,
        errorRate: errors / recentMetrics.length,
      },
    };
  }

  public clearMetrics(): void {
    this.metrics = [];
  }
}

export const performanceMonitor = PerformanceMonitor.getInstance(); 