import { bench, describe } from 'vitest';
import { resourceManager, Cache } from '../../src/utils/resourceManager';
import { performanceMonitor } from '../../src/utils/performance';

describe('Resource Management Benchmarks', () => {
  bench('Resource Registration', () => {
    const cleanup = () => {};
    resourceManager.registerResource('event', cleanup);
  });

  bench('Resource Cleanup', () => {
    const cleanup = () => {};
    const id = resourceManager.registerResource('event', cleanup);
    resourceManager.unregisterResource(id);
  });

  bench('Cache Operations', () => {
    const cache = new Cache<string>(1000);
    cache.set('key', 'value');
    cache.get('key');
  });

  bench('Performance Monitoring', async () => {
    await performanceMonitor.measureAction('test', async () => {
      // Simulate some work
      let sum = 0;
      for (let i = 0; i < 1000; i++) {
        sum += i;
      }
      return sum;
    });
  });

  bench('Memory Usage Tracking', () => {
    if (performance.memory) {
      const used = performance.memory.usedJSHeapSize;
      const total = performance.memory.totalJSHeapSize;
      const ratio = used / total;
      console.log(`Memory usage ratio: ${ratio}`);
    }
  });

  bench('Event Listener Management', () => {
    const target = document.createElement('div');
    const listener = () => {};
    target.addEventListener('click', listener);
    target.removeEventListener('click', listener);
  });

  bench('Window State Management', () => {
    const state = {
      position: { x: 100, y: 100 },
      size: { width: 800, height: 600 },
      isMaximized: false,
      isMinimized: false,
    };
    localStorage.setItem('windowState', JSON.stringify(state));
    JSON.parse(localStorage.getItem('windowState') || '{}');
  });

  bench('Resource Count Tracking', () => {
    const cleanup = () => {};
    const id = resourceManager.registerResource('event', cleanup);
    resourceManager.getResourceCount();
    resourceManager.unregisterResource(id);
  });

  bench('Cache Expiration Check', () => {
    const cache = new Cache<string>(1000);
    cache.set('key', 'value');
    // Simulate time passing
    const now = Date.now();
    Date.now = () => now + 2000;
    cache.get('key');
    // Reset Date.now
    Date.now = () => now;
  });

  bench('Performance Metrics Collection', () => {
    const metrics = performanceMonitor.getMetrics();
    console.log(`Collected ${metrics.length} metrics`);
  });
}); 