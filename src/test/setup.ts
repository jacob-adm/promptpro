import '@testing-library/jest-dom'
import { afterEach, expect } from 'vitest'
import { cleanup } from '@testing-library/react'
import { vi } from 'vitest'

// Add type declarations for testing-library matchers
/* eslint-disable @typescript-eslint/no-namespace */
declare global {
  namespace Vi {
    interface Assertion {
      toBeInTheDocument(): void
      toHaveFocus(): void
      toHaveAttribute(attr: string, value?: string): void
    }
  }
}
/* eslint-enable @typescript-eslint/no-namespace */

// Mock window.performance.memory
Object.defineProperty(window, 'performance', {
  value: {
    // jsdom's requestAnimationFrame calls performance.now; without it, components that animate throw.
    now: () => Date.now(),
    memory: {
      usedJSHeapSize: 100 * 1024 * 1024, // 100MB
      totalJSHeapSize: 200 * 1024 * 1024, // 200MB
      jsHeapSizeLimit: 500 * 1024 * 1024, // 500MB
    },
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

// Cleanup after each test
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

// Custom matchers
expect.extend({
  toBeWithinRange(received: number, floor: number, ceiling: number) {
    const pass = received >= floor && received <= ceiling
    if (pass) {
      return {
        message: () =>
          `expected ${received} not to be within range ${floor} - ${ceiling}`,
        pass: true,
      }
    } else {
      return {
        message: () =>
          `expected ${received} to be within range ${floor} - ${ceiling}`,
        pass: false,
      }
    }
  },
}) 