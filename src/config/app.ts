import { z } from 'zod';

// Feature flags schema
export const featureFlagsSchema = z.object({
  enableAnalytics: z.boolean().default(false),
  enableSharing: z.boolean().default(true),
  enableA11y: z.boolean().default(true),
  enablePerformanceMonitoring: z.boolean().default(true),
  enableResourceManagement: z.boolean().default(true),
});

// App settings schema
export const appSettingsSchema = z.object({
  maxRecentItems: z.number().min(1).max(100).default(10),
  cacheExpirationMinutes: z.number().min(1).max(1440).default(60),
  maxConcurrentTasks: z.number().min(1).max(10).default(3),
  performanceMonitoringInterval: z.number().min(1000).max(60000).default(5000),
  accessibilityMode: z.boolean().default(true),
});

// Environment schema
export const environmentSchema = z.object({
  isDevelopment: z.boolean(),
  isProduction: z.boolean(),
  isTest: z.boolean(),
  platform: z.enum(['darwin', 'linux']),
  version: z.string(),
});

// Default configurations
const defaultFeatureFlags = {
  enableAnalytics: false,
  enableSharing: true,
  enableA11y: true,
  enablePerformanceMonitoring: true,
  enableResourceManagement: true,
};

const defaultAppSettings = {
  maxRecentItems: 10,
  cacheExpirationMinutes: 60,
  maxConcurrentTasks: 3,
  performanceMonitoringInterval: 5000,
  accessibilityMode: true,
};

// AppConfig class
export class AppConfig {
  private static instance: AppConfig;
  private featureFlags: z.infer<typeof featureFlagsSchema>;
  private appSettings: z.infer<typeof appSettingsSchema>;
  private environment: z.infer<typeof environmentSchema>;

  private constructor() {
    this.featureFlags = defaultFeatureFlags;
    this.appSettings = defaultAppSettings;
    this.environment = {
      isDevelopment: process.env.NODE_ENV === 'development',
      isProduction: process.env.NODE_ENV === 'production',
      isTest: process.env.NODE_ENV === 'test',
      platform: process.platform as 'darwin' | 'linux',
      version: process.env.npm_package_version || '1.0.0',
    };
  }

  public static getInstance(): AppConfig {
    if (!AppConfig.instance) {
      AppConfig.instance = new AppConfig();
    }
    return AppConfig.instance;
  }

  public getFeatureFlags(): z.infer<typeof featureFlagsSchema> {
    return this.featureFlags;
  }

  public getAppSettings(): z.infer<typeof appSettingsSchema> {
    return this.appSettings;
  }

  public getEnvironment(): z.infer<typeof environmentSchema> {
    return this.environment;
  }

  public updateFeatureFlags(flags: Partial<z.infer<typeof featureFlagsSchema>>): void {
    this.featureFlags = { ...this.featureFlags, ...flags };
  }

  public updateAppSettings(settings: Partial<z.infer<typeof appSettingsSchema>>): void {
    this.appSettings = { ...this.appSettings, ...settings };
  }

  public isFeatureEnabled(feature: keyof z.infer<typeof featureFlagsSchema>): boolean {
    return this.featureFlags[feature];
  }

  public getSetting<T extends keyof z.infer<typeof appSettingsSchema>>(
    setting: T
  ): z.infer<typeof appSettingsSchema>[T] {
    return this.appSettings[setting];
  }
}

export const appConfig = AppConfig.getInstance(); 