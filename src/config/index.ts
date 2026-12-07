import { z } from 'zod'

// Feature flags schema
const FeatureFlagsSchema = z.object({
  enableABTesting: z.boolean().default(false),
  enableAnalytics: z.boolean().default(false),
  enableCrashReporting: z.boolean().default(false),
  enableAutoUpdates: z.boolean().default(false),
})

// App settings schema
const AppSettingsSchema = z.object({
  maxRecentPrompts: z.number().min(1).max(100).default(10),
  autoSaveInterval: z.number().min(1000).max(60000).default(5000),
  defaultContext: z.string().optional(),
  theme: z.enum(['light', 'dark', 'system']).default('system'),
})

// Environment variables schema
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']),
  VITE_API_URL: z.string().optional(),
  VITE_APP_VERSION: z.string(),
})

// Runtime configuration
export const config = {
  features: FeatureFlagsSchema.parse({
    enableABTesting: true, // Enable A/B testing by default
    enableAnalytics: false,
    enableCrashReporting: false,
    enableAutoUpdates: false,
  }),
  
  settings: AppSettingsSchema.parse({
    maxRecentPrompts: 10,
    autoSaveInterval: 5000,
    theme: 'system',
  }),
  
  env: EnvSchema.parse({
    NODE_ENV: import.meta.env.MODE as 'development' | 'production' | 'test',
    VITE_API_URL: import.meta.env.VITE_API_URL,
    VITE_APP_VERSION: import.meta.env.VITE_APP_VERSION || '0.1.0',
  }),
}

// Type exports
export type FeatureFlags = z.infer<typeof FeatureFlagsSchema>
export type AppSettings = z.infer<typeof AppSettingsSchema>
export type EnvConfig = z.infer<typeof EnvSchema>

// Helper functions
export const isFeatureEnabled = (feature: keyof FeatureFlags): boolean => {
  return config.features[feature]
}

export const getSetting = <K extends keyof AppSettings>(key: K): AppSettings[K] => {
  return config.settings[key]
}

export const getEnv = <K extends keyof EnvConfig>(key: K): EnvConfig[K] => {
  return config.env[key]
} 