export interface Experiment {
  id: string;
  name: string;
  description?: string;
  createdAt: Date;
}

export interface ExperimentVariant {
  id: string;
  experimentId: string;
  promptVersionId: string;
  versionNumber: number;
  content: string;
}

export interface ExperimentLog {
  id: string;
  variantId: string;
  result: string;
  timestamp: Date;
}

export interface ExperimentStats {
  totalTests: number;
  effectiveCount: number;
  ineffectiveCount: number;
  successRate: number;
  averageDuration: number;
} 