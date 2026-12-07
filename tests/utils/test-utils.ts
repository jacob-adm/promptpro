import { Page } from '@playwright/test';

export const app = {
  async setup(page: Page) {
    await page.goto('http://localhost:1420');
  },
  
  async cleanup(page: Page) {
    await page.close();
  }
};

// Add axe-core types
declare global {
  interface Window {
    axe: {
      run(): Promise<{
        violations: Array<{
          id: string;
          impact: string;
          description: string;
          help: string;
          helpUrl: string;
          nodes: Array<{
            html: string;
            target: string[];
            failureSummary: string;
          }>;
        }>;
      }>;
    };
  }
} 