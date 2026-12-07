import { TaskAnalytics, TaskTrend, TaskOptimization, AnalyticsReport } from '../types/analytics';

export class AnalyticsService {
  private static instance: AnalyticsService;
  private analyticsData: TaskAnalytics[] = [];

  private constructor() {}

  static getInstance(): AnalyticsService {
    if (!AnalyticsService.instance) {
      AnalyticsService.instance = new AnalyticsService();
    }
    return AnalyticsService.instance;
  }

  collectTaskAnalytics(analytics: TaskAnalytics): void {
    this.analyticsData.push(analytics);
    this.processAnalytics();
  }

  private processAnalytics(): void {
    // Process analytics data and generate trends
    const trends = this.generateTrends();
    const optimizations = this.generateOptimizations();
    
    // Store processed data
    this.storeProcessedData(trends, optimizations);
  }

  private generateTrends(): TaskTrend[] {
    const trends: TaskTrend[] = [];
    const groupedByDate = this.groupAnalyticsByDate();

    for (const [date, data] of Object.entries(groupedByDate)) {
      const successCount = data.filter(d => d.status === 'success').length;
      const totalTasks = data.length;
      const successRate = (successCount / totalTasks) * 100;
      const averageDuration = data.reduce((acc, curr) => acc + curr.duration, 0) / totalTasks;
      const failureCount = data.filter(d => d.status === 'failure').length;

      trends.push({
        date: new Date(date),
        successRate,
        averageDuration,
        failureCount,
        totalTasks
      });
    }

    return trends;
  }

  private generateOptimizations(): TaskOptimization[] {
    const optimizations: TaskOptimization[] = [];
    const slowTasks = this.analyticsData.filter(task => 
      task.duration > this.calculateAverageDuration() * 1.5
    );

    for (const task of slowTasks) {
      optimizations.push({
        taskId: task.taskId,
        suggestion: 'Consider optimizing task execution',
        impact: 'medium',
        reason: 'Task duration exceeds average by 50%',
        estimatedImprovement: task.duration * 0.3 // 30% improvement estimate
      });
    }

    return optimizations;
  }

  private calculateAverageDuration(): number {
    const durations = this.analyticsData.map(task => task.duration);
    return durations.reduce((acc, curr) => acc + curr, 0) / durations.length;
  }

  private groupAnalyticsByDate(): Record<string, TaskAnalytics[]> {
    return this.analyticsData.reduce((acc, curr) => {
      const date = curr.startTime.toISOString().split('T')[0];
      if (!acc[date]) {
        acc[date] = [];
      }
      acc[date].push(curr);
      return acc;
    }, {} as Record<string, TaskAnalytics[]>);
  }

  private storeProcessedData(trends: TaskTrend[], optimizations: TaskOptimization[]): void {
    // Store processed data in local storage or database
    localStorage.setItem('taskTrends', JSON.stringify(trends));
    localStorage.setItem('taskOptimizations', JSON.stringify(optimizations));
  }

  generateReport(startDate: Date, endDate: Date): AnalyticsReport {
    const filteredData = this.analyticsData.filter(
      task => task.startTime >= startDate && task.endTime <= endDate
    );

    const successCount = filteredData.filter(task => task.status === 'success').length;
    const totalTasks = filteredData.length;
    const successRate = (successCount / totalTasks) * 100;
    const averageDuration = filteredData.reduce((acc, curr) => acc + curr.duration, 0) / totalTasks;
    const failureCount = filteredData.filter(task => task.status === 'failure').length;

    const cpuUsage = {
      average: filteredData.reduce((acc, curr) => acc + curr.performance.cpuUsage, 0) / totalTasks,
      peak: Math.max(...filteredData.map(task => task.performance.cpuUsage))
    };

    const memoryUsage = {
      average: filteredData.reduce((acc, curr) => acc + curr.performance.memoryUsage, 0) / totalTasks,
      peak: Math.max(...filteredData.map(task => task.performance.memoryUsage))
    };

    return {
      period: { start: startDate, end: endDate },
      summary: {
        totalTasks,
        successRate,
        averageDuration,
        failureCount
      },
      trends: this.generateTrends(),
      optimizations: this.generateOptimizations(),
      performance: {
        cpuUsage,
        memoryUsage
      }
    };
  }

  exportReport(report: AnalyticsReport): string {
    return JSON.stringify(report, null, 2);
  }
} 