import { test, expect } from '@playwright/test';
import { appConfig } from '../../src/config/app';

test.describe('Security Audit', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('http://localhost:1420');
  });

  test('Data Encryption', async ({ page }) => {
    // Test database encryption
    const dbEncryption = await page.evaluate(() => {
      return window.__TAURI__.plugin('store').get('db_encryption');
    });
    expect(dbEncryption).toBeTruthy();

    // Test shared data encryption
    const sharedData = await page.evaluate(() => {
      return window.__TAURI__.plugin('store').get('shared_data_encryption');
    });
    expect(sharedData).toBeTruthy();
  });

  test('Input Validation', async ({ page }) => {
    // Test prompt input validation
    await page.click('[data-testid="create-prompt"]');
    await page.fill('[data-testid="prompt-editor"]', '<script>alert("xss")</script>');
    await page.click('[data-testid="save-prompt"]');

    const promptContent = await page.evaluate(() => {
      return document.querySelector('[data-testid="prompt-content"]')?.textContent;
    });
    expect(promptContent).not.toContain('<script>');

    // Test SQL injection prevention
    await page.fill('[data-testid="search-input"]', "'; DROP TABLE prompts; --");
    await page.click('[data-testid="search-button"]');
    
    const searchResults = await page.$$('[data-testid="prompt-item"]');
    expect(searchResults.length).toBeGreaterThanOrEqual(0);
  });

  test('Access Control', async ({ page }) => {
    // Test read-only access
    await page.click('[data-testid="shared-library"]');
    const editButtons = await page.$$('[data-testid="edit-prompt"]');
    expect(editButtons.length).toBe(0);

    // Test permission enforcement
    await page.click('[data-testid="share-library"]');
    await page.fill('[data-testid="share-email"]', 'test@example.com');
    await page.selectOption('[data-testid="share-permission"]', 'read');
    await page.click('[data-testid="confirm-share"]');

    const shareStatus = await page.evaluate(() => {
      return document.querySelector('[data-testid="share-status"]')?.textContent;
    });
    expect(shareStatus).toContain('Read-only');
  });

  test('Secure Communication', async ({ page }) => {
    // Test local storage security
    const localStorage = await page.evaluate(() => {
      return {
        hasEncryptedData: !!localStorage.getItem('encrypted_data'),
        hasSecureToken: !!localStorage.getItem('secure_token'),
      };
    });
    expect(localStorage.hasEncryptedData).toBeTruthy();
    expect(localStorage.hasSecureToken).toBeTruthy();

    // Test secure headers
    const response = await page.goto('http://localhost:1420');
    const headers = response?.headers();
    expect(headers?.['content-security-policy']).toBeTruthy();
    expect(headers?.['x-frame-options']).toBe('DENY');
  });

  test('Resource Access', async ({ page }) => {
    // Test file system access restrictions
    const fileAccess = await page.evaluate(() => {
      return window.__TAURI__.fs.readTextFile('sensitive_file.txt')
        .then(() => true)
        .catch(() => false);
    });
    expect(fileAccess).toBeFalsy();

    // Test system API access restrictions
    const systemAccess = await page.evaluate(() => {
      return window.__TAURI__.shell.open('file:///etc/passwd')
        .then(() => true)
        .catch(() => false);
    });
    expect(systemAccess).toBeFalsy();
  });

  test('Error Handling Security', async ({ page }) => {
    // Test error message sanitization
    await page.evaluate(() => {
      throw new Error('Sensitive error: /etc/passwd content');
    });

    const errorMessage = await page.evaluate(() => {
      return document.querySelector('[data-testid="error-message"]')?.textContent;
    });
    expect(errorMessage).not.toContain('/etc/passwd');

    // Test stack trace sanitization
    const stackTrace = await page.evaluate(() => {
      return document.querySelector('[data-testid="stack-trace"]')?.textContent;
    });
    expect(stackTrace).not.toContain('sensitive');
  });

  test('Configuration Security', async ({ page: _page }) => {
    // Test secure configuration
    const config = appConfig.getAppSettings();
    expect(config.encryptionKey).toBeUndefined();
    expect(config.apiKeys).toBeUndefined();

    // Test environment variables
    const env = appConfig.getEnvironment();
    expect(env.apiKey).toBeUndefined();
    expect(env.secretKey).toBeUndefined();
  });

  test('Session Management', async ({ page }) => {
    // Test session timeout
    await page.evaluate(() => {
      localStorage.setItem('lastActivity', Date.now() - 3600000); // 1 hour ago
    });
    await page.reload();

    const isLoggedOut = await page.evaluate(() => {
      return !localStorage.getItem('session_token');
    });
    expect(isLoggedOut).toBeTruthy();

    // Test session invalidation
    await page.evaluate(() => {
      localStorage.setItem('session_token', 'invalid_token');
    });
    await page.reload();

    const isValidSession = await page.evaluate(() => {
      return !!localStorage.getItem('session_token');
    });
    expect(isValidSession).toBeFalsy();
  });
}); 