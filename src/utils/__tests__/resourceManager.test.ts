import { renderHook } from '@testing-library/react'
import { resourceManager, useResourceManager, useEventListener, useInterval, useTimeout, Cache, cleanupResources } from '../resourceManager'
import { performanceMonitor } from '../performance'
import '@testing-library/jest-dom'
import { vi } from 'vitest'
import * as config from '../../config'

// Mock performance.memory
const mockMemory = {
  usedJSHeapSize: 100 * 1024 * 1024, // 100MB
  totalJSHeapSize: 200 * 1024 * 1024, // 200MB
  jsHeapSizeLimit: 500 * 1024 * 1024, // 500MB
}

Object.defineProperty(window, 'performance', {
  value: {
    memory: mockMemory,
  },
  writable: true,
})

// Mock window.gc
Object.defineProperty(window, 'gc', {
  value: vi.fn(),
  writable: true,
})

// Mock Tauri invoke
vi.mock('@tauri-apps/api/tauri', () => ({
  invoke: vi.fn(),
}))

describe('ResourceManager', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    // Reset singleton instance and clear resources
    await resourceManager.cleanupAllResources()
    ;(resourceManager as unknown as { instance: unknown }).instance = undefined
  })

  describe('Resource Registration', () => {
    it('should register and unregister resources', () => {
      const cleanup = vi.fn()
      const id = resourceManager.registerResource('event', cleanup)
      
      expect(resourceManager.getResourceCount()).toBe(1)
      
      resourceManager.unregisterResource(id)
      expect(cleanup).toHaveBeenCalled()
      expect(resourceManager.getResourceCount()).toBe(0)
    })

    it('should update last accessed timestamp', () => {
      const cleanup = vi.fn()
      const id = resourceManager.registerResource('event', cleanup)
      
      const before = Date.now()
      resourceManager.updateLastAccessed(id)
      const after = Date.now()
      
      const resource = resourceManager.getResourcesByType('event')[0]
      expect(resource.lastAccessed).toBeGreaterThanOrEqual(before)
      expect(resource.lastAccessed).toBeLessThanOrEqual(after)
    })
  })

  describe('useResourceManager Hook', () => {
    it('should register resource on mount and cleanup on unmount', () => {
      resourceManager.cleanupAllResources()
      const cleanup = vi.fn()
      const { unmount } = renderHook(() => useResourceManager('event', cleanup))
      
      expect(resourceManager.getResourceCount()).toBe(1)
      
      unmount()
      expect(cleanup).toHaveBeenCalled()
      expect(resourceManager.getResourceCount()).toBe(0)
    })
  })

  describe('useEventListener Hook', () => {
    it('should add and remove event listeners', () => {
      const target = document.createElement('div')
      const listener = vi.fn()
      
      renderHook(() => useEventListener(target, 'click', listener))
      
      target.dispatchEvent(new Event('click'))
      expect(listener).toHaveBeenCalled()
      
      // Cleanup happens automatically on unmount
    })
  })

  describe('useInterval Hook', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('should set up and clear interval', () => {
      const callback = vi.fn()
      renderHook(() => useInterval(callback, 1000))
      
      vi.advanceTimersByTime(1000)
      expect(callback).toHaveBeenCalledTimes(1)
      
      // Cleanup happens automatically on unmount
    })
  })

  describe('useTimeout Hook', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('should set up and clear timeout', () => {
      const callback = vi.fn()
      renderHook(() => useTimeout(callback, 1000))
      
      vi.advanceTimersByTime(1000)
      expect(callback).toHaveBeenCalledTimes(1)
      
      // Cleanup happens automatically on unmount
    })
  })

  describe('Cache', () => {
    let cache: Cache<string>

    beforeEach(() => {
      cache = new Cache<string>(1000) // 1 second TTL
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('should store and retrieve values', () => {
      cache.set('key', 'value')
      expect(cache.get('key')).toBe('value')
    })

    it('should expire values after TTL', () => {
      cache.set('key', 'value')
      vi.advanceTimersByTime(1001)
      expect(cache.get('key')).toBeUndefined()
    })

    it('should clear all values', () => {
      cache.set('key1', 'value1')
      cache.set('key2', 'value2')
      cache.clear()
      expect(cache.get('key1')).toBeUndefined()
      expect(cache.get('key2')).toBeUndefined()
    })
  })

  describe('cleanupResources', () => {
    it('should clean up all resources and log cleanup', async () => {
      const cleanup = vi.fn()
      resourceManager.registerResource('event', cleanup)
      const clearMetricsSpy = vi.spyOn(performanceMonitor, 'clearMetrics')
      await cleanupResources()
      
      expect(cleanup).toHaveBeenCalled()
      expect(window.gc).toHaveBeenCalled()
      expect(clearMetricsSpy).toHaveBeenCalled()
      expect(resourceManager.getResourceCount()).toBe(0)
    })
  })

  describe('Memory Leak Detection', () => {
    it('should detect high memory usage', async () => {
      // Set high memory usage
      Object.defineProperty(window.performance.memory, 'usedJSHeapSize', {
        value: 450 * 1024 * 1024, // 450MB
      })
      
      const consoleSpy = vi.spyOn(console, 'warn')
      const reportSpy = vi.spyOn(performanceMonitor, 'reportPerformanceIssue')
      vi.spyOn(config, 'isFeatureEnabled').mockReturnValue(true)
      
      await cleanupResources()
      
      expect(consoleSpy).toHaveBeenCalledWith(
        'Memory usage is high:',
        expect.any(Object)
      )
      expect(reportSpy).toHaveBeenCalledWith(
        'memory_usage',
        expect.any(Number)
      )
    })
  })
}) 