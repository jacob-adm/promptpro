export interface AppSettings {
  maxRecentItems: number;
  cacheExpirationMinutes: number;
  maxConcurrentTasks: number;
  performanceMonitoringInterval: number;
  accessibilityMode: boolean;
  performanceMonitoringEnabled: boolean;
}

export function getAppSettings(): AppSettings {
  return {
    maxRecentItems: 10,
    cacheExpirationMinutes: 60,
    maxConcurrentTasks: 5,
    performanceMonitoringInterval: 5000,
    accessibilityMode: false,
    performanceMonitoringEnabled: true,
  };
} 