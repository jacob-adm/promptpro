import React from 'react'
import { isFeatureEnabled } from '../config'

// Extend Performance interface
declare global {
  interface Performance {
    memory?: {
      usedJSHeapSize: number
      totalJSHeapSize: number
      jsHeapSizeLimit: number
    }
  }
}

interface PerformanceMetric {
  action: string
  duration: number
  timestamp: number
  memoryUsage?: {
    used: number
    total: number
    limit: number
  }
}

class PerformanceMonitor {
  private static instance: PerformanceMonitor
  private metrics: PerformanceMetric[] = []
  private readonly MAX_METRICS = 1000
  private readonly PERFORMANCE_THRESHOLD = 100 // 100ms threshold

  private constructor() {}

  static getInstance(): PerformanceMonitor {
    if (!PerformanceMonitor.instance) {
      PerformanceMonitor.instance = new PerformanceMonitor()
    }
    return PerformanceMonitor.instance
  }

  async measureAction<T>(action: string, fn: () => Promise<T>): Promise<T> {
    const start = performance.now()
    const startMemory = performance.memory

    try {
      const result = await fn()
      const duration = performance.now() - start
      
      this.recordMetric(action, duration, startMemory)
      
      if (duration > this.PERFORMANCE_THRESHOLD) {
        console.warn(`Action ${action} took ${duration.toFixed(2)}ms (threshold: ${this.PERFORMANCE_THRESHOLD}ms)`)
        // Report to analytics if enabled
        if (isFeatureEnabled('enableAnalytics')) {
          this.reportPerformanceIssue(action, duration)
        }
      }
      
      return result
    } catch (error) {
      const duration = performance.now() - start
      this.recordMetric(`${action}_error`, duration, startMemory)
      throw error
    }
  }

  private recordMetric(action: string, duration: number, startMemory?: Performance['memory']) {
    const metric: PerformanceMetric = {
      action,
      duration,
      timestamp: Date.now(),
    }

    if (startMemory) {
      metric.memoryUsage = {
        used: startMemory.usedJSHeapSize,
        total: startMemory.totalJSHeapSize,
        limit: startMemory.jsHeapSizeLimit,
      }
    }

    this.metrics.push(metric)

    if (this.metrics.length > this.MAX_METRICS) {
      this.metrics = this.metrics.slice(-this.MAX_METRICS)
    }
  }

  async reportPerformanceIssue(action: string, duration: number) {
    // Local diagnostics only: there is no backend log sink.
    console.warn(`[perf] ${action} took ${Math.round(duration)}ms`)
  }

  getMetrics(): PerformanceMetric[] {
    return [...this.metrics]
  }

  clearMetrics(): void {
    this.metrics = []
  }

  getAveragePerformance(action: string): number {
    const actionMetrics = this.metrics.filter(m => m.action === action)
    if (actionMetrics.length === 0) return 0
    
    const total = actionMetrics.reduce((sum, m) => sum + m.duration, 0)
    return total / actionMetrics.length
  }

  getPerformanceIssues(): PerformanceMetric[] {
    return this.metrics.filter(m => m.duration > this.PERFORMANCE_THRESHOLD)
  }
}

// Memory management utilities
export const cleanupResources = (): void => {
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
}

// React hook for measuring component render times
export function usePerformanceMeasure(componentName: string) {
  React.useEffect(() => {
    const start = performance.now()
    return () => {
      const duration = performance.now() - start
      performanceMonitor.measureAction(`${componentName}_render`, async () => {
        if (duration > 16) { // 60fps threshold
          console.warn(`${componentName} render took ${duration.toFixed(2)}ms`)
        }
      })
    }
  })
}

// Export singleton instance
export const performanceMonitor = PerformanceMonitor.getInstance()

// Performance optimization utilities
export const debounce = <T extends (...args: unknown[]) => unknown>(
  func: T,
  wait: number
): ((...args: Parameters<T>) => void) => {
  let timeout: NodeJS.Timeout

  return (...args: Parameters<T>) => {
    clearTimeout(timeout)
    timeout = setTimeout(() => func(...args), wait)
  }
}

export const throttle = <T extends (...args: unknown[]) => unknown>(
  func: T,
  limit: number
): ((...args: Parameters<T>) => void) => {
  let inThrottle: boolean
  let lastFunc: NodeJS.Timeout
  let lastRan: number

  return (...args: Parameters<T>) => {
    if (!inThrottle) {
      func(...args)
      lastRan = Date.now()
      inThrottle = true
    } else {
      clearTimeout(lastFunc)
      lastFunc = setTimeout(() => {
        if (Date.now() - lastRan >= limit) {
          func(...args)
          lastRan = Date.now()
        }
      }, limit - (Date.now() - lastRan))
    }
  }
}

// Memory leak detection
export const detectMemoryLeaks = (): void => {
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

// Performance monitoring hook for async operations
export function usePerformanceMonitor<T>(
  action: string,
  asyncFn: () => Promise<T>
): [() => Promise<T>, boolean, Error | null] {
  const [isLoading, setIsLoading] = React.useState(false)
  const [error, setError] = React.useState<Error | null>(null)

  const execute = async () => {
    setIsLoading(true)
    setError(null)
    try {
      const result = await performanceMonitor.measureAction(action, asyncFn)
      return result
    } catch (err) {
      setError(err as Error)
      throw err
    } finally {
      setIsLoading(false)
    }
  }

  return [execute, isLoading, error]
} 