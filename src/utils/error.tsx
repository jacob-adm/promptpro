import React from 'react'
import { toast } from 'sonner'

// Custom error classes
export class AppError extends Error {
  constructor(
    message: string,
    public code: string,
    public severity: 'error' | 'warning' | 'info' = 'error'
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export class DatabaseError extends AppError {
  constructor(message: string) {
    super(message, 'DB_ERROR')
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR', 'warning')
  }
}

export class NetworkError extends AppError {
  constructor(message: string) {
    super(message, 'NETWORK_ERROR')
  }
}

// Error handler
export const handleError = (error: unknown): void => {
  if (error instanceof AppError) {
    // Handle known application errors
    switch (error.severity) {
      case 'error':
        toast.error(error.message)
        break
      case 'warning':
        toast.warning(error.message)
        break
      case 'info':
        toast.info(error.message)
        break
    }
    
    // Log error for debugging
    console.error(`[${error.code}] ${error.message}`)
  } else if (error instanceof Error) {
    // Handle unknown errors
    toast.error('An unexpected error occurred')
    console.error(error)
  } else {
    // Handle non-Error objects
    toast.error('An unknown error occurred')
    console.error('Unknown error:', error)
  }
}

// Error boundary props
export interface ErrorBoundaryProps {
  children: React.ReactNode
  fallback?: React.ReactNode
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void
}

// Error boundary component
export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  { hasError: boolean; error: Error | null }
> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    this.props.onError?.(error, errorInfo)
    handleError(error)
  }

  render() {
    if (this.state.hasError) {
      return (
        this.props.fallback || (
          <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
            <h2 className="text-lg font-semibold text-red-800">Something went wrong</h2>
            <p className="mt-2 text-sm text-red-600">
              {this.state.error?.message || 'An unexpected error occurred'}
            </p>
          </div>
        )
      )
    }

    return this.props.children
  }
} 