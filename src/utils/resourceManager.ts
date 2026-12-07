import { useEffect, useRef } from 'react'
import { isFeatureEnabled } from '../config'
import { performanceMonitor } from './performance'

interface Resource {
  id: string
  type: 'event' | 'interval' | 'timeout' | 'subscription' | 'cache'
  cleanup: () => void
  createdAt: number
  lastAccessed: number
}

class ResourceManager {
  private static instance: ResourceManager
  private resources: Map<string, Resource> = new Map()
  private readonly MAX_CACHE_AGE = 5 * 60 * 1000 // 5 minutes
  private readonly CLEANUP_INTERVAL = 60 * 1000 // 1 minute

  private constructor() {
    // Start periodic cleanup
    this.startPeriodicCleanup()
  }

  static getInstance(): ResourceManager {
    if (!ResourceManager.instance) {
      ResourceManager.instance = new ResourceManager()
    }
    return ResourceManager.instance
  }

  private startPeriodicCleanup(): void {
    setInterval(() => {
      this.cleanupStaleResources()
    }, this.CLEANUP_INTERVAL)
  }

  registerResource(
    type: Resource['type'],
    cleanup: () => void,
    id?: string
  ): string {
    const resourceId = id || `resource-${Math.random().toString(36).substr(2, 9)}`
    const now = Date.now()

    this.resources.set(resourceId, {
      id: resourceId,
      type,
      cleanup,
      createdAt: now,
      lastAccessed: now,
    })

    return resourceId
  }

  unregisterResource(id: string): void {
    const resource = this.resources.get(id)
    if (resource) {
      resource.cleanup()
      this.resources.delete(id)
    }
  }

  updateLastAccessed(id: string): void {
    const resource = this.resources.get(id)
    if (resource) {
      resource.lastAccessed = Date.now()
    }
  }

  private cleanupStaleResources(): void {
    const now = Date.now()
    for (const [id, resource] of this.resources.entries()) {
      if (now - resource.lastAccessed > this.MAX_CACHE_AGE) {
        this.unregisterResource(id)
      }
    }
  }

  async cleanupAllResources(): Promise<void> {
    for (const [id] of this.resources.entries()) {
      this.unregisterResource(id)
    }
    this.resources.clear()
  }

  getResourceCount(): number {
    return this.resources.size
  }

  getResourcesByType(type: Resource['type']): Resource[] {
    return Array.from(this.resources.values()).filter(r => r.type === type)
  }
}

// Export singleton instance
export const resourceManager = ResourceManager.getInstance()

// React hook for managing resources
export function useResourceManager(
  type: Resource['type'],
  cleanup: () => void,
  id?: string
): string {
  const resourceId = useRef<string>()

  useEffect(() => {
    resourceId.current = resourceManager.registerResource(type, cleanup, id)
    return () => {
      if (resourceId.current) {
        resourceManager.unregisterResource(resourceId.current)
      }
    }
  }, [type, cleanup, id])

  return resourceId.current || ''
}

// Memory leak detection
export function detectMemoryLeaks(): void {
  if (!isFeatureEnabled('enableAnalytics')) return

  const memoryUsage = performance.memory
  if (memoryUsage) {
    const usedHeap = memoryUsage.usedJSHeapSize
    const totalHeap = memoryUsage.totalJSHeapSize
    const heapLimit = memoryUsage.jsHeapSizeLimit

    if (usedHeap / totalHeap > 0.9) {
      console.warn('Memory usage is high:', {
        used: `${(usedHeap / 1024 / 1024).toFixed(2)}MB`,
        total: `${(totalHeap / 1024 / 1024).toFixed(2)}MB`,
        limit: `${(heapLimit / 1024 / 1024).toFixed(2)}MB`,
      })

      // Report memory issue
      performanceMonitor.reportPerformanceIssue('memory_usage', usedHeap / totalHeap)
    }
  }
}

// Resource cleanup utilities
export async function cleanupResources(): Promise<void> {
  // Clear all registered resources
  await resourceManager.cleanupAllResources()

  // Clear any cached data
  if (window.gc) {
    window.gc()
  }

  // Clear performance metrics
  performanceMonitor.clearMetrics()

  // Clear any stored data in memory
  if (isFeatureEnabled('enableAnalytics')) {
    detectMemoryLeaks()
  }

  // Local diagnostics only: there is no backend log sink.
  console.debug(`[resources] cleanup done, ${resourceManager.getResourceCount()} tracked`)
}

// Event listener cleanup
export function useEventListener(
  target: EventTarget,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions
): void {
  useEffect(() => {
    target.addEventListener(type, listener, options)
    return () => {
      target.removeEventListener(type, listener, options)
    }
  }, [target, type, listener, options])
}

// Interval cleanup
export function useInterval(
  callback: () => void,
  delay: number | null
): void {
  useEffect(() => {
    if (delay === null) return

    const id = setInterval(callback, delay)
    return () => clearInterval(id)
  }, [callback, delay])
}

// Timeout cleanup
export function useTimeout(
  callback: () => void,
  delay: number | null
): void {
  useEffect(() => {
    if (delay === null) return

    const id = setTimeout(callback, delay)
    return () => clearTimeout(id)
  }, [callback, delay])
}

// Cache management
export class Cache<T> {
  private cache: Map<string, { value: T; timestamp: number }> = new Map()
  private readonly maxAge: number

  constructor(maxAge: number = 5 * 60 * 1000) {
    this.maxAge = maxAge
  }

  set(key: string, value: T): void {
    this.cache.set(key, { value, timestamp: Date.now() })
  }

  get(key: string): T | undefined {
    const item = this.cache.get(key)
    if (!item) return undefined

    if (Date.now() - item.timestamp > this.maxAge) {
      this.cache.delete(key)
      return undefined
    }

    return item.value
  }

  clear(): void {
    this.cache.clear()
  }

  cleanup(): void {
    const now = Date.now()
    for (const [key, item] of this.cache.entries()) {
      if (now - item.timestamp > this.maxAge) {
        this.cache.delete(key)
      }
    }
  }
} 