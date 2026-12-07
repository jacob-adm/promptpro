import React from 'react'
import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from 'react-query'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from 'sonner'
import { vi } from 'vitest'

// Create a new QueryClient for each test
export const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        cacheTime: 0,
      },
    },
  })

// Custom render function that includes providers
export function renderWithProviders(
  ui: React.ReactElement,
  {
    route = '/',
    queryClient = createTestQueryClient(),
    ...renderOptions
  } = {}
) {
  window.history.pushState({}, 'Test page', route)

  function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          {children}
          <Toaster />
        </BrowserRouter>
      </QueryClientProvider>
    )
  }

  return {
    ...render(ui, { wrapper: Wrapper, ...renderOptions }),
    queryClient,
  }
}

// Mock data generators
export const createMockPrompt = (overrides = {}) => ({
  id: 'test-prompt-id',
  userId: 'test-user-id',
  text: 'Test prompt text',
  category: 'Test Category',
  contextId: 'test-context-id',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...overrides,
})

export const createMockLibrary = (overrides = {}) => ({
  id: 'test-library-id',
  name: 'Test Library',
  ownerId: 'test-user-id',
  description: 'Test library description',
  ...overrides,
})

export const createMockExperiment = (overrides = {}) => ({
  id: 'test-experiment-id',
  name: 'Test Experiment',
  description: 'Test experiment description',
  createdAt: new Date().toISOString(),
  ...overrides,
})

// Mock store state
export const mockStoreState = {
  prompts: {
    items: [createMockPrompt()],
    loading: false,
    error: null,
  },
  libraries: {
    items: [createMockLibrary()],
    loading: false,
    error: null,
  },
  experiments: {
    items: [createMockExperiment()],
    loading: false,
    error: null,
  },
}

// Mock Tauri commands
export const mockTauriCommands = {
  invoke: vi.fn(),
  appWindow: {
    show: vi.fn(),
    hide: vi.fn(),
    close: vi.fn(),
  },
  clipboard: {
    writeText: vi.fn(),
  },
} 