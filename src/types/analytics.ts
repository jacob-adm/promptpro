export interface TaskAnalytics {
  id: string;
  taskId: string;
  startTime: Date;
  endTime: Date;
  duration: number;
  status: 'success' | 'failure' | 'pending';
  performance: {
    cpuUsage: number;
    memoryUsage: number;
    executionTime: number;
  };
  metadata: {
    priority: 'high' | 'medium' | 'low';
    category: string;
    tags: string[];
  };
}

export interface TaskTrend {
  date: Date;
  successRate: number;
  averageDuration: number;
  failureCount: number;
  totalTasks: number;
}

export interface TaskOptimization {
  taskId: string;
  suggestion: string;
  impact: 'high' | 'medium' | 'low';
  reason: string;
  estimatedImprovement: number;
}

export interface AnalyticsReport {
  period: {
    start: Date;
    end: Date;
  };
  summary: {
    totalTasks: number;
    successRate: number;
    averageDuration: number;
    failureCount: number;
  };
  trends: TaskTrend[];
  optimizations: TaskOptimization[];
  performance: {
    cpuUsage: {
      average: number;
      peak: number;
    };
    memoryUsage: {
      average: number;
      peak: number;
    };
  };
} 